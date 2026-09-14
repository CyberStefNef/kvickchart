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
    @location(10) join: vec2<f32>,
};

struct VertexOutput {
    @builtin(position) position: vec4<f32>,
    @location(0) @interpolate(flat) color: vec4<f32>,
    @location(1) @interpolate(flat) start: vec2<f32>,
    @location(2) @interpolate(flat) end: vec2<f32>,
    @location(3) @interpolate(flat) params: vec4<f32>,
    @location(4) @interpolate(flat) caps: vec4<f32>,
    @location(5) @interpolate(flat) join_edge_a: vec4<f32>,
    @location(6) @interpolate(flat) join_edge_b: vec3<f32>,
    @location(7) @interpolate(flat) join_edge_c: vec3<f32>,
};

struct FragmentInput {
    @builtin(position) position: vec4<f32>,
    @location(0) @interpolate(flat) color: vec4<f32>,
    @location(1) @interpolate(flat) start: vec2<f32>,
    @location(2) @interpolate(flat) end: vec2<f32>,
    @location(3) @interpolate(flat) params: vec4<f32>,
    @location(4) @interpolate(flat) caps: vec4<f32>,
    @location(5) @interpolate(flat) join_edge_a: vec4<f32>,
    @location(6) @interpolate(flat) join_edge_b: vec3<f32>,
    @location(7) @interpolate(flat) join_edge_c: vec3<f32>,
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

fn cross_2d(a: vec2<f32>, b: vec2<f32>) -> f32 {
    return a.x * b.y - a.y * b.x;
}

fn owns_round_join(a: vec2<f32>, b: vec2<f32>, has_neighbor: bool) -> f32 {
    return select(0.0, step(0.0125, turn_amount(a, b)), has_neighbor);
}

fn transform_pixel(pixel: vec2<f32>) -> vec2<f32> {
    return pixel * uniforms.scale + uniforms.translate;
}

fn line_vertex(input: VertexInput) -> VertexOutput {
    let previous = transform_pixel(input.previous);
    let start = transform_pixel(input.start);
    let end = transform_pixel(input.end);
    let next = transform_pixel(input.next);
    let delta = end - start;
    let segment_length = max(length(delta), 0.0001);
    let direction = delta / segment_length;
    let normal = vec2<f32>(-direction.y, direction.x);
    let half_width = max(input.width * 0.5, 0.25);
    let antialias = max(abs(input.antialias), 0.001);
    let previous_delta = start - previous;
    let next_delta = next - end;
    let previous_length = length(previous_delta);
    let next_length = length(next_delta);
    let has_previous = input.caps.x <= 0.5 && previous_length > 0.0001;
    let has_next = next_length > 0.0001;
    let previous_direction = normalized_delta(previous_delta);
    let next_direction = normalized_delta(next_delta);
    let round_style = input.join.x > 0.5 && input.join.x < 1.5;
    let start_join = owns_round_join(previous_direction, direction, has_previous && round_style);
    let end_join = owns_round_join(direction, next_direction, has_next && round_style);
    let end_cap = select(input.caps.y, input.caps.y * end_join, has_next);

    let turn = cross_2d(direction, next_direction);
    let polygon_join = has_next && !round_style && abs(turn) > 0.0001;
    let outer_sign = select(-1.0, 1.0, turn < 0.0);
    let next_normal = vec2<f32>(-next_direction.y, next_direction.x);
    let outer_current = normal * outer_sign;
    let outer_next = next_normal * outer_sign;
    let miter_direction = normalized_delta(outer_current + outer_next);
    let miter_ratio = 1.0 / max(dot(miter_direction, outer_current), 0.0001);
    let miter_allowed = input.join.x < 0.5 && miter_ratio <= max(input.join.y, 1.0);
    let miter_offset = select(
        vec2<f32>(0.0, 0.0),
        miter_direction * (half_width * miter_ratio),
        miter_allowed
    );
    let join_a = end + outer_current * half_width;
    let join_b = end + miter_offset;
    let join_c = end + outer_next * half_width;
    let join_along_extent = max(
        0.0,
        max(
            dot(join_a - end, direction),
            max(dot(join_b - end, direction), dot(join_c - end, direction))
        )
    );
    let join_lateral_extent = max(
        half_width,
        max(
            abs(dot(join_a - end, normal)),
            max(abs(dot(join_b - end, normal)), abs(dot(join_c - end, normal)))
        )
    );
    let lateral_extent = max(half_width + antialias, join_lateral_extent + antialias);
    let start_extent = antialias + input.caps.x * half_width;
    let end_extent = antialias + max(end_cap * half_width, join_along_extent);

    let along_position = mix(-start_extent, segment_length + end_extent, input.along);
    let perpendicular = input.side * lateral_extent;
    let pixel = start + direction * along_position + normal * perpendicular;
    let clip = vec2<f32>(
        pixel.x / uniforms.viewport.x * 2.0 - 1.0,
        1.0 - pixel.y / uniforms.viewport.y * 2.0
    );

    var output: VertexOutput;
    output.position = vec4<f32>(clip, 0.0, 1.0);
    output.color = render_color(resolve_color(input.color));
    output.start = start;
    output.end = end;
    output.params = vec4<f32>(segment_length, half_width, select(antialias, -antialias, input.antialias < 0.0), half_width * start_join);
    output.caps = vec4<f32>(input.caps.x, end_cap, direction);
    // Join edge equations are constant over a segment. Compute their lengths
    // here instead of repeating three square roots/divisions for every fragment.
    let a = outer_current * half_width;
    let b = miter_offset;
    let c = outer_next * half_width;
    let winding = select(-1.0, 1.0, cross_2d(b - a, c - a) >= 0.0);
    output.join_edge_a = vec4<f32>(triangle_edge(a, b, winding), select(0.0, 1.0, polygon_join));
    output.join_edge_b = triangle_edge(b, c, winding);
    output.join_edge_c = triangle_edge(c, a, winding);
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

fn triangle_edge(a: vec2<f32>, b: vec2<f32>, winding: f32) -> vec3<f32> {
    let delta = b - a;
    let normal = winding * vec2<f32>(delta.y, -delta.x) / max(length(delta), 0.0001);
    return vec3<f32>(normal, -dot(normal, a));
}

// CDF of the projection of a unit square onto the edge normal.
// Integrates coverage without supersampling or additional texture reads.
fn pixel_halfplane_coverage(t: f32, normal: vec2<f32>) -> f32 {
    let a = max(abs(normal.x), abs(normal.y));
    let b = min(abs(normal.x), abs(normal.y));
    if (b < 0.00001) { return clamp(t / a + 0.5, 0.0, 1.0); }
    let extent = (a + b) * 0.5;
    let middle = (a - b) * 0.5;
    if (t <= -extent) { return 0.0; }
    if (t >= extent) { return 1.0; }
    if (t < -middle) { let u = t + extent; return u * u / (2.0 * a * b); }
    if (t > middle) { let u = extent - t; return 1.0 - u * u / (2.0 * a * b); }
    return 0.5 + t / a;
}

@fragment
fn fs_main(input: FragmentInput) -> @location(0) vec4<f32> {
    let segment_length = input.params.x;
    let direction = input.caps.zw;
    let normal = vec2<f32>(-direction.y, direction.x);
    let fragment = input.position.xy;
    let offset = fragment - input.start;
    let along = dot(offset, direction);
    let perpendicular = dot(offset, normal);
    let half_width = input.params.y;

    let body_start = min(input.params.w, segment_length * 0.5);
    let body_end = segment_length;
    var distance = abs(perpendicular) - half_width;
    if (along < body_start + half_width || along > body_end - half_width) {
        distance = rectangle_sdf(along, perpendicular, body_start, body_end, half_width);
    }
    if (input.caps.x > 0.5) {
        distance = min(distance, length(vec2<f32>(along, perpendicular)) - half_width);
    }
    if (input.caps.y > 0.5) {
        distance = min(
            distance,
            length(vec2<f32>(along - segment_length, perpendicular)) - half_width
        );
    }
    if (input.join_edge_a.w > 0.5) {
        let point = vec3<f32>(fragment - input.end, 1.0);
        distance = min(distance, max(dot(input.join_edge_a.xyz, point),
            max(dot(input.join_edge_b, point), dot(input.join_edge_c, point))));
    }

    let antialias = max(abs(input.params.z), fwidth(distance) * 0.5);
    var coverage = 1.0 - smoothstep(-antialias, antialias, distance);
    // Radar opts into exact square-pixel coverage on straight stroke bodies.
    // Positive antialias values retain the dense line path's existing smoothing.
    if (input.params.z < 0.0 && along > half_width * 2.0 && along < segment_length - half_width * 2.0) {
        coverage = pixel_halfplane_coverage(half_width - perpendicular, normal)
            - pixel_halfplane_coverage(-half_width - perpendicular, normal);
    }
    let alpha = input.color.a * coverage;
    return vec4<f32>(input.color.rgb * alpha, alpha);
}

@vertex
fn vs_main(input: VertexInput) -> VertexOutput {
    return line_vertex(input);
}
struct ResidentVertexInput {
    @location(0) side: f32,
    @location(1) along: f32,
    @location(2) previous: vec2<f32>,
    @location(3) start: vec2<f32>,
    @location(4) end: vec2<f32>,
    @location(5) next: vec2<f32>,
    @location(6) color: vec4<f32>,
    @location(7) width: f32,
    @location(8) antialias: f32,
    @location(10) join: vec2<f32>,
    @builtin(vertex_index) vertex: u32,
};
@vertex
fn vs_resident(input: ResidentVertexInput) -> VertexOutput {
    // Missing runs use an explicit finite sentinel. Their x stays ordered for
    // CPU range culling; no segment can bridge the missing observations.
    if (input.start.y > 3e38 || input.end.y > 3e38) {
        var hidden: VertexOutput;
        hidden.position = vec4<f32>(2.0, 2.0, 0.0, 1.0);
        return hidden;
    }
    var expanded: VertexInput;
    expanded.side = select(-1.0, 1.0, (input.vertex & 1u) != 0u);
    expanded.along = f32(input.vertex >> 1u);
    expanded.start = input.start;
    expanded.end = input.end;
    expanded.previous = select(input.previous, input.start, input.previous.y > 3e38);
    expanded.next = select(input.next, input.end, input.next.y > 3e38);
    expanded.color = input.color;
    expanded.width = input.width;
    expanded.antialias = input.antialias;
    expanded.join = input.join;
    expanded.caps = vec2<f32>(select(0.0, 1.0, all(expanded.previous == input.start)),
        1.0);
    return line_vertex(expanded);
}
