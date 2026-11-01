use super::*;

/// One bounded native GPU image of the batch over its original grid/background.
/// Full-width grid/axis geometry also stays in the original native buffers.
pub(super) struct RevealRaster {
    pipeline: wgpu::RenderPipeline,
    view: wgpu::TextureView,
    bind_group: wgpu::BindGroup,
    pub size: [u32; 2],
    pub dirty: bool,
}
impl RevealRaster {
    pub(super) fn new(device: &wgpu::Device, config: &wgpu::SurfaceConfiguration) -> Option<Self> {
        let size = [config.width, config.height];
        let limit = device.limits().max_texture_dimension_2d;
        // At most 16 MiB for the 8-bit data image, independent of row count.
        if size.contains(&0)
            || size.iter().any(|n| *n > limit)
            || u64::from(size[0]) * u64::from(size[1]) > 4 * 1024 * 1024
        {
            return None;
        }
        let shader = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("Native reveal pixel shader"),
            source: wgpu::ShaderSource::Wgsl(include_str!("../shaders/reveal.wgsl").into()),
        });
        let pipeline = device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
            label: Some("Native data reveal"),
            layout: None,
            vertex: wgpu::VertexState {
                module: &shader,
                entry_point: Some("vs_main"),
                buffers: &[],
                compilation_options: Default::default(),
            },
            fragment: Some(wgpu::FragmentState {
                module: &shader,
                entry_point: Some("fs_main"),
                targets: &[Some(wgpu::ColorTargetState {
                    format: config.format,
                    // Copy native pixels exactly, including transparent backgrounds.
                    // Reblending a transparent data-only image would round alpha twice.
                    blend: None,
                    write_mask: wgpu::ColorWrites::ALL,
                })],
                compilation_options: Default::default(),
            }),
            primitive: wgpu::PrimitiveState::default(),
            depth_stencil: None,
            multisample: wgpu::MultisampleState::default(),
            multiview_mask: None,
            cache: None,
        });
        let texture = device.create_texture(&wgpu::TextureDescriptor {
            label: Some("Native reveal data image"),
            size: wgpu::Extent3d {
                width: size[0],
                height: size[1],
                depth_or_array_layers: 1,
            },
            mip_level_count: 1,
            sample_count: 1,
            dimension: wgpu::TextureDimension::D2,
            format: config.format,
            usage: wgpu::TextureUsages::RENDER_ATTACHMENT | wgpu::TextureUsages::TEXTURE_BINDING,
            view_formats: &[],
        });
        let view = texture.create_view(&Default::default());
        let bind_group = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("Native reveal data sampling"),
            layout: &pipeline.get_bind_group_layout(0),
            entries: &[wgpu::BindGroupEntry {
                binding: 0,
                resource: wgpu::BindingResource::TextureView(&view),
            }],
        });
        Some(Self {
            pipeline,
            view,
            bind_group,
            size,
            dirty: true,
        })
    }
    pub(super) fn prepare(
        &mut self,
        renderer: &ChartRenderer,
        scene: &PreparedScene,
        encoder: &mut wgpu::CommandEncoder,
    ) -> bool {
        if !self.dirty {
            return false;
        }
        let mut pass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
            label: Some("Rasterize native reveal batch once"),
            color_attachments: &[Some(wgpu::RenderPassColorAttachment {
                view: &self.view,
                depth_slice: None,
                resolve_target: None,
                ops: wgpu::Operations {
                    load: wgpu::LoadOp::Clear(scene.clear_color),
                    store: wgpu::StoreOp::Store,
                },
            })],
            depth_stencil_attachment: None,
            timestamp_writes: None,
            occlusion_query_set: None,
            multiview_mask: None,
        });
        for group in &scene.draw_groups {
            pass.set_scissor_rect(
                group.scissor[0],
                group.scissor[1],
                group.scissor[2],
                group.scissor[3],
            );
            if !group.grid_solid.is_empty() {
                let (pipeline, bind_group, _) =
                    renderer.solid_pipeline.get().expect("scene pipeline");
                pass.set_pipeline(pipeline);
                pass.set_bind_group(0, bind_group, &[]);
                pass.set_vertex_buffer(0, renderer.solid_vertex_buffer.slice(..));
                pass.draw(
                    group.grid_solid.start as u32..group.grid_solid.end as u32,
                    0..1,
                );
            }
            renderer.draw_group_data(&mut pass, group, scene, false);
        }
        pass.set_scissor_rect(0, 0, self.size[0], self.size[1]);
        self.dirty = false;
        true
    }
    pub(super) fn draw<'a>(&'a self, pass: &mut wgpu::RenderPass<'a>) {
        pass.set_pipeline(&self.pipeline);
        pass.set_bind_group(0, &self.bind_group, &[]);
        pass.draw(0..6, 0..1);
    }
}
