// One source sample per texel. No filtering, mipmaps or time averaging.
layout(std140) uniform Block { vec4 colors[64]; uvec4 count; };
uniform sampler2D image;

flat in vec4 v_sampling;
flat in ivec4 v_indices;
flat in float v_left;
flat in float v_height;
flat in float v_gap;
in float v_from_middle;
out vec4 result;

void main() {
    // The integer origin and local fraction stay separate at deep zoom.
    float coordinate = v_sampling.x + (gl_FragCoord.x - v_left) * v_sampling.y;
    float nearest = floor(coordinate + 0.5);
    int index = v_indices.x + int(nearest);
    if (index < 0 || index >= v_indices.y || abs(coordinate - nearest) > v_sampling.z) discard;
    int cell = v_indices.z + index;
    int width = v_indices.w;
    float value = texelFetch(image, ivec2(cell % width, cell / width), 0).r;
    if (value < 0.0) discard;
    float t = value * float(count.x - 1u);
    uint lo = uint(floor(t));
    uint hi = min(lo + 1u, count.x - 1u);
    vec4 color = render_color(mix(colors[lo], colors[hi], fract(t)));
    float per_pixel = max(abs(v_sampling.y), 1e-9);
    vec2 place = vec2((coordinate - nearest) / per_pixel, v_from_middle);
    vec2 size = vec2(2.0 * min(v_sampling.z, 0.5) / per_pixel, v_height);
    float alpha = color.a * v_sampling.w * cell_cover(place, size, v_gap);
    result = vec4(color.rgb * alpha, alpha);
}
