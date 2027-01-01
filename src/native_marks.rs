//! Additional native marks share resident columns, cached preparation, and the GPU scene.
use super::native_mark_rows::{
    BarBase, BarStack, MarkColumns, MarkExtremes, MarkReader, MarkSource, StackSource,
    prepare_stack,
};
use super::native_polar::*;
use super::*;

#[derive(Clone, Debug, Default, serde::Deserialize, serde::Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub(super) struct NativeMarkOptions {
    #[serde(default)]
    pub corner_radius: Option<f32>,
    #[serde(default)]
    pub angle_unit: Option<String>,
    #[serde(default)]
    pub zero_angle: Option<f64>,
    #[serde(default)]
    pub clockwise: Option<bool>,
    #[serde(default)]
    pub angular_width: Option<f64>,
    #[serde(default)]
    pub angular_ticks: Option<Vec<f64>>,
    #[serde(default)]
    pub sectors: Vec<PolarSector>,
    #[serde(default)]
    pub start_angle: Option<f64>,
    #[serde(default)]
    pub end_angle: Option<f64>,
    #[serde(default)]
    pub outer_radius: Option<f64>,
    #[serde(default)]
    pub grid_shape: Option<String>,
    #[serde(default)]
    pub grid_levels: Option<usize>,
    #[serde(default)]
    pub marker_radius: Option<f64>,
    #[serde(default)]
    pub track_color: Option<Color>,
    #[serde(default)]
    pub fill: Option<FillStyle>,
    #[serde(default)]
    pub stroke: Option<StrokeStyle>,
    #[serde(default)]
    pub bar_gap: Option<f64>,
    #[serde(default)]
    pub orientation: Option<String>,
    #[serde(default)]
    pub stack: Option<String>,
    #[serde(default)]
    pub stack_mode: Option<String>,
    #[serde(default)]
    pub value: Option<String>,
    #[serde(default)]
    pub x2: Option<String>,
    #[serde(default)]
    pub min_width: Option<f64>,
    #[serde(default)]
    pub color_field: Option<String>,
    #[serde(default)]
    pub open: Option<String>,
    #[serde(default)]
    pub low: Option<String>,
    #[serde(default)]
    pub high: Option<String>,
    #[serde(default)]
    pub q1: Option<String>,
    #[serde(default)]
    pub q3: Option<String>,
    #[serde(default)]
    pub cell_width: Option<f64>,
    #[serde(default)]
    pub cell_height: Option<f64>,
    /// From the theme.
    #[serde(skip)]
    pub cell_gap: Option<f32>,
    #[serde(default)]
    pub width: Option<f64>,
    #[serde(default)]
    pub band_width: Option<f64>,
    #[serde(default)]
    pub baseline: Option<f64>,
    #[serde(default)]
    pub inner_radius: Option<f64>,
    #[serde(default)]
    pub pad_angle: Option<f64>,
    #[serde(default)]
    pub colors: Vec<Color>,
    #[serde(default)]
    pub color_scale: Option<NativeColorScale>,
    #[serde(default)]
    pub rising_color: Option<Color>,
    #[serde(default)]
    pub falling_color: Option<Color>,
}
#[derive(Clone, Debug, serde::Deserialize, serde::Serialize, PartialEq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(super) struct PolarSector {
    pub start_angle: f64,
    pub end_angle: f64,
    #[serde(default)]
    pub inner_radius: f64,
    pub outer_radius: f64,
    pub fill: Option<FillStyle>,
    pub stroke: Option<StrokeStyle>,
}
#[derive(Clone, Debug, Default, serde::Deserialize, serde::Serialize, PartialEq)]
pub(super) struct NativeColorScale {
    #[serde(default)]
    pub domain: Option<[f64; 2]>,
    #[serde(default)]
    pub colors: Vec<Color>,
}
#[derive(Clone, Debug, Default, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct NativeMarkValues {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub value: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub start: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub end: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub fraction: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub open: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub close: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub low: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub high: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub q1: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub median: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub q3: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub stack_start: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub stack_end: Option<f64>,
}
#[derive(Clone, Copy, Debug)]
pub(super) struct NativeMarkRow {
    pub index: usize,
    pub x: f64,
    pub y: f64,
    pub rect: [f64; 4],
    // open/value, low, high, q1/start angle, q3/end angle
    pub values: [f64; 5],
}
#[derive(Clone, Debug)]
pub(super) struct NativeMarkSeriesData {
    pub grid: Option<Arc<super::native_heatmap::HeatmapGrid>>,
    /// Bars, candles, intervals and the like stay in their columns.
    pub columns: Option<MarkColumns>,
    bar_slot: Option<(usize, Arc<NativeBarGroup>)>,
    /// The rows of round marks, and their order by category.
    pub rows: Vec<NativeMarkRow>,
    pub order: Vec<usize>,
    pub horizontal: bool,
    pub category_count: usize,
    pub bounds: Option<DataBounds>,
    pub color_domain: [f64; 2],
    pub options: NativeMarkOptions,
}
impl NativeMarkSeriesData {
    pub(super) fn row(&self, index: usize) -> Option<NativeMarkRow> {
        if let Some(grid) = &self.grid {
            return grid.row(index);
        }
        if let Some(columns) = &self.columns {
            return columns.row(index);
        }
        let row = self.rows.binary_search_by_key(&index, |row| row.index);
        row.ok().map(|position| self.rows[position])
    }

    #[cfg(test)]
    pub(super) fn all_rows(&self) -> Vec<NativeMarkRow> {
        let length = self.columns.as_ref().map(|columns| columns.length);
        let stored = self.rows.last().map(|row| row.index + 1);
        let length = length.or(stored).unwrap_or(0);
        (0..length).filter_map(|index| self.row(index)).collect()
    }

    /// The lowest edge above zero, across (0) or upright (1).
    pub(super) fn lowest_edge(&self, dimension: usize) -> Option<f64> {
        if let Some(columns) = &self.columns {
            return columns.lowest_edge(dimension);
        }
        let edges = self
            .rows
            .iter()
            .flat_map(|row| [row.rect[dimension], row.rect[dimension + 2]]);
        edges.filter(|value| *value > 0.0).reduce(f64::min)
    }
}

#[derive(Clone, Debug, Default)]
struct NativeBarGroup {
    widths: Vec<f64>,
    gap: f64,
    /// The smallest distance between two bars on an axis without categories, where it is known.
    step: Option<f64>,
    /// Whether nothing but one place on a time axis is known, which has no width of its own.
    single: bool,
}

/// How wide a bar is that has no neighbor on a time axis, in pixels.
const SINGLE_BAR: f64 = 18.0;

/// Where the bars of one column stand, to go on from there when rows arrive.
#[derive(Clone, Debug)]
struct BarPositions {
    revision: u64,
    length: usize,
    /// The last place, and whether the places before it go up (1) or down (-1).
    last: f64,
    direction: f64,
    step: f64,
}

impl BarPositions {
    /// Without an order, `direction` is NaN and all rows are read again.
    fn read(store: &DataStore, field: &str, length: usize, previous: Option<&Self>) -> Self {
        let column = &store.columns[field];
        let places = |rows: std::ops::Range<usize>| {
            let values = NearbyValues::new(column);
            rows.map(move |row| values.at(row))
                .filter(|place| place.is_finite())
        };
        let previous = previous.filter(|previous| {
            previous.length <= length
                && store.keeps_values_of(field, previous.revision, previous.length)
        });
        let mut now = previous.cloned().unwrap_or(Self {
            revision: 0,
            length: 0,
            last: f64::NAN,
            direction: 0.0,
            step: f64::INFINITY,
        });
        let new = now.length..length;
        now.revision = column.revision();
        now.length = length;
        if new.is_empty() {
            return now;
        }
        for place in places(new) {
            let distance = place - now.last;
            now.last = place;
            if distance.is_nan() || distance == 0.0 {
                continue;
            }
            if now.direction == 0.0 {
                now.direction = distance.signum();
            }
            if now.direction != distance.signum() {
                now.direction = f64::NAN;
                break;
            }
            now.step = now.step.min(distance.abs());
        }
        if now.direction.is_nan() {
            let mut all: Vec<f64> = places(0..length).collect();
            all.sort_unstable_by(f64::total_cmp);
            now.step = all
                .windows(2)
                .map(|pair| pair[1] - pair[0])
                .filter(|step| *step > 0.0)
                .fold(f64::INFINITY, f64::min);
        }
        now
    }
}

fn bar_bands(group: &NativeBarGroup, step: f64) -> Vec<[f64; 2]> {
    let count = group.widths.len();
    let available = step.abs() * 0.8;
    // Leave room for marks when the requested gap cannot fit.
    let gap = group.gap.min(available / (count * 2 - 1) as f64);
    let slot = (available - gap * (count - 1) as f64) / count as f64;
    let total = group
        .widths
        .iter()
        .map(|width| width.min(slot))
        .sum::<f64>()
        + gap * (count - 1) as f64;
    let mut offset = -total * 0.5;
    group
        .widths
        .iter()
        .map(|cap| {
            let width = cap.min(slot);
            let result = [offset + width * 0.5, width];
            offset += width + gap;
            result
        })
        .collect()
}

/// Of candles and boxes without a width of their own, in pixels.
const MARK_WIDTH: f64 = 8.0;

/// How wide a candle or a box is, in pixels.
pub(super) fn mark_width(series: &NativePreparedSeries, data: &NativeMarkSeriesData) -> f64 {
    let own = data.options.width;
    own.unwrap_or_else(|| series.bar_band.map_or(MARK_WIDTH, |[_, width]| width))
}

/// Resolve once per category group and scale change, never per observation.
pub(super) fn resolve_native_bar_bands(layout: &mut NativePreparedLayout) {
    let Some(marks) = &layout.mark_data else {
        return;
    };
    let candles = |series: &NativePreparedSeries| {
        matches!(series.mark, MarkKind::Candlestick | MarkKind::Ohlc) && series.x_step.is_some()
    };
    if !marks.series.values().any(|data| data.bar_slot.is_some())
        && !layout.series.iter().any(candles)
    {
        return;
    }
    let mut groups = HashMap::new();
    for series in Arc::make_mut(&mut layout.series) {
        let Some(data) = marks.series.get(&series.series_id) else {
            continue;
        };
        if candles(series) {
            // Neighbors stay apart, and each has at least a pixel.
            let positions = scale::ScalePositions::new(&layout.scales[series.x_scale_index]);
            let step = series
                .x_step
                .map_or(f64::MAX, |step| positions.distance(step));
            series.bar_band = Some([0.0, (step * 0.7).clamp(1.0, MARK_WIDTH)]);
            continue;
        }
        let Some((slot, group)) = &data.bar_slot else {
            continue;
        };
        let scale_index = if data.horizontal {
            series.y_scale_index
        } else {
            series.x_scale_index
        };
        let scale = &layout.scales[scale_index];
        let unit = interpolate_scale_position(1.0, scale) - interpolate_scale_position(0.0, scale);
        let step = match group.step {
            Some(step) => scale::ScalePositions::new(scale).distance(step) * unit.signum(),
            None if group.single => SINGLE_BAR / 0.8 * unit.signum(),
            None => unit,
        };
        let bands = groups
            .entry((Arc::as_ptr(group) as usize, scale_index))
            .or_insert_with(|| bar_bands(group, step));
        let [offset, width] = bands[*slot];
        series.bar_band = Some([offset * step.signum(), width]);
    }
}

#[derive(Clone, Debug)]
pub(super) struct NativeMarkData {
    signature: String,
    /// Stays the same while rows are only added.
    pub(super) lineage: u64,
    /// A dictionary that grows changes no row that is there already.
    category_counts: Vec<Option<usize>>,
    columns: Vec<(String, StoredColumn)>,
    bar_positions: HashMap<String, BarPositions>,
    pub series: HashMap<String, NativeMarkSeriesData>,
}

fn extended(series: &NativeRenderSeries, input: &NativeRenderInput) -> bool {
    match series.mark {
        MarkKind::Line | MarkKind::Scatter | MarkKind::Area => false,
        MarkKind::Bar => {
            series.options.as_ref().is_some_and(|o| {
                o.stack.is_some()
                    || o.color_field.is_some()
                    || o.band_width.is_some()
                    || series.baseline_field.is_some()
                    || o.orientation.as_deref() == Some("horizontal")
            }) || input.axes.iter().any(|a| {
                (a.id == series.x_axis || a.id == series.y_axis)
                    && a.kind == crate::axis_ticks::AxisKind::Category
            })
        }
        _ => true,
    }
}
fn channel_names(o: &NativeMarkOptions) -> impl Iterator<Item = &String> {
    [
        &o.value,
        &o.open,
        &o.low,
        &o.high,
        &o.q1,
        &o.q3,
        &o.x2,
        &o.color_field,
    ]
    .into_iter()
    .filter_map(Option::as_ref)
}
fn group_key(s: &NativeRenderSeries, horizontal: bool) -> String {
    format!("{:?}", (&s.pane, &s.x_axis, &s.y_axis, horizontal))
}

pub(super) fn prepare_native_marks(
    input: &NativeRenderInput,
    store: &DataStore,
    previous: Option<&NativePreparedLayout>,
) -> KvickResult<Option<Arc<NativeMarkData>>> {
    let sources: Vec<_> = input.series.iter().filter(|s| extended(s, input)).collect();
    if sources.is_empty() {
        return Ok(None);
    }
    prepare_extended_marks(input, store, previous, sources)
}

// Keep the extended mark implementations outside the startup path of charts
// that only use the ordinary line, area, scatter and bar geometry.
#[cfg_attr(target_arch = "wasm32", inline(never))]
fn prepare_extended_marks(
    input: &NativeRenderInput,
    store: &DataStore,
    previous: Option<&NativePreparedLayout>,
    sources: Vec<&NativeRenderSeries>,
) -> KvickResult<Option<Arc<NativeMarkData>>> {
    let default = NativeMarkOptions::default();
    if sources.iter().any(|s| {
        matches!(
            s.mark,
            MarkKind::Radar | MarkKind::Radial | MarkKind::PolarBar
        )
    }) {
        validate_polar_panes(input, &sources)?;
    }
    let known_positions = previous.and_then(|layout| layout.mark_data.as_ref());
    let theme = &input.theme.marks.bar;
    let mut signature = format!("{:?}", (theme.width, theme.baseline));
    for s in &sources {
        let options = s.options.as_ref().unwrap_or(&default);
        signature.push_str(&format!(
            "{:?}",
            (
                s.mark, &s.id, &s.pane, &s.x_axis, &s.y_axis, s.visible, options
            )
        ));
        if let Some(shape) = polar_shape(input, s) {
            signature.push_str(&format!("/{}", shape.layers));
        }
        for name in [&s.x, &s.y]
            .into_iter()
            .chain(channel_names(options))
            .chain(s.baseline_field.iter())
        {
            if !store.columns.contains_key(name) {
                return Err(KvickError::message(format!("Missing mark column {name}")));
            }
            signature.push_str(&format!("/{name}"));
            // A column has more values than rows if another one did not fit into the memory.
            if store
                .column_length(name)
                .is_none_or(|length| length < s.length)
            {
                return Err(KvickError::message(format!(
                    "Mark {} has mismatched column {name}",
                    s.id
                )));
            }
        }
    }
    // Category identity stays in TypeScript; only its ordered numeric extent affects native preparation.
    // The scale decides whether bars measure the distance between them.
    for axis in &input.axes {
        signature.push_str(&format!(
            "/{}:{:?}:{:?}",
            axis.id, axis.kind, axis.scale.kind
        ));
    }
    let category_counts: Vec<_> = input.axes.iter().map(|axis| axis.category_count).collect();
    let previous = previous
        .and_then(|layout| layout.mark_data.as_ref())
        .filter(|data| data.signature == signature);
    let has_order =
        |series: &NativeMarkSeriesData| series.columns.as_ref().is_none_or(MarkColumns::has_order);
    if let Some(data) = previous.filter(|data| {
        data.category_counts == category_counts
            && (input.data.arriving || data.series.values().all(has_order))
            && data.columns.iter().all(|(name, old)| {
                store
                    .columns
                    .get(name)
                    .is_some_and(|next| native_scene_column_unchanged(old, next))
            })
    }) {
        return Ok(Some(data.clone()));
    }
    // With new rows at the end and nothing else changed, only these are read.
    let previous = previous.filter(|data| {
        let mut counts = data.category_counts.iter().zip(&category_counts);
        counts.all(|(old, new)| old.is_some() == new.is_some() && old <= new)
            && data
                .columns
                .iter()
                .all(|(name, old)| store.keeps_values_of(name, old.revision(), old.length()))
    });
    let previous_columns = |id: &str| previous?.series.get(id)?.columns.as_ref();
    let mut bar_groups: HashMap<String, (Vec<String>, NativeBarGroup)> = HashMap::new();
    let mut bar_slots: HashMap<&str, (String, usize)> = HashMap::new();
    let mut bar_positions = HashMap::new();
    let mut stacks: HashMap<String, Vec<StackSource>> = HashMap::new();
    for s in sources
        .iter()
        .filter(|s| s.visible && s.mark == MarkKind::Bar)
    {
        let o = s.options.as_ref().unwrap_or(&default);
        let horizontal = o.orientation.as_deref() == Some("horizontal");
        let key = group_key(s, horizontal);
        let slot = o
            .stack
            .as_ref()
            .map(|name| format!("stack:{name}"))
            .unwrap_or_else(|| format!("series:{}", s.id));
        let gap = o.bar_gap.unwrap_or(4.0);
        if !gap.is_finite() || gap < 0.0 {
            return Err(KvickError::message(
                "Bar gap must be finite and nonnegative",
            ));
        }
        let (slots, group) = bar_groups.entry(key.clone()).or_default();
        let index = slots.iter().position(|other| *other == slot);
        let index = index.unwrap_or_else(|| {
            slots.push(slot.clone());
            group.widths.push(f64::INFINITY);
            slots.len() - 1
        });
        group.gap = group.gap.max(gap);
        let width = o
            .width
            .or(theme.width.map(f64::from))
            .unwrap_or(f64::INFINITY);
        group.widths[index] = group.widths[index].min(width);
        bar_slots.insert(&s.id, (key.clone(), index));
        let (field, axis) = if horizontal {
            (&s.y, &s.y_axis)
        } else {
            (&s.x, &s.x_axis)
        };
        let axis = input.axes.iter().find(|a| a.id == *axis);
        if let Some(axis) = axis
            && o.band_width.is_none()
            && axis.kind != crate::axis_ticks::AxisKind::Category
            && matches!(
                axis.scale.kind,
                NativeScaleType::Linear | NativeScaleType::Time
            )
        {
            let known = bar_positions
                .get(field)
                .or_else(|| known_positions?.bar_positions.get(field));
            let positions = BarPositions::read(store, field, s.length, known);
            if positions.step.is_finite() {
                group.step = Some(group.step.unwrap_or(f64::INFINITY).min(positions.step));
            }
            group.single = axis.kind == crate::axis_ticks::AxisKind::Date;
            bar_positions.insert(field.clone(), positions);
        }
        if o.stack.is_none() {
            continue;
        }
        if s.baseline_field.is_some() {
            return Err(KvickError::message(
                "Cannot combine baselineField and stacking",
            ));
        }
        stacks
            .entry(format!("{key}/{slot}"))
            .or_default()
            .push(StackSource {
                series: s,
                horizontal,
                percent: o.stack_mode.as_deref() == Some("percent"),
            });
    }
    let mut stacked: HashMap<&str, BarStack> = HashMap::new();
    for members in stacks.values() {
        let values = prepare_stack(members, store, previous_columns)?;
        stacked.extend(
            members
                .iter()
                .map(|member| member.series.id.as_str())
                .zip(values),
        );
    }
    let bar_groups: HashMap<_, _> = bar_groups
        .into_iter()
        .map(|(key, (_, group))| (key, Arc::new(group)))
        .collect();
    let mut result = HashMap::new();
    let mut columns = Vec::new();
    let mut retained = HashSet::new();
    for s in &sources {
        let options = s.options.as_ref().unwrap_or(&default);
        for name in [&s.x, &s.y]
            .into_iter()
            .chain(channel_names(options))
            .chain(s.baseline_field.iter())
        {
            if retained.insert(name.clone()) {
                columns.push((name.clone(), store.columns[name].clone()));
            }
        }
    }
    for s in sources.into_iter().filter(|s| s.visible) {
        let o = s.options.clone().unwrap_or_default();
        let horizontal = o.orientation.as_deref() == Some("horizontal");
        let x = &store.columns[&s.x];
        let y = &store.columns[&s.y];
        let axes = [&s.x_axis, &s.y_axis].map(|id| input.axes.iter().find(|a| a.id == *id));
        let [category_x, category_y] =
            axes.map(|a| a.is_some_and(|a| a.kind == crate::axis_ticks::AxisKind::Category));
        let [x_count, y_count] = axes.map(|a| a.and_then(|a| a.category_count));
        if s.mark != MarkKind::Bar {
            validate_mark(s, &o, category_x, category_y)?;
        }
        let bar_slot = bar_slots
            .get(s.id.as_str())
            .map(|(key, slot)| (*slot, bar_groups[key].clone()));
        if s.mark == MarkKind::Heatmap
            && let Some((grid, bounds)) =
                super::native_heatmap::HeatmapGrid::prepare(s, &o, input, store)?
        {
            result.insert(
                s.id.clone(),
                NativeMarkSeriesData {
                    color_domain: grid.domain,
                    grid: Some(grid),
                    bounds,
                    columns: None,
                    bar_slot: None,
                    rows: Vec::new(),
                    order: Vec::new(),
                    horizontal,
                    category_count: x_count.unwrap_or(0),
                    options: o,
                },
            );
            continue;
        }
        if !s.mark.is_polar() || s.mark == MarkKind::PolarBar {
            let mut size = [o.cell_width.unwrap_or(1.0), o.cell_height.unwrap_or(1.0)];
            let mut shift = [0.0; 2];
            let mut base = BarBase::Value(
                o.baseline
                    .or(s.baseline)
                    .or(theme.baseline.filter(|_| s.mark == MarkKind::Bar))
                    .unwrap_or(0.0),
            );
            if s.mark == MarkKind::Interval {
                size[1] = o.cell_height.unwrap_or(0.8);
            }
            if let Some((slot, group)) = &bar_slot {
                let width = o.band_width.unwrap_or(0.8 / group.widths.len() as f64);
                if !width.is_finite() || width <= 0.0 {
                    return Err(KvickError::message(
                        "Bar bandWidth must be finite and positive",
                    ));
                }
                // How much of the axis one category takes.
                let unit = group.step.filter(|_| o.band_width.is_none()).unwrap_or(1.0);
                size[0] = width * unit;
                shift = if o.band_width.is_some() {
                    [width * 0.5, 0.0]
                } else {
                    [0.4 * unit, *slot as f64 * width * unit]
                };
                if let Some(stack) = stacked.remove(s.id.as_str()) {
                    base = BarBase::Stack(stack);
                } else if let Some(field) = &s.baseline_field {
                    base = BarBase::Field(store.columns[field].clone());
                }
            }
            let columns = MarkColumns::prepare(
                MarkSource {
                    series: s,
                    options: &o,
                    store,
                    arriving: input.data.arriving,
                    horizontal,
                    category_counts: [x_count, y_count],
                    size,
                    shift,
                    base,
                    shape: polar_shape(input, s),
                },
                // Bars that got closer are narrower, also those that are there already.
                previous_columns(&s.id).filter(|previous| previous.size() == size),
            )?;
            let fixed = o.color_scale.as_ref().and_then(|scale| scale.domain);
            result.insert(
                s.id.clone(),
                NativeMarkSeriesData {
                    grid: None,
                    bar_slot,
                    rows: Vec::new(),
                    order: Vec::new(),
                    horizontal,
                    category_count: x_count.unwrap_or(0),
                    bounds: columns.bounds(),
                    color_domain: fixed.unwrap_or(columns.value_domain()),
                    columns: Some(columns),
                    options: o,
                },
            );
            continue;
        }
        let data = prepare_round_mark(s, o, [x, y], [x_count, y_count])?;
        result.insert(s.id.clone(), data);
    }
    static LINEAGES: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);
    let new_lineage = || LINEAGES.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
    Ok(Some(Arc::new(NativeMarkData {
        signature,
        lineage: previous.map_or_else(new_lineage, |data| data.lineage),
        category_counts,
        columns,
        bar_positions,
        series: result,
    })))
}

// The functions below serve marks that most charts do not have. They stay out of line, so that the
// browser can get them after the first picture, see scripts/wasm-split.mjs.

#[inline(never)]
fn validate_polar_panes(
    input: &NativeRenderInput,
    sources: &[&NativeRenderSeries],
) -> KvickResult<()> {
    let default = NativeMarkOptions::default();
    for s in sources
        .iter()
        .filter(|s| matches!(s.mark, MarkKind::Radar | MarkKind::Radial))
    {
        let o = s.options.as_ref().unwrap_or(&default);
        let x = input.axes.iter().find(|a| a.id == s.x_axis);
        let y = input.axes.iter().find(|a| a.id == s.y_axis);
        if x.is_none_or(|a| a.kind != crate::axis_ticks::AxisKind::Category)
            || y.is_none_or(|a| {
                a.kind == crate::axis_ticks::AxisKind::Category
                    || a.scale.kind != NativeScaleType::Linear
            })
        {
            return Err(KvickError::message(
                "Polar charts require category x and linear numeric y axes",
            ));
        }
        validate_polar_options(s.mark, o, x.and_then(|a| a.category_count))?;
        for other in input
            .series
            .iter()
            .filter(|other| other.pane == s.pane && other.id != s.id)
        {
            let b = other.options.as_ref().unwrap_or(&default);
            if s.mark == MarkKind::Radial
                || other.mark != MarkKind::Radar
                || other.x_axis != s.x_axis
                || other.y_axis != s.y_axis
                || o.start_angle.unwrap_or(-std::f64::consts::FRAC_PI_2)
                    != b.start_angle.unwrap_or(-std::f64::consts::FRAC_PI_2)
                || o.outer_radius.unwrap_or(0.8) != b.outer_radius.unwrap_or(0.8)
                || o.grid_shape.as_deref().unwrap_or("polygon")
                    != b.grid_shape.as_deref().unwrap_or("polygon")
                || o.grid_levels.unwrap_or(4) != b.grid_levels.unwrap_or(4)
            {
                return Err(KvickError::message(
                    "Polar panes require shared radar axes/grid or one radial series",
                ));
            }
        }
    }
    for s in sources.iter().filter(|s| s.mark == MarkKind::PolarBar) {
        let o = s.options.as_ref().unwrap_or(&default);
        validate_polar_bar_options(o)?;
        if input
            .axes
            .iter()
            .filter(|a| a.id == s.x_axis || a.id == s.y_axis)
            .any(|a| {
                a.kind != crate::axis_ticks::AxisKind::Number
                    || a.scale.kind != NativeScaleType::Linear
            })
        {
            return Err(KvickError::message(
                "Polar bars require numeric, linear angle and radius axes",
            ));
        }
        for other in input
            .series
            .iter()
            .filter(|other| other.pane == s.pane && other.id != s.id)
        {
            let b = other.options.as_ref().unwrap_or(&default);
            if other.mark != MarkKind::PolarBar
                || other.x_axis != s.x_axis
                || other.y_axis != s.y_axis
                || o.angle_unit.as_deref().unwrap_or("degrees")
                    != b.angle_unit.as_deref().unwrap_or("degrees")
                || o.zero_angle.unwrap_or(-std::f64::consts::FRAC_PI_2)
                    != b.zero_angle.unwrap_or(-std::f64::consts::FRAC_PI_2)
                || o.clockwise.unwrap_or(true) != b.clockwise.unwrap_or(true)
                || o.outer_radius.unwrap_or(0.8) != b.outer_radius.unwrap_or(0.8)
                || o.grid_levels.unwrap_or(5) != b.grid_levels.unwrap_or(5)
                || o.angular_ticks != b.angular_ticks
            {
                return Err(KvickError::message(
                    "Polar bars in a pane must share axes and polar frame settings",
                ));
            }
        }
    }
    Ok(())
}

#[inline(never)]
fn validate_mark(
    s: &NativeRenderSeries,
    o: &NativeMarkOptions,
    category_x: bool,
    category_y: bool,
) -> KvickResult<()> {
    let required = match s.mark {
        MarkKind::Interval => vec![&o.x2],
        MarkKind::Heatmap => vec![&o.value],
        MarkKind::Candlestick | MarkKind::Ohlc => vec![&o.open, &o.low, &o.high],
        MarkKind::Boxplot => vec![&o.low, &o.q1, &o.q3, &o.high],
        MarkKind::Errorbar => vec![&o.low, &o.high],
        _ => vec![],
    };
    if required
        .iter()
        .any(|name| name.as_ref().is_none_or(String::is_empty))
    {
        return Err(KvickError::message(format!(
            "Missing required channels for {}",
            s.id
        )));
    }
    if s.mark == MarkKind::Interval {
        if category_x {
            return Err(KvickError::message("Interval x axis must be continuous"));
        }
        let height = o.cell_height.unwrap_or(0.8);
        let min_width = o.min_width.unwrap_or(1.0);
        if !height.is_finite() || height <= 0.0 {
            return Err(KvickError::message("Interval height must be positive"));
        }
        if !min_width.is_finite() || min_width < 0.0 {
            return Err(KvickError::message(
                "Interval minimum width must be nonnegative",
            ));
        }
    }
    if s.mark == MarkKind::Heatmap
        && ((!category_x && o.cell_width.is_none()) || (!category_y && o.cell_height.is_none()))
    {
        return Err(KvickError::message(
            "Heatmap continuous axes require cellWidth/cellHeight",
        ));
    }
    if s.mark == MarkKind::Heatmap
        && [o.cell_width.unwrap_or(1.0), o.cell_height.unwrap_or(1.0)]
            .iter()
            .any(|v| !v.is_finite() || *v <= 0.0)
    {
        return Err(KvickError::message(
            "Heatmap cell dimensions must be positive",
        ));
    }
    Ok(())
}

/// Pies, radars and radial bars keep their rows instead of columns.
#[inline(never)]
fn prepare_round_mark(
    s: &NativeRenderSeries,
    o: NativeMarkOptions,
    [x, y]: [&StoredColumn; 2],
    [x_count, y_count]: [Option<usize>; 2],
) -> KvickResult<NativeMarkSeriesData> {
    let mut rows = Vec::with_capacity(s.length);
    let mut bounds = DataBounds::empty();
    let mut pie_total = 0.0;
    if s.mark == MarkKind::Pie {
        for i in 0..s.length {
            let value = y.value_at(i);
            if value.is_finite() && value < 0.0 {
                return Err(KvickError::message("Pie values must be nonnegative"));
            }
            if x.value_at(i).is_finite() && value.is_finite() {
                pie_total += value;
            }
        }
        if !pie_total.is_finite() {
            return Err(KvickError::message("Pie total overflowed"));
        }
    }
    let mut angle = -std::f64::consts::FRAC_PI_2;
    // One bit for each category.
    let mut seen_categories = vec![0_u64; x_count.unwrap_or(0).div_ceil(64)];
    let mut seen_numbers = HashSet::new();
    let mut is_new = |category: f64| {
        if x_count.is_none() {
            return seen_numbers.insert(category.to_bits());
        }
        let category = category as usize;
        let seen = &mut seen_categories[category / 64];
        let new = *seen & (1 << (category % 64)) == 0;
        *seen |= 1 << (category % 64);
        new
    };
    for i in 0..s.length {
        let px = x.value_at(i);
        let py = y.value_at(i);
        if !px.is_finite() || !py.is_finite() {
            continue;
        }
        for (count, value) in [(x_count, px), (y_count, py)] {
            if let Some(count) = count
                && (value.fract() != 0.0 || value < 0.0 || value >= count as f64)
            {
                return Err(KvickError::message(format!(
                    "Category code outside dictionary in {} row {i}",
                    s.id
                )));
            }
        }
        let mut row = NativeMarkRow {
            index: i,
            x: px,
            y: py,
            rect: [px, py, px, py],
            values: [0.0; 5],
        };
        match s.mark {
            MarkKind::Radar | MarkKind::Radial => {
                if py < 0.0 {
                    return Err(KvickError::message("Polar values must be nonnegative"));
                }
                if !is_new(px) {
                    return Err(KvickError::message(
                        "Duplicate polar category; aggregate explicitly",
                    ));
                }
                row.rect = [px, 0.0, px, py];
            }
            MarkKind::Pie => {
                if !is_new(px) {
                    return Err(KvickError::message(
                        "Duplicate pie category; aggregate explicitly",
                    ));
                }
                if py == 0.0 || pie_total == 0.0 {
                    continue;
                }
                let end = angle + py / pie_total * std::f64::consts::TAU;
                row.values = [py / pie_total, 0.0, 0.0, angle, end];
                angle = end;
            }
            _ => unreachable!("the other marks stay in their columns"),
        }
        bounds.x_min = bounds.x_min.min(row.rect[0]);
        bounds.y_min = bounds.y_min.min(row.rect[1]);
        bounds.x_max = bounds.x_max.max(row.rect[2]);
        bounds.y_max = bounds.y_max.max(row.rect[3]);
        rows.push(row);
    }
    let mut order: Vec<_> = (0..rows.len()).collect();
    order.sort_unstable_by(|a, b| {
        let (a, b) = (&rows[*a], &rows[*b]);
        a.x.total_cmp(&b.x).then_with(|| a.y.total_cmp(&b.y))
    });
    Ok(NativeMarkSeriesData {
        grid: None,
        columns: None,
        bar_slot: None,
        rows,
        order,
        horizontal: o.orientation.as_deref() == Some("horizontal"),
        category_count: x_count.unwrap_or(0),
        bounds: bounds.is_valid().then_some(bounds),
        color_domain: [f64::INFINITY, f64::NEG_INFINITY],
        options: o,
    })
}

/// What bars around a circle look like, for finding those that later ones cover.
fn polar_shape(
    input: &NativeRenderInput,
    series: &NativeRenderSeries,
) -> Option<super::shown_bars::BarShape> {
    if series.mark != MarkKind::PolarBar {
        return None;
    }
    let default = NativeMarkOptions::default();
    let options = series.options.as_ref().unwrap_or(&default);
    let color = match &options.color_scale {
        Some(scale) => scale
            .colors
            .iter()
            .map(|color| color[3])
            .fold(1.0, f32::min),
        None => {
            let index = input.series.iter().position(|other| other.id == series.id);
            let style = native_resolve_series_style(&input.theme, series);
            let fill = style.fill_color.or(series.color);
            let fill = fill.unwrap_or_else(|| input.theme.palette_color(index.unwrap_or(0)));
            fill[3].min(series.color_override.map_or(1.0, |color| color[3]))
        }
    };
    let fill = options.fill.and_then(|fill| fill.opacity).unwrap_or(1.0);
    Some(super::shown_bars::BarShape {
        width: polar_bar_turns(options),
        base: options.baseline.unwrap_or(0.0),
        layers: super::shown_bars::covering_layers(color * fill * series.opacity.unwrap_or(1.0)),
    })
}

pub(super) fn native_mark_series<'a>(
    layout: &'a NativePreparedLayout,
    series: &NativePreparedSeries,
) -> Option<&'a NativeMarkSeriesData> {
    layout.mark_data.as_ref()?.series.get(&series.series_id)
}

fn mark_rect(
    layout: &NativePreparedLayout,
    series: &NativePreparedSeries,
    data: &NativeMarkSeriesData,
    row: &NativeMarkRow,
) -> [f64; 4] {
    let xs = &layout.scales[series.x_scale_index];
    let ys = &layout.scales[series.y_scale_index];
    let position = if series.mark == MarkKind::Bar {
        native_edge_position
    } else {
        interpolate_scale_position
    };
    let mut a = [position(row.rect[0], xs), position(row.rect[1], ys)];
    let mut b = [position(row.rect[2], xs), position(row.rect[3], ys)];
    if matches!(
        series.mark,
        MarkKind::Candlestick | MarkKind::Ohlc | MarkKind::Boxplot | MarkKind::Errorbar
    ) {
        let width = mark_width(series, data) * 0.5;
        a[0] -= width;
        b[0] += width;
    }
    if series.mark == MarkKind::Bar
        && data.options.band_width.is_none()
        && let Some([offset, width]) = series.bar_band
    {
        let dimension = usize::from(data.horizontal);
        let category = if data.horizontal { row.y } else { row.x };
        let scale = if data.horizontal { ys } else { xs };
        let center = interpolate_scale_position(category, scale) + offset;
        a[dimension] = center - width * 0.5;
        b[dimension] = center + width * 0.5;
    }
    [
        a[0].min(b[0]),
        a[1].min(b[1]),
        a[0].max(b[0]),
        a[1].max(b[1]),
    ]
}
fn pie_frame(pane: &NativePreparedPane, options: &NativeMarkOptions) -> (f64, f64, f64, f64) {
    let [x, y, w, h] = pane.rect;
    // Leave room for the antialiased outer edge inside the pane scissor.
    // Keep this in the shared frame so rendering and picking use the same radius.
    let radius = (w.min(h) * 0.5 - 2.0).max(0.0);
    (
        x + w * 0.5,
        y + h * 0.5,
        radius,
        radius * options.inner_radius.unwrap_or(0.0),
    )
}
/// The color of a value on the scale of a mark, before the opacity of the series.
pub(super) fn scale_color(data: &NativeMarkSeriesData, value: f64) -> Color {
    let [low, high] = data.color_domain;
    let fraction = if high > low {
        (value - low) / (high - low)
    } else {
        0.5
    };
    let scale = data.options.color_scale.as_ref();
    color_at(super::native_heatmap::scale_colors(scale), fraction)
}
/// The color of a rising or falling candle, before the opacity of the series.
fn candle_color(options: &NativeMarkOptions, row: &NativeMarkRow) -> Color {
    if row.y >= row.values[0] {
        options.rising_color.unwrap_or([0.05, 0.6, 0.35, 1.0])
    } else {
        options.falling_color.unwrap_or([0.85, 0.15, 0.2, 1.0])
    }
}
impl NativeMarkOptions {
    /// The color of a slice or a ring.
    pub(super) fn slice_color(&self, theme: &ThemeSpec, index: usize) -> Color {
        match self.colors.len() {
            0 => theme.palette_color(index),
            count => self.colors[index % count],
        }
    }
}

pub(super) fn color_at(colors: &[Color], fraction: f64) -> Color {
    if colors.is_empty() {
        return [0.1, 0.5, 0.8, 1.0];
    }
    let t = fraction.clamp(0.0, 1.0) * (colors.len() - 1) as f64;
    let lo = t.floor() as usize;
    let hi = (lo + 1).min(colors.len() - 1);
    let f = (t - lo as f64) as f32;
    std::array::from_fn(|i| colors[lo][i] + (colors[hi][i] - colors[lo][i]) * f)
}

#[allow(clippy::too_many_arguments)]
pub(super) fn render_native_mark(
    layout: &NativePreparedLayout,
    series: &NativePreparedSeries,
    data: &NativeMarkSeriesData,
    pane: &NativePreparedPane,
    metrics: RenderMetrics,
    solids: &mut Vec<SolidVertex>,
    fills: &mut Vec<FillInstance>,
    lines: &mut Vec<LineSegmentInstance>,
    series_index: usize,
) {
    if matches!(
        series.mark,
        MarkKind::Radar | MarkKind::Radial | MarkKind::PolarBar
    ) {
        render_polar_mark(
            layout,
            series,
            data,
            pane,
            metrics,
            solids,
            lines,
            series_index,
        );
        return;
    }
    let dpr = metrics.device_pixel_ratio;
    let clip = native_device_rect(pane.rect, dpr);
    let base = native_series_fill_color(&layout.theme, series, series_index, 1.0);
    let point = |x: f64, y: f64| [(x * dpr as f64) as f32, (y * dpr as f64) as f32];
    if series.mark == MarkKind::Pie {
        render_pie(layout, series, data, pane, metrics, solids);
        return;
    }
    let mut draw = |row: &NativeMarkRow, mut rect: [f64; 4]| {
        if matches!(series.mark, MarkKind::Bar | MarkKind::Interval) {
            // Edges are not antialiased. A bar that is thinner than a device pixel would disappear
            // wherever it lies between two pixel centers.
            let across = usize::from(series.mark == MarkKind::Bar && data.horizontal);
            let missing =
                1.0 / f64::from(metrics.device_pixel_ratio) - (rect[across + 2] - rect[across]);
            if missing > 0.0 {
                rect[across] -= missing * 0.5;
                rect[across + 2] += missing * 0.5;
            }
        }
        if !rect.iter().all(|v| v.is_finite())
            || rect[2] < pane.rect[0]
            || rect[0] > pane.rect[0] + pane.rect[2]
            || rect[3] < pane.rect[1]
            || rect[1] > pane.rect[1] + pane.rect[3]
        {
            return;
        }
        let left = rect[0];
        let top = rect[1];
        let right = if series.mark == MarkKind::Interval {
            rect[2].max(rect[0] + interval_pixels(data, f64::from(dpr)))
        } else {
            rect[2]
        };
        let bottom = rect[3];
        // Grouped, stacked, and horizontal bars must also omit empty outlines.
        if series.mark == MarkKind::Bar && (left == right || top == bottom) {
            return;
        }
        if matches!(
            series.mark,
            MarkKind::Heatmap | MarkKind::Bar | MarkKind::Interval
        ) {
            let color = if data.options.color_field.is_some() {
                let mut color = data.options.colors[row.values[4] as usize];
                color[3] *= series.opacity.unwrap_or(1.0);
                color
            } else if series.mark == MarkKind::Heatmap {
                let mut color = scale_color(data, row.values[0]);
                color[3] *= series.opacity.unwrap_or(1.0);
                color
            } else {
                base
            };
            if series.mark == MarkKind::Heatmap {
                native_add_shaped_rect(
                    fills,
                    metrics,
                    point(left, top),
                    point(right, bottom),
                    clip,
                    color,
                    FillInstance::cell(data.options.cell_gap.unwrap_or(0.0) * dpr),
                );
            } else if series.mark == MarkKind::Bar {
                let radius = series.corner_radius * dpr * row.values[3] as f32;
                let scale = &layout.scales[if data.horizontal {
                    series.x_scale_index
                } else {
                    series.y_scale_index
                }];
                let end = interpolate_scale_position(row.values[2], scale);
                let start = interpolate_scale_position(row.values[1], scale);
                // The parts of a stack stay apart as far as the theme asks, if they are large enough.
                let gap = layout.theme.marks.bar.stack_gap.unwrap_or(0.0).max(0.0);
                let gap = f64::from((gap * dpr).round() / dpr);
                let [mut left, mut top, mut right, mut bottom] = [left, top, right, bottom];
                let across = if data.horizontal {
                    bottom - top
                } else {
                    right - left
                };
                let upon_another = data.options.stack.is_some() && row.values[1] != 0.0;
                if upon_another && across >= gap * 3.0 && (end - start).abs() >= gap * 3.0 {
                    match (data.horizontal, end > start) {
                        (true, true) => left += gap,
                        (true, false) => right -= gap,
                        (false, true) => top += gap,
                        (false, false) => bottom -= gap,
                    }
                }
                let radii = if data.horizontal {
                    if end > start {
                        [0.0, radius, radius, 0.0]
                    } else {
                        [radius, 0.0, 0.0, radius]
                    }
                } else if end < start {
                    [radius, radius, 0.0, 0.0]
                } else {
                    [0.0, 0.0, radius, radius]
                };
                let stroke = series.stroke_color.map(|_| {
                    (
                        series.line_width * dpr,
                        native_series_stroke_color(&layout.theme, series, series_index, 1.0),
                    )
                });
                native_add_bar(
                    solids,
                    fills,
                    metrics,
                    [
                        (left * dpr as f64) as f32,
                        (top * dpr as f64) as f32,
                        (right * dpr as f64) as f32,
                        (bottom * dpr as f64) as f32,
                    ],
                    radii,
                    clip,
                    color,
                    stroke,
                );
            } else if series.mark == MarkKind::Interval && series.stroke_color.is_some() {
                native_add_bar(
                    solids,
                    fills,
                    metrics,
                    [
                        (left * dpr as f64) as f32,
                        (top * dpr as f64) as f32,
                        (right * dpr as f64) as f32,
                        (bottom * dpr as f64) as f32,
                    ],
                    [series.corner_radius * dpr; 4],
                    clip,
                    color,
                    Some((
                        series.line_width * dpr,
                        native_series_stroke_color(&layout.theme, series, series_index, 1.0),
                    )),
                );
            } else {
                native_add_shaped_rect(
                    fills,
                    metrics,
                    point(left, top),
                    point(right, bottom),
                    clip,
                    color,
                    series.corner_radius * dpr,
                );
            }
            return;
        }
        render_range_mark(
            layout,
            series,
            data,
            row,
            metrics,
            [left, top, right, bottom],
            clip,
            base,
            solids,
            fills,
            lines,
        );
    };
    visit_shapes(layout, series, data, pane, f64::from(dpr), &mut draw);
}

/// Candles, OHLC bars, box plots and error bars.
#[inline(never)]
#[allow(clippy::too_many_arguments)]
fn render_range_mark(
    layout: &NativePreparedLayout,
    series: &NativePreparedSeries,
    data: &NativeMarkSeriesData,
    row: &NativeMarkRow,
    metrics: RenderMetrics,
    [left, top, right, bottom]: [f64; 4],
    clip: [f32; 4],
    base: Color,
    solids: &mut Vec<SolidVertex>,
    fills: &mut Vec<FillInstance>,
    lines: &mut Vec<LineSegmentInstance>,
) {
    let dpr = metrics.device_pixel_ratio;
    let point = |x: f64, y: f64| [(x * dpr as f64) as f32, (y * dpr as f64) as f32];
    let ys = &layout.scales[series.y_scale_index];
    let y = |v| interpolate_scale_position(v, ys);
    let center = (left + right) * 0.5;
    let mut color = base;
    if matches!(series.mark, MarkKind::Candlestick | MarkKind::Ohlc) {
        color = candle_color(&data.options, row);
        color[3] *= series.opacity.unwrap_or(1.0);
    }
    let mut wide_line = |a: [f64; 2], b: [f64; 2], width: f32| {
        let mut a = point(a[0], a[1]);
        let mut b = point(b[0], b[1]);
        // Upright and level lines cover whole pixels, so that all of them look equally strong.
        for axis in 0..2 {
            if a[axis] == b[axis] {
                a[axis] = native_snap_stroke_center(a[axis], width * dpr);
                b[axis] = a[axis];
            }
        }
        if let Some(segment) = native_clip_line_segment_to_rect(a, b, clip) {
            native_add_line_segment_pixels(
                lines,
                segment.start,
                segment.start,
                segment.end,
                segment.end,
                width * dpr,
                color,
                [1.0, 1.0],
                LineJoin::Miter,
            );
        }
    };
    let mut line = |a: [f64; 2], b: [f64; 2]| wide_line(a, b, 1.0);
    if series.mark != MarkKind::Boxplot {
        line([center, top], [center, bottom]);
    }
    match series.mark {
        MarkKind::Candlestick => {
            let a = y(row.values[0]);
            let b = y(row.y);
            native_add_shaped_rect(
                fills,
                metrics,
                point(left, a.min(b)),
                point(right, a.max(b).max(a.min(b) + 1.0)),
                clip,
                color,
                series.corner_radius * dpr,
            );
        }
        MarkKind::Ohlc => {
            line([left, y(row.values[0])], [center, y(row.values[0])]);
            line([center, y(row.y)], [right, y(row.y)]);
        }
        MarkKind::Boxplot => {
            let a = y(row.values[3]);
            let b = y(row.values[4]);
            let mut fill = color;
            fill[3] *= 0.35;
            let [x0, y0] = point(left, a.min(b));
            let [x1, y1] = point(right, a.max(b));
            native_add_bar(
                solids,
                fills,
                metrics,
                [x0, y0, x1, y1],
                [series.corner_radius * dpr; 4],
                clip,
                fill,
                Some((dpr, color)),
            );
            let end = (right - left) * 0.25;
            for (whisker, edge) in [(row.values[1], a), (row.values[2], b)] {
                line([center, edge], [center, y(whisker)]);
                line([center - end, y(whisker)], [center + end, y(whisker)]);
            }
            // Its ends reach half of its width further.
            wide_line([left + 1.0, y(row.y)], [right - 1.0, y(row.y)], 2.0);
        }
        _ => {
            line([left, top], [right, top]);
            line([left, bottom], [right, bottom]);
            line(
                [center - (right - left) * 0.3, y(row.y)],
                [center + (right - left) * 0.3, y(row.y)],
            );
        }
    }
}

#[inline(never)]
fn render_pie(
    layout: &NativePreparedLayout,
    series: &NativePreparedSeries,
    data: &NativeMarkSeriesData,
    pane: &NativePreparedPane,
    metrics: RenderMetrics,
    solids: &mut Vec<SolidVertex>,
) {
    let dpr = metrics.device_pixel_ratio;
    let (cx, cy, outer, inner) = pie_frame(pane, &data.options);
    let pad = data.options.pad_angle;
    let pixel = round_detail::pixel_angle(outer, f64::from(dpr));
    for (row, [start, end], gap) in round_detail::pie_slices(&data.rows, pad, pixel) {
        let mut color = data.options.slice_color(&layout.theme, row.x as usize);
        color[3] *= series.opacity.unwrap_or(1.0);
        super::native_polar::arc(
            solids,
            metrics,
            [cx, cy],
            inner,
            outer,
            start - gap * 0.5,
            end - start + gap,
            f64::from(series.corner_radius),
            round_detail::gap_distance(gap, outer),
            color,
        );
    }
}

pub(super) fn native_extended_point(
    layout: &NativePreparedLayout,
    series: &NativePreparedSeries,
    data: &NativeMarkSeriesData,
    row: &NativeMarkRow,
    distance: f64,
) -> NativePickCandidate {
    let pane = || {
        let mut panes = layout.panes.iter();
        panes.find(|pane| pane.pane_id == series.pane_id).unwrap()
    };
    let mut values = NativeMarkValues::default();
    let geometry = match series.mark {
        MarkKind::Bar => {
            values.value = Some(if data.horizontal { row.x } else { row.y });
            if data.options.stack.is_some() {
                values.stack_start = Some(row.values[1]);
                values.stack_end = Some(row.values[2]);
            }
            NativePickGeometry::Bar {
                baseline: row.values[1],
                width: series
                    .bar_band
                    .map(|band| band[1] as f32)
                    .or(series.bar_width),
            }
        }
        MarkKind::Radar => {
            values.value = Some(row.y);
            NativePickGeometry::Point
        }
        MarkKind::PolarBar => {
            values.value = Some(row.y);
            let (a, b, start, sweep) = polar_bar_geometry(layout, series, data, row);
            NativePickGeometry::Arc {
                start_angle: start,
                end_angle: start + sweep,
                inner_radius: a.min(b),
            }
        }
        MarkKind::Radial => {
            values.value = Some(row.y);
            values.fraction = Some(polar_fraction(layout, series, row.y));
            let start = data
                .options
                .start_angle
                .unwrap_or(-std::f64::consts::FRAC_PI_2);
            NativePickGeometry::Arc {
                start_angle: start,
                end_angle: start
                    + polar_sweep(&data.options) * polar_fraction(layout, series, row.y),
                inner_radius: {
                    let radius = pie_frame(pane(), &data.options).2;
                    if radius > 0.0 {
                        radial_band(data, row.x, radius).0 / radius
                    } else {
                        0.0
                    }
                },
            }
        }
        MarkKind::Pie => {
            values.value = Some(row.y);
            values.fraction = Some(row.values[0]);
            NativePickGeometry::Arc {
                start_angle: row.values[3],
                end_angle: row.values[4],
                inner_radius: data.options.inner_radius.unwrap_or(0.0),
            }
        }
        MarkKind::Interval => {
            values.start = Some(row.rect[0]);
            values.end = Some(row.rect[2]);
            NativePickGeometry::Cell { bounds: row.rect }
        }
        MarkKind::Heatmap => {
            values.value = Some(row.values[0]);
            NativePickGeometry::Cell { bounds: row.rect }
        }
        _ => {
            values.low = Some(row.values[1]);
            values.high = Some(row.values[2]);
            if matches!(series.mark, MarkKind::Candlestick | MarkKind::Ohlc) {
                values.open = Some(row.values[0]);
                values.close = Some(row.y);
            } else {
                if series.mark == MarkKind::Errorbar {
                    values.value = Some(row.y);
                } else {
                    values.median = Some(row.y);
                }
                if series.mark == MarkKind::Boxplot {
                    values.q1 = Some(row.values[3]);
                    values.q3 = Some(row.values[4]);
                }
            }
            NativePickGeometry::Interval {
                low: row.values[1],
                high: row.values[2],
            }
        }
    };
    let mut item = native_pick_item(
        series,
        row.index,
        row.x,
        row.y,
        distance,
        geometry,
        native_index_provenance(series, row.index),
    );
    item.color = match series.mark {
        MarkKind::Interval | MarkKind::Bar | MarkKind::Heatmap
            if data.options.color_field.is_some() =>
        {
            Some(data.options.colors[row.values[4] as usize])
        }
        MarkKind::Pie | MarkKind::Radial => {
            Some(data.options.slice_color(&layout.theme, row.x as usize))
        }
        MarkKind::PolarBar if data.options.color_scale.is_none() => series.fill_color,
        MarkKind::Heatmap | MarkKind::PolarBar => Some(scale_color(data, row.values[0])),
        MarkKind::Candlestick | MarkKind::Ohlc => Some(candle_color(&data.options, row)),
        _ => None,
    };
    item.values = Some(Box::new(values));
    let (canvas_x, canvas_y) = if matches!(
        series.mark,
        MarkKind::Radar | MarkKind::Radial | MarkKind::PolarBar
    ) {
        let p = polar_anchor(layout, series, data, pane(), row);
        (p[0], p[1])
    } else if series.mark == MarkKind::Pie {
        let (x, y, r, inner) = pie_frame(pane(), &data.options);
        let a = (row.values[3] + row.values[4]) * 0.5;
        let size = row.values[4] - row.values[3];
        let gap = round_detail::slice_gap(data.options.pad_angle, size);
        let tip = round_detail::slice_tip(round_detail::gap_distance(gap, r), size);
        let radius = (r + inner.max(tip).min(r)) * 0.5;
        (x + radius * a.cos(), y + radius * a.sin())
    } else {
        let rect = mark_rect(layout, series, data, row);
        if series.mark == MarkKind::Interval {
            let pane = pane();
            // Place the keyboard cursor inside the visible portion, retaining source geometry.
            (
                (rect[0].max(pane.rect[0]) + rect[2].min(pane.rect[0] + pane.rect[2])) * 0.5,
                (rect[1].max(pane.rect[1]) + rect[3].min(pane.rect[1] + pane.rect[3])) * 0.5,
            )
        } else {
            ((rect[0] + rect[2]) * 0.5, (rect[1] + rect[3]) * 0.5)
        }
    };
    item.canvas_x = Some(canvas_x);
    item.canvas_y = Some(canvas_y);
    NativePickCandidate {
        item,
        canvas_x,
        canvas_y,
    }
}

#[cfg_attr(target_arch = "wasm32", inline(never))]
pub(super) fn native_extended_pick(
    layout: &NativePreparedLayout,
    pane: &NativePreparedPane,
    x: f64,
    y: f64,
    tolerance: f64,
) -> Option<NativePickCandidate> {
    let mut best: Option<NativePickCandidate> = None;
    for series in layout.series.iter().filter(|s| s.pane_id == pane.pane_id) {
        let Some(data) = native_mark_series(layout, series) else {
            continue;
        };
        if matches!(
            series.mark,
            MarkKind::Radar | MarkKind::Radial | MarkKind::PolarBar
        ) {
            if let Some(candidate) = pick_polar_mark(layout, series, data, pane, x, y, tolerance)
                && best
                    .as_ref()
                    .is_none_or(|b| candidate.item.distance_px < b.item.distance_px)
            {
                best = Some(candidate);
            }
            continue;
        }
        if series.mark == MarkKind::Pie {
            let (cx, cy, r, inner) = pie_frame(pane, &data.options);
            let distance = (x - cx).hypot(y - cy);
            if distance > r || distance < inner {
                continue;
            }
            let angle = ((y - cy).atan2(x - cx) + std::f64::consts::FRAC_PI_2)
                .rem_euclid(std::f64::consts::TAU)
                - std::f64::consts::FRAC_PI_2;
            let i = data.rows.partition_point(|row| row.values[4] <= angle);
            if let Some(row) = data.rows.get(i) {
                let size = row.values[4] - row.values[3];
                let gap = round_detail::slice_gap(data.options.pad_angle, size);
                let gap = round_detail::gap_angle(round_detail::gap_distance(gap, r), distance);
                if angle >= row.values[3] + gap && angle <= row.values[4] - gap {
                    return Some(native_extended_point(layout, series, data, row, 0.0));
                }
            }
            continue;
        }
        if series.mark == MarkKind::Interval {
            let xs = &layout.scales[series.x_scale_index];
            let ys = &layout.scales[series.y_scale_index];
            let radius = if tolerance.is_finite() {
                tolerance
            } else {
                12.0
            };
            let Some(reader) = data.columns.as_ref().map(MarkReader::new) else {
                continue;
            };
            let at = inverse_interpolate_scale_position(x, xs);
            // First the interval below the pointer, as there can be many beside it.
            let radii = native_search_steps(series.length, radius);
            for radius in std::iter::once(0.0).chain(radii) {
                let [xa, xb] =
                    [-radius, radius].map(|by| inverse_interpolate_scale_position(x + by, xs));
                let [ya, yb] =
                    [-radius, radius].map(|by| inverse_interpolate_scale_position(y + by, ys));
                let mut found = false;
                let domains = [[xa.min(xb), xa.max(xb)], [ya.min(yb), ya.max(yb)]];
                for row in interval_rows(&reader, domains[0], domains[1]) {
                    if radius == 0.0 && (at < row.rect[0] || at >= row.rect[2]) {
                        continue;
                    }
                    let rect = mark_rect(layout, series, data, &row);
                    let distance =
                        native_distance_to_rect(x, y, rect[0], rect[2], rect[1], rect[3]);
                    if distance > radius {
                        continue;
                    }
                    found = true;
                    if best
                        .as_ref()
                        .is_none_or(|old| distance <= old.item.distance_px)
                    {
                        best = Some(native_extended_point(layout, series, data, &row, distance));
                    }
                }
                if found {
                    break;
                }
            }
            continue;
        }
        if series.mark == MarkKind::Heatmap {
            if let Some(candidate) = native_heatmap_pick(
                layout,
                series,
                data,
                x,
                y,
                if tolerance.is_finite() {
                    tolerance
                } else {
                    64.0
                },
            ) && best
                .as_ref()
                .is_none_or(|old| candidate.item.distance_px < old.item.distance_px)
            {
                if candidate.item.distance_px == 0.0 {
                    return Some(candidate);
                }
                best = Some(candidate);
            }
            continue;
        }
        let scale = &layout.scales[if data.horizontal {
            series.y_scale_index
        } else {
            series.x_scale_index
        }];
        let pointer = if data.horizontal { y } else { x };
        let tolerance = if tolerance.is_finite() {
            tolerance
        } else {
            64.0
        };
        let a = inverse_interpolate_scale_position(
            pointer - tolerance - mark_width(series, data),
            scale,
        );
        let b = inverse_interpolate_scale_position(
            pointer + tolerance + mark_width(series, data),
            scale,
        );
        let Some(reader) = data.columns.as_ref().map(MarkReader::new) else {
            continue;
        };
        // The width of a bar can be one on the axis.
        let columns = data.columns.as_ref();
        let reach = (columns.map_or(0.0, MarkColumns::width) * 0.5).max(0.5);
        let places = reader.places(a.min(b) - reach, a.max(b) + reach);
        let winner = nearest_shape(layout, series, data, &reader, places, [x, y], tolerance);
        if let Some((row, distance)) = winner
            && best.as_ref().is_none_or(|b| distance < b.item.distance_px)
        {
            best = Some(native_extended_point(layout, series, data, &row, distance));
        }
    }
    best
}

fn native_heatmap_pick(
    layout: &NativePreparedLayout,
    series: &NativePreparedSeries,
    data: &NativeMarkSeriesData,
    x: f64,
    y: f64,
    tolerance: f64,
) -> Option<NativePickCandidate> {
    if let Some(grid) = &data.grid {
        return super::native_heatmap::pick_grid(layout, series, data, grid, x, y, tolerance);
    }
    let xs = &layout.scales[series.x_scale_index];
    let ys = &layout.scales[series.y_scale_index];
    let reader = MarkReader::new(data.columns.as_ref()?);
    // First the cell below the pointer.
    let radii = native_search_steps(series.length, tolerance);
    for radius in std::iter::once(0.0).chain(radii) {
        let a = inverse_interpolate_scale_position(x - radius, xs);
        let b = inverse_interpolate_scale_position(x + radius, xs);
        let c = inverse_interpolate_scale_position(y - radius, ys);
        let d = inverse_interpolate_scale_position(y + radius, ys);
        let mut best: Option<(NativeMarkRow, f64)> = None;
        for index in reader.cells([a.min(b), a.max(b)], [c.min(d), c.max(d)]) {
            let Some(row) = reader.row(index) else {
                continue;
            };
            let rect = mark_rect(layout, series, data, &row);
            let distance = native_distance_to_rect(x, y, rect[0], rect[2], rect[1], rect[3]);
            // Of cells that cover each other, the last one shows.
            let nearer = |(old_row, old): (NativeMarkRow, f64)| {
                distance < old || (distance == old && row.index > old_row.index)
            };
            if distance <= radius && best.is_none_or(nearer) {
                best = Some((row, distance));
            }
        }
        if let Some((row, distance)) = best {
            return Some(native_extended_point(layout, series, data, &row, distance));
        }
    }
    None
}

/// The intervals that reach into a part of the axes.
pub(super) fn interval_rows<'b>(
    reader: &'b MarkReader<'_>,
    [x_from, x_to]: [f64; 2],
    [y_from, y_to]: [f64; 2],
) -> impl Iterator<Item = NativeMarkRow> + 'b {
    let lanes = reader.lanes(y_from, y_to).iter();
    lanes
        .flat_map(move |lane| reader.lane_rows(lane, x_from, x_to))
        .filter_map(|index| reader.row(index))
}

/// How wide an interval is at least.
fn interval_pixels(data: &NativeMarkSeriesData, device_pixel_ratio: f64) -> f64 {
    let requested = data.options.min_width.unwrap_or(1.0);
    requested.max(1.0 / device_pixel_ratio)
}

/// Calls `draw` with the shapes of a view and where they lie on the canvas. Where many rows share
/// a pixel, a few shapes stand for all of them.
fn visit_shapes(
    layout: &NativePreparedLayout,
    series: &NativePreparedSeries,
    data: &NativeMarkSeriesData,
    pane: &NativePreparedPane,
    device_pixel_ratio: f64,
    draw: &mut dyn FnMut(&NativeMarkRow, [f64; 4]),
) {
    let Some(columns) = &data.columns else {
        return;
    };
    let reader = MarkReader::new(columns);
    let width = mark_width(series, data);
    let scales = [series.x_scale_index, series.y_scale_index].map(|index| &layout.scales[index]);
    let [x_domain, y_domain] = [0, 1].map(|dimension| {
        let start = pane.rect[dimension];
        let ends = [start - width, start + pane.rect[dimension + 2] + width];
        let [a, b] = ends.map(|end| inverse_interpolate_scale_position(end, scales[dimension]));
        [a.min(b), a.max(b)]
    });
    let place = |row: &NativeMarkRow| mark_rect(layout, series, data, row);
    if matches!(series.mark, MarkKind::Interval | MarkKind::Heatmap) {
        visit_cells(
            layout,
            series,
            data,
            &reader,
            [x_domain, y_domain],
            device_pixel_ratio,
            draw,
        );
        return;
    }

    let along = usize::from(data.horizontal);
    let scale = scales[along];
    let [from, to] = [x_domain, y_domain][along];
    let reach = (columns.width() * 0.5).max(0.5);
    let places = reader.places(from - reach, to + reach);
    let pixels = pane.rect[along + 2] * device_pixel_ratio;
    let grouped = matches!(series.mark, MarkKind::Candlestick | MarkKind::Ohlc);
    if grouped && places.len() as f64 > pixels {
        // With less than a pixel for each, candles only show anything together. A power of two
        // keeps the groups while the view zooms a little.
        let unit = scale::ScalePositions::new(scale).distance(1.0);
        let grouped = data.options.width.unwrap_or(MARK_WIDTH);
        let step = ((grouped * 1.25).max(1.0) / unit).log2().ceil().exp2();
        if step.is_finite() && step > 0.0 {
            // A candle of many has room for its full width.
            let more = (grouped - width) * 0.5;
            for part in reader.steps(scale, step, places) {
                if let Some(row) = reader.candle(part) {
                    let [left, top, right, bottom] = place(&row);
                    draw(&row, [left - more, top, right + more, bottom]);
                }
            }
            return;
        }
    } else if places.len() as f64 > pixels * 2.0
        && let Some(columns) = reader.pixel_columns(
            scale,
            bar_offset(series, data),
            device_pixel_ratio,
            places.clone(),
        )
    {
        for (column, places) in columns {
            if series.mark != MarkKind::Bar {
                let Some(MarkExtremes { rows, .. }) = reader.extremes(&places, false) else {
                    continue;
                };
                let one = usize::from(rows[0] == rows[1]);
                for row in rows[one..].iter().filter_map(|row| reader.row(*row)) {
                    draw(&row, place(&row));
                }
                continue;
            }
            for below in [false, true] {
                let Some(found) = reader.extremes(&places, below) else {
                    continue;
                };
                let Some((row, mut rect)) =
                    widest_bar(layout, series, data, &reader, &found, below)
                else {
                    continue;
                };
                // Next to each other without a gap and without covering each other.
                if (rect[along + 2] - rect[along]) * device_pixel_ratio < 1.0 {
                    rect[along] = column as f64 / device_pixel_ratio;
                    rect[along + 2] = (column + 1) as f64 / device_pixel_ratio;
                }
                draw(&row, rect);
            }
        }
        return;
    }
    for row in places.filter_map(|place| reader.row_at(place)) {
        draw(&row, place(&row));
    }
}

/// The shapes of intervals and heatmap cells, which fill both axes.
#[inline(never)]
fn visit_cells(
    layout: &NativePreparedLayout,
    series: &NativePreparedSeries,
    data: &NativeMarkSeriesData,
    reader: &MarkReader<'_>,
    [x_domain, y_domain]: [[f64; 2]; 2],
    device_pixel_ratio: f64,
    draw: &mut dyn FnMut(&NativeMarkRow, [f64; 4]),
) {
    let scale = &layout.scales[series.x_scale_index];
    let place = |row: &NativeMarkRow| mark_rect(layout, series, data, row);
    match series.mark {
        MarkKind::Interval => {
            for lane in reader.lanes(y_domain[0], y_domain[1]) {
                match reader.dense_lane_rows(lane, scale, x_domain, device_pixel_ratio) {
                    Some((rows, newest)) => {
                        let positions = scale::ScalePositions::new(scale);
                        let width = interval_pixels(data, device_pixel_ratio);
                        let mut rows = rows.iter().chain(&newest).copied().peekable();
                        let Some((any, _)) = rows.peek() else {
                            continue;
                        };
                        let [_, top, _, bottom] = place(any);
                        // Neighbors that touch and look the same become one.
                        let mut last: Option<(NativeMarkRow, [f64; 4])> = None;
                        for (row, first) in rows {
                            let [start, end] = [row.rect[0], row.rect[2]].map(|x| positions.at(x));
                            let first = positions.at(first);
                            let left = start.min(end);
                            let right = start.max(end).max(left + width).max(first);
                            let left = left.min(first);
                            if let Some((old, rect)) = &mut last
                                && series.stroke_color.is_none()
                                && old.values[4] == row.values[4]
                                && left <= rect[2]
                                && right >= rect[0]
                            {
                                rect[0] = rect[0].min(left);
                                rect[2] = rect[2].max(right);
                                continue;
                            }
                            if let Some((row, rect)) =
                                last.replace((row, [left, top, right, bottom]))
                            {
                                draw(&row, rect);
                            }
                        }
                        if let Some((row, rect)) = last {
                            draw(&row, rect);
                        }
                    }
                    None => reader
                        .lane_rows(lane, x_domain[0], x_domain[1])
                        .filter_map(|index| reader.row(index))
                        .for_each(|row| draw(&row, place(&row))),
                }
            }
        }
        MarkKind::Heatmap => {
            // A later cell covers an earlier one.
            let mut cells: Vec<_> = reader.cells(x_domain, y_domain).collect();
            cells.sort_unstable();
            cells
                .into_iter()
                .filter_map(|index| reader.row(index))
                .for_each(|row| draw(&row, place(&row)));
        }
        _ => {}
    }
}

/// How far the bars of a series lie from their category, in pixels.
fn bar_offset(series: &NativePreparedSeries, data: &NativeMarkSeriesData) -> f64 {
    match series.bar_band {
        Some([offset, _]) if data.options.band_width.is_none() => offset,
        _ => 0.0,
    }
}

/// One bar from the lowest to the highest edge of many that share a place on the screen. It has
/// the color of the one that reaches farthest, and no round corners.
fn widest_bar(
    layout: &NativePreparedLayout,
    series: &NativePreparedSeries,
    data: &NativeMarkSeriesData,
    reader: &MarkReader<'_>,
    found: &MarkExtremes,
    below: bool,
) -> Option<(NativeMarkRow, [f64; 4])> {
    let mut row = reader.row(found.rows[usize::from(!below)])?;
    let value = usize::from(!data.horizontal);
    row.rect[value] = found.low;
    row.rect[value + 2] = found.high;
    row.values[3] = 0.0;
    Some((row, mark_rect(layout, series, data, &row)))
}

/// The row whose shape is nearest to a point, and its distance.
fn nearest_shape(
    layout: &NativePreparedLayout,
    series: &NativePreparedSeries,
    data: &NativeMarkSeriesData,
    reader: &MarkReader<'_>,
    places: Range<usize>,
    [x, y]: [f64; 2],
    tolerance: f64,
) -> Option<(NativeMarkRow, f64)> {
    /// Reading more rows than that takes longer than a pointer move should.
    const ROWS: usize = 2048;
    let distance_to =
        |rect: [f64; 4]| native_distance_to_rect(x, y, rect[0], rect[2], rect[1], rect[3]);
    let mut nearest: Option<(NativeMarkRow, f64)> = None;
    // Whether the pointer is on the shape of one of these rows.
    let consider = |nearest: &mut Option<(NativeMarkRow, f64)>, places: Range<usize>| {
        for row in places.filter_map(|place| reader.row_at(place)) {
            let distance = distance_to(mark_rect(layout, series, data, &row));
            if distance <= tolerance && nearest.is_none_or(|(_, least)| distance < least) {
                *nearest = Some((row, distance));
                if distance == 0.0 {
                    return true;
                }
            }
        }
        false
    };
    if places.len() <= ROWS {
        consider(&mut nearest, places);
        return nearest;
    }

    let along = usize::from(data.horizontal);
    let index = [series.x_scale_index, series.y_scale_index][along];
    let offset = bar_offset(series, data);
    // Of the many rows of a pixel, the first beside the pointer that reaches it is the nearest.
    let pointer = inverse_interpolate_scale_position([x, y][along] - offset, &layout.scales[index]);
    let middle = reader.places(pointer, pointer).start;
    let beside = middle.saturating_sub(ROWS / 2)..middle.saturating_add(ROWS / 2);
    let mut columns = reader.pixel_columns(&layout.scales[index], offset, 1.0, places)?;
    let away = |column: i64| (column as f64 + 0.5 - [x, y][along]).abs();
    columns.sort_by(|a, b| away(a.0).total_cmp(&away(b.0)));
    for (column, places) in columns {
        let mut half_width = 0.0_f64;
        for below in [false, true] {
            let Some(found) = reader.extremes(&places, below) else {
                continue;
            };
            let Some((_, rect)) = widest_bar(layout, series, data, reader, &found, below) else {
                continue;
            };
            half_width = half_width.max((rect[along + 2] - rect[along]) * 0.5);
            let across = 1 - along;
            let pointer = [x, y][across];
            if rect[across] <= pointer && pointer <= rect[across + 2] {
                let few = places.len() <= ROWS;
                let start = beside.start.clamp(places.start, places.end);
                let end = beside.end.clamp(start, places.end);
                if consider(&mut nearest, if few { places.clone() } else { start..end }) {
                    return nearest;
                }
                if few {
                    continue;
                }
            }
            // Only the ends of the stretch can be nearest from outside of it.
            for index in found.rows {
                let Some(row) = reader.row(index) else {
                    continue;
                };
                let distance = distance_to(mark_rect(layout, series, data, &row));
                if distance <= tolerance && nearest.is_none_or(|(_, least)| distance < least) {
                    nearest = Some((row, distance));
                }
            }
        }
        // No shape farther away along the axis is nearer.
        if nearest.is_some_and(|(_, least)| least <= away(column) - 0.5 - half_width) {
            break;
        }
    }
    nearest
}

// Reserve pixel-sized glyphs in automatic continuous domains.
// Category bands already reserve space; explicit user domains remain exact.
pub(super) fn native_value_axis_domain(
    data: Option<&NativeMarkData>,
    scales: &[NativePreparedScale],
    series: &[NativePreparedSeries],
    axis_id: &str,
    domain: [f64; 2],
) -> [f64; 2] {
    let mut result = domain;
    for series in series {
        if series.mark.is_polar() || matches!(series.mark, MarkKind::Heatmap | MarkKind::Interval) {
            continue;
        }
        let mark = data.and_then(|data| data.series.get(&series.series_id));
        if mark.is_some_and(|mark| mark.options.stack_mode.as_deref() == Some("percent")) {
            continue;
        }
        let scale = &scales[if mark.is_some_and(|mark| mark.horizontal) {
            series.x_scale_index
        } else {
            series.y_scale_index
        }];
        if scale.axis_id != axis_id || scale.kind == crate::axis_ticks::AxisKind::Category {
            continue;
        }
        let bounds = domain.map(|value| scale::transform(scale.scale, value));
        let span = bounds[1] - bounds[0];
        let pixels = (scale.range[1] - scale.range[0]).abs();
        let mut edge = f64::from(series.line_width) * 0.5 + 1.0;
        if series.show_markers {
            edge =
                edge.max(f64::from(series.marker_radius + series.marker_stroke_width * 0.5) + 1.0);
        }
        let fraction = if pixels > edge * 2.0 {
            (edge / (pixels - edge * 2.0)).max(0.05)
        } else {
            0.05
        };
        let padding = span * fraction;
        let baseline = if matches!(series.mark, MarkKind::Bar | MarkKind::Area) {
            Some(series.baseline)
        } else {
            None
        };
        for (i, direction) in [(0, -1.0), (1, 1.0)] {
            if baseline == Some(domain[i]) {
                continue;
            }
            let value = scale::untransform(scale.scale, bounds[i] + direction * padding);
            if value.is_finite() && scale::transform(scale.scale, value).is_finite() {
                result[i] = if i == 0 {
                    result[i].min(value)
                } else {
                    result[i].max(value)
                };
            }
        }
    }
    result
}

/// Fit trace bounds and their pixel padding together. A marker trace's 5%
/// whitespace and radius share a single budget; a longer line can still own
/// either endpoint. Horizontal lines and time axes retain tight X domains.
pub(super) fn padded_axis_domain(
    scales: &[NativePreparedScale],
    series: &[NativePreparedSeries],
    axis_id: &str,
    fraction: f64,
) -> Option<[f64; 2]> {
    let axis_scale = scales.iter().find(|s| s.axis_id == axis_id)?.scale;
    let mut bounds = Vec::new();
    for s in series {
        if s.x_axis_id != axis_id && s.y_axis_id != axis_id {
            continue;
        }
        if !matches!(s.mark, MarkKind::Line | MarkKind::Scatter) {
            continue;
        }
        let Some(scale) = scales
            .iter()
            .find(|v| v.axis_id == axis_id && v.pane_id == s.pane_id)
        else {
            continue;
        };
        let Some(b) = s.bounds else {
            continue;
        };
        let horizontal = scale.dimension == "x";
        let has_markers = s.mark == MarkKind::Scatter || s.show_markers;
        let pixels = (scale.range[1] - scale.range[0]).abs();
        let extra = if has_markers && pixels > 0.0 {
            let radius = if s.point_styles.is_empty() {
                s.marker_radius
            } else {
                s.point_styles
                    .iter()
                    .map(|p| p.radius.unwrap_or(s.marker_radius))
                    .fold(0.0_f32, f32::max)
            };
            f64::from(radius + 1.0) / pixels
        } else {
            0.0
        };
        let pad = if horizontal && !has_markers {
            0.0
        } else {
            fraction + extra
        };
        if pad >= 0.49 {
            return None;
        }
        let lo = scale::transform(axis_scale, if horizontal { b.x_min } else { b.y_min });
        let hi = scale::transform(axis_scale, if horizontal { b.x_max } else { b.y_max });
        if !lo.is_finite() || !hi.is_finite() {
            return None;
        }
        bounds.push((lo, hi, pad));
    }
    let mut span = 0.0_f64;
    for &(lo, _, lp) in &bounds {
        for &(_, hi, hp) in &bounds {
            span = span.max((hi - lo) / (1.0 - lp - hp));
        }
    }
    if span <= 0.0 || !span.is_finite() {
        return None;
    }
    let domain = [
        bounds
            .iter()
            .map(|(lo, _, p)| lo - p * span)
            .fold(f64::INFINITY, f64::min),
        bounds
            .iter()
            .map(|(_, hi, p)| hi + p * span)
            .fold(f64::NEG_INFINITY, f64::max),
    ];
    Some(domain.map(|v| scale::untransform(axis_scale, v)))
}

pub(super) fn native_mark_axis_domain(
    data: Option<&NativeMarkData>,
    scales: &[NativePreparedScale],
    series: &[NativePreparedSeries],
    axis_id: &str,
    domain: [f64; 2],
) -> [f64; 2] {
    let mut result = domain;
    for series in series {
        let x = &scales[series.x_scale_index];
        let y = &scales[series.y_scale_index];
        let horizontal = data
            .and_then(|data| data.series.get(&series.series_id))
            .is_some_and(|mark| mark.horizontal);
        let scale = if x.axis_id == axis_id && !horizontal {
            x
        } else if y.axis_id == axis_id && (series.mark == MarkKind::Scatter || horizontal) {
            y
        } else {
            continue;
        };
        if scale.kind == crate::axis_ticks::AxisKind::Category {
            continue;
        }
        let available = (scale.range[1] - scale.range[0]).abs();
        // Half of an automatic bar, in units of the transformed axis.
        let mut half_bar = 0.0;
        let width = match series.mark {
            MarkKind::Scatter => {
                f64::from(series.marker_radius + series.marker_stroke_width * 0.5) + 1.0
            }
            MarkKind::Bar => {
                // With more bars than pixels, the half of one is not missed.
                if series.bar_width.is_none() {
                    if horizontal || series.length as f64 > available {
                        continue;
                    }
                    let drawn = (0..series.length)
                        .filter(|index| series.y_column.value_at(*index).is_finite())
                        .map(|index| scale::transform(scale.scale, series.x_column.value_at(index)))
                        .filter(|x| x.is_finite());
                    let Some(step) = native_smallest_step(drawn) else {
                        continue;
                    };
                    half_bar = step * NATIVE_BAR_SHARE * 0.5;
                }
                f64::from(series.bar_width.unwrap_or(0.0) + series.line_width) * 0.5 + 1.0
            }
            MarkKind::Candlestick | MarkKind::Ohlc | MarkKind::Boxplot | MarkKind::Errorbar => {
                let Some(mark) = data.and_then(|data| data.series.get(&series.series_id)) else {
                    continue;
                };
                mark_width(series, mark) * 0.5 + 1.0
            }
            _ => continue,
        };
        if available > width * 2.0 {
            let transformed = [
                scale::transform(scale.scale, domain[0]),
                scale::transform(scale.scale, domain[1]),
            ];
            let span = (transformed[1] - transformed[0]).abs() + half_bar * 2.0;
            let padding = half_bar + span * width / (available - width * 2.0);
            let lower = scale::untransform(scale.scale, transformed[0] - padding);
            let upper = scale::untransform(scale.scale, transformed[1] + padding);
            if lower.is_finite() && upper.is_finite() {
                result[0] = result[0].min(lower);
                result[1] = result[1].max(upper);
            }
        }
    }
    result
}

// Category dictionaries and per-series order indexes are prepared once. Hover only
// visits visible series and binary-searches the requested category, never the data columns.
#[cfg_attr(target_arch = "wasm32", inline(never))]
pub(super) fn native_category_bar_pick(
    layout: &NativePreparedLayout,
    pane: &NativePreparedPane,
    x: f64,
    y: f64,
    tolerance: Option<f64>,
) -> Option<NativePickResult> {
    let mut members = layout.series.iter().filter(|s| s.pane_id == pane.pane_id);
    let first = members.next()?;
    if first.mark != MarkKind::Bar || members.any(|s| s.mark != MarkKind::Bar) {
        return None;
    }
    let first_data = native_mark_series(layout, first)?;
    let horizontal = first_data.horizontal;
    let scale = &layout.scales[if horizontal {
        first.y_scale_index
    } else {
        first.x_scale_index
    }];
    let count = scale.category_count?;
    let pointer = if horizontal { y } else { x };
    let category = inverse_interpolate_scale_position(pointer, scale).round();
    if category < 0.0 || category >= count as f64 {
        return Some(NativePickResult::inactive());
    }
    let center = interpolate_scale_position(category, scale);
    if tolerance.is_some_and(|t| (pointer - center).abs() > t) {
        return Some(NativePickResult::inactive());
    }
    let mut result = NativePickResult::inactive();
    for series in layout.series.iter().filter(|s| {
        s.pane_id == pane.pane_id
            && s.x_axis_id == first.x_axis_id
            && s.y_axis_id == first.y_axis_id
    }) {
        let Some(data) = native_mark_series(layout, series) else {
            continue;
        };
        let Some(reader) = data.columns.as_ref().map(MarkReader::new) else {
            continue;
        };
        let mut places = reader.places(category, category);
        let Some(row) = places.find_map(|place| reader.row_at(place)) else {
            continue;
        };
        let distance = (pointer - center).abs();
        let candidate = native_extended_point(layout, series, data, &row, distance);
        if !result.active {
            result = native_navigate_pick_result(&pane.pane_id, candidate);
        } else {
            result.items.push(candidate.item);
        }
    }
    if result.active {
        result.canvas_x = Some(if horizontal { x } else { center });
        result.canvas_y = Some(if horizontal { center } else { y });
    }
    Some(result)
}

#[cfg(test)]
mod bar_spacing_tests {
    use super::*;

    #[test]
    fn capped_bars_keep_the_requested_gap_and_center_the_whole_group() {
        let group = NativeBarGroup {
            widths: vec![36.0, 36.0],
            gap: 4.0,
            ..Default::default()
        };
        for step in [100.0, 200.0, -100.0] {
            assert_eq!(bar_bands(&group, step), vec![[-20.0, 36.0], [20.0, 36.0]]);
        }
        let unequal = NativeBarGroup {
            widths: vec![20.0, 36.0],
            gap: 8.0,
            ..Default::default()
        };
        assert_eq!(
            bar_bands(&unequal, 100.0),
            vec![[-22.0, 20.0], [14.0, 36.0]]
        );
    }

    #[test]
    fn dense_groups_shrink_without_overlap_or_leaving_the_category_band() {
        for gap in [0.0, 4.0, 100.0] {
            for step in [0.0, 1.0, 10.0, 50.0] {
                let bands = bar_bands(
                    &NativeBarGroup {
                        widths: vec![36.0; 20],
                        gap,
                        ..Default::default()
                    },
                    step,
                );
                assert!(bands[0][0] - bands[0][1] * 0.5 >= -step * 0.4 - 1e-9);
                let last = bands.last().unwrap();
                assert!(last[0] + last[1] * 0.5 <= step * 0.4 + 1e-9);
                for pair in bands.windows(2) {
                    assert!(pair[0][0] + pair[0][1] * 0.5 <= pair[1][0] - pair[1][1] * 0.5 + 1e-9);
                }
            }
        }
    }

    #[test]
    fn single_stack_has_no_inner_gap() {
        assert_eq!(
            bar_bands(
                &NativeBarGroup {
                    widths: vec![36.0],
                    gap: 100.0,
                    ..Default::default()
                },
                100.0
            ),
            vec![[0.0, 36.0]]
        );
    }
}
