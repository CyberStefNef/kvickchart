//! Polar geometry is prepared only for radar/radial marks. It shares the native solid pipeline.
use super::native_marks::{
    NativeMarkOptions, NativeMarkRow, NativeMarkSeriesData, native_extended_point,
};
use super::*;
use std::f64::consts::{FRAC_PI_2, TAU};

pub(super) fn validate_polar_options(
    mark: MarkKind,
    o: &NativeMarkOptions,
    count: Option<usize>,
) -> KvickResult<()> {
    let outer = o
        .outer_radius
        .unwrap_or(if mark == MarkKind::Radar { 0.8 } else { 1.0 });
    if count.is_none_or(|n| n < if mark == MarkKind::Radar { 3 } else { 1 })
        || !outer.is_finite()
        || outer <= 0.0
        || outer > 1.0
        || o.start_angle.is_some_and(|a| !a.is_finite())
    {
        return Err(KvickError::message(
            "Invalid polar category axis, angle, or outerRadius",
        ));
    }
    if mark == MarkKind::Radar {
        if o.grid_levels.is_some_and(|n| !(1..=20).contains(&n))
            || o.grid_shape
                .as_deref()
                .is_some_and(|s| !["polygon", "circle", "none"].contains(&s))
            || o.marker_radius.is_some_and(|v| !v.is_finite() || v < 0.0)
        {
            return Err(KvickError::message("Invalid radar grid or marker radius"));
        }
    } else {
        let inner = o.inner_radius.unwrap_or(0.3);
        let sweep = polar_sweep(o);
        if !inner.is_finite()
            || inner < 0.0
            || inner >= outer
            || !sweep.is_finite()
            || sweep <= 0.0
            || sweep > TAU + 1e-10
            || o.bar_gap.is_some_and(|v| !v.is_finite() || v < 0.0)
            || o.corner_radius.is_some_and(|v| !v.is_finite() || v < 0.0)
        {
            return Err(KvickError::message(
                "Invalid radial radii, sweep, gap, or corner radius",
            ));
        }
    }
    Ok(())
}

fn frame(pane: &NativePreparedPane) -> ([f64; 2], f64) {
    let [x, y, w, h] = pane.rect;
    ([x + w * 0.5, y + h * 0.5], (w.min(h) * 0.5 - 2.0).max(0.0))
}
fn point(center: [f64; 2], radius: f64, angle: f64) -> [f64; 2] {
    [
        center[0] + radius * angle.cos(),
        center[1] + radius * angle.sin(),
    ]
}
pub(super) fn polar_fraction(
    layout: &NativePreparedLayout,
    s: &NativePreparedSeries,
    value: f64,
) -> f64 {
    if value == 0.0 {
        return 0.0;
    }
    let [a, b] = layout.scales[s.y_scale_index].domain;
    if b > a {
        ((value - a) / (b - a)).clamp(0.0, 1.0)
    } else {
        0.0
    }
}
pub(super) fn polar_sweep(o: &NativeMarkOptions) -> f64 {
    let start = o.start_angle.unwrap_or(-FRAC_PI_2);
    o.end_angle.unwrap_or(start + TAU) - start
}
pub(super) fn radial_band(data: &NativeMarkSeriesData, category: f64, radius: f64) -> (f64, f64) {
    let inner = data.options.inner_radius.unwrap_or(0.3) * radius;
    let outer = data.options.outer_radius.unwrap_or(1.0) * radius;
    let step = (outer - inner) / data.category_count.max(1) as f64;
    let gap = data.options.bar_gap.unwrap_or(4.0).min(step * 0.5);
    (
        inner + category * step + gap * 0.5,
        inner + (category + 1.0) * step - gap * 0.5,
    )
}
pub(super) fn polar_anchor(
    layout: &NativePreparedLayout,
    s: &NativePreparedSeries,
    data: &NativeMarkSeriesData,
    pane: &NativePreparedPane,
    row: &NativeMarkRow,
) -> [f64; 2] {
    if s.mark == MarkKind::PolarBar {
        let (center, radius) = polar_bar_frame(pane, &data.options);
        let (a, b, start, sweep) = polar_bar_geometry(layout, s, data, row);
        return point(center, radius * (a + b) * 0.5, start + sweep * 0.5);
    }
    let (center, radius) = frame(pane);
    let start = data.options.start_angle.unwrap_or(-FRAC_PI_2);
    let fraction = polar_fraction(layout, s, row.y);
    if s.mark == MarkKind::Radar {
        point(
            center,
            radius * data.options.outer_radius.unwrap_or(0.8) * fraction,
            start + TAU * row.x / data.category_count as f64,
        )
    } else {
        let (inner, outer) = radial_band(data, row.x, radius);
        point(
            center,
            (inner + outer) * 0.5,
            start + polar_sweep(&data.options) * fraction * 0.5,
        )
    }
}
fn pixel(p: [f64; 2], metrics: RenderMetrics) -> [f32; 2] {
    [
        (p[0] * metrics.device_pixel_ratio as f64) as f32,
        (p[1] * metrics.device_pixel_ratio as f64) as f32,
    ]
}
fn line(
    out: &mut Vec<SolidVertex>,
    metrics: RenderMetrics,
    a: [f64; 2],
    b: [f64; 2],
    width: f64,
    color: Color,
) {
    native_add_solid_line_pixels(
        out,
        metrics,
        pixel(a, metrics),
        pixel(b, metrics),
        (width * metrics.device_pixel_ratio as f64) as f32,
        color,
    );
}
// Shared miter vertices keep adjacent edges watertight and avoid double blending at corners.
fn stroke_polygon(
    out: &mut Vec<SolidVertex>,
    metrics: RenderMetrics,
    points: &[Option<[f64; 2]>],
    width: f64,
    color: Color,
) {
    if points.len() < 2 || width <= 0.0 || color[3] <= 0.0 {
        return;
    }
    let normal = |a: [f64; 2], b: [f64; 2]| {
        let length = (b[0] - a[0]).hypot(b[1] - a[1]);
        if length <= 1e-10 {
            None
        } else {
            Some([-(b[1] - a[1]) / length, (b[0] - a[0]) / length])
        }
    };
    let half = width * 0.5;
    let offsets: Vec<_> = points
        .iter()
        .enumerate()
        .map(|(i, p)| {
            let Some(p) = p else {
                return [0.0; 2];
            };
            let previous =
                points[(i + points.len() - 1) % points.len()].and_then(|a| normal(a, *p));
            let next = points[(i + 1) % points.len()].and_then(|b| normal(*p, b));
            match (previous, next) {
                (Some(a), Some(b)) => {
                    let sum = [a[0] + b[0], a[1] + b[1]];
                    let denominator = 1.0 + a[0] * b[0] + a[1] * b[1];
                    if denominator < 1e-10 {
                        return [b[0] * half, b[1] * half];
                    }
                    let scale = (half / denominator).min(half * 4.0 / sum[0].hypot(sum[1]));
                    [sum[0] * scale, sum[1] * scale]
                }
                (Some(n), None) | (None, Some(n)) => [n[0] * half, n[1] * half],
                _ => [0.0; 2],
            }
        })
        .collect();
    for i in 0..points.len() {
        let next = (i + 1) % points.len();
        let (Some(a), Some(b)) = (points[i], points[next]) else {
            continue;
        };
        let [u, v] = [offsets[i], offsets[next]];
        let p = pixel([a[0] + u[0], a[1] + u[1]], metrics);
        let q = pixel([a[0] - u[0], a[1] - u[1]], metrics);
        let r = pixel([b[0] + v[0], b[1] + v[1]], metrics);
        let t = pixel([b[0] - v[0], b[1] - v[1]], metrics);
        native_add_solid_triangle_pixels(out, metrics, p, q, r, color);
        native_add_solid_triangle_pixels(out, metrics, r, q, t, color);
    }
}

// Rounded corners in radial/arc-length coordinates, shared with picking.
fn end_inset(radius: f64, inner: f64, outer: f64, corner: f64) -> f64 {
    let edge = (radius - (inner + outer) * 0.5).abs() - ((outer - inner) * 0.5 - corner);
    if edge <= 0.0 || corner <= 0.0 {
        0.0
    } else {
        (corner - (corner * corner - edge * edge).max(0.0).sqrt()) / radius.max(1e-12)
    }
}
fn corner_radius(inner: f64, outer: f64, sweep: f64, requested: f64) -> f64 {
    requested
        .min((outer - inner) * 0.5)
        .min(inner * sweep * 0.5)
        .max(0.0)
}
#[allow(clippy::too_many_arguments)]
fn arc(
    out: &mut Vec<SolidVertex>,
    metrics: RenderMetrics,
    center: [f64; 2],
    inner: f64,
    outer: f64,
    start: f64,
    sweep: f64,
    corner: f64,
    color: Color,
) {
    if sweep <= 0.0 || outer <= inner || (color[3] <= 0.0 && !(color[0] < 0.0 && color[2] < 0.0)) {
        return;
    }
    let corner = if sweep >= TAU - 1e-10 {
        0.0
    } else {
        corner_radius(inner, outer, sweep, corner)
    };
    let steps = (sweep * (outer * metrics.device_pixel_ratio as f64 / 0.2).sqrt())
        .ceil()
        .clamp(1.0, 4096.0) as usize;
    // Subdivide only the rounded edge regions. The middle of each ring remains one strip.
    let mut radii = vec![inner];
    if corner > 0.0 {
        for i in 1..=8 {
            radii.push(inner + corner * (1.0 - (i as f64 / 8.0 * FRAC_PI_2).cos()));
        }
        for i in 0..8 {
            radii.push(outer - corner + corner * (i as f64 / 8.0 * FRAC_PI_2).sin());
        }
    }
    radii.push(outer);
    for pair in radii.windows(2) {
        let [a, b] = [pair[0], pair[1]];
        if b - a < 1e-10 {
            continue;
        }
        let ia = end_inset(a, inner, outer, corner);
        let ib = end_inset(b, inner, outer, corner);
        for i in 0..steps {
            let t0 = i as f64 / steps as f64;
            let t1 = (i + 1) as f64 / steps as f64;
            let p = pixel(
                point(center, a, start + ia + (sweep - 2.0 * ia) * t0),
                metrics,
            );
            let q = pixel(
                point(center, b, start + ib + (sweep - 2.0 * ib) * t0),
                metrics,
            );
            let r = pixel(
                point(center, b, start + ib + (sweep - 2.0 * ib) * t1),
                metrics,
            );
            let t = pixel(
                point(center, a, start + ia + (sweep - 2.0 * ia) * t1),
                metrics,
            );
            native_add_solid_triangle_pixels(out, metrics, p, q, r, color);
            native_add_solid_triangle_pixels(out, metrics, p, r, t, color);
        }
    }
}
#[allow(clippy::too_many_arguments)]
pub(super) fn render_polar_mark(
    layout: &NativePreparedLayout,
    s: &NativePreparedSeries,
    data: &NativeMarkSeriesData,
    pane: &NativePreparedPane,
    metrics: RenderMetrics,
    out: &mut Vec<SolidVertex>,
    lines: &mut Vec<LineSegmentInstance>,
    index: usize,
) {
    if s.mark == MarkKind::PolarBar {
        render_polar_bars(layout, s, data, pane, metrics, out, lines, index);
        return;
    }
    let (center, radius) = frame(pane);
    let start = data.options.start_angle.unwrap_or(-FRAC_PI_2);
    if s.mark == MarkKind::Radial {
        let sweep = polar_sweep(&data.options);
        for row in &data.rows {
            let (inner, outer) = radial_band(data, row.x, radius);
            let track = data
                .options
                .track_color
                .unwrap_or(layout.theme.grid_color());
            let corner = data.options.corner_radius.unwrap_or(4.0) as f64;
            arc(
                out, metrics, center, inner, outer, start, sweep, corner, track,
            );
            let mut color = if data.options.colors.is_empty() {
                layout.theme.palette_color(row.x as usize)
            } else {
                data.options.colors[row.x as usize % data.options.colors.len()]
            };
            color[3] *= s.opacity.unwrap_or(1.0);
            arc(
                out,
                metrics,
                center,
                inner,
                outer,
                start,
                sweep * polar_fraction(layout, s, row.y),
                corner,
                color,
            );
        }
        return;
    }
    let outer = radius * data.options.outer_radius.unwrap_or(0.8);
    let n = data.category_count;
    let shape = data.options.grid_shape.as_deref().unwrap_or("polygon");
    let first = layout
        .series
        .iter()
        .find(|other| other.pane_id == s.pane_id);
    if first.is_some_and(|other| other.series_id == s.series_id) && shape != "none" {
        let levels = data.options.grid_levels.unwrap_or(4);
        let color = layout.theme.grid_color();
        let width = layout.theme.grid_width() as f64;
        for i in 0..n {
            line(
                out,
                metrics,
                center,
                point(center, outer, start + TAU * i as f64 / n as f64),
                width,
                color,
            );
        }
        let segments = if shape == "circle" {
            (TAU * (outer * metrics.device_pixel_ratio as f64 / 0.2).sqrt())
                .ceil()
                .clamp(12.0, 4096.0) as usize
        } else {
            n
        };
        for level in 1..=levels {
            let r = outer * level as f64 / levels as f64;
            let ring: Vec<_> = (0..segments)
                .map(|i| Some(point(center, r, start + TAU * i as f64 / segments as f64)))
                .collect();
            stroke_polygon(out, metrics, &ring, width, color);
        }
    }
    let fill = native_series_fill_color(
        &layout.theme,
        s,
        index,
        data.options.fill.and_then(|f| f.opacity).unwrap_or(0.2),
    );
    let stroke = native_series_stroke_color(
        &layout.theme,
        s,
        index,
        data.options.stroke.and_then(|s| s.opacity).unwrap_or(1.0),
    );
    // Fill first, then the complete joined outline, then unobscured vertex markers.
    // Dictionary slots preserve missing-category gaps regardless of source order.
    let mut points = vec![None; n];
    for row in &data.rows {
        points[row.x as usize] = Some(polar_anchor(layout, s, data, pane, row));
    }
    // A palette slot stores its alpha elsewhere.
    if fill[3] > 0.0 || fill[0] < 0.0 {
        for i in 0..n {
            if let (Some(a), Some(b)) = (points[i], points[(i + 1) % n]) {
                native_add_solid_triangle_pixels(
                    out,
                    metrics,
                    pixel(center, metrics),
                    pixel(a, metrics),
                    pixel(b, metrics),
                    fill,
                );
            }
        }
    }
    for i in 0..n {
        let (Some(a), Some(b)) = (points[i], points[(i + 1) % n]) else {
            continue;
        };
        let previous = points[(i + n - 1) % n].unwrap_or(a);
        let next = points[(i + 2) % n].unwrap_or(b);
        native_add_line_segment_pixels(
            lines,
            pixel(previous, metrics),
            pixel(a, metrics),
            pixel(b, metrics),
            pixel(next, metrics),
            s.line_width * metrics.device_pixel_ratio,
            stroke,
            [
                if points[(i + n - 1) % n].is_none() {
                    1.0
                } else {
                    0.0
                },
                1.0,
            ],
            LineJoin::Miter,
        );
        if let Some(line) = lines
            .last_mut()
            .filter(|line| line.start == pixel(a, metrics) && line.end == pixel(b, metrics))
        {
            line.antialias = -1.0;
        }
    }
}
pub(super) fn render_radar_markers(
    layout: &NativePreparedLayout,
    s: &NativePreparedSeries,
    data: &NativeMarkSeriesData,
    pane: &NativePreparedPane,
    metrics: RenderMetrics,
    markers: &mut Vec<MarkerInstance>,
    index: usize,
) {
    let radius = data.options.marker_radius.unwrap_or(3.0) as f32 * metrics.device_pixel_ratio;
    if radius <= 0.0 {
        return;
    }
    let mut color = s
        .color_override
        .or(s.color)
        .unwrap_or_else(|| layout.theme.palette_color(index));
    color[3] *= s.opacity.unwrap_or(1.0);
    for row in &data.rows {
        let center = pixel(polar_anchor(layout, s, data, pane, row), metrics);
        markers.push(MarkerInstance {
            center: native_pixel_to_clip(center, metrics),
            radius,
            shape: 0.0,
            color,
            stroke_color: color,
            stroke_width: 0.0,
            rectangle_half_size: [0.0; 2],
        });
    }
}

#[allow(clippy::too_many_arguments)]
pub(super) fn pick_polar_mark(
    layout: &NativePreparedLayout,
    s: &NativePreparedSeries,
    data: &NativeMarkSeriesData,
    pane: &NativePreparedPane,
    x: f64,
    y: f64,
    tolerance: f64,
) -> Option<NativePickCandidate> {
    if s.mark == MarkKind::PolarBar {
        let (center, radius) = polar_bar_frame(pane, &data.options);
        if radius <= 0.0 {
            return None;
        }
        let r = (x - center[0]).hypot(y - center[1]) / radius;
        let angle = (y - center[1]).atan2(x - center[0]);
        return data.rows.iter().rev().find_map(|row| {
            let (a, b, start, sweep) = polar_bar_geometry(layout, s, data, row);
            (r >= a.min(b) && r < a.max(b) && (angle - start).rem_euclid(TAU) < sweep)
                .then(|| native_extended_point(layout, s, data, row, 0.0))
        });
    }
    if s.mark == MarkKind::Radar {
        // Radar picking is local to its own small category collection; dense XY indices are untouched.
        return data
            .rows
            .iter()
            .filter_map(|row| {
                let p = polar_anchor(layout, s, data, pane, row);
                let distance = (x - p[0]).hypot(y - p[1]);
                (distance <= tolerance)
                    .then(|| native_extended_point(layout, s, data, row, distance))
            })
            .min_by(|a, b| a.item.distance_px.total_cmp(&b.item.distance_px));
    }
    let (center, radius) = frame(pane);
    if radius <= 0.0 {
        return None;
    }
    let r = (x - center[0]).hypot(y - center[1]);
    let inner = data.options.inner_radius.unwrap_or(0.3) * radius;
    let outer = data.options.outer_radius.unwrap_or(1.0) * radius;
    if r < inner || r >= outer {
        return None;
    }
    let category = ((r - inner) / (outer - inner) * data.category_count as f64).floor();
    let position = data.order.partition_point(|i| data.rows[*i].x < category);
    let row = data
        .order
        .get(position)
        .map(|i| &data.rows[*i])
        .filter(|row| row.x == category)?;
    let (a, b) = radial_band(data, category, radius);
    if r < a || r > b {
        return None;
    }
    let start = data.options.start_angle.unwrap_or(-FRAC_PI_2);
    let angle = ((y - center[1]).atan2(x - center[0]) - start).rem_euclid(TAU);
    let sweep = polar_sweep(&data.options) * polar_fraction(layout, s, row.y);
    if sweep <= 0.0 {
        return None;
    }
    let corner = if sweep >= TAU - 1e-10 {
        0.0
    } else {
        corner_radius(
            a,
            b,
            sweep,
            data.options.corner_radius.unwrap_or(4.0) as f64,
        )
    };
    let inset = end_inset(r, a, b, corner);
    (angle >= inset && angle <= sweep - inset)
        .then(|| native_extended_point(layout, s, data, row, 0.0))
}

/// Polar bars use numeric direction/radius axes. Radii are mapped through the
/// shared data domain, so negative values and nonzero baselines remain meaningful.
pub(super) fn validate_polar_bar_options(o: &NativeMarkOptions) -> KvickResult<()> {
    let turn = if o.angle_unit.as_deref().unwrap_or("degrees") == "radians" {
        TAU
    } else {
        360.0
    };
    if o.angle_unit
        .as_deref()
        .is_some_and(|s| !["degrees", "radians"].contains(&s))
        || o.zero_angle.is_some_and(|v| !v.is_finite())
        || o.angular_width
            .is_some_and(|v| !v.is_finite() || v <= 0.0 || v > turn)
        || o.baseline.is_some_and(|v| !v.is_finite())
        || o.outer_radius
            .is_some_and(|v| !v.is_finite() || v <= 0.0 || v > 1.0)
        || o.grid_levels.is_some_and(|v| v > 20)
        || o.angular_ticks
            .as_ref()
            .is_some_and(|v| v.len() > 360 || v.iter().any(|v| !v.is_finite()))
    {
        return Err(KvickError::message(
            "Invalid polar bar angle, radial frame or grid options",
        ));
    }
    let valid_color = |c: Color| c.iter().all(|v| v.is_finite() && (0.0..=1.0).contains(v));
    let valid_fill = |v: FillStyle| {
        v.color.is_none_or(valid_color)
            && v.opacity
                .is_none_or(|v| v.is_finite() && (0.0..=1.0).contains(&v))
    };
    let valid_stroke = |v: StrokeStyle| {
        v.color.is_none_or(valid_color)
            && v.width.is_none_or(|v| v.is_finite() && v >= 0.0)
            && v.opacity
                .is_none_or(|v| v.is_finite() && (0.0..=1.0).contains(&v))
    };
    if o.sectors.len() > 10000
        || o.fill.is_some_and(|v| !valid_fill(v))
        || o.stroke.is_some_and(|v| !valid_stroke(v))
        || o.color_scale.as_ref().is_some_and(|v| {
            v.domain
                .is_some_and(|d| !d.iter().all(|v| v.is_finite()) || d[0] >= d[1])
                || !v.colors.iter().all(|c| valid_color(*c))
        })
    {
        return Err(KvickError::message("Invalid polar paint or color scale"));
    }
    for sector in &o.sectors {
        if sector.fill.is_some_and(|v| !valid_fill(v))
            || sector.stroke.is_some_and(|v| !valid_stroke(v))
            || ![
                sector.start_angle,
                sector.end_angle,
                sector.inner_radius,
                sector.outer_radius,
            ]
            .iter()
            .all(|v| v.is_finite())
            || sector.inner_radius > sector.outer_radius
            || (sector.end_angle - sector.start_angle).abs() > turn + 1e-10
        {
            return Err(KvickError::message(
                "Invalid polar sector angles or radial bounds",
            ));
        }
    }
    Ok(())
}
fn unit(o: &NativeMarkOptions) -> f64 {
    if o.angle_unit.as_deref() == Some("radians") {
        1.0
    } else {
        TAU / 360.0
    }
}
fn direction(o: &NativeMarkOptions) -> f64 {
    if o.clockwise.unwrap_or(true) {
        1.0
    } else {
        -1.0
    }
}
fn angular_position(o: &NativeMarkOptions, value: f64) -> f64 {
    o.zero_angle.unwrap_or(-FRAC_PI_2) + direction(o) * value * unit(o)
}
fn radius_fraction(layout: &NativePreparedLayout, s: &NativePreparedSeries, value: f64) -> f64 {
    let domain = layout.scales[s.y_scale_index].domain;
    let f = if domain[1] != domain[0] {
        (value - domain[0]) / (domain[1] - domain[0])
    } else {
        0.0
    };
    let f = if layout.scales[s.y_scale_index].scale.reverse {
        1.0 - f
    } else {
        f
    };
    f.clamp(0.0, 1.0)
}
pub(super) fn polar_bar_geometry(
    layout: &NativePreparedLayout,
    s: &NativePreparedSeries,
    data: &NativeMarkSeriesData,
    row: &NativeMarkRow,
) -> (f64, f64, f64, f64) {
    let width = data
        .options
        .angular_width
        .map(|v| v * unit(&data.options))
        .unwrap_or(TAU / s.length.max(1) as f64);
    (
        radius_fraction(layout, s, data.options.baseline.unwrap_or(0.0)),
        radius_fraction(layout, s, row.y),
        angular_position(&data.options, row.x) - width * 0.5,
        width,
    )
}
fn polar_bar_frame(pane: &NativePreparedPane, o: &NativeMarkOptions) -> ([f64; 2], f64) {
    let (center, r) = frame(pane);
    (center, r * o.outer_radius.unwrap_or(0.8))
}
fn sector_outline(
    out: &mut Vec<SolidVertex>,
    metrics: RenderMetrics,
    center: [f64; 2],
    [inner, outer]: [f64; 2],
    [start, sweep]: [f64; 2],
    width: f64,
    color: Color,
) {
    if width <= 0.0 || color[3] <= 0.0 {
        return;
    }
    if sweep < TAU - 1e-10 {
        line(
            out,
            metrics,
            point(center, inner, start),
            point(center, outer, start),
            width,
            color,
        );
        if sweep > 0.0 {
            line(
                out,
                metrics,
                point(center, inner, start + sweep),
                point(center, outer, start + sweep),
                width,
                color,
            );
        }
    }
    if sweep <= 0.0 {
        return;
    }
    let steps = (sweep * (outer * metrics.device_pixel_ratio as f64 / 0.2).sqrt())
        .ceil()
        .clamp(1.0, 4096.0) as usize;
    for radius in [inner, outer] {
        for i in 0..steps {
            line(
                out,
                metrics,
                point(center, radius, start + sweep * i as f64 / steps as f64),
                point(
                    center,
                    radius,
                    start + sweep * (i + 1) as f64 / steps as f64,
                ),
                width,
                color,
            );
        }
    }
}
#[allow(clippy::too_many_arguments)]
fn render_polar_bars(
    layout: &NativePreparedLayout,
    s: &NativePreparedSeries,
    data: &NativeMarkSeriesData,
    pane: &NativePreparedPane,
    metrics: RenderMetrics,
    out: &mut Vec<SolidVertex>,
    lines: &mut Vec<LineSegmentInstance>,
    index: usize,
) {
    let o = &data.options;
    let (center, radius) = polar_bar_frame(pane, o);
    let first = layout
        .series
        .iter()
        .find(|v| v.pane_id == s.pane_id)
        .is_some_and(|v| v.series_id == s.series_id);
    if first {
        let color = layout.theme.grid_color();
        let width = layout.theme.grid_width() as f64;
        let levels = o.grid_levels.unwrap_or(5);
        for level in 1..=levels {
            sector_outline(
                out,
                metrics,
                center,
                [0.0, radius * level as f64 / levels as f64],
                [0.0, TAU],
                width,
                color,
            );
        }
        for angle in polar_angles(o) {
            line(
                out,
                metrics,
                center,
                point(center, radius, angular_position(o, angle)),
                width,
                color,
            );
        }
    }
    for sector in &o.sectors {
        let a = radius * radius_fraction(layout, s, sector.inner_radius);
        let b = radius * radius_fraction(layout, s, sector.outer_radius);
        let delta = (sector.end_angle - sector.start_angle) * unit(o);
        let sweep = if delta.abs() >= TAU - 1e-10 {
            TAU
        } else {
            delta.rem_euclid(TAU)
        };
        let start = if direction(o) > 0.0 {
            angular_position(o, sector.start_angle)
        } else {
            angular_position(o, sector.end_angle)
        };
        let mut fill = sector
            .fill
            .and_then(|v| v.color)
            .unwrap_or_else(|| s.color.unwrap_or(layout.theme.palette_color(index)));
        fill[3] *= sector.fill.map(|v| v.opacity.unwrap_or(1.0)).unwrap_or(0.0);
        arc(
            out,
            metrics,
            center,
            a.min(b),
            a.max(b),
            start,
            sweep,
            0.0,
            fill,
        );
        if let Some(stroke) = sector.stroke {
            let mut color = stroke
                .color
                .unwrap_or_else(|| s.color.unwrap_or(layout.theme.palette_color(index)));
            color[3] *= stroke.opacity.unwrap_or(1.0);
            polar_stroke(
                lines,
                metrics,
                pane,
                center,
                a.min(b),
                a.max(b),
                start,
                sweep,
                stroke,
                color,
            );
        }
    }
    let opacity = s.opacity.unwrap_or(1.0) * o.fill.and_then(|v| v.opacity).unwrap_or(1.0);
    for row in &data.rows {
        let (a, b, start, sweep) = polar_bar_geometry(layout, s, data, row);
        let mut color = if let Some(scale) = &o.color_scale {
            let colors = if scale.colors.is_empty() {
                &[[0.94, 0.97, 1.0, 1.0], [0.04, 0.2, 0.6, 1.0]][..]
            } else {
                &scale.colors
            };
            let domain = scale.domain.unwrap_or(data.color_domain);
            super::native_marks::color_at(
                colors,
                if domain[1] > domain[0] {
                    (row.y - domain[0]) / (domain[1] - domain[0])
                } else {
                    0.5
                },
            )
        } else {
            native_series_fill_color(&layout.theme, s, index, 1.0)
        };
        if o.color_scale.is_some() {
            color[3] *= opacity;
        }
        arc(
            out,
            metrics,
            center,
            a.min(b) * radius,
            a.max(b) * radius,
            start,
            sweep,
            0.0,
            color,
        );
        if let Some(stroke) = o.stroke {
            let mut color = stroke
                .color
                .unwrap_or_else(|| s.color.unwrap_or(layout.theme.palette_color(index)));
            color[3] *= stroke.opacity.unwrap_or(1.0) * s.opacity.unwrap_or(1.0);
            polar_stroke(
                lines,
                metrics,
                pane,
                center,
                a.min(b) * radius,
                a.max(b) * radius,
                start,
                sweep,
                stroke,
                color,
            );
        }
    }
}
fn polar_angles(o: &NativeMarkOptions) -> Vec<f64> {
    o.angular_ticks.clone().unwrap_or_else(|| {
        vec![0.0_f64, 90.0, 180.0, 270.0]
            .into_iter()
            .map(|v| {
                if o.angle_unit.as_deref() == Some("radians") {
                    v.to_radians()
                } else {
                    v
                }
            })
            .collect()
    })
}
pub(super) fn polar_bar_ticks(
    layout: &NativePreparedLayout,
    pane_id: &str,
    axis_id: &str,
) -> Option<Vec<NativeAxisTick>> {
    let s = layout
        .series
        .iter()
        .find(|s| s.pane_id == pane_id && s.mark == MarkKind::PolarBar)?;
    let data = super::native_marks::native_mark_series(layout, s)?;
    let pane = layout.panes.iter().find(|p| p.pane_id == pane_id)?;
    let (center, radius) = polar_bar_frame(pane, &data.options);
    if axis_id == s.x_axis_id {
        return Some(
            polar_angles(&data.options)
                .into_iter()
                .map(|value| {
                    let p = point(
                        center,
                        radius + 14.0,
                        angular_position(&data.options, value),
                    );
                    NativeAxisTick {
                        value,
                        position: value,
                        x: p[0],
                        y: p[1],
                        polar: true,
                    }
                })
                .collect(),
        );
    }
    if axis_id == s.y_axis_id {
        let scale = &layout.scales[s.y_scale_index];
        let n = data.options.grid_levels.unwrap_or(5);
        return Some(
            (1..=n)
                .map(|i| {
                    let value =
                        scale.domain[0] + (scale.domain[1] - scale.domain[0]) * i as f64 / n as f64;
                    let p = point(
                        center,
                        radius * radius_fraction(layout, s, value),
                        data.options.zero_angle.unwrap_or(-FRAC_PI_2),
                    );
                    NativeAxisTick {
                        value,
                        position: value,
                        x: p[0] + 8.0,
                        y: p[1],
                        polar: true,
                    }
                })
                .collect(),
        );
    }
    None
}

#[allow(clippy::too_many_arguments)]
fn polar_stroke(
    lines: &mut Vec<LineSegmentInstance>,
    metrics: RenderMetrics,
    pane: &NativePreparedPane,
    center: [f64; 2],
    inner: f64,
    outer: f64,
    start: f64,
    sweep: f64,
    stroke: StrokeStyle,
    color: Color,
) {
    let steps = (sweep * (outer * metrics.device_pixel_ratio as f64 / 0.2).sqrt())
        .ceil()
        .clamp(1.0, 4096.0) as usize;
    if sweep <= 1e-10 {
        let points = [
            Some(NativeSeriesPixelPoint {
                source_index: 0,
                pixel: pixel(point(center, inner, start), metrics),
            }),
            Some(NativeSeriesPixelPoint {
                source_index: 0,
                pixel: pixel(point(center, outer, start), metrics),
            }),
        ];
        native_add_styled_clipped_line_path_pixels(
            lines,
            &points,
            native_device_rect(pane.rect, metrics.device_pixel_ratio),
            stroke.width.unwrap_or(1.0) * metrics.device_pixel_ratio,
            color,
            stroke.dash.unwrap_or_default(),
            stroke.join.unwrap_or_default(),
        );
        return;
    }
    let mut points = Vec::new();
    for (radius, reverse) in [(outer, false), (inner, true)] {
        for i in 0..=steps {
            let t = if reverse {
                1.0 - i as f64 / steps as f64
            } else {
                i as f64 / steps as f64
            };
            points.push(Some(NativeSeriesPixelPoint {
                source_index: 0,
                pixel: pixel(point(center, radius, start + sweep * t), metrics),
            }));
        }
    }
    if sweep >= TAU - 1e-10 {
        let ring_len = steps + 1;
        points.insert(ring_len, None);
        if (outer - inner).abs() < 1e-10 {
            points.truncate(ring_len);
        }
    } else {
        points.push(points[0]);
    }
    native_add_styled_clipped_line_path_pixels(
        lines,
        &points,
        native_device_rect(pane.rect, metrics.device_pixel_ratio),
        stroke.width.unwrap_or(1.0) * metrics.device_pixel_ratio,
        color,
        stroke.dash.unwrap_or_default(),
        stroke.join.unwrap_or_default(),
    );
}

#[cfg(test)]
mod stroke_tests {
    use super::*;

    #[test]
    fn closed_radar_stroke_covers_corners_once_and_keeps_the_interior_clear() {
        let mut vertices = Vec::new();
        stroke_polygon(
            &mut vertices,
            RenderMetrics::new(200, 200, 1.0),
            &[
                Some([20.0, 20.0]),
                Some([120.0, 20.0]),
                Some([120.0, 120.0]),
                Some([20.0, 120.0]),
            ],
            2.0,
            [0.0, 0.0, 1.0, 1.0],
        );
        let coverage = |x: f64, y: f64| {
            vertices
                .chunks_exact(3)
                .filter(|triangle| {
                    let p: Vec<_> = triangle
                        .iter()
                        .map(|v| {
                            [
                                (v.position[0] as f64 + 1.0) * 100.0,
                                (1.0 - v.position[1] as f64) * 100.0,
                            ]
                        })
                        .collect();
                    let crosses: Vec<_> = (0..3)
                        .map(|i| {
                            let a = p[i];
                            let b = p[(i + 1) % 3];
                            (b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0])
                        })
                        .collect();
                    crosses.iter().all(|v| *v > 0.0) || crosses.iter().all(|v| *v < 0.0)
                })
                .count()
        };
        for p in [
            [19.3, 19.6],
            [120.7, 19.6],
            [120.7, 120.4],
            [19.3, 120.4],
            [70.3, 19.5],
            [119.5, 70.3],
        ] {
            assert_eq!(
                coverage(p[0], p[1]),
                1,
                "corner/edge {p:?} must have one stroke layer"
            );
        }
        assert_eq!(coverage(70.0, 70.0), 0);
        assert_eq!(coverage(122.0, 19.5), 0);
    }
}
