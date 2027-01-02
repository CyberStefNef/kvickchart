//! Polar geometry is prepared only for radar/radial marks. It shares the native solid pipeline.
use super::native_mark_rows::MarkReader;
use super::native_marks::{
    NativeMarkOptions, NativeMarkRow, NativeMarkSeriesData, native_extended_point, scale_color,
};
use super::round_detail::{gap_angle, slice_tip};
use super::shown_bars::{self, BarView};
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
    radial_part(data, data.category_count, category, radius)
}
/// One of `count` equal parts from the inner to the outer edge.
fn radial_part(data: &NativeMarkSeriesData, count: usize, part: f64, radius: f64) -> (f64, f64) {
    let inner = data.options.inner_radius.unwrap_or(0.3) * radius;
    let outer = data.options.outer_radius.unwrap_or(1.0) * radius;
    let step = (outer - inner) / count.max(1) as f64;
    let gap = data.options.bar_gap.unwrap_or(4.0).min(step * 0.5);
    (
        inner + part * step + gap * 0.5,
        inner + (part + 1.0) * step - gap * 0.5,
    )
}
/// The rings to draw, each with its row. Of categories that share a pixel, the one with the
/// highest value shows.
fn radial_rings(
    data: &NativeMarkSeriesData,
    radius: f64,
    device_pixel_ratio: f64,
) -> Vec<(&NativeMarkRow, (f64, f64))> {
    let options = &data.options;
    let extent = options.outer_radius.unwrap_or(1.0) - options.inner_radius.unwrap_or(0.3);
    let pixels = ((extent * radius * device_pixel_ratio) as usize).max(1);
    if data.category_count <= pixels {
        let rows = data.rows.iter();
        return rows
            .map(|row| (row, radial_band(data, row.x, radius)))
            .collect();
    }
    let part = pixels as f64 / data.category_count as f64;
    let ring = |row: &NativeMarkRow| (row.x * part) as usize;
    let mut highest: Vec<Option<&NativeMarkRow>> = vec![None; pixels];
    for row in &data.rows {
        let best = &mut highest[ring(row).min(pixels - 1)];
        if best.is_none_or(|old| row.y > old.y) {
            *best = Some(row);
        }
    }
    let rings = highest.into_iter().enumerate();
    rings
        .filter_map(|(ring, row)| Some((row?, radial_part(data, pixels, ring as f64, radius))))
        .collect()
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
    points: &[[f64; 2]],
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
            let previous = normal(points[(i + points.len() - 1) % points.len()], *p);
            let next = normal(*p, points[(i + 1) % points.len()]);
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
        let [a, b] = [points[i], points[next]];
        let [u, v] = [offsets[i], offsets[next]];
        let p = pixel([a[0] + u[0], a[1] + u[1]], metrics);
        let q = pixel([a[0] - u[0], a[1] - u[1]], metrics);
        let r = pixel([b[0] + v[0], b[1] + v[1]], metrics);
        let t = pixel([b[0] - v[0], b[1] - v[1]], metrics);
        native_add_solid_triangle_pixels(out, metrics, p, q, r, color);
        native_add_solid_triangle_pixels(out, metrics, r, q, t, color);
    }
}

#[allow(clippy::too_many_arguments)]
fn grid_ring(
    out: &mut Vec<SolidVertex>,
    metrics: RenderMetrics,
    center: [f64; 2],
    radius: f64,
    start: f64,
    segments: usize,
    width: f64,
    color: Color,
) {
    let corner = |i: usize| point(center, radius, start + TAU * i as f64 / segments as f64);
    let ring: Vec<_> = (0..segments).map(corner).collect();
    stroke_polygon(out, metrics, &ring, width, color);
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
/// Into how many lines an arc is cut, so that none is a fortieth of a device pixel away from it.
fn arc_steps(sweep: f64, radius: f64, metrics: RenderMetrics) -> usize {
    (sweep * (radius * metrics.device_pixel_ratio as f64 / 0.2).sqrt())
        .ceil()
        .clamp(1.0, 4096.0) as usize
}
#[allow(clippy::too_many_arguments)]
pub(super) fn arc(
    out: &mut Vec<SolidVertex>,
    metrics: RenderMetrics,
    center: [f64; 2],
    inner: f64,
    outer: f64,
    start: f64,
    sweep: f64,
    corner: f64,
    // How far the sides stay away from the lines at both angles.
    gap: f64,
    color: Color,
) {
    // Both sides are inside of these angles by this much.
    let side = |radius: f64| gap_angle(gap, radius).min(sweep * 0.5);
    let hole = inner;
    let inner = inner.max(slice_tip(gap, sweep));
    if sweep <= 0.0 || outer <= inner || (color[3] <= 0.0 && !(color[0] < 0.0 && color[2] < 0.0)) {
        return;
    }
    let corner = if sweep - 2.0 * side(outer) >= TAU - 1e-10 {
        0.0
    } else {
        corner_radius(hole, outer, sweep - 2.0 * side(inner), corner)
    };
    let at = |radius: f64, angle: f64| pixel(point(center, radius, start + angle), metrics);
    let mut quad = |p: [f32; 2], q: [f32; 2], r: [f32; 2], t: [f32; 2]| {
        native_add_solid_triangle_pixels(out, metrics, p, q, r, color);
        native_add_solid_triangle_pixels(out, metrics, p, r, t, color);
    };
    if corner <= 0.0 {
        let steps = arc_steps(sweep, outer, metrics);
        let at = |radius: f64, i: usize| {
            let side = side(radius);
            at(
                radius,
                side + (sweep - 2.0 * side) * i as f64 / steps as f64,
            )
        };
        for i in 0..steps {
            quad(
                at(inner, i),
                at(outer, i),
                at(outer, i + 1),
                at(inner, i + 1),
            );
        }
        return;
    }
    // The radii at which the rounded ends have their corners.
    let mut radii = vec![inner];
    for i in 1..=8 {
        radii.push(inner + corner * (1.0 - (i as f64 / 8.0 * FRAC_PI_2).cos()));
    }
    for i in 0..8 {
        radii.push(outer - corner + corner * (i as f64 / 8.0 * FRAC_PI_2).sin());
    }
    radii.push(outer);
    radii.dedup_by(|b, a| *b - *a < 1e-10);
    let inset = |radius: f64| side(radius) + end_inset(radius, inner, outer, corner);
    // Behind this angle both edges are plain. The roundings of a short arc meet in its middle.
    let cap = inset(inner).max(inset(outer)).min(sweep * 0.5);
    for pair in radii.windows(2) {
        let [a, b] = [pair[0], pair[1]];
        let [near_a, near_b] = [a, b].map(|radius| inset(radius).min(cap));
        quad(at(a, near_a), at(b, near_b), at(b, cap), at(a, cap));
        let [far_a, far_b] = [near_a, near_b].map(|angle| sweep - angle);
        let end = sweep - cap;
        quad(at(a, end), at(b, end), at(b, far_b), at(a, far_a));
    }
    let plain = sweep - 2.0 * cap;
    if plain <= 0.0 {
        return;
    }
    // The first and the last step share all corners of the ends, so that no gap can open.
    let steps = arc_steps(plain, outer, metrics).max(2);
    let angle = |i: usize| cap + plain * i as f64 / steps as f64;
    for i in 1..steps - 1 {
        let [t0, t1] = [angle(i), angle(i + 1)];
        quad(at(inner, t0), at(outer, t0), at(outer, t1), at(inner, t1));
    }
    for (edge, next) in [(cap, angle(1)), (sweep - cap, angle(steps - 1))] {
        let tip = at(outer, next);
        for pair in radii.windows(2) {
            let [a, b] = [pair[0], pair[1]].map(|radius| at(radius, edge));
            native_add_solid_triangle_pixels(out, metrics, a, b, tip, color);
        }
        native_add_solid_triangle_pixels(
            out,
            metrics,
            at(inner, edge),
            tip,
            at(inner, next),
            color,
        );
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
        for (row, (inner, outer)) in
            radial_rings(data, radius, f64::from(metrics.device_pixel_ratio))
        {
            let track = data
                .options
                .track_color
                .unwrap_or(layout.theme.grid_color());
            let corner = f64::from(s.corner_radius);
            arc(
                out, metrics, center, inner, outer, start, sweep, corner, 0.0, track,
            );
            let mut color = data.options.slice_color(&layout.theme, row.x as usize);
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
                0.0,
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
        // Closer spokes would only fill the circle.
        let spacing = TAU * outer * f64::from(metrics.device_pixel_ratio) / n as f64;
        let every = ((3.0 / spacing).ceil() as usize).max(1);
        for i in (0..n).step_by(every) {
            line(
                out,
                metrics,
                center,
                point(center, outer, start + TAU * i as f64 / n as f64),
                width,
                color,
            );
        }
        let round = arc_steps(TAU, outer, metrics).max(12);
        let segments = if shape == "circle" {
            round
        } else {
            // With so many sides a polygon is as good as a circle.
            n.min(round)
        };
        for level in 1..=levels {
            let r = outer * level as f64 / levels as f64;
            grid_ring(out, metrics, center, r, start, segments, width, color);
        }
    }
    let fill = native_series_fill_color(&layout.theme, s, index, 1.0);
    let stroke = native_series_stroke_color(&layout.theme, s, index, 1.0);
    // Fill first, then the complete joined outline, then unobscured vertex markers.
    // Dictionary slots preserve missing-category gaps regardless of source order.
    let pixel_angle = round_detail::pixel_angle(outer, f64::from(metrics.device_pixel_ratio));
    let points: Vec<_> = round_detail::radar_corners(&data.rows, n, pixel_angle)
        .into_iter()
        .map(|row| Some(polar_anchor(layout, s, data, pane, row?)))
        .collect();
    let n = points.len();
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
) {
    let radius = data.options.marker_radius.unwrap_or(3.0) as f32 * metrics.device_pixel_ratio;
    if radius <= 0.0 {
        return;
    }
    let mut color = s
        .color_override
        .or(s.color)
        .unwrap_or_else(|| layout.theme.palette_color(s.palette_index));
    color[3] *= s.opacity.unwrap_or(1.0);
    let outer = frame(pane).1 * data.options.outer_radius.unwrap_or(0.8);
    let pixel_angle = round_detail::pixel_angle(outer, f64::from(metrics.device_pixel_ratio));
    let corners = round_detail::radar_corners(&data.rows, data.category_count, pixel_angle);
    for row in corners.into_iter().flatten() {
        let center = pixel(polar_anchor(layout, s, data, pane, row), metrics);
        markers.push(MarkerInstance {
            center: native_pixel_to_clip(center, metrics),
            radius,
            shape: 0.0,
            color,
            stroke_color: color,
            stroke_width: 0.0,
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
        let width = polar_bar_width(s, &data.options).max(round_detail::pixel_angle(radius, 1.0));
        let reader = MarkReader::new(data.columns.as_ref()?);
        let base = radius_fraction(layout, s, data.options.baseline.unwrap_or(0.0));
        // The last one covers the others. A bar is drawn at least a pixel wide.
        let hit = reader.shown_bars()?.rows().rev().find(|index| {
            let Some([x, y]) = reader.place(*index) else {
                return false;
            };
            let turns = (angle - angular_position(&data.options, x) + width * 0.5) / TAU;
            (turns - turns.floor()) * TAU < width && {
                let end = radius_fraction(layout, s, y);
                r >= base.min(end) && r < base.max(end)
            }
        })?;
        let row = &reader.row(hit)?;
        return Some(native_extended_point(layout, s, data, row, 0.0));
    }
    if s.mark == MarkKind::Radar {
        let (center, _) = frame(pane);
        let start = data.options.start_angle.unwrap_or(-FRAC_PI_2);
        let (dx, dy) = (x - center[0], y - center[1]);
        let from_center = dx.hypot(dy);
        let count = data.category_count as f64;
        let category = (dy.atan2(dx) - start).rem_euclid(TAU) / TAU * count;
        for tolerance in native_search_steps(data.rows.len(), tolerance) {
            // The corners within the tolerance lie in these directions.
            let reach = if tolerance < from_center {
                (tolerance / from_center).asin() / TAU * count + 1e-6
            } else {
                count
            };
            let nearest = [-count, 0.0, count]
                .into_iter()
                .flat_map(|turn| {
                    let place = |category: f64| {
                        let x = |row: &usize| data.rows[*row].x;
                        data.order.partition_point(|row| x(row) < category + turn)
                    };
                    &data.order[place(category - reach)..place(category + reach)]
                })
                .filter_map(|position| {
                    let p = polar_anchor(layout, s, data, pane, &data.rows[*position]);
                    let distance = (x - p[0]).hypot(y - p[1]);
                    (distance <= tolerance).then_some((distance, *position))
                })
                .min_by(|a, b| a.0.total_cmp(&b.0).then(a.1.cmp(&b.1)));
            if let Some((distance, position)) = nearest {
                let row = &data.rows[position];
                return Some(native_extended_point(layout, s, data, row, distance));
            }
        }
        return None;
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
        corner_radius(a, b, sweep, f64::from(s.corner_radius))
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
fn polar_bar_width(s: &NativePreparedSeries, o: &NativeMarkOptions) -> f64 {
    o.angular_width
        .map(|v| v * unit(o))
        .unwrap_or(TAU / s.length.max(1) as f64)
}
/// The same in turns, if it does not depend on how many bars there are.
pub(super) fn polar_bar_turns(o: &NativeMarkOptions) -> Option<f64> {
    o.angular_width.map(|width| width * unit(o) / TAU)
}
/// After how many turns a bar starts. Without a width it starts in its middle.
pub(super) fn bar_start(o: &NativeMarkOptions, turns: Option<f64>, x: f64) -> f64 {
    angular_position(o, x) / TAU - turns.unwrap_or(0.0) * 0.5
}
pub(super) fn polar_bar_geometry(
    layout: &NativePreparedLayout,
    s: &NativePreparedSeries,
    data: &NativeMarkSeriesData,
    row: &NativeMarkRow,
) -> (f64, f64, f64, f64) {
    let width = polar_bar_width(s, &data.options);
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
/// So many bars on top of each other hide what is below them.
fn layers(layout: &NativePreparedLayout, s: &NativePreparedSeries, o: &NativeMarkOptions) -> usize {
    let alpha = if let Some(scale) = &o.color_scale {
        let colors = scale.colors.iter().map(|color| color[3]);
        let fill = o.fill.and_then(|fill| fill.opacity).unwrap_or(1.0);
        colors.fold(1.0, f32::min) * fill
    } else {
        let color = s
            .fill_color
            .unwrap_or(layout.theme.palette_color(s.palette_index));
        color[3].min(s.color_override.map_or(1.0, |color| color[3]))
    };
    shown_bars::covering_layers(alpha * s.opacity.unwrap_or(1.0))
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
            let r = radius * level as f64 / levels as f64;
            let segments = arc_steps(TAU, r, metrics).max(3);
            grid_ring(out, metrics, center, r, 0.0, segments, width, color);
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
        let mut fill = sector.fill.and_then(|v| v.color).unwrap_or_else(|| {
            s.color
                .unwrap_or(layout.theme.palette_color(s.palette_index))
        });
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
            0.0,
            fill,
        );
        if let Some(stroke) = sector.stroke {
            let mut color = stroke.color.unwrap_or_else(|| {
                s.color
                    .unwrap_or(layout.theme.palette_color(s.palette_index))
            });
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
    let sweep = polar_bar_width(s, o);
    let pixel_angle = round_detail::pixel_angle(radius, f64::from(metrics.device_pixel_ratio));
    let base = radius_fraction(layout, s, o.baseline.unwrap_or(0.0));
    let start = |x: f64| angular_position(o, x) - sweep * 0.5;
    let Some(columns) = &data.columns else {
        return;
    };
    let reader = MarkReader::new(columns);
    let Some(shown) = reader.shown_bars() else {
        return;
    };
    let bars = if s.length as f64 * pixel_angle > TAU
        && (sweep < pixel_angle || o.stroke.is_none() || shown.are_left_out())
    {
        let view = BarView {
            angles: [0.0, 1.0].map(|angle| angular_position(o, angle)),
            base: o.baseline.unwrap_or(0.0),
            sweep,
            pixel: pixel_angle,
            layers: layers(layout, s, o),
        };
        shown.in_view(view, |row| reader.place(row), start)
    } else {
        // A thinner bar would disappear wherever it lies between two pixel centers.
        let missing = (pixel_angle - sweep).max(0.0);
        let rows = shown.rows().filter_map(|row| reader.place(row));
        rows.map(|[x, y]| ([x, y], start(x) - missing * 0.5))
            .map(|(row, start)| (row, [start, start + sweep + missing]))
            .collect()
    };
    for ([_, value], [start, end]) in bars {
        let [a, b, sweep] = [base, radius_fraction(layout, s, value), end - start];
        let color = if o.color_scale.is_some() {
            let mut color = scale_color(data, value);
            color[3] *= opacity;
            color
        } else {
            native_series_fill_color(&layout.theme, s, index, 1.0)
        };
        arc(
            out,
            metrics,
            center,
            a.min(b) * radius,
            a.max(b) * radius,
            start,
            sweep,
            0.0,
            0.0,
            color,
        );
        if let Some(stroke) = o.stroke {
            let mut color = stroke.color.unwrap_or_else(|| {
                s.color
                    .unwrap_or(layout.theme.palette_color(s.palette_index))
            });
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
/// A place outside of each corner. Names on top of each other help nobody, so many corners share one.
fn radar_ticks(
    data: &NativeMarkSeriesData,
    pane: &NativePreparedPane,
    wanted: Option<&[f64]>,
) -> Vec<NativeAxisTick> {
    let (center, radius) = frame(pane);
    let radius = radius * data.options.outer_radius.unwrap_or(0.8) + 12.0;
    let start = data.options.start_angle.unwrap_or(-FRAC_PI_2);
    let count = data.category_count;
    let space = TAU * radius / count as f64;
    let every = if space < 24.0 {
        (48.0 / space).ceil() as usize
    } else {
        1
    };
    (0..count / every)
        .map(|place| place * every)
        .filter(|index| wanted.is_none_or(|wanted| wanted.contains(&(*index as f64))))
        .map(|index| {
            let angle = start + TAU * index as f64 / count as f64;
            let [x, y] = point(center, radius, angle);
            NativeAxisTick {
                value: index as f64,
                position: index as f64,
                x,
                y,
                polar: true,
            }
        })
        .collect()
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
/// The ticks of a round pane, which has no lanes beside it: the angles and values of polar bars, and
/// the corners of a radar. Slices and rings have none. `None` for any other pane.
pub(super) fn round_ticks(
    layout: &NativePreparedLayout,
    pane_id: &str,
    axis_id: &str,
) -> Option<Vec<NativeAxisTick>> {
    let s = layout.series.iter().find(|s| {
        s.pane_id == pane_id
            && matches!(
                s.mark,
                MarkKind::Pie | MarkKind::Radar | MarkKind::Radial | MarkKind::PolarBar
            )
    })?;
    let data = super::native_marks::native_mark_series(layout, s)?;
    let pane = layout.panes.iter().find(|p| p.pane_id == pane_id)?;
    if s.mark == MarkKind::Radar && axis_id == s.x_axis_id {
        let wanted = layout
            .scales
            .iter()
            .find(|scale| scale.pane_id == pane_id && scale.axis_id == axis_id)
            .and_then(|scale| scale.tick_values.as_deref());
        return Some(radar_ticks(data, pane, wanted));
    }
    if s.mark != MarkKind::PolarBar {
        return Some(Vec::new());
    }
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
    let steps = arc_steps(sweep, outer, metrics);
    if sweep <= 1e-10 {
        let points = [
            Some(pixel(point(center, inner, start), metrics)),
            Some(pixel(point(center, outer, start), metrics)),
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
            points.push(Some(pixel(
                point(center, radius, start + sweep * t),
                metrics,
            )));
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

    const RED: Color = [1.0, 0.0, 0.0, 1.0];

    /// The triangles in pixels of a canvas with 400 pixels on each side.
    fn triangles(vertices: &[SolidVertex]) -> Vec<[[f64; 2]; 3]> {
        let place = |vertex: &SolidVertex| {
            let [x, y] = vertex.position.map(f64::from);
            [(x + 1.0) * 200.0, (1.0 - y) * 200.0]
        };
        let (corners, _) = vertices.as_chunks::<3>();
        corners
            .iter()
            .map(|triangle| [0, 1, 2].map(|corner| place(&triangle[corner])))
            .collect()
    }

    #[test]
    fn an_arc_covers_each_of_its_places_once_with_few_triangles() {
        let metrics = RenderMetrics::new(400, 400, 1.0);
        let (center, start) = ([200.0, 200.0], 0.7);
        for (inner, sweep, corner, gap, most) in [
            (100.0, 4.0, 0.0, 0.0, 250),
            (100.0, 4.0, 6.0, 0.0, 330),
            (100.0, TAU, 6.0, 0.0, 350),
            // Its roundings take the whole arc.
            (100.0, 0.09, 15.0, 0.0, 70),
            // Slices with a gap beside them, of a donut and of a pie.
            (100.0, 1.2, 0.0, 3.0, 80),
            (100.0, 1.2, 6.0, 3.0, 160),
            (0.0, 0.8, 0.0, 3.0, 50),
            (0.0, 2.5, 6.0, 3.0, 150),
            (0.0, 6.1, 0.0, 3.0, 350),
        ] {
            let outer = inner + 30.0;
            let mut vertices = Vec::new();
            arc(
                &mut vertices,
                metrics,
                center,
                inner,
                outer,
                start,
                sweep,
                corner,
                gap,
                RED,
            );
            let triangles = triangles(&vertices);
            assert!(triangles.len() <= most, "{} triangles", triangles.len());
            let corner = if sweep >= TAU - 1e-10 {
                0.0
            } else {
                corner_radius(inner, outer, sweep, corner)
            };
            let layers = |at: [f64; 2]| {
                let covers = |triangle: &&[[f64; 2]; 3]| {
                    let sides = [0, 1, 2].map(|i| {
                        let ([ax, ay], [bx, by]) = (triangle[i], triangle[(i + 1) % 3]);
                        (bx - ax) * (at[1] - ay) - (by - ay) * (at[0] - ax)
                    });
                    sides.iter().all(|v| *v > 0.0) || sides.iter().all(|v| *v < 0.0)
                };
                triangles.iter().filter(covers).count()
            };
            for radial in 0..60 {
                for along in 0..200 {
                    let radius = inner - 3.13 + f64::from(radial) * 0.6217;
                    // Around the center, the sides of two arcs are not told apart by their angle.
                    if radius < gap + 0.5 {
                        continue;
                    }
                    let angle = (f64::from(along) + 0.37) / 200.0 * TAU;
                    let inset = end_inset(radius, inner, outer, corner) + gap_angle(gap, radius);
                    // How far inside the arc in pixels.
                    let depth = (radius - inner)
                        .min(outer - radius)
                        .min((angle - inset) * radius)
                        .min((sweep - inset - angle) * radius);
                    let expected = if depth > 0.4 {
                        1
                    } else if depth < -0.4 {
                        0
                    } else {
                        continue;
                    };
                    let at = point(center, radius, start + angle);
                    assert_eq!(layers(at), expected, "{sweep} {corner} {radius} {angle}");
                }
            }
        }
    }

    #[test]
    fn closed_radar_stroke_covers_corners_once_and_keeps_the_interior_clear() {
        let mut vertices = Vec::new();
        stroke_polygon(
            &mut vertices,
            RenderMetrics::new(200, 200, 1.0),
            &[[20.0, 20.0], [120.0, 20.0], [120.0, 120.0], [20.0, 120.0]],
            2.0,
            [0.0, 0.0, 1.0, 1.0],
        );
        let coverage = |x: f64, y: f64| {
            vertices
                .as_chunks::<3>()
                .0
                .iter()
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
