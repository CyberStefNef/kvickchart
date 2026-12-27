//! Smooth curves through the points of a line or an area. Between two points a curve never leaves
//! the range of their values, so it shows no peak that the data does not have.

/// Longer series are drawn with straight lines. With so many points nobody sees a difference, and
/// their geometry can stay on the GPU.
pub(super) const MOST_ROWS: usize = 1 << 14;

/// How far the straight pieces of a curve may lie from it, in device pixels.
const TOLERANCE: f64 = 0.1;

/// A cubic between two points.
#[derive(Clone, Copy, Debug)]
pub(super) struct Piece {
    from: [f64; 2],
    to: [f64; 2],
    slopes: [f64; 2],
}

/// The slope at a point between two others after Steffen (1990), which keeps a curve monotonic.
fn inner_slope(before: [f64; 2], at: [f64; 2], after: [f64; 2]) -> Option<f64> {
    let [left, right] = [at[0] - before[0], after[0] - at[0]];
    if left == 0.0 || right == 0.0 {
        return None;
    }
    let [rise, next] = [(at[1] - before[1]) / left, (after[1] - at[1]) / right];
    if rise * next <= 0.0 {
        return Some(0.0);
    }
    let mean = (rise * right + next * left) / (left + right);
    let size = rise.abs().min(next.abs()).min(0.5 * mean.abs());
    Some(2.0 * size * rise.signum())
}

impl Piece {
    /// The curve between two points, which also depends on the ones around them.
    pub(super) fn new(
        before: Option<[f64; 2]>,
        from: [f64; 2],
        to: [f64; 2],
        after: Option<[f64; 2]>,
    ) -> Self {
        let width = to[0] - from[0];
        let straight = if width == 0.0 {
            0.0
        } else {
            (to[1] - from[1]) / width
        };
        let start = before.and_then(|before| inner_slope(before, from, to));
        let end = after.and_then(|after| inner_slope(from, to, after));
        let outer = |inner: f64| (3.0 * straight - inner) * 0.5;
        let slopes = match (start, end) {
            (Some(start), Some(end)) => [start, end],
            (Some(start), None) => [start, outer(start)],
            (None, Some(end)) => [outer(end), end],
            (None, None) => [straight; 2],
        };
        Self { from, to, slopes }
    }

    /// The value at a share of the way from the first to the second point.
    pub(super) fn at(&self, share: f64) -> f64 {
        let width = self.to[0] - self.from[0];
        let [start, end] = self.slopes.map(|slope| slope * width);
        let rest = 1.0 - share;
        let straight = self.from[1] * rest + self.to[1] * share;
        let height = self.to[1] - self.from[1];
        straight + share * rest * ((start - height) * rest + (height - end) * share)
    }

    /// The largest second derivative by that share.
    fn bend(&self) -> f64 {
        let width = self.to[0] - self.from[0];
        let [start, end] = self.slopes.map(|slope| slope * width);
        let height = self.to[1] - self.from[1];
        let first = 6.0 * height - 4.0 * start - 2.0 * end;
        let last = -6.0 * height + 2.0 * start + 4.0 * end;
        first.abs().max(last.abs())
    }
}

/// Appends the visible part of a curve as straight pieces. Each point has an x and two values, and
/// `view` is where the visible part starts and ends. All of them are in device pixels.
pub(super) fn append_curve(output: &mut Vec<[f64; 3]>, points: &[[f64; 3]], view: [f64; 2]) {
    if let &[point] = points {
        output.push(point);
        return;
    }
    let channel = |index: usize, value: usize| points.get(index).map(|p| [p[0], p[value]]);
    let mut last = None;
    for index in 0..points.len().saturating_sub(1) {
        let [from, to] = [points[index], points[index + 1]];
        let width = to[0] - from[0];
        if from[0].max(to[0]) < view[0] || from[0].min(to[0]) > view[1] {
            continue;
        }
        if last != Some(index) {
            last = None;
        }
        let [mut start, mut end] = [0.0, 1.0];
        let mut steps = 1;
        let pieces = [1, 2].map(|value| {
            let before = index.checked_sub(1).and_then(|index| channel(index, value));
            let [from, to] = [from, to].map(|point| [point[0], point[value]]);
            Piece::new(before, from, to, channel(index + 2, value))
        });
        if width != 0.0 {
            let [a, b] = view.map(|x| ((x - from[0]) / width).clamp(0.0, 1.0));
            [start, end] = [a.min(b), a.max(b)];
            let part = end - start;
            let bend = pieces[0].bend().max(pieces[1].bend());
            let most = (width.abs() * part).ceil().clamp(1.0, 512.0);
            steps = (part * (bend / (8.0 * TOLERANCE)).sqrt())
                .ceil()
                .clamp(1.0, most) as usize;
        }
        // The first point is the last one of the piece before.
        for step in usize::from(last.is_some())..=steps {
            let share = start + (end - start) * step as f64 / steps as f64;
            output.push(if share == 0.0 {
                from
            } else if share == 1.0 {
                to
            } else {
                [
                    from[0] + width * share,
                    pieces[0].at(share),
                    pieces[1].at(share),
                ]
            });
        }
        last = Some(index + 1);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_curve_passes_its_points_and_stays_between_them() {
        let values = [3.0, 80.0, 80.0, 20.0, 21.0, 95.0, 0.0];
        let points: Vec<[f64; 3]> = values
            .iter()
            .enumerate()
            .map(|(index, value)| [index as f64 * 40.0, *value, 100.0])
            .collect();
        let mut curve = Vec::new();
        append_curve(&mut curve, &points, [0.0, 240.0]);
        assert!(curve.windows(2).all(|pair| pair[0][0] < pair[1][0]));
        assert!(curve.iter().all(|point| (point[2] - 100.0).abs() < 1e-9));
        for pair in points.windows(2) {
            let within = curve
                .iter()
                .filter(|point| (pair[0][0]..=pair[1][0]).contains(&point[0]));
            let between: Vec<f64> = within.map(|point| point[1]).collect();
            assert_eq!(
                [between[0], between[between.len() - 1]],
                [pair[0][1], pair[1][1]]
            );
            let rises = pair[1][1] >= pair[0][1];
            assert!(between.windows(2).all(|pair| if rises {
                pair[1] >= pair[0] - 1e-9
            } else {
                pair[1] <= pair[0] + 1e-9
            }));
        }
        assert!(curve.len() > 30 && curve.len() < 200, "{}", curve.len());
    }

    #[test]
    fn a_pan_or_a_zoom_does_not_change_a_curve() {
        let piece = |scale: f64, shift: f64| {
            let at = |x: f64, y: f64| [x * scale + shift, y];
            Piece::new(
                Some(at(0.0, 5.0)),
                at(1.0, 9.0),
                at(3.0, 30.0),
                Some(at(4.0, 31.0)),
            )
        };
        for share in [0.1, 0.5, 0.8] {
            assert!((piece(1.0, 0.0).at(share) - piece(250.0, -7.0).at(share)).abs() < 1e-9);
        }
    }

    #[test]
    fn only_the_visible_part_of_a_long_piece_is_divided() {
        let points = [
            [-1e7, 0.0, 0.0],
            [-10.0, 50.0, 0.0],
            [1e7, 400.0, 0.0],
            [2e7, 0.0, 0.0],
        ];
        let mut curve = Vec::new();
        append_curve(&mut curve, &points, [0.0, 800.0]);
        assert_eq!(curve[0][0], 0.0);
        assert!((curve[curve.len() - 1][0] - 800.0).abs() < 1e-3);
        assert!(curve.len() < 600);
    }

    #[test]
    fn two_points_make_a_straight_line_and_equal_places_do_not_divide_by_zero() {
        let piece = Piece::new(None, [0.0, 1.0], [2.0, 5.0], None);
        assert_eq!(piece.at(0.25), 2.0);
        let mut curve = Vec::new();
        append_curve(
            &mut curve,
            &[
                [0.0, 1.0, 0.0],
                [5.0, 2.0, 0.0],
                [5.0, 9.0, 0.0],
                [9.0, 3.0, 0.0],
            ],
            [0.0, 9.0],
        );
        assert!(curve.iter().flatten().all(|value| value.is_finite()));
    }
}
