// transform[0]: translate, scale. transform[1]: viewport.
uniform vec4 transform[2];
// Block, cell: half of the width and height, then the factor and the summand of a value.
// paint: opacity, number of colors, then how many pixels a cell reaches over its neighbors.
// extra: the pixels between two cells.

layout(location = 0) in vec2 center;
layout(location = 1) in float value;

flat out vec4 v_color;
// The third is the gap to the next cell.
flat out vec3 v_size;
out vec2 v_place;

void main() {
    vec2 corner = vec2((gl_VertexID & 1) == 0 ? 1.0 : -1.0, gl_VertexID > 1 ? -1.0 : 1.0);
    vec2 half_size = cell.xy * abs(transform[0].zw) + paint.z * 2.0 / transform[1].xy;
    vec2 position = center * transform[0].zw + transform[0].xy;
    gl_Position = vec4(position + corner * half_size, 0.0, 1.0);
    v_size = vec3(cell.xy * abs(transform[0].zw) * transform[1].xy, extra.x);
    v_place = corner * half_size * 0.5 * transform[1].xy;
    v_color = cell_color(value);
}
