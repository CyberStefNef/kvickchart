layout(std140) uniform Block { vec4 palette[64]; };

// Colors are converted in the vertex stage, not for every covered pixel.
vec4 resolve_color(vec4 encoded) {
    if (encoded.x >= 0.0) return encoded;
    vec4 color = palette[int(clamp(-encoded.x - 1.0, 0.0, 63.0))];
    return vec4(color.rgb, encoded.z >= 0.0 ? encoded.z : color.a * encoded.y);
}
