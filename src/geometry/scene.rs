use crate::coordinates::Color;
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
    pub const ATTRIBUTES: [wgpu::VertexAttribute; 6] = wgpu::vertex_attr_array![0 => Float32x2, 1 => Float32x4, 2 => Float32x4, 3 => Float32x4, 4 => Float32x4, 5 => Float32];

    pub fn layout<'a>() -> wgpu::VertexBufferLayout<'a> {
        wgpu::VertexBufferLayout {
            array_stride: std::mem::size_of::<Self>() as wgpu::BufferAddress,
            step_mode: wgpu::VertexStepMode::Vertex,
            attributes: &Self::ATTRIBUTES,
        }
    }
}

#[repr(C)]
#[derive(Clone, Copy, Debug, bytemuck::Pod, bytemuck::Zeroable)]
pub struct SolidUniforms {
    pub translate: [f32; 2],
    pub scale: [f32; 2],
}

#[repr(C)]
#[derive(Clone, Copy, Debug, bytemuck::Pod, bytemuck::Zeroable)]
pub struct QuadVertex {
    pub corner: [f32; 2],
}

impl QuadVertex {
    pub const ATTRIBUTES: [wgpu::VertexAttribute; 1] = wgpu::vertex_attr_array![0 => Float32x2];

    pub fn layout<'a>() -> wgpu::VertexBufferLayout<'a> {
        wgpu::VertexBufferLayout {
            array_stride: std::mem::size_of::<Self>() as wgpu::BufferAddress,
            step_mode: wgpu::VertexStepMode::Vertex,
            attributes: &Self::ATTRIBUTES,
        }
    }
}

#[repr(C)]
#[derive(Clone, Copy, Debug, bytemuck::Pod, bytemuck::Zeroable)]
pub struct LineQuadVertex {
    pub side: f32,
    pub along: f32,
}

impl LineQuadVertex {
    pub const ATTRIBUTES: [wgpu::VertexAttribute; 2] =
        wgpu::vertex_attr_array![0 => Float32, 1 => Float32];

    pub fn layout<'a>() -> wgpu::VertexBufferLayout<'a> {
        wgpu::VertexBufferLayout {
            array_stride: std::mem::size_of::<Self>() as wgpu::BufferAddress,
            step_mode: wgpu::VertexStepMode::Vertex,
            attributes: &Self::ATTRIBUTES,
        }
    }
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

#[repr(C)]
#[derive(Clone, Copy, Debug, bytemuck::Pod, bytemuck::Zeroable)]
pub struct CompactLineSegmentInstance {
    pub start: [f32; 2],
    pub end: [f32; 2],
    pub color: Color,
    pub width: f32,
    pub antialias: f32,
}

/// Points are shared by adjacent segments. Six identical style vertices supply
/// one style per draw without duplicating it for every instance.
#[repr(C)]
#[derive(Clone, Copy, Debug, Default, bytemuck::Pod, bytemuck::Zeroable)]
pub struct ResidentLineStyle {
    pub color: Color,
    pub width: f32,
    pub antialias: f32,
    pub join: [f32; 2],
}
impl ResidentLineStyle {
    pub const ATTRIBUTES: [wgpu::VertexAttribute; 4] = wgpu::vertex_attr_array![
        6 => Float32x4, 7 => Float32, 8 => Float32, 10 => Float32x2
    ];
    pub fn layout<'a>() -> wgpu::VertexBufferLayout<'a> {
        wgpu::VertexBufferLayout {
            array_stride: std::mem::size_of::<Self>() as u64,
            step_mode: wgpu::VertexStepMode::Vertex,
            attributes: &Self::ATTRIBUTES,
        }
    }
}
pub fn resident_point_layout<'a>(
    attributes: &'a [wgpu::VertexAttribute],
) -> wgpu::VertexBufferLayout<'a> {
    wgpu::VertexBufferLayout {
        array_stride: 8,
        step_mode: wgpu::VertexStepMode::Instance,
        attributes,
    }
}

impl CompactLineSegmentInstance {
    pub const ATTRIBUTES: [wgpu::VertexAttribute; 5] = wgpu::vertex_attr_array![
        2 => Float32x2,
        3 => Float32x2,
        4 => Float32x4,
        5 => Float32,
        6 => Float32
    ];

    pub fn layout<'a>() -> wgpu::VertexBufferLayout<'a> {
        wgpu::VertexBufferLayout {
            array_stride: std::mem::size_of::<Self>() as wgpu::BufferAddress,
            step_mode: wgpu::VertexStepMode::Instance,
            attributes: &Self::ATTRIBUTES,
        }
    }
}

impl LineSegmentInstance {
    pub const ATTRIBUTES: [wgpu::VertexAttribute; 9] = wgpu::vertex_attr_array![
        2 => Float32x2,
        3 => Float32x2,
        4 => Float32x2,
        5 => Float32x2,
        6 => Float32x4,
        7 => Float32,
        8 => Float32,
        9 => Float32x2,
        10 => Float32x2
    ];

    pub fn layout<'a>() -> wgpu::VertexBufferLayout<'a> {
        wgpu::VertexBufferLayout {
            array_stride: std::mem::size_of::<Self>() as wgpu::BufferAddress,
            step_mode: wgpu::VertexStepMode::Instance,
            attributes: &Self::ATTRIBUTES,
        }
    }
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
    /// Physical pixel half extents for exact rectangular cells, shape code 3.
    pub rectangle_half_size: [f32; 2],
}

impl MarkerInstance {
    pub const ATTRIBUTES: [wgpu::VertexAttribute; 7] = wgpu::vertex_attr_array![
        2 => Float32x2,
        3 => Float32,
        4 => Float32,
        5 => Float32x4,
        6 => Float32x4,
        7 => Float32,
        8 => Float32x2
    ];

    pub fn layout<'a>() -> wgpu::VertexBufferLayout<'a> {
        wgpu::VertexBufferLayout {
            array_stride: std::mem::size_of::<Self>() as wgpu::BufferAddress,
            step_mode: wgpu::VertexStepMode::Instance,
            attributes: &Self::ATTRIBUTES,
        }
    }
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
    pub palette: PaletteUniforms,
    pub solid_vertices: Vec<SolidVertex>,
    pub axis_ranges: Vec<AxisSceneRange>,
    pub grid_solid_len: usize,
    pub overlay_solid_len: usize,
    #[allow(dead_code)]
    pub layer_ranges: Vec<LayerSceneRange>,
    pub draw_groups: Vec<SceneDrawGroup>,
    pub line_segments: Vec<LineSegmentInstance>,
    pub compact_line_segments: Vec<CompactLineSegmentInstance>,
    pub line_draws: Vec<LineSceneRange>,
    /// Whether resident geometry covers the entire source extent, including offscreen data.
    pub resident_full_coverage: bool,
    pub resident_points: Vec<[f32; 2]>,
    pub resident_styles: Vec<ResidentLineStyle>,
    pub resident_lods: Vec<Vec<ResidentLineLod>>,
    pub raw_points: usize,
    pub line_uniforms: LineUniforms,
    pub marker_instances: Vec<MarkerInstance>,
    pub marker_uniforms: MarkerUniforms,
    pub clear_color: wgpu::Color,
    pub plot_area: [u32; 4],
}

/// A view over immutable original values. No cell geometry is materialized.
#[derive(Clone, Debug)]
pub(crate) struct HeatmapScene {
    pub(crate) pane_id: String,
    pub(crate) grid: std::sync::Arc<crate::native_heatmap::HeatmapGrid>,
    pub(crate) opacity: f32,
    pub(crate) view: HeatmapView,
}

#[derive(Clone, Copy, Debug)]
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
#[allow(dead_code)]
pub struct LayerSceneRange {
    pub solid: Range<usize>,
    pub line: Range<usize>,
    pub compact_line: Range<usize>,
    pub marker: Range<usize>,
    /// Binary-search culling requires monotonic source X; arbitrary scatter
    /// layers keep their original order and rely on the GPU scissor.
    pub marker_monotonic: bool,
    pub marker_uniform: bool,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum LineSceneKind {
    Expanded,
    #[expect(dead_code, reason = "Retained compact-line renderer representation")]
    Compact,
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
    pub line: Range<usize>,
    pub compact_line: Range<usize>,
    pub line_draws: Range<usize>,
    pub marker: Range<usize>,
    pub overlay_solid: Range<usize>,
}

#[derive(Clone, Debug)]
pub struct ResidentLineLod {
    pub max_x_scale: f32,
    pub range: Range<usize>,
}
