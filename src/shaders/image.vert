// Place an image at whole physical pixels. transform[0]: viewport, origin from
// the top left. transform[1]: image size.
uniform vec4 transform[2];

void main() {
    vec2 corner = vec2(gl_VertexID & 1, gl_VertexID >> 1);
    vec2 pixel = transform[0].zw + corner * transform[1].xy;
    gl_Position = vec4(
        pixel.x / transform[0].x * 2.0 - 1.0,
        1.0 - pixel.y / transform[0].y * 2.0,
        0.0,
        1.0
    );
}
