//! Rows of bars, candles, intervals and the like. They are read from the columns when they are
//! needed. What is kept is only what finds the few of them that a view shows.
use super::native_marks::{NativeMarkOptions, NativeMarkRow};
use super::numeric_values::{BlockValue, Blocks, NearbyBlocks};
use super::shown_bars::{BarShape, ShownBars};
use super::*;
use std::sync::Mutex;

/// So many heatmap cells may wait before they are sorted in among the others, at least.
const RECENT_CELLS: usize = 4096;
/// So many rows of a lane share an entry in its index. A view has many lanes, so each of them can
/// only read a few rows for a column of pixels.
const LANE_BLOCK: usize = 16;
/// So many rows per call. V8 replaces its baseline WASM code between calls only.
const SCAN_ROWS: usize = 4096;

#[derive(Clone, Debug)]
pub(super) enum BarBase {
    Value(f64),
    Field(StoredColumn),
    Stack(BarStack),
}

/// Where the bars of one series lie in their stacks.
#[derive(Clone, Debug)]
pub(super) struct BarStack {
    starts: Arc<NumericValues>,
    /// Only where a value counts as its share of the stack. Otherwise it follows from the value.
    ends: Option<Arc<NumericValues>>,
    /// The series on top of this one.
    above: Vec<StackMember>,
}

#[derive(Clone, Debug)]
struct StackMember {
    category: StoredColumn,
    value: StoredColumn,
    /// Not needed where the rows of all members have the same categories.
    order: Option<RowOrder>,
}

/// The rows in the order of their categories.
#[derive(Clone, Debug)]
enum RowOrder {
    AsStored,
    Sorted(Arc<Vec<u32>>),
}

#[derive(Clone, Debug)]
struct MarkScan {
    bounds: DataBounds,
    values: [f64; 2],
    /// The lowest edge above zero in both directions, for log axes.
    lowest: [f64; 2],
    /// Whether the rows are stored in the order of their places.
    sorted: bool,
    /// Whether all rows since the last preparation lie behind the ones before.
    grows: bool,
    last_key: f64,
    last_place: Option<[f64; 2]>,
}

/// The intervals of one lane, by their start.
#[derive(Clone, Debug)]
pub(super) struct IntervalLane {
    y: f64,
    rows: Blocks<LaneRow>,
    farthest: ChunkedMinMaxPyramid,
    shown: LastShown,
}

/// What the last view showed of a dense lane. A live row moves the view very little and lies in the
/// last column of pixels, so nothing else has to be searched again.
#[derive(Debug, Default)]
struct LastShown(Mutex<Option<ShownLane>>);

impl Clone for LastShown {
    /// More rows only come behind the ones that are there.
    fn clone(&self) -> Self {
        Self(Mutex::new(self.lock().clone()))
    }
}

impl LastShown {
    fn lock(&self) -> std::sync::MutexGuard<'_, Option<ShownLane>> {
        self.0
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner)
    }
}

#[derive(Clone, Debug)]
struct ShownLane {
    view: LaneView,
    rows: Arc<Vec<DenseRow>>,
    /// The first place that these rows do not stand for.
    next: usize,
}

/// A row that stands for others, and where the first of them starts.
pub(super) type DenseRow = (NativeMarkRow, f64);

#[derive(Clone, Copy, Debug)]
struct LaneView {
    positions: scale::ScalePositions,
    ends: [f64; 2],
    device_pixel_ratio: f64,
    height: f64,
}

impl LaneView {
    /// Whether everything that this view shows lies in the same place in another one, up to an
    /// eighth of a pixel. All positions move evenly, so the ends tell.
    fn stays_in(&self, other: &Self) -> bool {
        let near = |a: f64, b: f64| ((a - b) * self.device_pixel_ratio).abs() <= 1.0 / 8.0;
        let [old, new] = [self.positions, other.positions];
        old.moves_evenly_to(&new)
            && self.device_pixel_ratio == other.device_pixel_ratio
            && self.height == other.height
            && self.ends.iter().all(|end| near(old.at(*end), new.at(*end)))
            && near(new.at(self.ends[0]), new.at(other.ends[0]))
    }
}

/// All that a view needs of an interval in one place. In the columns it is far apart, and so are
/// the rows of a lane where lanes take turns.
#[derive(Clone, Copy, Debug, Default)]
struct LaneRow {
    start: f64,
    end: f64,
    row: u32,
    color: u32,
}

impl BlockValue for LaneRow {}

#[derive(Clone, Debug)]
pub(super) struct MarkColumns {
    pub(super) mark: MarkKind,
    pub(super) length: usize,
    horizontal: bool,
    x: StoredColumn,
    y: StoredColumn,
    channels: [Option<StoredColumn>; 4],
    color: Option<StoredColumn>,
    colors: usize,
    /// Width and height of cells, or the width of bars in their category.
    size: [f64; 2],
    /// From a category back to the first bar of the group, and from there to this one.
    shift: [f64; 2],
    base: BarBase,
    scan: MarkScan,
    order: RowOrder,
    /// Two samples per place, the lower and the upper edge: of all rows or of the bars above the
    /// baseline, and of the bars below it.
    extremes: [ChunkedMinMaxPyramid; 2],
    lanes: Vec<Arc<IntervalLane>>,
    /// How many rows `order` stands for.
    ordered: usize,
    /// How many of all rows are in `order` or `recent`.
    placed: usize,
    /// Heatmap cells that came since, sorted among themselves.
    recent: Vec<u32>,
    /// What cells are sorted by before their place.
    strips: Option<CellStrips>,
    /// Of bars around a circle.
    shown: Option<Arc<ShownBars>>,
}

/// What `MarkColumns::prepare` needs besides the columns.
pub(super) struct MarkSource<'a> {
    pub(super) series: &'a NativeRenderSeries,
    pub(super) options: &'a NativeMarkOptions,
    pub(super) store: &'a DataStore,
    /// See `NativeRenderData::arriving`.
    pub(super) arriving: bool,
    pub(super) horizontal: bool,
    pub(super) category_counts: [Option<usize>; 2],
    pub(super) size: [f64; 2],
    pub(super) shift: [f64; 2],
    pub(super) base: BarBase,
    /// Of bars around a circle.
    pub(super) shape: Option<BarShape>,
}

enum Invalid {
    Category,
    Color,
    Overflow,
    Reversed,
    Order,
    DuplicateBar,
    DuplicateCell,
}

impl Invalid {
    #[cold]
    fn error(self, mark: MarkKind, series: &str, row: usize) -> KvickError {
        KvickError::message(match self {
            Self::Category => format!("Category code outside dictionary in {series} row {row}"),
            Self::Color if mark == MarkKind::Interval => {
                format!("Invalid interval palette index in {series} row {row}")
            }
            Self::Color => format!("Invalid palette index in {series} row {row}"),
            Self::Overflow => "Bar stack overflowed".into(),
            Self::Reversed => format!("Reversed interval in series {series} row {row}"),
            Self::Order => format!("Invalid interval ordering in series {series} row {row}"),
            Self::DuplicateBar => {
                format!("Bar series {series} has duplicate categories; aggregate explicitly")
            }
            Self::DuplicateCell => "Duplicate heatmap cell; aggregate explicitly".into(),
        })
    }
}

impl RowOrder {
    #[inline(always)]
    fn row(&self, place: usize) -> usize {
        match self {
            Self::AsStored => place,
            Self::Sorted(rows) => rows.get(place).map_or(usize::MAX, |row| *row as usize),
        }
    }

    fn len(&self, length: usize) -> usize {
        match self {
            Self::AsStored => length,
            Self::Sorted(rows) => rows.len(),
        }
    }
}

impl StackMember {
    /// The value at the category of row `row` of a series below.
    fn value(&self, row: usize, category: f64) -> f64 {
        let Some(order) = &self.order else {
            return self.value.value_at(row);
        };
        let at = |place: usize| self.category.value_at(order.row(place));
        let length = order.len(self.category.length());
        let place = partition(0..length, |place| at(place) < category);
        if place < length && at(place) == category {
            self.value.value_at(order.row(place))
        } else {
            f64::NAN
        }
    }
}

/// The first of the sorted `places` for which `before` does not hold.
fn partition(places: Range<usize>, before: impl Fn(usize) -> bool) -> usize {
    let (mut start, mut end) = (places.start, places.end.max(places.start));
    while start < end {
        let middle = start + (end - start) / 2;
        if before(middle) {
            start = middle + 1;
        } else {
            end = middle;
        }
    }
    start
}

/// The same for an end that is probably near the start.
fn gallop(places: Range<usize>, before: impl Fn(usize) -> bool) -> usize {
    let start = places.start;
    gallop_from(places, start, before)
}

/// The same for an end that is probably near `guess`.
pub(super) fn gallop_from(
    places: Range<usize>,
    guess: usize,
    before: impl Fn(usize) -> bool,
) -> usize {
    let mut start = guess.clamp(places.start, places.end.max(places.start));
    let mut reach = 1;
    if start > places.start && !before(start - 1) {
        let mut end = start - 1;
        while end >= places.start + reach && !before(end - reach) {
            end -= reach;
            reach *= 2;
        }
        return partition(
            (end + 1).saturating_sub(reach).max(places.start)..end,
            before,
        );
    }
    while start + reach <= places.end && before(start + reach - 1) {
        start += reach;
        reach *= 2;
    }
    partition(start..(start + reach - 1).min(places.end), before)
}

fn memory_full<E>(_: E) -> KvickError {
    KvickError::message(MEMORY_FULL)
}

/// The rows that have a place, sorted by it and then by row.
fn sorted_rows(
    length: usize,
    place: impl Fn(usize) -> Option<[f64; 2]>,
) -> KvickResult<Vec<([f64; 2], u32)>> {
    let mut rows = Vec::new();
    rows.try_reserve_exact(length).map_err(memory_full)?;
    rows.extend((0..length).filter_map(|row| Some((place(row)?, row as u32))));
    // Stable and quick for rows that consist of sorted parts.
    rows.sort_by(|a, b| compare_places(a.0, b.0));
    Ok(rows)
}

fn compare_places(a: [f64; 2], b: [f64; 2]) -> std::cmp::Ordering {
    a[0].total_cmp(&b[0]).then_with(|| a[1].total_cmp(&b[1]))
}

/// Narrow columns, and the rows in them, by which many cells are in order. If hardly any cells lie
/// exactly above each other, the cells of a small part of the chart are found much quicker.
#[derive(Clone, Copy, Debug)]
struct CellStrips {
    start: [f64; 2],
    per_unit: [f64; 2],
}

impl CellStrips {
    /// The number of a column stands before the number of a row in the upper half of a key.
    fn new(scan: &MarkScan, size: [f64; 2]) -> (Self, u32) {
        /// So many columns lie next to each other in a cell.
        const PER_CELL: f64 = 16.0;
        let bounds = &scan.bounds;
        let [width, height] = [bounds.x_max - bounds.x_min, bounds.y_max - bounds.y_min]
            .map(|extent| extent.max(f64::MIN_POSITIVE));
        let columns = (width / size[0] * PER_CELL).clamp(1.0, 65_535.0).floor();
        let columns = if columns.is_finite() { columns } else { 1.0 };
        let rows = (u32::MAX / (columns as u32 + 1)) - 1;
        let strips = Self {
            start: [bounds.x_min, bounds.y_min],
            per_unit: [columns / width, f64::from(rows) / height],
        };
        (strips, rows + 1)
    }

    /// The column and row of a place. Those before the first lie in it.
    #[inline(always)]
    fn at(&self, place: [f64; 2]) -> [u32; 2] {
        [0, 1].map(|axis| ((place[axis] - self.start[axis]) * self.per_unit[axis]) as u32)
    }
}

/// By strip, then by place.
fn compare_cells(strips: Option<CellStrips>, a: [f64; 2], b: [f64; 2]) -> std::cmp::Ordering {
    strips
        .map_or(std::cmp::Ordering::Equal, |strips| {
            strips.at(a).cmp(&strips.at(b))
        })
        .then_with(|| compare_places(a, b))
}

/// The bar series that share a stack, in the order in which they are drawn.
pub(super) struct StackSource<'a> {
    pub(super) series: &'a NativeRenderSeries,
    pub(super) horizontal: bool,
    pub(super) percent: bool,
}

impl StackSource<'_> {
    fn columns<'a>(&self, store: &'a DataStore) -> [&'a StoredColumn; 2] {
        let [x, y] = [&self.series.x, &self.series.y].map(|field| &store.columns[field]);
        if self.horizontal { [y, x] } else { [x, y] }
    }

    fn category(&self) -> &str {
        if self.horizontal {
            &self.series.y
        } else {
            &self.series.x
        }
    }
}

/// `previous` gives the stack of a series that now has more rows but no other change.
pub(super) fn prepare_stack<'a>(
    members: &[StackSource<'_>],
    store: &DataStore,
    previous: impl Fn(&str) -> Option<&'a MarkColumns>,
) -> KvickResult<Vec<BarStack>> {
    let columns: Vec<_> = members.iter().map(|member| member.columns(store)).collect();
    let aligned = members
        .windows(2)
        .all(|pair| pair[0].category() == pair[1].category());
    let length = members.iter().map(|m| m.series.length).max().unwrap_or(0);
    // The rows of these have their own categories, so what is there stays as it is.
    let before: Option<Vec<&BarStack>> = members
        .iter()
        .map(|member| match &previous(&member.series.id)?.base {
            BarBase::Stack(stack) if aligned => Some(stack),
            _ => None,
        })
        .collect();
    let done = before
        .as_ref()
        .map_or(0, |stacks| stacks.first().map_or(0, |s| s.starts.len()));
    let before = before.filter(|stacks| stacks.iter().all(|stack| stack.starts.len() == done));
    let done = if before.is_some() { done } else { 0 };
    let mut starts: Vec<NumericValues> = match &before {
        Some(stacks) => stacks.iter().map(|s| (*s.starts).clone()).collect(),
        None => vec![NumericValues::default(); members.len()],
    };
    let mut ends: Vec<Option<NumericValues>> = members
        .iter()
        .enumerate()
        .map(|(index, member)| {
            member.percent.then(|| {
                let before = before
                    .as_ref()
                    .and_then(|stacks| stacks[index].ends.as_ref());
                before.map(|ends| (**ends).clone()).unwrap_or_default()
            })
        })
        .collect();

    // Without shared rows, the categories of all members in one sorted list.
    let mut categories: Vec<f64> = Vec::new();
    if !aligned {
        for (member, [category, value]) in members.iter().zip(&columns) {
            let (category, value) = (NearbyValues::new(category), NearbyValues::new(value));
            categories.extend(
                (0..member.series.length)
                    .filter(|row| value.at(*row).is_finite())
                    .map(|row| category.at(row))
                    .filter(|category| category.is_finite()),
            );
        }
        categories.sort_by(f64::total_cmp);
        categories.dedup();
    }
    let part = if aligned { SCAN_ROWS } else { length.max(1) };
    let mut totals = vec![[0.0_f64; 2]; if aligned { part } else { categories.len() }];
    let mut sums = totals.clone();
    let mut parts = [Vec::new(), Vec::new()];
    let percent = members.iter().any(|member| member.percent);
    let mut first = done;
    while first < length {
        let rows = first..(first + part).min(length);
        sums.fill([0.0; 2]);
        let categories = (!aligned).then_some(categories.as_slice());
        if percent {
            totals.fill([0.0; 2]);
            for [category, value] in &columns {
                add_stack_totals(category, value, rows.clone(), categories, &mut totals);
            }
            if totals.iter().flatten().any(|total| !total.is_finite()) {
                return Err(KvickError::message("Bar stack total overflowed"));
            }
        }
        for (index, [category, value]) in columns.iter().enumerate() {
            let rows = rows.start..rows.end.min(members[index].series.length);
            let totals = members[index].percent.then_some(totals.as_slice());
            let places = (rows, categories);
            if !stack_values(category, value, places, totals, &mut sums, &mut parts) {
                return Err(KvickError::message("Bar stack overflowed"));
            }
            let append = |column: &mut NumericValues, part: &[f64]| {
                column
                    .append(part.len(), numeric_values::copy_slice(part))
                    .map_err(memory_full)
            };
            append(&mut starts[index], &parts[0])?;
            if let Some(ends) = &mut ends[index] {
                append(ends, &parts[1])?;
            }
        }
        first = rows.end;
    }

    let tops: Vec<StackMember> = columns
        .iter()
        .zip(members)
        .map(|([category, value], member)| {
            Ok(StackMember {
                category: (*category).clone(),
                value: (*value).clone(),
                order: if aligned {
                    None
                } else {
                    let rows = sorted_rows(member.series.length, |row| {
                        let place = category.value_at(row);
                        (place.is_finite() && value.value_at(row).is_finite())
                            .then_some([place, 0.0])
                    })?;
                    Some(RowOrder::Sorted(Arc::new(
                        rows.into_iter().map(|(_, row)| row).collect(),
                    )))
                },
            })
        })
        .collect::<KvickResult<_>>()?;
    Ok(starts
        .into_iter()
        .zip(ends)
        .enumerate()
        .map(|(index, (starts, ends))| BarStack {
            starts: Arc::new(starts),
            ends: ends.map(Arc::new),
            above: tops[index + 1..].to_vec(),
        })
        .collect())
}

/// Where the sums of a row are: with its category, or with the row itself.
#[inline(always)]
fn stack_slot(
    row: usize,
    category: f64,
    first: usize,
    categories: Option<&[f64]>,
    near: &mut usize,
) -> usize {
    let Some(categories) = categories else {
        return row - first;
    };
    if categories.get(*near) != Some(&category) {
        *near = categories.partition_point(|value| *value < category);
    }
    *near += 1;
    *near - 1
}

#[inline(never)]
fn add_stack_totals(
    category: &StoredColumn,
    value: &StoredColumn,
    rows: Range<usize>,
    categories: Option<&[f64]>,
    totals: &mut [[f64; 2]],
) {
    let (category, value) = (NearbyValues::new(category), NearbyValues::new(value));
    let mut near = 0;
    for row in rows.clone() {
        let (category, value) = (category.at(row), value.at(row));
        if category.is_finite() && value.is_finite() {
            let slot = stack_slot(row, category, rows.start, categories, &mut near);
            totals[slot][usize::from(value < 0.0)] += value.abs();
        }
    }
}

/// Writes the starts and the ends of the bars into `parts`. Rows without a bar get no number.
#[inline(never)]
fn stack_values(
    category: &StoredColumn,
    value: &StoredColumn,
    (rows, categories): (Range<usize>, Option<&[f64]>),
    totals: Option<&[[f64; 2]]>,
    sums: &mut [[f64; 2]],
    parts: &mut [Vec<f64>; 2],
) -> bool {
    let (category, value) = (NearbyValues::new(category), NearbyValues::new(value));
    let [starts, ends] = parts;
    starts.clear();
    ends.clear();
    let mut near = 0;
    let mut finite = true;
    for row in rows.clone() {
        let (category, mut value) = (category.at(row), value.at(row));
        let mut edges = [f64::NAN; 2];
        if category.is_finite() && value.is_finite() {
            let slot = stack_slot(row, category, rows.start, categories, &mut near);
            let sign = usize::from(value < 0.0);
            if let Some(totals) = totals {
                let total = totals[slot][sign];
                value = if total == 0.0 { 0.0 } else { value / total };
            }
            let sum = &mut sums[slot][sign];
            edges = [*sum, *sum + value];
            *sum += value;
            finite &= edges[1].is_finite();
        }
        starts.push(edges[0]);
        ends.push(edges[1]);
    }
    finite
}

impl MarkColumns {
    pub(super) fn size(&self) -> [f64; 2] {
        self.size
    }

    pub(super) fn prepare(source: MarkSource<'_>, previous: Option<&Self>) -> KvickResult<Self> {
        let MarkSource {
            series,
            options,
            store,
            arriving,
            horizontal,
            category_counts,
            size,
            shift,
            base,
            shape,
        } = source;
        let mark = series.mark;
        let column = |name: &Option<String>| {
            let name = name.as_ref()?;
            store.columns.get(name).cloned()
        };
        let channels = match mark {
            MarkKind::Interval => [column(&options.x2), None, None, None],
            MarkKind::Heatmap => [column(&options.value), None, None, None],
            MarkKind::Candlestick | MarkKind::Ohlc => {
                let [open, low, high] = [&options.open, &options.low, &options.high].map(column);
                [low, high, open, None]
            }
            MarkKind::Boxplot => {
                [&options.low, &options.high, &options.q1, &options.q3].map(column)
            }
            MarkKind::Errorbar => [column(&options.low), column(&options.high), None, None],
            _ => [None, None, None, None],
        };
        let start = previous.map_or(0, |previous| previous.length);
        let mut columns = Self {
            mark,
            length: series.length,
            horizontal,
            x: store.columns[&series.x].clone(),
            y: store.columns[&series.y].clone(),
            channels,
            color: column(&options.color_field),
            colors: options.colors.len(),
            size,
            shift,
            base,
            scan: previous.map_or_else(MarkScan::new, |previous| previous.scan.clone()),
            order: RowOrder::AsStored,
            extremes: Default::default(),
            lanes: Vec::new(),
            ordered: series.length,
            placed: series.length,
            recent: Vec::new(),
            strips: None,
            shown: None,
        };
        columns.scan.grows = true;
        let mut lanes = LaneBuilder::default();
        if mark == MarkKind::Interval
            && let Some(previous) = previous
        {
            lanes.lanes = previous.lanes.clone();
        }

        let mut scan = columns.scan.clone();
        let reader = MarkReader::new(&columns);
        let mut first = start;
        while first < columns.length {
            let rows = first..(first + SCAN_ROWS).min(columns.length);
            first = rows.end;
            scan_rows(&reader, category_counts, &mut scan, &mut lanes, rows)
                .map_err(|(row, invalid)| invalid.error(mark, &series.id, row))?;
            if lanes.waiting >= WAITING_INTERVALS {
                lanes.take_in(&reader)?;
            }
        }
        if mark == MarkKind::Interval {
            let lanes = lanes.finish(&reader)?;
            columns.scan = scan;
            columns.lanes = lanes;
            return Ok(columns);
        }

        if let Some(shape) = shape {
            let place = |row| {
                let (x, y) = (reader.x.at(row), reader.y.at(row));
                [super::native_polar::bar_start(options, shape.width, x), y]
            };
            let previous = previous.and_then(|previous| previous.shown.as_deref());
            let shown = ShownBars::update(previous, columns.length, shape, place);
            columns.shown = Some(Arc::new(shown));
            columns.scan = scan;
            return Ok(columns);
        }

        if mark == MarkKind::Heatmap && !scan.sorted {
            columns.scan = scan;
            if arriving && let Some(previous) = previous {
                // Sorting some in takes about as long as sorting all of them once.
                columns.order = previous.order.clone();
                columns.ordered = previous.ordered;
                columns.placed = previous.placed;
                columns.recent = previous.recent.clone();
                columns.strips = previous.strips;
                return Ok(columns);
            }
            let cells =
                order_cells(&MarkReader::new(&columns), previous).map_err(|error| match error {
                    CellError::Memory => memory_full(()),
                    CellError::Duplicate(row) => {
                        Invalid::DuplicateCell.error(mark, &series.id, row)
                    }
                })?;
            columns.order = cells.order;
            columns.ordered = cells.ordered;
            columns.recent = cells.recent;
            columns.strips = cells.strips;
            return Ok(columns);
        }

        // Places from `kept` on have to be indexed again.
        let mut kept = 0;
        let order = if scan.sorted {
            kept = start;
            RowOrder::AsStored
        } else {
            match previous.map(|previous| &previous.order) {
                Some(RowOrder::Sorted(before)) if scan.grows => {
                    kept = before.len();
                    let mut rows = Vec::clone(before);
                    rows.try_reserve(columns.length - start)
                        .map_err(memory_full)?;
                    rows.extend(
                        (start..columns.length)
                            .filter(|row| reader.place_of_row(*row).is_some())
                            .map(|row| row as u32),
                    );
                    RowOrder::Sorted(Arc::new(rows))
                }
                _ => {
                    let rows = sorted_rows(columns.length, |row| reader.place_of_row(row))?;
                    for pair in rows.windows(2) {
                        if let Some(invalid) = duplicate(mark, pair[0].0, pair[1].0) {
                            return Err(invalid.error(mark, &series.id, pair[1].1 as usize));
                        }
                    }
                    RowOrder::Sorted(Arc::new(rows.into_iter().map(|(_, row)| row).collect()))
                }
            }
        };
        let places = order.len(columns.length);
        // The cells of a heatmap are only searched.
        let extremes = (mark != MarkKind::Heatmap).then(|| {
            [false, true].map(|below| {
                // Samples come in pairs, and blocks begin with a pair.
                let mut upper = f64::NAN;
                let edge = |sample: usize| {
                    if !sample.is_multiple_of(2) {
                        return upper;
                    }
                    let edges = reader.edges(order.row(sample / 2), below);
                    upper = edges[1];
                    edges[0]
                };
                match previous.filter(|_| kept > 0) {
                    Some(previous) => {
                        previous.extremes[usize::from(below)].appended(edge, kept * 2, places * 2)
                    }
                    None => ChunkedMinMaxPyramid::default().appended(edge, 0, places * 2),
                }
            })
        });
        columns.scan = scan;
        columns.order = order;
        columns.extremes = extremes.unwrap_or_default();
        Ok(columns)
    }

    /// Whether all rows are in order. Otherwise more were about to come.
    pub(super) fn has_order(&self) -> bool {
        self.placed == self.length
    }

    pub(super) fn bounds(&self) -> Option<DataBounds> {
        self.scan.bounds.is_valid().then_some(self.scan.bounds)
    }

    pub(super) fn value_domain(&self) -> [f64; 2] {
        self.scan.values
    }

    /// How much of its category a bar takes.
    pub(super) fn width(&self) -> f64 {
        if self.mark == MarkKind::Bar {
            self.size[0]
        } else {
            0.0
        }
    }

    /// The width and the height of heatmap cells.
    pub(super) fn cell_size(&self) -> [f64; 2] {
        self.size
    }

    /// The lowest edge above zero, across or upright.
    pub(super) fn lowest_edge(&self, dimension: usize) -> Option<f64> {
        Some(self.scan.lowest[dimension]).filter(|value| value.is_finite())
    }

    pub(super) fn row(&self, index: usize) -> Option<NativeMarkRow> {
        MarkReader::new(self).row(index)
    }

    #[cfg(test)]
    pub(super) fn recent_cells(&self) -> usize {
        self.recent.len()
    }

    /// What each dense lane keeps for the next view.
    #[cfg(test)]
    pub(super) fn shown_lanes(&self) -> Vec<Arc<Vec<DenseRow>>> {
        let shown = |lane: &Arc<IntervalLane>| Some(lane.shown.lock().as_ref()?.rows.clone());
        self.lanes.iter().filter_map(shown).collect()
    }

    #[cfg(test)]
    pub(super) fn is_sorted(&self) -> bool {
        matches!(self.order, RowOrder::AsStored)
    }
}

impl MarkScan {
    fn new() -> Self {
        Self {
            bounds: DataBounds::empty(),
            values: [f64::INFINITY, f64::NEG_INFINITY],
            lowest: [f64::INFINITY; 2],
            sorted: true,
            grows: true,
            last_key: f64::NEG_INFINITY,
            last_place: None,
        }
    }

    #[inline(always)]
    fn include(&mut self, row: &NativeMarkRow, mark: MarkKind) {
        let [left, bottom, right, top] = row.rect;
        self.bounds.x_min = self.bounds.x_min.min(left);
        self.bounds.y_min = self.bounds.y_min.min(bottom);
        self.bounds.x_max = self.bounds.x_max.max(right);
        self.bounds.y_max = self.bounds.y_max.max(top);
        for (lowest, edges) in self.lowest.iter_mut().zip([[left, right], [bottom, top]]) {
            for edge in edges {
                if edge > 0.0 && edge < *lowest {
                    *lowest = edge;
                }
            }
        }
        if matches!(mark, MarkKind::Heatmap | MarkKind::PolarBar) {
            self.values[0] = self.values[0].min(row.values[0]);
            self.values[1] = self.values[1].max(row.values[0]);
        }
    }
}

enum CellError {
    Memory,
    Duplicate(usize),
}

/// The rows of all cells by their place, how many rows that covers, and the few that came since.
struct OrderedCells {
    order: RowOrder,
    ordered: usize,
    recent: Vec<u32>,
    strips: Option<CellStrips>,
}

/// Rows, and what they are sorted by before their place.
type SortedCells = (Vec<u32>, Option<CellStrips>);

#[inline(never)]
fn order_cells(
    reader: &MarkReader<'_>,
    previous: Option<&MarkColumns>,
) -> Result<OrderedCells, CellError> {
    let length = reader.columns.length;
    let known = previous.map_or(0, |previous| previous.placed);
    let sorted = |(rows, strips): SortedCells| {
        Ok(OrderedCells {
            order: RowOrder::Sorted(Arc::new(rows)),
            ordered: length,
            recent: Vec::new(),
            strips,
        })
    };
    let few = previous.is_some_and(|previous| {
        previous.recent.len() + length - known <= RECENT_CELLS.max(previous.ordered / 32)
    });
    if !few && let Some(cells) = order_regular_cells(reader)? {
        return sorted(cells);
    }
    let Some(previous) = previous.filter(|_| few || length - known < known / 4) else {
        return sorted(sort_cells(reader)?);
    };
    let mut added = Vec::new();
    added
        .try_reserve_exact(length - known)
        .map_err(|_| CellError::Memory)?;
    added.extend((known..length).filter_map(|row| Some((reader.place_of_row(row)?, row as u32))));
    let strips = previous.strips;
    // Stable and quick for rows that consist of sorted parts.
    added.sort_by(|a, b| compare_cells(strips, a.0, b.0));
    for pair in added.windows(2) {
        if pair[0].0 == pair[1].0 {
            return Err(CellError::Duplicate(pair[1].1 as usize));
        }
    }

    let place = |row: usize| [reader.x.at(row), reader.y.at(row)];
    let ordered = previous.order.len(previous.ordered);
    let old = |at: usize| previous.order.row(at);
    let recent = merge_cells(
        strips,
        place,
        |at| previous.recent[at] as usize,
        previous.recent.len(),
        &added,
    )?;
    // Even if they stay apart, no two may have the same place.
    let mut near = 0;
    for (new, row) in &added {
        near = gallop(near..ordered, |at| {
            compare_cells(strips, place(old(at)), *new).is_lt()
        });
        if near < ordered && place(old(near)) == *new {
            return Err(CellError::Duplicate(*row as usize));
        }
    }
    if recent.len() <= RECENT_CELLS.max(ordered / 32) {
        return Ok(OrderedCells {
            order: previous.order.clone(),
            ordered: previous.ordered,
            recent,
            strips,
        });
    }
    let recent: Vec<_> = recent
        .into_iter()
        .map(|row| (place(row as usize), row))
        .collect();
    sorted((merge_cells(strips, place, old, ordered, &recent)?, strips))
}

/// The rows of regular cells by their place. Each goes where its column and row say, without a
/// comparison. Nothing if the cells are not that regular.
fn order_regular_cells(reader: &MarkReader<'_>) -> Result<Option<SortedCells>, CellError> {
    let length = reader.columns.length;
    let Some(lattice) = super::cell_scene::find_lattice(reader.columns) else {
        return Ok(None);
    };
    let [across, upright] = lattice.size;
    let [start, per_unit] = lattice.strips();
    if across * upright > length / 2 * 3 {
        return Ok(None);
    }
    let mut table = RegularCells {
        lattice,
        rows: Vec::new(),
        middles: [vec![f64::NAN; across], vec![f64::NAN; upright]],
        filled: 0,
    };
    table
        .rows
        .try_reserve_exact(across * upright)
        .map_err(|_| CellError::Memory)?;
    table.rows.resize(across * upright, u32::MAX);
    for start in (0..length).step_by(SCAN_ROWS) {
        if !table.add(reader, start..(start + SCAN_ROWS).min(length))? {
            return Ok(None);
        }
    }
    let RegularCells {
        mut rows, filled, ..
    } = table;
    if filled < rows.len() {
        rows.retain(|row| *row != u32::MAX);
    }
    Ok(Some((rows, Some(CellStrips { start, per_unit }))))
}

struct RegularCells {
    lattice: crate::geometry::Lattice,
    /// The row of each cell, one column after the other.
    rows: Vec<u32>,
    /// Exactly where the columns and rows are. Searches compare these.
    middles: [Vec<f64>; 2],
    filled: usize,
}

impl RegularCells {
    /// Returns false for a cell that lies elsewhere.
    #[inline(never)]
    fn add(&mut self, reader: &MarkReader<'_>, rows: Range<usize>) -> Result<bool, CellError> {
        for row in rows {
            let Some(place) = reader.place_of_row(row) else {
                continue;
            };
            let Some(cell) = self.lattice.cell(place) else {
                return Ok(false);
            };
            for axis in 0..2 {
                let middle = &mut self.middles[axis][cell[axis]];
                if middle.is_nan() {
                    *middle = place[axis];
                } else if *middle != place[axis] {
                    return Ok(false);
                }
            }
            let known = &mut self.rows[cell[0] * self.lattice.size[1] + cell[1]];
            if *known != u32::MAX {
                return Err(CellError::Duplicate(row));
            }
            *known = row as u32;
            self.filled += 1;
        }
        Ok(true)
    }
}

/// The rows of cells at any place by that place.
fn sort_cells(reader: &MarkReader<'_>) -> Result<SortedCells, CellError> {
    let columns = reader.columns;
    let (strips, rows_per_column) = CellStrips::new(&columns.scan, columns.size);
    // Numbers sort much faster than places. Their upper half is the strip that the cell lies in, the
    // lower one is its row.
    let mut keys: Vec<u64> = Vec::new();
    keys.try_reserve_exact(columns.length)
        .map_err(|_| CellError::Memory)?;
    for first in (0..columns.length).step_by(SCAN_ROWS) {
        let rows = first..(first + SCAN_ROWS).min(columns.length);
        add_cell_keys(reader, &strips, rows_per_column, rows, &mut keys);
    }
    keys.sort_unstable();
    let mut rows = Vec::new();
    rows.try_reserve_exact(keys.len())
        .map_err(|_| CellError::Memory)?;
    rows.extend(keys.iter().map(|key| *key as u32));
    let place = |row: u32| [reader.x.at(row as usize), reader.y.at(row as usize)];
    let mut next = 0;
    while next < rows.len() {
        let near = keys[next] >> 32;
        let same = keys[next..].iter().take_while(|key| **key >> 32 == near);
        let end = next + same.count();
        if end > next + 1 {
            let rows = &mut rows[next..end];
            rows.sort_by(|a, b| compare_places(place(*a), place(*b)));
            for pair in rows.windows(2) {
                if place(pair[0]) == place(pair[1]) {
                    return Err(CellError::Duplicate(pair[1] as usize));
                }
            }
        }
        next = end;
    }
    Ok((rows, Some(strips)))
}

#[inline(never)]
fn add_cell_keys(
    reader: &MarkReader<'_>,
    strips: &CellStrips,
    rows_per_column: u32,
    rows: Range<usize>,
    keys: &mut Vec<u64>,
) {
    keys.extend(rows.filter_map(|row| {
        let [across, upright] = strips.at(reader.place_of_row(row)?);
        let strip = u64::from(across) * u64::from(rows_per_column) + u64::from(upright);
        Some(strip << 32 | row as u64)
    }));
}

/// Sorts a few cells in among many.
fn merge_cells(
    strips: Option<CellStrips>,
    place: impl Fn(usize) -> [f64; 2],
    old: impl Fn(usize) -> usize,
    length: usize,
    added: &[([f64; 2], u32)],
) -> Result<Vec<u32>, CellError> {
    let mut rows = Vec::new();
    rows.try_reserve_exact(length + added.len())
        .map_err(|_| CellError::Memory)?;
    let mut done = 0;
    for (new, row) in added {
        let next = gallop(done..length, |at| {
            compare_cells(strips, place(old(at)), *new).is_lt()
        });
        if next < length && place(old(next)) == *new {
            return Err(CellError::Duplicate(*row as usize));
        }
        rows.extend((done..next).map(|at| old(at) as u32));
        rows.push(*row);
        done = next;
    }
    rows.extend((done..length).map(|at| old(at) as u32));
    Ok(rows)
}

fn duplicate(mark: MarkKind, a: [f64; 2], b: [f64; 2]) -> Option<Invalid> {
    match mark {
        MarkKind::Bar if a[0] == b[0] => Some(Invalid::DuplicateBar),
        MarkKind::Heatmap if a == b => Some(Invalid::DuplicateCell),
        _ => None,
    }
}

#[inline(never)]
fn scan_rows(
    reader: &MarkReader<'_>,
    category_counts: [Option<usize>; 2],
    scan: &mut MarkScan,
    lanes: &mut LaneBuilder,
    rows: Range<usize>,
) -> Result<(), (usize, Invalid)> {
    let mark = reader.columns.mark;
    for index in rows {
        let (x, y) = (reader.x.at(index), reader.y.at(index));
        let finite = x.is_finite() && y.is_finite();
        if finite {
            for (count, value) in category_counts.into_iter().zip([x, y]) {
                if let Some(count) = count
                    && (value.fract() != 0.0 || value < 0.0 || value >= count as f64)
                {
                    return Err((index, Invalid::Category));
                }
            }
        }
        let row = if finite {
            reader.read(index).map_err(|invalid| (index, invalid))?
        } else {
            None
        };
        if let Some(row) = &row {
            scan.include(row, mark);
        }
        if mark == MarkKind::Interval {
            if row.is_some() {
                lanes.push(x, y, index as u32);
            }
            continue;
        }
        if mark == MarkKind::PolarBar {
            continue;
        }
        let key = if reader.columns.horizontal { y } else { x };
        if key >= scan.last_key {
            scan.last_key = key;
        } else {
            scan.sorted = false;
        }
        // Cells are searched by their place, so a row without one must not lie between them.
        if row.is_none() && mark == MarkKind::Heatmap {
            scan.sorted = false;
        }
        // Two bars at one place are wrong even if one of them has no baseline.
        if row.is_none() && !(finite && mark == MarkKind::Bar) {
            continue;
        }
        let place = [key, y];
        match scan.last_place {
            Some(last) if compare_places(place, last).is_lt() => {
                scan.sorted = false;
                scan.grows = false;
            }
            Some(last) => {
                if let Some(invalid) = duplicate(mark, last, place) {
                    return Err((index, invalid));
                }
                scan.last_place = Some(place);
            }
            None => scan.last_place = Some(place),
        }
    }
    Ok(())
}

/// So many intervals wait for their lanes. All at once would need large pieces of memory, and there
/// may be none left.
const WAITING_INTERVALS: usize = if cfg!(test) { 1 << 10 } else { 1 << 19 };

#[derive(Default)]
struct LaneBuilder {
    lanes: Vec<Arc<IntervalLane>>,
    /// The start and the number of the rows that each lane gets.
    added: Vec<Vec<(f64, u32)>>,
    waiting: usize,
    /// Lanes that got rows out of order. They are sorted at the end.
    unsorted: Vec<bool>,
    by_y: HashMap<u64, usize>,
    last: usize,
}

impl LaneBuilder {
    fn push(&mut self, x: f64, y: f64, row: u32) {
        // The zero with a sign is the same lane.
        let y = y + 0.0;
        let near = [self.last + 1, self.last]
            .into_iter()
            .find(|index| self.lanes.get(*index).is_some_and(|lane| lane.y == y));
        let index = near.unwrap_or_else(|| {
            if self.by_y.len() < self.lanes.len() {
                let lanes = self.lanes.iter().enumerate();
                self.by_y = lanes.map(|(at, lane)| (lane.y.to_bits(), at)).collect();
            }
            *self.by_y.entry(y.to_bits()).or_insert_with(|| {
                self.lanes.push(Arc::new(IntervalLane::new(y)));
                self.lanes.len() - 1
            })
        });
        self.last = index;
        if self.added.len() <= index {
            self.added.resize_with(index + 1, Vec::new);
        }
        self.added[index].push((x, row));
        self.waiting += 1;
    }

    /// Moves the rows that wait into their lanes.
    #[inline(never)]
    fn take_in(&mut self, reader: &MarkReader<'_>) -> KvickResult<()> {
        self.waiting = 0;
        self.unsorted.resize(self.lanes.len(), false);
        let mut rows: Vec<LaneRow> = Vec::new();
        let lanes = self.lanes.iter_mut().zip(&mut self.unsorted);
        for ((lane, unsorted), added) in lanes.zip(&mut self.added) {
            if added.is_empty() {
                continue;
            }
            rows.clear();
            rows.try_reserve(added.len()).map_err(memory_full)?;
            rows.extend(added.drain(..).map(|(start, row)| {
                LaneRow {
                    start,
                    end: reader.interval_end(row as usize),
                    row,
                    color: reader
                        .color
                        .as_ref()
                        .map_or(0, |color| color.at(row as usize) as u32),
                }
            }));
            // Most of it stays in blocks that the lane before has as well.
            let lane = Arc::make_mut(lane);
            let last = lane.rows.len().checked_sub(1);
            let last = last.and_then(|last| lane.rows.get(last));
            *unsorted |= !rows.is_sorted_by(|a, b| a.start <= b.start)
                || last.is_some_and(|last| last.start > rows[0].start);
            lane.append(&rows, !*unsorted)?;
        }
        Ok(())
    }

    #[inline(never)]
    fn finish(mut self, reader: &MarkReader<'_>) -> KvickResult<Vec<Arc<IntervalLane>>> {
        self.take_in(reader)?;
        for (lane, unsorted) in self.lanes.iter_mut().zip(self.unsorted) {
            if !unsorted {
                continue;
            }
            let lane = Arc::make_mut(lane);
            let mut rows = Vec::new();
            rows.try_reserve_exact(lane.rows.len())
                .map_err(memory_full)?;
            rows.extend(lane.rows.iter());
            rows.sort_by(|a, b| a.start.total_cmp(&b.start));
            *lane = IntervalLane::new(lane.y);
            lane.append(&rows, true)?;
        }
        self.lanes.sort_by(|a, b| a.y.total_cmp(&b.y));
        Ok(self.lanes)
    }
}

impl IntervalLane {
    fn new(y: f64) -> Self {
        Self {
            y,
            rows: Default::default(),
            farthest: ChunkedMinMaxPyramid::with_blocks_of(LANE_BLOCK),
            shown: LastShown::default(),
        }
    }

    fn append(&mut self, added: &[LaneRow], indexed: bool) -> KvickResult<()> {
        let before = self.rows.len();
        self.rows
            .append(added.len(), numeric_values::copy_slice(added))
            .map_err(memory_full)?;
        if indexed {
            let rows = NearbyBlocks::new(&self.rows);
            self.farthest =
                self.farthest
                    .appended(|place| rows.at(place).end, before, self.rows.len());
        }
        Ok(())
    }
}

/// Reads the rows of a mark series one after another without searching for each value.
pub(super) struct MarkReader<'a> {
    columns: &'a MarkColumns,
    x: NearbyValues<'a>,
    y: NearbyValues<'a>,
    channels: [Option<NearbyValues<'a>>; 4],
    color: Option<NearbyValues<'a>>,
    base: Option<NearbyValues<'a>>,
    ends: Option<NearbyValues<'a>>,
}

impl<'a> MarkReader<'a> {
    pub(super) fn new(columns: &'a MarkColumns) -> Self {
        Self {
            columns,
            x: NearbyValues::new(&columns.x),
            y: NearbyValues::new(&columns.y),
            channels: std::array::from_fn(|index| {
                columns.channels[index].as_ref().map(NearbyValues::new)
            }),
            color: columns.color.as_ref().map(NearbyValues::new),
            base: match &columns.base {
                BarBase::Value(_) => None,
                BarBase::Field(column) => Some(NearbyValues::new(column)),
                BarBase::Stack(stack) => Some(NearbyValues::of(&stack.starts)),
            },
            ends: match &columns.base {
                BarBase::Stack(stack) => stack.ends.as_deref().map(NearbyValues::of),
                _ => None,
            },
        }
    }

    #[inline(always)]
    fn channel(&self, channel: usize, index: usize) -> f64 {
        self.channels[channel]
            .as_ref()
            .map_or(f64::NAN, |values| values.at(index))
    }

    /// Where the bar with this value starts and ends.
    #[inline(always)]
    fn bar_edges(&self, index: usize, value: f64) -> [f64; 2] {
        let start = match (&self.columns.base, &self.base) {
            (BarBase::Value(value), _) => *value,
            (_, Some(values)) => values.at(index),
            _ => f64::NAN,
        };
        let end = match &self.ends {
            Some(ends) => ends.at(index),
            None => start + value,
        };
        [start, end]
    }

    /// The lower (even `sample`) or the upper edge of a row, for the bars below the baseline or
    /// for all others. Not a number if there is none.
    #[inline(always)]
    fn edge(&self, index: usize, sample: usize, below: bool) -> f64 {
        self.edges(index, below)[sample % 2]
    }

    #[inline(always)]
    fn edges(&self, index: usize, below: bool) -> [f64; 2] {
        const NONE: [f64; 2] = [f64::NAN; 2];
        let columns = self.columns;
        let (x, y) = (self.x.at(index), self.y.at(index));
        if !(x.is_finite() && y.is_finite()) {
            return NONE;
        }
        if columns.mark == MarkKind::Bar {
            let value = if columns.horizontal { x } else { y };
            if below != (value < 0.0) {
                return NONE;
            }
            let [start, end] = self.bar_edges(index, value);
            if start.is_nan() {
                return NONE;
            }
            return if start > end {
                [end, start]
            } else {
                [start, end]
            };
        }
        let missing = |channel: usize| {
            columns.channels[channel].is_some() && !self.channel(channel, index).is_finite()
        };
        if below || (0..4).any(missing) {
            return NONE;
        }
        [0, 1].map(|channel| self.channel(channel, index))
    }

    #[inline(always)]
    fn interval_end(&self, index: usize) -> f64 {
        self.channel(0, index)
    }

    fn place_of_row(&self, index: usize) -> Option<[f64; 2]> {
        let (x, y) = (self.x.at(index), self.y.at(index));
        let key = if self.columns.horizontal { y } else { x };
        let there = x.is_finite()
            && y.is_finite()
            && (self.columns.mark == MarkKind::Bar || matches!(self.read(index), Ok(Some(_))));
        there.then_some([key, y])
    }

    /// Along the axis on which the rows are sorted.
    #[inline(always)]
    fn key(&self, place: usize) -> f64 {
        let row = self.columns.order.row(place);
        if self.columns.horizontal {
            self.y.at(row)
        } else {
            self.x.at(row)
        }
    }

    pub(super) fn row(&self, index: usize) -> Option<NativeMarkRow> {
        let mut row = self.read(index).ok().flatten()?;
        if self.columns.mark == MarkKind::Bar {
            row.values[3] = f64::from(self.is_top(&row));
        }
        Some(row)
    }

    /// Whether no other bar of the stack lies beyond this one.
    fn is_top(&self, row: &NativeMarkRow) -> bool {
        let BarBase::Stack(stack) = &self.columns.base else {
            return true;
        };
        let (category, value) = if self.columns.horizontal {
            (row.y, row.x)
        } else {
            (row.x, row.y)
        };
        value != 0.0
            && !stack.above.iter().any(|member| {
                let other = member.value(row.index, category);
                other.is_finite() && other != 0.0 && (other < 0.0) == (value < 0.0)
            })
    }

    #[inline]
    fn read(&self, index: usize) -> Result<Option<NativeMarkRow>, Invalid> {
        let columns = self.columns;
        if index >= columns.length {
            return Ok(None);
        }
        let (x, y) = (self.x.at(index), self.y.at(index));
        if !x.is_finite() || !y.is_finite() {
            return Ok(None);
        }
        let mut row = NativeMarkRow {
            index,
            x,
            y,
            rect: [x, y, x, y],
            values: [0.0; 5],
        };
        if let Some(color) = &self.color {
            let color = color.at(index);
            if !color.is_finite()
                || color < 0.0
                || color.fract() != 0.0
                || color >= columns.colors as f64
            {
                return Err(Invalid::Color);
            }
            row.values[4] = color;
        }
        let [width, height] = columns.size;
        match columns.mark {
            MarkKind::Bar => {
                let (category, value) = if columns.horizontal { (y, x) } else { (x, y) };
                let [start, end] = self.bar_edges(index, value);
                if start.is_nan() {
                    return Ok(None);
                }
                if !end.is_finite() {
                    return Err(Invalid::Overflow);
                }
                let left = category - columns.shift[0] + columns.shift[1];
                let (low, high) = (start.min(end), start.max(end));
                row.rect = if columns.horizontal {
                    [low, left, high, left + width]
                } else {
                    [left, low, left + width, high]
                };
                row.values = [end - start, start, end, 1.0, row.values[4]];
            }
            MarkKind::Interval => {
                let end = self.interval_end(index);
                if !end.is_finite() || end == x {
                    return Ok(None);
                }
                if end < x {
                    return Err(Invalid::Reversed);
                }
                row.rect = [x, y - height * 0.5, end, y + height * 0.5];
                row.values[0] = row.values[4];
            }
            MarkKind::PolarBar => {
                let [base, _] = self.bar_edges(index, y);
                row.rect = [x, base.min(y), x, base.max(y)];
                row.values[0] = y;
            }
            MarkKind::Heatmap => {
                let value = self.channel(0, index);
                if !value.is_finite() {
                    return Ok(None);
                }
                row.rect = [
                    x - width * 0.5,
                    y - height * 0.5,
                    x + width * 0.5,
                    y + height * 0.5,
                ];
                row.values[0] = value;
            }
            mark => {
                let (low, high) = (self.channel(0, index), self.channel(1, index));
                let mut open = y;
                let mut quartiles = [y; 2];
                match mark {
                    MarkKind::Candlestick | MarkKind::Ohlc => open = self.channel(2, index),
                    MarkKind::Boxplot => quartiles = [2, 3].map(|at| self.channel(at, index)),
                    _ => {}
                }
                let [q1, q3] = quartiles;
                if ![low, high, open, q1, q3].iter().all(|v| v.is_finite()) {
                    return Ok(None);
                }
                if low > open.min(y).min(q1) || high < open.max(y).max(q3) || q1 > y || y > q3 {
                    return Err(Invalid::Order);
                }
                row.values = [open, low, high, q1, q3];
                row.rect = [x, low, x, high];
            }
        }
        Ok(Some(row))
    }

    /// The bars around a circle that can show.
    pub(super) fn shown_bars(&self) -> Option<&ShownBars> {
        self.columns.shown.as_deref()
    }

    /// Where the row lies on both axes, unless it has a gap there.
    #[inline]
    pub(super) fn place(&self, index: usize) -> Option<[f64; 2]> {
        let place = [self.x.at(index), self.y.at(index)];
        (place[0].is_finite() && place[1].is_finite()).then_some(place)
    }

    /// The places of the rows from `from` to `to` along the sorted axis.
    pub(super) fn places(&self, from: f64, to: f64) -> Range<usize> {
        let length = self.columns.order.len(self.columns.length);
        let start = partition(0..length, |place| self.key(place) < from);
        start..partition(start..length, |place| self.key(place) <= to)
    }

    pub(super) fn row_at(&self, place: usize) -> Option<NativeMarkRow> {
        self.row(self.columns.order.row(place))
    }

    /// The columns of pixels, or rows of them, that these places lie in. The bars of a group lie
    /// `offset` beside their category.
    pub(super) fn pixel_columns(
        &self,
        scale: &NativePreparedScale,
        offset: f64,
        device_pixel_ratio: f64,
        places: Range<usize>,
    ) -> Option<Vec<(i64, Range<usize>)>> {
        native_pixel_columns(
            |place| self.key(place),
            scale,
            true,
            offset,
            device_pixel_ratio,
            places,
            // The index has two samples of each place.
            line_envelope::ENVELOPE_BASE_BLOCK / 2,
        )
    }

    /// The edges that reach farthest among these places, and the rows that they belong to.
    pub(super) fn extremes(&self, places: &Range<usize>, below: bool) -> Option<MarkExtremes> {
        let order = &self.columns.order;
        let found = self.columns.extremes[usize::from(below)].query(
            |sample| self.edge(order.row(sample / 2), sample, below),
            places.start * 2,
            places.end * 2,
        )?;
        Some(MarkExtremes {
            low: found.min,
            high: found.max,
            rows: [found.min_index, found.max_index].map(|sample| order.row(sample / 2)),
        })
    }

    /// One candle for all rows of a stretch of the axis: it opens like the first and closes like
    /// the last of them.
    pub(super) fn candle(&self, places: Range<usize>) -> Option<NativeMarkRow> {
        let first = places.clone().find_map(|place| self.row_at(place))?;
        let last = places.clone().rev().find_map(|place| self.row_at(place))?;
        let range = self.extremes(&places, false)?;
        let x = first.x + (last.x - first.x) * 0.5;
        Some(NativeMarkRow {
            index: last.index,
            x,
            y: last.y,
            rect: [x, range.low, x, range.high],
            values: [first.values[0], range.low, range.high, last.y, last.y],
        })
    }

    /// Splits the places where the transformed axis passes a multiple of `step`, so that the
    /// parts stay the same while the view moves. Both ends grow to whole parts.
    pub(super) fn steps(
        &self,
        scale: &NativePreparedScale,
        step: f64,
        places: Range<usize>,
    ) -> Vec<Range<usize>> {
        let length = self.columns.order.len(self.columns.length);
        let edge = |place: usize, next: f64| {
            let at = scale::transform(scale.scale, self.key(place)) / step;
            scale::untransform(scale.scale, (at.floor() + next) * step)
        };
        let mut parts = Vec::new();
        if places.is_empty() {
            return parts;
        }
        let first = edge(places.start, 0.0);
        let mut start = partition(0..places.start, |place| self.key(place) < first);
        while start < places.end {
            let next = edge(start, 1.0);
            // One at least, wherever the edge gets rounded to.
            let end = gallop(start + 1..length, |place| self.key(place) < next);
            parts.push(start..end);
            start = end;
        }
        parts
    }

    /// The lanes of intervals from `from` to `to`.
    pub(super) fn lanes(&self, from: f64, to: f64) -> &'a [Arc<IntervalLane>] {
        let half = self.columns.size[1] * 0.5;
        let lanes = &self.columns.lanes;
        let start = lanes.partition_point(|lane| lane.y < from - half);
        let end = lanes.partition_point(|lane| lane.y <= to + half);
        &lanes[start..end.max(start)]
    }

    /// The rows of a lane that reach into `from..=to`, by their start.
    pub(super) fn lane_rows<'b>(
        &'b self,
        lane: &'b IntervalLane,
        from: f64,
        to: f64,
    ) -> impl Iterator<Item = usize> + 'b {
        let rows = NearbyBlocks::new(&lane.rows);
        let end = partition(0..lane.rows.len(), |place| rows.at(place).start <= to);
        let mut next = 0;
        std::iter::from_fn(move || {
            let end_of = |place: usize| rows.at(place).end;
            let place =
                (next < end).then(|| lane.farthest.first_reaching(end_of, next, from))??;
            next = place + 1;
            (place < end).then(|| rows.at(place).row as usize)
        })
    }

    /// The rows of a lane that show where many share a column of pixels: in each the one that
    /// reaches farthest and then the last, which covers the others from the first start on. Those
    /// of the last column come apart from the rest, which stays for the next view.
    pub(super) fn dense_lane_rows(
        &self,
        lane: &IntervalLane,
        scale: &NativePreparedScale,
        [from, to]: [f64; 2],
        device_pixel_ratio: f64,
    ) -> Option<(Arc<Vec<DenseRow>>, Vec<DenseRow>)> {
        let half = self.columns.size[1] * 0.5;
        let row = |at: &LaneRow| {
            let (start, end, color) = (at.start, at.end, f64::from(at.color));
            NativeMarkRow {
                index: at.row as usize,
                x: start,
                y: lane.y,
                rect: [start, lane.y - half, end, lane.y + half],
                values: [color, 0.0, 0.0, 0.0, color],
            }
        };
        let lane_rows = NearbyBlocks::new(&lane.rows);
        let start_of = |place: usize| lane_rows.at(place).start;
        let end = partition(0..lane.rows.len(), |place| start_of(place) <= to);
        let start = partition(0..end, |place| start_of(place) < from);
        let columns = (scale.range[1] - scale.range[0]).abs() * device_pixel_ratio;
        if (end - start) as f64 <= columns * 2.0 {
            return None;
        }
        let view = LaneView {
            positions: scale::ScalePositions::new(scale),
            ends: [from, to],
            device_pixel_ratio,
            height: half,
        };
        let mut last = lane.shown.lock();
        let known = last
            .take()
            .filter(|shown| shown.next < end && shown.view.stays_in(&view));
        let mut shown = known.unwrap_or_else(|| {
            // What begins before the view and still reaches into it.
            let before = self
                .lane_rows(lane, from, from.next_down())
                .take(columns as usize * 2);
            ShownLane {
                view,
                rows: Arc::new(
                    before
                        .filter_map(|index| self.row(index))
                        .map(|row| (row, row.x))
                        .collect(),
                ),
                next: start,
            }
        });
        let mut columns = native_pixel_columns(
            start_of,
            scale,
            true,
            0.0,
            device_pixel_ratio,
            shown.next..end,
            LANE_BLOCK,
        )?;
        let find = |rows: &mut Vec<DenseRow>, places: Range<usize>| {
            let last = lane_rows.at(places.end - 1);
            let farthest =
                lane.farthest
                    .query(|place| lane_rows.at(place).end, places.start, places.end);
            // The last one covers it unless it reaches farther.
            if let Some(found) = farthest.filter(|found| found.max > last.end) {
                let farthest = lane_rows.at(found.max_index);
                rows.push((row(farthest), farthest.start));
            }
            rows.push((row(last), lane_rows.at(places.start).start));
        };
        let mut newest = Vec::new();
        let (_, places) = columns.pop()?;
        shown.next = places.start;
        find(&mut newest, places);
        if !columns.is_empty() {
            let rows = Arc::make_mut(&mut shown.rows);
            for (_, places) in columns {
                find(rows, places);
            }
        }
        let rows = shown.rows.clone();
        *last = Some(shown);
        Some((rows, newest))
    }

    /// The place and the value of a heatmap cell: a number, or the index of its color.
    #[inline]
    pub(super) fn cell(&self, index: usize) -> Option<[f64; 3]> {
        let (x, y) = (self.x.at(index), self.y.at(index));
        let value = self.channel(0, index);
        let shown = match &self.color {
            Some(color) => color.at(index),
            None => value,
        };
        (x.is_finite() && y.is_finite() && value.is_finite()).then_some([x, y, shown])
    }

    /// Heatmap cells in a part of the axes.
    pub(super) fn cells(&self, x: [f64; 2], y: [f64; 2]) -> impl Iterator<Item = usize> + '_ {
        let [half_width, half_height] = self.columns.size.map(|size| size * 0.5);
        let from = [x[0] - half_width, y[0] - half_height];
        let to = [x[1] + half_width, y[1] + half_height];
        let columns = self.columns;
        let ordered = columns.order.len(columns.ordered);
        let recent = |place: usize| columns.recent[place] as usize;
        self.cells_of(|place| columns.order.row(place), ordered, from, to)
            .chain(self.cells_of(recent, columns.recent.len(), from, to))
    }

    /// Whether the middle of a cell is in this part of the axes.
    #[inline(always)]
    pub(super) fn has_cell_in(&self, row: usize, [x, y]: [[f64; 2]; 2]) -> bool {
        (x[0]..=x[1]).contains(&self.x.at(row)) && (y[0]..=y[1]).contains(&self.y.at(row))
    }

    fn cells_of<'b>(
        &'b self,
        row: impl Fn(usize) -> usize + 'b,
        length: usize,
        from: [f64; 2],
        to: [f64; 2],
    ) -> impl Iterator<Item = usize> + 'b {
        let strips = self.columns.strips;
        let strip =
            move |place: [f64; 2]| strips.map_or(place, |strips| strips.at(place).map(f64::from));
        let place_of = |row: usize| [self.x.at(row), self.y.at(row)];
        let at = move |row: usize| strip(place_of(row));
        let [first, last] = [strip(from), strip(to)];
        // The cells to take from the present column, and where the next one starts.
        let mut next = partition(0..length, |place| at(row(place))[0] < first[0]);
        let mut shown = next..next;
        std::iter::from_fn(move || {
            loop {
                let within = [[from[0], to[0]], [from[1], to[1]]];
                let found = shown.by_ref().map(&row);
                if let Some(row) = { found }.find(|row| self.has_cell_in(*row, within)) {
                    return Some(row);
                }
                let column = (next < length).then(|| at(row(next))[0])?;
                if column > last[0] {
                    return None;
                }
                let before = |place: usize, end: f64, with: bool| {
                    let [x, y] = at(row(place));
                    x.total_cmp(&column).is_eq() && (y < end || (with && y == end))
                };
                let start = gallop(next..length, |place| before(place, first[1], false));
                let end = gallop(start..length, |place| before(place, last[1], true));
                next = gallop(end..length, |place| before(place, f64::INFINITY, true));
                shown = start..end;
            }
        })
    }
}

pub(super) struct MarkExtremes {
    pub(super) low: f64,
    pub(super) high: f64,
    /// The rows with the lowest and with the highest edge.
    pub(super) rows: [usize; 2],
}
