// One source sample per texel. No filtering, mipmaps or time averaging.
struct Style {
    colors: array<vec4<f32>, 64>,
    count: u32,
    padding0: u32,
    padding1: u32,
    padding2: u32,
};
struct Instance {
    @location(0) rect: vec4<f32>,
    @location(1) sampling: vec4<f32>,
    @location(2) indices: vec4<i32>,
};
struct VertexOutput {
    @builtin(position) position: vec4<f32>,
    @location(0) @interpolate(flat) sampling: vec4<f32>,
    @location(1) @interpolate(flat) indices: vec4<i32>,
    @location(2) @interpolate(flat) left: f32,
};
@group(0) @binding(0) var<uniform> viewport: vec4<f32>;
@group(0) @binding(1) var<uniform> style: Style;
@group(0) @binding(2) var values: texture_2d<f32>;

@vertex
fn vs_main(input: Instance, @builtin(vertex_index) index: u32) -> VertexOutput {
    let corners = array<vec2<f32>, 6>(vec2(0.0,0.0), vec2(1.0,0.0), vec2(0.0,1.0), vec2(0.0,1.0), vec2(1.0,0.0), vec2(1.0,1.0));
    let pixel = mix(input.rect.xy, input.rect.zw, corners[index]);
    var output: VertexOutput;
    output.position = vec4(pixel.x / viewport.x * 2.0 - 1.0, 1.0 - pixel.y / viewport.y * 2.0, 0.0, 1.0);
    output.sampling = input.sampling;
    output.indices = input.indices;
    output.left = input.rect.x;
    return output;
}

@fragment
fn fs_main(input: VertexOutput) -> @location(0) vec4<f32> {
    // The integer origin and local fraction stay separate at deep zoom.
    let coordinate = input.sampling.x + (input.position.x - input.left) * input.sampling.y;
    let nearest = floor(coordinate + 0.5);
    let index = input.indices.x + i32(nearest);
    if index < 0 || index >= input.indices.y || abs(coordinate - nearest) > input.sampling.z { discard; }
    let cell = u32(input.indices.z + index);
    let width = u32(input.indices.w);
    let value = textureLoad(values, vec2<i32>(i32(cell % width), i32(cell / width)), 0).r;
    if value < 0.0 { discard; }
    let t = value * f32(style.count - 1u);
    let lo = u32(floor(t));
    let hi = min(lo + 1u, style.count - 1u);
    let color = render_color(mix(style.colors[lo], style.colors[hi], fract(t)));
    let alpha = color.a * input.sampling.w;
    return vec4(color.rgb * alpha, alpha);
}
