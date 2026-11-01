use wasm_bindgen::JsValue;
use web_sys::{HtmlCanvasElement, OffscreenCanvas};

#[cfg(target_arch = "wasm32")]
use std::sync::Arc;

#[derive(Clone)]
pub struct WebGpuDevice {
    device: wgpu::Device,
    queue: wgpu::Queue,
}

impl WebGpuDevice {
    #[cfg_attr(not(target_arch = "wasm32"), allow(dead_code))]
    fn new(device: wgpu::Device, queue: wgpu::Queue) -> Self {
        Self { device, queue }
    }

    pub fn device(&self) -> &wgpu::Device {
        &self.device
    }

    pub fn queue(&self) -> &wgpu::Queue {
        &self.queue
    }

    pub fn create_buffer(
        &self,
        label: &str,
        size: wgpu::BufferAddress,
        usage: wgpu::BufferUsages,
    ) -> wgpu::Buffer {
        self.device.create_buffer(&wgpu::BufferDescriptor {
            label: Some(label),
            size,
            usage,
            mapped_at_creation: false,
        })
    }

    pub fn create_vertex_buffer(&self, label: &str, size: wgpu::BufferAddress) -> wgpu::Buffer {
        self.create_buffer(
            label,
            size.max(4),
            wgpu::BufferUsages::VERTEX | wgpu::BufferUsages::COPY_DST,
        )
    }

    pub fn create_vertex_data_buffer<T: bytemuck::Pod>(
        &self,
        label: &str,
        data: &[T],
    ) -> wgpu::Buffer {
        let bytes = bytemuck::cast_slice(data);
        let buffer = self.create_vertex_buffer(label, bytes.len() as wgpu::BufferAddress);
        self.write_buffer(&buffer, 0, bytes);
        buffer
    }

    pub fn write_buffer(&self, buffer: &wgpu::Buffer, offset: u64, data: &[u8]) {
        self.queue.write_buffer(buffer, offset, data);
    }
}

pub struct GpuContext {
    canvas: CanvasTarget,
    pub surface: wgpu::Surface<'static>,
    pub config: wgpu::SurfaceConfiguration,
    backend: wgpu::Backend,
    device_pixel_ratio: f32,
}

#[cfg_attr(not(target_arch = "wasm32"), allow(dead_code))]
enum CanvasTarget {
    Html(HtmlCanvasElement),
    Offscreen(OffscreenCanvas),
}

impl GpuContext {
    pub async fn new(canvas: HtmlCanvasElement) -> Result<(WebGpuDevice, Self), JsValue> {
        #[cfg(not(target_arch = "wasm32"))]
        {
            let _ = canvas;
            Err(JsValue::from_str(
                "KvickChart's canvas renderer must be built for wasm32-unknown-unknown",
            ))
        }

        #[cfg(target_arch = "wasm32")]
        {
            let size = canvas_backing_size(&canvas);
            let width = size.width;
            let height = size.height;
            canvas.set_width(width);
            canvas.set_height(height);

            let instance = wgpu::Instance::new({
                let mut descriptor = wgpu::InstanceDescriptor::new_without_display_handle();
                descriptor.backends = wgpu::Backends::GL;
                descriptor.display = Some(Box::new(WebDisplay));
                descriptor
            });

            let surface = instance
                .create_surface(wgpu::SurfaceTarget::Canvas(canvas.clone()))
                .map_err(js_error)?;

            let adapter = instance
                .request_adapter(&wgpu::RequestAdapterOptions {
                    power_preference: wgpu::PowerPreference::HighPerformance,
                    force_fallback_adapter: false,
                    compatible_surface: Some(&surface),
                })
                .await
                .map_err(js_error)?;

            let (device, queue) = adapter
                .request_device(&wgpu::DeviceDescriptor {
                    label: Some("KvickChart Device"),
                    required_features: wgpu::Features::empty(),
                    required_limits: wgpu::Limits {
                        max_texture_dimension_2d: adapter
                            .limits()
                            .max_texture_dimension_2d
                            .min(8192),
                        ..wgpu::Limits::downlevel_webgl2_defaults()
                    },
                    memory_hints: wgpu::MemoryHints::Performance,
                    ..Default::default()
                })
                .await
                .map_err(js_error)?;
            install_gpu_error_handler(&device);

            let capabilities = surface.get_capabilities(&adapter);
            let backend = adapter.get_info().backend;
            let format = capabilities
                .formats
                .iter()
                .copied()
                .find(|format| !format.is_srgb())
                .unwrap_or(capabilities.formats[0]);

            let (width, height, device_pixel_ratio) = bounded_surface_size(
                width,
                height,
                size.device_pixel_ratio,
                device.limits().max_texture_dimension_2d,
            );
            canvas.set_width(width);
            canvas.set_height(height);
            let config = wgpu::SurfaceConfiguration {
                usage: wgpu::TextureUsages::RENDER_ATTACHMENT,
                format,
                width,
                height,
                present_mode: wgpu::PresentMode::Fifo,
                desired_maximum_frame_latency: 1,
                alpha_mode: capabilities.alpha_modes[0],
                view_formats: vec![],
            };

            surface.configure(&device, &config);

            let gpu_device = WebGpuDevice::new(device, queue);

            let context = Self {
                canvas: CanvasTarget::Html(canvas),
                surface,
                config,
                backend,
                device_pixel_ratio,
            };

            Ok((gpu_device, context))
        }
    }

    pub async fn new_offscreen(
        canvas: OffscreenCanvas,
        width: u32,
        height: u32,
        device_pixel_ratio: f32,
    ) -> Result<(WebGpuDevice, Self), JsValue> {
        #[cfg(not(target_arch = "wasm32"))]
        {
            let _ = (canvas, width, height, device_pixel_ratio);
            Err(JsValue::from_str(
                "KvickChart's offscreen canvas renderer must be built for wasm32-unknown-unknown",
            ))
        }

        #[cfg(target_arch = "wasm32")]
        {
            let device_pixel_ratio = normalized_device_pixel_ratio(device_pixel_ratio);
            let (width, height) = physical_surface_size(width, height, device_pixel_ratio);
            canvas.set_width(width);
            canvas.set_height(height);

            let instance = wgpu::Instance::new({
                let mut descriptor = wgpu::InstanceDescriptor::new_without_display_handle();
                descriptor.backends = wgpu::Backends::GL;
                descriptor.display = Some(Box::new(WebDisplay));
                descriptor
            });

            let surface = instance
                .create_surface(wgpu::SurfaceTarget::OffscreenCanvas(canvas.clone()))
                .map_err(js_error)?;

            let adapter = instance
                .request_adapter(&wgpu::RequestAdapterOptions {
                    power_preference: wgpu::PowerPreference::HighPerformance,
                    force_fallback_adapter: false,
                    compatible_surface: Some(&surface),
                })
                .await
                .map_err(js_error)?;

            let (device, queue) = adapter
                .request_device(&wgpu::DeviceDescriptor {
                    label: Some("KvickChart Device"),
                    required_features: wgpu::Features::empty(),
                    required_limits: wgpu::Limits {
                        max_texture_dimension_2d: adapter
                            .limits()
                            .max_texture_dimension_2d
                            .min(8192),
                        ..wgpu::Limits::downlevel_webgl2_defaults()
                    },
                    memory_hints: wgpu::MemoryHints::Performance,
                    ..Default::default()
                })
                .await
                .map_err(js_error)?;
            install_gpu_error_handler(&device);

            let capabilities = surface.get_capabilities(&adapter);
            let backend = adapter.get_info().backend;
            let format = capabilities
                .formats
                .iter()
                .copied()
                .find(|format| !format.is_srgb())
                .unwrap_or(capabilities.formats[0]);

            let (width, height, device_pixel_ratio) = bounded_surface_size(
                width,
                height,
                device_pixel_ratio,
                device.limits().max_texture_dimension_2d,
            );
            canvas.set_width(width);
            canvas.set_height(height);
            let config = wgpu::SurfaceConfiguration {
                usage: wgpu::TextureUsages::RENDER_ATTACHMENT,
                format,
                width,
                height,
                present_mode: wgpu::PresentMode::Fifo,
                desired_maximum_frame_latency: 1,
                alpha_mode: capabilities.alpha_modes[0],
                view_formats: vec![],
            };

            surface.configure(&device, &config);

            let gpu_device = WebGpuDevice::new(device, queue);

            let context = Self {
                canvas: CanvasTarget::Offscreen(canvas),
                surface,
                config,
                backend,
                device_pixel_ratio,
            };

            Ok((gpu_device, context))
        }
    }

    pub fn resize(&mut self, device: &wgpu::Device, width: u32, height: u32) {
        let (width, height, ratio) = bounded_surface_size(
            width,
            height,
            self.device_pixel_ratio,
            device.limits().max_texture_dimension_2d,
        );
        self.device_pixel_ratio = ratio;
        match &self.canvas {
            CanvasTarget::Html(canvas) => {
                if canvas.width() != width {
                    canvas.set_width(width);
                }
                if canvas.height() != height {
                    canvas.set_height(height);
                }
            }
            CanvasTarget::Offscreen(canvas) => {
                if canvas.width() != width {
                    canvas.set_width(width);
                }
                if canvas.height() != height {
                    canvas.set_height(height);
                }
            }
        }

        if self.config.width != width || self.config.height != height {
            self.config.width = width;
            self.config.height = height;
            self.surface.configure(device, &self.config);
        }
    }

    pub fn resize_with_device_pixel_ratio(
        &mut self,
        device: &wgpu::Device,
        width: u32,
        height: u32,
        device_pixel_ratio: f32,
    ) {
        self.device_pixel_ratio = normalized_device_pixel_ratio(device_pixel_ratio);
        let (width, height) = physical_surface_size(width, height, self.device_pixel_ratio);
        self.resize(device, width, height);
    }

    pub fn resize_to_canvas(&mut self, device: &wgpu::Device) {
        match &self.canvas {
            CanvasTarget::Html(canvas) => {
                let size = canvas_backing_size(canvas);
                self.device_pixel_ratio = size.device_pixel_ratio;
                self.resize(device, size.width, size.height);
            }
            CanvasTarget::Offscreen(_) => {
                self.resize(device, self.config.width, self.config.height);
            }
        }
    }

    pub fn device_pixel_ratio(&self) -> f32 {
        self.device_pixel_ratio
    }

    pub fn backend(&self) -> wgpu::Backend {
        self.backend
    }
}

#[derive(Clone, Copy, Debug)]
struct CanvasBackingSize {
    width: u32,
    height: u32,
    device_pixel_ratio: f32,
}

fn canvas_backing_size(canvas: &HtmlCanvasElement) -> CanvasBackingSize {
    let scale = normalized_device_pixel_ratio(
        web_sys::window()
            .map(|window| window.device_pixel_ratio() as f32)
            .unwrap_or(1.0),
    );

    let css_width = canvas.client_width().max(1) as f32;
    let css_height = canvas.client_height().max(1) as f32;
    let width = (css_width * scale).round().max(1.0) as u32;
    let height = (css_height * scale).round().max(1.0) as u32;

    CanvasBackingSize {
        width,
        height,
        device_pixel_ratio: scale,
    }
}

pub(crate) fn normalized_device_pixel_ratio(device_pixel_ratio: f32) -> f32 {
    if device_pixel_ratio.is_finite() && device_pixel_ratio > 0.0 {
        device_pixel_ratio
    } else {
        1.0
    }
}

fn physical_surface_size(width: u32, height: u32, device_pixel_ratio: f32) -> (u32, u32) {
    let scale = normalized_device_pixel_ratio(device_pixel_ratio);
    let physical = |value: u32| {
        ((value.max(1) as f64) * f64::from(scale))
            .round()
            .clamp(1.0, f64::from(u32::MAX)) as u32
    };
    (physical(width), physical(height))
}

// Preserve CSS coordinates and every source row when a long canvas exceeds the
// device texture limit. Only backing resolution changes, uniformly on both axes.
fn bounded_surface_size(width: u32, height: u32, ratio: f32, limit: u32) -> (u32, u32, f32) {
    let width = width.max(1);
    let height = height.max(1);
    let factor = (f64::from(limit.max(1)) / f64::from(width.max(height))).min(1.0);
    (
        (f64::from(width) * factor).round().max(1.0) as u32,
        (f64::from(height) * factor).round().max(1.0) as u32,
        (f64::from(normalized_device_pixel_ratio(ratio)) * factor) as f32,
    )
}

#[cfg(test)]
mod tests {
    use super::{bounded_surface_size, normalized_device_pixel_ratio, physical_surface_size};

    #[test]
    fn oversized_canvas_keeps_css_coordinates_inside_device_limits() {
        assert_eq!(bounded_surface_size(800, 600, 2.0, 8192), (800, 600, 2.0));
        let (width, height, ratio) = bounded_surface_size(2560, 20000, 2.0, 8192);
        assert_eq!(height, 8192);
        assert!(width <= 8192);
        assert!((height as f32 / ratio - 10000.0).abs() < 0.01);
        assert!((width as f32 / ratio - 1280.0).abs() < 1.0);
    }

    #[test]
    fn offscreen_surface_dimensions_are_scaled_to_physical_pixels() {
        assert_eq!(physical_surface_size(792, 618, 1.0), (792, 618));
        assert_eq!(physical_surface_size(792, 618, 2.0), (1584, 1236));
        assert_eq!(physical_surface_size(5, 5, 1.25), (6, 6));
        assert_eq!(physical_surface_size(800, 400, 0.9), (720, 360));
    }

    #[test]
    fn invalid_device_pixel_ratios_use_one() {
        assert_eq!(normalized_device_pixel_ratio(0.0), 1.0);
        assert_eq!(normalized_device_pixel_ratio(f32::NAN), 1.0);
    }
}

#[cfg(target_arch = "wasm32")]
#[derive(Debug)]
struct WebDisplay;

#[cfg(target_arch = "wasm32")]
impl wgpu::rwh::HasDisplayHandle for WebDisplay {
    fn display_handle(&self) -> Result<wgpu::rwh::DisplayHandle<'_>, wgpu::rwh::HandleError> {
        Ok(wgpu::rwh::DisplayHandle::web())
    }
}

#[cfg(target_arch = "wasm32")]
fn js_error(error: impl std::fmt::Display) -> JsValue {
    JsValue::from_str(&error.to_string())
}

#[cfg(target_arch = "wasm32")]
fn install_gpu_error_handler(device: &wgpu::Device) {
    device.on_uncaptured_error(Arc::new(|error| {
        web_sys::console::error_1(&JsValue::from_str(&format!(
            "KvickChart GPU error: {error}"
        )));
    }));
}
