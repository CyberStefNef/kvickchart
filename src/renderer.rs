use wasm_bindgen::JsValue;
use web_sys::{HtmlCanvasElement, OffscreenCanvas};

use crate::geometry::{
    CompactLineSegmentInstance, LineQuadVertex, LineSegmentInstance, LineUniforms, MarkerInstance,
    MarkerUniforms, PaletteUniforms, PreparedScene, QuadVertex, RenderMetrics, SolidUniforms,
    SolidVertex,
};
use crate::gpu::{GpuContext, WebGpuDevice};
use crate::timing::{elapsed_ms, now_ms};

#[derive(Clone, Debug, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RendererFrameStats {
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
    pub raw_points: usize,
    pub palette_upload_slots: usize,
    pub presented: bool,
    pub surface_status: &'static str,
}

impl RendererFrameStats {
    fn new(metrics: RenderMetrics) -> Self {
        Self {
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
            raw_points: 0,
            palette_upload_slots: 0,
            presented: false,
            surface_status: "not-started",
        }
    }

    fn set_scene_counts(&mut self, scene: &PreparedScene) {
        self.solid_vertices = scene.solid_vertices.len();
        self.line_segments = scene.line_segments.len() + scene.compact_line_segments.len();
        self.marker_instances = scene.marker_instances.len();
        self.raw_points = scene.raw_points;
    }
}

pub struct ChartRenderer {
    gpu: GpuContext,
    device: WebGpuDevice,
    solid_pipeline: wgpu::RenderPipeline,
    solid_bind_group: wgpu::BindGroup,
    solid_uniform_buffer: wgpu::Buffer,
    line_pipeline: wgpu::RenderPipeline,
    line_bind_group: wgpu::BindGroup,
    compact_line_pipeline: wgpu::RenderPipeline,
    compact_line_bind_group: wgpu::BindGroup,
    line_uniform_buffer: wgpu::Buffer,
    marker_pipeline: wgpu::RenderPipeline,
    marker_bind_group: wgpu::BindGroup,
    marker_uniform_buffer: wgpu::Buffer,
    #[allow(dead_code)]
    palette_buffer: wgpu::Buffer,
    line_quad_buffer: wgpu::Buffer,
    marker_quad_buffer: wgpu::Buffer,
    solid_vertex_buffer: wgpu::Buffer,
    solid_vertex_capacity: wgpu::BufferAddress,
    line_segment_buffer: wgpu::Buffer,
    line_segment_capacity: wgpu::BufferAddress,
    reduced_segment_buffer: wgpu::Buffer,
    reduced_segment_capacity: wgpu::BufferAddress,
    marker_instance_buffer: wgpu::Buffer,
    marker_instance_capacity: wgpu::BufferAddress,
    generated_scene_cache: Option<GeneratedSceneCache>,
}

struct GeneratedSceneCache {
    path: &'static str,
    cached_path: &'static str,
    cache_key: u64,
    metrics: RenderMetrics,
    scene: PreparedScene,
    buffers_current: bool,
}

impl GeneratedSceneCache {
    fn matches(&self, path: &'static str, cache_key: u64, metrics: RenderMetrics) -> bool {
        self.path == path && self.cache_key == cache_key && self.metrics == metrics
    }
}

#[derive(Clone, Debug)]
pub(crate) struct PanToPixelsPreview {
    pub pane_id: String,
    pub dx_pixels: f32,
    pub dy_pixels: f32,
}

impl ChartRenderer {
    pub async fn new(canvas: HtmlCanvasElement) -> Result<Self, JsValue> {
        let (device, gpu) = GpuContext::new(canvas).await?;
        Self::new_with_gpu(device, gpu)
    }

    pub async fn new_offscreen(
        canvas: OffscreenCanvas,
        width: u32,
        height: u32,
        device_pixel_ratio: f32,
    ) -> Result<Self, JsValue> {
        let (device, gpu) =
            GpuContext::new_offscreen(canvas, width, height, device_pixel_ratio).await?;
        Self::new_with_gpu(device, gpu)
    }

    fn new_with_gpu(device: WebGpuDevice, gpu: GpuContext) -> Result<Self, JsValue> {
        let palette_buffer = create_palette_buffer(device.device());
        let (solid_pipeline, solid_bind_group, solid_uniform_buffer) =
            create_solid_pipeline(device.device(), gpu.config.format, &palette_buffer);
        let (line_pipeline, line_bind_group, line_uniform_buffer) =
            create_line_pipeline(device.device(), gpu.config.format, &palette_buffer);
        let (compact_line_pipeline, compact_line_bind_group) = create_compact_line_pipeline(
            device.device(),
            gpu.config.format,
            &palette_buffer,
            &line_uniform_buffer,
        );
        let (marker_pipeline, marker_bind_group, marker_uniform_buffer) =
            create_marker_pipeline(device.device(), gpu.config.format, &palette_buffer);
        let line_quad_buffer =
            device.create_vertex_data_buffer("KvickChart Line Quad", &line_quad_vertices());
        let marker_quad_buffer =
            device.create_vertex_data_buffer("KvickChart Marker Quad", &marker_quad_vertices());

        let solid_vertex_buffer = device.create_vertex_buffer("KvickChart Solid Vertices", 4);
        let line_segment_buffer = device.create_vertex_buffer("KvickChart Line Segments", 4);
        let reduced_segment_buffer =
            device.create_vertex_buffer("KvickChart Reduced Line Segments", 4);
        let marker_instance_buffer = device.create_vertex_buffer("KvickChart Marker Instances", 4);
        Ok(Self {
            gpu,
            device,
            solid_pipeline,
            solid_bind_group,
            solid_uniform_buffer,
            line_pipeline,
            line_bind_group,
            compact_line_pipeline,
            compact_line_bind_group,
            line_uniform_buffer,
            marker_pipeline,
            marker_bind_group,
            marker_uniform_buffer,
            palette_buffer,
            line_quad_buffer,
            marker_quad_buffer,
            solid_vertex_buffer,
            solid_vertex_capacity: 4,
            line_segment_buffer,
            line_segment_capacity: 4,
            reduced_segment_buffer,
            reduced_segment_capacity: 4,
            marker_instance_buffer,
            marker_instance_capacity: 4,
            generated_scene_cache: None,
        })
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
        self.gpu.resize_to_canvas(self.device.device());
        let resize_ms = elapsed_ms(resize_start);
        let metrics = RenderMetrics::new(
            self.gpu.config.width,
            self.gpu.config.height,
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
            stats.set_scene_counts(&cached.scene);
            let result = self.render_scene(&cached.scene, &mut stats, None);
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
        let result = self.render_scene(&scene, &mut stats, None);
        if result.is_ok() {
            self.generated_scene_cache = Some(GeneratedSceneCache {
                path,
                cached_path,
                cache_key,
                metrics,
                scene,
                buffers_current: true,
            });
        }
        stats.total_ms = elapsed_ms(total_start);
        result?;
        Ok(stats)
    }

    pub(crate) fn render_generated_scene_pan_preview(
        &mut self,
        path: &'static str,
        cached_path: &'static str,
        cache_key: u64,
        preview: PanToPixelsPreview,
        build_scene: impl FnOnce(RenderMetrics) -> Result<PreparedScene, JsValue>,
    ) -> Result<RendererFrameStats, JsValue> {
        let total_start = now_ms();
        let resize_start = now_ms();
        self.gpu.resize_to_canvas(self.device.device());
        let resize_ms = elapsed_ms(resize_start);
        let metrics = RenderMetrics::new(
            self.gpu.config.width,
            self.gpu.config.height,
            self.gpu.device_pixel_ratio(),
        );
        let mut stats = RendererFrameStats::new(metrics);
        stats.path = "native-pan-preview";
        stats.resize_ms = resize_ms;

        let mut cache = match self.generated_scene_cache.take() {
            Some(cache) if cache.matches(path, cache_key, metrics) => cache,
            _ => {
                let scene_build_start = now_ms();
                let scene = build_scene(metrics)?;
                stats.scene_build_ms = elapsed_ms(scene_build_start);
                GeneratedSceneCache {
                    path,
                    cached_path,
                    cache_key,
                    metrics,
                    scene,
                    buffers_current: false,
                }
            }
        };

        let mut translated = cache.scene.clone();
        apply_pan_to_pixels_preview(&mut translated, metrics, &preview);

        let scene_upload_start = now_ms();
        self.upload_scene(&translated);
        stats.scene_upload_ms = elapsed_ms(scene_upload_start);
        stats.set_scene_counts(&translated);
        let result = self.render_scene(&translated, &mut stats, None);
        cache.buffers_current = false;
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
        self.gpu.resize_with_device_pixel_ratio(
            self.device.device(),
            width,
            height,
            device_pixel_ratio,
        );
        self.generated_scene_cache = None;
        Ok(())
    }

    pub fn backend(&self) -> wgpu::Backend {
        self.gpu.backend()
    }

    pub(crate) fn set_series_colors(
        &mut self,
        series_index: usize,
        color_override: Option<crate::coordinates::Color>,
        stroke_color: crate::coordinates::Color,
        fill_color: crate::coordinates::Color,
    ) {
        let palette_color = color_override.unwrap_or([0.0; 4]);
        if series_index < crate::geometry::PALETTE_CAPACITY {
            self.device.write_buffer(
                &self.palette_buffer,
                (series_index * std::mem::size_of::<crate::coordinates::Color>()) as u64,
                bytemuck::bytes_of(&palette_color),
            );
        }

        let solid_buffer = &self.solid_vertex_buffer;
        let line_buffer = &self.line_segment_buffer;
        let compact_line_buffer = &self.reduced_segment_buffer;
        let marker_buffer = &self.marker_instance_buffer;
        let device = &self.device;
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
            .is_some_and(|vertex| vertex.color != fill_color);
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
            for marker in &mut cache.scene.marker_instances[ranges.marker.clone()] {
                marker.color = fill_color;
            }
        }
        if !cache.buffers_current {
            return;
        }
        if solid_changed {
            write_buffer_range(
                device,
                solid_buffer,
                &cache.scene.solid_vertices,
                ranges.solid,
            );
        }
        if line_changed {
            write_buffer_range(device, line_buffer, &cache.scene.line_segments, ranges.line);
        }
        if compact_line_changed {
            write_buffer_range(
                device,
                compact_line_buffer,
                &cache.scene.compact_line_segments,
                ranges.compact_line,
            );
        }
        if marker_changed {
            write_buffer_range(
                device,
                marker_buffer,
                &cache.scene.marker_instances,
                ranges.marker,
            );
        }
    }

    fn upload_scene(&mut self, scene: &PreparedScene) {
        self.ensure_solid_capacity(scene.solid_vertices.len());
        self.ensure_line_capacity(scene.line_segments.len());
        self.ensure_reduced_capacity(scene.compact_line_segments.len());
        self.ensure_marker_capacity(scene.marker_instances.len());

        self.device
            .write_buffer(&self.palette_buffer, 0, bytemuck::bytes_of(&scene.palette));

        if !scene.solid_vertices.is_empty() {
            self.device.write_buffer(
                &self.solid_vertex_buffer,
                0,
                bytemuck::cast_slice(&scene.solid_vertices),
            );
        }

        self.device.write_buffer(
            &self.solid_uniform_buffer,
            0,
            bytemuck::bytes_of(&SolidUniforms {
                translate: [0.0, 0.0],
                _padding: [0.0, 0.0],
            }),
        );

        if !scene.line_segments.is_empty() {
            self.device.write_buffer(
                &self.line_segment_buffer,
                0,
                bytemuck::cast_slice(&scene.line_segments),
            );
        }

        if !scene.compact_line_segments.is_empty() {
            self.device.write_buffer(
                &self.reduced_segment_buffer,
                0,
                bytemuck::cast_slice(&scene.compact_line_segments),
            );
        }

        self.device.write_buffer(
            &self.line_uniform_buffer,
            0,
            bytemuck::bytes_of(&scene.line_uniforms),
        );

        if !scene.marker_instances.is_empty() {
            self.device.write_buffer(
                &self.marker_instance_buffer,
                0,
                bytemuck::cast_slice(&scene.marker_instances),
            );
        }

        self.device.write_buffer(
            &self.marker_uniform_buffer,
            0,
            bytemuck::bytes_of(&scene.marker_uniforms),
        );
    }

    fn render_scene(
        &mut self,
        scene: &PreparedScene,
        stats: &mut RendererFrameStats,
        reduced_segments: Option<usize>,
    ) -> Result<(), JsValue> {
        let surface_start = now_ms();
        let frame = match self.gpu.surface.get_current_texture() {
            wgpu::CurrentSurfaceTexture::Success(frame) => {
                stats.surface_status = "success";
                frame
            }
            wgpu::CurrentSurfaceTexture::Suboptimal(frame) => {
                stats.surface_status = "suboptimal";
                frame
            }
            wgpu::CurrentSurfaceTexture::Outdated => {
                self.gpu
                    .surface
                    .configure(self.device.device(), &self.gpu.config);
                match self.gpu.surface.get_current_texture() {
                    wgpu::CurrentSurfaceTexture::Success(frame) => {
                        stats.surface_status = "outdated-recovered";
                        frame
                    }
                    wgpu::CurrentSurfaceTexture::Suboptimal(frame) => {
                        stats.surface_status = "outdated-suboptimal";
                        frame
                    }
                    status => return Err(JsValue::from_str(&format!("{status:?}"))),
                }
            }
            wgpu::CurrentSurfaceTexture::Timeout => {
                stats.surface_status = "timeout";
                stats.surface_ms = elapsed_ms(surface_start);
                return Ok(());
            }
            wgpu::CurrentSurfaceTexture::Occluded => {
                stats.surface_status = "occluded";
                stats.surface_ms = elapsed_ms(surface_start);
                return Ok(());
            }
            status => return Err(JsValue::from_str(&format!("{status:?}"))),
        };
        stats.surface_ms = elapsed_ms(surface_start);

        let encode_start = now_ms();
        let view = frame
            .texture
            .create_view(&wgpu::TextureViewDescriptor::default());
        let mut encoder =
            self.device
                .device()
                .create_command_encoder(&wgpu::CommandEncoderDescriptor {
                    label: Some("KvickChart Render Encoder"),
                });

        {
            let color_attachment = Some(wgpu::RenderPassColorAttachment {
                view: &view,
                depth_slice: None,
                resolve_target: None,
                ops: wgpu::Operations {
                    load: wgpu::LoadOp::Clear(scene.clear_color),
                    store: wgpu::StoreOp::Store,
                },
            });
            let mut pass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
                label: Some("KvickChart Render Pass"),
                color_attachments: &[color_attachment],
                depth_stencil_attachment: None,
                timestamp_writes: None,
                occlusion_query_set: None,
                multiview_mask: None,
            });
            if scene.draw_groups.is_empty() {
                pass.set_scissor_rect(
                    scene.plot_area[0],
                    scene.plot_area[1],
                    scene.plot_area[2],
                    scene.plot_area[3],
                );

                if scene.grid_solid_len > 0 {
                    pass.set_pipeline(&self.solid_pipeline);
                    pass.set_bind_group(0, &self.solid_bind_group, &[]);
                    pass.set_vertex_buffer(0, self.solid_vertex_buffer.slice(..));
                    pass.draw(0..scene.grid_solid_len as u32, 0..1);
                }

                if scene.overlay_solid_len < scene.solid_vertices.len() {
                    pass.set_pipeline(&self.solid_pipeline);
                    pass.set_bind_group(0, &self.solid_bind_group, &[]);
                    pass.set_vertex_buffer(0, self.solid_vertex_buffer.slice(..));
                    pass.draw(
                        scene.overlay_solid_len as u32..scene.solid_vertices.len() as u32,
                        0..1,
                    );
                }

                if scene.line_draws.is_empty() && !scene.line_segments.is_empty() {
                    pass.set_pipeline(&self.line_pipeline);
                    pass.set_bind_group(0, &self.line_bind_group, &[]);
                    pass.set_vertex_buffer(0, self.line_quad_buffer.slice(..));
                    pass.set_vertex_buffer(1, self.line_segment_buffer.slice(..));
                    pass.draw(0..6, 0..scene.line_segments.len() as u32);
                }

                if scene.line_draws.is_empty() && !scene.compact_line_segments.is_empty() {
                    pass.set_pipeline(&self.compact_line_pipeline);
                    pass.set_bind_group(0, &self.compact_line_bind_group, &[]);
                    pass.set_vertex_buffer(0, self.line_quad_buffer.slice(..));
                    pass.set_vertex_buffer(1, self.reduced_segment_buffer.slice(..));
                    pass.draw(0..6, 0..scene.compact_line_segments.len() as u32);
                }

                for line_draw in &scene.line_draws {
                    self.draw_line_range(&mut pass, line_draw);
                }

                if let Some(segment_count) = reduced_segments
                    && segment_count > 0
                {
                    pass.set_pipeline(&self.compact_line_pipeline);
                    pass.set_bind_group(0, &self.compact_line_bind_group, &[]);
                    pass.set_vertex_buffer(0, self.line_quad_buffer.slice(..));
                    pass.set_vertex_buffer(1, self.reduced_segment_buffer.slice(..));
                    pass.draw(0..6, 0..segment_count as u32);
                }

                if !scene.marker_instances.is_empty() {
                    pass.set_pipeline(&self.marker_pipeline);
                    pass.set_bind_group(0, &self.marker_bind_group, &[]);
                    pass.set_vertex_buffer(0, self.marker_quad_buffer.slice(..));
                    pass.set_vertex_buffer(1, self.marker_instance_buffer.slice(..));
                    pass.draw(0..6, 0..scene.marker_instances.len() as u32);
                }

                if scene.grid_solid_len < scene.overlay_solid_len {
                    pass.set_pipeline(&self.solid_pipeline);
                    pass.set_bind_group(0, &self.solid_bind_group, &[]);
                    pass.set_vertex_buffer(0, self.solid_vertex_buffer.slice(..));
                    pass.draw(
                        scene.grid_solid_len as u32..scene.overlay_solid_len as u32,
                        0..1,
                    );
                }
            } else {
                for group in &scene.draw_groups {
                    pass.set_scissor_rect(
                        group.scissor[0],
                        group.scissor[1],
                        group.scissor[2],
                        group.scissor[3],
                    );

                    if group.grid_solid.start < group.grid_solid.end {
                        pass.set_pipeline(&self.solid_pipeline);
                        pass.set_bind_group(0, &self.solid_bind_group, &[]);
                        pass.set_vertex_buffer(0, self.solid_vertex_buffer.slice(..));
                        pass.draw(
                            group.grid_solid.start as u32..group.grid_solid.end as u32,
                            0..1,
                        );
                    }

                    if group.data_solid.start < group.data_solid.end {
                        pass.set_pipeline(&self.solid_pipeline);
                        pass.set_bind_group(0, &self.solid_bind_group, &[]);
                        pass.set_vertex_buffer(0, self.solid_vertex_buffer.slice(..));
                        pass.draw(
                            group.data_solid.start as u32..group.data_solid.end as u32,
                            0..1,
                        );
                    }

                    if group.line_draws.start < group.line_draws.end {
                        for line_draw in &scene.line_draws[group.line_draws.clone()] {
                            self.draw_line_range(&mut pass, line_draw);
                        }
                    } else if group.line.start < group.line.end {
                        pass.set_pipeline(&self.line_pipeline);
                        pass.set_bind_group(0, &self.line_bind_group, &[]);
                        pass.set_vertex_buffer(0, self.line_quad_buffer.slice(..));
                        pass.set_vertex_buffer(1, self.line_segment_buffer.slice(..));
                        pass.draw(0..6, group.line.start as u32..group.line.end as u32);
                    }

                    if group.line_draws.is_empty()
                        && group.compact_line.start < group.compact_line.end
                    {
                        pass.set_pipeline(&self.compact_line_pipeline);
                        pass.set_bind_group(0, &self.compact_line_bind_group, &[]);
                        pass.set_vertex_buffer(0, self.line_quad_buffer.slice(..));
                        pass.set_vertex_buffer(1, self.reduced_segment_buffer.slice(..));
                        pass.draw(
                            0..6,
                            group.compact_line.start as u32..group.compact_line.end as u32,
                        );
                    }

                    if group.marker.start < group.marker.end {
                        pass.set_pipeline(&self.marker_pipeline);
                        pass.set_bind_group(0, &self.marker_bind_group, &[]);
                        pass.set_vertex_buffer(0, self.marker_quad_buffer.slice(..));
                        pass.set_vertex_buffer(1, self.marker_instance_buffer.slice(..));
                        pass.draw(0..6, group.marker.start as u32..group.marker.end as u32);
                    }

                    if group.overlay_solid.start < group.overlay_solid.end {
                        pass.set_pipeline(&self.solid_pipeline);
                        pass.set_bind_group(0, &self.solid_bind_group, &[]);
                        pass.set_vertex_buffer(0, self.solid_vertex_buffer.slice(..));
                        pass.draw(
                            group.overlay_solid.start as u32..group.overlay_solid.end as u32,
                            0..1,
                        );
                    }
                }
            }
        }
        stats.encode_ms = elapsed_ms(encode_start);

        let submit_start = now_ms();
        self.device
            .queue()
            .submit(std::iter::once(encoder.finish()));
        frame.present();
        stats.submit_present_ms = elapsed_ms(submit_start);
        stats.presented = true;

        Ok(())
    }

    fn draw_line_range<'a>(
        &'a self,
        pass: &mut wgpu::RenderPass<'a>,
        line_draw: &crate::geometry::LineSceneRange,
    ) {
        match line_draw.kind {
            crate::geometry::LineSceneKind::Expanded => {
                pass.set_pipeline(&self.line_pipeline);
                pass.set_bind_group(0, &self.line_bind_group, &[]);
                pass.set_vertex_buffer(0, self.line_quad_buffer.slice(..));
                pass.set_vertex_buffer(1, self.line_segment_buffer.slice(..));
                pass.draw(
                    0..6,
                    line_draw.range.start as u32..line_draw.range.end as u32,
                );
            }
            crate::geometry::LineSceneKind::Compact => {
                pass.set_pipeline(&self.compact_line_pipeline);
                pass.set_bind_group(0, &self.compact_line_bind_group, &[]);
                pass.set_vertex_buffer(0, self.line_quad_buffer.slice(..));
                pass.set_vertex_buffer(1, self.reduced_segment_buffer.slice(..));
                pass.draw(
                    0..6,
                    line_draw.range.start as u32..line_draw.range.end as u32,
                );
            }
        }
    }

    fn ensure_solid_capacity(&mut self, vertex_count: usize) {
        let bytes = (vertex_count * std::mem::size_of::<SolidVertex>()).max(4) as u64;
        if bytes > self.solid_vertex_capacity {
            self.solid_vertex_capacity = grow_capacity(bytes);
            self.solid_vertex_buffer = self
                .device
                .create_vertex_buffer("KvickChart Solid Vertices", self.solid_vertex_capacity);
        }
    }

    fn ensure_line_capacity(&mut self, segment_count: usize) {
        let bytes = (segment_count * std::mem::size_of::<LineSegmentInstance>()).max(4) as u64;
        if bytes > self.line_segment_capacity {
            self.line_segment_capacity = grow_capacity(bytes);
            self.line_segment_buffer = self
                .device
                .create_vertex_buffer("KvickChart Line Segments", self.line_segment_capacity);
        }
    }

    fn ensure_reduced_capacity(&mut self, segment_count: usize) {
        let bytes =
            (segment_count * std::mem::size_of::<CompactLineSegmentInstance>()).max(4) as u64;
        if bytes > self.reduced_segment_capacity {
            self.reduced_segment_capacity = grow_capacity(bytes);
            self.reduced_segment_buffer = self.device.create_vertex_buffer(
                "KvickChart Reduced Line Segments",
                self.reduced_segment_capacity,
            );
        }
    }

    fn ensure_marker_capacity(&mut self, instance_count: usize) {
        let bytes = (instance_count * std::mem::size_of::<MarkerInstance>()).max(4) as u64;
        if bytes > self.marker_instance_capacity {
            self.marker_instance_capacity = grow_capacity(bytes);
            self.marker_instance_buffer = self
                .device
                .create_vertex_buffer("KvickChart Marker Instances", self.marker_instance_capacity);
        }
    }
}

fn write_buffer_range<T: bytemuck::Pod>(
    device: &WebGpuDevice,
    buffer: &wgpu::Buffer,
    values: &[T],
    range: std::ops::Range<usize>,
) {
    if range.is_empty() {
        return;
    }
    device.write_buffer(
        buffer,
        (range.start * std::mem::size_of::<T>()) as u64,
        bytemuck::cast_slice(&values[range]),
    );
}

fn create_palette_buffer(device: &wgpu::Device) -> wgpu::Buffer {
    device.create_buffer(&wgpu::BufferDescriptor {
        label: Some("KvickChart Palette Uniforms"),
        size: std::mem::size_of::<PaletteUniforms>() as u64,
        usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
        mapped_at_creation: false,
    })
}

fn palette_bind_group_layout_entry(binding: u32) -> wgpu::BindGroupLayoutEntry {
    wgpu::BindGroupLayoutEntry {
        binding,
        visibility: wgpu::ShaderStages::VERTEX_FRAGMENT,
        ty: wgpu::BindingType::Buffer {
            ty: wgpu::BufferBindingType::Uniform,
            has_dynamic_offset: false,
            min_binding_size: None,
        },
        count: None,
    }
}

fn create_solid_pipeline(
    device: &wgpu::Device,
    format: wgpu::TextureFormat,
    palette_buffer: &wgpu::Buffer,
) -> (wgpu::RenderPipeline, wgpu::BindGroup, wgpu::Buffer) {
    let shader = device.create_shader_module(wgpu::ShaderModuleDescriptor {
        label: Some("KvickChart Solid Shader"),
        source: wgpu::ShaderSource::Wgsl(include_str!("shaders/solid.wgsl").into()),
    });

    let solid_uniform_buffer = device.create_buffer(&wgpu::BufferDescriptor {
        label: Some("KvickChart Solid Uniforms"),
        size: std::mem::size_of::<SolidUniforms>() as u64,
        usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
        mapped_at_creation: false,
    });

    let bind_group_layout = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
        label: Some("KvickChart Solid Bind Group Layout"),
        entries: &[
            wgpu::BindGroupLayoutEntry {
                binding: 0,
                visibility: wgpu::ShaderStages::VERTEX,
                ty: wgpu::BindingType::Buffer {
                    ty: wgpu::BufferBindingType::Uniform,
                    has_dynamic_offset: false,
                    min_binding_size: None,
                },
                count: None,
            },
            palette_bind_group_layout_entry(1),
        ],
    });

    let bind_group = device.create_bind_group(&wgpu::BindGroupDescriptor {
        label: Some("KvickChart Solid Bind Group"),
        layout: &bind_group_layout,
        entries: &[
            wgpu::BindGroupEntry {
                binding: 0,
                resource: solid_uniform_buffer.as_entire_binding(),
            },
            wgpu::BindGroupEntry {
                binding: 1,
                resource: palette_buffer.as_entire_binding(),
            },
        ],
    });

    let layout = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
        label: Some("KvickChart Solid Pipeline Layout"),
        bind_group_layouts: &[Some(&bind_group_layout)],
        immediate_size: 0,
    });

    let pipeline = device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
        label: Some("KvickChart Solid Pipeline"),
        layout: Some(&layout),
        vertex: wgpu::VertexState {
            module: &shader,
            entry_point: Some("vs_main"),
            buffers: &[SolidVertex::layout()],
            compilation_options: Default::default(),
        },
        primitive: wgpu::PrimitiveState {
            topology: wgpu::PrimitiveTopology::TriangleList,
            ..Default::default()
        },
        depth_stencil: None,
        multisample: wgpu::MultisampleState::default(),
        fragment: Some(wgpu::FragmentState {
            module: &shader,
            entry_point: Some("fs_main"),
            targets: &[Some(wgpu::ColorTargetState {
                format,
                blend: Some(premultiplied_alpha_blend()),
                write_mask: wgpu::ColorWrites::ALL,
            })],
            compilation_options: Default::default(),
        }),
        multiview_mask: None,
        cache: None,
    });

    (pipeline, bind_group, solid_uniform_buffer)
}

fn create_line_pipeline(
    device: &wgpu::Device,
    format: wgpu::TextureFormat,
    palette_buffer: &wgpu::Buffer,
) -> (wgpu::RenderPipeline, wgpu::BindGroup, wgpu::Buffer) {
    let shader = device.create_shader_module(wgpu::ShaderModuleDescriptor {
        label: Some("KvickChart Line Shader"),
        source: wgpu::ShaderSource::Wgsl(include_str!("shaders/line.wgsl").into()),
    });

    let line_uniform_buffer = device.create_buffer(&wgpu::BufferDescriptor {
        label: Some("KvickChart Line Uniforms"),
        size: std::mem::size_of::<LineUniforms>() as u64,
        usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
        mapped_at_creation: false,
    });

    let bind_group_layout = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
        label: Some("KvickChart Line Bind Group Layout"),
        entries: &[
            wgpu::BindGroupLayoutEntry {
                binding: 0,
                visibility: wgpu::ShaderStages::VERTEX,
                ty: wgpu::BindingType::Buffer {
                    ty: wgpu::BufferBindingType::Uniform,
                    has_dynamic_offset: false,
                    min_binding_size: None,
                },
                count: None,
            },
            palette_bind_group_layout_entry(1),
        ],
    });

    let bind_group = device.create_bind_group(&wgpu::BindGroupDescriptor {
        label: Some("KvickChart Line Bind Group"),
        layout: &bind_group_layout,
        entries: &[
            wgpu::BindGroupEntry {
                binding: 0,
                resource: line_uniform_buffer.as_entire_binding(),
            },
            wgpu::BindGroupEntry {
                binding: 1,
                resource: palette_buffer.as_entire_binding(),
            },
        ],
    });

    let layout = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
        label: Some("KvickChart Line Pipeline Layout"),
        bind_group_layouts: &[Some(&bind_group_layout)],
        immediate_size: 0,
    });

    let pipeline = device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
        label: Some("KvickChart Line Pipeline"),
        layout: Some(&layout),
        vertex: wgpu::VertexState {
            module: &shader,
            entry_point: Some("vs_main"),
            buffers: &[LineQuadVertex::layout(), LineSegmentInstance::layout()],
            compilation_options: Default::default(),
        },
        primitive: wgpu::PrimitiveState {
            topology: wgpu::PrimitiveTopology::TriangleList,
            ..Default::default()
        },
        depth_stencil: None,
        multisample: wgpu::MultisampleState::default(),
        fragment: Some(wgpu::FragmentState {
            module: &shader,
            entry_point: Some("fs_main"),
            targets: &[Some(wgpu::ColorTargetState {
                format,
                blend: Some(premultiplied_alpha_blend()),
                write_mask: wgpu::ColorWrites::ALL,
            })],
            compilation_options: Default::default(),
        }),
        multiview_mask: None,
        cache: None,
    });

    (pipeline, bind_group, line_uniform_buffer)
}

fn create_compact_line_pipeline(
    device: &wgpu::Device,
    format: wgpu::TextureFormat,
    palette_buffer: &wgpu::Buffer,
    line_uniform_buffer: &wgpu::Buffer,
) -> (wgpu::RenderPipeline, wgpu::BindGroup) {
    let shader = device.create_shader_module(wgpu::ShaderModuleDescriptor {
        label: Some("KvickChart Compact Line Shader"),
        source: wgpu::ShaderSource::Wgsl(include_str!("shaders/compact_line.wgsl").into()),
    });

    let bind_group_layout = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
        label: Some("KvickChart Compact Line Bind Group Layout"),
        entries: &[
            wgpu::BindGroupLayoutEntry {
                binding: 0,
                visibility: wgpu::ShaderStages::VERTEX,
                ty: wgpu::BindingType::Buffer {
                    ty: wgpu::BufferBindingType::Uniform,
                    has_dynamic_offset: false,
                    min_binding_size: None,
                },
                count: None,
            },
            palette_bind_group_layout_entry(1),
        ],
    });

    let bind_group = device.create_bind_group(&wgpu::BindGroupDescriptor {
        label: Some("KvickChart Compact Line Bind Group"),
        layout: &bind_group_layout,
        entries: &[
            wgpu::BindGroupEntry {
                binding: 0,
                resource: line_uniform_buffer.as_entire_binding(),
            },
            wgpu::BindGroupEntry {
                binding: 1,
                resource: palette_buffer.as_entire_binding(),
            },
        ],
    });

    let layout = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
        label: Some("KvickChart Compact Line Pipeline Layout"),
        bind_group_layouts: &[Some(&bind_group_layout)],
        immediate_size: 0,
    });

    let pipeline = device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
        label: Some("KvickChart Compact Line Pipeline"),
        layout: Some(&layout),
        vertex: wgpu::VertexState {
            module: &shader,
            entry_point: Some("vs_main"),
            buffers: &[
                LineQuadVertex::layout(),
                CompactLineSegmentInstance::layout(),
            ],
            compilation_options: Default::default(),
        },
        primitive: wgpu::PrimitiveState {
            topology: wgpu::PrimitiveTopology::TriangleList,
            ..Default::default()
        },
        depth_stencil: None,
        multisample: wgpu::MultisampleState::default(),
        fragment: Some(wgpu::FragmentState {
            module: &shader,
            entry_point: Some("fs_main"),
            targets: &[Some(wgpu::ColorTargetState {
                format,
                blend: Some(premultiplied_alpha_blend()),
                write_mask: wgpu::ColorWrites::ALL,
            })],
            compilation_options: Default::default(),
        }),
        multiview_mask: None,
        cache: None,
    });

    (pipeline, bind_group)
}

fn premultiplied_alpha_blend() -> wgpu::BlendState {
    wgpu::BlendState {
        color: wgpu::BlendComponent {
            src_factor: wgpu::BlendFactor::One,
            dst_factor: wgpu::BlendFactor::OneMinusSrcAlpha,
            operation: wgpu::BlendOperation::Add,
        },
        alpha: wgpu::BlendComponent {
            src_factor: wgpu::BlendFactor::One,
            dst_factor: wgpu::BlendFactor::OneMinusSrcAlpha,
            operation: wgpu::BlendOperation::Add,
        },
    }
}

fn apply_pan_to_pixels_preview(
    scene: &mut PreparedScene,
    metrics: RenderMetrics,
    preview: &PanToPixelsPreview,
) {
    if preview.dx_pixels == 0.0 && preview.dy_pixels == 0.0 {
        return;
    }
    let device_delta = [
        preview.dx_pixels * metrics.device_pixel_ratio,
        preview.dy_pixels * metrics.device_pixel_ratio,
    ];
    let clip_delta = [
        device_delta[0] / metrics.width as f32 * 2.0,
        -device_delta[1] / metrics.height as f32 * 2.0,
    ];

    for group in &scene.draw_groups {
        if group.pane_id != preview.pane_id {
            continue;
        }
        for vertex in &mut scene.solid_vertices[group.data_solid.clone()] {
            vertex.position[0] += clip_delta[0];
            vertex.position[1] += clip_delta[1];
        }
        for segment in &mut scene.line_segments[group.line.clone()] {
            translate_line_segment(segment, device_delta);
        }
        for segment in &mut scene.compact_line_segments[group.compact_line.clone()] {
            segment.start[0] += device_delta[0];
            segment.start[1] += device_delta[1];
            segment.end[0] += device_delta[0];
            segment.end[1] += device_delta[1];
        }
        for marker in &mut scene.marker_instances[group.marker.clone()] {
            marker.center[0] += clip_delta[0];
            marker.center[1] += clip_delta[1];
        }
    }
}

fn translate_line_segment(segment: &mut LineSegmentInstance, delta: [f32; 2]) {
    for point in [
        &mut segment.previous,
        &mut segment.start,
        &mut segment.end,
        &mut segment.next,
    ] {
        point[0] += delta[0];
        point[1] += delta[1];
    }
}

fn create_marker_pipeline(
    device: &wgpu::Device,
    format: wgpu::TextureFormat,
    palette_buffer: &wgpu::Buffer,
) -> (wgpu::RenderPipeline, wgpu::BindGroup, wgpu::Buffer) {
    let shader = device.create_shader_module(wgpu::ShaderModuleDescriptor {
        label: Some("KvickChart Marker Shader"),
        source: wgpu::ShaderSource::Wgsl(include_str!("shaders/markers.wgsl").into()),
    });

    let marker_uniform_buffer = device.create_buffer(&wgpu::BufferDescriptor {
        label: Some("KvickChart Marker Uniforms"),
        size: std::mem::size_of::<MarkerUniforms>() as u64,
        usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
        mapped_at_creation: false,
    });

    let bind_group_layout = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
        label: Some("KvickChart Marker Bind Group Layout"),
        entries: &[
            wgpu::BindGroupLayoutEntry {
                binding: 0,
                visibility: wgpu::ShaderStages::VERTEX,
                ty: wgpu::BindingType::Buffer {
                    ty: wgpu::BufferBindingType::Uniform,
                    has_dynamic_offset: false,
                    min_binding_size: None,
                },
                count: None,
            },
            palette_bind_group_layout_entry(1),
        ],
    });

    let bind_group = device.create_bind_group(&wgpu::BindGroupDescriptor {
        label: Some("KvickChart Marker Bind Group"),
        layout: &bind_group_layout,
        entries: &[
            wgpu::BindGroupEntry {
                binding: 0,
                resource: marker_uniform_buffer.as_entire_binding(),
            },
            wgpu::BindGroupEntry {
                binding: 1,
                resource: palette_buffer.as_entire_binding(),
            },
        ],
    });

    let layout = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
        label: Some("KvickChart Marker Pipeline Layout"),
        bind_group_layouts: &[Some(&bind_group_layout)],
        immediate_size: 0,
    });

    let pipeline = device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
        label: Some("KvickChart Marker Pipeline"),
        layout: Some(&layout),
        vertex: wgpu::VertexState {
            module: &shader,
            entry_point: Some("vs_main"),
            buffers: &[QuadVertex::layout(), MarkerInstance::layout()],
            compilation_options: Default::default(),
        },
        primitive: wgpu::PrimitiveState {
            topology: wgpu::PrimitiveTopology::TriangleList,
            ..Default::default()
        },
        depth_stencil: None,
        multisample: wgpu::MultisampleState::default(),
        fragment: Some(wgpu::FragmentState {
            module: &shader,
            entry_point: Some("fs_main"),
            targets: &[Some(wgpu::ColorTargetState {
                format,
                blend: Some(premultiplied_alpha_blend()),
                write_mask: wgpu::ColorWrites::ALL,
            })],
            compilation_options: Default::default(),
        }),
        multiview_mask: None,
        cache: None,
    });

    (pipeline, bind_group, marker_uniform_buffer)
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

fn grow_capacity(required: wgpu::BufferAddress) -> wgpu::BufferAddress {
    required.next_power_of_two().max(4)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn scene_with_plot_area(plot_area: [u32; 4]) -> PreparedScene {
        PreparedScene {
            palette: PaletteUniforms {
                colors: [[0.0; 4]; crate::geometry::PALETTE_CAPACITY],
            },
            solid_vertices: Vec::new(),
            grid_solid_len: 0,
            overlay_solid_len: 0,
            layer_ranges: Vec::new(),
            draw_groups: Vec::new(),
            line_segments: Vec::new(),
            compact_line_segments: Vec::new(),
            line_draws: Vec::new(),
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
            },
            clear_color: wgpu::Color {
                r: 0.0,
                g: 0.0,
                b: 0.0,
                a: 1.0,
            },
            plot_area,
        }
    }

    #[test]
    fn generated_scene_cache_matches_path_key_and_metrics() {
        let metrics = RenderMetrics::new(800, 600, 2.0);
        let cache = GeneratedSceneCache {
            path: "native-scene",
            cached_path: "native-scene-cached",
            cache_key: 7,
            metrics,
            scene: scene_with_plot_area([0, 0, 800, 600]),
            buffers_current: true,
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
