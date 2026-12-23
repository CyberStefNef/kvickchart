in vec2 v_local;
flat in vec4 v_color;
flat in float v_shape;
flat in float v_radius;
flat in vec4 v_stroke_color;
flat in float v_stroke_width;
out vec4 result;

void main() {
    float signed_distance = length(v_local) - v_radius;
    if (v_shape > 1.5) {
        signed_distance = (abs(v_local.x) + abs(v_local.y)) * 0.70710678 - v_radius;
    } else if (v_shape > 0.5) {
        signed_distance = max(abs(v_local.x), abs(v_local.y)) - v_radius;
    }
    float antialias = clamp(fwidth(signed_distance) * 0.75, 0.55, 1.0);
    if (v_shape > 2.5) {
        result = vec4(v_color.rgb * v_color.a, v_color.a);
        return;
    }
    float outer_coverage = clamp(0.5 - signed_distance / antialias, 0.0, 1.0);
    if (v_stroke_width <= 0.0 || v_stroke_color.a <= 0.0) {
        float alpha = v_color.a * outer_coverage;
        result = vec4(v_color.rgb * alpha, alpha);
        return;
    }

    float fill_distance = signed_distance + min(max(v_stroke_width, 0.0), v_radius);
    float fill_coverage = clamp(0.5 - fill_distance / antialias, 0.0, 1.0);
    float stroke_coverage = max(outer_coverage - fill_coverage, 0.0);
    float fill_alpha = v_color.a * fill_coverage;
    float stroke_alpha = v_stroke_color.a * stroke_coverage;
    result = vec4(
        v_color.rgb * fill_alpha + v_stroke_color.rgb * stroke_alpha,
        min(fill_alpha + stroke_alpha, 1.0)
    );
}
