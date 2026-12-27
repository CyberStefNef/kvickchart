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
    plot: [u32; 4],
    groups: Vec<crate::geometry::SceneDrawGroup>,
    draws: Vec<crate::geometry::LineSceneRange>,
}
impl PresentedFrame {
    fn eligible(scene: &PreparedScene) -> bool {
        scene.draw_groups.len() == 1
            && scene.line_draws.len() >= 32
            && scene.line_segments.is_empty()
            && scene.compact_line_segments.is_empty()
            && scene.marker_instances.is_empty()
            && scene.point_layers.is_empty()
            && scene.fills.is_empty()
            && scene.cell_layers.is_empty()
            && scene
                .line_draws
                .iter()
                .all(|d| matches!(d.kind, crate::geometry::LineSceneKind::Resident(_)))
    }
    pub(super) fn capture(scene: &PreparedScene, epoch: u64) -> Option<Self> {
        Self::eligible(scene).then(|| Self {
            epoch,
            uniforms: bytemuck::bytes_of(&scene.line_uniforms).to_vec(),
            palette: bytemuck::bytes_of(&scene.palette).to_vec(),
            solids: bytemuck::cast_slice(&scene.solid_vertices).to_vec(),
            styles: bytemuck::cast_slice(&scene.resident_styles).to_vec(),
            clear: scene.clear_color,
            plot: scene.plot_area,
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
            && self.plot == scene.plot_area
            && self.groups == scene.draw_groups
            && self.draws == scene.line_draws
    }
}
