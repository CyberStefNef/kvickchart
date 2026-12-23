//! Uniform-style point layers fetch only centers per instance. Styles are four
//! shared vertices, using the same marker shader and physical-pixel coverage.
use super::*;
use crate::gl::Layout;

pub(super) fn eligible(scene: &PreparedScene) -> bool {
    !scene.marker_instances.is_empty()
        && !scene.draw_groups.is_empty()
        && scene
            .layer_ranges
            .iter()
            .all(|layer| layer.marker.is_empty() || layer.marker_uniform)
        && scene
            .layer_ranges
            .iter()
            .map(|layer| layer.marker.len())
            .sum::<usize>()
            == scene.marker_instances.len()
}

pub(super) fn styles(scene: &PreparedScene) -> Vec<MarkerInstance> {
    scene
        .layer_ranges
        .iter()
        .flat_map(|layer| {
            let marker = scene
                .marker_instances
                .get(layer.marker.start)
                .copied()
                .filter(|_| !layer.marker.is_empty())
                .unwrap_or_else(bytemuck::Zeroable::zeroed);
            [[-1.0, -1.0], [1.0, -1.0], [-1.0, 1.0], [1.0, 1.0]].map(|corner| MarkerInstance {
                center: corner,
                ..marker
            })
        })
        .collect()
}

/// A marker's corner takes the place of its center in shared style vertices.
pub(super) const STYLE_LAYOUT: Layout = Layout {
    stride: std::mem::size_of::<MarkerInstance>(),
    instanced: false,
    attributes: &[(0, 2), (3, 1), (4, 1), (5, 4), (6, 4), (7, 1), (8, 2)],
    integer: None,
};

pub(super) const POINT_LAYOUT: Layout = Layout {
    stride: 8,
    instanced: true,
    attributes: &[(2, 2)],
    integer: None,
};

pub(super) struct Buffers {
    pub points: Buffer,
    pub styles: Buffer,
    pub vertices: Vec<MarkerInstance>,
}

pub(super) struct Upload {
    pub buffers: Buffers,
    next: usize,
}

impl Upload {
    pub fn new(renderer: &ChartRenderer, scene: &PreparedScene) -> Self {
        let vertices = styles(scene);
        let gl = &renderer.gpu.gl;
        let styles = gl.vertex_buffer_from(&vertices);
        let points = gl.vertex_buffer((scene.marker_instances.len() * 8) as u64);
        Self {
            buffers: Buffers {
                points,
                styles,
                vertices,
            },
            next: 0,
        }
    }

    /// At most four MiB of original centers are converted and uploaded per turn.
    pub fn step(&mut self, scene: &PreparedScene) -> bool {
        if self.next == scene.marker_instances.len() {
            return true;
        }
        let end = (self.next + SCENE_UPLOAD_CHUNK_BYTES / 8).min(scene.marker_instances.len());
        let centers: Vec<[f32; 2]> = scene.marker_instances[self.next..end]
            .iter()
            .map(|marker| marker.center)
            .collect();
        self.buffers.points.write((self.next * 8) as u64, &centers);
        self.next = end;
        false
    }
}

impl Buffers {
    pub fn set_color(&mut self, index: usize, color: crate::coordinates::Color) {
        let Some(vertices) = self.vertices.get_mut(index * 4..index * 4 + 4) else {
            return;
        };
        for vertex in vertices.iter_mut() {
            vertex.color = color;
        }
        self.styles.write(
            (index * 4 * std::mem::size_of::<MarkerInstance>()) as u64,
            vertices,
        );
    }
}

impl ChartRenderer {
    pub(super) fn draw_compact_markers<'a>(
        &'a self,
        pass: &mut Pass<'a>,
        group: &crate::geometry::SceneDrawGroup,
        scene: &PreparedScene,
        transform: Option<&pane_axes::PaneAxisTransform>,
    ) -> bool {
        let Some(buffers) = &self.compact_markers else {
            return false;
        };
        let uniforms = transform.map_or(&scene.marker_uniforms, |t| &t.marker_uniforms);
        pass.program(
            self.programs.compact_marker(),
            bytemuck::cast(*uniforms),
            true,
        );
        pass.block(&self.palette);
        pass.vertices(1, &buffers.points, 0);
        for (index, layer) in scene.layer_ranges.iter().enumerate() {
            let mut range =
                layer.marker.start.max(group.marker.start)..layer.marker.end.min(group.marker.end);
            if range.is_empty() {
                continue;
            }
            if layer.marker_monotonic && scene.resident_full_coverage {
                range =
                    marker_visible_range(&scene.marker_instances, range, uniforms, group.scissor);
            }
            pass.vertices(
                0,
                &buffers.styles,
                index * 4 * std::mem::size_of::<MarkerInstance>(),
            );
            pass.draw_instances(4, range);
        }
        true
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn shared_styles_keep_exact_marker_shape_and_original_center_order() {
        let metrics = RenderMetrics::new(800, 400, 1.0);
        let mut scene = crate::native_empty_prepared_scene(metrics);
        let marker = MarkerInstance {
            center: [0.1, 0.2],
            radius: 1.5,
            shape: 2.0,
            color: [0.2, 0.4, 0.6, 0.9],
            stroke_color: [0.8, 0.2, 0.1, 1.0],
            stroke_width: 0.5,
            rectangle_half_size: [0.0; 2],
        };
        scene.marker_instances = vec![
            marker,
            MarkerInstance {
                center: [-0.1, 0.3],
                ..marker
            },
            marker,
        ];
        scene.layer_ranges.push(crate::geometry::LayerSceneRange {
            solid: 0..0,
            line: 0..0,
            compact_line: 0..0,
            marker: 0..3,
            marker_monotonic: false,
            marker_uniform: true,
        });
        scene.draw_groups.push(crate::geometry::SceneDrawGroup {
            axes: None,
            dynamic_data: false,
            pane_id: "main".into(),
            scissor: [0, 0, 800, 400],
            multisample: false,
            grid_solid: 0..0,
            overlay_solid: 0..0,
            data_solid: 0..0,
            line: 0..0,
            compact_line: 0..0,
            line_draws: 0..0,
            marker: 0..3,
        });
        assert!(eligible(&scene));
        let shared = styles(&scene);
        assert_eq!(shared.len(), 4);
        for style in shared {
            assert_eq!(style.radius, marker.radius);
            assert_eq!(style.shape, marker.shape);
            assert_eq!(style.color, marker.color);
            assert_eq!(style.stroke_color, marker.stroke_color);
            assert_eq!(style.stroke_width, marker.stroke_width);
        }
        let centers: Vec<_> = scene
            .marker_instances
            .iter()
            .map(|marker| marker.center)
            .collect();
        assert_eq!(centers, vec![[0.1, 0.2], [-0.1, 0.3], [0.1, 0.2]]);
        assert_eq!(POINT_LAYOUT.stride, 8);
        scene.layer_ranges[0].marker_uniform = false;
        assert!(
            !eligible(&scene),
            "Per-cell heatmap colors must keep their generic instances"
        );
    }
}
