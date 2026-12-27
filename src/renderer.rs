mod cells;
pub(crate) mod emphasis;
mod frame_pipeline;
mod heatmap;
mod points;
mod upload_batch;
use std::cell::OnceCell;
mod pan_cache;
pub(crate) mod pane_axes;
mod pie;
mod presented_frame;
mod programs;
mod reveal;
mod scene_buffers;
use std::rc::Rc;
use std::sync::{
    Arc,
    atomic::{AtomicBool, Ordering},
};
use wasm_bindgen::JsValue;
use web_sys::{HtmlCanvasElement, OffscreenCanvas};

use crate::geometry::{
    CompactLineSegmentInstance, FillInstance, LineQuadVertex, LineSegmentInstance, LineUniforms,
    MarkerInstance, MarkerUniforms, PaletteUniforms, PointLayer, PreparedScene, QuadVertex,
    RenderMetrics, SolidUniforms, SolidVertex,
};
use crate::gl::{Buffer, Gl, Pass, Target, Texture};
use crate::gpu::GpuContext;
use crate::timing::{elapsed_ms, now_ms};
use scene_buffers::SceneBuffers;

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
    pub fills: usize,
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
            fills: 0,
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

    fn add_tail_counts(&mut self, tail: &SceneTail) {
        let mut counts = Self::new(RenderMetrics::new(1, 1, 1.0));
        counts.set_scene_counts(&tail.scene);
        self.heatmap_cells += counts.heatmap_cells;
        self.fills += counts.fills;
        self.line_segments += counts.line_segments;
        self.marker_instances += counts.marker_instances;
        self.marker_point_bytes += counts.marker_point_bytes;
        self.marker_style_bytes += counts.marker_style_bytes;
        // Its series have their whole length.
        self.raw_points = counts.raw_points;
    }

    fn set_scene_counts(&mut self, scene: &PreparedScene) {
        self.heatmap_cells = scene
            .heatmaps
            .iter()
            .map(|strip| strip.grid.valid_count)
            .sum::<usize>()
            + scene.cells.len()
            + scene
                .cell_layers
                .iter()
                .filter_map(|layer| layer.grid.as_ref())
                .map(|grid| grid.count)
                .sum::<usize>();
        self.solid_vertices = scene.solid_vertices.len();
        self.fills = scene.fills.len();
        self.line_segments = scene.line_segments.len()
            + scene.compact_line_segments.len()
            + scene
                .line_draws
                .iter()
                .filter(|d| matches!(d.kind, crate::geometry::LineSceneKind::Resident(_)))
                .map(|d| d.range.len())
                .sum::<usize>();
        let points: usize = scene.point_layers.iter().map(PointLayer::len).sum();
        self.marker_instances = points + scene.marker_instances.len();
        self.marker_point_bytes = points * points::POINT_LAYOUT.stride
            + scene.marker_instances.len() * std::mem::size_of::<MarkerInstance>();
        self.marker_style_bytes =
            scene.point_layers.len() * 4 * std::mem::size_of::<MarkerInstance>();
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
    /// What the resident scene does not have for all views.
    live_buffers: SceneBuffers,
    pane_axes_frame: Option<pane_axes::PaneAxisFrame>,
    last_pan_uniforms: Option<LineUniforms>,
    pub(crate) pan_raster_build: bool,
    buffers: SceneBuffers,
    tails: Vec<SceneTail>,
    gpu: GpuContext,
    programs: programs::Programs,
    palette: Buffer,
    line_quad_buffer: Buffer,
    marker_quad_buffer: Buffer,
    generated_scene_cache: Option<GeneratedSceneCache>,
    /// The scene of very many points, while the chart shows one of a closer view.
    parked: Option<ParkedScene>,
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

/// Rows that came after the scene, at its scale. They let a chart grow without another scene.
struct SceneTail {
    scene: PreparedScene,
    buffers: SceneBuffers,
}

/// A scene that stays on the GPU without being shown.
struct ParkedScene {
    cache: GeneratedSceneCache,
    buffers: SceneBuffers,
    tails: Vec<SceneTail>,
}

/// One of the scenes that make up a frame.
struct ScenePart<'b, 's> {
    scene: &'s PreparedScene,
    buffers: &'b SceneBuffers,
    group: &'s crate::geometry::SceneDrawGroup,
    /// From the view for which the scene was built to the one that is shown.
    transform: Option<&'s pane_axes::PaneAxisTransform>,
    /// A tail moves with the resident scene.
    line_uniforms: &'s LineUniforms,
    /// Another part has everything but the points and cells.
    only_places: bool,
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
    points: points::Upload,
    grids: cells::GridUpload,
    heatmaps: heatmap::Upload,
    submission_done: Arc<AtomicBool>,
    cache: GeneratedSceneCache,
    small: bool,
    /// Whether the scene before stays on the GPU.
    park: bool,
    buffers: Vec<Buffer>,
    kind: usize,
    offset: usize,
}

const SCENE_UPLOAD_CHUNK_BYTES: usize = 4 * 1024 * 1024;
/// A scene up to this size goes to the GPU together with the frame that shows it.
const SMALL_SCENE_BYTES: usize = 1024 * 1024;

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

    /// `upload` tells whether the scene on its way to the GPU will still be of use.
    pub(crate) fn reuse_native_scene(&mut self, revision: u64, upload: bool) -> bool {
        let metrics = self.scene_metrics();
        let Some(cache) = self.generated_scene_cache.as_mut() else {
            return false;
        };
        if cache.path != "native-scene" || cache.metrics != metrics {
            return false;
        }
        cache.cache_key = revision;
        if !upload {
            self.native_scene_upload = None;
        }
        true
    }

    pub(crate) fn drop_scene_upload(&mut self) {
        self.native_scene_upload = None;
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

    pub(crate) fn has_scene(&self) -> bool {
        self.generated_scene_cache.is_some()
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
        park: bool,
    ) -> Result<(), String> {
        let limit = crate::gl::MAX_BUFFER_BYTES;
        let point_layers = scene.point_layers.iter();
        let points = point_layers.map(|layer| layer.len() * points::POINT_LAYOUT.stride);
        let mut total = 0;
        for bytes in [
            scene.solid_vertices.len() * std::mem::size_of::<SolidVertex>(),
            scene.line_segments.len() * std::mem::size_of::<LineSegmentInstance>(),
            scene.compact_line_segments.len() * std::mem::size_of::<CompactLineSegmentInstance>(),
            std::mem::size_of_val(scene.marker_instances.as_slice()),
            scene.resident_points.len() * 8,
            scene.resident_styles.len() * std::mem::size_of::<crate::geometry::ResidentLineStyle>(),
            scene.fills.len() * std::mem::size_of::<FillInstance>(),
            std::mem::size_of_val(scene.cells.as_slice()),
        ]
        .into_iter()
        .chain(points)
        {
            if bytes as u64 > limit {
                return Err(format!(
                    "Scene buffer needs {bytes} bytes, exceeding GPU limit {limit}"
                ));
            }
            total += bytes;
        }
        let textures = !scene.heatmaps.is_empty()
            || scene.cell_layers.iter().any(|layer| layer.grid.is_some());
        let small = total <= SMALL_SCENE_BYTES && !textures;
        self.native_scene_upload = Some(NativeSceneUpload {
            points: if small {
                points::Upload::default()
            } else {
                points::Upload::new(&self.gpu.gl, &scene)
            },
            grids: cells::GridUpload::default(),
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
            small,
            park: park && self.can_park(),
            buffers: Vec::with_capacity(upload_batch::SCENE_BUFFERS),
            kind: 0,
            offset: 0,
        });
        Ok(())
    }

    /// None means no matching upload; 0 publishes it, 1 continues, 2 waits for the GPU.
    pub(crate) fn upload_native_scene_step(&mut self, revision: u64) -> Option<u8> {
        let metrics = self.scene_metrics();
        let is_small = |upload: &mut NativeSceneUpload| {
            upload.small && upload.cache.matches("native-scene", revision, metrics)
        };
        if let Some(mut upload) = self.native_scene_upload.take_if(is_small) {
            // Waiting for the GPU here would cost a page with many charts most of its frames.
            if upload.park {
                self.park_scene();
            }
            self.install_heatmaps(&[], Vec::new());
            self.buffers.replace(&self.gpu.gl, &upload.cache.scene);
            for layer in &mut upload.cache.scene.point_layers {
                layer.centers = Vec::new();
            }
            self.publish_native_scene(upload.cache);
            return Some(0);
        }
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
        if upload.kind < upload_batch::SCENE_BUFFERS {
            let scene = &upload.cache.scene;
            let buffers: [&[u8]; upload_batch::SCENE_BUFFERS] = [
                bytemuck::cast_slice(&scene.solid_vertices),
                bytemuck::cast_slice(&scene.line_segments),
                bytemuck::cast_slice(&scene.compact_line_segments),
                bytemuck::cast_slice(&scene.marker_instances),
                bytemuck::cast_slice(&scene.resident_points),
                bytemuck::cast_slice(&scene.resident_styles),
                bytemuck::cast_slice(&scene.fills),
                bytemuck::cast_slice(&scene.cells),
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
                    let buffer = self.gpu.gl.vertex_buffer(bytes.len() as u64);
                    upload.buffers.push(buffer);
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
        let gl = &self.gpu.gl;
        if !upload.points.step(&mut upload.cache.scene)
            || !upload.grids.step(gl, &mut upload.cache.scene)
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
        if upload.park {
            self.park_scene();
        }
        self.install_heatmaps(&upload.cache.scene.heatmaps, upload.heatmaps.tiles);
        let mut buffers = upload.buffers.into_iter();
        let mut next = || buffers.next().unwrap();
        self.buffers = SceneBuffers {
            solids: next(),
            segments: next(),
            compact_segments: next(),
            markers: next(),
            points: next(),
            styles: next(),
            fills: next(),
            cells: next(),
            cell_styles: cells::styles(&self.gpu.gl, &upload.cache.scene),
            cell_grids: upload.grids.textures,
            point_layers: upload.points.buffers,
        };
        self.publish_native_scene(upload.cache);
        Some(0)
    }

    /// The textures of large heatmaps belong to the shown scene only.
    fn can_park(&self) -> bool {
        self.has_resident_scene()
            && self
                .generated_scene_cache
                .as_ref()
                .is_some_and(|cache| cache.scene.heatmaps.is_empty())
    }

    /// Puts the shown scene aside, as another one follows.
    fn park_scene(&mut self) {
        if let Some(cache) = self.generated_scene_cache.take() {
            let buffers = SceneBuffers::new(&self.gpu.gl);
            self.parked = Some(ParkedScene {
                cache,
                buffers: std::mem::replace(&mut self.buffers, buffers),
                tails: std::mem::take(&mut self.tails),
            });
        }
    }

    /// Shows the scene again that was put aside. Not if the surface has changed meanwhile. `upload`
    /// as in `reuse_native_scene`.
    pub(crate) fn unpark_scene(&mut self, upload: bool) -> bool {
        let Some(parked) = self.parked.take() else {
            return false;
        };
        if parked.cache.metrics != self.scene_metrics() {
            return false;
        }
        if !upload {
            self.native_scene_upload = None;
        }
        self.buffers = parked.buffers;
        self.publish_native_scene(parked.cache);
        self.tails = parked.tails;
        true
    }

    pub(crate) fn drop_parked_scene(&mut self) {
        self.parked = None;
    }

    pub(crate) fn has_parked_scene(&self) -> bool {
        self.parked.is_some()
    }

    /// The resident scene, or the one that waits aside, and the surface that it was made for.
    pub(crate) fn resident_scene(&self, parked: bool) -> Option<(&PreparedScene, RenderMetrics)> {
        let cache = if parked {
            &self.parked.as_ref()?.cache
        } else {
            self.generated_scene_cache.as_ref()?
        };
        Some((&cache.scene, cache.geometry_metrics))
    }

    /// Shows a scene whose buffers are there from now on.
    fn publish_native_scene(&mut self, cache: GeneratedSceneCache) {
        self.tails.clear();
        self.invalidate_data();
        self.upload_scene_uniforms(&cache.scene);
        if let Some(raster) = self.pan_raster.as_mut() {
            raster.invalidate(true);
        }
        self.pan_raster_build = true;
        self.generated_scene_cache = Some(cache);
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
            buffers: SceneBuffers::new(gl),
            tails: Vec::new(),
            pane_axes_overlays: gl.vertex_buffer(0),
            live_buffers: SceneBuffers::new(gl),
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
            gpu,
            pie_msaa: None,
            generated_scene_cache: None,
            parked: None,
            native_scene_upload: None,
            frame_pipeline: frame_pipeline::FramePipeline::default(),
        }
    }

    pub(crate) fn check_context(&self) -> Result<(), JsValue> {
        if self.gpu.gl.is_lost() {
            return Err(JsValue::from_str("The WebGL context is lost"));
        }
        Ok(())
    }

    /// Start over on the restored context. The caller prepares its scene again.
    pub(crate) fn restore_context(&mut self) -> Result<(), JsValue> {
        let axis_navigation = self.axis_navigation.take();
        *self = Self::new_with_gpu(self.gpu.restored()?);
        self.axis_navigation = axis_navigation;
        Ok(())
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
                self.buffers.solids.write(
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

    fn count_scene(&self, scene: &PreparedScene, stats: &mut RendererFrameStats) {
        stats.set_scene_counts(scene);
        for tail in &self.tails {
            stats.add_tail_counts(tail);
        }
    }

    /// The displayed image stays as it is.
    pub(crate) fn keep_frame(&self) -> RendererFrameStats {
        let mut stats = RendererFrameStats::new(self.scene_metrics());
        stats.path = "native-input-pending";
        stats.surface_status = "unchanged";
        stats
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
                self.buffers.solids.replace(&cached.scene.solid_vertices);
                cached.overlays_current = true;
            }
            self.count_scene(&cached.scene, &mut stats);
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
        self.count_scene(&scene, &mut stats);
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
        self.buffers.solids.replace(&cache.scene.solid_vertices);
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
        self.count_scene(&cache.scene, &mut stats);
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
        if self.generated_scene_cache.is_none() {
            self.tails.clear();
        }
        if let Some(cache) = self.generated_scene_cache.as_mut() {
            let viewport = [metrics.width as f32, metrics.height as f32];
            cache.metrics = metrics;
            cache.scene.line_uniforms.viewport = viewport;
            cache.scene.marker_uniforms.viewport = viewport;
        }
        Ok(())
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
        for layer in &scene.cell_layers {
            if layer.grid.is_some() {
                self.programs.cell_grid();
            } else {
                self.programs.cells();
            }
        }
        if !scene.point_layers.is_empty() {
            self.programs.point();
        }
        if !scene.marker_instances.is_empty() {
            self.programs.marker();
        }
    }

    /// The data on the GPU changed, so no earlier image of it counts.
    fn invalidate_data(&mut self) {
        self.pane_axes_frame = None;
        self.geometry_epoch = self.geometry_epoch.wrapping_add(1);
        if let Some(raster) = self.reveal_raster.as_mut() {
            raster.dirty = true;
        }
    }

    /// Shows these rows after those of the resident scene and of its first `settled` tails. The
    /// scene is at the same scale.
    pub(crate) fn set_tail(&mut self, scene: PreparedScene, settled: usize) {
        self.invalidate_data();
        // While a chart grows, every frame has another scale, for which an image does not pay off.
        self.pan_raster_build = false;
        self.ensure_scene_programs(&scene);
        self.tails.truncate(settled + 1);
        let last = (self.tails.len() > settled).then(|| self.tails.pop());
        let mut buffers = match last.flatten() {
            Some(tail) => tail.buffers,
            None => SceneBuffers::new(&self.gpu.gl),
        };
        buffers.replace(&self.gpu.gl, &scene);
        // New values can stretch the range that the colors stand for.
        let resident = self.generated_scene_cache.as_mut();
        let resident = resident.map(|cache| (&mut cache.scene, &self.buffers));
        let tails = self.tails.iter_mut();
        let tails = tails.map(|tail| (&mut tail.scene, &tail.buffers));
        for (known, buffers) in resident.into_iter().chain(tails) {
            for (layer, style) in known.cell_layers.iter_mut().zip(&buffers.cell_styles) {
                let mut newer = scene.cell_layers.iter();
                if let Some(newer) = newer.find(|newer| newer.series == layer.series)
                    && newer.domain != layer.domain
                {
                    layer.domain = newer.domain;
                    cells::write_style(style, layer);
                }
            }
        }
        self.tails.push(SceneTail { scene, buffers });
    }

    fn upload_scene_uniforms(&self, scene: &PreparedScene) {
        self.ensure_scene_programs(scene);
        self.palette.write(0, &[scene.palette]);
    }

    fn upload_scene(&mut self, scene: &PreparedScene) {
        self.tails.clear();
        self.invalidate_data();
        if let Some(raster) = self.pan_raster.as_mut() {
            raster.invalidate(true);
        }
        self.pan_raster_build = true;
        let mut heatmaps = heatmap::Upload::default();
        while !self.upload_heatmap_step(&scene.heatmaps, &mut heatmaps) {}
        self.install_heatmaps(&scene.heatmaps, heatmaps.tiles);
        self.upload_scene_uniforms(scene);
        self.buffers.replace(&self.gpu.gl, scene);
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
                    self.draw_group_data(&mut pass, pane_index, scene, raster_hit, None, None);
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
        self.draw_solids_from(pass, &self.buffers.solids, vertices, uniforms);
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

    fn draw_fills<'a>(
        &'a self,
        pass: &mut Pass<'a>,
        buffers: &'a SceneBuffers,
        fills: std::ops::Range<usize>,
        uniforms: Option<SolidUniforms>,
        plot: [u32; 4],
    ) {
        if fills.is_empty() {
            return;
        }
        let mut uniforms = uniforms
            .unwrap_or_else(|| SolidUniforms::identity(pass.size().map(|size| size as f32)));
        // A scene can outlive the size of its plot, so the fade gets the current one.
        uniforms.plot = [plot[1], plot[1] + plot[3].max(1)]
            .map(|pixel| 1.0 - pixel as f32 / uniforms.viewport[1] * 2.0);
        pass.program(self.programs.fill(), bytemuck::cast(uniforms), true);
        pass.block(&self.palette);
        pass.vertices(0, &buffers.fills, 0);
        pass.draw_instances(4, fills);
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

    /// Draws the series of a group, and with them the rows that came after the scene.
    /// `live` has the series that the scene does not have for this view.
    fn draw_group_data<'a>(
        &'a self,
        pass: &mut Pass<'a>,
        index: usize,
        scene: &PreparedScene,
        raster_hit: bool,
        transform: Option<&pane_axes::PaneAxisTransform>,
        live: Option<&PreparedScene>,
    ) {
        let group = &scene.draw_groups[index];
        let line_uniforms = transform.map_or(&scene.line_uniforms, |t| &t.line_uniforms);
        let part = |scene, buffers, group| ScenePart {
            scene,
            buffers,
            group,
            transform,
            line_uniforms,
            only_places: live.is_some(),
        };
        let mut parts = vec![part(scene, &self.buffers, group)];
        parts.extend(self.tails.iter().filter_map(|tail| {
            let group = tail.scene.draw_groups.get(index)?;
            Some(part(&tail.scene, &tail.buffers, group))
        }));
        if let Some(live) = live {
            parts.push(ScenePart {
                transform: None,
                line_uniforms: &live.line_uniforms,
                only_places: false,
                ..part(live, &self.live_buffers, &live.draw_groups[index])
            });
        }

        self.draw_heatmaps(pass, group, scene);
        if !group.multisample {
            let single = group.fill.is_empty() || group.data_solid.is_empty();
            if single && parts.len() == 1 && scene.cell_layers.is_empty() {
                let uniforms = transform.map(|transform| transform.solid_uniforms);
                self.draw_fills(
                    pass,
                    &self.buffers,
                    group.fill.clone(),
                    uniforms,
                    group.scissor,
                );
                self.draw_solids(pass, group.data_solid.clone(), uniforms);
            } else {
                // Later series lie above earlier ones, whatever they are made of.
                let within = |range: &std::ops::Range<usize>, group: &std::ops::Range<usize>| {
                    let start = range.start.max(group.start);
                    start..range.end.min(group.end).max(start)
                };
                for layer in 0..scene.layer_ranges.len() {
                    for part in &parts {
                        let ScenePart {
                            scene,
                            buffers,
                            group,
                            ..
                        } = *part;
                        let uniforms = part.transform.map(|transform| transform.solid_uniforms);
                        self.draw_cells(pass, buffers, scene, [index, layer], uniforms);
                        if part.only_places {
                            continue;
                        }
                        let layer = &scene.layer_ranges[layer];
                        let plot = group.scissor;
                        self.draw_fills(
                            pass,
                            buffers,
                            within(&layer.fill, &group.fill),
                            uniforms,
                            plot,
                        );
                        let solids = within(&layer.solid, &group.data_solid);
                        self.draw_solids_from(pass, &buffers.solids, solids, uniforms);
                    }
                }
            }
        }

        if raster_hit {
            self.pan_raster.as_ref().unwrap().draw(self, pass);
        }
        for part in parts.iter().skip(usize::from(raster_hit)) {
            let ScenePart {
                scene,
                buffers,
                group: part_group,
                line_uniforms: uniforms,
                ..
            } = *part;
            if part.only_places {
                continue;
            }
            if part_group.line_draws.is_empty() {
                self.draw_expanded_segments(pass, buffers, part_group.line.clone(), uniforms);
                let compact = part_group.compact_line.clone();
                self.draw_compact_segments(pass, buffers, compact, uniforms);
            }
            for line_draw in &scene.line_draws[part_group.line_draws.clone()] {
                self.draw_line_range(pass, buffers, line_draw, scene, group.scissor, uniforms);
            }
        }

        for part in &parts {
            self.draw_markers(pass, part, index, group.scissor);
        }
    }

    fn draw_markers<'a>(
        &'a self,
        pass: &mut Pass<'a>,
        part: &ScenePart<'a, '_>,
        group: usize,
        scissor: [u32; 4],
    ) {
        let ScenePart { scene, buffers, .. } = *part;
        let uniforms = part
            .transform
            .map_or(&scene.marker_uniforms, |t| &t.marker_uniforms);
        for (series, layer) in scene.layer_ranges.iter().enumerate() {
            for (points, buffers) in scene.point_layers.iter().zip(&buffers.point_layers) {
                if points.series == series && points.group == group {
                    self.draw_points(pass, buffers, points, uniforms, scissor);
                }
            }
            let start = layer.marker.start.max(part.group.marker.start);
            let mut range = start..layer.marker.end.min(part.group.marker.end).max(start);
            if layer.marker_monotonic && scene.resident_full_coverage {
                // Search monotonic layers without touching resident buffers.
                range = marker_visible_range(&scene.marker_instances, range, uniforms, scissor);
            }
            if range.is_empty() || part.only_places {
                continue;
            }
            pass.program(self.programs.marker(), bytemuck::cast(*uniforms), true);
            pass.block(&self.palette);
            pass.vertices(0, &self.marker_quad_buffer, 0);
            pass.vertices(1, &buffers.markers, 0);
            pass.draw_instances(6, range);
        }
    }

    fn draw_expanded_segments<'a>(
        &'a self,
        pass: &mut Pass<'a>,
        buffers: &'a SceneBuffers,
        segments: std::ops::Range<usize>,
        uniforms: &LineUniforms,
    ) {
        if segments.is_empty() {
            return;
        }
        pass.program(self.programs.line(), bytemuck::cast(*uniforms), true);
        pass.block(&self.palette);
        pass.vertices(0, &self.line_quad_buffer, 0);
        pass.vertices(1, &buffers.segments, 0);
        pass.draw_instances(6, segments);
    }

    fn draw_compact_segments<'a>(
        &'a self,
        pass: &mut Pass<'a>,
        buffers: &'a SceneBuffers,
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
        pass.vertices(1, &buffers.compact_segments, 0);
        pass.draw_instances(6, segments);
    }

    fn draw_resident_segments<'a>(
        &'a self,
        pass: &mut Pass<'a>,
        buffers: &'a SceneBuffers,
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
            pass.vertices(corner, &buffers.points, corner * 8);
        }
        pass.vertices(
            4,
            &buffers.styles,
            style * 6 * std::mem::size_of::<crate::geometry::ResidentLineStyle>(),
        );
        pass.draw_instances(4, segments);
    }

    fn draw_line_range<'a>(
        &'a self,
        pass: &mut Pass<'a>,
        buffers: &'a SceneBuffers,
        line_draw: &crate::geometry::LineSceneRange,
        scene: &PreparedScene,
        scissor: [u32; 4],
        uniforms: &LineUniforms,
    ) {
        match line_draw.kind {
            crate::geometry::LineSceneKind::Resident(style) => {
                for range in resident_ranges(scene, style, &line_draw.range, uniforms, scissor) {
                    self.draw_resident_segments(pass, buffers, style, range, uniforms);
                }
            }
            crate::geometry::LineSceneKind::Expanded => {
                self.draw_expanded_segments(pass, buffers, line_draw.range.clone(), uniforms);
            }
            crate::geometry::LineSceneKind::Compact => {
                self.draw_compact_segments(pass, buffers, line_draw.range.clone(), uniforms);
            }
        }
    }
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

/// The segments of a resident line in view, with the detail that its scale needs.
fn resident_ranges(
    scene: &PreparedScene,
    style: usize,
    all: &std::ops::Range<usize>,
    uniforms: &LineUniforms,
    scissor: [u32; 4],
) -> Vec<std::ops::Range<usize>> {
    let level = scene.resident_lods.get(style).and_then(|levels| {
        levels.iter().find(|level| {
            let fits = |axis: usize| uniforms.scale[axis].abs() <= level.max_scale[axis];
            fits(0) && fits(1)
        })
    });
    let range = level.map_or(all, |level| &level.range);
    let padding = scene.resident_styles.get(style * 6).map_or(4.0, |style| {
        (style.width * 0.5 * style.join[1].max(1.0) + style.antialias + 1.0).max(4.0)
    });
    match scene.resident_boxes.get(style) {
        Some(boxes) if !boxes.is_empty() => {
            resident_visible_boxes(boxes, range, uniforms, scissor, padding)
        }
        _ => vec![resident_visible_range(
            &scene.resident_points,
            range.clone(),
            uniforms,
            scissor,
            padding,
        )],
    }
}

fn resident_visible_boxes(
    boxes: &[crate::geometry::ResidentLineBox],
    range: &std::ops::Range<usize>,
    uniforms: &LineUniforms,
    scissor: [u32; 4],
    padding: f32,
) -> Vec<std::ops::Range<usize>> {
    let view = [0, 1].map(|axis| {
        let start = scissor[axis] as f32;
        [start - padding, start + scissor[axis + 2] as f32 + padding]
    });
    let first = boxes.partition_point(|line| line.range.start < range.start);
    let mut visible: Vec<std::ops::Range<usize>> = Vec::new();
    for line in &boxes[first..] {
        if line.range.end > range.end {
            break;
        }
        let shown = (0..2).all(|axis| {
            let [a, b] = [line.min[axis], line.max[axis]]
                .map(|value| value * uniforms.scale[axis] + uniforms.translate[axis]);
            a.max(b) >= view[axis][0] && a.min(b) <= view[axis][1]
        });
        if !shown {
            continue;
        }
        match visible.last_mut() {
            Some(last) if last.end == line.range.start => last.end = line.range.end,
            _ => visible.push(line.range.clone()),
        }
    }
    visible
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

    #[test]
    fn boxes_outside_the_view_are_not_drawn() {
        let boxes: Vec<_> = (0..10_u16)
            .map(|index| {
                let x = f32::from(index) * 10.0;
                let start = 100 + usize::from(index) * 8;
                crate::geometry::ResidentLineBox {
                    range: start..start + 8,
                    min: [x, if index == 4 { 500.0 } else { 0.0 }],
                    max: [x + 10.0, if index == 4 { 600.0 } else { 20.0 }],
                }
            })
            .collect();
        let uniforms = LineUniforms {
            viewport: [100.0, 100.0],
            scale: [2.0, 1.0],
            translate: [-60.0, 5.0],
            _padding: [0.0; 2],
        };
        let visible =
            |range| resident_visible_boxes(&boxes, &range, &uniforms, [10, 0, 50, 100], 1.0);
        // x from 34.5 to 60.5, without the box far below the view.
        assert_eq!(visible(100..180), vec![124..132, 140..156]);
        assert_eq!(visible(132..148), vec![140..148]);
        assert!(visible(180..180).is_empty());
    }

    fn scene_with_plot_area(plot_area: [u32; 4]) -> PreparedScene {
        PreparedScene {
            heatmaps: Vec::new(),
            cells: Vec::new(),
            cell_layers: Vec::new(),
            palette: PaletteUniforms {
                colors: [[0.0; 4]; crate::geometry::PALETTE_CAPACITY],
            },
            solid_vertices: Vec::new(),
            fills: Vec::new(),
            axis_ranges: Vec::new(),
            layer_ranges: Vec::new(),
            layer_ids: Vec::new(),
            dimmed_layers: Vec::new(),
            draw_groups: Vec::new(),
            line_segments: Vec::new(),
            compact_line_segments: Vec::new(),
            line_draws: Vec::new(),
            resident_full_coverage: false,
            resident_points: Vec::new(),
            resident_styles: Vec::new(),
            resident_lods: Vec::new(),
            resident_boxes: Vec::new(),
            resident_limits: Vec::new(),
            raw_points: 0,
            line_uniforms: LineUniforms {
                viewport: [800.0, 600.0],
                scale: [1.0, 1.0],
                translate: [0.0, 0.0],
                _padding: [0.0, 0.0],
            },
            point_layers: Vec::new(),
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
            fill: 0..0,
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
