struct LineUniforms {
    viewport: vec2<f32>,
    scale: vec2<f32>,
    translate: vec2<f32>,
    _padding: vec2<f32>,
};

struct PaletteUniforms {
    colors: array<vec4<f32>, 64>,
};

struct VertexInput {
    @location(0) side: f32,
    @location(1) along: f32,
    @location(2) start: vec2<f32>,
    @location(3) end: vec2<f32>,
    @location(4) color: vec4<f32>,
    @location(5) width: f32,
    @location(6) antialias: f32,
};

struct VertexOutput {
    @builtin(position) position: vec4<f32>,
    @location(0) @interpolate(flat) color: vec4<f32>,
    @location(1) start: vec2<f32>,
    @location(2) end: vec2<f32>,
    @location(3) params: vec4<f32>,
};

struct FragmentInput {
    @builtin(position) position: vec4<f32>,
    @location(0) @interpolate(flat) color: vec4<f32>,
    @location(1) start: vec2<f32>,
    @location(2) end: vec2<f32>,
    @location(3) params: vec4<f32>,
};

@group(0) @binding(0) var<uniform> uniforms: LineUniforms;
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

fn transform_pixel(pixel: vec2<f32>) -> vec2<f32> {
    return pixel * uniforms.scale + uniforms.translate;
}

@vertex
fn vs_main(input: VertexInput) -> VertexOutput {
    let start = transform_pixel(input.start);
    let end = transform_pixel(input.end);
    let delta = end - start;
    let segment_length = max(length(delta), 0.0001);
    let direction = delta / segment_length;
    let normal = vec2<f32>(-direction.y, direction.x);
    let half_width = max(input.width * 0.5, 0.25);
    let antialias = max(input.antialias, 0.001);
    let extent = half_width + antialias;
    let along_position = mix(-extent, segment_length + extent, input.along);
    let pixel = start + direction * along_position + normal * (input.side * extent);
    let clip = vec2<f32>(
        pixel.x / uniforms.viewport.x * 2.0 - 1.0,
        1.0 - pixel.y / uniforms.viewport.y * 2.0
    );

    var output: VertexOutput;
    output.position = vec4<f32>(clip, 0.0, 1.0);
    output.color = render_color(resolve_color(input.color));
    output.start = start;
    output.end = end;
    output.params = vec4<f32>(segment_length, half_width, antialias, 0.0);
    return output;
}

@fragment
fn fs_main(input: FragmentInput) -> @location(0) vec4<f32> {
    let delta = input.end - input.start;
    let segment_length = input.params.x;
    let direction = delta / max(segment_length, 0.0001);
    let normal = vec2<f32>(-direction.y, direction.x);
    let offset = input.position.xy - input.start;
    let along = dot(offset, direction);
    let perpendicular = dot(offset, normal);
    let clamped_along = clamp(along, 0.0, segment_length);
    let distance = length(vec2<f32>(along - clamped_along, perpendicular)) - input.params.y;
    let antialias = max(input.params.z, fwidth(distance) * 0.5);
    let coverage = 1.0 - smoothstep(-antialias, antialias, distance);
    let alpha = input.color.a * coverage;
    return vec4<f32>(input.color.rgb * alpha, alpha);
}
