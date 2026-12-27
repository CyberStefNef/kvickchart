flat in vec4 v_color;
flat in vec3 v_shape;
in vec4 v_place;
in float v_fade;
out vec4 result;

void main() {
    float cover = 1.0;
    if (v_shape.z > 0.0) {
        vec2 corner = abs(v_place.xy) - v_shape.xy + v_shape.z;
        if (corner.x > 0.0 && corner.y > 0.0) {
            cover = clamp(0.5 - length(corner) + v_shape.z, 0.0, 1.0);
        }
    } else if (v_shape.z < -1.0) {
        cover = cell_cover(v_place.xy, v_shape.xy * 2.0, -2.0 - v_shape.z);
    } else if (v_shape.z == -1.0) {
        vec2 inside = clamp(min(v_place.xy, v_place.zw) + 0.5, 0.0, 1.0);
        cover = max(inside.x + inside.y - 1.0, 0.0);
    }
    float alpha = v_color.a * clamp(v_fade, 0.0, 1.0) * cover;
    result = vec4(v_color.rgb * alpha, alpha);
}
