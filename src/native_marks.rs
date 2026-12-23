//! Additional native marks share resident columns, cached preparation, and the GPU scene.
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
#[derive(Clone, Debug)]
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
    bar_slot: Option<(usize, Arc<NativeBarGroup>)>,
    pub rows: Vec<NativeMarkRow>,
    pub order: Vec<usize>,
    pub bands: Vec<(f64, Range<usize>)>,
    pub interval_ends: Vec<f64>,
    pub horizontal: bool,
    pub category_count: usize,
    pub bounds: Option<DataBounds>,
    pub color_domain: [f64; 2],
    pub options: NativeMarkOptions,
}
#[derive(Clone, Debug)]
struct NativeBarGroup {
    widths: Vec<f64>,
    gap: f64,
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

/// Resolve once per category group and scale change, never per observation.
pub(super) fn resolve_native_bar_bands(layout: &mut NativePreparedLayout) {
    let Some(marks) = &layout.mark_data else {
        return;
    };
    if !marks.series.values().any(|data| data.bar_slot.is_some()) {
        return;
    }
    let mut groups = HashMap::new();
    for series in Arc::make_mut(&mut layout.series) {
        let Some(data) = marks.series.get(&series.series_id) else {
            continue;
        };
        let Some((slot, group)) = &data.bar_slot else {
            continue;
        };
        let scale_index = if data.horizontal {
            series.y_scale_index
        } else {
            series.x_scale_index
        };
        let scale = &layout.scales[scale_index];
        let step = interpolate_scale_position(1.0, scale) - interpolate_scale_position(0.0, scale);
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
    columns: Vec<(String, StoredColumn)>,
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
    for s in sources
        .iter()
        .filter(|s| matches!(s.mark, MarkKind::Radar | MarkKind::Radial))
    {
        let o = s.options.clone().unwrap_or_default();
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
        validate_polar_options(s.mark, &o, x.and_then(|a| a.category_count))?;
        for other in input
            .series
            .iter()
            .filter(|other| other.pane == s.pane && other.id != s.id)
        {
            let b = other.options.clone().unwrap_or_default();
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
        let o = s.options.clone().unwrap_or_default();
        validate_polar_bar_options(&o)?;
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
            let b = other.options.clone().unwrap_or_default();
            if other.mark != MarkKind::PolarBar
                || other.x_axis != s.x_axis
                || other.y_axis != s.y_axis
                || o.angle_unit != b.angle_unit
                || o.zero_angle != b.zero_angle
                || o.clockwise != b.clockwise
                || o.outer_radius != b.outer_radius
                || o.grid_levels != b.grid_levels
                || o.angular_ticks != b.angular_ticks
            {
                return Err(KvickError::message(
                    "Polar bars in a pane must share axes and polar frame settings",
                ));
            }
        }
    }
    let mut signature = String::new();
    for s in &sources {
        let options = s.options.clone().unwrap_or_default();
        signature.push_str(&format!(
            "{:?}",
            (
                s.mark, &s.id, &s.pane, &s.x_axis, &s.y_axis, s.visible, &options
            )
        ));
        for name in [&s.x, &s.y]
            .into_iter()
            .chain(channel_names(&options))
            .chain(s.baseline_field.iter())
        {
            signature.push_str(&format!(
                "/{name}:{}",
                store
                    .column_revision(name)
                    .ok_or_else(|| KvickError::message(format!("Missing mark column {name}")))?
            ));
            if store.column_length(name) != Some(s.length) {
                return Err(KvickError::message(format!(
                    "Mark {} has mismatched column {name}",
                    s.id
                )));
            }
        }
    }
    // Category identity stays in TypeScript; only its ordered numeric extent affects native preparation.
    for axis in &input.axes {
        signature.push_str(&format!(
            "/{}:{:?}:{:?}",
            axis.id, axis.kind, axis.category_count
        ));
    }
    if let Some(data) = previous
        .and_then(|layout| layout.mark_data.as_ref())
        .filter(|data| {
            data.signature == signature
                && data.columns.iter().all(|(name, old)| {
                    store
                        .columns
                        .get(name)
                        .is_some_and(|next| native_scene_column_unchanged(old, next))
                })
        })
    {
        return Ok(Some(data.clone()));
    }
    let mut groups: HashMap<String, Vec<String>> = HashMap::new();
    let mut stack_groups: HashMap<String, usize> = HashMap::new();
    let mut totals: HashMap<(usize, u64), [f64; 2]> = HashMap::new();
    let mut ends: HashMap<(usize, u64, bool), String> = HashMap::new();
    for s in sources
        .iter()
        .filter(|s| s.visible && s.mark == MarkKind::Bar)
    {
        let o = s.options.clone().unwrap_or_default();
        let horizontal = o.orientation.as_deref() == Some("horizontal");
        let members = groups.entry(group_key(s, horizontal)).or_default();
        let slot = o
            .stack
            .as_ref()
            .map(|name| format!("stack:{name}"))
            .unwrap_or_else(|| format!("series:{}", s.id));
        let next_group = stack_groups.len();
        let stack_group = *stack_groups
            .entry(format!("{}/{slot}", group_key(s, horizontal)))
            .or_insert(next_group);
        if !members.contains(&slot) {
            members.push(slot);
        }
        if o.stack.is_none() {
            continue;
        }
        let x = &store.columns[&s.x];
        let y = &store.columns[&s.y];
        for i in 0..s.length {
            let (category, value) = if horizontal {
                (y.value_at(i), x.value_at(i))
            } else {
                (x.value_at(i), y.value_at(i))
            };
            if !category.is_finite() || !value.is_finite() {
                continue;
            }
            if value != 0.0 {
                ends.insert((stack_group, category.to_bits(), value < 0.0), s.id.clone());
            }
            totals.entry((stack_group, category.to_bits())).or_default()
                [usize::from(value < 0.0)] += value.abs();
        }
    }
    if totals.values().flatten().any(|value| !value.is_finite()) {
        return Err(KvickError::message("Bar stack total overflowed"));
    }
    let mut bar_groups: HashMap<String, NativeBarGroup> = groups
        .iter()
        .map(|(key, slots)| {
            (
                key.clone(),
                NativeBarGroup {
                    widths: vec![f64::INFINITY; slots.len()],
                    gap: 0.0,
                },
            )
        })
        .collect();
    for series in sources
        .iter()
        .filter(|s| s.visible && s.mark == MarkKind::Bar)
    {
        let options = series.options.clone().unwrap_or_default();
        let gap = options.bar_gap.unwrap_or(4.0);
        if !gap.is_finite() || gap < 0.0 {
            return Err(KvickError::message(
                "Bar gap must be finite and nonnegative",
            ));
        }
        let key = group_key(series, options.orientation.as_deref() == Some("horizontal"));
        let name = options
            .stack
            .as_ref()
            .map(|s| format!("stack:{s}"))
            .unwrap_or_else(|| format!("series:{}", series.id));
        let slot = groups[&key].iter().position(|s| s == &name).unwrap();
        let group = bar_groups.get_mut(&key).unwrap();
        group.gap = group.gap.max(gap);
        group.widths[slot] = group.widths[slot].min(options.width.unwrap_or(f64::INFINITY));
    }
    let bar_groups: HashMap<_, _> = bar_groups
        .into_iter()
        .map(|(key, group)| (key, Arc::new(group)))
        .collect();
    let mut accumulated: HashMap<(usize, u64), [f64; 2]> = HashMap::new();
    let mut result = HashMap::new();
    let mut columns = Vec::new();
    let mut retained = HashSet::new();
    for s in &sources {
        let options = s.options.clone().unwrap_or_default();
        for name in [&s.x, &s.y]
            .into_iter()
            .chain(channel_names(&options))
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
        let read = |name: &Option<String>, i: usize| {
            name.as_ref()
                .map(|n| store.columns[n].value_at(i))
                .unwrap_or(f64::NAN)
        };
        let category_x = input
            .axes
            .iter()
            .any(|a| a.id == s.x_axis && a.kind == crate::axis_ticks::AxisKind::Category);
        let category_y = input
            .axes
            .iter()
            .any(|a| a.id == s.y_axis && a.kind == crate::axis_ticks::AxisKind::Category);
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
        let slots = if s.mark == MarkKind::Bar {
            let key = group_key(s, horizontal);
            let name = o
                .stack
                .as_ref()
                .map(|name| format!("stack:{name}"))
                .unwrap_or_else(|| format!("series:{}", s.id));
            let members = &groups[&key];
            Some((
                members.iter().position(|member| member == &name).unwrap(),
                members.len(),
                stack_groups[&format!("{key}/{name}")],
            ))
        } else {
            None
        };
        let x_count = input
            .axes
            .iter()
            .find(|a| a.id == s.x_axis)
            .and_then(|a| a.category_count);
        let y_count = input
            .axes
            .iter()
            .find(|a| a.id == s.y_axis)
            .and_then(|a| a.category_count);
        if matches!(s.mark, MarkKind::Radar | MarkKind::Radial) {
            validate_polar_options(s.mark, &o, x_count)?;
        }
        if let Some((grid, bounds)) =
            super::native_heatmap::HeatmapGrid::prepare(s, &o, input, store)?
        {
            result.insert(
                s.id.clone(),
                NativeMarkSeriesData {
                    color_domain: grid.domain,
                    grid: Some(grid),
                    bounds,
                    bar_slot: None,
                    rows: Vec::new(),
                    order: Vec::new(),
                    bands: Vec::new(),
                    interval_ends: Vec::new(),
                    horizontal,
                    category_count: x_count.unwrap_or(0),
                    options: o,
                },
            );
            continue;
        }
        let mut rows = Vec::with_capacity(s.length);
        let mut bounds = DataBounds::empty();
        let mut color_domain = [f64::INFINITY, f64::NEG_INFINITY];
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
        let mut seen_categories = HashSet::new();
        let mut seen_cells = HashSet::new();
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
            if o.color_field.is_some() {
                let color = read(&o.color_field, i);
                if !color.is_finite()
                    || color < 0.0
                    || color.fract() != 0.0
                    || color >= o.colors.len() as f64
                {
                    return Err(KvickError::message(format!(
                        "Invalid palette index in {} row {i}",
                        s.id
                    )));
                }
                row.values[4] = color;
            }
            match s.mark {
                MarkKind::Bar => {
                    let (category, mut value) = if horizontal { (py, px) } else { (px, py) };
                    if !seen_categories.insert(category.to_bits()) {
                        return Err(KvickError::message(format!(
                            "Bar series {} has duplicate categories; aggregate explicitly",
                            s.id
                        )));
                    }
                    let (slot, count, group) = slots.unwrap();
                    let width = o.band_width.unwrap_or(0.8 / count as f64);
                    if !width.is_finite() || width <= 0.0 {
                        return Err(KvickError::message(
                            "Bar bandWidth must be finite and positive",
                        ));
                    }
                    let left = if o.band_width.is_some() {
                        category - width * 0.5
                    } else {
                        category - 0.4 + slot as f64 * width
                    };
                    let mut baseline = s
                        .baseline_field
                        .as_ref()
                        .map(|field| store.columns[field].value_at(i))
                        .unwrap_or(o.baseline.or(s.baseline).unwrap_or(0.0));
                    if !baseline.is_finite() {
                        continue;
                    }
                    if s.baseline_field.is_some() && o.stack.is_some() {
                        return Err(KvickError::message(
                            "Cannot combine baselineField and stacking",
                        ));
                    }
                    if o.stack.is_some() {
                        let key = (group, category.to_bits());
                        let sign = usize::from(value < 0.0);
                        if let Some(total) = totals
                            .get(&key)
                            .filter(|_| o.stack_mode.as_deref() == Some("percent"))
                        {
                            value = if total[sign] == 0.0 {
                                0.0
                            } else {
                                value / total[sign]
                            };
                        }
                        let sums = accumulated.entry(key).or_default();
                        baseline = sums[sign];
                        sums[sign] += value;
                    }
                    if !(baseline + value).is_finite() {
                        return Err(KvickError::message("Bar stack overflowed"));
                    }
                    row.rect = if horizontal {
                        [
                            baseline.min(baseline + value),
                            left,
                            baseline.max(baseline + value),
                            left + width,
                        ]
                    } else {
                        [
                            left,
                            baseline.min(baseline + value),
                            left + width,
                            baseline.max(baseline + value),
                        ]
                    };
                    row.values = [
                        value,
                        baseline,
                        baseline + value,
                        if o.stack.is_none()
                            || ends.get(&(group, category.to_bits(), value < 0.0)) == Some(&s.id)
                        {
                            1.0
                        } else {
                            0.0
                        },
                        row.values[4],
                    ];
                }
                MarkKind::Interval => {
                    let end = read(&o.x2, i);
                    if !end.is_finite() {
                        continue;
                    }
                    if end < px {
                        return Err(KvickError::message(format!(
                            "Reversed interval in series {} row {i}",
                            s.id
                        )));
                    }
                    if end == px {
                        continue;
                    }
                    let height = o.cell_height.unwrap_or(0.8);
                    row.rect = [px, py - height * 0.5, end, py + height * 0.5];
                    if o.color_field.is_some() {
                        let color = read(&o.color_field, i);
                        if !color.is_finite()
                            || color < 0.0
                            || color.fract() != 0.0
                            || color >= o.colors.len() as f64
                        {
                            return Err(KvickError::message(format!(
                                "Invalid interval palette index in {} row {i}",
                                s.id
                            )));
                        }
                        row.values[0] = color;
                    }
                }
                MarkKind::Heatmap => {
                    let value = read(&o.value, i);
                    if !value.is_finite() {
                        continue;
                    }
                    if !seen_cells.insert((px.to_bits(), py.to_bits())) {
                        return Err(KvickError::message(
                            "Duplicate heatmap cell; aggregate explicitly",
                        ));
                    }
                    let width = o.cell_width.unwrap_or(1.0);
                    let height = o.cell_height.unwrap_or(1.0);
                    row.rect = [
                        px - width * 0.5,
                        py - height * 0.5,
                        px + width * 0.5,
                        py + height * 0.5,
                    ];
                    row.values[0] = value;
                    color_domain[0] = color_domain[0].min(value);
                    color_domain[1] = color_domain[1].max(value);
                }
                MarkKind::PolarBar => {
                    let baseline = o.baseline.unwrap_or(0.0);
                    row.rect = [px, baseline.min(py), px, baseline.max(py)];
                    row.values[0] = py;
                    color_domain[0] = color_domain[0].min(py);
                    color_domain[1] = color_domain[1].max(py);
                }
                MarkKind::Radar | MarkKind::Radial => {
                    if py < 0.0 {
                        return Err(KvickError::message("Polar values must be nonnegative"));
                    }
                    if !seen_categories.insert(px.to_bits()) {
                        return Err(KvickError::message(
                            "Duplicate polar category; aggregate explicitly",
                        ));
                    }
                    row.rect = [px, 0.0, px, py];
                }
                MarkKind::Pie => {
                    if !seen_categories.insert(px.to_bits()) {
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
                _ => {
                    let low = read(&o.low, i);
                    let high = read(&o.high, i);
                    let open = if matches!(s.mark, MarkKind::Candlestick | MarkKind::Ohlc) {
                        read(&o.open, i)
                    } else {
                        py
                    };
                    let q1 = if s.mark == MarkKind::Boxplot {
                        read(&o.q1, i)
                    } else {
                        py
                    };
                    let q3 = if s.mark == MarkKind::Boxplot {
                        read(&o.q3, i)
                    } else {
                        py
                    };
                    if ![low, high, open, q1, q3].iter().all(|v| v.is_finite()) {
                        continue;
                    }
                    if low > open.min(py).min(q1)
                        || high < open.max(py).max(q3)
                        || q1 > py
                        || py > q3
                    {
                        return Err(KvickError::message(format!(
                            "Invalid interval ordering in series {} row {i}",
                            s.id
                        )));
                    }
                    row.values = [open, low, high, q1, q3];
                    row.rect = [px, low, px, high];
                }
            }
            bounds.x_min = bounds.x_min.min(row.rect[0]);
            bounds.y_min = bounds.y_min.min(row.rect[1]);
            bounds.x_max = bounds.x_max.max(row.rect[2]);
            bounds.y_max = bounds.y_max.max(row.rect[3]);
            rows.push(row);
        }
        let mut order: Vec<_> = (0..rows.len()).collect();
        order.sort_unstable_by(|a, b| {
            let primary_a = if horizontal || s.mark == MarkKind::Interval {
                rows[*a].y
            } else {
                rows[*a].x
            };
            let primary_b = if horizontal || s.mark == MarkKind::Interval {
                rows[*b].y
            } else {
                rows[*b].x
            };
            primary_a.total_cmp(&primary_b).then_with(|| {
                if s.mark == MarkKind::Interval {
                    rows[*a]
                        .x
                        .total_cmp(&rows[*b].x)
                        .then_with(|| rows[*a].index.cmp(&rows[*b].index))
                } else {
                    rows[*a].y.total_cmp(&rows[*b].y)
                }
            })
        });
        let mut bands: Vec<(f64, Range<usize>)> = Vec::new();
        if matches!(s.mark, MarkKind::Heatmap | MarkKind::Interval) {
            for (position, index) in order.iter().enumerate() {
                let x = if s.mark == MarkKind::Interval {
                    rows[*index].y
                } else {
                    rows[*index].x
                };
                if let Some((last, range)) = bands.last_mut().filter(|(last, _)| *last == x) {
                    let _ = last;
                    range.end = position + 1;
                } else {
                    bands.push((x, position..position + 1));
                }
            }
        }
        let mut interval_ends = vec![0.0_f64; order.len()];
        if s.mark == MarkKind::Interval {
            for (_, range) in &bands {
                let mut maximum = f64::NEG_INFINITY;
                for position in range.clone() {
                    maximum = maximum.max(rows[order[position]].rect[2]);
                    interval_ends[position] = maximum;
                }
            }
        }
        result.insert(
            s.id.clone(),
            NativeMarkSeriesData {
                grid: None,
                bar_slot: slots
                    .map(|(slot, _, _)| (slot, bar_groups[&group_key(s, horizontal)].clone())),
                rows,
                order,
                bands,
                interval_ends,
                horizontal,
                category_count: x_count.unwrap_or(0),
                bounds: bounds.is_valid().then_some(bounds),
                color_domain: o
                    .color_scale
                    .as_ref()
                    .and_then(|c| c.domain)
                    .unwrap_or(color_domain),
                options: o,
            },
        );
    }
    Ok(Some(Arc::new(NativeMarkData {
        signature,
        columns,
        series: result,
    })))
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
    let mut a = [
        interpolate_scale_position(row.rect[0], xs),
        interpolate_scale_position(row.rect[1], ys),
    ];
    let mut b = [
        interpolate_scale_position(row.rect[2], xs),
        interpolate_scale_position(row.rect[3], ys),
    ];
    if matches!(
        series.mark,
        MarkKind::Candlestick | MarkKind::Ohlc | MarkKind::Boxplot | MarkKind::Errorbar
    ) {
        let width = data.options.width.unwrap_or(8.0) * 0.5;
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
    lines: &mut Vec<LineSegmentInstance>,
    cells: &mut Vec<MarkerInstance>,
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
    for index in visible_mark_indices(layout, series, data, pane) {
        let row = &data.rows[index];
        if series.mark == MarkKind::Pie {
            let (cx, cy, outer, inner) = pie_frame(pane, &data.options);
            let gap = data
                .options
                .pad_angle
                .unwrap_or(0.0)
                .min(row.values[4] - row.values[3]);
            if gap >= row.values[4] - row.values[3] {
                continue;
            }
            let start = row.values[3] + gap * 0.5;
            let end = row.values[4] - gap * 0.5;
            if end <= start {
                continue;
            }
            let segments = ((end - start) * (outer * dpr as f64 / 0.2).sqrt())
                .ceil()
                .clamp(1.0, 4096.0) as usize;
            let palette = &data.options.colors;
            let mut color = if palette.is_empty() {
                layout.theme.palette_color(row.x as usize)
            } else {
                palette[row.x as usize % palette.len()]
            };
            color[3] *= series.opacity.unwrap_or(1.0);
            for i in 0..segments {
                let a = start + (end - start) * i as f64 / segments as f64;
                let b = start + (end - start) * (i + 1) as f64 / segments as f64;
                let p = point(cx + outer * a.cos(), cy + outer * a.sin());
                let q = point(cx + outer * b.cos(), cy + outer * b.sin());
                let r = point(cx + inner * a.cos(), cy + inner * a.sin());
                let t = point(cx + inner * b.cos(), cy + inner * b.sin());
                native_add_solid_triangle_pixels(solids, metrics, r, p, q, color);
                if inner > 0.0 {
                    native_add_solid_triangle_pixels(solids, metrics, r, q, t, color);
                }
            }
            continue;
        }
        let rect = mark_rect(layout, series, data, row);
        if !rect.iter().all(|v| v.is_finite())
            || rect[2] < pane.rect[0]
            || rect[0] > pane.rect[0] + pane.rect[2]
            || rect[3] < pane.rect[1]
            || rect[1] > pane.rect[1] + pane.rect[3]
        {
            continue;
        }
        let left = rect[0];
        let top = rect[1];
        let right = if series.mark == MarkKind::Interval {
            rect[2].max(rect[0] + data.options.min_width.unwrap_or(1.0))
        } else {
            rect[2]
        };
        let bottom = rect[3];
        // Grouped, stacked, and horizontal bars must also omit empty outlines.
        if series.mark == MarkKind::Bar && (left == right || top == bottom) {
            continue;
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
                let scale = data.options.color_scale.as_ref();
                let colors = scale
                    .map(|s| s.colors.as_slice())
                    .filter(|c| !c.is_empty())
                    .unwrap_or(&[[0.94, 0.97, 1.0, 1.0], [0.04, 0.2, 0.6, 1.0]]);
                let span = data.color_domain[1] - data.color_domain[0];
                let mut color = color_at(
                    colors,
                    if span > 0.0 {
                        (row.values[0] - data.color_domain[0]) / span
                    } else {
                        0.5
                    },
                );
                color[3] *= series.opacity.unwrap_or(1.0);
                color
            } else if series.mark == MarkKind::Interval && data.options.color_field.is_some() {
                let mut color = data.options.colors[row.values[0] as usize];
                color[3] *= series.opacity.unwrap_or(1.0);
                color
            } else {
                base
            };
            if series.mark == MarkKind::Heatmap {
                // Retain one exact rectangular instance per source observation.
                // Six rounded-solid vertices repeated 456 bytes for every cell.
                let a = point(left, top);
                let b = point(right, bottom);
                let left = a[0].max(clip[0]);
                let top = a[1].max(clip[1]);
                let right = b[0].min(clip[0] + clip[2]);
                let bottom = b[1].min(clip[1] + clip[3]);
                if right > left && bottom > top {
                    let half = [(right - left) * 0.5, (bottom - top) * 0.5];
                    cells.push(MarkerInstance {
                        center: native_pixel_to_clip([left + half[0], top + half[1]], metrics),
                        radius: half[0].max(half[1]),
                        shape: 3.0,
                        color,
                        stroke_color: [0.0; 4],
                        stroke_width: 0.0,
                        rectangle_half_size: half,
                    });
                }
            } else if series.mark == MarkKind::Bar {
                let radius = series.corner_radius * dpr * row.values[3] as f32;
                let scale = &layout.scales[if data.horizontal {
                    series.x_scale_index
                } else {
                    series.y_scale_index
                }];
                let end = interpolate_scale_position(row.values[2], scale);
                let start = interpolate_scale_position(row.values[1], scale);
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
                native_add_rounded_bar(
                    solids,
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
                native_add_rounded_bar(
                    solids,
                    metrics,
                    [
                        (left * dpr as f64) as f32,
                        (top * dpr as f64) as f32,
                        (right * dpr as f64) as f32,
                        (bottom * dpr as f64) as f32,
                    ],
                    [0.0; 4],
                    clip,
                    color,
                    Some((
                        series.line_width * dpr,
                        native_series_stroke_color(&layout.theme, series, series_index, 1.0),
                    )),
                );
            } else {
                native_add_clipped_solid_rect_pixels(
                    solids,
                    metrics,
                    point(left, top),
                    point(right, bottom),
                    clip,
                    color,
                );
            }
            continue;
        }
        let ys = &layout.scales[series.y_scale_index];
        let y = |v| interpolate_scale_position(v, ys);
        let center = (left + right) * 0.5;
        let mut color = base;
        if matches!(series.mark, MarkKind::Candlestick | MarkKind::Ohlc) {
            color = if row.y >= row.values[0] {
                data.options.rising_color.unwrap_or([0.05, 0.6, 0.35, 1.0])
            } else {
                data.options.falling_color.unwrap_or([0.85, 0.15, 0.2, 1.0])
            };
            color[3] *= series.opacity.unwrap_or(1.0);
        }
        let mut line = |a: [f64; 2], b: [f64; 2]| {
            let a = point(a[0], a[1]);
            let b = point(b[0], b[1]);
            if let Some(segment) = native_clip_line_segment_to_rect(a, b, clip) {
                native_add_line_segment_pixels(
                    lines,
                    segment.start,
                    segment.start,
                    segment.end,
                    segment.end,
                    dpr,
                    color,
                    [1.0, 1.0],
                    LineJoin::Miter,
                );
            }
        };
        line([center, top], [center, bottom]);
        match series.mark {
            MarkKind::Candlestick => {
                let a = y(row.values[0]);
                let b = y(row.y);
                native_add_clipped_solid_rect_pixels(
                    solids,
                    metrics,
                    point(left, a.min(b)),
                    point(right, a.max(b).max(a.min(b) + 1.0)),
                    clip,
                    color,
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
                native_add_clipped_solid_rect_pixels(
                    solids,
                    metrics,
                    point(left, a),
                    point(right, b),
                    clip,
                    fill,
                );
                for v in [
                    row.values[1],
                    row.values[2],
                    row.values[3],
                    row.y,
                    row.values[4],
                ] {
                    line([left, y(v)], [right, y(v)]);
                }
                line([left, a], [left, b]);
                line([right, a], [right, b]);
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
}

pub(super) fn native_extended_point(
    layout: &NativePreparedLayout,
    series: &NativePreparedSeries,
    data: &NativeMarkSeriesData,
    row: &NativeMarkRow,
    distance: f64,
) -> NativePickCandidate {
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
                    let pane = layout
                        .panes
                        .iter()
                        .find(|p| p.pane_id == series.pane_id)
                        .unwrap();
                    let radius = (pane.rect[2].min(pane.rect[3]) * 0.5 - 2.0).max(0.0);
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
        MarkKind::Pie | MarkKind::Radial => Some(if data.options.colors.is_empty() {
            layout.theme.palette_color(row.x as usize)
        } else {
            data.options.colors[row.x as usize % data.options.colors.len()]
        }),
        MarkKind::PolarBar if data.options.color_scale.is_none() => {
            Some(native_series_fill_color(&layout.theme, series, 0, 1.0))
        }
        MarkKind::Heatmap | MarkKind::PolarBar => {
            let colors = data
                .options
                .color_scale
                .as_ref()
                .map(|s| s.colors.as_slice())
                .filter(|c| !c.is_empty())
                .unwrap_or(&[[0.94, 0.97, 1.0, 1.0], [0.04, 0.2, 0.6, 1.0]]);
            let span = data.color_domain[1] - data.color_domain[0];
            Some(color_at(
                colors,
                if span > 0.0 {
                    (row.values[0] - data.color_domain[0]) / span
                } else {
                    0.5
                },
            ))
        }
        MarkKind::Candlestick | MarkKind::Ohlc => Some(if row.y >= row.values[0] {
            data.options.rising_color.unwrap_or([0.05, 0.6, 0.35, 1.0])
        } else {
            data.options.falling_color.unwrap_or([0.85, 0.15, 0.2, 1.0])
        }),
        _ => None,
    };
    item.values = Some(Box::new(values));
    let (canvas_x, canvas_y) = if matches!(
        series.mark,
        MarkKind::Radar | MarkKind::Radial | MarkKind::PolarBar
    ) {
        let pane = layout
            .panes
            .iter()
            .find(|p| p.pane_id == series.pane_id)
            .unwrap();
        let p = polar_anchor(layout, series, data, pane, row);
        (p[0], p[1])
    } else if series.mark == MarkKind::Pie {
        let pane = layout
            .panes
            .iter()
            .find(|p| p.pane_id == series.pane_id)
            .unwrap();
        let (x, y, r, inner) = pie_frame(pane, &data.options);
        let a = (row.values[3] + row.values[4]) * 0.5;
        let radius = (r + inner) * 0.5;
        (x + radius * a.cos(), y + radius * a.sin())
    } else {
        let rect = mark_rect(layout, series, data, row);
        if series.mark == MarkKind::Interval {
            let pane = layout
                .panes
                .iter()
                .find(|p| p.pane_id == series.pane_id)
                .unwrap();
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
                let gap = data
                    .options
                    .pad_angle
                    .unwrap_or(0.0)
                    .min(row.values[4] - row.values[3])
                    * 0.5;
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
            let xa = inverse_interpolate_scale_position(x - radius, xs);
            let xb = inverse_interpolate_scale_position(x + radius, xs);
            let ya = inverse_interpolate_scale_position(y - radius, ys);
            let yb = inverse_interpolate_scale_position(y + radius, ys);
            for i in interval_indices(data, xa.min(xb), xa.max(xb), ya.min(yb), ya.max(yb)) {
                let row = &data.rows[i];
                let at = inverse_interpolate_scale_position(x, xs);
                if radius == 0.0 && (at < row.rect[0] || at >= row.rect[2]) {
                    continue;
                }
                let rect = mark_rect(layout, series, data, row);
                let distance = native_distance_to_rect(x, y, rect[0], rect[2], rect[1], rect[3]);
                if distance <= radius
                    && best
                        .as_ref()
                        .is_none_or(|old| distance <= old.item.distance_px)
                {
                    best = Some(native_extended_point(layout, series, data, row, distance));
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
            pointer - tolerance - data.options.width.unwrap_or(8.0),
            scale,
        );
        let b = inverse_interpolate_scale_position(
            pointer + tolerance + data.options.width.unwrap_or(8.0),
            scale,
        );
        let padding = if series.mark == MarkKind::Heatmap {
            data.options.cell_width.unwrap_or(1.0) * 0.5
        } else {
            0.5
        };
        let coordinate = |row: &NativeMarkRow| if data.horizontal { row.y } else { row.x };
        let start = data
            .order
            .partition_point(|i| coordinate(&data.rows[*i]) < a.min(b) - padding);
        let end = data
            .order
            .partition_point(|i| coordinate(&data.rows[*i]) <= a.max(b) + padding);
        let mut winner: Option<(&NativeMarkRow, f64)> = None;
        for i in &data.order[start..end] {
            let row = &data.rows[*i];
            let rect = mark_rect(layout, series, data, row);
            let distance = native_distance_to_rect(x, y, rect[0], rect[2], rect[1], rect[3]);
            if distance <= tolerance && winner.is_none_or(|(_, d)| distance < d) {
                winner = Some((row, distance));
                if distance == 0.0 {
                    break;
                }
            }
        }
        if let Some((row, distance)) = winner
            && best.as_ref().is_none_or(|b| distance < b.item.distance_px)
        {
            best = Some(native_extended_point(layout, series, data, row, distance));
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
    let half_width = data.options.cell_width.unwrap_or(1.0) * 0.5;
    let half_height = data.options.cell_height.unwrap_or(1.0) * 0.5;
    for radius in [0.0, tolerance] {
        let a = inverse_interpolate_scale_position(x - radius, xs);
        let b = inverse_interpolate_scale_position(x + radius, xs);
        let c = inverse_interpolate_scale_position(y - radius, ys);
        let d = inverse_interpolate_scale_position(y + radius, ys);
        let start = data
            .bands
            .partition_point(|(x, _)| *x < a.min(b) - half_width);
        let end = data
            .bands
            .partition_point(|(x, _)| *x <= a.max(b) + half_width);
        let mut best: Option<(&NativeMarkRow, f64)> = None;
        for (_, range) in &data.bands[start..end] {
            let column = &data.order[range.clone()];
            let lo = column.partition_point(|i| data.rows[*i].y < c.min(d) - half_height);
            let hi = column.partition_point(|i| data.rows[*i].y <= c.max(d) + half_height);
            for i in &column[lo..hi] {
                let row = &data.rows[*i];
                let rect = mark_rect(layout, series, data, row);
                let distance = native_distance_to_rect(x, y, rect[0], rect[2], rect[1], rect[3]);
                if distance <= radius && best.is_none_or(|(_, old)| distance < old) {
                    best = Some((row, distance));
                }
            }
        }
        if let Some((row, distance)) = best {
            return Some(native_extended_point(layout, series, data, row, distance));
        }
    }
    None
}

pub(super) fn interval_indices(
    data: &NativeMarkSeriesData,
    xmin: f64,
    xmax: f64,
    ymin: f64,
    ymax: f64,
) -> impl Iterator<Item = usize> + '_ {
    let half = data.options.cell_height.unwrap_or(0.8) * 0.5;
    let first = data.bands.partition_point(|(y, _)| *y < ymin - half);
    let last = data.bands.partition_point(|(y, _)| *y <= ymax + half);
    data.bands[first..last].iter().flat_map(move |(_, range)| {
        let order = &data.order[range.clone()];
        let ends = &data.interval_ends[range.clone()];
        let lo = ends.partition_point(|end| *end < xmin);
        let hi = order.partition_point(|i| data.rows[*i].x <= xmax);
        order[lo.min(hi)..hi]
            .iter()
            .copied()
            .filter(move |i| data.rows[*i].rect[2] >= xmin)
    })
}

fn visible_mark_indices<'a>(
    layout: &NativePreparedLayout,
    series: &NativePreparedSeries,
    data: &'a NativeMarkSeriesData,
    pane: &NativePreparedPane,
) -> Box<dyn Iterator<Item = usize> + 'a> {
    let xs = &layout.scales[series.x_scale_index];
    let ys = &layout.scales[series.y_scale_index];
    let margin = data.options.width.unwrap_or(8.0);
    let xa = inverse_interpolate_scale_position(pane.rect[0] - margin, xs);
    let xb = inverse_interpolate_scale_position(pane.rect[0] + pane.rect[2] + margin, xs);
    let ya = inverse_interpolate_scale_position(pane.rect[1] - margin, ys);
    let yb = inverse_interpolate_scale_position(pane.rect[1] + pane.rect[3] + margin, ys);
    if series.mark == MarkKind::Interval {
        return Box::new(interval_indices(
            data,
            xa.min(xb),
            xa.max(xb),
            ya.min(yb),
            ya.max(yb),
        ));
    }
    let heatmap = series.mark == MarkKind::Heatmap;
    // Only heatmaps validate and use a cell size.
    let [half_width, half_height] = if heatmap {
        [data.options.cell_width, data.options.cell_height].map(|size| size.unwrap_or(1.0) * 0.5)
    } else {
        [0.5; 2]
    };
    let pie = series.mark == MarkKind::Pie;
    let bands = if heatmap {
        data.bands
            .partition_point(|(x, _)| *x < xa.min(xb) - half_width)
            ..data
                .bands
                .partition_point(|(x, _)| *x <= xa.max(xb) + half_width)
    } else {
        0..0
    };
    let ymin = ya.min(yb) - half_height;
    let ymax = ya.max(yb) + half_height;
    let sorted = if !heatmap && !pie {
        let (min, max) = if data.horizontal {
            (ymin, ymax)
        } else {
            (xa.min(xb) - 0.5, xa.max(xb) + 0.5)
        };
        let coordinate = |i: &usize| {
            if data.horizontal {
                data.rows[*i].y
            } else {
                data.rows[*i].x
            }
        };
        data.order.partition_point(|i| coordinate(i) < min)
            ..data.order.partition_point(|i| coordinate(i) <= max)
    } else {
        0..0
    };
    Box::new(
        data.bands[bands]
            .iter()
            .flat_map(move |(_, range)| {
                let indices = &data.order[range.clone()];
                let start = indices.partition_point(|i| data.rows[*i].y < ymin);
                let end = indices.partition_point(|i| data.rows[*i].y <= ymax);
                indices[start..end].iter().copied()
            })
            .chain(data.order[sorted].iter().copied())
            .chain(0..if pie { data.rows.len() } else { 0 }),
    )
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
        let width = match series.mark {
            MarkKind::Scatter => {
                f64::from(series.marker_radius + series.marker_stroke_width * 0.5) + 1.0
            }
            MarkKind::Bar => {
                let Some(width) = series.bar_width else {
                    continue;
                };
                f64::from(width + series.line_width) * 0.5 + 1.0
            }
            MarkKind::Candlestick | MarkKind::Ohlc | MarkKind::Boxplot | MarkKind::Errorbar => {
                let Some(mark) = data.and_then(|data| data.series.get(&series.series_id)) else {
                    continue;
                };
                mark.options.width.unwrap_or(8.0) * 0.5 + 1.0
            }
            _ => continue,
        };
        let available = (scale.range[1] - scale.range[0]).abs();
        if available > width * 2.0 {
            let transformed = [
                scale::transform(scale.scale, domain[0]),
                scale::transform(scale.scale, domain[1]),
            ];
            let padding =
                (transformed[1] - transformed[0]).abs() * width / (available - width * 2.0);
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
        let coordinate = |i: &usize| {
            if horizontal {
                data.rows[*i].y
            } else {
                data.rows[*i].x
            }
        };
        let index = data.order.partition_point(|i| coordinate(i) < category);
        let Some(&index) = data.order.get(index) else {
            continue;
        };
        if coordinate(&index) != category {
            continue;
        }
        let candidate = native_extended_point(
            layout,
            series,
            data,
            &data.rows[index],
            (pointer - center).abs(),
        );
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
        };
        for step in [100.0, 200.0, -100.0] {
            assert_eq!(bar_bands(&group, step), vec![[-20.0, 36.0], [20.0, 36.0]]);
        }
        let unequal = NativeBarGroup {
            widths: vec![20.0, 36.0],
            gap: 8.0,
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
                    gap: 100.0
                },
                100.0
            ),
            vec![[0.0, 36.0]]
        );
    }
}
