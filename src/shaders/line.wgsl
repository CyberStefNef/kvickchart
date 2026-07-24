struct LineUniforms {
    viewport: vec2<f32>,
    scale: vec2<f32>,
    translate: vec2<f32>,
    _padding: vec2<f32>,
};

struct PaletteUniforms {
    colors: array<vec4<f32>, 64>,
};

struct VertexInput {
    @location(0) side: f32,
    @location(1) along: f32,
    @location(2) previous: vec2<f32>,
    @location(3) start: vec2<f32>,
    @location(4) end: vec2<f32>,
    @location(5) next: vec2<f32>,
    @location(6) color: vec4<f32>,
    @location(7) width: f32,
    @location(8) antialias: f32,
    @location(9) caps: vec2<f32>,
};

struct VertexOutput {
    @builtin(position) position: vec4<f32>,
    @location(0) @interpolate(flat) color: vec4<f32>,
    @location(1) start: vec2<f32>,
    @location(2) end: vec2<f32>,
    @location(3) params: vec4<f32>,
    @location(4) caps: vec2<f32>,
};

struct FragmentInput {
    @builtin(position) position: vec4<f32>,
    @location(0) @interpolate(flat) color: vec4<f32>,
    @location(1) start: vec2<f32>,
    @location(2) end: vec2<f32>,
    @location(3) params: vec4<f32>,
    @location(4) caps: vec2<f32>,
};

@group(0) @binding(0) var<uniform> uniforms: LineUniforms;
@group(0) @binding(1) var<uniform> palette: PaletteUniforms;

fn resolve_color(encoded: vec4<f32>) -> vec4<f32> {
    if (encoded.x >= 0.0) {
        return encoded;
    }

    let palette_index = u32(clamp(-encoded.x - 1.0, 0.0, 63.0));
    let color = palette.colors[palette_index];
    let alpha_override = encoded.z;
    let alpha = select(color.a * encoded.y, alpha_override, alpha_override >= 0.0);
    return vec4<f32>(color.rgb, alpha);
}

fn normalized_delta(delta: vec2<f32>) -> vec2<f32> {
    return delta / max(length(delta), 0.0001);
}

fn turn_amount(a: vec2<f32>, b: vec2<f32>) -> f32 {
    return 1.0 - abs(clamp(dot(a, b), -1.0, 1.0));
}

fn owns_round_join(a: vec2<f32>, b: vec2<f32>, has_neighbor: bool) -> f32 {
    return select(0.0, step(0.0125, turn_amount(a, b)), has_neighbor);
}

fn transform_pixel(pixel: vec2<f32>) -> vec2<f32> {
    return pixel * uniforms.scale + uniforms.translate;
}

@vertex
fn vs_main(input: VertexInput) -> VertexOutput {
    let previous = transform_pixel(input.previous);
    let start = transform_pixel(input.start);
    let end = transform_pixel(input.end);
    let next = transform_pixel(input.next);
    let delta = end - start;
    let segment_length = max(length(delta), 0.0001);
    let direction = delta / segment_length;
    let normal = vec2<f32>(-direction.y, direction.x);
    let half_width = max(input.width * 0.5, 0.25);
    let antialias = max(input.antialias, 0.001);
    let previous_delta = start - previous;
    let next_delta = next - end;
    let previous_length = length(previous_delta);
    let next_length = length(next_delta);
    let has_previous = input.caps.x <= 0.5 && previous_length > 0.0001;
    let has_next = next_length > 0.0001;
    let previous_direction = normalized_delta(previous_delta);
    let next_direction = normalized_delta(next_delta);
    let start_join = owns_round_join(previous_direction, direction, has_previous);
    let end_join = owns_round_join(direction, next_direction, has_next);
    let end_cap = select(input.caps.y, input.caps.y * end_join, has_next);
    let lateral_extent = half_width + antialias;
    let start_extent = antialias + input.caps.x * half_width;
    let end_extent = antialias + end_cap * half_width;

    let along_position = mix(-start_extent, segment_length + end_extent, input.along);
    let perpendicular = input.side * lateral_extent;
    let pixel = start + direction * along_position + normal * perpendicular;
    let clip = vec2<f32>(
        pixel.x / uniforms.viewport.x * 2.0 - 1.0,
        1.0 - pixel.y / uniforms.viewport.y * 2.0
    );

    var output: VertexOutput;
    output.position = vec4<f32>(clip, 0.0, 1.0);
    output.color = resolve_color(input.color);
    output.start = start;
    output.end = end;
    output.params = vec4<f32>(segment_length, half_width, antialias, half_width * start_join);
    output.caps = vec2<f32>(input.caps.x, end_cap);
    return output;
}

fn rectangle_sdf(
    along: f32,
    perpendicular: f32,
    start_along: f32,
    end_along: f32,
    half_width: f32,
) -> f32 {
    let center = (start_along + end_along) * 0.5;
    let half_length = max((end_along - start_along) * 0.5, 0.0);
    let q = vec2<f32>(
        abs(along - center) - half_length,
        abs(perpendicular) - half_width
    );
    return length(max(q, vec2<f32>(0.0, 0.0))) + min(max(q.x, q.y), 0.0);
}

@fragment
fn fs_main(input: FragmentInput) -> @location(0) vec4<f32> {
    let delta = input.end - input.start;
    let segment_length = input.params.x;
    let direction = delta / max(segment_length, 0.0001);
    let normal = vec2<f32>(-direction.y, direction.x);
    let fragment = input.position.xy;
    let offset = fragment - input.start;
    let along = dot(offset, direction);
    let perpendicular = dot(offset, normal);
    let half_width = input.params.y;

    let body_start = min(input.params.w, segment_length * 0.5);
    let body_end = segment_length;
    var distance = rectangle_sdf(along, perpendicular, body_start, body_end, half_width);
    if (input.caps.x > 0.5) {
        distance = min(distance, length(vec2<f32>(along, perpendicular)) - half_width);
    }
    if (input.caps.y > 0.5) {
        distance = min(
            distance,
            length(vec2<f32>(along - segment_length, perpendicular)) - half_width
        );
    }

    let antialias = max(input.params.z, fwidth(distance) * 0.5);
    let coverage = 1.0 - smoothstep(-antialias, antialias, distance);
    let alpha = input.color.a * coverage;
    return vec4<f32>(input.color.rgb * alpha, alpha);
}
