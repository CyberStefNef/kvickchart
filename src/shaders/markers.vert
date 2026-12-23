// transform[0]: viewport, translate. transform[1]: scale.
uniform vec4 transform[2];

layout(location = 0) in vec2 corner;
layout(location = 2) in vec2 center;
layout(location = 3) in float radius;
layout(location = 4) in float shape;
layout(location = 5) in vec4 color;
layout(location = 6) in vec4 stroke_color;
layout(location = 7) in float stroke_width;
layout(location = 8) in vec2 rectangle_half_size;

out vec2 v_local;
flat out vec4 v_color;
flat out float v_shape;
flat out float v_radius;
flat out vec4 v_stroke_color;
flat out float v_stroke_width;

void main() {
    const float antialias_extent = 1.0;
    vec2 viewport = transform[0].xy;
    bool rectangle = shape > 2.5;
    vec2 extent = rectangle ? rectangle_half_size : vec2(radius + antialias_extent);
    vec2 pixel_offset = corner * extent;
    vec2 clip_offset = vec2(pixel_offset.x, -pixel_offset.y) / viewport * 2.0;
    vec2 projected = center * transform[1].xy + transform[0].zw;
    vec2 pixel_center = vec2(
        (projected.x + 1.0) * viewport.x * 0.5,
        (1.0 - projected.y) * viewport.y * 0.5
    );
    // Snap at the displayed scale, never bake pixel rounding into source centers.
    vec2 snapped = floor(pixel_center) + vec2(0.5);
    vec2 snapped_center = vec2(
        snapped.x / viewport.x * 2.0 - 1.0,
        1.0 - snapped.y / viewport.y * 2.0
    );
    // Dense cells must keep their exact boundaries, including subpixel rows.
    gl_Position = vec4((rectangle ? projected : snapped_center) + clip_offset, 0.0, 1.0);
    v_local = pixel_offset;
    v_color = render_color(resolve_color(color));
    v_shape = shape;
    v_radius = radius;
    v_stroke_color = render_color(stroke_color);
    v_stroke_width = stroke_width;
}
