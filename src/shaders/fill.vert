// transform[0]: translate, scale. transform[1]: viewport, then the upper and the lower edge of the
// plot.
uniform vec4 transform[2];

layout(location = 0) in vec2 sides;
layout(location = 1) in vec4 ends;
layout(location = 2) in vec4 color;
layout(location = 3) in vec2 fade;
layout(location = 4) in float edge;

flat out vec4 v_color;
// Half of the width and height and the radius of a rectangle. As the radius, -1 stands for smooth
// ends and less than that for a cell: -2 minus the gap beside it.
flat out vec3 v_shape;
// From the middle of a rectangle, or how far inside of the ends, in pixels.
out vec4 v_place;
out float v_fade;

void main() {
    // The strip starts on the right, so that its diagonal runs from the upper left to the lower
    // right.
    bool right = (gl_VertexID & 1) == 0;
    bool lower = gl_VertexID > 1;
    vec2 viewport = transform[1].xy;
    // Pixels from the lower left corner of the canvas.
    vec2 x = (sides * transform[0].z + transform[0].x + 1.0) * 0.5 * viewport.x;
    vec4 y = (ends * transform[0].w + transform[0].y + 1.0) * 0.5 * viewport.y;
    v_shape = vec3(0.0);
    v_place = vec4(0.0);
    if (edge == -1.0) {
        // Both ends are straight lines. A steep one gets a narrower smooth edge, because that of
        // a peak would reach far beyond it.
        vec2 upper_y = y.xz;
        vec2 lower_y = y.yw;
        bool swapped = upper_y.x + upper_y.y < lower_y.x + lower_y.y;
        if (swapped) {
            upper_y = y.yw;
            lower_y = y.xz;
        }
        float across = max(abs(x.y - x.x), 1e-6);
        vec2 slope = vec2(upper_y.y - upper_y.x, lower_y.y - lower_y.x) / across;
        vec2 steep = min(sqrt(1.0 + slope * slope), vec2(4.0));
        float top = right ? upper_y.y : upper_y.x;
        float bottom = right ? lower_y.y : lower_y.x;
        vec2 reach = 0.5 * steep + 0.5;
        float at = lower ? bottom - reach.y : top + reach.x;
        v_place = vec4(
            (top - at) / steep.x,
            (at - bottom) / steep.y,
            max(upper_y.x, upper_y.y) - at,
            at - min(lower_y.x, lower_y.y)
        );
        v_shape.z = -1.0;
        gl_Position = vec4(vec2(right ? x.y : x.x, at) / viewport * 2.0 - 1.0, 0.0, 1.0);
    } else {
        vec2 size = vec2(abs(x.y - x.x), abs(y.y - y.x));
        float smallest = min(size.x, size.y);
        if (edge < -1.0) {
            v_shape = vec3(size * 0.5, edge);
        } else if (edge > 0.0 && smallest > 4.0) {
            // What is small needs all of its pixels.
            v_shape = vec3(size * 0.5, min(edge, (smallest - 4.0) * 0.5));
        }
        v_place.xy = vec2(right ? x.y : x.x, lower ? y.y : y.x) - vec2(x.x + x.y, y.x + y.y) * 0.5;
        vec2 position = vec2(
            right ? sides.y : sides.x,
            right ? (lower ? ends.w : ends.z) : (lower ? ends.y : ends.x)
        );
        gl_Position = vec4(position * transform[0].zw + transform[0].xy, 0.0, 1.0);
    }
    v_color = render_color(resolve_color(color));
    float down = (transform[1].z - gl_Position.y) / (transform[1].z - transform[1].w);
    v_fade = mix(fade.x, fade.y, down);
}
