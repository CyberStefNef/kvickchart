flat in vec4 v_color;
flat in vec3 v_size;
in vec2 v_place;
out vec4 result;

void main() {
    float alpha = v_color.a * cell_cover(v_place, v_size.xy, v_size.z);
    result = vec4(v_color.rgb * alpha, alpha);
}
