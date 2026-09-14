//! Pie panes use sample coverage for the complete mesh, including shared edges.
//! Allocated lazily; other chart types retain their existing render targets.
use super::*;

pub(super) struct PieMsaa {
    pipeline: wgpu::RenderPipeline,
    bind_group: wgpu::BindGroup,
    _uniform_buffer: wgpu::Buffer,
    view: wgpu::TextureView,
    size: [u32; 2],
}

impl PieMsaa {
    pub(super) fn new(
        device: &wgpu::Device,
        config: &wgpu::SurfaceConfiguration,
        palette: &wgpu::Buffer,
    ) -> Self {
        let (pipeline, bind_group, uniform_buffer) =
            create_solid_pipeline(device, config.format, palette, 4);
        Self {
            pipeline,
            bind_group,
            _uniform_buffer: uniform_buffer,
            view: Self::target(device, config),
            size: [config.width, config.height],
        }
    }

    fn target(device: &wgpu::Device, config: &wgpu::SurfaceConfiguration) -> wgpu::TextureView {
        device
            .create_texture(&wgpu::TextureDescriptor {
                label: Some("KvickChart Pie Multisample Target"),
                size: wgpu::Extent3d {
                    width: config.width,
                    height: config.height,
                    depth_or_array_layers: 1,
                },
                mip_level_count: 1,
                sample_count: 4,
                dimension: wgpu::TextureDimension::D2,
                format: config.format,
                usage: wgpu::TextureUsages::RENDER_ATTACHMENT,
                view_formats: &[],
            })
            .create_view(&wgpu::TextureViewDescriptor::default())
    }

    pub(super) fn resize(&mut self, device: &wgpu::Device, config: &wgpu::SurfaceConfiguration) {
        let size = [config.width, config.height];
        if self.size != size {
            self.view = Self::target(device, config);
            self.size = size;
        }
    }

    pub(super) fn draw(
        &self,
        encoder: &mut wgpu::CommandEncoder,
        target: &wgpu::TextureView,
        scene: &PreparedScene,
        vertices: &wgpu::Buffer,
    ) {
        let mut pass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
            label: Some("KvickChart Pie Coverage Pass"),
            color_attachments: &[Some(wgpu::RenderPassColorAttachment {
                view: &self.view,
                depth_slice: None,
                resolve_target: Some(target),
                ops: wgpu::Operations {
                    load: wgpu::LoadOp::Clear(scene.clear_color),
                    store: wgpu::StoreOp::Discard,
                },
            })],
            depth_stencil_attachment: None,
            timestamp_writes: None,
            occlusion_query_set: None,
            multiview_mask: None,
        });
        pass.set_pipeline(&self.pipeline);
        pass.set_bind_group(0, &self.bind_group, &[]);
        pass.set_vertex_buffer(0, vertices.slice(..));
        for group in scene.draw_groups.iter().filter(|g| g.multisample) {
            let [x, y, width, height] = group.scissor;
            pass.set_scissor_rect(x, y, width, height);
            pass.draw(
                group.data_solid.start as u32..group.data_solid.end as u32,
                0..1,
            );
        }
        // The WebGL backend also applies the current scissor during resolve.
        // Resolve the cleared background too, including pixels outside panes.
        pass.set_scissor_rect(0, 0, self.size[0], self.size[1]);
    }
}
