/// Bound vertical interpolation error in device pixels. Unlike perpendicular
/// distance, this bound remains valid under arbitrary horizontal zoom.
/// Iterative Douglas-Peucker keeps endpoints and narrow spikes, and uses an
/// explicit stack so very long runs cannot overflow the WASM call stack.
pub(crate) fn simplify_monotonic_line(points: &[[f32; 2]], tolerance: f64) -> Vec<[f32; 2]> {
    simplify_line(points, tolerance, true)
}
pub(crate) fn simplify_screen_line(points: &[[f32; 2]], tolerance: f64) -> Vec<[f32; 2]> {
    simplify_line(points, tolerance, false)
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
#[allow(
    clippy::needless_range_loop,
    reason = "Split indices are retained for the simplification stack"
)]
fn simplify_line(points: &[[f32; 2]], tolerance: f64, vertical_error: bool) -> Vec<[f32; 2]> {
    if points.len() <= 2 {
        return points.to_vec();
    }
    let mut keep = vec![false; points.len()];
    keep[0] = true;
    keep[points.len() - 1] = true;
    // Fixed-size runs bound adversarial quadratic work and keep refinement
    // cooperative even for noisy traces. Boundary vertices remain exact.
    let mut pending = Vec::new();
    for start in (0..points.len() - 1).step_by(256) {
        let end = (start + 256).min(points.len() - 1);
        keep[start] = true;
        keep[end] = true;
        pending.push((start, end));
    }
    while let Some((start, end)) = pending.pop() {
        let a = points[start];
        let b = points[end];
        let dx = f64::from(b[0]) - f64::from(a[0]);
        let dy = f64::from(b[1]) - f64::from(a[1]);
        let length = dx * dx + dy * dy;
        let normalization = if !vertical_error || dx == 0.0 {
            if length == 0.0 { 1.0 } else { length }
        } else {
            dx * dx
        };
        let mut max_distance = tolerance * tolerance * normalization;
        let mut split = None;
        for index in start + 1..end {
            let px = f64::from(points[index][0]) - f64::from(a[0]);
            let py = f64::from(points[index][1]) - f64::from(a[1]);
            let dot = px * dx + py * dy;
            // Compare squared distances multiplied by the segment length;
            // avoid a division and clamping for every point in every pass.
            let distance = if vertical_error && dx != 0.0 {
                let cross = px * dy - py * dx;
                cross * cross
            } else if dot <= 0.0 {
                (px * px + py * py) * normalization
            } else if dot >= length {
                ((px - dx) * (px - dx) + (py - dy) * (py - dy)) * normalization
            } else {
                let cross = px * dy - py * dx;
                cross * cross
            };
            if distance > max_distance {
                max_distance = distance;
                split = Some(index);
            }
        }
        if let Some(index) = split {
            keep[index] = true;
            if index > start + 1 {
                pending.push((start, index));
            }
            if end > index + 1 {
                pending.push((index, end));
            }
        }
    }
    points
        .iter()
        .zip(keep)
        .filter_map(|(&point, keep)| keep.then_some(point))
        .collect()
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
