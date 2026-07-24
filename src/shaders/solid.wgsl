struct SolidUniforms {
    translate: vec2<f32>,
    _padding: vec2<f32>,
};

struct PaletteUniforms {
    colors: array<vec4<f32>, 64>,
};

struct VertexInput {
    @location(0) position: vec2<f32>,
    @location(1) color: vec4<f32>,
};

struct VertexOutput {
    @builtin(position) position: vec4<f32>,
    @location(0) @interpolate(flat) color: vec4<f32>,
};

@group(0) @binding(0) var<uniform> uniforms: SolidUniforms;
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
    output.position = vec4<f32>(input.position + uniforms.translate, 0.0, 1.0);
    output.color = resolve_color(input.color);
    return output;
}

@fragment
fn fs_main(input: VertexOutput) -> @location(0) vec4<f32> {
    return vec4<f32>(input.color.rgb * input.color.a, input.color.a);
}
