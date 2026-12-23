// transform[0]: viewport, scale. transform[1]: translate.
uniform vec4 transform[2];

layout(location = 2) in vec2 previous;
layout(location = 3) in vec2 start;
layout(location = 4) in vec2 end;
layout(location = 5) in vec2 next;
layout(location = 6) in vec4 color;
layout(location = 7) in float width;
layout(location = 8) in float antialias;
layout(location = 10) in vec2 join;
#ifndef RESIDENT
layout(location = 0) in float side;
layout(location = 1) in float along;
layout(location = 9) in vec2 caps;
#endif

flat out vec4 v_color;
flat out vec2 v_start;
flat out vec2 v_end;
flat out vec4 v_params;
flat out vec4 v_caps;
flat out vec4 v_join_edge_a;
flat out vec3 v_join_edge_b;
flat out vec3 v_join_edge_c;

vec2 normalized_delta(vec2 delta) {
    return delta / max(length(delta), 0.0001);
}

float turn_amount(vec2 a, vec2 b) {
    return 1.0 - abs(clamp(dot(a, b), -1.0, 1.0));
}

float cross_2d(vec2 a, vec2 b) {
    return a.x * b.y - a.y * b.x;
}

float owns_round_join(vec2 a, vec2 b, bool has_neighbor) {
    return has_neighbor ? step(0.0125, turn_amount(a, b)) : 0.0;
}

vec2 transform_pixel(vec2 pixel) {
    return pixel * transform[0].zw + transform[1].xy;
}

vec3 triangle_edge(vec2 a, vec2 b, float winding) {
    vec2 delta = b - a;
    vec2 normal = winding * vec2(delta.y, -delta.x) / max(length(delta), 0.0001);
    return vec3(normal, -dot(normal, a));
}

void line_vertex(
    vec2 source_previous, vec2 source_start, vec2 source_end, vec2 source_next,
    float side, float along, vec2 caps
) {
    vec2 previous = transform_pixel(source_previous);
    vec2 start = transform_pixel(source_start);
    vec2 end = transform_pixel(source_end);
    vec2 next = transform_pixel(source_next);
    vec2 delta = end - start;
    float segment_length = max(length(delta), 0.0001);
    vec2 direction = delta / segment_length;
    vec2 normal = vec2(-direction.y, direction.x);
    float half_width = max(width * 0.5, 0.25);
    float smoothing = max(abs(antialias), 0.001);
    vec2 previous_delta = start - previous;
    vec2 next_delta = next - end;
    bool has_previous = caps.x <= 0.5 && length(previous_delta) > 0.0001;
    bool has_next = length(next_delta) > 0.0001;
    vec2 previous_direction = normalized_delta(previous_delta);
    vec2 next_direction = normalized_delta(next_delta);
    bool round_style = join.x > 0.5 && join.x < 1.5;
    float start_join = owns_round_join(previous_direction, direction, has_previous && round_style);
    float end_join = owns_round_join(direction, next_direction, has_next && round_style);
    float end_cap = has_next ? caps.y * end_join : caps.y;

    float turn = cross_2d(direction, next_direction);
    bool polygon_join = has_next && !round_style && abs(turn) > 0.0001;
    float outer_sign = turn < 0.0 ? 1.0 : -1.0;
    vec2 next_normal = vec2(-next_direction.y, next_direction.x);
    vec2 outer_current = normal * outer_sign;
    vec2 outer_next = next_normal * outer_sign;
    vec2 miter_direction = normalized_delta(outer_current + outer_next);
    float miter_ratio = 1.0 / max(dot(miter_direction, outer_current), 0.0001);
    bool miter_allowed = join.x < 0.5 && miter_ratio <= max(join.y, 1.0);
    // Join corners relative to the segment end.
    vec2 a = outer_current * half_width;
    vec2 b = miter_allowed ? miter_direction * (half_width * miter_ratio) : vec2(0.0);
    vec2 c = outer_next * half_width;
    float join_along_extent = max(
        0.0,
        max(dot(a, direction), max(dot(b, direction), dot(c, direction)))
    );
    float join_lateral_extent = max(
        half_width,
        max(abs(dot(a, normal)), max(abs(dot(b, normal)), abs(dot(c, normal))))
    );
    float lateral_extent = max(half_width + smoothing, join_lateral_extent + smoothing);
    float start_extent = smoothing + caps.x * half_width;
    float end_extent = smoothing + max(end_cap * half_width, join_along_extent);

    float along_position = mix(-start_extent, segment_length + end_extent, along);
    vec2 pixel = start + direction * along_position + normal * (side * lateral_extent);
    vec2 viewport = transform[0].xy;
    gl_Position = vec4(
        pixel.x / viewport.x * 2.0 - 1.0,
        1.0 - pixel.y / viewport.y * 2.0,
        0.0,
        1.0
    );
    v_color = render_color(resolve_color(color));
    v_start = start;
    v_end = end;
    v_params = vec4(
        segment_length,
        half_width,
        antialias < 0.0 ? -smoothing : smoothing,
        half_width * start_join
    );
    v_caps = vec4(caps.x, end_cap, direction);
    // Join edge equations are constant over a segment. Compute their lengths
    // here instead of repeating three square roots/divisions for every fragment.
    float winding = cross_2d(b - a, c - a) >= 0.0 ? 1.0 : -1.0;
    v_join_edge_a = vec4(triangle_edge(a, b, winding), polygon_join ? 1.0 : 0.0);
    v_join_edge_b = triangle_edge(b, c, winding);
    v_join_edge_c = triangle_edge(c, a, winding);
}

#ifdef RESIDENT
void main() {
    // Missing runs use an explicit finite sentinel. Their x stays ordered for
    // CPU range culling; no segment can bridge the missing observations.
    if (start.y > 3e38 || end.y > 3e38) {
        gl_Position = vec4(2.0, 2.0, 0.0, 1.0);
        return;
    }
    vec2 before = previous.y > 3e38 ? start : previous;
    vec2 after = next.y > 3e38 ? end : next;
    line_vertex(
        before, start, end, after,
        (gl_VertexID & 1) != 0 ? 1.0 : -1.0,
        float(gl_VertexID >> 1),
        vec2(before == start ? 1.0 : 0.0, 1.0)
    );
}
#else
void main() {
    line_vertex(previous, start, end, next, side, along, caps);
}
#endif
