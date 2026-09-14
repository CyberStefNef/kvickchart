struct Uniforms { viewport: vec2<f32>, origin: vec2<f32>, size: vec2<f32>, padding: vec2<f32> };
@group(0) @binding(0) var<uniform> uniforms: Uniforms;
@group(0) @binding(1) var layer: texture_2d<f32>;
@group(0) @binding(2) var layer_sampler: sampler;
struct Output { @builtin(position) position: vec4<f32>, @location(0) uv: vec2<f32> };
@vertex fn vs_main(@builtin(vertex_index) index: u32) -> Output {
    let corners = array<vec2<f32>,6>(vec2<f32>(0,0),vec2<f32>(1,0),vec2<f32>(0,1),vec2<f32>(0,1),vec2<f32>(1,0),vec2<f32>(1,1));
    let uv = corners[index];
    let pixel = uniforms.origin + uv*uniforms.size;
    var output: Output;
    output.position = vec4<f32>(pixel.x/uniforms.viewport.x*2.0-1.0, 1.0-pixel.y/uniforms.viewport.y*2.0,0,1);
    output.uv = uv;
    return output;
}
@fragment fn fs_main(input: Output) -> @location(0) vec4<f32> {
    return textureSample(layer, layer_sampler, input.uv);
}
