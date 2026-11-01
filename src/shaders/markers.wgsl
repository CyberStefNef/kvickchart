struct MarkerUniforms {
    viewport: vec2<f32>,
    translate: vec2<f32>,
    scale: vec2<f32>,
    _padding: vec2<f32>,
};

struct PaletteUniforms {
    colors: array<vec4<f32>, 64>,
};

struct VertexInput {
    @location(0) corner: vec2<f32>,
    @location(2) center: vec2<f32>,
    @location(3) radius: f32,
    @location(4) shape: f32,
    @location(5) color: vec4<f32>,
    @location(6) stroke_color: vec4<f32>,
    @location(7) stroke_width: f32,
    @location(8) rectangle_half_size: vec2<f32>,
};

struct VertexOutput {
    @builtin(position) position: vec4<f32>,
    @location(0) local: vec2<f32>,
    @location(1) @interpolate(flat) color: vec4<f32>,
    @location(2) @interpolate(flat) shape: f32,
    @location(3) @interpolate(flat) radius: f32,
    @location(4) @interpolate(flat) stroke_color: vec4<f32>,
    @location(5) @interpolate(flat) stroke_width: f32,
};

@group(0) @binding(0) var<uniform> uniforms: MarkerUniforms;
@group(0) @binding(1) var<uniform> palette: PaletteUniforms;

fn resolve_color(encoded: vec4<f32>) -> vec4<f32> {
    if (encoded.x >= 0.0) {
        return encoded;
    }

    let palette_index = u32(clamp(-encoded.x - 1.0, 0.0, 63.0));
    let color = palette.colors[palette_index];
    let alpha_override = encoded.z;
    let alpha = select(color.a * encoded.y, alpha_override, alpha_override >= 0.0);
    return vec4<f32>(color.rgb, alpha);
}

@vertex
fn vs_main(input: VertexInput) -> VertexOutput {
    var output: VertexOutput;
    let antialias_extent = 1.0;
    let rectangle = input.shape > 2.5;
    let extent = select(vec2<f32>(input.radius + antialias_extent), input.rectangle_half_size, rectangle);
    let pixel_offset = input.corner * extent;
    let clip_offset = vec2<f32>(
        pixel_offset.x / uniforms.viewport.x * 2.0,
        -pixel_offset.y / uniforms.viewport.y * 2.0
    );
    let projected = input.center * uniforms.scale + uniforms.translate;
    let pixel_center = vec2<f32>(
        (projected.x + 1.0) * uniforms.viewport.x * 0.5,
        (1.0 - projected.y) * uniforms.viewport.y * 0.5
    );
    // Snap at the displayed scale, never bake pixel rounding into source centers.
    let snapped = floor(pixel_center) + vec2<f32>(0.5);
    let center = vec2<f32>(
        snapped.x / uniforms.viewport.x * 2.0 - 1.0,
        1.0 - snapped.y / uniforms.viewport.y * 2.0
    );
    // Dense cells must keep their exact boundaries, including subpixel rows.
    output.position = vec4<f32>(select(center, projected, rectangle) + clip_offset, 0.0, 1.0);
    output.local = pixel_offset;
    output.color = render_color(resolve_color(input.color));
    output.shape = input.shape;
    output.radius = input.radius;
    output.stroke_color = render_color(input.stroke_color);
    output.stroke_width = input.stroke_width;
    return output;
}

@fragment
fn fs_main(input: VertexOutput) -> @location(0) vec4<f32> {
    let circle_distance = length(input.local) - input.radius;
    let square_distance = max(abs(input.local.x), abs(input.local.y)) - input.radius;
    let diamond_distance = (abs(input.local.x) + abs(input.local.y)) * 0.70710678 - input.radius;
    var signed_distance = circle_distance;
    if input.shape > 1.5 {
        signed_distance = diamond_distance;
    } else if input.shape > 0.5 {
        signed_distance = square_distance;
    }
    let antialias = clamp(fwidth(signed_distance) * 0.75, 0.55, 1.0);
    if input.shape > 2.5 {
        return vec4<f32>(input.color.rgb * input.color.a, input.color.a);
    }
    let outer_coverage = clamp(0.5 - signed_distance / antialias, 0.0, 1.0);
    if input.stroke_width <= 0.0 || input.stroke_color.a <= 0.0 {
        let alpha = input.color.a * outer_coverage;
        return vec4<f32>(input.color.rgb * alpha, alpha);
    }

    let fill_distance = signed_distance + min(max(input.stroke_width, 0.0), input.radius);
    let fill_coverage = clamp(0.5 - fill_distance / antialias, 0.0, 1.0);
    let stroke_coverage = max(outer_coverage - fill_coverage, 0.0);
    let fill_alpha = input.color.a * fill_coverage;
    let stroke_alpha = input.stroke_color.a * stroke_coverage;
    let alpha = min(fill_alpha + stroke_alpha, 1.0);
    let premultiplied_color = input.color.rgb * fill_alpha + input.stroke_color.rgb * stroke_alpha;
    return vec4<f32>(premultiplied_color, alpha);
}
