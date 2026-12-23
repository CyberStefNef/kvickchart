use std::rc::Rc;

use wasm_bindgen::JsValue;
use web_sys::{HtmlCanvasElement, OffscreenCanvas};

use crate::gl::Gl;

/// The canvas a chart draws to, and its size in physical pixels.
pub(crate) struct GpuContext {
    canvas: CanvasTarget,
    pub gl: Rc<Gl>,
    pub size: [u32; 2],
    device_pixel_ratio: f32,
}

enum CanvasTarget {
    Html(HtmlCanvasElement),
    Offscreen(OffscreenCanvas),
}

impl GpuContext {
    pub fn new(canvas: HtmlCanvasElement) -> Result<Self, JsValue> {
        let gl = Gl::from_canvas(&canvas)?;
        let mut context = Self {
            canvas: CanvasTarget::Html(canvas),
            gl,
            size: [0; 2],
            device_pixel_ratio: 1.0,
        };
        context.resize_to_canvas();
        Ok(context)
    }

    pub fn new_offscreen(
        canvas: OffscreenCanvas,
        width: u32,
        height: u32,
        device_pixel_ratio: f32,
    ) -> Result<Self, JsValue> {
        let gl = Gl::from_offscreen_canvas(&canvas)?;
        let mut context = Self {
            canvas: CanvasTarget::Offscreen(canvas),
            gl,
            size: [0; 2],
            device_pixel_ratio: 1.0,
        };
        context.resize_with_device_pixel_ratio(width, height, device_pixel_ratio);
        Ok(context)
    }

    /// The same canvas after its lost context came back, without any GPU objects.
    pub fn restored(&self) -> Result<Self, JsValue> {
        let (canvas, gl) = match &self.canvas {
            CanvasTarget::Html(canvas) => {
                (CanvasTarget::Html(canvas.clone()), Gl::from_canvas(canvas)?)
            }
            CanvasTarget::Offscreen(canvas) => (
                CanvasTarget::Offscreen(canvas.clone()),
                Gl::from_offscreen_canvas(canvas)?,
            ),
        };
        Ok(Self {
            canvas,
            gl,
            size: self.size,
            device_pixel_ratio: self.device_pixel_ratio,
        })
    }

    pub fn resize(&mut self, width: u32, height: u32) {
        let (width, height, ratio) = bounded_surface_size(
            width,
            height,
            self.device_pixel_ratio,
            self.gl.max_texture_size(),
        );
        self.device_pixel_ratio = ratio;
        // Assigning a size clears the canvas, even when it does not change.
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
        self.size = [width, height];
    }

    pub fn resize_with_device_pixel_ratio(
        &mut self,
        width: u32,
        height: u32,
        device_pixel_ratio: f32,
    ) {
        self.device_pixel_ratio = normalized_device_pixel_ratio(device_pixel_ratio);
        let (width, height) = physical_surface_size(width, height, self.device_pixel_ratio);
        self.resize(width, height);
    }

    pub fn resize_to_canvas(&mut self) {
        match &self.canvas {
            CanvasTarget::Html(canvas) => {
                let size = canvas_backing_size(canvas);
                self.device_pixel_ratio = size.device_pixel_ratio;
                self.resize(size.width, size.height);
            }
            CanvasTarget::Offscreen(_) => self.resize(self.size[0], self.size[1]),
        }
    }

    pub fn device_pixel_ratio(&self) -> f32 {
        self.device_pixel_ratio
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
