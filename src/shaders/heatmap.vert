// transform[0]: viewport, then the pixels between two cells.
uniform vec4 transform[2];

layout(location = 0) in vec4 rect;
layout(location = 1) in vec4 sampling;
layout(location = 2) in ivec4 indices;

flat out vec4 v_sampling;
flat out ivec4 v_indices;
flat out float v_left;
flat out float v_height;
flat out float v_gap;
out float v_from_middle;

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
    v_gap = transform[0].z;
    v_height = abs(rect.w - rect.y);
    v_from_middle = pixel.y - (rect.y + rect.w) * 0.5;
}
