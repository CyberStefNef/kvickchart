uniform vec4 transform[2];
uniform sampler2D image;
out vec4 result;

void main() {
    // Exact physical-pixel fetch. No scaling, interpolation, or CPU readback.
    // Images and the framebuffer both count rows from the bottom.
    vec2 bottom_left = vec2(
        transform[0].z,
        transform[0].y - transform[0].w - transform[1].y
    );
    result = texelFetch(image, ivec2(gl_FragCoord.xy - bottom_left), 0);
}
