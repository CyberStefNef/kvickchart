// transform[0]: what is left of the cell at the lower left corner of the view, and the cells per
// pixel. transform[1]: that cell. The whole number stays separate for close views.
uniform vec4 transform[2];
// Block, cell: how far a cell reaches from its middle, then the factor and the summand of a value.
// paint: opacity, number of colors, columns, rows. extra: the pixels between two cells.
uniform sampler2D image;

out vec4 result;

void main() {
    vec2 place = transform[0].xy + gl_FragCoord.xy * transform[0].zw;
    vec2 nearest = floor(place + 0.5);
    ivec2 at = ivec2(transform[1].xy + nearest);
    ivec2 size = ivec2(paint.zw);
    if (any(lessThan(at, ivec2(0))) || any(greaterThanEqual(at, size))
        || any(greaterThan(abs(place - nearest), cell.xy))) discard;
    int index = at.y * size.x + at.x;
    int width = textureSize(image, 0).x;
    float value = texelFetch(image, ivec2(index % width, index / width), 0).r;
    // There is no cell.
    if (value > 1e38) discard;
    vec4 color = cell_color(value);
    vec2 per_pixel = abs(transform[0].zw);
    float alpha = color.a
        * cell_cover((place - nearest) / per_pixel, 2.0 * min(cell.xy, vec2(0.5)) / per_pixel, extra.x);
    result = vec4(color.rgb * alpha, alpha);
}
