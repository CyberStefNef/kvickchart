use crate::coordinates::Color;
use crate::gl::{ClearColor, Layout};
use std::ops::Range;

pub const PALETTE_CAPACITY: usize = 64;

#[repr(C)]
#[derive(Clone, Copy, Debug, Default, bytemuck::Pod, bytemuck::Zeroable)]
pub struct SolidVertex {
    pub position: [f32; 2],
    pub color: Color,
    pub rect: [f32; 4],
    pub radii: [f32; 4],
    pub stroke: Color,
    pub stroke_width: f32,
}

impl SolidVertex {
    pub(crate) const LAYOUT: Layout = Layout {
        stride: std::mem::size_of::<Self>(),
        instanced: false,
        attributes: &[(0, 2), (1, 4), (2, 4), (3, 4), (4, 4), (5, 1)],
        integer: None,
    };
}

/// A filled shape with two upright sides: a bar, a cell, or the piece of an area between two
/// samples. All positions are clip coordinates.
#[repr(C)]
#[derive(Clone, Copy, Debug, PartialEq, bytemuck::Pod, bytemuck::Zeroable)]
pub struct FillInstance {
    /// The left and the right side.
    pub sides: [f32; 2],
    /// The upper and the lower end of the left side, then of the right side.
    pub ends: [f32; 4],
    pub color: Color,
    /// The share of the opacity at the upper and at the lower edge of the plot.
    pub fade: [f32; 2],
    /// The radius of the corners of a rectangle in device pixels, or `SOFT` or that of a `cell`.
    pub edge: f32,
}

impl FillInstance {
    pub(crate) const LAYOUT: Layout = Layout {
        stride: std::mem::size_of::<Self>(),
        instanced: true,
        attributes: &[(0, 2), (1, 4), (2, 4), (3, 2), (4, 1)],
        integer: None,
    };
    /// Smooth upper and lower ends.
    pub(crate) const SOFT: f32 = -1.0;
    /// A cell of a heatmap with that many device pixels between it and the next one.
    pub(crate) fn cell(gap: f32) -> f32 {
        if gap > 0.0 { -2.0 - gap } else { 0.0 }
    }
}

#[repr(C)]
#[derive(Clone, Copy, Debug, bytemuck::Pod, bytemuck::Zeroable)]
pub struct SolidUniforms {
    pub translate: [f32; 2],
    pub scale: [f32; 2],
    pub viewport: [f32; 2],
    /// The upper and the lower edge of the plot in clip coordinates, for fills that fade.
    pub plot: [f32; 2],
}

impl SolidUniforms {
    pub fn identity(viewport: [f32; 2]) -> Self {
        Self {
            translate: [0.0; 2],
            scale: [1.0; 2],
            viewport,
            plot: [1.0, -1.0],
        }
    }
}

#[repr(C)]
#[derive(Clone, Copy, Debug, bytemuck::Pod, bytemuck::Zeroable)]
pub struct QuadVertex {
    pub corner: [f32; 2],
}

impl QuadVertex {
    pub(crate) const LAYOUT: Layout = Layout {
        stride: std::mem::size_of::<Self>(),
        instanced: false,
        attributes: &[(0, 2)],
        integer: None,
    };
}

#[repr(C)]
#[derive(Clone, Copy, Debug, bytemuck::Pod, bytemuck::Zeroable)]
pub struct LineQuadVertex {
    pub side: f32,
    pub along: f32,
}

impl LineQuadVertex {
    pub(crate) const LAYOUT: Layout = Layout {
        stride: std::mem::size_of::<Self>(),
        instanced: false,
        attributes: &[(0, 1), (1, 1)],
        integer: None,
    };
}

#[repr(C)]
#[derive(Clone, Copy, Debug, bytemuck::Pod, bytemuck::Zeroable)]
pub struct LineSegmentInstance {
    pub previous: [f32; 2],
    pub start: [f32; 2],
    pub end: [f32; 2],
    pub next: [f32; 2],
    pub color: Color,
    pub width: f32,
    /// Positive: smooth edge radius; negative: pixel-area coverage with abs(radius) geometry padding.
    pub antialias: f32,
    pub caps: [f32; 2],
    pub join: [f32; 2],
}

/// A resident line is drawn as a strip with that many corners, each of which reads a style.
pub(crate) const STYLE_VERTICES: usize = 4;

/// Points are shared by adjacent segments. Identical styles, one for each corner,
/// supply one style per draw without duplicating it for every instance.
#[repr(C)]
#[derive(Clone, Copy, Debug, Default, bytemuck::Pod, bytemuck::Zeroable)]
pub struct ResidentLineStyle {
    pub color: Color,
    pub width: f32,
    pub antialias: f32,
    pub join: [f32; 2],
}
impl ResidentLineStyle {
    pub(crate) const LAYOUT: Layout = Layout {
        stride: std::mem::size_of::<Self>(),
        instanced: false,
        attributes: &[(6, 4), (7, 1), (8, 1), (10, 2)],
        integer: None,
    };

    /// Where a scene has the copies of the style with this index.
    pub(crate) fn range(index: usize) -> Range<usize> {
        index * STYLE_VERTICES..(index + 1) * STYLE_VERTICES
    }
}
/// One corner of a segment: the previous point, start, end, or next point.
pub(crate) const fn resident_point_layout(attributes: &'static [(u32, usize)]) -> Layout {
    Layout {
        stride: 8,
        instanced: true,
        attributes,
        integer: None,
    }
}

impl LineSegmentInstance {
    pub(crate) const LAYOUT: Layout = Layout {
        stride: std::mem::size_of::<Self>(),
        instanced: true,
        attributes: &[
            (2, 2),
            (3, 2),
            (4, 2),
            (5, 2),
            (6, 4),
            (7, 1),
            (8, 1),
            (9, 2),
            (10, 2),
        ],
        integer: None,
    };
}

#[repr(C)]
#[derive(Clone, Copy, Debug, bytemuck::Pod, bytemuck::Zeroable)]
pub struct MarkerInstance {
    pub center: [f32; 2],
    pub radius: f32,
    pub shape: f32,
    pub color: Color,
    pub stroke_color: Color,
    pub stroke_width: f32,
}

impl MarkerInstance {
    pub(crate) const LAYOUT: Layout = Layout {
        stride: std::mem::size_of::<Self>(),
        instanced: true,
        attributes: &[(2, 2), (3, 1), (4, 1), (5, 4), (6, 4), (7, 1)],
        integer: None,
    };
}

#[repr(C)]
#[derive(Clone, Copy, Debug, bytemuck::Pod, bytemuck::Zeroable)]
pub struct MarkerUniforms {
    pub viewport: [f32; 2],
    pub translate: [f32; 2],
    pub scale: [f32; 2],
    pub _padding: [f32; 2],
}

#[repr(C)]
#[derive(Clone, Copy, Debug, bytemuck::Pod, bytemuck::Zeroable)]
pub struct LineUniforms {
    pub viewport: [f32; 2],
    pub scale: [f32; 2],
    pub translate: [f32; 2],
    pub _padding: [f32; 2],
}

#[repr(C)]
#[derive(Clone, Copy, Debug, PartialEq, bytemuck::Pod, bytemuck::Zeroable)]
pub struct PaletteUniforms {
    pub colors: [[f32; 4]; PALETTE_CAPACITY],
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct RenderMetrics {
    pub width: u32,
    pub height: u32,
    pub device_pixel_ratio: f32,
}

impl RenderMetrics {
    pub fn new(width: u32, height: u32, device_pixel_ratio: f32) -> Self {
        Self {
            width: width.max(1),
            height: height.max(1),
            device_pixel_ratio: crate::gpu::normalized_device_pixel_ratio(device_pixel_ratio),
        }
    }
}

#[derive(Clone)]
pub struct PreparedScene {
    pub(crate) heatmaps: Vec<HeatmapScene>,
    pub(crate) cells: Vec<CellInstance>,
    pub(crate) cell_layers: Vec<CellLayer>,
    pub palette: PaletteUniforms,
    pub solid_vertices: Vec<SolidVertex>,
    pub fills: Vec<FillInstance>,
    pub axis_ranges: Vec<AxisSceneRange>,
    pub layer_ranges: Vec<LayerSceneRange>,
    /// Series behind each layer range.
    pub(crate) layer_ids: Vec<String>,
    pub(crate) dimmed_layers: Vec<Option<crate::renderer::emphasis::DimmedLayer>>,
    pub draw_groups: Vec<SceneDrawGroup>,
    pub line_segments: Vec<LineSegmentInstance>,
    pub line_draws: Vec<LineSceneRange>,
    /// Whether resident geometry covers the entire source extent, including offscreen data.
    pub resident_full_coverage: bool,
    pub resident_points: Vec<[f32; 2]>,
    pub resident_styles: Vec<ResidentLineStyle>,
    pub resident_lods: Vec<Vec<ResidentLineLod>>,
    /// For lines whose x has no order, by which the visible part of the others is found.
    pub resident_boxes: Vec<Vec<ResidentLineBox>>,
    /// Up to which scale the segments of a line are complete, if only some of them fit.
    pub resident_limits: Vec<f32>,
    pub raw_points: usize,
    pub line_uniforms: LineUniforms,
    /// The points of each series that all look the same, in the order of the series.
    pub(crate) point_layers: Vec<super::PointLayer>,
    /// All other markers.
    pub marker_instances: Vec<MarkerInstance>,
    pub marker_uniforms: MarkerUniforms,
    pub(crate) clear_color: ClearColor,
}

#[cfg(any(test, feature = "native"))]
impl PreparedScene {
    /// All markers of a series.
    pub(crate) fn markers(&self, series: usize) -> impl Iterator<Item = MarkerInstance> + '_ {
        let layers = self.point_layers.iter();
        let points = layers
            .filter(move |points| points.series == series)
            .flat_map(|points| {
                let centers = points.centers.iter();
                centers.map(|center| MarkerInstance {
                    center: *center,
                    ..points.style
                })
            });
        let others = self.layer_ranges[series].marker.clone();
        points.chain(self.marker_instances[others].iter().copied())
    }

    /// The series whose markers a draw group has.
    pub(crate) fn series_with_markers(&self, group: usize) -> impl Iterator<Item = usize> + '_ {
        let others = self.draw_groups[group].marker.clone();
        (0..self.layer_ranges.len()).filter(move |series| {
            let marker = &self.layer_ranges[*series].marker;
            !marker.is_empty() && others.contains(&marker.start)
                || self
                    .point_layers
                    .iter()
                    .any(|points| points.series == *series && points.group == group)
        })
    }
}

/// The colors that a heatmap can keep on the GPU.
pub(crate) const CELL_COLORS: usize = 256;

/// The same for a heatmap in regular lanes. `heatmap.frag` has this length too.
pub(crate) const GRID_COLORS: usize = 64;

/// A heatmap cell that does not lie in a regular lane.
#[repr(C)]
#[derive(Clone, Copy, Debug, PartialEq, bytemuck::Pod, bytemuck::Zeroable)]
pub struct CellInstance {
    /// In clip coordinates.
    pub center: [f32; 2],
    /// From 0 at the start to 1 at the end of the `basis` of its layer.
    pub value: f32,
}

impl CellInstance {
    pub(crate) const LAYOUT: Layout = Layout {
        stride: std::mem::size_of::<Self>(),
        instanced: true,
        attributes: &[(0, 2), (1, 1)],
        integer: None,
    };
}

/// What the cells of a series have in common.
#[derive(Clone, Debug)]
pub(crate) struct CellLayer {
    pub(crate) series: usize,
    /// The draw group.
    pub(crate) group: usize,
    pub(crate) cells: Range<usize>,
    /// All cells instead of the ones above, if they lie in regular columns and rows.
    pub(crate) grid: Option<super::CellGrid>,
    /// In clip coordinates.
    pub(crate) half_size: [f32; 2],
    /// Device pixels between two cells.
    pub(crate) gap: f32,
    pub(crate) colors: Vec<Color>,
    pub(crate) opacity: f32,
    /// 1.0 unless another series is highlighted.
    pub(crate) dim: f32,
    pub(crate) basis: [f64; 2],
    /// The values of the first and the last color.
    pub(crate) domain: [f64; 2],
    pub(crate) boxes: Vec<ResidentLineBox>,
    /// What smaller scales need of cells at any place, from the smallest one on.
    pub(crate) levels: Vec<CellLevel>,
    /// Up to which scale none of these cells is missing.
    pub(crate) limit: f32,
}

/// The cells that show up to a certain scale.
#[derive(Clone, Debug)]
pub(crate) struct CellLevel {
    pub(crate) scale: f32,
    pub(crate) cells: Range<usize>,
    pub(crate) boxes: Vec<ResidentLineBox>,
}

impl CellLayer {
    /// The cells that a view at this scale needs, and the boxes around them.
    pub(crate) fn level(&self, scale: [f32; 2]) -> (&Range<usize>, &[ResidentLineBox]) {
        let level = self
            .levels
            .iter()
            .find(|level| scale.iter().all(|scale| scale.abs() <= level.scale));
        level.map_or((&self.cells, &self.boxes), |level| {
            (&level.cells, &level.boxes)
        })
    }

    /// Whether a view at this scale shows as much as all rows would.
    pub(crate) fn is_complete(&self, scale: [f32; 2], viewport: [f32; 2]) -> bool {
        let limits = match &self.grid {
            Some(grid) => grid.limits(viewport),
            None => [self.limit; 2],
        };
        (0..2).all(|axis| scale[axis].abs() <= limits[axis])
    }

    /// The factor and the summand that turn a stored value into its place between the colors.
    pub(crate) fn value_map(&self) -> [f32; 2] {
        let span = self.domain[1] - self.domain[0];
        if span > 0.0 {
            let stored = self.basis[1] - self.basis[0];
            let shift = (self.basis[0] - self.domain[0]) / span;
            [(stored / span) as f32, shift as f32]
        } else {
            [0.0, 0.5]
        }
    }
}

/// A view over immutable original values. No cell geometry is materialized.
#[derive(Clone, Debug)]
pub(crate) struct HeatmapScene {
    pub(crate) pane_id: String,
    pub(crate) series_id: String,
    pub(crate) grid: std::sync::Arc<crate::native_heatmap::HeatmapGrid>,
    pub(crate) opacity: f32,
    /// 1.0 unless another series is highlighted.
    pub(crate) dim: f32,
    /// Device pixels between two cells.
    pub(crate) gap: f32,
    pub(crate) view: HeatmapView,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub(crate) struct HeatmapView {
    pub(crate) rect: [f64; 4],
    pub(crate) index_at_left: f64,
    pub(crate) index_per_pixel: f64,
    pub(crate) y: [f64; 2],
}

#[derive(Clone, Debug)]
pub struct AxisSceneRange {
    pub pane_id: String,
    pub axis_id: String,
    pub vertices: Range<usize>,
    pub color: Color,
    pub hover_color: Color,
    pub active_color: Color,
}

#[derive(Clone, Debug, PartialEq, Eq, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AxisNavigation {
    pub pane_id: String,
    pub axis_id: String,
    pub state: AxisNavigationPhase,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, serde::Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum AxisNavigationPhase {
    Hover,
    Active,
}

impl AxisSceneRange {
    pub fn navigation_color(&self, navigation: Option<&AxisNavigation>) -> Color {
        match navigation
            .filter(|state| state.pane_id == self.pane_id && state.axis_id == self.axis_id)
        {
            Some(state) if state.state == AxisNavigationPhase::Active => self.active_color,
            Some(_) => self.hover_color,
            None => self.color,
        }
    }
}

#[derive(Clone, Debug)]
pub struct LayerSceneRange {
    pub solid: Range<usize>,
    pub fill: Range<usize>,
    pub line: Range<usize>,
    pub marker: Range<usize>,
    /// Binary-search culling requires monotonic source X; arbitrary scatter
    /// layers keep their original order and rely on the GPU scissor.
    pub marker_monotonic: bool,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum LineSceneKind {
    Expanded,
    Resident(usize),
}

#[derive(Clone, Debug, PartialEq)]
pub struct LineSceneRange {
    pub kind: LineSceneKind,
    pub range: Range<usize>,
}

#[derive(Clone, Debug, PartialEq)]
pub struct SceneDrawGroup {
    /// Independent transforms for consecutive series sharing this axis pair.
    pub axes: Option<(String, String)>,
    /// Rebuild indexed interval rectangles in the same preview frame as resident data.
    pub dynamic_data: bool,
    pub multisample: bool,
    pub pane_id: String,
    pub scissor: [u32; 4],
    pub grid_solid: Range<usize>,
    pub data_solid: Range<usize>,
    pub fill: Range<usize>,
    pub line: Range<usize>,
    pub line_draws: Range<usize>,
    pub marker: Range<usize>,
    pub overlay_solid: Range<usize>,
}

impl SceneDrawGroup {
    /// The data of the group starts with what the scene gets next.
    pub(crate) fn open(&mut self, scene: &PreparedScene) {
        for (range, start) in self.data_ranges(scene) {
            *range = start..start;
        }
    }

    pub(crate) fn close(&mut self, scene: &PreparedScene) {
        for (range, end) in self.data_ranges(scene) {
            range.end = end;
        }
    }

    fn data_ranges(&mut self, scene: &PreparedScene) -> [(&mut Range<usize>, usize); 5] {
        [
            (&mut self.data_solid, scene.solid_vertices.len()),
            (&mut self.fill, scene.fills.len()),
            (&mut self.line, scene.line_segments.len()),
            (&mut self.line_draws, scene.line_draws.len()),
            (&mut self.marker, scene.marker_instances.len()),
        ]
    }
}

#[derive(Clone, Debug)]
pub struct ResidentLineLod {
    /// The largest scale of each axis at which these points still look like all of them.
    pub max_scale: [f32; 2],
    pub range: Range<usize>,
}

/// Consecutive segments of a line that goes back and forth, and the rectangle around them.
#[derive(Clone, Debug, PartialEq)]
pub struct ResidentLineBox {
    pub range: Range<usize>,
    pub min: [f32; 2],
    pub max: [f32; 2],
}
