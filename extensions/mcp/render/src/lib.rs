//! SVG and PNG export for the MCP server. Same snapshot format as the Python package.
use kvickchart::native::{Frame, NativeChart};
use wasm_bindgen::prelude::*;

#[wasm_bindgen]
pub fn svg(metadata: &str, data: &[u8], width: u32, height: u32) -> Result<String, JsError> {
    NativeChart::from_snapshot(metadata, data, width, height)
        .and_then(|mut chart| chart.frame())
        .map(|frame| frame.svg)
        .map_err(|error| JsError::new(&error))
}

/// Rasterizes a picture from `svg`, which the server may have added labels to.
/// Small files matter more than speed here, because apps limit the size of a reply.
/// Pictures always have an opaque background, so the alpha channel is dropped.
#[wasm_bindgen]
pub fn png(svg: String, width: u32, height: u32, scale: f32) -> Result<Vec<u8>, JsError> {
    let frame = Frame { svg, width, height };
    let pixels = frame
        .rasterize(scale)
        .map_err(|error| JsError::new(&error))?;
    let rgb: Vec<u8> = pixels
        .data()
        .chunks_exact(4)
        .flat_map(|pixel| [pixel[0], pixel[1], pixel[2]])
        .collect();
    let mut output = Vec::new();
    let mut encoder = png::Encoder::new(&mut output, pixels.width(), pixels.height());
    encoder.set_color(png::ColorType::Rgb);
    encoder.set_compression(png::Compression::Best);
    encoder.set_adaptive_filter(png::AdaptiveFilterType::Adaptive);
    let mut writer = encoder.write_header()?;
    writer.write_image_data(&rgb)?;
    writer.finish()?;
    Ok(output)
}
