//! Pie panes use sample coverage for the complete mesh, including shared edges.
//! Allocated lazily; other chart types draw straight to the canvas.
use super::*;
use crate::gl::Multisample;

pub(super) struct PieMsaa {
    target: Multisample,
}

impl PieMsaa {
    pub(super) fn new(gl: &Rc<Gl>, size: [u32; 2]) -> Self {
        Self {
            target: gl.multisample(size),
        }
    }

    pub(super) fn size(&self) -> [u32; 2] {
        self.target.resolved.size
    }

    /// Draw all pies over the background and average the samples.
    pub(super) fn prepare(&self, renderer: &ChartRenderer, scene: &PreparedScene) {
        let mut pass = renderer
            .gpu
            .gl
            .pass(Target::Multisample(&self.target), Some(scene.clear_color));
        for group in scene.draw_groups.iter().filter(|g| g.multisample) {
            pass.scissor(group.scissor);
            renderer.draw_solids(&mut pass, group.data_solid.clone(), None);
        }
        self.target.resolve();
    }

    /// Cover the canvas with the prepared image.
    pub(super) fn draw<'a>(&'a self, renderer: &'a ChartRenderer, pass: &mut Pass<'a>) {
        renderer.draw_image(pass, &self.target.resolved, [0.0; 2], false);
    }
}
