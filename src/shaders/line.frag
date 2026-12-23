uniform vec4 transform[2];

flat in vec4 v_color;
flat in vec2 v_start;
flat in vec2 v_end;
flat in vec4 v_params;
flat in vec4 v_caps;
flat in vec4 v_join_edge_a;
flat in vec3 v_join_edge_b;
flat in vec3 v_join_edge_c;
out vec4 result;

float rectangle_sdf(
    float along, float perpendicular, float start_along, float end_along, float half_width
) {
    float center = (start_along + end_along) * 0.5;
    float half_length = max((end_along - start_along) * 0.5, 0.0);
    vec2 q = vec2(abs(along - center) - half_length, abs(perpendicular) - half_width);
    return length(max(q, vec2(0.0))) + min(max(q.x, q.y), 0.0);
}

// CDF of the projection of a unit square onto the edge normal.
// Integrates coverage without supersampling or additional texture reads.
float pixel_halfplane_coverage(float t, vec2 normal) {
    float a = max(abs(normal.x), abs(normal.y));
    float b = min(abs(normal.x), abs(normal.y));
    if (b < 0.00001) return clamp(t / a + 0.5, 0.0, 1.0);
    float extent = (a + b) * 0.5;
    float middle = (a - b) * 0.5;
    if (t <= -extent) return 0.0;
    if (t >= extent) return 1.0;
    if (t < -middle) { float u = t + extent; return u * u / (2.0 * a * b); }
    if (t > middle) { float u = extent - t; return 1.0 - u * u / (2.0 * a * b); }
    return 0.5 + t / a;
}

void main() {
    float segment_length = v_params.x;
    vec2 direction = v_caps.zw;
    vec2 normal = vec2(-direction.y, direction.x);
    // Points use pixels from the top; the framebuffer counts from the bottom.
    vec2 fragment = vec2(gl_FragCoord.x, transform[0].y - gl_FragCoord.y);
    vec2 offset = fragment - v_start;
    float along = dot(offset, direction);
    float perpendicular = dot(offset, normal);
    float half_width = v_params.y;

    float body_start = min(v_params.w, segment_length * 0.5);
    float body_end = segment_length;
    float distance = abs(perpendicular) - half_width;
    if (along < body_start + half_width || along > body_end - half_width) {
        distance = rectangle_sdf(along, perpendicular, body_start, body_end, half_width);
    }
    if (v_caps.x > 0.5) {
        distance = min(distance, length(vec2(along, perpendicular)) - half_width);
    }
    if (v_caps.y > 0.5) {
        distance = min(distance, length(vec2(along - segment_length, perpendicular)) - half_width);
    }
    if (v_join_edge_a.w > 0.5) {
        vec3 point = vec3(fragment - v_end, 1.0);
        distance = min(distance, max(dot(v_join_edge_a.xyz, point),
            max(dot(v_join_edge_b, point), dot(v_join_edge_c, point))));
    }

    float antialias = max(abs(v_params.z), fwidth(distance) * 0.5);
    float coverage = 1.0 - smoothstep(-antialias, antialias, distance);
    // Radar opts into exact square-pixel coverage on straight stroke bodies.
    // Positive antialias values retain the dense line path's existing smoothing.
    if (v_params.z < 0.0 && along > half_width * 2.0 && along < segment_length - half_width * 2.0) {
        coverage = pixel_halfplane_coverage(half_width - perpendicular, normal)
            - pixel_halfplane_coverage(-half_width - perpendicular, normal);
    }
    float alpha = v_color.a * coverage;
    result = vec4(v_color.rgb * alpha, alpha);
}
