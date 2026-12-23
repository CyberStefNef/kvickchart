use crate::lanes::F32x4;

/// Bound vertical interpolation error in device pixels. Unlike perpendicular
/// distance, this bound remains valid under arbitrary horizontal zoom.
/// Endpoints and narrow spikes are kept.
pub(crate) fn simplify_monotonic_line(points: &[[f32; 2]], tolerance: f32) -> Vec<[f32; 2]> {
    let kept = keep_split_points(points.len(), |start, end| {
        farthest_vertically(&points[start..=end], tolerance)
    });
    kept.into_iter().map(|index| points[index]).collect()
}

/// Width of a dense column, in screen pixels at the simplified x scale.
const SCREEN_COLUMN_WIDTH: f32 = 0.125;
/// Samples per column from which reducing columns first is worth the pass.
const DENSE_COLUMN_SAMPLES: f32 = 8.0;

/// Bound the distance between a line with monotonic x and its reduction on a
/// screen that magnifies x by `x_scale`. Returned points are source points.
///
/// Dense runs are first reduced to the first, lowest, highest and last sample
/// of columns no wider than `SCREEN_COLUMN_WIDTH`. Inside a column the reduced
/// path still crosses every y the source reached, so it is at most one column
/// width away. The remaining tolerance goes to Douglas-Peucker.
pub(crate) fn simplify_screen_line(
    points: &[[f32; 2]],
    x_scale: f32,
    tolerance: f32,
) -> Vec<[f32; 2]> {
    let (Some(first), Some(last)) = (points.first(), points.last()) else {
        return Vec::new();
    };
    let columns = (last[0] - first[0]).abs() * x_scale / SCREEN_COLUMN_WIDTH;
    let reduced;
    let (points, tolerance) = if points.len() as f32 > columns * DENSE_COLUMN_SAMPLES
        && tolerance > SCREEN_COLUMN_WIDTH
    {
        reduced = column_extrema(points, SCREEN_COLUMN_WIDTH / x_scale);
        (reduced.as_slice(), tolerance - SCREEN_COLUMN_WIDTH)
    } else {
        (points, tolerance)
    };
    let kept = keep_split_points(points.len(), |start, end| {
        farthest_on_screen(&points[start..=end], x_scale, tolerance)
    });
    kept.into_iter().map(|index| points[index]).collect()
}

/// Columns start at a sample instead of a pixel boundary, so panning cannot
/// change which samples they keep.
fn column_extrema(points: &[[f32; 2]], width: f32) -> Vec<[f32; 2]> {
    let mut output = Vec::new();
    let mut start = 0;
    while start < points.len() {
        let column = &points[start..];
        let (len, low, high) = scan_column(column, width);
        let mut previous = None;
        for index in [0, low.min(high), low.max(high), len - 1] {
            if previous != Some(index) {
                output.push(column[index]);
                previous = Some(index);
            }
        }
        start += len;
    }
    output
}

/// Length of the leading column, and the offsets of its lowest and highest
/// sample. Out of line for the same reason as `farthest_inner_point`'s callers.
#[inline(never)]
fn scan_column(points: &[[f32; 2]], width: f32) -> (usize, usize, usize) {
    let [first_x, first_y] = points[0];
    let (mut low, mut high) = (0, 0);
    let (mut low_y, mut high_y) = (first_y, first_y);
    for (index, &[x, y]) in points.iter().enumerate().skip(1) {
        if (x - first_x).abs() >= width {
            return (index, low, high);
        }
        if y < low_y {
            (low, low_y) = (index, y);
        }
        if y > high_y {
            (high, high_y) = (index, y);
        }
    }
    (points.len(), low, high)
}

/// Retain source indices bounding both edges of a monotonic filled band. A
/// segment's endpoint slope must stay inside every preceding point's vertical
/// error corridor. Horizontal zoom cannot change that error. The scan is linear
/// even for noisy bands, and coincident timestamps remain explicit.
pub(crate) fn simplify_monotonic_band(points: &[[f32; 3]], tolerance: f64) -> Vec<usize> {
    if points.len() <= 2 {
        return (0..points.len()).collect();
    }
    let mut kept = vec![0];
    let mut start = 0;
    let mut lower = [f64::NEG_INFINITY; 2];
    let mut upper = [f64::INFINITY; 2];
    for index in 1..points.len() {
        let mut dx = f64::from(points[index][0]) - f64::from(points[start][0]);
        let outside = points[index][0] == points[index - 1][0]
            || dx == 0.0
            || (0..2).any(|edge| {
                let slope =
                    (f64::from(points[index][edge + 1]) - f64::from(points[start][edge + 1])) / dx;
                slope < lower[edge] || slope > upper[edge]
            });
        if outside {
            if index - 1 > start {
                kept.push(index - 1);
            }
            start = index - 1;
            lower = [f64::NEG_INFINITY; 2];
            upper = [f64::INFINITY; 2];
            dx = f64::from(points[index][0]) - f64::from(points[start][0]);
            if dx == 0.0 {
                kept.push(index);
                start = index;
                continue;
            }
        }
        for edge in 0..2 {
            let dy = f64::from(points[index][edge + 1]) - f64::from(points[start][edge + 1]);
            let a = (dy - tolerance) / dx;
            let b = (dy + tolerance) / dx;
            lower[edge] = lower[edge].max(a.min(b));
            upper[edge] = upper[edge].min(a.max(b));
        }
    }
    if kept.last().copied() != Some(points.len() - 1) {
        kept.push(points.len() - 1);
    }
    kept
}

/// Iterative Douglas-Peucker. `farthest` returns the offset from `start` of the
/// point to split at, or None when the segment is close enough.
fn keep_split_points(len: usize, farthest: impl Fn(usize, usize) -> Option<usize>) -> Vec<usize> {
    if len <= 2 {
        return (0..len).collect();
    }
    let last = len - 1;
    let mut keep = vec![false; len];
    keep[0] = true;
    let mut pending = Vec::new();
    // Fixed-size runs bound adversarial quadratic work. Boundary vertices
    // remain exact.
    for start in (0..last).step_by(256) {
        let end = (start + 256).min(last);
        keep[end] = true;
        pending.push((start, end));
        while let Some((start, end)) = pending.pop() {
            if end <= start + 1 {
                continue;
            }
            if let Some(offset) = farthest(start, end) {
                keep[start + offset] = true;
                pending.push((start, start + offset));
                pending.push((start + offset, end));
            }
        }
    }
    keep.iter()
        .enumerate()
        .filter_map(|(index, &keep)| keep.then_some(index))
        .collect()
}

/// Offset of the point with the largest vertical distance above `tolerance`
/// from the line between the ends of `run`.
#[inline(never)]
fn farthest_vertically(run: &[[f32; 2]], tolerance: f32) -> Option<usize> {
    let [a, .., b] = run else { return None };
    let dx = b[0] - a[0];
    if dx == 0.0 {
        return farthest_on_screen(run, 1.0, tolerance);
    }
    let (ax, ay) = (F32x4::splat(a[0]), F32x4::splat(a[1]));
    let slope = F32x4::splat((b[1] - a[1]) / dx);
    farthest_inner_point(run, tolerance, |x, y| {
        let error = (y - ay) - (x - ax) * slope;
        error * error
    })
}

/// Offset of the point farthest above `tolerance` from the segment between the
/// ends of `run`, with x magnified by `x_scale`.
#[inline(never)]
fn farthest_on_screen(run: &[[f32; 2]], x_scale: f32, tolerance: f32) -> Option<usize> {
    let [a, .., b] = run else { return None };
    let dx = (b[0] - a[0]) * x_scale;
    let dy = b[1] - a[1];
    let length = dx * dx + dy * dy;
    let inverse = F32x4::splat(if length == 0.0 { 0.0 } else { 1.0 / length });
    let (ax, ay) = (F32x4::splat(a[0]), F32x4::splat(a[1]));
    let (dx, dy) = (F32x4::splat(dx), F32x4::splat(dy));
    let x_scale = F32x4::splat(x_scale);
    farthest_inner_point(run, tolerance, |x, y| {
        let px = (x - ax) * x_scale;
        let py = y - ay;
        let along = ((px * dx + py * dy) * inverse).clamp_unit();
        let (ex, ey) = (px - along * dx, py - along * dy);
        ex * ex + ey * ey
    })
}

/// Almost all preparation time of long noisy lines is spent in this scan. Its
/// callers stay out of line: V8 replaces its baseline WASM code between calls,
/// so a scan inlined into a function that runs once would never be optimized.
#[inline(always)]
fn farthest_inner_point(
    run: &[[f32; 2]],
    tolerance: f32,
    squared_distance: impl Fn(F32x4, F32x4) -> F32x4,
) -> Option<usize> {
    let (chunks, rest) = run[1..run.len() - 1].as_chunks::<4>();
    let mut best = F32x4::splat(tolerance * tolerance);
    let mut best_chunk = F32x4::splat(-1.0);
    let mut chunk = 0.0;
    for points in chunks {
        let [x, y] = F32x4::unzip(points);
        let distance = squared_distance(x, y);
        let farther = distance.greater(best);
        best = distance.select(best, farther);
        // Runs hold at most 257 points, so f32 counts chunks exactly.
        best_chunk = F32x4::splat(chunk).select(best_chunk, farther);
        chunk += 1.0;
    }
    let mut max_distance = tolerance * tolerance;
    let mut split = None;
    let lanes = best.to_array().into_iter().zip(best_chunk.to_array());
    for (lane, (distance, chunk)) in lanes.enumerate() {
        if distance > max_distance {
            max_distance = distance;
            split = Some(1 + chunk as usize * 4 + lane);
        }
    }
    for (index, point) in rest.iter().enumerate() {
        let [distance, ..] =
            squared_distance(F32x4::splat(point[0]), F32x4::splat(point[1])).to_array();
        if distance > max_distance {
            max_distance = distance;
            split = Some(1 + chunks.len() * 4 + index);
        }
    }
    split
}

#[cfg(test)]
fn segment_distance_squared(point: [f32; 2], a: [f32; 2], b: [f32; 2]) -> f64 {
    let dx = f64::from(b[0]) - f64::from(a[0]);
    let dy = f64::from(b[1]) - f64::from(a[1]);
    let px = f64::from(point[0]) - f64::from(a[0]);
    let py = f64::from(point[1]) - f64::from(a[1]);
    let length = dx * dx + dy * dy;
    let t = if length == 0.0 {
        0.0
    } else {
        ((px * dx + py * dy) / length).clamp(0.0, 1.0)
    };
    (px - t * dx).powi(2) + (py - t * dy).powi(2)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn filled_band_bounds_both_edges_under_horizontal_zoom() {
        for direction in [-1.0, 1.0] {
            let source: Vec<_> = (0..4097)
                .map(|i| {
                    [
                        direction * i as f32 / 64.0,
                        (i as f32 * 0.013).sin() * 100.0 + if i % 173 == 0 { 20.0 } else { 0.0 },
                        (i as f32 * 0.037).cos() * 40.0 + if i % 191 == 0 { -50.0 } else { 0.0 },
                    ]
                })
                .collect();
            let kept = simplify_monotonic_band(&source, 0.125);
            assert_eq!(kept.first(), Some(&0));
            assert_eq!(kept.last(), Some(&(source.len() - 1)));
            assert!(kept.len() < source.len());
            for zoom in [1.0, 64.0, 4096.0] {
                let scaled: Vec<_> = source.iter().map(|p| [p[0] * zoom, p[1], p[2]]).collect();
                assert_eq!(simplify_monotonic_band(&scaled, 0.125), kept);
                for pair in kept.windows(2) {
                    let a = scaled[pair[0]];
                    let b = scaled[pair[1]];
                    for p in &scaled[pair[0]..=pair[1]] {
                        let t = (f64::from(p[0]) - f64::from(a[0]))
                            / (f64::from(b[0]) - f64::from(a[0]));
                        for edge in 1..3 {
                            let expected =
                                f64::from(a[edge]) + t * (f64::from(b[edge]) - f64::from(a[edge]));
                            assert!((f64::from(p[edge]) - expected).abs() <= 0.12501);
                        }
                    }
                }
            }
        }
        let vertical = [
            [0.0, 0.0, 0.0],
            [0.0, 100.0, -20.0],
            [0.0, -100.0, 70.0],
            [1.0, 0.0, 0.0],
        ];
        assert_eq!(simplify_monotonic_band(&vertical, 0.125), vec![0, 1, 2, 3]);
        let coincident = [
            [0.0, 0.0, 0.0],
            [1.0, 1.0, 1.0],
            [1.0, 1.05, 1.05],
            [2.0, 2.0, 2.0],
        ];
        assert_eq!(
            simplify_monotonic_band(&coincident, 0.125),
            vec![0, 1, 2, 3]
        );
    }
    #[test]
    fn simplification_bounds_every_source_point_and_preserves_endpoints() {
        for direction in [-1.0, 1.0] {
            let source: Vec<_> = (0..10000)
                .map(|i| {
                    [
                        direction * i as f32 * 0.125,
                        ((i as f32 * 0.13).sin() * 70.0) + if i % 137 == 0 { 30.0 } else { 0.0 },
                    ]
                })
                .collect();
            let reduced = simplify_monotonic_line(&source, 0.125);
            assert_eq!(reduced.first(), source.first());
            assert_eq!(reduced.last(), source.last());
            assert!(reduced.len() < source.len());
            let mut segment = 0;
            for p in &source {
                while segment + 2 < reduced.len()
                    && direction * p[0] > direction * reduced[segment + 1][0]
                {
                    segment += 1;
                }
                let a = reduced[segment];
                let b = reduced[segment + 1];
                assert!(segment_distance_squared(*p, a, b) <= 0.12501_f64.powi(2));
            }
        }
    }
    fn distance_to_path(point: [f32; 2], path: &[[f32; 2]]) -> f64 {
        path.windows(2)
            .map(|pair| segment_distance_squared(point, pair[0], pair[1]))
            .fold(f64::INFINITY, f64::min)
            .sqrt()
    }
    #[test]
    fn screen_levels_stay_within_tolerance_of_the_source_in_both_directions() {
        let mut state = 7_u32;
        let mut noise = || {
            state = state.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
            f64::from(state) / f64::from(u32::MAX) - 0.5
        };
        // Samples per pixel from sparse to far beyond one per 0.125 px column.
        for density in [2.0, 20.0, 400.0_f64] {
            for direction in [-1.0, 1.0_f32] {
                let source: Vec<_> = (0..1000)
                    .map(|i| {
                        let x = f64::from(i) / density;
                        let spike = if i % 397 == 0 { 80.0 } else { 0.0 };
                        let y = (x * 0.4).sin() * 30.0 + noise() * 12.0 + spike;
                        [direction * x as f32, y as f32]
                    })
                    .collect();
                for x_scale in [1.0, 1.5, 16.0_f32] {
                    let reduced = simplify_screen_line(&source, x_scale, 0.375);
                    assert_eq!(reduced.first(), source.first());
                    assert_eq!(reduced.last(), source.last());
                    if density > 100.0 && x_scale == 1.0 {
                        assert!(reduced.len() < source.len() / 10, "{}", reduced.len());
                    }
                    let screen = |points: &[[f32; 2]]| -> Vec<_> {
                        points.iter().map(|p| [p[0] * x_scale, p[1]]).collect()
                    };
                    let (source, reduced) = (screen(&source), screen(&reduced));
                    for (points, path) in [(&source, &reduced), (&reduced, &source)] {
                        for pair in points.windows(2) {
                            for t in [0.0, 0.5] {
                                let point =
                                    [0, 1].map(|k| pair[0][k] + t * (pair[1][k] - pair[0][k]));
                                let distance = distance_to_path(point, path);
                                assert!(distance <= 0.3751, "{density} {x_scale}: {distance}");
                            }
                        }
                    }
                }
            }
        }
    }
    #[test]
    fn every_position_in_a_run_can_hold_the_spike() {
        for len in 3..15 {
            for spike in 1..len - 1 {
                let run: Vec<_> = (0..len)
                    .map(|i| [i as f32, if i == spike { 9.0 } else { 0.0 }])
                    .collect();
                assert_eq!(farthest_vertically(&run, 0.125), Some(spike));
                assert_eq!(farthest_on_screen(&run, 2.0, 0.375), Some(spike));
                assert_eq!(farthest_vertically(&run, 9.5), None);
                assert_eq!(farthest_on_screen(&run, 2.0, 9.5), None);
            }
        }
    }
    #[test]
    fn panning_does_not_rebucket_vertices() {
        let source: Vec<_> = (0..1000)
            .map(|i| [i as f32 * 0.125, ((i % 37) * (i % 13)) as f32 * 0.125])
            .collect();
        let translated: Vec<_> = source
            .iter()
            .map(|p| [p[0] + 17.375, p[1] - 12.25])
            .collect();
        let expected: Vec<_> = simplify_monotonic_line(&source, 0.125)
            .iter()
            .map(|p| [p[0] + 17.375, p[1] - 12.25])
            .collect();
        assert_eq!(simplify_monotonic_line(&translated, 0.125), expected);
    }
    #[test]
    fn horizontal_zoom_cannot_amplify_reduction_error() {
        for direction in [-1.0, 1.0] {
            let source: Vec<_> = (0..4097)
                .map(|i| {
                    [
                        direction * i as f32 / 64.0,
                        (i as f32 * 0.013).sin() * 100.0 + if i % 173 == 0 { 20.0 } else { 0.0 },
                    ]
                })
                .collect();
            let reduced = simplify_monotonic_line(&source, 0.125);
            for zoom in [1.0, 64.0, 4096.0] {
                let scaled: Vec<_> = source.iter().map(|p| [p[0] * zoom, p[1]]).collect();
                let expected: Vec<_> = reduced.iter().map(|p| [p[0] * zoom, p[1]]).collect();
                assert_eq!(simplify_monotonic_line(&scaled, 0.125), expected);
                let mut segment = 0;
                for p in &scaled {
                    while segment + 2 < expected.len()
                        && direction * p[0] > direction * expected[segment + 1][0]
                    {
                        segment += 1;
                    }
                    let a = expected[segment];
                    let b = expected[segment + 1];
                    let t =
                        (f64::from(p[0]) - f64::from(a[0])) / (f64::from(b[0]) - f64::from(a[0]));
                    let y = f64::from(a[1]) + t * (f64::from(b[1]) - f64::from(a[1]));
                    assert!((f64::from(p[1]) - y).abs() <= 0.12501);
                }
            }
        }
    }
    #[test]
    fn vertical_spikes_and_degenerate_runs_stay_explicit() {
        assert!(simplify_monotonic_line(&[], 0.125).is_empty());
        assert_eq!(
            simplify_monotonic_line(&[[1.0, 2.0]], 0.125),
            vec![[1.0, 2.0]]
        );
        let points = [
            [0.0, 0.0],
            [1.0, 0.0],
            [1.0, 100.0],
            [1.0, -100.0],
            [2.0, 0.0],
        ];
        assert_eq!(simplify_monotonic_line(&points, 0.125), points);
    }
}
