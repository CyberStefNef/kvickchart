//! Which bars of a round chart show between those that later ones cover.
use std::f64::consts::TAU;
use std::sync::{Arc, Mutex};

/// So few rows are quick enough to look at all of them.
const FEW_ROWS: usize = 65_536;
/// Finer than the pixels around any chart on a screen.
const MOST_PARTS: f64 = 32_768.0;
/// Even the faintest bars are not looked for below more of them.
const MOST_LAYERS: usize = 256;
const MOST_REACHES: usize = 1 << 21;

/// Into how many parts a circle is cut.
#[derive(Clone, Copy, Debug, PartialEq)]
struct Parts {
    count: usize,
    /// The width of a bar in parts.
    width: f64,
}

/// What lies over each part of a circle while bars are added from the last one, which is on top,
/// to the first one.
struct BarCover {
    parts: Parts,
    base: f64,
    layers: usize,
    /// How far the bars reach that hide what is below them, for both sides of the base in each
    /// part. It takes as many as there are layers. The shortest comes first.
    reaches: Vec<f64>,
}

impl BarCover {
    fn new(parts: Parts, base: f64, layers: usize) -> Self {
        Self {
            parts,
            base,
            layers,
            reaches: vec![0.0; parts.count * 2 * layers],
        }
    }

    /// Adds a bar that starts after so many turns. Whether any of it shows.
    #[inline]
    fn add(&mut self, start: f64, reach: f64) -> bool {
        let Parts { count, width } = self.parts;
        let side = usize::from(reach < self.base);
        let reach = (reach - self.base).abs();
        let from = (start - start.floor()) * count as f64;
        let (touched, filled) = if width < 1.0 {
            // Thin bars fill their part.
            let part = (from + width * 0.5) as usize;
            (part..part + 1, part..part + 1)
        } else {
            // Others only cover the parts that they fill.
            let to = from + width;
            (
                from as usize..to.ceil() as usize,
                from.ceil() as usize..to as usize,
            )
        };
        let layers = self.layers;
        let place = |part: usize| (part % count * 2 + side) * layers;
        if !touched
            .into_iter()
            .any(|part| reach > self.reaches[place(part)])
        {
            return false;
        }
        for part in filled {
            let place = place(part);
            let reaches = &mut self.reaches[place..place + layers];
            if reach > reaches[0] {
                let longer = reaches.partition_point(|other| *other < reach);
                reaches.copy_within(1..longer, 0);
                reaches[longer - 1] = reach;
            }
        }
        true
    }
}

/// So many layers of this opacity hide what is below them.
pub(super) fn covering_layers(opacity: f32) -> usize {
    let through = 1.0 - f64::from(opacity);
    if through <= 0.0 {
        return 1;
    }
    let layers = (1.0_f64 / 512.0).ln() / through.ln();
    (layers.abs().ceil() as usize).clamp(1, MOST_LAYERS)
}

/// The bars of a round chart that later ones do not cover, and the start and end of the arc that
/// each of them fills. `rows` come from the last to the first; all bars start at `base` and are
/// equally wide; `place` tells the start angle of a row and how far out it reaches.
pub(super) fn uncovered_bars<T>(
    rows: impl Iterator<Item = T>,
    place: impl Fn(&T) -> [f64; 2],
    base: f64,
    sweep: f64,
    pixel: f64,
    layers: usize,
) -> Vec<(T, [f64; 2])> {
    let thin = sweep < pixel;
    let part_size = if thin {
        pixel
    } else {
        (sweep / 8.0).max(pixel)
    };
    let count = (TAU / part_size).ceil().max(1.0);
    let part_size = TAU / count;
    let parts = Parts {
        count: count as usize,
        width: sweep / part_size,
    };
    let mut cover = BarCover::new(parts, base, if thin { 1 } else { layers });
    let mut bars = Vec::new();
    for row in rows {
        let [start, reach] = place(&row);
        if !cover.add(start / TAU, reach) {
            continue;
        }
        let arc = if thin {
            let turned = (start / TAU - (start / TAU).floor()) * count;
            let part = (turned + parts.width * 0.5).floor() % count;
            [part, part + 1.0].map(|part| part * part_size)
        } else {
            [start, start + sweep]
        };
        bars.push((row, arc));
    }
    bars.reverse();
    bars
}

/// The bars around a circle that can show.
#[derive(Debug)]
pub(super) struct ShownBars {
    /// Those before `settled` that can show in a chart of any size with any radius axis.
    rows: Arc<Vec<u32>>,
    /// All rows from here on may show.
    settled: usize,
    length: usize,
    parts: Parts,
    layers: usize,
    /// Those that the chart has shown last. Later rows only take some of them away.
    drawn: Mutex<Option<Arc<DrawnBars>>>,
}

/// Where the bars of a round chart lie, and how large it is. The radius axis does not matter.
#[derive(Clone, Copy, Debug, PartialEq)]
pub(super) struct BarView {
    /// Where the angles 0 and 1 lie.
    pub(super) angles: [f64; 2],
    pub(super) base: f64,
    pub(super) sweep: f64,
    /// The angle that a pixel takes at the outside.
    pub(super) pixel: f64,
    pub(super) layers: usize,
}

impl BarView {
    fn is_thin(&self) -> bool {
        self.sweep < self.pixel
    }

    /// Whether the same bars are covered. All thin bars fill their pixel.
    fn covers_like(&self, other: &Self) -> bool {
        let thin = self.is_thin() && other.is_thin();
        *self
            == Self {
                sweep: if thin { self.sweep } else { other.sweep },
                ..*other
            }
    }
}

#[derive(Debug)]
struct DrawnBars {
    view: BarView,
    rows: Vec<u32>,
    /// All rows before this one have been looked at.
    length: usize,
}

/// What `ShownBars` needs to know about a series.
#[derive(Clone, Copy, Debug)]
pub(super) struct BarShape {
    /// In turns, or as wide as it takes to put all rows next to each other.
    pub(super) width: Option<f64>,
    pub(super) base: f64,
    pub(super) layers: usize,
}

impl ShownBars {
    /// `place` tells after how many turns a bar starts, and how far out it reaches. It is not a
    /// number where there is no bar.
    pub(super) fn update(
        previous: Option<&Self>,
        length: usize,
        shape: BarShape,
        place: impl Fn(usize) -> [f64; 2],
    ) -> Self {
        // Without a width the bars are thinner than any part.
        let width = shape.width.unwrap_or(0.0);
        let count = (8.0 / width).clamp(1.0, MOST_PARTS).ceil();
        let parts = Parts {
            count: count as usize,
            width: width * count,
        };
        let layers = if parts.width < 1.0 { 1 } else { shape.layers };
        let layers = layers.min(MOST_REACHES / 2 / parts.count).max(1);
        let previous = previous.filter(|previous| {
            previous.parts == parts && previous.layers == layers && previous.length <= length
        });
        let mut shown = Self {
            rows: previous
                .map(|previous| previous.rows.clone())
                .unwrap_or_default(),
            settled: previous.map_or(0, |previous| previous.settled),
            length,
            parts,
            layers,
            drawn: Mutex::new(previous.and_then(Self::drawn)),
        };
        if length - shown.settled <= shown.rows.len() + FEW_ROWS {
            return shown;
        }
        // What is covered stays covered when more bars follow.
        let mut cover = BarCover::new(parts, shape.base, layers);
        let mut rows = Vec::new();
        for row in shown.rows().rev() {
            let [start, reach] = place(row);
            if start.is_finite() && reach.is_finite() && cover.add(start, reach) {
                rows.push(row as u32);
            }
        }
        rows.reverse();
        rows.shrink_to_fit();
        shown.rows = Arc::new(rows);
        shown.settled = length;
        shown
    }

    pub(super) fn rows(&self) -> impl DoubleEndedIterator<Item = usize> + '_ {
        let settled = self.rows.iter().map(|row| *row as usize);
        settled.chain(self.settled..self.length)
    }

    /// Whether only those are known that can show.
    pub(super) fn are_left_out(&self) -> bool {
        self.settled > 0
    }

    fn drawn(&self) -> Option<Arc<DrawnBars>> {
        self.drawn.lock().ok()?.clone()
    }

    /// The bars that show in this view, and the start and end of the arc that each of them fills.
    /// `place` tells the angle and the value of a row.
    pub(super) fn in_view(
        &self,
        view: BarView,
        place: impl Fn(usize) -> Option<[f64; 2]>,
        start: impl Fn(f64) -> f64,
    ) -> Vec<([f64; 2], [f64; 2])> {
        let drawn = self
            .drawn()
            .filter(|drawn| drawn.view.covers_like(&view) && drawn.length <= self.length);
        let (before, known) = drawn
            .as_ref()
            .map_or((&[][..], 0), |drawn| (&drawn.rows, drawn.length));
        let new = self.rows().rev().take_while(|row| *row >= known);
        let before = before.iter().rev().map(|row| *row as usize);
        let rows = new
            .chain(before)
            .filter_map(|row| Some((row as u32, place(row)?)));
        let bars = uncovered_bars(
            rows,
            |(_, [angle, value])| [start(*angle), *value],
            view.base,
            view.sweep,
            view.pixel,
            view.layers,
        );
        if let Ok(mut drawn) = self.drawn.lock()
            && (known == 0 || known < self.length)
        {
            *drawn = Some(Arc::new(DrawnBars {
                view,
                rows: bars.iter().map(|((row, _), _)| *row).collect(),
                length: self.length,
            }));
        }
        bars.into_iter().map(|((_, bar), arc)| (bar, arc)).collect()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Numbers without a pattern.
    fn mixed(index: usize) -> f64 {
        (index as f64 * 12.9898)
            .sin()
            .mul_add(43758.5453, 0.0)
            .rem_euclid(1.0)
    }

    type Bar = (usize, [f64; 2]);

    /// The bars that lie over an angle and a radius, the last one first.
    fn over(bars: &[(Bar, [f64; 2])], angle: f64, radius: f64) -> impl Iterator<Item = usize> {
        let hit = move |((_, [_, reach]), [start, end]): &&(Bar, [f64; 2])| {
            radius < *reach && (angle - start).rem_euclid(TAU) < end - start
        };
        bars.iter().rev().filter(hit).map(|((row, _), _)| *row)
    }

    fn bars(length: usize) -> Vec<Bar> {
        (0..length)
            .map(|index| (index, [mixed(index) * 20.0 - 10.0, mixed(index + 1)]))
            .collect()
    }

    #[test]
    fn only_bars_that_others_cover_completely_are_left_out() {
        let rows = bars(20_000);
        for (sweep, layers) in [(0.02, 1), (0.3, 1), (TAU, 1), (0.3, 5)] {
            let all: Vec<_> = rows
                .iter()
                .map(|row| (*row, [row.1[0], row.1[0] + sweep]))
                .collect();
            let last_first = rows.iter().rev().copied();
            let bars = uncovered_bars(last_first, |row| row.1, 0.0, sweep, 0.01, layers);
            assert!(bars.len() < rows.len() / 2, "{} at {sweep}", bars.len());
            for index in 0..400 {
                let [angle, radius] = [mixed(index) * TAU, mixed(index + 7)];
                assert!(
                    over(&bars, angle, radius)
                        .take(layers)
                        .eq(over(&all, angle, radius).take(layers))
                );
            }
        }
    }

    #[test]
    fn thin_bars_fill_their_pixel_up_to_the_highest() {
        let rows: Vec<Bar> = (0..50_000)
            .map(|index| {
                let start = index as f64 / 50_000.0 * TAU;
                (index, [start, 0.2 + 0.8 * mixed(index)])
            })
            .collect();
        let sweep = TAU / 50_000.0;
        let last_first = rows.iter().rev().copied();
        let bars = uncovered_bars(last_first, |row| row.1, 0.0, sweep, TAU / 500.0, 1);
        assert!(bars.len() < 500 * 8, "{}", bars.len());
        for part in 0..500 {
            let angle = (part as f64 + 0.5) * TAU / 500.0;
            let highest = rows[part * 100..(part + 1) * 100].iter();
            let highest = highest.map(|row| row.1[1]).fold(0.0, f64::max);
            assert!(over(&bars, angle, highest - 1e-9).next().is_some());
            assert!(over(&bars, angle, highest + 1e-2).next().is_none());
        }
    }

    #[test]
    fn bars_in_both_directions_only_cover_their_own_side() {
        let rows = [(0, [0.0, -5.0]), (1, [0.0, 3.0]), (2, [0.0, 4.0])];
        let bars = uncovered_bars(rows.into_iter().rev(), |row| row.1, 0.0, TAU, 0.01, 1);
        let shown: Vec<_> = bars.iter().map(|((row, _), _)| *row).collect();
        assert_eq!(shown, [0, 2]);
    }

    #[test]
    fn appended_bars_leave_the_same_ones_as_all_at_once() {
        let place = |row: usize| {
            if row.is_multiple_of(1_000) {
                return [f64::NAN; 2];
            }
            [mixed(row) * 9.0 - 3.0, mixed(row + 1) * 2.0 - 1.0]
        };
        for (width, layers) in [(None, 1), (Some(1.0 / 36.0), 1), (Some(1.0 / 36.0), 4)] {
            let shape = BarShape {
                width,
                base: 0.0,
                layers,
            };
            let mut shown = ShownBars::update(None, 100_000, shape, place);
            for length in (100_000..400_000).step_by(17_001).chain([400_000]) {
                shown = ShownBars::update(Some(&shown), length, shape, place);
                assert!(length - shown.settled <= shown.rows.len() + FEW_ROWS);
            }
            assert!(shown.are_left_out());
            let once = ShownBars::update(None, 400_000, shape, place);
            // Parts of what came since may still be covered.
            let shown: std::collections::HashSet<_> = shown.rows().collect();
            assert!(once.rows().all(|row| shown.contains(&row)));
            assert!(once.rows().count() < 200_000, "{}", once.rows().count());
        }
    }

    #[test]
    fn drawn_bars_are_kept_until_the_view_changes() {
        let place = |row: usize| {
            let place = [mixed(row) * 9.0, mixed(row + 1) * 2.0 - 1.0];
            (!row.is_multiple_of(1_000)).then_some(place)
        };
        for (width, layers) in [(None, 1), (Some(TAU / 36.0), 1), (Some(TAU / 36.0), 4)] {
            let view = |length: usize| BarView {
                angles: [0.0, 1.0],
                base: 0.0,
                sweep: width.unwrap_or(TAU / length as f64),
                pixel: TAU / 700.0,
                layers,
            };
            let shape = BarShape {
                width: width.map(|width| width / TAU),
                base: 0.0,
                layers,
            };
            let turns = |row| place(row).map_or([f64::NAN; 2], |[x, y]| [x / TAU, y]);
            let mut shown = ShownBars::update(None, 5_000, shape, turns);
            for length in [5_000, 5_001, 6_000, 20_000, 90_000, 90_001] {
                let start = |angle: f64| angle - view(length).sweep * 0.5;
                shown = ShownBars::update(Some(&shown), length, shape, turns);
                let looked = std::cell::Cell::new(0);
                let counted = |row| {
                    looked.set(looked.get() + 1);
                    place(row)
                };
                let bars = shown.in_view(view(length), counted, start);
                let once = ShownBars::update(None, length, shape, turns);
                assert_eq!(bars, once.in_view(view(length), place, start), "{length}");
                assert_eq!(bars, shown.in_view(view(length), place, start));
                if length == 90_001 {
                    assert!(looked.get() < 10_000, "{}", looked.get());
                }
            }
            let other = BarView {
                pixel: TAU / 900.0,
                ..view(90_001)
            };
            let start = |angle: f64| angle - other.sweep * 0.5;
            let once = ShownBars::update(None, 90_001, shape, turns);
            assert_eq!(
                shown.in_view(other, place, start),
                once.in_view(other, place, start)
            );
        }
    }

    #[test]
    fn faint_bars_need_more_layers() {
        assert_eq!(covering_layers(1.0), 1);
        assert_eq!(covering_layers(0.5), 9);
        assert_eq!(covering_layers(0.0), MOST_LAYERS);
    }
}
