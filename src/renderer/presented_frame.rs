use super::*;

/// Preview and commit may ask for exactly the same image. Compare small visual
/// inputs byte-for-byte; geometry uploads invalidate the epoch. No image hashes
/// or approximate domain comparisons can hide a changed data point.
pub(super) struct PresentedFrame {
    epoch: u64,
    uniforms: Vec<u8>,
    palette: Vec<u8>,
    solids: Vec<u8>,
    styles: Vec<u8>,
    clear: crate::gl::ClearColor,
    groups: Vec<crate::geometry::SceneDrawGroup>,
    draws: Vec<crate::geometry::LineSceneRange>,
}
impl PresentedFrame {
    fn eligible(scene: &PreparedScene) -> bool {
        pan_cache::has_only_resident_lines(scene) && scene.line_segments.is_empty()
    }
    pub(super) fn capture(scene: &PreparedScene, epoch: u64) -> Option<Self> {
        Self::eligible(scene).then(|| Self {
            epoch,
            uniforms: bytemuck::bytes_of(&scene.line_uniforms).to_vec(),
            palette: bytemuck::bytes_of(&scene.palette).to_vec(),
            solids: bytemuck::cast_slice(&scene.solid_vertices).to_vec(),
            styles: bytemuck::cast_slice(&scene.resident_styles).to_vec(),
            clear: scene.clear_color,
            groups: scene.draw_groups.clone(),
            draws: scene.line_draws.clone(),
        })
    }
    pub(super) fn matches(&self, scene: &PreparedScene, epoch: u64) -> bool {
        Self::eligible(scene)
            && self.epoch == epoch
            && self.uniforms == bytemuck::bytes_of(&scene.line_uniforms)
            && self.palette == bytemuck::bytes_of(&scene.palette)
            && self.solids == bytemuck::cast_slice::<_, u8>(&scene.solid_vertices)
            && self.styles == bytemuck::cast_slice::<_, u8>(&scene.resident_styles)
            && self.clear == scene.clear_color
            && self.groups == scene.draw_groups
            && self.draws == scene.line_draws
    }
}
