//! Heatmap cells that lie in regular columns and rows. The GPU gets one number for each, and
//! looks one up for each pixel, so that a frame costs what its pixels do for any number of cells.
use std::ops::Range;

/// Fewer cells are drawn one by one.
const FEWEST_CELLS: usize = 16_384;
/// The cells that a texture of 4096 by 4096 pixels can hold.
const MOST_CELLS: usize = 1 << 24;
/// The part of a step by which a cell may lie beside its place.
const TOLERANCE: f64 = 1e-3;
/// Stands for a missing cell.
const NO_VALUE: f32 = f32::MAX;

/// Regular columns and rows.
#[derive(Clone, Copy, Debug)]
pub(crate) struct Lattice {
    /// How many columns and rows.
    pub(crate) size: [usize; 2],
    /// The middle of the first cell, and the way to the next one in both directions.
    first: [f64; 2],
    step: [f64; 2],
}

#[derive(Clone, Debug)]
pub(crate) struct CellGrid {
    /// Columns and rows.
    pub(crate) size: [usize; 2],
    first: [f64; 2],
    step: [f64; 2],
    /// Row by row. Empty again once the GPU has them.
    pub(crate) values: Vec<f32>,
    pub(crate) count: usize,
    /// How many columns and rows of the data share one of the grid.
    shared: [usize; 2],
    /// The columns and rows of the data, and the first ones that the grid has.
    source: Lattice,
    start: [usize; 2],
}

/// Cells before anything is known about their places.
pub(crate) struct CellPlaces<'a, F> {
    pub(crate) length: usize,
    pub(crate) cell_size: [f64; 2],
    /// From the first to the last edge of all cells, for x and y.
    pub(crate) edges: [[f64; 2]; 2],
    /// The middle of the cell in a row, if there is one.
    pub(crate) place: &'a F,
}

/// What a grid does with a cell.
#[derive(Clone, Copy, Debug, PartialEq)]
pub(crate) enum Added {
    Inside,
    /// It lies in the columns and rows, but not in the part that the grid has.
    Outside,
    Beside,
}

impl Lattice {
    /// The columns and rows that the cells can lie in. Only `cell` finds out for sure.
    pub(crate) fn find(
        places: &CellPlaces<'_, impl Fn(usize) -> Option<[f64; 2]>>,
    ) -> Option<Self> {
        const ROWS: usize = 65_536;
        if places.length < FEWEST_CELLS {
            return None;
        }
        // The rows can be in any order, so the way between two of them is any number of steps.
        let mut step = [0.0; 2];
        let mut last: Option<[f64; 2]> = None;
        for place in (0..places.length.min(ROWS)).filter_map(places.place) {
            let before = last.replace(place).unwrap_or(place);
            for axis in 0..2 {
                let least = places.cell_size[axis] * TOLERANCE;
                step[axis] = common_step((place[axis] - before[axis]).abs(), step[axis], least);
                // Cells that cover each other need the order of their rows.
                if step[axis] > 0.0 && step[axis] < places.cell_size[axis] * (1.0 - TOLERANCE) {
                    return None;
                }
            }
        }
        let mut size = [0; 2];
        let mut first = [0.0; 2];
        for axis in 0..2 {
            let width = places.cell_size[axis];
            if step[axis] == 0.0 {
                step[axis] = width;
            }
            let [start, end] = places.edges[axis];
            let extent = end - start - width;
            let steps = (extent / step[axis]).round();
            if !(0.0..f64::from(u32::MAX)).contains(&steps) {
                return None;
            }
            if steps > 0.0 {
                step[axis] = extent / steps;
            }
            size[axis] = steps as usize + 1;
            first[axis] = start + width * 0.5;
        }
        // One by one, a cell takes as much memory as three numbers.
        let cells = size[0].checked_mul(size[1])?;
        (cells <= places.length.saturating_mul(3)).then_some(Self { size, first, step })
    }

    /// The column and row of a cell, if it lies in them.
    #[inline(always)]
    pub(crate) fn cell(&self, place: [f64; 2]) -> Option<[usize; 2]> {
        let mut cell = [0; 2];
        for axis in 0..2 {
            let steps = (place[axis] - self.first[axis]) / self.step[axis];
            let nearest = (steps + 0.5).floor();
            if (steps - nearest).abs() > TOLERANCE
                || !(0.0..self.size[axis] as f64).contains(&nearest)
            {
                return None;
            }
            cell[axis] = nearest as usize;
        }
        Some(cell)
    }

    /// Where the first column and the first row start, and how many there are per unit.
    pub(crate) fn strips(&self) -> [[f64; 2]; 2] {
        let start = [0, 1].map(|axis| self.first[axis] - self.step[axis] * 0.5);
        [start, self.step.map(f64::recip)]
    }

    /// The columns or rows whose middle comes near a part of the axis.
    pub(crate) fn near(&self, axis: usize, [start, end]: [f64; 2]) -> Range<usize> {
        let at = |place: f64| (place - self.first[axis]) / self.step[axis];
        let last = self.size[axis] as f64;
        let from = (at(start).floor() - 1.0).clamp(0.0, last) as usize;
        let to = (at(end).ceil() + 2.0).clamp(0.0, last) as usize;
        from..to.max(from)
    }

    /// Where the middle of a column or row is.
    pub(crate) fn middle(&self, axis: usize, index: usize) -> f64 {
        self.first[axis] + self.step[axis] * index as f64
    }
}

impl CellGrid {
    /// The grid without values for these columns and rows. If they have more cells than a texture
    /// can hold, some share a value.
    pub(crate) fn new(source: Lattice, [columns, rows]: [Range<usize>; 2]) -> Option<Self> {
        let cells = [columns.len(), rows.len()];
        let mut shared = [1; 2];
        let size = loop {
            let size = [0, 1].map(|axis| cells[axis].div_ceil(shared[axis]));
            if size[0].checked_mul(size[1])? <= MOST_CELLS {
                break size;
            }
            shared[usize::from(size[1] > size[0])] *= 2;
        };
        let mut values = Vec::new();
        values.try_reserve_exact(size[0] * size[1]).ok()?;
        values.resize(size[0] * size[1], NO_VALUE);
        let start = [columns.start, rows.start];
        let middle = |axis: usize| {
            let within = (shared[axis] - 1) as f64 * 0.5;
            source.middle(axis, start[axis]) + source.step[axis] * within
        };
        Some(Self {
            size,
            first: [middle(0), middle(1)],
            step: [0, 1].map(|axis| source.step[axis] * shared[axis] as f64),
            values,
            count: 0,
            shared,
            source,
            start,
        })
    }

    /// Puts a value where its cell is.
    #[inline(always)]
    pub(crate) fn add(&mut self, place: [f64; 2], value: f32) -> Added {
        let Some(cell) = self.source.cell(place) else {
            return Added::Beside;
        };
        let mut at = [0; 2];
        // Of those that share a value, the one in their middle has it, or else any of them.
        let mut in_middle = true;
        for axis in 0..2 {
            let Some(from_start) = cell[axis].checked_sub(self.start[axis]) else {
                return Added::Outside;
            };
            let shared = self.shared[axis];
            if shared == 1 {
                at[axis] = from_start;
            } else {
                at[axis] = from_start / shared;
                in_middle &= from_start % shared == shared / 2;
            }
            if at[axis] >= self.size[axis] {
                return Added::Outside;
            }
        }
        let known = &mut self.values[at[1] * self.size[0] + at[0]];
        if in_middle || *known == NO_VALUE {
            *known = value;
        }
        self.count += 1;
        Added::Inside
    }

    /// The columns or rows of the data that the grid has.
    pub(crate) fn covered(&self, axis: usize) -> Range<usize> {
        let end = self.start[axis] + self.size[axis] * self.shared[axis];
        self.start[axis]..end.min(self.source.size[axis])
    }

    /// Where the middle of a column or row of the data is.
    pub(crate) fn middle(&self, axis: usize, index: usize) -> f64 {
        self.source.middle(axis, index)
    }

    /// Up to which scale of both axes a pixel shows no more than one cell of the grid, if those
    /// stand for several of the data. Its places have to be projected already.
    pub(crate) fn limits(&self, viewport: [f32; 2]) -> [f32; 2] {
        [0, 1].map(|axis| {
            if self.shared[axis] == 1 {
                return f32::INFINITY;
            }
            let pixels = self.step[axis].abs() * f64::from(viewport[axis]) * 0.5;
            (1.0 / pixels) as f32
        })
    }

    /// Replaces the places of the data by those that `project` gives them.
    pub(crate) fn project(&mut self, project: impl Fn([f64; 2]) -> [f64; 2]) {
        let next = [0, 1].map(|axis| self.first[axis] + self.step[axis]);
        let [first, next] = [self.first, next].map(project);
        self.first = first;
        self.step = [0, 1].map(|axis| next[axis] - first[axis]);
    }

    /// How far a cell reaches from its middle, in steps. Without a gap to the next one, rounding
    /// must not show one.
    pub(crate) fn reach(&self, half_size: [f32; 2]) -> [f32; 2] {
        [0, 1].map(|axis| {
            let reach = f64::from(half_size[axis]) / self.step[axis].abs();
            if self.shared[axis] > 1 || reach > 0.5 - TOLERANCE {
                1.0
            } else {
                reach as f32
            }
        })
    }

    /// Where the lower left corner of a view lies: first what is left of its cell, then the cells
    /// per pixel, then that cell.
    pub(crate) fn view(
        &self,
        viewport: [f32; 2],
        translate: [f32; 2],
        scale: [f32; 2],
    ) -> [[f32; 2]; 3] {
        let [viewport, translate, scale] =
            [viewport, translate, scale].map(|pair| pair.map(f64::from));
        let axes = [0, 1].map(|axis| {
            let step = self.step[axis] * scale[axis];
            let corner = (-1.0 - translate[axis] - self.first[axis] * scale[axis]) / step;
            let whole = corner.floor();
            [corner - whole, 2.0 / viewport[axis] / step, whole].map(|value| value as f32)
        });
        [0, 1, 2].map(|part| axes.map(|axis| axis[part]))
    }

    /// The width of a texture for the values, and its height.
    pub(crate) fn texture_size(&self, limit: usize) -> [usize; 2] {
        if self.size[0].max(self.size[1]) <= limit {
            return self.size;
        }
        [limit, (self.size[0] * self.size[1]).div_ceil(limit)]
    }

    /// The next whole rows of the texture from `row` on, with up to so many values.
    pub(crate) fn texture_rows(&self, width: usize, row: usize, values: usize) -> Range<usize> {
        let rows = (values / width).max(1);
        let end = ((row + rows) * width).min(self.values.len());
        (row * width).min(end)..end
    }
}

/// The longest way of which both are multiples. What is shorter than `least` is a rounding error.
fn common_step(mut a: f64, mut b: f64, least: f64) -> f64 {
    while b > least {
        (a, b) = (b, (a - (a / b).round() * b).abs());
    }
    if a > least { a } else { 0.0 }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A grid of the cells at these places, if they have one. Each has the number of its row.
    fn grid_of(places: &[Option<[f64; 2]>], cell_size: [f64; 2]) -> Option<CellGrid> {
        let all = || places.iter().flatten();
        let edges = [0, 1].map(|axis| {
            let half = cell_size[axis] * 0.5;
            let values = || all().map(|place| place[axis]);
            [
                values().fold(f64::INFINITY, f64::min) - half,
                values().fold(f64::NEG_INFINITY, f64::max) + half,
            ]
        });
        let source = Lattice::find(&CellPlaces {
            length: places.len(),
            cell_size,
            edges,
            place: &|row| places[row],
        })?;
        let mut grid = CellGrid::new(source, source.size.map(|cells| 0..cells))?;
        places
            .iter()
            .enumerate()
            .filter_map(|(row, place)| Some((row, (*place)?)))
            .all(|(row, place)| grid.add(place, row as f32) == Added::Inside)
            .then_some(grid)
    }

    /// 200 columns by 100 rows, in this order.
    fn regular(order: impl Fn(usize) -> usize) -> Vec<Option<[f64; 2]>> {
        (0..20_000)
            .map(order)
            .map(|index| Some([(index % 200) as f64, (index / 200) as f64]))
            .collect()
    }

    #[test]
    fn regular_cells_are_found_in_any_order() {
        let time = |place: [f64; 2]| [place[0] * 60_000.0 + 1.7e12, place[1] * 0.1 - 3.0];
        for order in [
            |index| index,
            |index| index * 7919 % 20_000,
            |index| index % 100 * 200 + index / 100,
        ] {
            let mut places = regular(order);
            places[77] = None;
            let places: Vec<_> = places.into_iter().map(|place| place.map(time)).collect();
            let grid = grid_of(&places, [60_000.0, 0.1]).expect("a grid");
            assert_eq!((grid.size, grid.count), ([200, 100], 19_999));
            for (row, place) in (0..20_000).map(order).enumerate() {
                let expected = if row == 77 { NO_VALUE } else { row as f32 };
                assert_eq!(grid.values[place], expected);
            }
            assert_eq!(grid.reach([30_000.0, 0.05]), [1.0, 1.0]);
        }
    }

    #[test]
    fn a_grid_has_a_part_of_the_cells_or_only_some_of_them() {
        let source = Lattice {
            size: [20_000, 3_000],
            first: [100.0, -5.0],
            step: [2.0, 0.5],
        };
        let place = |[column, row]: [usize; 2]| [source.middle(0, column), source.middle(1, row)];
        // A view with 101 by 11 cells, and those around it.
        let columns = source.near(0, [300.0, 500.0]);
        let rows = source.near(1, [0.0, 5.0]);
        assert_eq!([columns.clone(), rows.clone()], [99..202, 9..22]);
        let mut part = CellGrid::new(source, [columns, rows]).unwrap();
        assert_eq!(part.add(place([98, 10]), 1.0), Added::Outside);
        assert_eq!(part.add(place([202, 10]), 1.0), Added::Outside);
        assert_eq!(part.add([301.0, 0.0], 1.0), Added::Beside);
        assert_eq!(part.add(place([100, 10]), 7.0), Added::Inside);
        assert_eq!(part.values[103 + 1], 7.0);
        assert_eq!(part.limits([1000.0, 500.0]), [f32::INFINITY; 2]);

        // 60 million cells: four columns share a value.
        let mut all = CellGrid::new(source, source.size.map(|cells| 0..cells)).unwrap();
        assert_eq!((all.size, all.shared), ([5_000, 3_000], [4, 1]));
        for (column, value) in [(8, 1.0), (10, 2.0), (11, 3.0)] {
            assert_eq!(all.add(place([column, 1]), value), Added::Inside);
        }
        assert_eq!(all.values[5_000 + 2], 2.0, "the one in the middle");
        assert_eq!(all.add(place([13, 0]), 4.0), Added::Inside);
        assert_eq!(all.values[3], 4.0, "the only one");
        // 5000 columns on 1000 pixels: up to a scale of five.
        all.project(|[x, y]| [(x - 100.0) / 20_000.0 - 1.0, 1.0 - y]);
        let [x, y] = all.limits([1000.0, 500.0]);
        assert!((x - 5.0).abs() < 1e-3 && y == f32::INFINITY, "{x} {y}");
        assert_eq!(all.reach([0.000_05, 0.25])[0], 1.0);
    }

    #[test]
    fn cells_beside_a_grid_have_none() {
        let mut places = regular(|index| index);
        assert!(grid_of(&places[..10_000], [1.0, 1.0]).is_none(), "few");
        assert!(grid_of(&places, [2.5, 1.0]).is_none(), "over each other");
        // One of them lies between two columns.
        places[19_000] = Some([10.5, 95.0]);
        assert!(grid_of(&places, [1.0, 1.0]).is_none());
        // So sparse that single cells take less memory.
        let diagonal: Vec<_> = (0..20_000).map(|at| Some([at as f64, at as f64])).collect();
        assert!(grid_of(&diagonal, [1.0, 1.0]).is_none());
    }

    #[test]
    fn a_view_finds_the_cell_of_each_pixel() {
        let mut grid = grid_of(&regular(|index| index), [0.8, 0.8]).expect("a grid");
        // 1000 by 500 pixels, with 5 for each cell. y counts from the top.
        grid.project(|[x, y]| [x / 100.0 - 0.995, 0.99 - y / 50.0]);
        let reach = grid.reach([0.004, 0.008]);
        assert!(reach.iter().all(|reach| (reach - 0.4).abs() < 1e-5));
        for (translate, scale) in [([0.0; 2], [1.0; 2]), ([-31.0, 7.0], [40.0, 25.0])] {
            let [rest, per_pixel, whole] = grid.view([1000.0, 500.0], translate, scale);
            for pixel in [[0.5, 0.5], [500.5, 250.5], [999.5, 499.5]] {
                for axis in 0..2 {
                    let place = rest[axis] + pixel[axis] * per_pixel[axis];
                    let clip = pixel[axis] / [500.0, 250.0][axis] - 1.0;
                    let scene = f64::from((clip - translate[axis]) / scale[axis]);
                    let expected = [(scene + 0.995) * 100.0, (0.99 - scene) * 50.0][axis];
                    let found = f64::from(place) + f64::from(whole[axis]);
                    assert!((found - expected).abs() < 1e-3, "{found} {expected}");
                }
            }
        }
    }

    #[test]
    fn a_texture_holds_grids_of_any_shape() {
        let mut grid = grid_of(&regular(|index| index), [1.0; 2]).expect("a grid");
        assert_eq!(grid.texture_size(4096), [200, 100]);
        assert_eq!(grid.texture_rows(200, 0, 1000), 0..1000);
        assert_eq!(grid.texture_rows(200, 99, 1000), 19_800..20_000);
        assert!(grid.texture_rows(200, 100, 1000).is_empty());
        grid.size = [20_000, 1];
        assert_eq!(grid.texture_size(4096), [4096, 5]);
        assert_eq!(grid.texture_rows(4096, 4, 100), 16_384..20_000);
        assert!(grid.texture_rows(4096, 5, 100).is_empty());
    }
}
