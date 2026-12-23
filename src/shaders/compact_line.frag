uniform vec4 transform[2];

flat in vec4 v_color;
flat in vec2 v_start;
flat in vec2 v_end;
flat in vec3 v_params;
out vec4 result;

void main() {
    float segment_length = v_params.x;
    vec2 direction = (v_end - v_start) / max(segment_length, 0.0001);
    vec2 normal = vec2(-direction.y, direction.x);
    // Points use pixels from the top; the framebuffer counts from the bottom.
    vec2 offset = vec2(gl_FragCoord.x, transform[0].y - gl_FragCoord.y) - v_start;
    float along = dot(offset, direction);
    float perpendicular = dot(offset, normal);
    float clamped_along = clamp(along, 0.0, segment_length);
    float distance = length(vec2(along - clamped_along, perpendicular)) - v_params.y;
    float antialias = max(v_params.z, fwidth(distance) * 0.5);
    float coverage = 1.0 - smoothstep(-antialias, antialias, distance);
    float alpha = v_color.a * coverage;
    result = vec4(v_color.rgb * alpha, alpha);
}
