// Public colors are linear RGBA. Blend in encoded sRGB to match CSS opacity.
// This runs in the vertex stage, not for every covered pixel.
fn render_color(color: vec4<f32>) -> vec4<f32> {
    let rgb = max(color.rgb, vec3<f32>(0.0));
    let encoded = select(1.055 * pow(rgb, vec3<f32>(1.0 / 2.4)) - 0.055,
        rgb * 12.92, rgb <= vec3<f32>(0.0031308));
    return vec4<f32>(encoded, color.a);
}
