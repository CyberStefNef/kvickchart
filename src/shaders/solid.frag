uniform vec4 transform[2];

in vec4 v_color;
flat in vec4 v_rect;
flat in vec4 v_radii;
flat in vec4 v_stroke;
flat in float v_stroke_width;
out vec4 result;

void main() {
    if (v_rect.z > 0.0) {
        // Rectangles use pixels from the top; the framebuffer counts from the bottom.
        vec2 p = vec2(gl_FragCoord.x, transform[1].y - gl_FragCoord.y) - v_rect.xy;
        float r = p.y > 0.0
            ? (p.x > 0.0 ? v_radii.z : v_radii.w)
            : (p.x > 0.0 ? v_radii.y : v_radii.x);
        vec2 q = abs(p) - v_rect.zw + vec2(r);
        float distance = min(max(q.x, q.y), 0.0) + length(max(q, vec2(0.0))) - r;
        float outer = r > 0.0 && q.x > 0.0 && q.y > 0.0 ? clamp(0.5 - distance, 0.0, 1.0) : 1.0;
        float inner = v_stroke_width > 0.0
            ? min(outer, clamp(0.5 - distance - v_stroke_width, 0.0, 1.0))
            : outer;
        float fill_alpha = v_color.a * inner;
        float stroke_alpha = v_stroke.a * (outer - inner);
        result = vec4(v_color.rgb * fill_alpha + v_stroke.rgb * stroke_alpha, fill_alpha + stroke_alpha);
        return;
    }
    result = vec4(v_color.rgb * v_color.a, v_color.a);
}
