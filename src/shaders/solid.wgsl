struct SolidUniforms {
    translate: vec2<f32>,
    scale: vec2<f32>,
};

struct PaletteUniforms {
    colors: array<vec4<f32>, 64>,
};

struct VertexInput {
    @location(0) position: vec2<f32>,
    @location(1) color: vec4<f32>,
    @location(2) rect: vec4<f32>,
    @location(3) radii: vec4<f32>,
    @location(4) stroke: vec4<f32>,
    @location(5) stroke_width: f32,
};

struct VertexOutput {
    @builtin(position) position: vec4<f32>,
    @location(0) color: vec4<f32>,
    @location(1) @interpolate(flat) rect: vec4<f32>,
    @location(2) @interpolate(flat) radii: vec4<f32>,
    @location(3) @interpolate(flat) stroke: vec4<f32>,
    @location(4) @interpolate(flat) stroke_width: f32,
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
    output.position = vec4<f32>(input.position * uniforms.scale + uniforms.translate, 0.0, 1.0);
    output.color = render_color(resolve_color(input.color));
    output.color.a *= select(1.0, input.radii.x, input.rect.z == 0.0 && input.radii.y == 1.0);
    output.rect = input.rect;
    output.radii = input.radii;
    output.stroke = render_color(resolve_color(input.stroke));
    output.stroke_width = input.stroke_width;
    return output;
}

@fragment
fn fs_main(input: VertexOutput) -> @location(0) vec4<f32> {
    if (input.rect.z > 0.0) {
        let p = input.position.xy - input.rect.xy;
        let r = select(select(input.radii.x, input.radii.y, p.x > 0.0), select(input.radii.w, input.radii.z, p.x > 0.0), p.y > 0.0);
        let q = abs(p) - input.rect.zw + vec2<f32>(r);
        let distance = min(max(q.x, q.y), 0.0) + length(max(q, vec2<f32>(0.0))) - r;
        let outer = select(1.0, clamp(0.5 - distance, 0.0, 1.0), r > 0.0 && q.x > 0.0 && q.y > 0.0);
        let inner = select(outer, min(outer, clamp(0.5 - distance - input.stroke_width, 0.0, 1.0)), input.stroke_width > 0.0);
        let fill_alpha = input.color.a * inner;
        let stroke_alpha = input.stroke.a * (outer - inner);
        return vec4<f32>(input.color.rgb * fill_alpha + input.stroke.rgb * stroke_alpha, fill_alpha + stroke_alpha);
    }
    return vec4<f32>(input.color.rgb * input.color.a, input.color.a);
}
