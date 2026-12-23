// transform[0]: translate, scale. transform[1]: viewport.
uniform vec4 transform[2];

layout(location = 0) in vec2 position;
layout(location = 1) in vec4 color;
layout(location = 2) in vec4 rect;
layout(location = 3) in vec4 radii;
layout(location = 4) in vec4 stroke;
layout(location = 5) in float stroke_width;

out vec4 v_color;
flat out vec4 v_rect;
flat out vec4 v_radii;
flat out vec4 v_stroke;
flat out float v_stroke_width;

void main() {
    gl_Position = vec4(position * transform[0].zw + transform[0].xy, 0.0, 1.0);
    v_color = render_color(resolve_color(color));
    v_color.a *= rect.z == 0.0 && radii.y == 1.0 ? radii.x : 1.0;
    v_rect = rect;
    v_radii = radii;
    v_stroke = render_color(resolve_color(stroke));
    v_stroke_width = stroke_width;
}
