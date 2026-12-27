//! Points that all look the same. The GPU gets only a center for each of them, and their common
//! style as the four corners of one marker.
use super::*;
use crate::geometry::PointLayer;
use crate::gl::Layout;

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

pub(super) struct PointBuffers {
    centers: Buffer,
    style: Buffer,
}

impl PointBuffers {
    fn new(gl: &Rc<Gl>, layer: &PointLayer) -> Self {
        Self {
            centers: gl.vertex_buffer((layer.len() * POINT_LAYOUT.stride) as u64),
            style: gl.vertex_buffer_from(&corners(layer)),
        }
    }

    pub fn replace(&mut self, layer: &PointLayer) {
        self.centers.replace(&layer.centers);
        self.write_style(layer);
    }

    pub fn write_style(&self, layer: &PointLayer) {
        self.style.write(0, &corners(layer));
    }
}

fn corners(layer: &PointLayer) -> [MarkerInstance; 4] {
    [[-1.0, -1.0], [1.0, -1.0], [-1.0, 1.0], [1.0, 1.0]].map(|corner| MarkerInstance {
        center: corner,
        ..layer.style
    })
}

/// Buffers for the layers of a scene, of which the first ones may be there already.
pub(super) fn resize(buffers: &mut Vec<PointBuffers>, gl: &Rc<Gl>, layers: &[PointLayer]) {
    buffers.truncate(layers.len());
    for layer in &layers[buffers.len()..] {
        buffers.push(PointBuffers::new(gl, layer));
    }
}

/// Sends the points of a scene to the GPU little by little.
#[derive(Default)]
pub(super) struct Upload {
    pub buffers: Vec<PointBuffers>,
    layer: usize,
    next: usize,
}

impl Upload {
    pub fn new(gl: &Rc<Gl>, scene: &PreparedScene) -> Self {
        let mut buffers = Vec::new();
        resize(&mut buffers, gl, &scene.point_layers);
        Self {
            buffers,
            layer: 0,
            next: 0,
        }
    }

    /// Returns whether the GPU has all points. Nothing needs those in the memory any more then.
    pub fn step(&mut self, scene: &mut PreparedScene) -> bool {
        while let Some(layer) = scene.point_layers.get_mut(self.layer) {
            let end = (self.next + SCENE_UPLOAD_CHUNK_BYTES / POINT_LAYOUT.stride)
                .min(layer.centers.len());
            if self.next < end {
                self.buffers[self.layer].centers.write(
                    (self.next * POINT_LAYOUT.stride) as u64,
                    &layer.centers[self.next..end],
                );
                self.next = end;
                return false;
            }
            layer.centers = Vec::new();
            self.layer += 1;
            self.next = 0;
        }
        true
    }
}

impl ChartRenderer {
    pub(super) fn draw_points<'a>(
        &'a self,
        pass: &mut Pass<'a>,
        buffers: &'a PointBuffers,
        layer: &PointLayer,
        uniforms: &MarkerUniforms,
        scissor: [u32; 4],
    ) {
        let visible = layer.visible(uniforms, scissor);
        if visible.is_empty() {
            return;
        }
        pass.program(self.programs.point(), bytemuck::cast(*uniforms), true);
        pass.block(&self.palette);
        pass.vertices(0, &buffers.style, 0);
        pass.vertices(1, &buffers.centers, 0);
        for range in visible {
            pass.draw_instances(4, range);
        }
    }
}
