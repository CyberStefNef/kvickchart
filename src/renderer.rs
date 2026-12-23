mod frame_pipeline;
mod heatmap;
mod scatter;
mod upload_batch;
use std::cell::OnceCell;
mod pan_cache;
pub(crate) mod pane_axes;
mod pie;
mod presented_frame;
mod programs;
mod reveal;
use std::rc::Rc;
use std::sync::{
    Arc,
    atomic::{AtomicBool, Ordering},
};
use wasm_bindgen::JsValue;
use web_sys::{HtmlCanvasElement, OffscreenCanvas};

use crate::geometry::{
    CompactLineSegmentInstance, LineQuadVertex, LineSegmentInstance, LineUniforms, MarkerInstance,
    MarkerUniforms, PaletteUniforms, PreparedScene, QuadVertex, RenderMetrics, SolidUniforms,
    SolidVertex,
};
use crate::gl::{Buffer, Gl, Pass, Target, Texture};
use crate::gpu::GpuContext;
use crate::timing::{elapsed_ms, now_ms};

#[derive(Clone, Debug, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RendererFrameStats {
    pub heatmap_cells: usize,
    pub heatmap_tiles: usize,
    pub heatmap_texture_bytes: u64,
    pub heatmap_texture_uploads: usize,
    pub reveal_cache_bytes: u64,
    pub reveal_cache_built: bool,
    pub reveal_progress: Option<f32>,
    pub path: &'static str,
    pub width: u32,
    pub height: u32,
    pub device_pixel_ratio: f32,
    pub resize_ms: f64,
    pub scene_build_ms: f64,
    pub theme_refresh_ms: f64,
    pub cache_build_ms: f64,
    pub palette_upload_ms: f64,
    pub scene_upload_ms: f64,
    pub raw_reduce_ms: f64,
    pub reduced_upload_ms: f64,
    pub line_uniform_upload_ms: f64,
    pub surface_ms: f64,
    pub encode_ms: f64,
    pub submit_present_ms: f64,
    pub total_ms: f64,
    pub solid_vertices: usize,
    pub line_segments: usize,
    pub marker_instances: usize,
    pub marker_point_bytes: usize,
    pub marker_style_bytes: usize,
    pub raw_points: usize,
    pub palette_upload_slots: usize,
    pub raster_cache_hit: bool,
    pub presented: bool,
    pub surface_status: &'static str,
}

impl RendererFrameStats {
    fn new(metrics: RenderMetrics) -> Self {
        Self {
            heatmap_cells: 0,
            heatmap_tiles: 0,
            heatmap_texture_bytes: 0,
            heatmap_texture_uploads: 0,
            reveal_cache_bytes: 0,
            reveal_cache_built: false,
            reveal_progress: None,
            path: "unknown",
            width: metrics.width,
            height: metrics.height,
            device_pixel_ratio: metrics.device_pixel_ratio,
            resize_ms: 0.0,
            scene_build_ms: 0.0,
            theme_refresh_ms: 0.0,
            cache_build_ms: 0.0,
            palette_upload_ms: 0.0,
            scene_upload_ms: 0.0,
            raw_reduce_ms: 0.0,
            reduced_upload_ms: 0.0,
            line_uniform_upload_ms: 0.0,
            surface_ms: 0.0,
            encode_ms: 0.0,
            submit_present_ms: 0.0,
            total_ms: 0.0,
            solid_vertices: 0,
            line_segments: 0,
            marker_instances: 0,
            marker_point_bytes: 0,
            marker_style_bytes: 0,
            raw_points: 0,
            palette_upload_slots: 0,
            raster_cache_hit: false,
            presented: false,
            surface_status: "not-started",
        }
    }

    fn set_scene_counts(&mut self, scene: &PreparedScene) {
        self.heatmap_cells = scene
            .heatmaps
            .iter()
            .map(|strip| strip.grid.valid_count)
            .sum();
        self.solid_vertices = scene.solid_vertices.len();
        self.line_segments = scene.line_segments.len()
            + scene.compact_line_segments.len()
            + scene
                .line_draws
                .iter()
                .filter(|d| matches!(d.kind, crate::geometry::LineSceneKind::Resident(_)))
                .map(|d| d.range.len())
                .sum::<usize>();
        self.marker_instances = scene.marker_instances.len();
        self.marker_point_bytes = self.marker_instances
            * if scatter::eligible(scene) {
                8
            } else {
                std::mem::size_of::<MarkerInstance>()
            };
        self.marker_style_bytes = if scatter::eligible(scene) {
            scene.layer_ranges.len() * 4 * std::mem::size_of::<MarkerInstance>()
        } else {
            0
        };
        self.raw_points = scene.raw_points;
    }
}

pub struct ChartRenderer {
    heatmap_tiles: Vec<heatmap::Tile>,
    heatmap_sources: Vec<Arc<crate::native_heatmap::HeatmapGrid>>,
    heatmap_texture_uploads: usize,
    axis_navigation: Option<crate::geometry::AxisNavigation>,
    reveal: crate::native_reveal::RevealMotion,
    reveal_raster: Option<reveal::RevealRaster>,
    reveal_presentation: Option<RevealPresentation>,
    reveal_finish_pending: bool,
    reveal_queued: bool,
    reveal_enabled: bool,
    pie_msaa: Option<pie::PieMsaa>,
    geometry_epoch: u64,
    presented_frame: Option<presented_frame::PresentedFrame>,
    pan_raster: Option<pan_cache::PanRaster>,
    pane_axes_overlays: Buffer,
    pane_axes_frame: Option<pane_axes::PaneAxisFrame>,
    last_pan_uniforms: Option<LineUniforms>,
    pub(crate) pan_raster_build: bool,
    resident_point_buffer: Buffer,
    resident_style_buffer: Buffer,
    resident_point_capacity: u64,
    resident_style_capacity: u64,
    gpu: GpuContext,
    programs: programs::Programs,
    compact_markers: Option<scatter::Buffers>,
    palette: Buffer,
    line_quad_buffer: Buffer,
    marker_quad_buffer: Buffer,
    solid_vertex_buffer: Buffer,
    solid_vertex_capacity: u64,
    line_segment_buffer: Buffer,
    line_segment_capacity: u64,
    reduced_segment_buffer: Buffer,
    reduced_segment_capacity: u64,
    marker_instance_buffer: Buffer,
    marker_instance_capacity: u64,
    generated_scene_cache: Option<GeneratedSceneCache>,
    native_scene_upload: Option<NativeSceneUpload>,
    frame_pipeline: frame_pipeline::FramePipeline,
}

// The displayed grid buffers may come from a preview whose CPU scene metadata
// has already been restored to its preparation basis. Retain only draw ranges,
// never another dense scene, to present the actual resident image during motion.
struct RevealPresentation {
    metrics: RenderMetrics,
    clear: crate::gl::ClearColor,
    groups: Vec<crate::geometry::SceneDrawGroup>,
    counts: [usize; 4],
    full_frame: Option<presented_frame::PresentedFrame>,
}

struct GeneratedSceneCache {
    path: &'static str,
    cached_path: &'static str,
    cache_key: u64,
    metrics: RenderMetrics,
    /// Surface the vertices were built for. It trails `metrics` when a resize
    /// keeps the scene resident.
    geometry_metrics: RenderMetrics,
    scene: PreparedScene,
    buffers_current: bool,
    overlays_current: bool,
}

// Upload into unpublished buffers so preview frames keep using the resident
// scene while bounded chunks are flushed between worker input turns.
struct NativeSceneUpload {
    compact_markers: Option<scatter::Upload>,
    heatmaps: heatmap::Upload,
    submission_done: Arc<AtomicBool>,
    cache: GeneratedSceneCache,
    buffers: Vec<Buffer>,
    capacities: Vec<u64>,
    kind: usize,
    offset: usize,
}

const SCENE_UPLOAD_CHUNK_BYTES: usize = 4 * 1024 * 1024;

impl GeneratedSceneCache {
    fn matches(&self, path: &'static str, cache_key: u64, metrics: RenderMetrics) -> bool {
        self.path == path && self.cache_key == cache_key && self.metrics == metrics
    }
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub(crate) struct AxisToPixelsPreview {
    pub scale: [f32; 2],
    pub translate_pixels: [f32; 2],
}

impl ChartRenderer {
    pub(crate) fn queue_reveal(
        &mut self,
        snapshot: Option<crate::native_reveal::RevealSnapshot>,
        options: Option<crate::native_reveal::NativeRevealOptions>,
    ) {
        self.reveal_enabled = options.is_some();
        self.reveal_queued = true;
        self.reveal.queue(snapshot, options);
    }

    pub(crate) fn finish_reveal(&mut self) {
        let moving = self.reveal.active() || self.reveal_finish_pending;
        self.reveal_finish_pending = moving;
        self.reveal.interrupt();
        if moving {
            self.presented_frame = None;
        }
    }

    pub(crate) fn cancel_reveal_for_view(&mut self) {
        let had_reveal =
            self.reveal.active() || self.reveal_finish_pending || self.reveal_raster.is_some();
        self.reveal.interrupt();
        self.reveal_finish_pending = false;
        self.reveal_raster = None;
        self.reveal_presentation = None;
        if had_reveal {
            self.presented_frame = None;
        }
    }

    pub(crate) fn animate_reveal(&mut self) -> Result<(bool, Option<RendererFrameStats>), JsValue> {
        if !self.reveal.active() && !self.reveal_finish_pending {
            return Ok((false, None));
        }
        // Pending uploads own separate buffers. Keep presenting the previous
        // image and grid until publication swaps the buffers and dirties it.
        // Both paths share the bounded two-submission pipeline.
        if !self.frame_ready() {
            return Ok((true, None));
        }
        let Some(mut presentation) = self.reveal_presentation.take() else {
            return Ok((true, None));
        };
        let ready = presentation.metrics == self.scene_metrics()
            && self
                .reveal_raster
                .as_ref()
                .is_some_and(|image| !image.dirty);
        if !ready {
            self.reveal_presentation = Some(presentation);
            return Ok((true, None));
        }
        let start = now_ms();
        let mut stats = RendererFrameStats::new(presentation.metrics);
        stats.path = "native-reveal-cached";
        [
            stats.solid_vertices,
            stats.line_segments,
            stats.marker_instances,
            stats.raw_points,
        ] = presentation.counts;
        let result = self.draw_reveal_frame(&presentation, &mut stats);
        if !self.reveal.active() && !self.reveal_finish_pending {
            self.presented_frame = presentation.full_frame.take();
        }
        self.reveal_presentation = Some(presentation);
        stats.total_ms = elapsed_ms(start);
        result?;
        Ok((
            self.reveal.active() || self.reveal_finish_pending,
            Some(stats),
        ))
    }

    /// Encode the next view while the preceding submission runs on the GPU.
    pub(crate) fn frame_ready(&self) -> bool {
        if !self.frame_pipeline.can_encode() {
            self.gpu.gl.poll();
        }
        self.frame_pipeline.can_encode()
    }

    // Warm the current scale without touching the displayed surface. This runs
    // after input is quiet, so the first drag need not rasterize all series.
    pub(crate) fn warm_pan_cache(&mut self) -> bool {
        if self.reveal.active() || self.reveal_finish_pending {
            return false;
        }
        // Idle preparation must not occupy the slot reserved for live input.
        if !self.frame_pipeline.is_idle() {
            self.gpu.gl.poll();
            if !self.frame_pipeline.is_idle() {
                return false;
            }
        }
        if self.pan_raster.is_none() {
            return true;
        }
        let Some(uniforms) = self.last_pan_uniforms else {
            return true;
        };
        let Some(mut scene_cache) = self.generated_scene_cache.take() else {
            return true;
        };
        if !scene_cache.buffers_current || scene_cache.metrics != self.scene_metrics() {
            self.generated_scene_cache = Some(scene_cache);
            return true;
        }
        let base = scene_cache.scene.line_uniforms;
        scene_cache.scene.line_uniforms = uniforms;
        let mut raster = self.pan_raster.take().unwrap();
        if !raster.matches(&scene_cache.scene) && raster.prepare(self, &scene_cache.scene, true) {
            self.submit_work();
        }
        self.pan_raster = Some(raster);
        scene_cache.scene.line_uniforms = base;
        self.generated_scene_cache = Some(scene_cache);
        true
    }

    pub(crate) fn scene_metrics(&self) -> RenderMetrics {
        RenderMetrics::new(
            self.gpu.size[0],
            self.gpu.size[1],
            self.gpu.device_pixel_ratio(),
        )
    }

    pub(crate) fn has_native_scene(&self, revision: u64) -> bool {
        self.generated_scene_cache
            .as_ref()
            .is_some_and(|cache| cache.matches("native-scene", revision, self.scene_metrics()))
    }

    pub(crate) fn reuse_native_scene(&mut self, revision: u64) -> bool {
        let metrics = self.scene_metrics();
        let Some(cache) = self.generated_scene_cache.as_mut() else {
            return false;
        };
        if cache.path != "native-scene" || cache.metrics != metrics {
            return false;
        }
        cache.cache_key = revision;
        self.native_scene_upload = None;
        true
    }

    /// Surface the resident vertices were built for.
    pub(crate) fn native_scene_geometry_metrics(&self) -> RenderMetrics {
        self.generated_scene_cache
            .as_ref()
            .map_or_else(|| self.scene_metrics(), |cache| cache.geometry_metrics)
    }

    /// Full-extent geometry that a transform can place on the current surface.
    pub(crate) fn has_resident_scene(&self) -> bool {
        self.generated_scene_cache.as_ref().is_some_and(|cache| {
            cache.path == "native-scene"
                && cache.metrics == self.scene_metrics()
                && cache.scene.resident_full_coverage
        })
    }

    pub(crate) fn native_scene_capacities(&self) -> (usize, usize) {
        self.generated_scene_cache
            .as_ref()
            .map(|cache| {
                (
                    cache
                        .scene
                        .line_segments
                        .len()
                        .saturating_mul(2)
                        .min(240 * 1024 * 1024 / std::mem::size_of::<LineSegmentInstance>()),
                    cache
                        .scene
                        .compact_line_segments
                        .len()
                        .saturating_mul(2)
                        .min(240 * 1024 * 1024 / std::mem::size_of::<CompactLineSegmentInstance>()),
                )
            })
            .unwrap_or_default()
    }

    pub(crate) fn stage_native_scene(
        &mut self,
        revision: u64,
        metrics: RenderMetrics,
        scene: PreparedScene,
    ) -> Result<(), String> {
        let limit = crate::gl::MAX_BUFFER_BYTES;
        for bytes in [
            scene.solid_vertices.len() * std::mem::size_of::<SolidVertex>(),
            scene.line_segments.len() * std::mem::size_of::<LineSegmentInstance>(),
            scene.compact_line_segments.len() * std::mem::size_of::<CompactLineSegmentInstance>(),
            scene.marker_instances.len() * std::mem::size_of::<MarkerInstance>(),
            scene.resident_points.len() * 8,
            scene.resident_styles.len() * std::mem::size_of::<crate::geometry::ResidentLineStyle>(),
        ] {
            if bytes as u64 > limit {
                return Err(format!(
                    "Scene buffer needs {bytes} bytes, exceeding GPU limit {limit}"
                ));
            }
        }
        self.native_scene_upload = Some(NativeSceneUpload {
            compact_markers: scatter::eligible(&scene).then(|| scatter::Upload::new(self, &scene)),
            heatmaps: heatmap::Upload::default(),
            submission_done: self.frame_pipeline.latest_fence(),
            cache: GeneratedSceneCache {
                path: "native-scene",
                cached_path: "native-scene-cached",
                cache_key: revision,
                metrics,
                geometry_metrics: metrics,
                scene,
                buffers_current: true,
                overlays_current: true,
            },
            buffers: Vec::with_capacity(6),
            capacities: Vec::with_capacity(6),
            kind: 0,
            offset: 0,
        });
        Ok(())
    }

    /// None means no matching upload; 0 publishes it, 1 continues, 2 waits for the GPU.
    pub(crate) fn upload_native_scene_step(&mut self, revision: u64) -> Option<u8> {
        let metrics = self.scene_metrics();
        if let Some(upload) = self.native_scene_upload.as_ref()
            && !upload.submission_done.load(Ordering::Relaxed)
        {
            // Wait for this upload's fence, not the newest preview frame. Input
            // can keep submitting frames; it must not postpone refinement forever.
            self.gpu.gl.poll();
            if !upload.submission_done.load(Ordering::Relaxed) {
                return Some(2);
            }
        }
        let upload = self.native_scene_upload.as_mut()?;
        if !upload.cache.matches("native-scene", revision, metrics) {
            self.native_scene_upload = None;
            return None;
        }
        if upload.kind < 6 {
            let scene = &upload.cache.scene;
            let buffers: [&[u8]; 6] = [
                bytemuck::cast_slice(&scene.solid_vertices),
                bytemuck::cast_slice(&scene.line_segments),
                bytemuck::cast_slice(&scene.compact_line_segments),
                if upload.compact_markers.is_some() {
                    &[]
                } else {
                    bytemuck::cast_slice(&scene.marker_instances)
                },
                bytemuck::cast_slice(&scene.resident_points),
                bytemuck::cast_slice(&scene.resident_styles),
            ];
            let mut batch = upload_batch::UploadBatch::new(
                buffers.map(|bytes| bytes.len()),
                upload.kind,
                upload.offset,
                SCENE_UPLOAD_CHUNK_BYTES,
            );
            let mut wrote = false;
            for (kind, range) in batch.by_ref() {
                let bytes = buffers[kind];
                if upload.buffers.len() == kind {
                    let capacity = bytes.len().max(4) as u64;
                    upload.buffers.push(self.gpu.gl.vertex_buffer(capacity));
                    upload.capacities.push(capacity);
                }
                if !range.is_empty() {
                    upload.buffers[kind].write(range.start as u64, &bytes[range]);
                    wrote = true;
                }
            }
            upload.kind = batch.kind;
            upload.offset = batch.offset;
            if wrote {
                // One bounded submission across buffer kinds. Keep the same
                // fence before the next batch and before publishing the scene.
                let done = self.submit_work();
                if let Some(upload) = self.native_scene_upload.as_mut() {
                    upload.submission_done = done;
                }
                return Some(1);
            }
        }
        let mut upload = self.native_scene_upload.take().unwrap();
        if upload
            .compact_markers
            .as_mut()
            .is_some_and(|points| !points.step(&upload.cache.scene))
        {
            upload.submission_done = self.submit_work();
            self.native_scene_upload = Some(upload);
            return Some(1);
        }
        if !self.upload_heatmap_step(&upload.cache.scene.heatmaps, &mut upload.heatmaps) {
            upload.submission_done = self.submit_work();
            self.native_scene_upload = Some(upload);
            return Some(1);
        }
        self.compact_markers = upload.compact_markers.map(|points| points.buffers);
        self.heatmap_tiles = upload.heatmaps.tiles;
        self.heatmap_sources = upload
            .cache
            .scene
            .heatmaps
            .iter()
            .map(|strip| strip.grid.clone())
            .collect();
        self.pane_axes_frame = None;
        self.geometry_epoch = self.geometry_epoch.wrapping_add(1);
        if let Some(raster) = self.reveal_raster.as_mut() {
            raster.dirty = true;
        }
        let mut buffers = upload.buffers.into_iter();
        self.solid_vertex_buffer = buffers.next().unwrap();
        self.line_segment_buffer = buffers.next().unwrap();
        self.reduced_segment_buffer = buffers.next().unwrap();
        self.marker_instance_buffer = buffers.next().unwrap();
        self.resident_point_buffer = buffers.next().unwrap();
        self.resident_style_buffer = buffers.next().unwrap();
        self.resident_point_capacity = upload.capacities[4];
        self.resident_style_capacity = upload.capacities[5];
        self.solid_vertex_capacity = upload.capacities[0];
        self.line_segment_capacity = upload.capacities[1];
        self.reduced_segment_capacity = upload.capacities[2];
        self.marker_instance_capacity = upload.capacities[3];
        self.upload_scene_uniforms(&upload.cache.scene);
        if let Some(raster) = self.pan_raster.as_mut() {
            raster.invalidate(true);
        }
        self.pan_raster_build = true;
        self.generated_scene_cache = Some(upload.cache);
        Some(0)
    }

    pub fn new(canvas: HtmlCanvasElement) -> Result<Self, JsValue> {
        Ok(Self::new_with_gpu(GpuContext::new(canvas)?))
    }

    pub fn new_offscreen(
        canvas: OffscreenCanvas,
        width: u32,
        height: u32,
        device_pixel_ratio: f32,
    ) -> Result<Self, JsValue> {
        let gpu = GpuContext::new_offscreen(canvas, width, height, device_pixel_ratio)?;
        Ok(Self::new_with_gpu(gpu))
    }

    fn new_with_gpu(gpu: GpuContext) -> Self {
        let gl = &gpu.gl;
        Self {
            programs: programs::Programs::new(gl.clone()),
            palette: gl.uniform_block(&<PaletteUniforms as bytemuck::Zeroable>::zeroed()),
            line_quad_buffer: gl.vertex_buffer_from(&line_quad_vertices()),
            marker_quad_buffer: gl.vertex_buffer_from(&marker_quad_vertices()),
            solid_vertex_buffer: gl.vertex_buffer(0),
            line_segment_buffer: gl.vertex_buffer(0),
            reduced_segment_buffer: gl.vertex_buffer(0),
            marker_instance_buffer: gl.vertex_buffer(0),
            resident_point_buffer: gl.vertex_buffer(0),
            resident_style_buffer: gl.vertex_buffer(0),
            pane_axes_overlays: gl.vertex_buffer(0),
            heatmap_tiles: Vec::new(),
            heatmap_sources: Vec::new(),
            heatmap_texture_uploads: 0,
            axis_navigation: None,
            reveal: Default::default(),
            reveal_raster: None,
            reveal_presentation: None,
            reveal_finish_pending: false,
            reveal_queued: false,
            reveal_enabled: false,
            geometry_epoch: 0,
            presented_frame: None,
            pan_raster: None,
            pane_axes_frame: None,
            last_pan_uniforms: None,
            pan_raster_build: true,
            resident_point_capacity: 4,
            resident_style_capacity: 4,
            gpu,
            pie_msaa: None,
            compact_markers: None,
            solid_vertex_capacity: 4,
            line_segment_capacity: 4,
            reduced_segment_capacity: 4,
            marker_instance_capacity: 4,
            generated_scene_cache: None,
            native_scene_upload: None,
            frame_pipeline: frame_pipeline::FramePipeline::default(),
        }
    }

    pub(crate) fn set_axis_navigation(
        &mut self,
        navigation: Option<crate::geometry::AxisNavigation>,
    ) -> bool {
        if self.axis_navigation != navigation {
            self.axis_navigation = navigation;
            self.presented_frame = None;
            if let Some(presentation) = self.reveal_presentation.as_mut() {
                presentation.full_frame = None;
            }
        }
        self.generated_scene_cache.is_some()
    }

    fn upload_axis_colors(&self, scene: &PreparedScene) {
        for axis in &scene.axis_ranges {
            let color = axis.navigation_color(self.axis_navigation.as_ref());
            let mut vertices = scene.solid_vertices[axis.vertices.clone()].to_vec();
            for vertex in &mut vertices {
                vertex.color = color;
            }
            if !vertices.is_empty() {
                self.solid_vertex_buffer.write(
                    (axis.vertices.start * std::mem::size_of::<SolidVertex>()) as u64,
                    &vertices,
                );
            }
        }
    }

    fn axis_draw_ranges(
        &self,
        scene: &PreparedScene,
        range: std::ops::Range<usize>,
    ) -> [std::ops::Range<usize>; 3] {
        let active = self.axis_navigation.as_ref().and_then(|state| {
            scene.axis_ranges.iter().find(|axis| {
                axis.pane_id == state.pane_id
                    && axis.axis_id == state.axis_id
                    && axis.vertices.start >= range.start
                    && axis.vertices.end <= range.end
            })
        });
        match active {
            Some(axis) => [
                range.start..axis.vertices.start,
                axis.vertices.end..range.end,
                axis.vertices.clone(),
            ],
            None => [range, 0..0, 0..0],
        }
    }

    pub(crate) fn render_generated_scene(
        &mut self,
        path: &'static str,
        cached_path: &'static str,
        cache_key: u64,
        build_scene: impl FnOnce(RenderMetrics) -> Result<PreparedScene, JsValue>,
    ) -> Result<RendererFrameStats, JsValue> {
        let total_start = now_ms();
        let resize_start = now_ms();
        self.gpu.resize_to_canvas();
        let resize_ms = elapsed_ms(resize_start);
        let metrics = RenderMetrics::new(
            self.gpu.size[0],
            self.gpu.size[1],
            self.gpu.device_pixel_ratio(),
        );
        let mut stats = RendererFrameStats::new(metrics);
        stats.path = path;
        stats.resize_ms = resize_ms;

        if let Some(cached) = self.generated_scene_cache.take()
            && cached.matches(path, cache_key, metrics)
        {
            stats.path = cached.cached_path;
            let mut cached = cached;
            if !cached.buffers_current {
                let scene_upload_start = now_ms();
                self.upload_scene(&cached.scene);
                stats.scene_upload_ms = elapsed_ms(scene_upload_start);
                cached.buffers_current = true;
            }
            if !cached.overlays_current {
                self.upload_scene_uniforms(&cached.scene);
                self.solid_vertex_buffer
                    .write(0, &cached.scene.solid_vertices);
                cached.overlays_current = true;
            }
            stats.set_scene_counts(&cached.scene);
            let result = self.render_scene(&cached.scene, &mut stats);
            self.generated_scene_cache = Some(cached);
            stats.total_ms = elapsed_ms(total_start);
            result?;
            return Ok(stats);
        }

        let scene_build_start = now_ms();
        let scene = build_scene(metrics)?;
        stats.scene_build_ms = elapsed_ms(scene_build_start);

        let scene_upload_start = now_ms();
        self.upload_scene(&scene);
        stats.scene_upload_ms = elapsed_ms(scene_upload_start);
        stats.set_scene_counts(&scene);
        let result = self.render_scene(&scene, &mut stats);
        if result.is_ok() {
            self.generated_scene_cache = Some(GeneratedSceneCache {
                path,
                cached_path,
                cache_key,
                metrics,
                geometry_metrics: metrics,
                scene,
                buffers_current: true,
                overlays_current: true,
            });
        }
        stats.total_ms = elapsed_ms(total_start);
        result?;
        Ok(stats)
    }

    pub(crate) fn render_generated_scene_axis_preview(
        &mut self,
        path: &'static str,
        cached_path: &'static str,
        cache_key: u64,
        preview: AxisToPixelsPreview,
        refresh_overlays: impl FnOnce(RenderMetrics, &mut PreparedScene),
        build_scene: impl FnOnce(RenderMetrics) -> Result<PreparedScene, JsValue>,
    ) -> Result<RendererFrameStats, JsValue> {
        let total_start = now_ms();
        let resize_start = now_ms();
        self.gpu.resize_to_canvas();
        let resize_ms = elapsed_ms(resize_start);
        let metrics = RenderMetrics::new(
            self.gpu.size[0],
            self.gpu.size[1],
            self.gpu.device_pixel_ratio(),
        );
        let mut stats = RendererFrameStats::new(metrics);
        stats.path = "native-axis-preview";
        stats.resize_ms = resize_ms;

        if !self.frame_ready() {
            stats.path = "native-axis-preview-coalesced";
            stats.total_ms = elapsed_ms(total_start);
            return Ok(stats);
        }

        // A preview displays geometry that already exists; it never builds it.
        // Accepting a scene whose revision has moved on is what keeps an
        // interactive frame off the rebuild path, and the caller transforms it
        // from the basis the scene was built with. The stale revision is left
        // in place so the next committed render still rebuilds.
        let mut cache = match self.generated_scene_cache.take() {
            Some(cache) if cache.path == path && cache.metrics == metrics => cache,
            _ => {
                let scene_build_start = now_ms();
                let scene = build_scene(metrics)?;
                stats.scene_build_ms = elapsed_ms(scene_build_start);
                GeneratedSceneCache {
                    path,
                    cached_path,
                    cache_key,
                    metrics,
                    geometry_metrics: metrics,
                    scene,
                    buffers_current: false,
                    overlays_current: true,
                }
            }
        };
        if !cache.buffers_current {
            let scene_upload_start = now_ms();
            self.upload_scene(&cache.scene);
            stats.scene_upload_ms = elapsed_ms(scene_upload_start);
            cache.buffers_current = true;
        }

        let base_solids = cache.scene.solid_vertices.clone();
        let base_groups = cache.scene.draw_groups.clone();
        let base_axes = cache.scene.axis_ranges.clone();
        refresh_overlays(metrics, &mut cache.scene);
        self.ensure_solid_capacity(cache.scene.solid_vertices.len().max(base_solids.len()));
        self.solid_vertex_buffer
            .write(0, &cache.scene.solid_vertices);
        let base = cache.scene.line_uniforms;
        let preview_uniforms = LineUniforms {
            viewport: base.viewport,
            scale: [
                base.scale[0] * preview.scale[0],
                base.scale[1] * preview.scale[1],
            ],
            translate: [
                base.translate[0] * preview.scale[0]
                    + preview.translate_pixels[0] * metrics.device_pixel_ratio,
                base.translate[1] * preview.scale[1]
                    + preview.translate_pixels[1] * metrics.device_pixel_ratio,
            ],
            _padding: base._padding,
        };
        stats.set_scene_counts(&cache.scene);
        cache.scene.line_uniforms = preview_uniforms;
        let result = self.render_scene(&cache.scene, &mut stats);
        cache.scene.line_uniforms = base;

        // Restore CPU metadata only. Queuing GPU restoration here makes the next
        // upload chunk wait for the just-submitted dense draw even though it uses
        // different geometry buffers. Restore only if a committed frame needs it.
        cache.scene.solid_vertices = base_solids;
        let shown_groups = std::mem::replace(&mut cache.scene.draw_groups, base_groups);
        for (group, shown) in cache.scene.draw_groups.iter_mut().zip(shown_groups) {
            group.scissor = shown.scissor;
        }
        cache.scene.axis_ranges = base_axes;
        cache.overlays_current = false;
        self.generated_scene_cache = Some(cache);
        stats.total_ms = elapsed_ms(total_start);
        result?;
        Ok(stats)
    }

    pub fn resize_with_device_pixel_ratio(
        &mut self,
        width: u32,
        height: u32,
        device_pixel_ratio: f32,
    ) -> Result<(), JsValue> {
        self.reveal.reset();
        self.reveal_raster = None;
        self.reveal_presentation = None;
        self.reveal_finish_pending = false;
        self.reveal_queued = false;
        self.gpu
            .resize_with_device_pixel_ratio(width, height, device_pixel_ratio);
        // Resizing the canvas discards the displayed image.
        self.presented_frame = None;
        self.pane_axes_frame = None;
        // Full-extent geometry stays valid on another surface of the same pixel
        // density. Only its viewport changes; the caller transforms the view.
        // Stroke widths and marker sizes are baked in device pixels.
        let metrics = self.scene_metrics();
        self.generated_scene_cache = self.generated_scene_cache.take().filter(|cache| {
            cache.metrics == metrics
                || (cache.scene.resident_full_coverage
                    && cache.metrics.device_pixel_ratio == metrics.device_pixel_ratio)
        });
        if let Some(cache) = self.generated_scene_cache.as_mut() {
            let viewport = [metrics.width as f32, metrics.height as f32];
            cache.metrics = metrics;
            cache.scene.line_uniforms.viewport = viewport;
            cache.scene.marker_uniforms.viewport = viewport;
        }
        Ok(())
    }

    pub(crate) fn set_series_colors(
        &mut self,
        series_index: usize,
        color_override: Option<crate::coordinates::Color>,
        stroke_color: crate::coordinates::Color,
        fill_color: crate::coordinates::Color,
    ) {
        self.presented_frame = None;
        self.pane_axes_frame = None;
        if let Some(raster) = self.reveal_raster.as_mut() {
            raster.dirty = true;
        }
        if let Some(raster) = self.pan_raster.as_mut() {
            raster.invalidate(false);
        }
        let palette_color = color_override.unwrap_or([0.0; 4]);
        if series_index < crate::geometry::PALETTE_CAPACITY {
            self.palette.write(
                (series_index * std::mem::size_of::<crate::coordinates::Color>()) as u64,
                &[palette_color],
            );
        }

        let solid_buffer = &self.solid_vertex_buffer;
        let line_buffer = &self.line_segment_buffer;
        let compact_line_buffer = &self.reduced_segment_buffer;
        let marker_buffer = &self.marker_instance_buffer;
        let Some(cache) = self.generated_scene_cache.as_mut() else {
            return;
        };
        let Some(ranges) = cache.scene.layer_ranges.get(series_index).cloned() else {
            return;
        };
        if series_index < crate::geometry::PALETTE_CAPACITY {
            cache.scene.palette.colors[series_index] = palette_color;
        }
        let solid_changed = cache.scene.solid_vertices[ranges.solid.clone()]
            .first()
            .is_some_and(|vertex| {
                vertex.color != fill_color
                    || (vertex.stroke_width > 0.0 && vertex.stroke != stroke_color)
            });
        let line_changed = cache.scene.line_segments[ranges.line.clone()]
            .first()
            .is_some_and(|segment| segment.color != stroke_color);
        let compact_line_changed = cache.scene.compact_line_segments[ranges.compact_line.clone()]
            .first()
            .is_some_and(|segment| segment.color != stroke_color);
        let marker_changed = cache.scene.marker_instances[ranges.marker.clone()]
            .first()
            .is_some_and(|marker| marker.color != fill_color);
        if solid_changed {
            for vertex in &mut cache.scene.solid_vertices[ranges.solid.clone()] {
                vertex.color = fill_color;
                if vertex.stroke_width > 0.0 {
                    vertex.stroke = stroke_color;
                }
            }
        }
        if line_changed {
            for segment in &mut cache.scene.line_segments[ranges.line.clone()] {
                segment.color = stroke_color;
            }
        }
        if compact_line_changed {
            for segment in &mut cache.scene.compact_line_segments[ranges.compact_line.clone()] {
                segment.color = stroke_color;
            }
        }
        if marker_changed {
            if let Some(compact) = self.compact_markers.as_mut() {
                compact.set_color(series_index, fill_color);
                cache.scene.marker_instances[ranges.marker.start].color = fill_color;
            } else {
                for marker in &mut cache.scene.marker_instances[ranges.marker.clone()] {
                    marker.color = fill_color;
                }
            }
        }
        if let Some(styles) = cache
            .scene
            .resident_styles
            .get_mut(series_index * 6..series_index * 6 + 6)
            && styles.first().is_some_and(|s| s.color != stroke_color)
        {
            for style in styles.iter_mut() {
                style.color = stroke_color;
            }
            if cache.buffers_current {
                self.resident_style_buffer.write(
                    (series_index * 6 * std::mem::size_of::<crate::geometry::ResidentLineStyle>())
                        as u64,
                    styles,
                );
            }
        }
        if !cache.buffers_current {
            return;
        }
        if solid_changed {
            write_buffer_range(solid_buffer, &cache.scene.solid_vertices, ranges.solid);
        }
        if line_changed {
            write_buffer_range(line_buffer, &cache.scene.line_segments, ranges.line);
        }
        if compact_line_changed {
            write_buffer_range(
                compact_line_buffer,
                &cache.scene.compact_line_segments,
                ranges.compact_line,
            );
        }
        if marker_changed && self.compact_markers.is_none() {
            write_buffer_range(marker_buffer, &cache.scene.marker_instances, ranges.marker);
        }
    }

    /// Compile what a scene draws, so the driver can work ahead of the first draw.
    fn ensure_scene_programs(&self, scene: &PreparedScene) {
        // Large lines can change representation on zoom. Prepare their line
        // family up front rather than compiling an alternate line shader on zoom.
        let warm_line_family = scene.raw_points > SCENE_UPLOAD_CHUNK_BYTES / 8
            && (!scene.line_segments.is_empty()
                || !scene.compact_line_segments.is_empty()
                || !scene.resident_points.is_empty());
        if warm_line_family || !scene.line_segments.is_empty() {
            self.programs.line();
        }
        if warm_line_family || !scene.compact_line_segments.is_empty() {
            self.programs.compact_line();
        }
        if scatter::eligible(scene) {
            self.programs.compact_marker();
        } else if !scene.marker_instances.is_empty() {
            self.programs.marker();
        }
    }

    fn upload_scene_uniforms(&self, scene: &PreparedScene) {
        self.ensure_scene_programs(scene);
        self.palette.write(0, &[scene.palette]);
    }

    fn upload_scene(&mut self, scene: &PreparedScene) {
        self.pane_axes_frame = None;
        self.geometry_epoch = self.geometry_epoch.wrapping_add(1);
        if let Some(raster) = self.reveal_raster.as_mut() {
            raster.dirty = true;
        }
        if let Some(raster) = self.pan_raster.as_mut() {
            raster.invalidate(true);
        }
        self.pan_raster_build = true;
        self.ensure_solid_capacity(scene.solid_vertices.len());
        self.ensure_line_capacity(scene.line_segments.len());
        self.ensure_reduced_capacity(scene.compact_line_segments.len());
        self.compact_markers = if scatter::eligible(scene) {
            let mut upload = scatter::Upload::new(self, scene);
            while !upload.step(scene) {}
            Some(upload.buffers)
        } else {
            None
        };
        self.ensure_marker_capacity(if self.compact_markers.is_some() {
            0
        } else {
            scene.marker_instances.len()
        });
        let point_bytes = (scene.resident_points.len() * 8).max(4) as u64;
        if point_bytes > self.resident_point_capacity {
            self.resident_point_capacity = point_bytes;
            self.resident_point_buffer = self.gpu.gl.vertex_buffer(point_bytes);
        }
        let style_bytes = (scene.resident_styles.len()
            * std::mem::size_of::<crate::geometry::ResidentLineStyle>())
        .max(4) as u64;
        if style_bytes > self.resident_style_capacity {
            self.resident_style_capacity = style_bytes;
            self.resident_style_buffer = self.gpu.gl.vertex_buffer(style_bytes);
        }
        self.upload_scene_uniforms(scene);
        self.resident_point_buffer.write(0, &scene.resident_points);
        self.resident_style_buffer.write(0, &scene.resident_styles);
        self.solid_vertex_buffer.write(0, &scene.solid_vertices);
        self.line_segment_buffer.write(0, &scene.line_segments);
        self.reduced_segment_buffer
            .write(0, &scene.compact_line_segments);
        if self.compact_markers.is_none() {
            self.marker_instance_buffer
                .write(0, &scene.marker_instances);
        }
    }

    fn render_scene(
        &mut self,
        scene: &PreparedScene,
        stats: &mut RendererFrameStats,
    ) -> Result<(), JsValue> {
        // Keep the preceding image animated during CPU preparation. Publish the
        // next data image only with the corresponding prepared native scene.
        if self.reveal_queued {
            self.reveal_queued = false;
            if !self.reveal_enabled {
                self.reveal_raster = None;
                self.reveal_presentation = None;
            } else if let Some(raster) = self.reveal_raster.as_mut() {
                raster.dirty = true;
            }
        }
        self.reveal.begin(now_ms());
        self.render_scene_frame(scene, stats)
    }

    fn render_scene_frame(
        &mut self,
        scene: &PreparedScene,
        stats: &mut RendererFrameStats,
    ) -> Result<(), JsValue> {
        stats.heatmap_texture_uploads = self.heatmap_texture_uploads;
        self.pane_axes_frame = None;
        let reveal_now = now_ms();
        if self
            .presented_frame
            .as_ref()
            .is_some_and(|frame| frame.matches(scene, self.geometry_epoch))
            && !self.reveal.active()
            && !self.reveal_finish_pending
        {
            stats.surface_status = "unchanged";
            crate::timing::mark_frame("kvickchart:frame-unchanged");
            return Ok(());
        }
        stats.surface_status = "success";

        self.upload_axis_colors(scene);
        self.update_heatmap_views(&scene.heatmaps, self.scene_metrics());
        stats.heatmap_tiles = self.heatmap_tiles.len();
        stats.heatmap_texture_bytes = self.heatmap_texture_bytes();
        let encode_start = now_ms();
        let native_reveal = (self.reveal.active() || self.reveal_finish_pending)
            && !scene.draw_groups.is_empty()
            && !scene.draw_groups.iter().any(|g| g.multisample);
        let native_reveal = if native_reveal {
            if self.reveal_raster.is_none() {
                self.reveal_raster = reveal::RevealRaster::new(&self.gpu.gl, self.gpu.size);
            }
            if let Some(mut raster) = self.reveal_raster.take() {
                stats.reveal_cache_built = raster.prepare(self, scene);
                stats.reveal_cache_bytes = raster.bytes();
                self.reveal_raster = Some(raster);
                stats.reveal_progress = self.reveal.progress(reveal_now);
                true
            } else {
                self.reveal.finish();
                self.reveal_finish_pending = false;
                false
            }
        } else {
            false
        };

        self.last_pan_uniforms = Some(scene.line_uniforms);
        if self.pan_raster.is_none() && !scene.resident_points.is_empty() {
            self.pan_raster = Some(pan_cache::PanRaster::default());
        }
        let raster_hit = if !native_reveal && let Some(mut raster) = self.pan_raster.take() {
            let hit = raster.prepare(self, scene, self.pan_raster_build);
            self.pan_raster = Some(raster);
            hit
        } else {
            false
        };
        stats.raster_cache_hit = raster_hit;
        let has_pies = scene.draw_groups.iter().any(|group| group.multisample);
        if has_pies {
            let size = self.gpu.size;
            let pie = self
                .pie_msaa
                .take()
                .filter(|pie| pie.size() == size)
                .unwrap_or_else(|| pie::PieMsaa::new(&self.gpu.gl, size));
            pie.prepare(self, scene);
            self.pie_msaa = Some(pie);
        } else {
            self.pie_msaa = None;
        }
        {
            let mut pass = self
                .gpu
                .gl
                .pass(Target::Canvas(self.gpu.size), Some(scene.clear_color));
            if let Some(pie) = &self.pie_msaa {
                pie.draw(self, &mut pass);
            }
            for (pane_index, group) in scene.draw_groups.iter().enumerate() {
                pass.scissor(group.scissor);
                self.draw_solids(&mut pass, group.grid_solid.clone(), None);
                if native_reveal {
                    let clip = self.reveal.clip(
                        pane_index,
                        group.scissor,
                        self.gpu.device_pixel_ratio(),
                        reveal_now,
                    );
                    if clip[2] > 0 && clip[3] > 0 {
                        pass.scissor(clip);
                        self.reveal_raster.as_ref().unwrap().draw(self, &mut pass);
                    }
                    pass.scissor(group.scissor);
                } else {
                    self.draw_group_data(&mut pass, group, scene, raster_hit, None);
                }
                for range in self.axis_draw_ranges(scene, group.overlay_solid.clone()) {
                    self.draw_solids(&mut pass, range, None);
                }
            }
        }
        stats.encode_ms = elapsed_ms(encode_start);

        let submit_start = now_ms();
        self.submit_frame();
        stats.submit_present_ms = elapsed_ms(submit_start);
        stats.presented = true;
        self.reveal.presented(reveal_now);
        self.reveal_finish_pending = false;
        let full_frame = presented_frame::PresentedFrame::capture(scene, self.geometry_epoch);
        if native_reveal && self.reveal.active() {
            self.reveal_presentation = Some(RevealPresentation {
                metrics: self.scene_metrics(),
                clear: scene.clear_color,
                groups: scene.draw_groups.clone(),
                counts: [
                    stats.solid_vertices,
                    stats.line_segments,
                    stats.marker_instances,
                    stats.raw_points,
                ],
                full_frame,
            });
            self.presented_frame = None;
        } else {
            self.presented_frame = full_frame;
            self.reveal_presentation = None;
        }

        Ok(())
    }

    /// Track everything issued so far as one submission, without a new image.
    fn submit_work(&mut self) -> Arc<AtomicBool> {
        let done = self.frame_pipeline.submitted();
        let finished = done.clone();
        self.gpu
            .gl
            .submit(move || finished.store(true, Ordering::Relaxed));
        done
    }

    /// The browser shows the canvas when this worker task ends.
    fn submit_frame(&mut self) {
        crate::timing::mark_frame("kvickchart:frame-submitted");
        let done = self.frame_pipeline.submitted();
        self.gpu.gl.submit(move || {
            done.store(true, Ordering::Relaxed);
            crate::timing::mark_frame("kvickchart:frame-completed");
        });
    }

    fn draw_reveal_frame(
        &mut self,
        presentation: &RevealPresentation,
        stats: &mut RendererFrameStats,
    ) -> Result<(), JsValue> {
        stats.surface_status = "success";
        let now = now_ms();
        let encode_start = now_ms();
        let raster = self.reveal_raster.as_ref().unwrap();
        stats.reveal_progress = self.reveal.progress(now);
        stats.reveal_cache_bytes = raster.bytes();
        {
            let mut pass = self
                .gpu
                .gl
                .pass(Target::Canvas(self.gpu.size), Some(presentation.clear));
            for (pane, group) in presentation.groups.iter().enumerate() {
                pass.scissor(group.scissor);
                self.draw_solids(&mut pass, group.grid_solid.clone(), None);
                let clip = self.reveal.clip(
                    pane,
                    group.scissor,
                    presentation.metrics.device_pixel_ratio,
                    now,
                );
                if clip[2] > 0 && clip[3] > 0 {
                    pass.scissor(clip);
                    raster.draw(self, &mut pass);
                }
                pass.scissor(group.scissor);
                self.draw_solids(&mut pass, group.overlay_solid.clone(), None);
            }
        }
        stats.encode_ms = elapsed_ms(encode_start);
        let submit_start = now_ms();
        self.submit_frame();
        stats.submit_present_ms = elapsed_ms(submit_start);
        stats.presented = true;
        self.reveal.presented(now);
        self.reveal_finish_pending = false;
        Ok(())
    }

    fn draw_solids<'a>(
        &'a self,
        pass: &mut Pass<'a>,
        vertices: std::ops::Range<usize>,
        uniforms: Option<SolidUniforms>,
    ) {
        self.draw_solids_from(pass, &self.solid_vertex_buffer, vertices, uniforms);
    }

    fn draw_solids_from<'a>(
        &'a self,
        pass: &mut Pass<'a>,
        buffer: &'a Buffer,
        vertices: std::ops::Range<usize>,
        uniforms: Option<SolidUniforms>,
    ) {
        if vertices.is_empty() {
            return;
        }
        let uniforms = uniforms
            .unwrap_or_else(|| SolidUniforms::identity(pass.size().map(|size| size as f32)));
        pass.program(self.programs.solid(), bytemuck::cast(uniforms), true);
        pass.block(&self.palette);
        pass.vertices(0, buffer, 0);
        pass.draw(vertices);
    }

    /// Copy an image to whole pixels at `origin`, counted from the top left.
    fn draw_image<'a>(
        &'a self,
        pass: &mut Pass<'a>,
        image: &Texture,
        origin: [f32; 2],
        blend: bool,
    ) {
        let viewport = pass.size().map(|size| size as f32);
        let size = image.size.map(|size| size as f32);
        pass.program(
            self.programs.image(),
            [
                viewport[0],
                viewport[1],
                origin[0],
                origin[1],
                size[0],
                size[1],
                0.0,
                0.0,
            ],
            blend,
        );
        pass.texture(image);
        pass.draw(0..4);
    }

    fn draw_group_data<'a>(
        &'a self,
        pass: &mut Pass<'a>,
        group: &crate::geometry::SceneDrawGroup,
        scene: &PreparedScene,
        raster_hit: bool,
        transform: Option<&pane_axes::PaneAxisTransform>,
    ) {
        self.draw_heatmaps(pass, group, scene);
        if !group.multisample {
            self.draw_solids(
                pass,
                group.data_solid.clone(),
                transform.map(|transform| transform.solid_uniforms),
            );
        }

        let line_uniforms = transform.map_or(&scene.line_uniforms, |t| &t.line_uniforms);
        if raster_hit {
            self.pan_raster.as_ref().unwrap().draw(self, pass);
        } else if !group.line_draws.is_empty() {
            for line_draw in &scene.line_draws[group.line_draws.clone()] {
                self.draw_line_range(pass, line_draw, scene, group.scissor, line_uniforms);
            }
        } else {
            self.draw_expanded_segments(pass, group.line.clone(), line_uniforms);
        }
        if group.line_draws.is_empty() {
            self.draw_compact_segments(pass, group.compact_line.clone(), line_uniforms);
        }

        if !group.marker.is_empty() && !self.draw_compact_markers(pass, group, scene, transform) {
            let uniforms = transform.map_or(&scene.marker_uniforms, |t| &t.marker_uniforms);
            pass.program(self.programs.marker(), bytemuck::cast(*uniforms), true);
            pass.block(&self.palette);
            pass.vertices(0, &self.marker_quad_buffer, 0);
            pass.vertices(1, &self.marker_instance_buffer, 0);
            if transform.is_some() && scene.resident_full_coverage {
                // Search monotonic layers without touching resident buffers.
                // Unsorted scatter keeps source paint order and GPU clipping.
                for layer in &scene.layer_ranges {
                    let range = layer.marker.start.max(group.marker.start)
                        ..layer.marker.end.min(group.marker.end);
                    if range.start >= range.end {
                        continue;
                    }
                    let range = if layer.marker_monotonic {
                        marker_visible_range(
                            &scene.marker_instances,
                            range,
                            uniforms,
                            group.scissor,
                        )
                    } else {
                        range
                    };
                    pass.draw_instances(6, range);
                }
            } else {
                pass.draw_instances(6, group.marker.clone());
            }
        }
    }

    fn draw_expanded_segments<'a>(
        &'a self,
        pass: &mut Pass<'a>,
        segments: std::ops::Range<usize>,
        uniforms: &LineUniforms,
    ) {
        if segments.is_empty() {
            return;
        }
        pass.program(self.programs.line(), bytemuck::cast(*uniforms), true);
        pass.block(&self.palette);
        pass.vertices(0, &self.line_quad_buffer, 0);
        pass.vertices(1, &self.line_segment_buffer, 0);
        pass.draw_instances(6, segments);
    }

    fn draw_compact_segments<'a>(
        &'a self,
        pass: &mut Pass<'a>,
        segments: std::ops::Range<usize>,
        uniforms: &LineUniforms,
    ) {
        if segments.is_empty() {
            return;
        }
        pass.program(
            self.programs.compact_line(),
            bytemuck::cast(*uniforms),
            true,
        );
        pass.block(&self.palette);
        pass.vertices(0, &self.line_quad_buffer, 0);
        pass.vertices(1, &self.reduced_segment_buffer, 0);
        pass.draw_instances(6, segments);
    }

    fn draw_resident_segments<'a>(
        &'a self,
        pass: &mut Pass<'a>,
        style: usize,
        segments: std::ops::Range<usize>,
        uniforms: &LineUniforms,
    ) {
        if segments.is_empty() {
            return;
        }
        pass.program(
            self.programs.resident_line(),
            bytemuck::cast(*uniforms),
            true,
        );
        pass.block(&self.palette);
        for corner in 0..4 {
            pass.vertices(corner, &self.resident_point_buffer, corner * 8);
        }
        pass.vertices(
            4,
            &self.resident_style_buffer,
            style * 6 * std::mem::size_of::<crate::geometry::ResidentLineStyle>(),
        );
        pass.draw_instances(4, segments);
    }

    fn draw_line_range<'a>(
        &'a self,
        pass: &mut Pass<'a>,
        line_draw: &crate::geometry::LineSceneRange,
        scene: &PreparedScene,
        scissor: [u32; 4],
        uniforms: &LineUniforms,
    ) {
        match line_draw.kind {
            crate::geometry::LineSceneKind::Resident(style) => {
                let level = scene.resident_lods.get(style).and_then(|levels| {
                    levels
                        .iter()
                        .find(|level| uniforms.scale[0].abs() <= level.max_x_scale)
                });
                let range = resident_visible_range(
                    &scene.resident_points,
                    level.map_or_else(|| line_draw.range.clone(), |level| level.range.clone()),
                    uniforms,
                    scissor,
                    scene.resident_styles.get(style * 6).map_or(4.0, |style| {
                        (style.width * 0.5 * style.join[1].max(1.0) + style.antialias + 1.0)
                            .max(4.0)
                    }),
                );
                self.draw_resident_segments(pass, style, range, uniforms);
            }
            crate::geometry::LineSceneKind::Expanded => {
                self.draw_expanded_segments(pass, line_draw.range.clone(), uniforms);
            }
            crate::geometry::LineSceneKind::Compact => {
                self.draw_compact_segments(pass, line_draw.range.clone(), uniforms);
            }
        }
    }

    fn ensure_solid_capacity(&mut self, vertex_count: usize) {
        let bytes = (vertex_count * std::mem::size_of::<SolidVertex>()).max(4) as u64;
        if bytes > self.solid_vertex_capacity {
            self.solid_vertex_capacity = grow_capacity(bytes);
            self.solid_vertex_buffer = self.gpu.gl.vertex_buffer(self.solid_vertex_capacity);
        }
    }

    fn ensure_line_capacity(&mut self, segment_count: usize) {
        let bytes = (segment_count * std::mem::size_of::<LineSegmentInstance>()).max(4) as u64;
        if bytes > self.line_segment_capacity {
            self.line_segment_capacity = grow_capacity(bytes);
            self.line_segment_buffer = self.gpu.gl.vertex_buffer(self.line_segment_capacity);
        }
    }

    fn ensure_reduced_capacity(&mut self, segment_count: usize) {
        let bytes =
            (segment_count * std::mem::size_of::<CompactLineSegmentInstance>()).max(4) as u64;
        if bytes > self.reduced_segment_capacity {
            self.reduced_segment_capacity = grow_capacity(bytes);
            self.reduced_segment_buffer = self.gpu.gl.vertex_buffer(self.reduced_segment_capacity);
        }
    }

    fn ensure_marker_capacity(&mut self, instance_count: usize) {
        let bytes = (instance_count * std::mem::size_of::<MarkerInstance>()).max(4) as u64;
        if bytes > self.marker_instance_capacity {
            self.marker_instance_capacity = grow_capacity(bytes);
            self.marker_instance_buffer = self.gpu.gl.vertex_buffer(self.marker_instance_capacity);
        }
    }
}

fn write_buffer_range<T: bytemuck::Pod>(
    buffer: &Buffer,
    values: &[T],
    range: std::ops::Range<usize>,
) {
    buffer.write(
        (range.start * std::mem::size_of::<T>()) as u64,
        &values[range],
    );
}

/// Cull offscreen marker centers, retaining their full pixel radius at edges.
fn marker_visible_range(
    markers: &[MarkerInstance],
    range: std::ops::Range<usize>,
    uniforms: &MarkerUniforms,
    scissor: [u32; 4],
) -> std::ops::Range<usize> {
    if range.is_empty() || uniforms.scale[0] == 0.0 {
        return range.start..range.start;
    }
    let source = &markers[range.clone()];
    // Include the shader's antialias extent and final half-pixel center snap.
    let padding = source[0].radius + 1.5;
    let source_x = |pixel| {
        ((pixel * 2.0 / uniforms.viewport[0] - 1.0) - uniforms.translate[0]) / uniforms.scale[0]
    };
    let a = source_x(scissor[0] as f32 - padding);
    let b = source_x((scissor[0] + scissor[2]) as f32 + padding);
    let direction = if source[0].center[0] <= source[source.len() - 1].center[0] {
        1.0
    } else {
        -1.0
    };
    let lo = (a * direction).min(b * direction);
    let hi = (a * direction).max(b * direction);
    let start = source.partition_point(|marker| marker.center[0] * direction < lo);
    let end = source.partition_point(|marker| marker.center[0] * direction <= hi);
    range.start + start..range.start + end
}

/// Cull complete offscreen runs without touching GPU storage. Keep a neighbor
/// on each side so segments crossing the viewport boundary remain visible.
fn resident_visible_range(
    points: &[[f32; 2]],
    range: std::ops::Range<usize>,
    uniforms: &LineUniforms,
    scissor: [u32; 4],
    padding: f32,
) -> std::ops::Range<usize> {
    let scale = uniforms.scale[0];
    if scale == 0.0 || range.is_empty() {
        return range.start..range.start;
    }
    let a = (scissor[0] as f32 - uniforms.translate[0] - padding) / scale;
    let b = ((scissor[0] + scissor[2]) as f32 - uniforms.translate[0] + padding) / scale;
    let source = &points[range.start + 1..range.end + 2];
    let increasing = source.first().unwrap()[0] <= source.last().unwrap()[0];
    let direction = if increasing { 1.0 } else { -1.0 };
    let lo = (a * direction).min(b * direction);
    let hi = (a * direction).max(b * direction);
    let start = source
        .partition_point(|p| p[0] * direction < lo)
        .saturating_sub(1);
    let end = source
        .partition_point(|p| p[0] * direction <= hi)
        .min(range.len());
    range.start + start.min(range.len())..range.start + end
}

fn line_quad_vertices() -> [LineQuadVertex; 6] {
    [
        LineQuadVertex {
            side: -1.0,
            along: 0.0,
        },
        LineQuadVertex {
            side: 1.0,
            along: 0.0,
        },
        LineQuadVertex {
            side: -1.0,
            along: 1.0,
        },
        LineQuadVertex {
            side: 1.0,
            along: 0.0,
        },
        LineQuadVertex {
            side: 1.0,
            along: 1.0,
        },
        LineQuadVertex {
            side: -1.0,
            along: 1.0,
        },
    ]
}

fn marker_quad_vertices() -> [QuadVertex; 6] {
    [
        QuadVertex {
            corner: [-1.0, -1.0],
        },
        QuadVertex {
            corner: [1.0, -1.0],
        },
        QuadVertex {
            corner: [-1.0, 1.0],
        },
        QuadVertex {
            corner: [1.0, -1.0],
        },
        QuadVertex { corner: [1.0, 1.0] },
        QuadVertex {
            corner: [-1.0, 1.0],
        },
    ]
}

fn grow_capacity(required: u64) -> u64 {
    required.next_power_of_two().max(4)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn marker_culling_matches_affine_projection_and_keeps_edge_radii() {
        for direction in [-1.0, 1.0] {
            let markers: Vec<_> = (0..101)
                .map(|i| MarkerInstance {
                    center: [direction * (i as f32 / 25.0 - 2.0), 0.0],
                    radius: 4.0,
                    shape: 0.0,
                    color: [1.0; 4],
                    stroke_color: [0.0; 4],
                    stroke_width: 0.0,
                    rectangle_half_size: [0.0; 2],
                })
                .collect();
            for scale in [0.25, 1.0, 4.0] {
                for translate in [-0.7, 0.0, 0.6] {
                    let uniforms = MarkerUniforms {
                        viewport: [800.0, 400.0],
                        translate: [translate, 0.0],
                        scale: [scale, 2.0],
                        _padding: [0.0; 2],
                    };
                    let scissor = [80, 40, 500, 260];
                    let range =
                        marker_visible_range(&markers, 0..markers.len(), &uniforms, scissor);
                    let actual: Vec<_> = range.collect();
                    let expected: Vec<_> = markers
                        .iter()
                        .enumerate()
                        .filter_map(|(i, m)| {
                            let x = (m.center[0] * scale + translate + 1.0) * 400.0;
                            (x + m.radius + 1.5 >= 80.0 && x - m.radius - 1.5 <= 580.0).then_some(i)
                        })
                        .collect();
                    assert_eq!(actual, expected);
                }
            }
        }
    }
    #[test]
    fn resident_culling_keeps_crossing_segments_and_uses_preview_transform() {
        let mut points = vec![[0.0, 0.0]];
        points.extend((0..=100).map(|x| [x as f32, 0.0]));
        points.push([100.0, 0.0]);
        let uniforms = LineUniforms {
            viewport: [100.0, 100.0],
            scale: [1.0, 1.0],
            translate: [0.0, 0.0],
            _padding: [0.0, 0.0],
        };
        let range = resident_visible_range(&points, 0..100, &uniforms, [40, 0, 10, 100], 4.0);
        assert!(range.start <= 39 && range.end >= 50);
        assert!(range.len() < 30);
        let moved = LineUniforms {
            scale: [2.0, 1.0],
            translate: [-50.0, 0.0],
            ..uniforms
        };
        let range = resident_visible_range(&points, 0..100, &moved, [40, 0, 10, 100], 4.0);
        assert!(range.start <= 44 && range.end >= 50);
        assert!(range.len() < 20);
        assert!(
            resident_visible_range(&points, 0..100, &uniforms, [200, 0, 10, 100], 4.0).is_empty()
        );
        assert!(
            !resident_visible_range(&points, 0..100, &uniforms, [110, 0, 10, 100], 20.0).is_empty()
        );
        for point in &mut points {
            point[0] = 100.0 - point[0];
        }
        let reversed = resident_visible_range(&points, 0..100, &uniforms, [40, 0, 10, 100], 4.0);
        assert!(reversed.start <= 49 && reversed.end >= 60);
        assert!(reversed.len() < 30);
    }

    fn scene_with_plot_area(plot_area: [u32; 4]) -> PreparedScene {
        PreparedScene {
            heatmaps: Vec::new(),
            palette: PaletteUniforms {
                colors: [[0.0; 4]; crate::geometry::PALETTE_CAPACITY],
            },
            solid_vertices: Vec::new(),
            axis_ranges: Vec::new(),
            layer_ranges: Vec::new(),
            draw_groups: Vec::new(),
            line_segments: Vec::new(),
            compact_line_segments: Vec::new(),
            line_draws: Vec::new(),
            resident_full_coverage: false,
            resident_points: Vec::new(),
            resident_styles: Vec::new(),
            resident_lods: Vec::new(),
            raw_points: 0,
            line_uniforms: LineUniforms {
                viewport: [800.0, 600.0],
                scale: [1.0, 1.0],
                translate: [0.0, 0.0],
                _padding: [0.0, 0.0],
            },
            marker_instances: Vec::new(),
            marker_uniforms: MarkerUniforms {
                viewport: [800.0, 600.0],
                translate: [0.0, 0.0],
                scale: [1.0, 1.0],
                _padding: [0.0; 2],
            },
            clear_color: [1.0; 4],
            plot_area,
        }
    }

    #[test]
    fn identical_dense_frames_skip_only_when_all_visual_inputs_match() {
        use crate::geometry::{LineSceneKind, LineSceneRange, ResidentLineStyle, SceneDrawGroup};
        let mut scene = scene_with_plot_area([0, 0, 800, 600]);
        scene.draw_groups.push(SceneDrawGroup {
            axes: None,
            dynamic_data: false,
            multisample: false,
            pane_id: "main".into(),
            scissor: scene.plot_area,
            grid_solid: 0..0,
            data_solid: 0..0,
            line: 0..0,
            compact_line: 0..0,
            line_draws: 0..32,
            marker: 0..0,
            overlay_solid: 0..0,
        });
        scene.line_draws = (0..32)
            .map(|style| LineSceneRange {
                kind: LineSceneKind::Resident(style),
                range: 0..1,
            })
            .collect();
        scene.resident_styles = vec![ResidentLineStyle::default(); 32 * 6];
        scene.solid_vertices.push(SolidVertex {
            position: [0.0; 2],
            color: [1.0; 4],
            ..Default::default()
        });
        let frame = presented_frame::PresentedFrame::capture(&scene, 7).unwrap();
        assert!(frame.matches(&scene.clone(), 7));
        // Uploads can replace point values in the same GPU allocation.
        assert!(!frame.matches(&scene, 8));
        type Mutation = Box<dyn Fn(&mut PreparedScene)>;
        let mutations: Vec<Mutation> = vec![
            Box::new(|s| s.line_uniforms.scale[0] = f32::from_bits(1.0_f32.to_bits() + 1)),
            Box::new(|s| s.line_uniforms.translate[0] = 0.001),
            Box::new(|s| s.line_uniforms.viewport[0] += 1.0),
            Box::new(|s| s.palette.colors[0][0] = 0.5),
            Box::new(|s| s.resident_styles[0].width = 3.0),
            Box::new(|s| s.solid_vertices[0].color[0] = 0.5),
            Box::new(|s| s.clear_color[0] = 0.5),
            Box::new(|s| s.draw_groups[0].scissor[0] += 1),
            Box::new(|s| s.draw_groups[0].overlay_solid = 0..1),
            Box::new(|s| s.line_draws.swap(0, 1)),
            Box::new(|s| s.line_draws[0].range = 0..2),
        ];
        for change in mutations {
            let mut changed = scene.clone();
            change(&mut changed);
            assert!(!frame.matches(&changed, 7));
        }
        scene.line_draws[0].kind = LineSceneKind::Expanded;
        assert!(presented_frame::PresentedFrame::capture(&scene, 7).is_none());
    }

    #[test]
    fn generated_scene_cache_matches_path_key_and_metrics() {
        let metrics = RenderMetrics::new(800, 600, 2.0);
        let cache = GeneratedSceneCache {
            path: "native-scene",
            cached_path: "native-scene-cached",
            cache_key: 7,
            metrics,
            geometry_metrics: metrics,
            scene: scene_with_plot_area([0, 0, 800, 600]),
            buffers_current: true,
            overlays_current: true,
        };

        assert!(cache.matches("native-scene", 7, metrics));
        assert!(!cache.matches("other-scene", 7, metrics));
        assert!(!cache.matches("native-scene", 8, metrics));
        assert!(!cache.matches("native-scene", 7, RenderMetrics::new(801, 600, 2.0)));
    }

    #[test]
    fn frame_stats_count_expanded_and_compact_line_segments() {
        let metrics = RenderMetrics::new(800, 600, 1.0);
        let mut stats = RendererFrameStats::new(metrics);
        let mut scene = scene_with_plot_area([0, 0, 800, 600]);
        scene.raw_points = 7;
        scene.line_segments.push(LineSegmentInstance {
            previous: [0.0, 0.0],
            start: [0.0, 0.0],
            end: [1.0, 1.0],
            next: [1.0, 1.0],
            color: [1.0, 0.0, 0.0, 1.0],
            width: 1.0,
            antialias: 0.5,
            caps: [1.0, 1.0],
            join: [0.0, 2.0],
        });
        scene
            .compact_line_segments
            .push(CompactLineSegmentInstance {
                start: [2.0, 2.0],
                end: [3.0, 3.0],
                color: [0.0, 1.0, 0.0, 1.0],
                width: 1.0,
                antialias: 0.5,
            });

        stats.set_scene_counts(&scene);

        assert_eq!(stats.line_segments, 2);
        assert_eq!(stats.raw_points, 7);
    }
}
