// Public colors are linear RGBA. Blend in encoded sRGB to match CSS opacity.
vec4 render_color(vec4 color) {
    vec3 rgb = max(color.rgb, vec3(0.0));
    vec3 encoded = mix(1.055 * pow(rgb, vec3(1.0 / 2.4)) - 0.055,
        rgb * 12.92, lessThanEqual(rgb, vec3(0.0031308)));
    return vec4(encoded, color.a);
}
