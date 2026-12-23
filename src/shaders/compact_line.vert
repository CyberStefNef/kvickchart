// transform[0]: viewport, scale. transform[1]: translate.
uniform vec4 transform[2];

layout(location = 0) in float side;
layout(location = 1) in float along;
layout(location = 2) in vec2 start;
layout(location = 3) in vec2 end;
layout(location = 4) in vec4 color;
layout(location = 5) in float width;
layout(location = 6) in float antialias;

flat out vec4 v_color;
flat out vec2 v_start;
flat out vec2 v_end;
flat out vec3 v_params;

void main() {
    vec2 from = start * transform[0].zw + transform[1].xy;
    vec2 to = end * transform[0].zw + transform[1].xy;
    vec2 delta = to - from;
    float segment_length = max(length(delta), 0.0001);
    vec2 direction = delta / segment_length;
    vec2 normal = vec2(-direction.y, direction.x);
    float half_width = max(width * 0.5, 0.25);
    float smoothing = max(antialias, 0.001);
    float extent = half_width + smoothing;
    float along_position = mix(-extent, segment_length + extent, along);
    vec2 pixel = from + direction * along_position + normal * (side * extent);
    vec2 viewport = transform[0].xy;
    gl_Position = vec4(
        pixel.x / viewport.x * 2.0 - 1.0,
        1.0 - pixel.y / viewport.y * 2.0,
        0.0,
        1.0
    );
    v_color = render_color(resolve_color(color));
    v_start = from;
    v_end = to;
    v_params = vec3(segment_length, half_width, smoothing);
}
