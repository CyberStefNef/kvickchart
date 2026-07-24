use crate::coordinates::Color;
use std::ops::Range;

pub const PALETTE_CAPACITY: usize = 64;

#[repr(C)]
#[derive(Clone, Copy, Debug, bytemuck::Pod, bytemuck::Zeroable)]
pub struct SolidVertex {
    pub position: [f32; 2],
    pub color: Color,
}

impl SolidVertex {
    pub const ATTRIBUTES: [wgpu::VertexAttribute; 2] =
        wgpu::vertex_attr_array![0 => Float32x2, 1 => Float32x4];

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
    pub _padding: [f32; 2],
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
    pub antialias: f32,
    pub caps: [f32; 2],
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
    pub const ATTRIBUTES: [wgpu::VertexAttribute; 8] = wgpu::vertex_attr_array![
        2 => Float32x2,
        3 => Float32x2,
        4 => Float32x2,
        5 => Float32x2,
        6 => Float32x4,
        7 => Float32,
        8 => Float32,
        9 => Float32x2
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
}

impl MarkerInstance {
    pub const ATTRIBUTES: [wgpu::VertexAttribute; 6] = wgpu::vertex_attr_array![
        2 => Float32x2,
        3 => Float32,
        4 => Float32,
        5 => Float32x4,
        6 => Float32x4,
        7 => Float32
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
            device_pixel_ratio: device_pixel_ratio.max(1.0),
        }
    }
}

#[derive(Clone)]
pub struct PreparedScene {
    pub palette: PaletteUniforms,
    pub solid_vertices: Vec<SolidVertex>,
    pub grid_solid_len: usize,
    pub overlay_solid_len: usize,
    #[allow(dead_code)]
    pub layer_ranges: Vec<LayerSceneRange>,
    pub draw_groups: Vec<SceneDrawGroup>,
    pub line_segments: Vec<LineSegmentInstance>,
    pub compact_line_segments: Vec<CompactLineSegmentInstance>,
    pub line_draws: Vec<LineSceneRange>,
    pub raw_points: usize,
    pub line_uniforms: LineUniforms,
    pub marker_instances: Vec<MarkerInstance>,
    pub marker_uniforms: MarkerUniforms,
    pub clear_color: wgpu::Color,
    pub plot_area: [u32; 4],
}

#[derive(Clone, Debug)]
#[allow(dead_code)]
pub struct LayerSceneRange {
    pub solid: Range<usize>,
    pub line: Range<usize>,
    pub compact_line: Range<usize>,
    pub marker: Range<usize>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum LineSceneKind {
    Expanded,
    Compact,
}

#[derive(Clone, Debug)]
pub struct LineSceneRange {
    pub kind: LineSceneKind,
    pub range: Range<usize>,
}

#[derive(Clone, Debug)]
pub struct SceneDrawGroup {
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
