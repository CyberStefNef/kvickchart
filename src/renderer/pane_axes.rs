use super::*;

#[derive(Clone, Debug)]
pub(crate) struct PaneAxisPreview {
    pub pane_id: String,
    pub axes: Option<(String, String)>,
    pub scale: [f32; 2],
    pub translate_pixels: [f32; 2],
}

#[derive(PartialEq)]
pub(super) struct PaneAxisFrame {
    epoch: u64,
    dimensions: [u32; 3],
    translations: Vec<[f32; 2]>,
    scales: Vec<[f32; 2]>,
    overlays: Vec<u8>,
    palette: Vec<u8>,
    styles: Vec<u8>,
    groups: Vec<crate::geometry::SceneDrawGroup>,
    heatmap_views: Vec<[u64; 8]>,
    marker_styles: Vec<u8>,
    navigation: Option<crate::geometry::AxisNavigation>,
}

pub(super) struct PaneAxisGpu {
    pub line_uniforms: LineUniforms,
    pub marker_uniforms: MarkerUniforms,
    pub line: Option<wgpu::BindGroup>,
    pub resident: Option<wgpu::BindGroup>,
    pub compact: Option<wgpu::BindGroup>,
    pub solid: wgpu::BindGroup,
    pub marker: Option<wgpu::BindGroup>,
    pub compact_marker: Option<wgpu::BindGroup>,
    line_buffer: wgpu::Buffer,
    solid_buffer: wgpu::Buffer,
    marker_buffer: wgpu::Buffer,
}

fn binding(
    renderer: &ChartRenderer,
    pipeline: &wgpu::RenderPipeline,
    buffer: &wgpu::Buffer,
) -> wgpu::BindGroup {
    renderer
        .device
        .device()
        .create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("Pane pan transform"),
            layout: &pipeline.get_bind_group_layout(0),
            entries: &[
                wgpu::BindGroupEntry {
                    binding: 0,
                    resource: buffer.as_entire_binding(),
                },
                wgpu::BindGroupEntry {
                    binding: 1,
                    resource: renderer.palette_buffer.as_entire_binding(),
                },
            ],
        })
}

/// Clip-space scale and translation that move vertices built for `geometry`
/// onto `metrics`, applying a view transform given in pixels.
pub(crate) fn clip_transform(
    scale: [f32; 2],
    pixels: [f32; 2],
    geometry: RenderMetrics,
    metrics: RenderMetrics,
) -> ([f32; 2], [f32; 2]) {
    let scale = [
        scale[0] * (geometry.width as f32 / metrics.width as f32),
        scale[1] * (geometry.height as f32 / metrics.height as f32),
    ];
    let translate = [
        scale[0] - 1.0 + pixels[0] * 2.0 / metrics.width as f32,
        1.0 - scale[1] - pixels[1] * 2.0 / metrics.height as f32,
    ];
    (scale, translate)
}

impl PaneAxisGpu {
    fn new(renderer: &ChartRenderer, scene: &PreparedScene) -> Self {
        let device = renderer.device.device();
        let uniform = |size| {
            device.create_buffer(&wgpu::BufferDescriptor {
                label: Some("Pane pan uniform"),
                size,
                usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
                mapped_at_creation: false,
            })
        };
        let line_buffer = uniform(std::mem::size_of::<LineUniforms>() as u64);
        let solid_buffer = uniform(std::mem::size_of::<SolidUniforms>() as u64);
        let marker_buffer = uniform(std::mem::size_of::<MarkerUniforms>() as u64);
        Self {
            line_uniforms: scene.line_uniforms,
            marker_uniforms: scene.marker_uniforms,
            line: renderer
                .line_pipeline
                .get()
                .map(|pipeline| binding(renderer, &pipeline.0, &line_buffer)),
            resident: renderer
                .resident_line_pipeline
                .get()
                .map(|pipeline| binding(renderer, &pipeline.0, &line_buffer)),
            compact: renderer
                .compact_line_pipeline
                .get()
                .map(|pipeline| binding(renderer, &pipeline.0, &line_buffer)),
            solid: binding(
                renderer,
                &renderer.solid_pipeline.get().unwrap().0,
                &solid_buffer,
            ),
            compact_marker: renderer
                .compact_marker_pipeline
                .get()
                .map(|pipeline| binding(renderer, &pipeline.0, &marker_buffer)),
            marker: renderer
                .marker_pipeline
                .get()
                .map(|pipeline| binding(renderer, &pipeline.0, &marker_buffer)),
            line_buffer,
            solid_buffer,
            marker_buffer,
        }
    }

    fn update(
        &mut self,
        device: &WebGpuDevice,
        scene: &PreparedScene,
        geometry: RenderMetrics,
        metrics: RenderMetrics,
        scale: [f32; 2],
        translation: [f32; 2],
    ) {
        let pixels = translation.map(|value| value * metrics.device_pixel_ratio);
        let (clip_scale, clip) = clip_transform(scale, pixels, geometry, metrics);
        self.line_uniforms = scene.line_uniforms;
        for (axis, delta) in pixels.iter().enumerate() {
            self.line_uniforms.scale[axis] *= scale[axis];
            self.line_uniforms.translate[axis] =
                self.line_uniforms.translate[axis] * scale[axis] + delta;
        }
        device.write_buffer(
            &self.line_buffer,
            0,
            bytemuck::bytes_of(&self.line_uniforms),
        );
        device.write_buffer(
            &self.solid_buffer,
            0,
            bytemuck::bytes_of(&SolidUniforms {
                translate: clip,
                scale: clip_scale,
            }),
        );
        let mut markers = scene.marker_uniforms;
        for (axis, delta) in clip.iter().enumerate() {
            markers.scale[axis] *= clip_scale[axis];
            markers.translate[axis] = markers.translate[axis] * clip_scale[axis] + delta;
        }
        device.write_buffer(&self.marker_buffer, 0, bytemuck::bytes_of(&markers));
        self.marker_uniforms = markers;
    }
}

impl ChartRenderer {
    /// Draw the same geometry with independent pane scales and translations. Only tiny
    /// uniforms and current grid/axis vertices cross the CPU/GPU boundary.
    pub(crate) fn render_generated_scene_pane_axis_preview(
        &mut self,
        cache_key: Option<u64>,
        previews: &[PaneAxisPreview],
        refresh_overlays: impl FnOnce(RenderMetrics, &mut PreparedScene),
    ) -> Result<RendererFrameStats, JsValue> {
        let started = now_ms();
        let metrics = self.scene_metrics();
        let mut stats = RendererFrameStats::new(metrics);
        stats.heatmap_texture_uploads = self.heatmap_texture_uploads;
        let zooming = previews.iter().any(|p| p.scale != [1.0; 2]);
        stats.path = if zooming {
            "native-pane-zoom-preview"
        } else {
            "native-pane-pan-preview"
        };
        if !self.frame_ready() {
            stats.path = if zooming {
                "native-pane-zoom-preview-coalesced"
            } else {
                "native-pane-pan-preview-coalesced"
            };
            stats.total_ms = elapsed_ms(started);
            return Ok(stats);
        }
        let mut cache = self
            .generated_scene_cache
            .take()
            .ok_or_else(|| JsValue::from_str("Pane pan requires prepared geometry"))?;
        let result = (|| {
            if cache.metrics != metrics || !cache.scene.resident_full_coverage {
                return Err(JsValue::from_str(
                    "Pane pan requires matching full-extent geometry",
                ));
            }
            if !cache.buffers_current {
                self.upload_scene(&cache.scene);
                cache.buffers_current = true;
            }
            self.ensure_scene_pipelines(&cache.scene);
            // The full source remains in cache.scene. Overlay construction never
            // copies, translates or uploads its areas, lines or markers.
            let mut overlays = crate::native_empty_prepared_scene(metrics);
            overlays.draw_groups = cache.scene.draw_groups.clone();
            overlays.palette = cache.scene.palette;
            refresh_overlays(metrics, &mut overlays);
            for (group, shown) in cache
                .scene
                .draw_groups
                .iter_mut()
                .zip(&overlays.draw_groups)
            {
                group.scissor = shown.scissor;
            }
            for axis in &overlays.axis_ranges {
                let color = axis.navigation_color(self.axis_navigation.as_ref());
                for vertex in &mut overlays.solid_vertices[axis.vertices.clone()] {
                    vertex.color = color;
                }
            }
            let snapshot = PaneAxisFrame {
                epoch: self.geometry_epoch,
                dimensions: [
                    metrics.width,
                    metrics.height,
                    metrics.device_pixel_ratio.to_bits(),
                ],
                translations: previews
                    .iter()
                    .map(|preview| preview.translate_pixels)
                    .collect(),
                scales: previews.iter().map(|preview| preview.scale).collect(),
                overlays: bytemuck::cast_slice(&overlays.solid_vertices).to_vec(),
                palette: bytemuck::bytes_of(&cache.scene.palette).to_vec(),
                styles: bytemuck::cast_slice(&cache.scene.resident_styles).to_vec(),
                groups: overlays.draw_groups.clone(),
                heatmap_views: overlays
                    .heatmaps
                    .iter()
                    .map(|strip| {
                        [
                            strip.view.rect[0],
                            strip.view.rect[1],
                            strip.view.rect[2],
                            strip.view.rect[3],
                            strip.view.index_at_left,
                            strip.view.index_per_pixel,
                            strip.view.y[0],
                            strip.view.y[1],
                        ]
                        .map(f64::to_bits)
                    })
                    .collect(),
                marker_styles: self
                    .compact_markers
                    .as_ref()
                    .map(|markers| bytemuck::cast_slice(&markers.vertices).to_vec())
                    .unwrap_or_default(),
                navigation: self.axis_navigation.clone(),
            };
            stats.set_scene_counts(&cache.scene);
            stats.heatmap_tiles = self.heatmap_tiles.len();
            stats.heatmap_texture_bytes = self.heatmap_texture_bytes();
            if self.pane_axes_frame.as_ref() == Some(&snapshot) {
                stats.surface_status = "unchanged";
                return Ok(());
            }
            let bytes =
                (overlays.solid_vertices.len() * std::mem::size_of::<SolidVertex>()).max(4) as u64;
            if self
                .pane_axes_overlays
                .as_ref()
                .is_none_or(|(_, capacity)| *capacity < bytes)
            {
                let capacity = bytes.next_power_of_two();
                self.pane_axes_overlays = Some((
                    self.device
                        .create_vertex_buffer("Pane pan grid and axes", capacity),
                    capacity,
                ));
            }
            let overlay_buffer = &self.pane_axes_overlays.as_ref().unwrap().0;
            if !overlays.solid_vertices.is_empty() {
                self.device.write_buffer(
                    overlay_buffer,
                    0,
                    bytemuck::cast_slice(&overlays.solid_vertices),
                );
            }
            // Refresh bindings when a new source introduces a marker pipeline.
            if (self.pane_axes_gpu.iter().any(|gpu| gpu.marker.is_none())
                && self.marker_pipeline.get().is_some())
                || (self
                    .pane_axes_gpu
                    .iter()
                    .any(|gpu| gpu.compact_marker.is_none())
                    && self.compact_marker_pipeline.get().is_some())
            {
                self.pane_axes_gpu.clear();
            }
            while self.pane_axes_gpu.len() < cache.scene.draw_groups.len() {
                let gpu = PaneAxisGpu::new(self, &cache.scene);
                self.pane_axes_gpu.push(gpu);
            }
            for (index, group) in cache.scene.draw_groups.iter().enumerate() {
                let preview = previews
                    .iter()
                    .find(|preview| {
                        preview.pane_id == group.pane_id
                            && (group.axes.is_none() || preview.axes == group.axes)
                    })
                    .ok_or_else(|| JsValue::from_str("Missing pane pan transform"))?;
                self.pane_axes_gpu[index].update(
                    &self.device,
                    &cache.scene,
                    cache.geometry_metrics,
                    metrics,
                    preview.scale,
                    preview.translate_pixels,
                );
            }
            stats.set_scene_counts(&cache.scene);
            let Some(frame) = self.acquire_frame(&mut stats)? else {
                return Ok(());
            };
            let view = frame.texture.create_view(&Default::default());
            self.update_heatmap_views(&overlays.heatmaps, metrics);
            let encode_started = now_ms();
            let mut encoder =
                self.device
                    .device()
                    .create_command_encoder(&wgpu::CommandEncoderDescriptor {
                        label: Some("Pane pan frame"),
                    });
            {
                let mut pass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
                    label: Some("Pane pan data and current axes"),
                    color_attachments: &[Some(wgpu::RenderPassColorAttachment {
                        view: &view,
                        depth_slice: None,
                        resolve_target: None,
                        ops: wgpu::Operations {
                            load: wgpu::LoadOp::Clear(cache.scene.clear_color),
                            store: wgpu::StoreOp::Store,
                        },
                    })],
                    depth_stencil_attachment: None,
                    timestamp_writes: None,
                    occlusion_query_set: None,
                    multiview_mask: None,
                });
                for (index, group) in cache.scene.draw_groups.iter().enumerate() {
                    let overlay = &overlays.draw_groups[index];
                    pass.set_scissor_rect(
                        group.scissor[0],
                        group.scissor[1],
                        group.scissor[2],
                        group.scissor[3],
                    );
                    let solids = self.solid_pipeline.get().unwrap();
                    pass.set_pipeline(&solids.0);
                    pass.set_bind_group(0, &solids.1, &[]);
                    pass.set_vertex_buffer(
                        0,
                        self.pane_axes_overlays.as_ref().unwrap().0.slice(..),
                    );
                    pass.draw(
                        overlay.grid_solid.start as u32..overlay.grid_solid.end as u32,
                        0..1,
                    );
                    if group.dynamic_data {
                        // Exact indexed intervals use the current view, so their
                        // minimum pixel width does not grow with the line transform.
                        pass.draw(
                            overlay.data_solid.start as u32..overlay.data_solid.end as u32,
                            0..1,
                        );
                    } else {
                        self.draw_group_data_with_transform(
                            &mut pass,
                            group,
                            &cache.scene,
                            false,
                            Some(&self.pane_axes_gpu[index]),
                        );
                    }
                    pass.set_pipeline(&solids.0);
                    pass.set_bind_group(0, &solids.1, &[]);
                    pass.set_vertex_buffer(
                        0,
                        self.pane_axes_overlays.as_ref().unwrap().0.slice(..),
                    );
                    for range in self.axis_draw_ranges(&overlays, overlay.overlay_solid.clone()) {
                        pass.draw(range.start as u32..range.end as u32, 0..1);
                    }
                }
                pass.set_scissor_rect(0, 0, metrics.width, metrics.height);
            }
            stats.encode_ms = elapsed_ms(encode_started);
            let submit_started = now_ms();
            self.device
                .queue()
                .submit(std::iter::once(encoder.finish()));
            frame.present();
            crate::timing::mark_frame("kvickchart:frame-submitted");
            let done = self.frame_pipeline.submitted();
            self.device.queue().on_submitted_work_done(move || {
                done.store(true, Ordering::Relaxed);
                crate::timing::mark_frame("kvickchart:frame-completed");
            });
            stats.submit_present_ms = elapsed_ms(submit_started);
            stats.presented = true;
            self.presented_frame = None;
            self.pane_axes_frame = Some(snapshot);
            // A vertical zoom-in still owes an error-bounded refinement. Its
            // preview must not mark the old geometry as the prepared revision.
            if let Some(cache_key) = cache_key {
                cache.cache_key = cache_key;
            }
            Ok(())
        })();
        self.generated_scene_cache = Some(cache);
        stats.total_ms = elapsed_ms(started);
        result?;
        Ok(stats)
    }
}
