//! A line that goes back and forth crosses the same pixels again and again, and so do cells at any
//! place. This finds the segments and cells that only cover what others have covered already.

/// Places are whole numbers with so many bits behind the point.
const FRACTION: u32 = 24;
const ONE: f32 = (1 << FRACTION) as f32;
/// The memory for the cells of a sieve, in bytes.
const MOST_BYTES: f64 = 32.0 * 1024.0 * 1024.0;

/// The parts of pixels that something covers, eight by eight in each word.
pub(crate) struct CoverSieve {
    /// One bit for each cell, or a count if a line is so transparent that several have to overlap.
    bits: Vec<u64>,
    counts: Vec<u8>,
    /// Parts next to each other.
    columns: usize,
    /// One bit for each part that is covered all over, again eight by eight. Where very much
    /// overlaps, these few words answer nearly everything, and they fit in the processor's cache.
    full: Vec<u64>,
    full_columns: usize,
    start: [f32; 2],
    per_pixel: f32,
    /// The last place inside, in cells.
    last: [f32; 2],
    layers: u8,
    /// So many cells of a segment are looked at, at most.
    tests: i64,
    /// The part of a segment from one of them to the next, as 256ths of a step.
    per_test: f64,
    phase: u32,
}

impl CoverSieve {
    /// For the surface between two corners. Nothing if it has too many cells.
    pub(crate) fn new(
        [start, end]: [[f32; 2]; 2],
        per_pixel: f32,
        layers: usize,
        tests: usize,
    ) -> Option<Self> {
        let last = [0, 1].map(|axis| ((end[axis] - start[axis]) * per_pixel).max(0.0));
        if !last.iter().all(|cells| cells.is_finite()) {
            return None;
        }
        let parts = last.map(|cells| (f64::from(cells + 1.0) / 8.0).floor() + 1.0);
        let bytes = parts[0] * parts[1] * if layers > 1 { 64.0 } else { 8.0 };
        if bytes > MOST_BYTES {
            return None;
        }
        let [columns, rows] = parts.map(|parts| parts as usize);
        let (mut bits, mut counts) = (Vec::new(), Vec::new());
        if layers > 1 {
            counts.try_reserve_exact(columns * rows * 64).ok()?;
            counts.resize(columns * rows * 64, 0);
        } else {
            bits.try_reserve_exact(columns * rows).ok()?;
            bits.resize(columns * rows, 0);
        }
        let tests = tests.max(2);
        let full_columns = columns.div_ceil(8);
        let full_rows = rows.div_ceil(8);
        let mut full = Vec::new();
        full.try_reserve_exact(full_columns * full_rows).ok()?;
        full.resize(full_columns * full_rows, 0);
        Some(Self {
            bits,
            counts,
            columns,
            full,
            full_columns,
            start,
            per_pixel,
            last,
            layers: layers.clamp(1, usize::from(u8::MAX)) as u8,
            tests: tests as i64,
            // A bit more, so that a whole number of 256ths stays one.
            per_test: 256.0 / tests as f64 * (1.0 + 1e-12),
            phase: 0,
        })
    }

    /// The part that a cell belongs to, and which of its cells it is.
    #[inline(always)]
    fn place(&self, [x, y]: [i64; 2]) -> (usize, u32) {
        let part = (y >> (FRACTION + 3)) as usize * self.columns + (x >> (FRACTION + 3)) as usize;
        let [x, y] = [x, y].map(|at| (at >> FRACTION) as u32 & 7);
        (part, y << 3 | x)
    }

    #[inline(always)]
    fn is_free(&self, at: [i64; 2]) -> bool {
        let [x, y] = at.map(|at| (at >> (FRACTION + 6)) as usize);
        let [column, row] = at.map(|at| (at >> (FRACTION + 3)) as u32 & 7);
        if self.full[y * self.full_columns + x] >> (row << 3 | column) & 1 == 1 {
            return false;
        }
        let (part, cell) = self.place(at);
        if self.layers == 1 {
            self.bits[part] >> cell & 1 == 0
        } else {
            self.counts[part << 6 | cell as usize] < self.layers
        }
    }

    /// Notes whether a part has become covered all over.
    #[inline(always)]
    fn note_if_full(&mut self, part: usize) {
        let is_full = if self.layers == 1 {
            self.bits[part] == u64::MAX
        } else {
            let counts = &self.counts[part * 64..part * 64 + 64];
            counts.iter().all(|count| *count >= self.layers)
        };
        if is_full {
            let [column, row] = [part % self.columns, part / self.columns];
            self.full[row / 8 * self.full_columns + column / 8] |= 1 << (row % 8 * 8 + column % 8);
        }
    }

    /// Whether a segment shows somewhere. From then on, it covers what it goes through.
    #[inline(never)]
    pub(crate) fn adds(&mut self, from: [f32; 2], to: [f32; 2]) -> bool {
        let Some([from, to]) = self.inside(from, to) else {
            return false;
        };
        let delta = [to[0] - from[0], to[1] - from[1]];
        let steps = delta[0].abs().max(delta[1].abs()) as i32 + 1;
        // Half a cell keeps rounding inside.
        let start = from.map(|at| ((at + 0.5) * ONE) as i64);
        // An i64 division would take longer than everything else here, and gives the same.
        let step = delta.map(|delta| (f64::from(delta * ONE) / f64::from(steps)) as i64);
        let steps = i64::from(steps);
        let at = |index: i64| [start[0] + step[0] * index, start[1] + step[1] * index];
        let shows = if steps <= self.tests {
            let mut place = start;
            (0..=steps).any(|_| {
                let free = self.is_free(place);
                place = [place[0] + step[0], place[1] + step[1]];
                free
            })
        } else {
            // Where very many segments overlap, another one finds what this one overlooks. The
            // ends are always looked at, since these are what sticks out.
            self.phase = self.phase.wrapping_mul(0x9E37_79B1).wrapping_add(1);
            let stride = (steps as f64 * self.per_test) as i64;
            let phase = (i64::from(self.phase >> 16) * stride) >> 16;
            self.is_free(start)
                || self.is_free(at(steps))
                || (0..self.tests).any(|index| self.is_free(at((index * stride + phase) >> 8)))
        };
        if !shows {
            return false;
        }
        if self.layers > 1 {
            let mut current = self.place(start).0;
            for index in 0..=steps {
                let (part, cell) = self.place(at(index));
                if part != current {
                    self.note_if_full(current);
                    current = part;
                }
                let count = &mut self.counts[part << 6 | cell as usize];
                *count = count.saturating_add(1);
            }
            self.note_if_full(current);
            return true;
        }
        let (mut place, mut current, mut cells) = (start, self.place(start).0, 0_u64);
        for _ in 0..=steps {
            let (part, cell) = self.place(place);
            if part != current {
                self.bits[current] |= cells;
                self.note_if_full(current);
                (current, cells) = (part, 0);
            }
            cells |= 1 << cell;
            place = [place[0] + step[0], place[1] + step[1]];
        }
        self.bits[current] |= cells;
        self.note_if_full(current);
        true
    }

    /// The same for an upright rectangle between two corners.
    #[inline(never)]
    pub(crate) fn adds_rectangle(&mut self, min: [f32; 2], max: [f32; 2]) -> bool {
        let mut first = [0_usize; 2];
        let mut last = [0_usize; 2];
        for axis in 0..2 {
            let [low, high] = [min, max].map(|at| (at[axis] - self.start[axis]) * self.per_pixel);
            // The cells whose middle lies inside, but at least one.
            let (low, high) = if (high - 0.5).ceil() > (low - 0.5).ceil() {
                ((low - 0.5).ceil(), (high - 0.5).ceil() - 1.0)
            } else {
                (((low + high) * 0.5).floor(), ((low + high) * 0.5).floor())
            };
            if !(high >= 0.0 && low <= self.last[axis]) {
                return false;
            }
            first[axis] = low.max(0.0) as usize;
            last[axis] = high.min(self.last[axis]) as usize;
        }
        let cells = |column, row| bits_between(first, last, column, row);
        let columns = first[0] / 8..=last[0] / 8;
        let rows = first[1] / 8..=last[1] / 8;
        let ends = [first, last].map(|corner| corner.map(|at| at / 8));
        let shows = (ends[0][1] / 8..=ends[1][1] / 8).any(|high| {
            (ends[0][0] / 8..=ends[1][0] / 8).any(|wide| {
                let full = self.full[high * self.full_columns + wide];
                // Only the parts that are not covered all over need a closer look.
                let mut open = bits_between(ends[0], ends[1], wide, high) & !full;
                std::iter::from_fn(|| {
                    let bit = (open != 0).then(|| open.trailing_zeros() as usize)?;
                    open &= open - 1;
                    Some([wide * 8 + bit % 8, high * 8 + bit / 8])
                })
                .any(|[column, row]| {
                    let (part, cells) = (row * self.columns + column, cells(column, row));
                    if self.layers == 1 {
                        return self.bits[part] & cells != cells;
                    }
                    let counts = &self.counts[part * 64..part * 64 + 64];
                    let mut counts = counts.iter().enumerate();
                    counts.any(|(cell, count)| cells >> cell & 1 == 1 && *count < self.layers)
                })
            })
        });
        if !shows {
            return false;
        }
        for row in rows {
            for column in columns.clone() {
                let (part, cells) = (row * self.columns + column, cells(column, row));
                if self.layers == 1 {
                    self.bits[part] |= cells;
                } else {
                    let counts = &mut self.counts[part * 64..part * 64 + 64];
                    for (cell, count) in counts.iter_mut().enumerate() {
                        *count = count.saturating_add((cells >> cell & 1) as u8);
                    }
                }
                self.note_if_full(part);
            }
        }
        true
    }

    /// The part of a segment on the surface, in cells.
    #[inline(always)]
    fn inside(&self, from: [f32; 2], to: [f32; 2]) -> Option<[[f32; 2]; 2]> {
        let [from, to] =
            [from, to].map(|at| [0, 1].map(|axis| (at[axis] - self.start[axis]) * self.per_pixel));
        let within = |at: [f32; 2]| (0..2).all(|axis| (0.0..=self.last[axis]).contains(&at[axis]));
        if within(from) && within(to) {
            return Some([from, to]);
        }
        let (mut first, mut last) = (0.0_f32, 1.0_f32);
        for axis in 0..2 {
            let delta = to[axis] - from[axis];
            if delta == 0.0 {
                if !(0.0..=self.last[axis]).contains(&from[axis]) {
                    return None;
                }
                continue;
            }
            let edges = [0.0, self.last[axis]].map(|edge| (edge - from[axis]) / delta);
            first = first.max(edges[0].min(edges[1]));
            last = last.min(edges[0].max(edges[1]));
        }
        let at = |part: f32| {
            [0, 1].map(|axis| {
                (from[axis] + (to[axis] - from[axis]) * part).clamp(0.0, self.last[axis])
            })
        };
        (first <= last).then(|| [at(first), at(last)])
    }
}

/// Which of the eight by eight bits of a word lie between two places, both included.
#[inline(always)]
fn bits_between(first: [usize; 2], last: [usize; 2], column: usize, row: usize) -> u64 {
    let within = |word: usize, axis: usize| {
        let start = first[axis].max(word * 8) - word * 8;
        let end = last[axis].min(word * 8 + 7) - word * 8;
        (start, end)
    };
    let (left, right) = within(column, 0);
    let (top, bottom) = within(row, 1);
    let across = (0xFF_u64 >> (7 - right)) & (0xFF << left);
    let upright = (u64::MAX >> (8 * (7 - bottom))) & (u64::MAX << (8 * top));
    (across * 0x0101_0101_0101_0101) & upright
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The sieve against a plain picture of all its cells.
    #[test]
    fn what_very_much_overlaps_is_found_as_well() {
        for layers in [1, 2] {
            let [width, height] = [300_usize, 170];
            let mut sieve = CoverSieve::new(
                [[0.0, 0.0], [width as f32, height as f32]],
                1.0,
                layers,
                4096,
            )
            .unwrap();
            let mut counts = vec![0_usize; width * height];
            let mut random = 1_u32;
            let mut next = |most: usize| {
                random = random.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
                (random >> 8) as usize % most
            };
            for round in 0..4000 {
                let [x, y] = [next(width - 1), next(height - 1)];
                let most = if round % 50 == 0 { 150 } else { 30 };
                let [across, down] = [1 + next(most), 1 + next(most)];
                let [right, bottom] = [(x + across).min(width), (y + down).min(height)];
                let inside = (y..bottom).flat_map(|y| (x..right).map(move |x| y * width + x));
                let shows = inside.clone().any(|cell| counts[cell] < layers);
                let corners = [[x, y], [right, bottom]].map(|corner| corner.map(|at| at as f32));
                assert_eq!(
                    sieve.adds_rectangle(corners[0], corners[1]),
                    shows,
                    "{round}"
                );
                if shows {
                    inside.for_each(|cell| counts[cell] += 1);
                }
                // A level segment through the middle of its cells. It can count a cell twice.
                if layers > 1 {
                    continue;
                }
                let y = next(height - 1);
                let ends = [x, right - 1].map(|at| [at as f32, y as f32]);
                let cells = y * width + x..y * width + right;
                let shows = counts[cells.clone()].iter().any(|count| *count < layers);
                assert_eq!(sieve.adds(ends[0], ends[1]), shows, "{round}");
                if shows {
                    counts[cells].iter_mut().for_each(|count| *count += 1);
                }
            }
        }
    }

    #[test]
    fn a_segment_stays_only_if_it_goes_where_none_was() {
        for layers in [1, 3] {
            let mut sieve =
                CoverSieve::new([[0.0, 0.0], [100.0, 50.0]], 2.0, layers, 1000).unwrap();
            for _ in 0..layers {
                assert!(sieve.adds([10.0, 10.0], [90.0, 40.0]));
                assert!(sieve.adds([5.0, 5.0], [45.0, 45.0]));
            }
            assert!(!sieve.adds([10.0, 10.0], [90.0, 40.0]));
            assert!(!sieve.adds([40.0, 40.0], [20.0, 20.0]));
            // Longer than before, elsewhere, and only partly inside.
            assert!(sieve.adds([5.0, 8.125], [90.0, 40.0]));
            assert!(sieve.adds([10.0, 40.0], [90.0, 10.0]));
            assert!(sieve.adds([-50.0, 25.0], [150.0, 25.0]));
            assert!(!sieve.adds([-50.0, -25.0], [150.0, -25.0]));
        }
    }

    #[test]
    fn a_rectangle_stays_only_if_some_of_it_shows() {
        for layers in [1, 2] {
            let mut sieve =
                CoverSieve::new([[0.0, 0.0], [100.0, 50.0]], 1.0, layers, 1000).unwrap();
            for _ in 0..layers {
                assert!(sieve.adds_rectangle([10.0, 10.0], [40.0, 30.0]));
                assert!(sieve.adds_rectangle([40.0, 10.0], [60.0, 30.0]));
            }
            assert!(!sieve.adds_rectangle([12.0, 11.0], [55.0, 30.0]));
            assert!(!sieve.adds_rectangle([20.2, 20.2], [20.4, 20.4]), "tiny");
            assert!(!sieve.adds_rectangle([-9.0, 10.0], [-1.0, 20.0]), "outside");
            assert!(sieve.adds_rectangle([12.0, 11.0], [55.0, 31.0]));
            assert!(sieve.adds_rectangle([9.0, 11.0], [55.0, 20.0]));
            assert!(sieve.adds_rectangle([-9.0, -9.0], [200.0, 90.0]));
        }
    }

    #[test]
    fn few_tests_still_find_what_sticks_out() {
        let mut sieve = CoverSieve::new([[0.0, 0.0], [1000.0, 500.0]], 1.0, 1, 8).unwrap();
        for y in 200..300 {
            sieve.adds([0.0, y as f32], [1000.0, y as f32]);
        }
        assert!(!sieve.adds([10.0, 210.0], [900.0, 290.0]));
        assert!(sieve.adds([10.0, 210.0], [900.0, 330.0]));
        assert!(sieve.adds([10.0, 170.0], [900.0, 290.0]));
    }

    /// The sieve against whole numbers and a plain picture: it looks at the same cells, and drops a
    /// segment only if none of them is free. With enough tests these are all that it goes through.
    #[test]
    fn a_segment_goes_through_the_same_cells_as_with_whole_numbers() {
        let mut random = 1_u32;
        let mut next = |most: f32| {
            random = random.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
            (random >> 8) as f32 / (1 << 24) as f32 * most
        };
        for (layers, tests, segments) in [(1, 4, 6000), (1, 7, 6000), (1, 1024, 2000), (3, 5, 6000)]
        {
            let far = [60.0, 40.0];
            let [width, height] = [121_usize, 81];
            let mut sieve = CoverSieve::new([[0.0; 2], far], 2.0, layers, tests).unwrap();
            let mut counts = vec![0_usize; width * height];
            let mut phase = 0_u32;
            let mut dropped = 0;
            for segment in 0..segments {
                let from = far.map(&mut next);
                let reach = if segment % 9 == 0 { 120.0 } else { 20.0 };
                let to = [0, 1].map(|axis| {
                    let to = from[axis] + next(reach) - reach * 0.5;
                    to.clamp(0.0, far[axis])
                });
                let [first, last] = [from, to].map(|at| at.map(|at| at * 2.0));
                let delta = [0, 1].map(|axis| last[axis] - first[axis]);
                let steps = delta[0].abs().max(delta[1].abs()) as i64 + 1;
                let start = first.map(|at| ((at + 0.5) * ONE) as i64);
                let step = delta.map(|delta| (delta * ONE) as i64 / steps);
                let cell = |index: i64| {
                    let [x, y] = [0, 1].map(|axis| (start[axis] + step[axis] * index) >> FRACTION);
                    y as usize * width + x as usize
                };
                let tests = tests as i64;
                let looked_at: Vec<usize> = if steps <= tests {
                    (0..=steps).map(cell).collect()
                } else {
                    phase = phase.wrapping_mul(0x9E37_79B1).wrapping_add(1);
                    let stride = steps * 256 / tests;
                    let shift = (i64::from(phase >> 16) * stride) >> 16;
                    let some = (0..tests).map(|test| (test * stride + shift) >> 8);
                    [0, steps].into_iter().chain(some).map(cell).collect()
                };
                let shows = looked_at.iter().any(|cell| counts[*cell] < layers);
                assert_eq!(sieve.adds(from, to), shows, "{segment}: {from:?} {to:?}");
                if shows {
                    (0..=steps).for_each(|index| counts[cell(index)] += 1);
                } else {
                    dropped += 1;
                    let all_covered = (0..=steps).all(|index| counts[cell(index)] >= layers);
                    assert!(all_covered || steps > tests, "{segment}");
                }
            }
            assert!((100..segments - 100).contains(&dropped), "{dropped}");
        }
    }

    #[test]
    fn a_surface_with_too_many_cells_has_no_sieve() {
        assert!(CoverSieve::new([[0.0, 0.0], [40_000.0, 20_000.0]], 1.0, 1, 8).is_none());
        assert!(CoverSieve::new([[0.0, 0.0], [f32::INFINITY, 1.0]], 1.0, 1, 8).is_none());
        assert!(CoverSieve::new([[0.0, 0.0], [16_000.0, 8_000.0]], 1.0, 1, 8).is_some());
        assert!(CoverSieve::new([[0.0, 0.0], [16_000.0, 8_000.0]], 1.0, 4, 8).is_none());
    }
}
