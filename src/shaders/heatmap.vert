// transform[0]: viewport.
uniform vec4 transform[2];

layout(location = 0) in vec4 rect;
layout(location = 1) in vec4 sampling;
layout(location = 2) in ivec4 indices;

flat out vec4 v_sampling;
flat out ivec4 v_indices;
flat out float v_left;

void main() {
    vec2 corner = vec2(gl_VertexID & 1, gl_VertexID >> 1);
    vec2 pixel = mix(rect.xy, rect.zw, corner);
    gl_Position = vec4(
        pixel.x / transform[0].x * 2.0 - 1.0,
        1.0 - pixel.y / transform[0].y * 2.0,
        0.0,
        1.0
    );
    v_sampling = sampling;
    v_indices = indices;
    v_left = rect.x;
}
