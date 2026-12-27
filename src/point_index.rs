//! Finds the few of many unsorted points that lie in a part of a view, without looking at the rest.
use super::*;

/// Looking at fewer points one by one is quick enough.
pub(super) const INDEXED_POINTS: usize = 16_384;
/// So many points may follow those in the index before it is built again, at least.
const RECENT_POINTS: usize = 65_536;
/// An index of more points only gets ready while nothing else happens.
pub(super) const READY_AT_ONCE: usize = 1 << 21;
/// With more cells, counting their points would mean to wait for the memory each time.
const MOST_CELLS: usize = 1 << 21;
/// The rows lie in parts of this size, as a long history leaves no single piece of memory for them.
const PART: usize = 1 << 20;
/// So many points at a time while nothing else happens, and how long that may go on.
const STEP_POINTS: usize = 16_384;
const STEP_MS: f64 = 8.0;
/// So many rows per call. V8 replaces its baseline WASM code between calls only.
const SCAN_ROWS: usize = 4096;

/// The points by the cell of a grid in which they lie.
pub(super) struct PointIndex {
    source: PointSource,
    length: usize,
    axes: [Steps; 2],
    /// The lowest and the highest value of each axis. The outermost cells have no end.
    extent: [[f64; 2]; 2],
    /// Where the rows of each cell start, column by column.
    starts: Vec<u32>,
    rows: Vec<Vec<u32>>,
    stage: Stage,
}

/// Series with the same source share an index.
#[derive(Clone, Debug, PartialEq)]
struct PointSource {
    fields: [String; 2],
    /// The revisions since which rows were only added.
    since: [u64; 2],
    scales: [NativeScaleSpec; 2],
}

impl PointSource {
    fn of(layout: &NativePreparedLayout, series: &NativePreparedSeries) -> Self {
        Self {
            fields: [series.x_field_id.clone(), series.y_field_id.clone()],
            since: [series.extended_since[0], series.extended_since[1]],
            scales: [series.x_scale_index, series.y_scale_index]
                .map(|index| layout.scales[index].scale),
        }
    }
}

/// The next row to look at while the index gets ready.
#[derive(Clone, Copy, PartialEq)]
enum Stage {
    Count(usize),
    Place(usize),
    Ready,
}

/// Equal steps on the transformed axis. The first and the last one have no end.
struct Steps {
    scale: NativeScaleSpec,
    start: f64,
    per_unit: f64,
    count: usize,
}

impl Steps {
    /// Single far points must not stretch the steps, so these come from most of a sample.
    fn new(column: &StoredColumn, scale: NativeScaleSpec, length: usize) -> Self {
        const SAMPLES: usize = 1024;
        let every = (length / SAMPLES).max(1);
        let mut sample: Vec<f64> = (0..length)
            .step_by(every)
            .map(|row| scale::transform(scale, column.value_at(row)))
            .filter(|value| value.is_finite())
            .collect();
        sample.sort_unstable_by(f64::total_cmp);
        let at = |part: usize| sample.get(sample.len() * part / 100).copied();
        let [start, end] = [at(1), at(99)].map(Option::unwrap_or_default);
        Self {
            scale,
            start,
            per_unit: 1.0 / (end - start),
            count: 1,
        }
    }

    fn can_split(&self) -> bool {
        self.per_unit.is_finite() && self.per_unit > 0.0
    }

    fn split(&mut self, count: usize) {
        self.count = count;
        self.per_unit *= count as f64;
    }

    #[inline(always)]
    fn of(&self, value: f64) -> Option<usize> {
        let transformed = scale::transform(self.scale, value);
        if self.count == 1 {
            return transformed.is_finite().then_some(0);
        }
        let step = (transformed - self.start) * self.per_unit;
        // A cast takes what is below zero as zero.
        transformed
            .is_finite()
            .then(|| (step as usize).min(self.count - 1))
    }

    /// The steps from one value to another, which may be infinite.
    fn between(&self, [from, to]: [f64; 2]) -> Option<[usize; 2]> {
        if from.is_nan() || to.is_nan() {
            return None;
        }
        let first = self.of(from).unwrap_or(0);
        Some([first, self.of(to).unwrap_or(self.count - 1).max(first)])
    }
}

impl PointIndex {
    /// Nothing without the memory for it, or if all points lie at one place.
    fn start(source: PointSource, columns: [&StoredColumn; 2], length: usize) -> Option<Self> {
        const POINTS_PER_CELL: usize = 8;
        let mut axes = [0, 1].map(|axis| Steps::new(columns[axis], source.scales[axis], length));
        let cells = (length / POINTS_PER_CELL).clamp(1, MOST_CELLS);
        match axes.each_ref().map(Steps::can_split) {
            [true, true] => {
                let count = (cells as f64).sqrt().ceil() as usize;
                axes.iter_mut().for_each(|axis| axis.split(count));
            }
            [true, false] => axes[0].split(cells),
            [false, true] => axes[1].split(cells),
            [false, false] => return None,
        }
        let count = axes[0].count * axes[1].count;
        let mut index = Self {
            source,
            length,
            axes,
            extent: [[f64::INFINITY, f64::NEG_INFINITY]; 2],
            starts: Vec::new(),
            rows: Vec::new(),
            stage: Stage::Count(0),
        };
        index.starts.try_reserve_exact(count + 1).ok()?;
        index.starts.resize(count + 1, 0);
        for first in (0..length).step_by(PART) {
            let mut part = Vec::new();
            part.try_reserve_exact(PART.min(length - first)).ok()?;
            index.rows.push(part);
        }
        Some(index)
    }

    /// Whether it can answer. With only a few points it gets ready for that.
    fn is_ready(&mut self, series: &NativePreparedSeries) -> bool {
        if self.length <= READY_AT_ONCE {
            self.step([&series.x_column, &series.y_column], usize::MAX);
        }
        self.stage == Stage::Ready
    }

    /// Gets the index closer to being ready by up to `points`.
    fn step(&mut self, columns: [&StoredColumn; 2], points: usize) {
        let values = columns.map(NearbyValues::new);
        let mut left = points;
        while left > 0 {
            let part = |first: usize| first..(first + SCAN_ROWS.min(left)).min(self.length);
            match self.stage {
                Stage::Count(first) if first < self.length => {
                    let rows = part(first);
                    self.stage = Stage::Count(rows.end);
                    left -= rows.len();
                    count_points(
                        &self.axes,
                        &values,
                        &mut self.extent,
                        &mut self.starts,
                        rows,
                    );
                }
                Stage::Count(_) => {
                    // Each cell starts where the one before it ends. While the rows are filled
                    // in, a start is the place for the next row of its cell.
                    let mut total = 0;
                    for start in &mut self.starts {
                        total += std::mem::replace(start, total);
                    }
                    let mut left = total as usize;
                    for part in &mut self.rows {
                        part.resize(left.min(PART), 0);
                        left -= part.len();
                    }
                    self.stage = Stage::Place(0);
                }
                Stage::Place(first) if first < self.length => {
                    let rows = part(first);
                    self.stage = Stage::Place(rows.end);
                    left -= rows.len();
                    place_points(&self.axes, &values, &mut self.starts, &mut self.rows, rows);
                }
                Stage::Place(_) => {
                    self.starts.rotate_right(1);
                    self.starts[0] = 0;
                    self.stage = Stage::Ready;
                }
                Stage::Ready => return,
            }
        }
    }

    /// The places of the rows in the cells that a part of the axes touches, column by column.
    fn columns(
        &self,
        domains: [[f64; 2]; 2],
    ) -> Option<impl Iterator<Item = Range<usize>> + Clone + '_> {
        let [[left, right], [low, high]] = [
            self.axes[0].between(domains[0])?,
            self.axes[1].between(domains[1])?,
        ];
        let height = self.axes[1].count;
        let beyond = |(domain, extent): (&[f64; 2], &[f64; 2])| {
            domain[1] < extent[0] || domain[0] > extent[1]
        };
        let end = if domains.iter().zip(&self.extent).any(beyond) {
            left
        } else {
            right + 1
        };
        Some((left..end).map(move |column| {
            let [first, last] = [low, high + 1].map(|step| self.starts[column * height + step]);
            first as usize..last as usize
        }))
    }

    /// The rows with points in a part of the axes, and a few others, in the order in which they
    /// are stored. Nothing if they are so many that all rows take no longer.
    fn near(&self, domains: [[f64; 2]; 2], length: usize) -> Option<Vec<Range<usize>>> {
        let columns = self.columns(domains)?;
        let count: usize = columns.clone().map(|places| places.len()).sum();
        if count > self.length / 4 {
            return None;
        }
        let mut rows: Vec<u32> = Vec::with_capacity(count);
        for mut places in columns {
            while !places.is_empty() {
                let part = &self.rows[places.start / PART];
                let start = places.start % PART;
                let end = part.len().min(start + places.len());
                rows.extend_from_slice(&part[start..end]);
                places.start += end - start;
            }
        }
        rows.sort_unstable();
        let mut ranges: Vec<Range<usize>> = Vec::new();
        for row in rows {
            let row = row as usize;
            match ranges.last_mut() {
                Some(last) if last.end == row => last.end += 1,
                _ => ranges.push(row..row + 1),
            }
        }
        if self.length < length {
            ranges.push(self.length..length);
        }
        Some(ranges)
    }
}

#[inline(never)]
fn count_points(
    axes: &[Steps; 2],
    values: &[NearbyValues<'_>; 2],
    extent: &mut [[f64; 2]; 2],
    counts: &mut [u32],
    rows: Range<usize>,
) {
    for row in rows {
        if let Some(cell) = cell_of(axes, values, row) {
            counts[cell] += 1;
            for (extent, values) in extent.iter_mut().zip(values) {
                let value = values.at(row);
                *extent = [extent[0].min(value), extent[1].max(value)];
            }
        }
    }
}

#[inline(never)]
fn place_points(
    axes: &[Steps; 2],
    values: &[NearbyValues<'_>; 2],
    next: &mut [u32],
    places: &mut [Vec<u32>],
    rows: Range<usize>,
) {
    for row in rows {
        if let Some(cell) = cell_of(axes, values, row) {
            let place = next[cell] as usize;
            places[place / PART][place % PART] = row as u32;
            next[cell] += 1;
        }
    }
}

#[inline(always)]
fn cell_of(axes: &[Steps; 2], values: &[NearbyValues<'_>; 2], row: usize) -> Option<usize> {
    let x = axes[0].of(values[0].at(row))?;
    let y = axes[1].of(values[1].at(row))?;
    Some(x * axes[1].count + y)
}

impl DataStore {
    /// How many rows of a series the pointer has an index for.
    pub(super) fn indexed_rows(&self, series: &NativeRenderSeries) -> usize {
        let indexes = self.point_indexes.borrow();
        let of_series = |index: &&PointIndex| index.source.fields == [&*series.x, &*series.y];
        let rows = indexes.iter().filter(of_series).map(|index| index.length);
        rows.max().unwrap_or(0)
    }

    /// The rows of an unsorted series that can lie in a part of its axes, in their order.
    /// Nothing if an index does not help.
    pub(super) fn rows_near(
        &self,
        layout: &NativePreparedLayout,
        series: &NativePreparedSeries,
        domains: [[f64; 2]; 2],
    ) -> Option<Vec<Range<usize>>> {
        self.with_point_index(layout, series, |index| {
            index
                .is_ready(series)
                .then(|| index.near(domains, series.length))?
        })?
    }

    /// About how many indexed points lie in a part of the axes. Nothing without an index.
    pub(super) fn points_within(
        &self,
        layout: &NativePreparedLayout,
        series: &NativePreparedSeries,
        domains: [[f64; 2]; 2],
    ) -> Option<usize> {
        self.with_point_index(layout, series, |index| {
            let columns = index.is_ready(series).then(|| index.columns(domains))??;
            Some(columns.map(|places| places.len()).sum())
        })?
    }

    /// Prepares the search for points while nothing else happens. Returns whether something is
    /// left to do.
    pub(super) fn index_points_step(&self, layout: &NativePreparedLayout) -> bool {
        layout.series.iter().any(|series| {
            let unsorted = matches!(series.mark, MarkKind::Scatter | MarkKind::Line)
                && !matches!(series.x_direction, Some(1) | Some(-1))
                && native_mark_series(layout, series).is_none();
            unsorted
                && self
                    .with_point_index(layout, series, |index| {
                        let left = index.stage != Stage::Ready;
                        let start = now_ms();
                        while index.stage != Stage::Ready && elapsed_ms(start) < STEP_MS {
                            index.step([&series.x_column, &series.y_column], STEP_POINTS);
                        }
                        left
                    })
                    .unwrap_or(false)
        })
    }

    fn with_point_index<T>(
        &self,
        layout: &NativePreparedLayout,
        series: &NativePreparedSeries,
        use_index: impl FnOnce(&mut PointIndex) -> T,
    ) -> Option<T> {
        let source = PointSource::of(layout, series);
        if series.length < INDEXED_POINTS
            || u32::try_from(series.length).is_err()
            // All points beyond an edge lie on it.
            || source.scales.iter().any(|scale| scale.clamp)
        {
            return None;
        }
        let mut indexes = self.point_indexes.borrow_mut();
        let current = |index: &PointIndex| {
            index.source == source
                && index.length <= series.length
                && series.length - index.length <= RECENT_POINTS.max(index.length / 8)
        };
        if let Some(index) = indexes.iter_mut().find(|index| current(index)) {
            return Some(use_index(index));
        }
        indexes.retain(|index| {
            let used = |series| PointSource::of(layout, series) == index.source;
            index.source != source && layout.series.iter().any(used)
        });
        let columns = [&series.x_column, &series.y_column];
        let mut index = PointIndex::start(source, columns, series.length)?;
        let result = use_index(&mut index);
        indexes.push(index);
        Some(result)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn noise(index: usize) -> f64 {
        ((index as u64).wrapping_mul(2_654_435_761) % 4_294_967_296) as f64 / 4_294_967_296.0
    }

    fn spec(kind: NativeScaleType) -> NativeScaleSpec {
        NativeScaleSpec {
            kind,
            clamp: false,
            reverse: false,
            base: 10.0,
            constant: 1.0,
        }
    }

    fn source(scale: NativeScaleSpec) -> PointSource {
        PointSource {
            fields: Default::default(),
            since: [0; 2],
            scales: [scale; 2],
        }
    }

    fn numbers(values: &[f64]) -> Arc<NumericValues> {
        Arc::new(NumericValues::try_from(values).unwrap())
    }

    #[test]
    fn every_point_of_a_part_is_found() {
        const ROWS: usize = 20_000;
        type Point = fn(usize) -> [f64; 2];
        let points: [(&str, NativeScaleType, Point); 5] = [
            ("spread out", NativeScaleType::Linear, |row| {
                [noise(row), noise(row * 3 + 1)]
            }),
            ("one far away", NativeScaleType::Linear, |row| {
                let far = if row == 77 { 1e12 } else { 0.0 };
                [noise(row) + far, noise(row * 3 + 1) - far]
            }),
            ("with gaps", NativeScaleType::Symlog, |row| {
                let gap = if row % 5 == 0 { f64::NAN } else { 0.0 };
                [noise(row) - 0.5, noise(row * 3 + 1) + gap]
            }),
            ("on powers", NativeScaleType::Log, |row| {
                [
                    10.0_f64.powf(noise(row) * 9.0 - 4.0),
                    noise(row * 3 + 1) - 0.01,
                ]
            }),
            ("on one line", NativeScaleType::Linear, |row| {
                [noise(row), 0.5]
            }),
        ];
        for (name, kind, point) in points {
            let column = |axis: usize| StoredColumn::Numeric {
                values: numbers(&(0..ROWS).map(|row| point(row)[axis]).collect::<Vec<_>>()),
                revision: 0,
            };
            let columns = [column(0), column(1)];
            let scales = [spec(kind); 2];
            let columns = [&columns[0], &columns[1]];
            let mut index = PointIndex::start(source(scales[0]), columns, ROWS - 9).unwrap();
            while index.stage != Stage::Ready {
                index.step(columns, 7001);
            }
            let mut found_few = false;
            for part in 0..200 {
                let [x, y] = point(part * 97 + 1);
                let reach = noise(part) * 0.1;
                let domains = [[x - reach, x + reach], [y - reach * 0.5, y + reach * 0.5]];
                let inside = |row: &usize| {
                    let at = point(*row);
                    let drawn = at
                        .iter()
                        .all(|v| scale::transform(scales[0], *v).is_finite());
                    drawn
                        && (0..2)
                            .all(|axis| (domains[axis][0]..=domains[axis][1]).contains(&at[axis]))
                };
                let Some(ranges) = index.near(domains, ROWS) else {
                    continue;
                };
                assert_eq!(
                    ranges.last(),
                    Some(&(ROWS - 9..ROWS)),
                    "rows without an index"
                );
                assert!(ranges.windows(2).all(|pair| pair[0].end <= pair[1].start));
                let rows: Vec<usize> = ranges.into_iter().flatten().collect();
                let expected: Vec<usize> = (0..ROWS).filter(inside).collect();
                assert!(
                    expected.iter().all(|row| rows.binary_search(row).is_ok()),
                    "{name}"
                );
                found_few |= !expected.is_empty() && rows.len() < ROWS / 20;
            }
            assert!(found_few, "{name}");
            let everything = [[f64::NEG_INFINITY, f64::INFINITY]; 2];
            assert!(index.near(everything, ROWS).is_none());
            // Beyond the last point, though its cell has no end.
            let end = index.extent[0][1];
            let beyond = [
                [end.next_up(), f64::INFINITY],
                [f64::NEG_INFINITY, f64::INFINITY],
            ];
            assert_eq!(index.near(beyond, ROWS - 9), Some(Vec::new()));
            let last = [[end, end], [f64::NEG_INFINITY, f64::INFINITY]];
            assert!(!index.near(last, ROWS - 9).unwrap().is_empty());
            assert!(index.near([[f64::NAN; 2]; 2], ROWS).is_none());
        }
    }

    #[test]
    fn points_at_one_place_need_no_index() {
        let column = StoredColumn::Numeric {
            values: numbers(&[1.0; 100]),
            revision: 0,
        };
        let source = source(spec(NativeScaleType::Linear));
        assert!(PointIndex::start(source, [&column; 2], 100).is_none());
    }
}
