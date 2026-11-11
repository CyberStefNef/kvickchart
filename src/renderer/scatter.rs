//! Uniform-style point layers fetch only centers per instance. Styles are four
//! shared vertices, using the same marker shader and physical-pixel coverage.
use super::*;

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

pub(super) fn style_layout<'a>() -> wgpu::VertexBufferLayout<'a> {
    const ATTRIBUTES: [wgpu::VertexAttribute; 7] = wgpu::vertex_attr_array![
        0 => Float32x2, 3 => Float32, 4 => Float32, 5 => Float32x4,
        6 => Float32x4, 7 => Float32, 8 => Float32x2
    ];
    wgpu::VertexBufferLayout {
        array_stride: std::mem::size_of::<MarkerInstance>() as u64,
        step_mode: wgpu::VertexStepMode::Vertex,
        attributes: &ATTRIBUTES,
    }
}

pub(super) fn point_layout<'a>() -> wgpu::VertexBufferLayout<'a> {
    const ATTRIBUTES: [wgpu::VertexAttribute; 1] = wgpu::vertex_attr_array![2 => Float32x2];
    wgpu::VertexBufferLayout {
        array_stride: 8,
        step_mode: wgpu::VertexStepMode::Instance,
        attributes: &ATTRIBUTES,
    }
}

pub(super) struct Buffers {
    pub points: wgpu::Buffer,
    pub styles: wgpu::Buffer,
    pub vertices: Vec<MarkerInstance>,
}

pub(super) struct Upload {
    pub buffers: Buffers,
    next: usize,
}

impl Upload {
    pub fn new(renderer: &ChartRenderer, scene: &PreparedScene) -> Self {
        let vertices = styles(scene);
        let styles = renderer
            .device
            .create_vertex_data_buffer("Shared marker styles", &vertices);
        let points = renderer.device.create_vertex_buffer(
            "Compact marker centers",
            (scene.marker_instances.len() * 8) as u64,
        );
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
    pub fn step(&mut self, renderer: &ChartRenderer, scene: &PreparedScene) -> bool {
        if self.next == scene.marker_instances.len() {
            return true;
        }
        let end = (self.next + SCENE_UPLOAD_CHUNK_BYTES / 8).min(scene.marker_instances.len());
        let centers: Vec<[f32; 2]> = scene.marker_instances[self.next..end]
            .iter()
            .map(|marker| marker.center)
            .collect();
        renderer.device.write_buffer(
            &self.buffers.points,
            (self.next * 8) as u64,
            bytemuck::cast_slice(&centers),
        );
        self.next = end;
        false
    }
}

impl Buffers {
    pub fn set_color(
        &mut self,
        device: &WebGpuDevice,
        index: usize,
        color: crate::coordinates::Color,
    ) {
        let Some(vertices) = self.vertices.get_mut(index * 4..index * 4 + 4) else {
            return;
        };
        for vertex in vertices.iter_mut() {
            vertex.color = color;
        }
        device.write_buffer(
            &self.styles,
            (index * 4 * std::mem::size_of::<MarkerInstance>()) as u64,
            bytemuck::cast_slice(vertices),
        );
    }
}

impl ChartRenderer {
    pub(super) fn draw_compact_markers<'a>(
        &'a self,
        pass: &mut wgpu::RenderPass<'a>,
        group: &crate::geometry::SceneDrawGroup,
        scene: &PreparedScene,
        transform: Option<&'a pane_axes::PaneAxisGpu>,
    ) -> bool {
        let Some(buffers) = &self.compact_markers else {
            return false;
        };
        let pipeline = self
            .compact_marker_pipeline
            .get()
            .expect("compact marker pipeline");
        pass.set_pipeline(&pipeline.0);
        pass.set_bind_group(
            0,
            transform
                .and_then(|t| t.compact_marker.as_ref())
                .unwrap_or(&pipeline.1),
            &[],
        );
        pass.set_vertex_buffer(1, buffers.points.slice(..));
        for (index, layer) in scene.layer_ranges.iter().enumerate() {
            let mut range =
                layer.marker.start.max(group.marker.start)..layer.marker.end.min(group.marker.end);
            if range.is_empty() {
                continue;
            }
            if layer.marker_monotonic && scene.resident_full_coverage {
                let uniforms = transform.map_or(&scene.marker_uniforms, |t| &t.marker_uniforms);
                range =
                    marker_visible_range(&scene.marker_instances, range, uniforms, group.scissor);
            }
            let start = (index * 4 * std::mem::size_of::<MarkerInstance>()) as u64;
            let end = start + (4 * std::mem::size_of::<MarkerInstance>()) as u64;
            pass.set_vertex_buffer(0, buffers.styles.slice(start..end));
            pass.draw(0..4, range.start as u32..range.end as u32);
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
        assert_eq!(point_layout().array_stride, 8);
        scene.layer_ranges[0].marker_uniform = false;
        assert!(
            !eligible(&scene),
            "Per-cell heatmap colors must keep their generic instances"
        );
    }
}
