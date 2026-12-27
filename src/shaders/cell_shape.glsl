// How much of a pixel a heatmap cell covers. Place, size and gap are in pixels, the place from the
// middle of the cell. Small cells touch, whatever the gap is.
float cell_cover(vec2 place, vec2 size, float gap) {
    if (gap <= 0.0 || min(size.x, size.y) < 6.0 * gap) return 1.0;
    vec2 beyond = abs(place) - (size - gap) * 0.5;
    return beyond.x > 0.0 || beyond.y > 0.0 ? 0.0 : 1.0;
}
