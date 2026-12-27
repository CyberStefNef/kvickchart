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

/// How one pane's resident geometry reaches the current view.
pub(super) struct PaneAxisTransform {
    pub line_uniforms: LineUniforms,
    pub marker_uniforms: MarkerUniforms,
    pub solid_uniforms: SolidUniforms,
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

impl PaneAxisTransform {
    fn new(
        scene: &PreparedScene,
        geometry: RenderMetrics,
        metrics: RenderMetrics,
        scale: [f32; 2],
        translation: [f32; 2],
    ) -> Self {
        let pixels = translation.map(|value| value * metrics.device_pixel_ratio);
        let (clip_scale, clip) = clip_transform(scale, pixels, geometry, metrics);
        let mut line_uniforms = scene.line_uniforms;
        for (axis, delta) in pixels.iter().enumerate() {
            line_uniforms.scale[axis] *= scale[axis];
            line_uniforms.translate[axis] = line_uniforms.translate[axis] * scale[axis] + delta;
        }
        let mut marker_uniforms = scene.marker_uniforms;
        for (axis, delta) in clip.iter().enumerate() {
            marker_uniforms.scale[axis] *= clip_scale[axis];
            marker_uniforms.translate[axis] =
                marker_uniforms.translate[axis] * clip_scale[axis] + delta;
        }
        Self {
            line_uniforms,
            marker_uniforms,
            solid_uniforms: SolidUniforms {
                translate: clip,
                scale: clip_scale,
                ..SolidUniforms::identity([metrics.width as f32, metrics.height as f32])
            },
        }
    }
}

impl ChartRenderer {
    /// Draw the same geometry with independent pane scales and translations. Only tiny
    /// uniforms and current grid/axis vertices cross the CPU/GPU boundary.
    pub(crate) fn render_generated_scene_pane_axis_preview(
        &mut self,
        cache_key: Option<u64>,
        previews: &[PaneAxisPreview],
        refresh_overlays: impl FnOnce(RenderMetrics, &mut PreparedScene) -> Result<(), JsValue>,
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
            if cache.metrics != metrics {
                return Err(JsValue::from_str("Pane pan requires matching geometry"));
            }
            if !cache.buffers_current {
                self.upload_scene(&cache.scene);
                cache.buffers_current = true;
            }
            self.ensure_scene_programs(&cache.scene);
            // The full source remains in cache.scene. Overlay construction never
            // copies, translates or uploads its areas, lines or markers.
            let mut overlays = crate::native_empty_prepared_scene(metrics);
            overlays.draw_groups = cache.scene.draw_groups.clone();
            overlays.palette = cache.scene.palette;
            refresh_overlays(metrics, &mut overlays)?;
            let dynamic = overlays.draw_groups.iter().any(|group| group.dynamic_data);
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
                overlays: [
                    bytemuck::cast_slice::<_, u8>(&overlays.solid_vertices),
                    bytemuck::cast_slice(&overlays.fills),
                    bytemuck::cast_slice(&overlays.line_segments),
                    bytemuck::cast_slice(&overlays.compact_line_segments),
                    bytemuck::cast_slice(&overlays.resident_points),
                    bytemuck::cast_slice(&overlays.marker_instances),
                ]
                .concat(),
                palette: bytemuck::bytes_of(&cache.scene.palette).to_vec(),
                styles: [&cache.scene, &overlays]
                    .map(|scene| bytemuck::cast_slice::<_, u8>(&scene.resident_styles))
                    .concat(),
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
                marker_styles: cache
                    .scene
                    .point_layers
                    .iter()
                    .flat_map(|layer| bytemuck::bytes_of(&layer.style).to_vec())
                    .collect(),
                navigation: self.axis_navigation.clone(),
            };
            self.count_scene(&cache.scene, &mut stats);
            stats.heatmap_tiles = self.heatmap_tiles.len();
            stats.heatmap_texture_bytes = self.heatmap_texture_bytes();
            if self.pane_axes_frame.as_ref() == Some(&snapshot) {
                stats.surface_status = "unchanged";
                return Ok(());
            }
            let transforms = cache
                .scene
                .draw_groups
                .iter()
                .map(|group| {
                    let preview = previews
                        .iter()
                        .find(|preview| {
                            preview.pane_id == group.pane_id
                                && (group.axes.is_none() || preview.axes == group.axes)
                        })
                        .ok_or_else(|| JsValue::from_str("Missing pane pan transform"))?;
                    Ok(PaneAxisTransform::new(
                        &cache.scene,
                        cache.geometry_metrics,
                        metrics,
                        preview.scale,
                        preview.translate_pixels,
                    ))
                })
                .collect::<Result<Vec<_>, JsValue>>()?;
            if dynamic {
                self.ensure_scene_programs(&overlays);
                self.live_buffers.replace(&self.gpu.gl, &overlays);
            } else {
                self.pane_axes_overlays.replace(&overlays.solid_vertices);
            }
            stats.surface_status = "success";
            self.update_heatmap_views(&overlays.heatmaps, metrics);
            let encode_started = now_ms();
            {
                let mut pass = self
                    .gpu
                    .gl
                    .pass(Target::Canvas(self.gpu.size), Some(cache.scene.clear_color));
                let buffer = if dynamic {
                    &self.live_buffers.solids
                } else {
                    &self.pane_axes_overlays
                };
                for (index, ((group, overlay), transform)) in cache
                    .scene
                    .draw_groups
                    .iter()
                    .zip(&overlays.draw_groups)
                    .zip(&transforms)
                    .enumerate()
                {
                    pass.scissor(group.scissor);
                    self.draw_solids_from(&mut pass, buffer, overlay.grid_solid.clone(), None);
                    // Shapes that change with the view belong to the current one, such as the
                    // minimum width of an interval.
                    let live = group.dynamic_data.then_some(&overlays);
                    self.draw_group_data(
                        &mut pass,
                        index,
                        &cache.scene,
                        false,
                        Some(transform),
                        live,
                    );
                    for range in self.axis_draw_ranges(&overlays, overlay.overlay_solid.clone()) {
                        self.draw_solids_from(&mut pass, buffer, range, None);
                    }
                }
            }
            stats.encode_ms = elapsed_ms(encode_started);
            let submit_started = now_ms();
            self.submit_frame();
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
