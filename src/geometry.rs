mod scene;
pub(crate) use scene::{HeatmapScene, HeatmapView};

pub(crate) use scene::resident_point_layout;
pub use scene::{
    AxisNavigation, AxisSceneRange, CompactLineSegmentInstance, LayerSceneRange, LineQuadVertex,
    LineSceneKind, LineSceneRange, LineSegmentInstance, LineUniforms, MarkerInstance,
    MarkerUniforms, PALETTE_CAPACITY, PaletteUniforms, PreparedScene, QuadVertex, RenderMetrics,
    ResidentLineLod, ResidentLineStyle, SceneDrawGroup, SolidUniforms, SolidVertex,
};

#[cfg(test)]
pub use scene::AxisNavigationPhase;
