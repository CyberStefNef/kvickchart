use super::*;

struct CachedRaster {
    image: Texture,
    scale: [f32; 2],
    translate: [f32; 2],
    origin: [f32; 2],
}

#[derive(Default)]
pub(super) struct PanRaster {
    cache: Option<CachedRaster>,
    /// Where the image goes in the current view.
    origin: [f32; 2],
    bounds: Option<[f32; 4]>,
    examined: bool,
}

impl PanRaster {
    pub(super) fn invalidate(&mut self, geometry: bool) {
        self.cache = None;
        if geometry {
            self.bounds = None;
            self.examined = false;
        }
    }

    pub(super) fn matches(&self, scene: &PreparedScene) -> bool {
        self.matches_uniforms(scene, &scene.line_uniforms)
    }

    fn matches_uniforms(&self, scene: &PreparedScene, uniforms: &LineUniforms) -> bool {
        let (Some(cache), Some(bounds)) = (&self.cache, self.bounds) else {
            return false;
        };
        if !same_scale(cache.scale, uniforms.scale) {
            return false;
        }
        let origin = [0, 1].map(|axis| {
            cache.origin[axis] + (uniforms.translate[axis] - cache.translate[axis]).round()
        });
        covers_visible_data(
            bounds,
            uniforms,
            scene.draw_groups[0].scissor,
            origin,
            cache.image.size,
        )
    }

    pub(super) fn prepare(
        &mut self,
        renderer: &ChartRenderer,
        scene: &PreparedScene,
        allow_build: bool,
    ) -> bool {
        let uniforms = &scene.line_uniforms;
        if !self.examined {
            self.examined = true;
            self.bounds = resident_raster_bounds(scene);
        }
        if !self.matches_uniforms(scene, uniforms) {
            if !allow_build {
                return false;
            }
            let Some(bounds) = self.bounds else {
                return false;
            };
            let mut source = *uniforms;
            if let Some(cache) = &self.cache
                && same_scale(cache.scale, source.scale)
            {
                // Refill at the original sampling phase: moving the coverage
                // window must not change antialiasing or the trace shape.
                for axis in 0..2 {
                    source.translate[axis] = cache.translate[axis]
                        + (source.translate[axis] - cache.translate[axis]).round();
                }
            }
            let Some((origin, size)) = pan_extent(
                bounds,
                &source,
                renderer.gpu.gl.max_texture_size(),
                scene
                    .resident_styles
                    .iter()
                    .map(|s| s.width * s.join[1].max(1.0) + s.antialias + 2.0)
                    .fold(4.0, f32::max),
            ) else {
                return false;
            };
            let raster = LineUniforms {
                viewport: [size[0] as f32, size[1] as f32],
                scale: source.scale,
                translate: [
                    source.translate[0] - origin[0],
                    source.translate[1] - origin[1],
                ],
                _padding: [0.0; 2],
            };
            let image = renderer.gpu.gl.render_texture(size);
            {
                let mut pass = renderer
                    .gpu
                    .gl
                    .pass(Target::Texture(&image), Some([0.0; 4]));
                // Preserve source paint order inside the texture coverage,
                // missing runs, stroke joins and the scale's already-resident detail level.
                for draw in &scene.line_draws {
                    let crate::geometry::LineSceneKind::Resident(style) = draw.kind else {
                        unreachable!()
                    };
                    let range = scene.resident_lods[style]
                        .iter()
                        .find(|level| source.scale[0].abs() <= level.max_x_scale)
                        .map_or_else(|| draw.range.clone(), |level| level.range.clone());
                    let range = resident_visible_range(
                        &scene.resident_points,
                        range,
                        &raster,
                        [0, 0, size[0], size[1]],
                        scene.resident_styles.get(style * 6).map_or(4.0, |s| {
                            (s.width * 0.5 * s.join[1].max(1.0) + s.antialias + 1.0).max(4.0)
                        }),
                    );
                    renderer.draw_resident_segments(&mut pass, style, range, &raster);
                }
            }
            crate::timing::mark_frame("kvickchart:pan-cache-built");
            self.cache = Some(CachedRaster {
                image,
                origin,
                scale: source.scale,
                translate: source.translate,
            });
        }
        let cache = self.cache.as_ref().unwrap();
        // Translation uses whole physical pixels. Sampling never scales or blurs the
        // data image, and release never replaces it with differently sampled geometry.
        self.origin = [0, 1].map(|axis| {
            cache.origin[axis] + (uniforms.translate[axis] - cache.translate[axis]).round()
        });
        true
    }

    pub(super) fn draw<'a>(&'a self, renderer: &'a ChartRenderer, pass: &mut Pass<'a>) {
        let cache = self.cache.as_ref().unwrap();
        renderer.draw_image(pass, &cache.image, self.origin, true);
    }
}

fn resident_raster_bounds(scene: &PreparedScene) -> Option<[f32; 4]> {
    if !scene.resident_full_coverage
        || scene.draw_groups.len() != 1
        || scene.line_draws.len() < 32
        || !scene.draw_groups[0].data_solid.is_empty()
        || !scene.marker_instances.is_empty()
        || !scene
            .line_draws
            .iter()
            .all(|d| matches!(d.kind, crate::geometry::LineSceneKind::Resident(_)))
    {
        return None;
    }
    let padding = scene
        .resident_styles
        .iter()
        .map(|s| s.width * s.join[1].max(1.0) + s.antialias + 2.0)
        .fold(4.0, f32::max);
    let mut bounds = [
        f32::INFINITY,
        f32::INFINITY,
        f32::NEG_INFINITY,
        f32::NEG_INFINITY,
    ];
    for draw in &scene.line_draws {
        for p in &scene.resident_points[draw.range.start + 1..draw.range.end + 2] {
            if p[1] == f32::MAX {
                continue;
            }
            bounds[0] = bounds[0].min(p[0]);
            bounds[1] = bounds[1].min(p[1]);
            bounds[2] = bounds[2].max(p[0]);
            bounds[3] = bounds[3].max(p[1]);
        }
    }
    bounds.iter().all(|v| v.is_finite()).then_some([
        bounds[0] - padding,
        bounds[1] - padding,
        bounds[2] + padding,
        bounds[3] + padding,
    ])
}

fn covers_visible_data(
    bounds: [f32; 4],
    uniforms: &LineUniforms,
    scissor: [u32; 4],
    origin: [f32; 2],
    size: [u32; 2],
) -> bool {
    let needed = [0, 1].map(|axis| {
        let a = bounds[axis] * uniforms.scale[axis] + uniforms.translate[axis];
        let b = bounds[axis + 2] * uniforms.scale[axis] + uniforms.translate[axis];
        [
            a.min(b).max(scissor[axis] as f32),
            a.max(b).min((scissor[axis] + scissor[axis + 2]) as f32),
        ]
    });
    needed.iter().any(|[min, max]| min >= max)
        || (0..2).all(|axis| {
            origin[axis] <= (needed[axis][0] - 0.5).ceil()
                && origin[axis] + size[axis] as f32 >= (needed[axis][1] - 0.5).ceil()
        })
}

fn same_scale(a: [f32; 2], b: [f32; 2]) -> bool {
    a.iter()
        .zip(b)
        .all(|(a, b)| (a - b).abs() <= a.abs().max(b.abs()) * 1e-6)
}

fn pan_extent(
    bounds: [f32; 4],
    uniforms: &LineUniforms,
    limit: u32,
    padding: f32,
) -> Option<([f32; 2], [u32; 2])> {
    if let Some(full) = raster_extent(bounds, uniforms, limit, padding) {
        return Some(full);
    }
    // Deep views retain one viewport of coverage on either side where memory
    // allows. Coverage is verified before every draw, including during input.
    for margin in [1.0, 0.5, 0.0] {
        let mut origin = [0.0; 2];
        let mut size = [0; 2];
        let mut valid = true;
        for axis in 0..2 {
            let a = bounds[axis] * uniforms.scale[axis] + uniforms.translate[axis];
            let b = bounds[axis + 2] * uniforms.scale[axis] + uniforms.translate[axis];
            let extra = padding * (1.0 - uniforms.scale[axis].abs()).max(0.0);
            origin[axis] = (a.min(b) - extra)
                .max(-uniforms.viewport[axis] * margin)
                .floor();
            let end = (a.max(b) + extra)
                .min(uniforms.viewport[axis] * (1.0 + margin))
                .ceil();
            let length = end - origin[axis];
            if !length.is_finite() || length < 1.0 || length > limit.min(8192) as f32 {
                valid = false;
                break;
            }
            size[axis] = length as u32;
        }
        if valid && u64::from(size[0]) * u64::from(size[1]) <= 4 * 1024 * 1024 {
            return Some((origin, size));
        }
    }
    None
}

fn raster_extent(
    bounds: [f32; 4],
    uniforms: &LineUniforms,
    limit: u32,
    padding: f32,
) -> Option<([f32; 2], [u32; 2])> {
    let mut origin = [0.0; 2];
    let mut size = [0; 2];
    for axis in 0..2 {
        let a = bounds[axis] * uniforms.scale[axis] + uniforms.translate[axis];
        let b = bounds[axis + 2] * uniforms.scale[axis] + uniforms.translate[axis];
        let extra = padding * (1.0 - uniforms.scale[axis].abs()).max(0.0);
        origin[axis] = (a.min(b) - extra).floor();
        let length = (a.max(b) + extra).ceil() - origin[axis];
        if !length.is_finite() || length < 1.0 || length > limit.min(8192) as f32 {
            return None;
        }
        size[axis] = length as u32;
    }
    // Prefer the complete source extent when it fits the cache budget.
    (u64::from(size[0]) * u64::from(size[1]) <= 4 * 1024 * 1024).then_some((origin, size))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn deep_pan_coverage_is_bounded_and_rejects_missing_visible_edges() {
        let uniforms = LineUniforms {
            viewport: [900.0, 560.0],
            scale: [40.0, 1.0],
            translate: [-15000.0, 0.0],
            _padding: [0.0; 2],
        };
        let bounds = [-10.0, -100.0, 910.0, 800.0];
        let (origin, size) = pan_extent(bounds, &uniforms, 8192, 4.0).unwrap();
        assert!(u64::from(size[0]) * u64::from(size[1]) <= 4 * 1024 * 1024);
        assert!(covers_visible_data(
            bounds,
            &uniforms,
            [74, 48, 812, 476],
            origin,
            size
        ));
        assert!(!covers_visible_data(
            bounds,
            &uniforms,
            [74, 48, 812, 476],
            [75.0, origin[1]],
            size
        ));
        assert!(!covers_visible_data(
            bounds,
            &uniforms,
            [74, 48, 812, 476],
            [origin[0], 49.0],
            size
        ));
        assert!(!covers_visible_data(
            bounds,
            &uniforms,
            [74, 48, 812, 476],
            [74.0, 48.0],
            [811, 476]
        ));
    }

    #[test]
    fn full_extent_is_integer_aligned_and_rejects_oversized_images() {
        let uniforms = LineUniforms {
            viewport: [800.0, 600.0],
            scale: [1.0, 1.0],
            translate: [0.25, -0.25],
            _padding: [0.0; 2],
        };
        assert_eq!(
            raster_extent([-10.0, -20.0, 810.0, 620.0], &uniforms, 8192, 4.0),
            Some(([-10.0, -21.0], [821, 641]))
        );
        assert!(raster_extent([0.0, 0.0, 5000.0, 5000.0], &uniforms, 8192, 4.0).is_none());
        assert!(raster_extent([0.0, 0.0, 9000.0, 100.0], &uniforms, 8192, 4.0).is_none());
    }
}
