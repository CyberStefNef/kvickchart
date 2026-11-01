//! Texture-backed regular heatmaps. Interaction work scales with lanes and
//! displayed pixels, not the number of retained source observations.
use super::*;
use crate::geometry::{HeatmapScene, HeatmapView};
use crate::native_heatmap::HeatmapGrid;

const TILE_SAMPLES: usize = 1024 * 1024;

#[repr(C)]
#[derive(Clone, Copy, Debug, PartialEq, bytemuck::Pod, bytemuck::Zeroable)]
struct CellView {
    rect: [f32; 4],
    fraction: f32,
    per_pixel: f32,
    half_width: f32,
    opacity: f32,
    base: i32,
    count: u32,
    texture_offset: u32,
    texture_width: u32,
}

#[repr(C)]
#[derive(Clone, Copy, bytemuck::Pod, bytemuck::Zeroable)]
struct StyleUniform {
    colors: [[f32; 4]; 64],
    count: u32,
    padding: [u32; 3],
}

pub(super) struct Pipeline {
    pipeline: wgpu::RenderPipeline,
    layout: wgpu::BindGroupLayout,
}

impl Pipeline {
    pub(super) fn new(device: &wgpu::Device, format: wgpu::TextureFormat) -> Self {
        let shader = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("KvickChart Heatmap Shader"),
            source: wgpu::ShaderSource::Wgsl(
                color_shader(include_str!("../shaders/heatmap.wgsl"), format).into(),
            ),
        });
        let uniform_entry = |binding| wgpu::BindGroupLayoutEntry {
            binding,
            visibility: wgpu::ShaderStages::VERTEX_FRAGMENT,
            ty: wgpu::BindingType::Buffer {
                ty: wgpu::BufferBindingType::Uniform,
                has_dynamic_offset: false,
                min_binding_size: None,
            },
            count: None,
        };
        let layout = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("Heatmap bindings"),
            entries: &[
                uniform_entry(0),
                uniform_entry(1),
                wgpu::BindGroupLayoutEntry {
                    binding: 2,
                    visibility: wgpu::ShaderStages::FRAGMENT,
                    ty: wgpu::BindingType::Texture {
                        sample_type: wgpu::TextureSampleType::Float { filterable: false },
                        view_dimension: wgpu::TextureViewDimension::D2,
                        multisampled: false,
                    },
                    count: None,
                },
            ],
        });
        let pipeline_layout = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some("Heatmap pipeline layout"),
            bind_group_layouts: &[Some(&layout)],
            immediate_size: 0,
        });
        let pipeline = device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
            label: Some("Heatmap pipeline"), layout: Some(&pipeline_layout),
            vertex: wgpu::VertexState { module: &shader, entry_point: Some("vs_main"), buffers: &[wgpu::VertexBufferLayout {
                array_stride: std::mem::size_of::<CellView>() as u64, step_mode: wgpu::VertexStepMode::Instance,
                attributes: &wgpu::vertex_attr_array![0 => Float32x4, 1 => Float32x4, 2 => Sint32x4],
            }], compilation_options: Default::default() },
            primitive: wgpu::PrimitiveState::default(), depth_stencil: None, multisample: wgpu::MultisampleState::default(),
            fragment: Some(wgpu::FragmentState { module: &shader, entry_point: Some("fs_main"), targets: &[Some(wgpu::ColorTargetState { format, blend: Some(premultiplied_alpha_blend()), write_mask: wgpu::ColorWrites::ALL })], compilation_options: Default::default() }),
            multiview_mask: None, cache: None,
        });
        Self { pipeline, layout }
    }
}

#[derive(Clone)]
struct Lane {
    grid: Arc<HeatmapGrid>,
    scene_index: usize,
    first: usize,
    count: usize,
    offset: usize,
}

#[derive(Clone)]
pub(super) struct Tile {
    lanes: Vec<Lane>,
    width: u32,
    _texture: wgpu::Texture,
    viewport_buffer: wgpu::Buffer,
    instance_buffer: wgpu::Buffer,
    _style_buffer: wgpu::Buffer,
    bind_group: wgpu::BindGroup,
    instances: Vec<CellView>,
    viewport: [u32; 2],
    bytes: u64,
}

impl Tile {
    fn new(
        renderer: &ChartRenderer,
        scenes: &[HeatmapScene],
        series: &mut usize,
        source_offset: &mut usize,
    ) -> Self {
        let device = renderer.device.device();
        let width_limit = device.limits().max_texture_dimension_2d.min(1024) as usize;
        let capacity = TILE_SAMPLES.min(width_limit * width_limit);
        let colors = &scenes[*series].grid.colors;
        let mut fractions = vec![-1.0_f32; capacity];
        let mut used = 0;
        let mut lanes = Vec::new();
        while let Some(scene) = scenes
            .get(*series)
            .filter(|scene| &scene.grid.colors == colors)
        {
            let first = *source_offset;
            let count = (scene.grid.length - first).min(capacity - used);
            let span = scene.grid.domain[1] - scene.grid.domain[0];
            scene
                .grid
                .values
                .visit_present(first..first + count, |index, value| {
                    if value.is_finite() {
                        fractions[used + index - first] = if span > 0.0 {
                            ((value - scene.grid.domain[0]) / span).clamp(0.0, 1.0) as f32
                        } else {
                            0.5
                        };
                    }
                });
            lanes.push(Lane {
                grid: scene.grid.clone(),
                scene_index: *series,
                first,
                count,
                offset: used,
            });
            used += count;
            *source_offset += count;
            if *source_offset >= scene.grid.length {
                *series += 1;
                *source_offset = 0;
            }
            if used >= capacity {
                break;
            }
        }
        let width = used.min(width_limit).next_power_of_two() as u32;
        let height = used.div_ceil(width as usize) as u32;
        fractions.truncate(width as usize * height as usize);
        let texture = device.create_texture(&wgpu::TextureDescriptor {
            label: Some("Heatmap original value atlas"),
            size: wgpu::Extent3d {
                width,
                height,
                depth_or_array_layers: 1,
            },
            mip_level_count: 1,
            sample_count: 1,
            dimension: wgpu::TextureDimension::D2,
            format: wgpu::TextureFormat::R32Float,
            usage: wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::COPY_DST,
            view_formats: &[],
        });
        renderer.device.queue().write_texture(
            wgpu::TexelCopyTextureInfo {
                texture: &texture,
                mip_level: 0,
                origin: wgpu::Origin3d::ZERO,
                aspect: wgpu::TextureAspect::All,
            },
            bytemuck::cast_slice(&fractions),
            wgpu::TexelCopyBufferLayout {
                offset: 0,
                bytes_per_row: Some(width * 4),
                rows_per_image: Some(height),
            },
            wgpu::Extent3d {
                width,
                height,
                depth_or_array_layers: 1,
            },
        );
        let buffer = |size, usage| {
            device.create_buffer(&wgpu::BufferDescriptor {
                label: Some("Heatmap atlas uniforms"),
                size,
                usage: usage | wgpu::BufferUsages::COPY_DST,
                mapped_at_creation: false,
            })
        };
        let viewport_buffer = buffer(16, wgpu::BufferUsages::UNIFORM);
        let style_buffer = buffer(
            std::mem::size_of::<StyleUniform>() as u64,
            wgpu::BufferUsages::UNIFORM,
        );
        let instance_buffer = buffer(
            (lanes.len() * std::mem::size_of::<CellView>()).max(4) as u64,
            wgpu::BufferUsages::VERTEX,
        );
        let mut style = StyleUniform {
            colors: [[0.0; 4]; 64],
            count: colors.len() as u32,
            padding: [0; 3],
        };
        style.colors[..colors.len()].copy_from_slice(colors);
        renderer
            .device
            .write_buffer(&style_buffer, 0, bytemuck::bytes_of(&style));
        let bind_group = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("Heatmap atlas"),
            layout: &renderer.heatmap_pipeline.get().unwrap().layout,
            entries: &[
                wgpu::BindGroupEntry {
                    binding: 0,
                    resource: viewport_buffer.as_entire_binding(),
                },
                wgpu::BindGroupEntry {
                    binding: 1,
                    resource: style_buffer.as_entire_binding(),
                },
                wgpu::BindGroupEntry {
                    binding: 2,
                    resource: wgpu::BindingResource::TextureView(
                        &texture.create_view(&Default::default()),
                    ),
                },
            ],
        });
        Self {
            lanes,
            width,
            _texture: texture,
            viewport_buffer,
            instance_buffer,
            _style_buffer: style_buffer,
            bind_group,
            instances: Vec::new(),
            viewport: [0; 2],
            bytes: u64::from(width) * u64::from(height) * 4,
        }
    }

    fn update(&mut self, device: &WebGpuDevice, scenes: &[HeatmapScene], metrics: RenderMetrics) {
        let mut instances = Vec::with_capacity(self.lanes.len());
        for lane in &self.lanes {
            let scene = &scenes[lane.scene_index];
            if let Some(mut view) = tile_view(
                scene.view, &lane.grid, lane.first, lane.count, self.width, metrics,
            ) {
                view.texture_offset = lane.offset as u32;
                view.opacity = scene.opacity;
                instances.push(view);
            } else {
                // Keep stable lane slots for per-pane draws; an empty rectangle
                // produces no fragments and never invents a source sample.
                instances.push(CellView {
                    rect: [0.0; 4],
                    fraction: 0.0,
                    per_pixel: 0.0,
                    half_width: 0.0,
                    opacity: 0.0,
                    base: 0,
                    count: 0,
                    texture_offset: 0,
                    texture_width: self.width,
                });
            }
        }
        if self.instances != instances {
            device.write_buffer(&self.instance_buffer, 0, bytemuck::cast_slice(&instances));
            self.instances = instances;
        }
        if self.viewport != [metrics.width, metrics.height] {
            let viewport = [metrics.width as f32, metrics.height as f32, 0.0, 0.0];
            device.write_buffer(&self.viewport_buffer, 0, bytemuck::cast_slice(&viewport));
            self.viewport = [metrics.width, metrics.height];
        }
    }
}

fn tile_view(
    view: HeatmapView,
    grid: &HeatmapGrid,
    first: usize,
    count: usize,
    width: u32,
    metrics: RenderMetrics,
) -> Option<CellView> {
    let half = grid.width / grid.step.abs() * 0.5;
    let ends = [first as f64 - half, (first + count - 1) as f64 + half]
        .map(|index| view.rect[0] + (index - view.index_at_left) / view.index_per_pixel);
    let left = ends[0].min(ends[1]).max(view.rect[0]);
    let right = ends[0].max(ends[1]).min(view.rect[0] + view.rect[2]);
    let top = view.y[0].min(view.y[1]).max(view.rect[1]);
    let bottom = view.y[0].max(view.y[1]).min(view.rect[1] + view.rect[3]);
    if ![left, right, top, bottom, view.index_per_pixel]
        .iter()
        .all(|v| v.is_finite())
        || left >= right
        || top >= bottom
    {
        return None;
    }
    let at = view.index_at_left + (left - view.rect[0]) * view.index_per_pixel - first as f64;
    let base = at.floor();
    let density = f64::from(metrics.device_pixel_ratio);
    Some(CellView {
        rect: [left, top, right, bottom].map(|v| (v * density) as f32),
        opacity: 1.0,
        fraction: (at - base) as f32,
        per_pixel: (view.index_per_pixel / density) as f32,
        base: base as i32,
        count: count as u32,
        texture_width: width,
        half_width: half as f32,
        texture_offset: 0,
    })
}

#[derive(Default)]
pub(super) struct Upload {
    pub(super) tiles: Vec<Tile>,
    series: usize,
    offset: usize,
    initialized: bool,
}

impl ChartRenderer {
    /// At most four MiB of original values per worker turn. The preceding
    /// complete texture set stays visible until this scene is published.
    pub(super) fn upload_heatmap_step(
        &mut self,
        scenes: &[HeatmapScene],
        upload: &mut Upload,
    ) -> bool {
        if !upload.initialized {
            upload.initialized = true;
            let same = scenes.len() == self.heatmap_sources.len()
                && scenes
                    .iter()
                    .zip(&self.heatmap_sources)
                    .all(|(scene, source)| Arc::ptr_eq(&scene.grid, source));
            if same {
                upload.tiles = self.heatmap_tiles.clone();
                return true;
            }
        } else if upload.series >= scenes.len() {
            return true;
        }
        if upload.series >= scenes.len() {
            return true;
        }
        self.heatmap_pipeline
            .get_or_init(|| Pipeline::new(self.device.device(), self.gpu.config.format));
        let tile = Tile::new(self, scenes, &mut upload.series, &mut upload.offset);
        self.heatmap_texture_uploads += 1;
        upload.tiles.push(tile);
        false
    }

    pub(super) fn update_heatmap_views(&mut self, scenes: &[HeatmapScene], metrics: RenderMetrics) {
        for tile in &mut self.heatmap_tiles {
            tile.update(&self.device, scenes, metrics);
        }
    }

    pub(super) fn draw_heatmaps<'a>(
        &'a self,
        pass: &mut wgpu::RenderPass<'a>,
        group: &crate::geometry::SceneDrawGroup,
        scene: &PreparedScene,
    ) {
        if self.heatmap_tiles.is_empty() {
            return;
        }
        pass.set_pipeline(&self.heatmap_pipeline.get().unwrap().pipeline);
        for tile in &self.heatmap_tiles {
            pass.set_bind_group(0, &tile.bind_group, &[]);
            pass.set_vertex_buffer(0, tile.instance_buffer.slice(..));
            let mut start = None;
            for (index, lane) in tile.lanes.iter().enumerate() {
                let belongs = scene.heatmaps[lane.scene_index].pane_id == group.pane_id;
                if belongs && start.is_none() {
                    start = Some(index);
                }
                if !belongs && let Some(first) = start.take() {
                    pass.draw(0..6, first as u32..index as u32);
                }
            }
            if let Some(first) = start {
                pass.draw(0..6, first as u32..tile.lanes.len() as u32);
            }
        }
    }

    pub(super) fn heatmap_texture_bytes(&self) -> u64 {
        self.heatmap_tiles.iter().map(|tile| tile.bytes).sum()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn local_index_origin_remains_exact_near_three_hundred_million_samples() {
        let grid = HeatmapGrid {
            values: crate::StoredColumn::Range {
                start: 20.0,
                step: 0.0,
                length: 300_000_000,
                revision: 1,
            },
            length: 300_000_000,
            start: 0.0,
            step: 1.0,
            y: 0.0,
            width: 0.8,
            height: 1.0,
            domain: [10.0, 30.0],
            colors: vec![[1.0; 4]],
            valid_count: 300_000_000,
        };
        for density in [1.0, 2.0, 3.0] {
            for per_pixel in [0.001, -0.001] {
                let view = HeatmapView {
                    rect: [80.0, 20.0, 600.0, 300.0],
                    index_at_left: 299_999_998.17,
                    index_per_pixel: per_pixel,
                    y: [20.0, 320.0],
                };
                let metrics = RenderMetrics::new(
                    (800.0 * density) as u32,
                    (400.0 * density) as u32,
                    density as f32,
                );
                let uniform =
                    tile_view(view, &grid, 299_000_000, 1_000_000, 1024, metrics).unwrap();
                for x in [0.5, 20.5, 100.5, 300.5, 599.5] {
                    let pixel = ((view.rect[0] + x) * density) as f32;
                    let coordinate =
                        uniform.fraction + (pixel - uniform.rect[0]) * uniform.per_pixel;
                    let selected = i64::from(uniform.base) + (coordinate + 0.5).floor() as i64;
                    let expected =
                        (view.index_at_left + x * per_pixel + 0.5).floor() as i64 - 299_000_000;
                    assert_eq!(selected, expected);
                }
            }
        }
    }
}
