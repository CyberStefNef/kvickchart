use super::*;

/// One bounded native GPU image of the batch over its original grid/background.
/// Full-width grid/axis geometry also stays in the original native buffers.
pub(super) struct RevealRaster {
    image: Texture,
    pub dirty: bool,
}
impl RevealRaster {
    pub(super) fn new(gl: &Rc<Gl>, size: [u32; 2]) -> Option<Self> {
        // At most 16 MiB for the 8-bit data image, independent of row count.
        if size.contains(&0) || u64::from(size[0]) * u64::from(size[1]) > 4 * 1024 * 1024 {
            return None;
        }
        Some(Self {
            image: gl.render_texture(size),
            dirty: true,
        })
    }
    pub(super) fn bytes(&self) -> u64 {
        u64::from(self.image.size[0]) * u64::from(self.image.size[1]) * 4
    }
    pub(super) fn prepare(&mut self, renderer: &ChartRenderer, scene: &PreparedScene) -> bool {
        if !self.dirty {
            return false;
        }
        let mut pass = renderer
            .gpu
            .gl
            .pass(Target::Texture(&self.image), Some(scene.clear_color));
        for (index, group) in scene.draw_groups.iter().enumerate() {
            pass.scissor(group.scissor);
            renderer.draw_solids(&mut pass, group.grid_solid.clone(), None);
            renderer.draw_group_data(&mut pass, index, scene, false, None, None);
        }
        self.dirty = false;
        true
    }
    pub(super) fn draw<'a>(&'a self, renderer: &'a ChartRenderer, pass: &mut Pass<'a>) {
        // Copy native pixels exactly, including transparent backgrounds.
        // Reblending a transparent data-only image would round alpha twice.
        renderer.draw_image(pass, &self.image, [0.0; 2], false);
    }
}
