//! What shows of a round chart when many of its rows share a pixel of the circle.
use super::native_marks::NativeMarkRow;
use std::f64::consts::{PI, TAU};

/// A device pixel at the edge of a circle, as an angle.
pub(super) fn pixel_angle(radius: f64, device_pixel_ratio: f64) -> f64 {
    1.0 / (radius * device_pixel_ratio).max(1.0)
}

/// A row, the start and end of the arc that it fills at the edge of the circle, and the angle that
/// it leaves free there for the gaps beside it.
pub(super) type Arc<'a> = (&'a NativeMarkRow, [f64; 2], f64);

/// How far a slice stays away from the lines to its neighbors. It is the same at every radius, so
/// that a gap does not run out towards the center.
pub(super) fn gap_distance(gap: f64, outer: f64) -> f64 {
    outer * (gap * 0.5).sin()
}

/// The angle of that distance at a radius.
pub(super) fn gap_angle(distance: f64, radius: f64) -> f64 {
    if distance <= 0.0 {
        0.0
    } else {
        (distance / radius).min(1.0).asin()
    }
}

/// The radius at which a slice begins, where its two sides meet.
pub(super) fn slice_tip(distance: f64, sweep: f64) -> f64 {
    if distance <= 0.0 {
        0.0
    } else {
        distance / (sweep.min(PI) * 0.5).sin()
    }
}

/// The angle at the edge of the circle that a slice of a pie leaves free for the gaps beside it.
pub(super) fn slice_gap(pad: Option<f64>, size: f64) -> f64 {
    match pad {
        Some(pad) => pad.min(size),
        // The only slice has no neighbor.
        None if size >= TAU - 1e-9 => 0.0,
        // A thin slice needs its angle, and would begin far from the center.
        None => (size * 0.1).min(0.015),
    }
}

/// The slices of a pie. Neighbors within a pixel become one, in the color of the largest.
pub(super) fn pie_slices(rows: &[NativeMarkRow], pad: Option<f64>, pixel: f64) -> Vec<Arc<'_>> {
    let size = |arc: &[f64; 2]| arc[1] - arc[0];
    let mut slices: Vec<Arc<'_>> = Vec::new();
    // The largest slice of a group of thin ones, if that is what comes last.
    let mut largest: Option<f64> = None;
    for row in rows {
        let [from, to] = [row.values[3], row.values[4]];
        let gap = slice_gap(pad, to - from);
        let arc = [from + gap * 0.5, to - gap * 0.5];
        if gap >= to - from || arc[1] <= arc[0] {
            continue;
        }
        let thin = size(&arc) < pixel;
        if let (true, Some(old), Some(group)) = (thin, largest, slices.last_mut())
            && arc[1] - group.1[0] <= pixel
        {
            group.1[1] = arc[1];
            if size(&arc) > old {
                group.0 = row;
                largest = Some(size(&arc));
            }
            continue;
        }
        largest = thin.then_some(size(&arc));
        slices.push((row, arc, gap));
    }
    slices
}

/// The corners of a radar polygon, one for each category. Where many categories share a pixel of
/// the edge, only the first, the lowest, the highest and the last of them. `None` interrupts the
/// outline where there is no value.
pub(super) fn radar_corners(
    rows: &[NativeMarkRow],
    categories: usize,
    pixel: f64,
) -> Vec<Option<&NativeMarkRow>> {
    let parts = (TAU / pixel).ceil() as usize;
    if categories <= parts * 2 {
        let mut corners = vec![None; categories];
        for row in rows {
            corners[row.x as usize] = Some(row);
        }
        return corners;
    }
    let mut extremes: Vec<Option<[&NativeMarkRow; 4]>> = vec![None; parts];
    for row in rows {
        let part = (row.x * parts as f64 / categories as f64) as usize;
        let Some([first, lowest, highest, last]) = &mut extremes[part.min(parts - 1)] else {
            extremes[part.min(parts - 1)] = Some([row; 4]);
            continue;
        };
        if row.x < first.x {
            *first = row;
        }
        if row.y < lowest.y {
            *lowest = row;
        }
        if row.y > highest.y {
            *highest = row;
        }
        if row.x > last.x {
            *last = row;
        }
    }
    let mut corners = Vec::with_capacity(parts * 4);
    for part in extremes {
        let Some(mut part) = part else {
            corners.push(None);
            continue;
        };
        part.sort_by(|a, b| a.x.total_cmp(&b.x));
        corners.extend(part.into_iter().map(Some));
    }
    corners.dedup_by_key(|corner| corner.map(|row| row.index));
    corners
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::test_numbers::mixed;

    fn row(index: usize, x: f64, y: f64) -> NativeMarkRow {
        NativeMarkRow {
            index,
            x,
            y,
            rect: [x, 0.0, x, y],
            values: [0.0; 5],
        }
    }

    #[test]
    fn slices_within_a_pixel_become_one_in_the_color_of_the_largest() {
        let sizes = [1.0, 0.002, 0.004, 0.001, 2.0, 0.006, 0.006, 1.0];
        let mut angle = 0.0;
        let rows: Vec<_> = sizes
            .iter()
            .enumerate()
            .map(|(index, size)| {
                let mut row = row(index, index as f64, *size);
                row.values[3] = angle;
                angle += size;
                row.values[4] = angle;
                row
            })
            .collect();
        let slices = pie_slices(&rows, Some(0.0), 0.01);
        let shown: Vec<_> = slices.iter().map(|(row, ..)| row.index).collect();
        assert_eq!(shown, [0, 2, 4, 5, 6, 7]);
        // Nothing is missing between them.
        for pair in slices.windows(2) {
            assert_eq!(pair[0].1[1], pair[1].1[0]);
        }
        // Slices smaller than the gap between them have never been drawn.
        assert_eq!(pie_slices(&rows, Some(0.1), 0.01).len(), 3);
    }

    #[test]
    fn the_gap_beside_a_slice_is_as_wide_everywhere() {
        let distance = gap_distance(0.015, 150.0);
        for radius in [20.0, 75.0, 150.0] {
            assert!((radius * gap_angle(distance, radius).sin() - distance).abs() < 1e-12);
        }
        // A slice begins where its sides meet, and never far from the center.
        for size in [0.01, 0.15, 1.0, 3.0, 6.2] {
            let tip = slice_tip(gap_distance(slice_gap(None, size), 150.0), size);
            assert!(tip > 0.0 && tip < 15.1, "{size} {tip}");
        }
        assert_eq!(slice_tip(gap_distance(0.0, 150.0), 1.0), 0.0);
    }

    #[test]
    fn a_dense_radar_polygon_keeps_its_extremes_and_its_gaps() {
        let pixel = TAU / 100.0;
        let mut rows: Vec<_> = (0..100_000)
            .filter(|index| !(50_000..60_000).contains(index))
            .map(|index| row(index, index as f64, mixed(index)))
            .collect();
        // The rows may come in any order.
        rows.sort_by(|a, b| a.y.total_cmp(&b.y));
        let corners = radar_corners(&rows, 100_000, pixel);
        assert!(corners.len() <= 400);
        assert_eq!(corners.iter().filter(|corner| corner.is_none()).count(), 1);
        let shown: Vec<_> = corners.iter().flatten().map(|row| row.x).collect();
        assert!(shown.is_sorted());
        for extreme in [rows.first().unwrap(), rows.last().unwrap()] {
            assert!(shown.contains(&extreme.x));
        }
        // Few corners stay as they are.
        let few = &rows[..150];
        let few: Vec<_> = few
            .iter()
            .zip(0..)
            .map(|(r, x)| row(x, x as f64, r.y))
            .collect();
        assert_eq!(
            radar_corners(&few, 160, pixel).iter().flatten().count(),
            150
        );
    }
}
