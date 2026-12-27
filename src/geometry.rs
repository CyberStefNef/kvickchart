mod cell_grid;
mod cover_sieve;
mod points;
mod scene;
pub(crate) use cell_grid::{Added, CellGrid, CellPlaces, Lattice};
pub(crate) use cover_sieve::CoverSieve;
pub(crate) use points::{PointLayer, PointOrder, PointSieve, SIEVE_BITS};
pub(crate) use scene::{
    CELL_COLORS, CellInstance, CellLayer, CellLevel, GRID_COLORS, HeatmapScene, HeatmapView,
};

pub(crate) use scene::resident_point_layout;
pub use scene::{
    AxisNavigation, AxisSceneRange, CompactLineSegmentInstance, FillInstance, LayerSceneRange,
    LineQuadVertex, LineSceneKind, LineSceneRange, LineSegmentInstance, LineUniforms,
    MarkerInstance, MarkerUniforms, PALETTE_CAPACITY, PaletteUniforms, PreparedScene, QuadVertex,
    RenderMetrics, ResidentLineBox, ResidentLineLod, ResidentLineStyle, SceneDrawGroup,
    SolidUniforms, SolidVertex,
};

#[cfg(test)]
pub use scene::AxisNavigationPhase;
