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
    if sweep <= 0.0 || outer <= inner || color[3] <= 0.0 {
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
    if fill[3] > 0.0 {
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
