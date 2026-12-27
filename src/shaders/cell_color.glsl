layout(std140) uniform Block { vec4 colors[256]; vec4 cell; vec4 paint; vec4 extra; };

// Mixes the two colors of the scale next to a value and applies the opacity.
vec4 cell_color(float value) {
    int last = int(paint.y) - 1;
    float at = clamp(value * cell.z + cell.w, 0.0, 1.0) * float(last);
    int lower = int(at);
    vec4 color = mix(colors[lower], colors[min(lower + 1, last)], fract(at));
    return render_color(vec4(color.rgb, color.a * paint.x));
}
