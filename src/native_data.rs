//! Resident column storage, transforms, validation, and acceleration metadata.

use super::*;

const MAX_HISTOGRAM_BINS: usize = 1 << 20;

pub(super) struct NativeAxisBoundsBuilder {
    dimension: &'static str,
    min: f64,
    max: f64,
    contributors: Vec<String>,
    contributor_ids: HashSet<String>,
}

impl NativeAxisBoundsBuilder {
    pub(super) fn new(dimension: &'static str) -> Self {
        Self {
            dimension,
            min: f64::INFINITY,
            max: f64::NEG_INFINITY,
            contributors: Vec::new(),
            contributor_ids: HashSet::new(),
        }
    }

    pub(super) fn include_series(&mut self, series_id: &str, bounds: DataBounds) {
        match self.dimension {
            "x" => {
                self.min = self.min.min(bounds.x_min);
                self.max = self.max.max(bounds.x_max);
            }
            "y" => {
                self.min = self.min.min(bounds.y_min);
                self.max = self.max.max(bounds.y_max);
            }
            _ => {}
        }
        if self.contributor_ids.insert(series_id.to_string()) {
            self.contributors.push(series_id.to_string());
        }
    }

    pub(super) fn into_extent(
        self,
        axis_id: &str,
        kind: crate::axis_ticks::AxisKind,
        scale: NativeScaleType,
    ) -> Option<NativeAxisExtent> {
        (self.min.is_finite() && self.max.is_finite() && self.min <= self.max).then(|| {
            let domain = if self.min == self.max {
                // An hour around a lone time has ticks that a reader can use.
                let span = if kind == crate::axis_ticks::AxisKind::Date {
                    3_600_000.0
                } else {
                    1.0
                };
                // Counts that are all zero belong at the bottom.
                if self.dimension == "y" && self.min == 0.0 {
                    [0.0, span]
                } else if scale == NativeScaleType::Log {
                    [self.min * 0.5, (self.min * 2.0).min(f64::MAX)]
                } else {
                    widened_constant_domain(self.min, span)
                }
            } else {
                [self.min, self.max]
            };
            NativeAxisExtent {
                axis_id: axis_id.to_string(),
                dimension: self.dimension.to_string(),
                domain,
                contributors: self.contributors,
            }
        })
    }
}

/// Gives equal values a usable domain with them in the middle. One unit is lost to rounding from
/// 2^53, so large values widen by a share of their own size instead.
fn widened_constant_domain(value: f64, span: f64) -> [f64; 2] {
    let half = native_minimum_interaction_domain_span([value, value]).max(span) * 0.5;
    [(value - half).max(f64::MIN), (value + half).min(f64::MAX)]
}

/// Source rows behind every transformed row, as ranges into one shared index list.
///
/// Starts and ends never decrease from row to row, so a window over neighbouring rows is one
/// range instead of a copy of every source index it covers.
#[derive(Clone, Debug, Default)]
pub(super) struct NativeProvenance {
    sources: Vec<usize>,
    rows: Vec<Range<usize>>,
}

impl NativeProvenance {
    const MAX_COPIED_SOURCES: usize = 1 << 24;

    pub(super) fn identity(length: usize) -> Self {
        Self {
            sources: (0..length).collect(),
            rows: (0..length).map(|index| index..index + 1).collect(),
        }
    }

    pub(super) fn row(&self, index: usize) -> Option<Vec<usize>> {
        let mut sources = self.sources[self.rows.get(index)?.clone()].to_vec();
        sources.sort_unstable();
        sources.dedup();
        Some(sources)
    }

    /// Drops sources that no row uses, so neighbouring rows touch or overlap again.
    fn prune(&mut self) {
        let mut kept = 0;
        let mut read = 0;
        for row in &mut self.rows {
            // Everything before `read` is already moved; a gap before this row is unused.
            read = read.max(row.start);
            let start = kept - (read - row.start);
            while read < row.end {
                self.sources[kept] = self.sources[read];
                kept += 1;
                read += 1;
            }
            *row = start..start + row.len();
        }
        self.sources.truncate(kept);
    }

    fn window(&mut self, size: usize) {
        self.prune();
        for end in (0..self.rows.len()).rev() {
            self.rows[end].start = self.rows[(end + 1).saturating_sub(size)].start;
        }
    }

    fn group(&mut self, mut groups: Vec<Vec<usize>>) -> KvickResult<()> {
        for rows in &mut groups {
            rows.sort_unstable();
        }
        if let Some(rows) = self.shared_ranges(&groups) {
            self.rows = rows;
            return Ok(());
        }
        let limit = self.sources.len().max(Self::MAX_COPIED_SOURCES);
        let mut sources = Vec::new();
        let mut ranges = Vec::with_capacity(groups.len());
        for rows in groups {
            let start = sources.len();
            let mut copied = 0;
            for row in rows {
                let row = self.rows[row].clone();
                let from = row.start.max(copied);
                if from < row.end {
                    if sources.len() + row.end - from > limit {
                        return Err(KvickError::message(
                            "Transforms combine too many source rows; use a smaller window or aggregate before the window",
                        ));
                    }
                    sources.extend_from_slice(&self.sources[from..row.end]);
                    copied = row.end;
                }
            }
            ranges.push(start..sources.len());
        }
        self.sources = sources;
        self.rows = ranges;
        Ok(())
    }

    /// Ranges for groups of neighbouring rows in source order, which need no copy.
    fn shared_ranges(&self, groups: &[Vec<usize>]) -> Option<Vec<Range<usize>>> {
        let mut previous = 0..0;
        groups
            .iter()
            .map(|rows| {
                let mut range = match rows.first() {
                    Some(row) => self.rows[*row].clone(),
                    None => previous.end..previous.end,
                };
                for row in rows.iter().skip(1) {
                    let row = &self.rows[*row];
                    if row.start > range.end {
                        return None;
                    }
                    range.end = row.end;
                }
                if range.start < previous.start || range.end < previous.end {
                    return None;
                }
                previous = range.clone();
                Some(range)
            })
            .collect()
    }
}

pub(super) fn validate_native_surface(surface: &NativeRenderSurface) -> KvickResult<()> {
    if !surface.width.is_finite()
        || !surface.height.is_finite()
        || !surface.device_pixel_ratio.is_finite()
        || surface.width <= 0.0
        || surface.height <= 0.0
        || surface.device_pixel_ratio <= 0.0
    {
        return Err(KvickError::message(
            "Native render input surface must have finite positive dimensions",
        ));
    }
    Ok(())
}

pub(super) fn validate_native_data_field(
    field: &NativeRenderDataField,
    data_store: &DataStore,
) -> KvickResult<()> {
    if field.field_id.is_empty() {
        return Err(KvickError::message(
            "Native render input data field ID must not be empty",
        ));
    }
    let handle = data_store.column_handle(&field.field_id).ok_or_else(|| {
        KvickError::message(format!(
            "Native render input references unregistered data field {}",
            field.field_id
        ))
    })?;
    if handle.kind != field.kind {
        return Err(KvickError::message(format!(
            "Native render input data field {} expected kind {} but Rust registered {}",
            field.field_id, field.kind, handle.kind
        )));
    }
    // A column has more values than rows if another one did not fit into the memory.
    if handle.length < field.length {
        return Err(KvickError::message(format!(
            "Native render input data field {} expected length {} but Rust registered {}",
            field.field_id, field.length, handle.length
        )));
    }
    match field.kind.as_str() {
        "numeric" => Ok(()),
        "range" => {
            let Some(start) = field.start else {
                return Err(KvickError::message(format!(
                    "Native render input range field {} is missing start",
                    field.field_id
                )));
            };
            let Some(step) = field.step else {
                return Err(KvickError::message(format!(
                    "Native render input range field {} is missing step",
                    field.field_id
                )));
            };
            if handle.start != Some(start) || handle.step != Some(step) {
                return Err(KvickError::message(format!(
                    "Native render input range field {} metadata does not match Rust registration",
                    field.field_id
                )));
            }
            Ok(())
        }
        _ => Err(KvickError::message(format!(
            "Native render input data field {} has unknown kind {}",
            field.field_id, field.kind
        ))),
    }
}

pub(super) fn validate_native_axis(axis: &NativeRenderAxis) -> KvickResult<()> {
    if axis
        .range_padding
        .is_some_and(|v| !v.is_finite() || !(0.0..=0.25).contains(&v))
        || axis
            .tick_values
            .as_ref()
            .is_some_and(|v| v.iter().any(|v| !v.is_finite()))
    {
        return Err(KvickError::message("Invalid axis padding or tick values"));
    }
    if axis.id.is_empty() {
        return Err(KvickError::message(
            "Native render input axis ID must not be empty",
        ));
    }
    match axis.dimension.as_str() {
        "x" if matches!(axis.side.as_str(), "top" | "bottom") => {}
        "y" if matches!(axis.side.as_str(), "left" | "right") => {}
        "x" | "y" => {
            return Err(KvickError::message(format!(
                "Native render input axis {} side {} is invalid for dimension {}",
                axis.id, axis.side, axis.dimension
            )));
        }
        _ => {
            return Err(KvickError::message(format!(
                "Native render input axis {} has unknown dimension {}",
                axis.id, axis.dimension
            )));
        }
    }
    if let Some(tick_count) = axis.tick_count
        && tick_count == 0
    {
        return Err(KvickError::message(format!(
            "Native render input axis {} tickCount must be positive",
            axis.id
        )));
    }
    if axis.scale.kind == NativeScaleType::Log
        && (!axis.scale.base.is_finite() || axis.scale.base <= 1.0)
    {
        return Err(KvickError::message(format!(
            "Native render input axis {} log scale base must be finite and greater than 1",
            axis.id
        )));
    }
    if axis.scale.kind == NativeScaleType::Symlog
        && (!axis.scale.constant.is_finite() || axis.scale.constant <= 0.0)
    {
        return Err(KvickError::message(format!(
            "Native render input axis {} symlog constant must be finite and positive",
            axis.id
        )));
    }
    if let Some(domain) = axis.reset_domain
        && (!native_valid_domain(domain)
            || (axis.scale.kind == NativeScaleType::Log && domain[0] <= 0.0))
    {
        return Err(KvickError::message(format!(
            "Native render input axis {} resetDomain must be a finite increasing domain valid for its scale",
            axis.id
        )));
    }
    let _ = (axis.kind, axis.label.as_deref());
    Ok(())
}

pub(super) fn validate_native_scale_domain(scale: &NativePreparedScale) -> KvickResult<()> {
    if scale.scale.kind == NativeScaleType::Log
        && (scale.domain[0] <= 0.0 || scale.domain[1] <= 0.0)
    {
        return Err(KvickError::message(format!(
            "Native render input log scale {} requires a positive domain",
            scale.axis_id
        )));
    }
    Ok(())
}

pub(super) fn validate_native_axis_domain(
    axis_id: &str,
    domain: &NativeResolvedAxisDomain,
) -> KvickResult<()> {
    if !matches!(domain.source.as_str(), "data" | "fixed") {
        return Err(KvickError::message(format!(
            "Native render input axis {axis_id} has unknown domain source {}",
            domain.source
        )));
    }
    if let Some(source_detail) = domain.source_detail.as_deref()
        && !matches!(source_detail, "data" | "fallback")
    {
        return Err(KvickError::message(format!(
            "Native render input axis {axis_id} has unknown source detail {source_detail}",
        )));
    }
    if domain
        .contributors
        .iter()
        .any(|contributor| contributor.is_empty())
    {
        return Err(KvickError::message(format!(
            "Native render input axis {axis_id} has an empty domain contributor ID",
        )));
    }
    let [min, max] = domain.domain;
    if !min.is_finite() || !max.is_finite() || min >= max {
        return Err(KvickError::message(format!(
            "Native render input axis {axis_id} domain must be finite and ascending",
        )));
    }
    Ok(())
}

pub(super) fn validate_native_pane(
    pane: &NativeRenderPane,
    axes_by_id: &HashMap<&str, &NativeRenderAxis>,
) -> KvickResult<()> {
    if pane.id.is_empty() {
        return Err(KvickError::message(
            "Native render input pane ID must not be empty",
        ));
    }
    if pane.x_axes.is_empty() || pane.y_axes.is_empty() {
        return Err(KvickError::message(format!(
            "Native render input pane {} must list xAxes and yAxes",
            pane.id
        )));
    }
    for axis_id in &pane.x_axes {
        validate_native_pane_axis(&pane.id, axis_id, "x", axes_by_id)?;
    }
    for axis_id in &pane.y_axes {
        validate_native_pane_axis(&pane.id, axis_id, "y", axes_by_id)?;
    }
    Ok(())
}

pub(super) fn validate_native_pane_axis(
    pane_id: &str,
    axis_id: &str,
    expected_dimension: &str,
    axes_by_id: &HashMap<&str, &NativeRenderAxis>,
) -> KvickResult<()> {
    let axis = axes_by_id.get(axis_id).ok_or_else(|| {
        KvickError::message(format!(
            "Native render input pane {pane_id} references unknown axis {axis_id}"
        ))
    })?;
    if axis.dimension != expected_dimension {
        return Err(KvickError::message(format!(
            "Native render input pane {pane_id} references {actual}-axis {axis_id} in {expected}-axis list",
            actual = axis.dimension,
            expected = expected_dimension,
        )));
    }
    Ok(())
}

pub(super) fn validate_native_plot_rect(
    rect: &NativeRenderPlotRect,
    panes_by_id: &HashMap<&str, &NativeRenderPane>,
) -> KvickResult<()> {
    if !panes_by_id.contains_key(rect.pane_id.as_str()) {
        return Err(KvickError::message(format!(
            "Native render input plot rect references unknown pane {}",
            rect.pane_id
        )));
    }
    if !rect.x.is_finite()
        || !rect.y.is_finite()
        || !rect.width.is_finite()
        || !rect.height.is_finite()
        || rect.width <= 0.0
        || rect.height <= 0.0
    {
        return Err(KvickError::message(format!(
            "Native render input plot rect for pane {} must be finite and positive",
            rect.pane_id
        )));
    }
    Ok(())
}

pub(super) fn validate_native_series(
    series: &NativeRenderSeries,
    field_lengths: &HashMap<&str, usize>,
    axes_by_id: &HashMap<&str, &NativeRenderAxis>,
    panes_by_id: &HashMap<&str, &NativeRenderPane>,
) -> KvickResult<()> {
    if series.id.is_empty() {
        return Err(KvickError::message(
            "Native render input series ID must not be empty",
        ));
    }
    let pane = panes_by_id.get(series.pane.as_str()).ok_or_else(|| {
        KvickError::message(format!(
            "Native render input series {} references unknown pane {}",
            series.id, series.pane
        ))
    })?;
    validate_native_series_axis(series, "x", &series.x_axis, axes_by_id, &pane.x_axes)?;
    validate_native_series_axis(series, "y", &series.y_axis, axes_by_id, &pane.y_axes)?;

    let x_len = field_lengths.get(series.x.as_str()).ok_or_else(|| {
        KvickError::message(format!(
            "Native render input series {} references unregistered x field {}",
            series.id, series.x
        ))
    })?;
    let y_len = field_lengths.get(series.y.as_str()).ok_or_else(|| {
        KvickError::message(format!(
            "Native render input series {} references unregistered y field {}",
            series.id, series.y
        ))
    })?;
    let baseline_len = if let Some(baseline_field) = series.baseline_field.as_deref() {
        if !matches!(series.mark, MarkKind::Area | MarkKind::Bar) {
            return Err(KvickError::message(format!(
                "Native render input series {} uses baselineField but is not an area or bar",
                series.id
            )));
        }
        Some(*field_lengths.get(baseline_field).ok_or_else(|| {
            KvickError::message(format!(
                "Native render input series {} references unregistered baseline field {}",
                series.id, baseline_field
            ))
        })?)
    } else {
        None
    };
    let expected_len = (*x_len).min(*y_len).min(baseline_len.unwrap_or(usize::MAX));
    if series.length != expected_len {
        return Err(KvickError::message(format!(
            "Native render input series {} expected length {} but received {}",
            series.id, expected_len, series.length
        )));
    }
    if let Some(opacity) = series.opacity
        && !opacity.is_finite()
    {
        return Err(KvickError::message(format!(
            "Native render input series {} opacity must be finite",
            series.id
        )));
    }
    if let Some(color) = series.color
        && color.iter().any(|value| !value.is_finite())
    {
        return Err(KvickError::message(format!(
            "Native render input series {} color must be finite",
            series.id
        )));
    }
    let _ = series.mark;
    Ok(())
}

pub(super) fn validate_native_series_axis(
    series: &NativeRenderSeries,
    expected_dimension: &str,
    axis_id: &str,
    axes_by_id: &HashMap<&str, &NativeRenderAxis>,
    pane_axes: &[String],
) -> KvickResult<()> {
    let axis = axes_by_id.get(axis_id).ok_or_else(|| {
        KvickError::message(format!(
            "Native render input series {} references unknown {expected_dimension}-axis {axis_id}",
            series.id
        ))
    })?;
    if axis.dimension != expected_dimension {
        return Err(KvickError::message(format!(
            "Native render input series {} references {}-axis {} as a {}-axis",
            series.id, axis.dimension, axis_id, expected_dimension
        )));
    }
    if !pane_axes.iter().any(|candidate| candidate == axis_id) {
        return Err(KvickError::message(format!(
            "Native render input series {} axis {} is not listed in pane {}",
            series.id, axis_id, series.pane
        )));
    }
    Ok(())
}

impl NativeXPickIndex {
    /// Adds the rows up to `length`. `x` tells where a row has a point.
    fn extend(
        &mut self,
        length: usize,
        mut x: impl FnMut(usize) -> Option<f64>,
    ) -> KvickResult<()> {
        const PART: usize = NATIVE_X_PICK_INDEX_BLOCK * 64;
        while self.length < length {
            let end = (self.length / PART + 1) * PART;
            self.extend_part(end.min(length), &mut x)?;
        }
        Ok(())
    }

    #[inline(never)]
    fn extend_part(
        &mut self,
        length: usize,
        mut x: impl FnMut(usize) -> Option<f64>,
    ) -> KvickResult<()> {
        let mut whole = Vec::new();
        while self.length < length {
            let block = self.length / NATIVE_X_PICK_INDEX_BLOCK;
            let end = (block + 1) * NATIVE_X_PICK_INDEX_BLOCK;
            for x in (self.length..end.min(length)).filter_map(&mut x) {
                let [min, max] = self.rest.unwrap_or([x; 2]);
                self.rest = Some([min.min(x), max.max(x)]);
            }
            self.length = end.min(length);
            if self.length == end {
                whole.push(self.rest.take().unwrap_or([f64::NAN; 2]));
            }
        }
        self.blocks
            .append(whole.len(), numeric_values::copy_slice(&whole))
            .map_err(|_| KvickError::message(numeric_values::MEMORY_FULL))
    }

    pub(super) fn visit_overlapping_blocks(
        &self,
        domain: [f64; 2],
        length: usize,
        mut visit: impl FnMut(std::ops::Range<usize>),
    ) {
        let x0 = domain[0].min(domain[1]);
        let x1 = domain[0].max(domain[1]);
        let blocks = self.blocks.slices(0..self.blocks.len()).flatten();
        // Without a tolerance the domain has no end, and all blocks overlap it.
        for (block, [min, max]) in blocks.chain(&self.rest).enumerate() {
            let start = block * NATIVE_X_PICK_INDEX_BLOCK;
            if *min <= x1 && *max >= x0 && start < length {
                visit(start..(start + NATIVE_X_PICK_INDEX_BLOCK).min(length));
            }
        }
    }
}

/// The x value of a row that has both values.
fn point_x(xs: &mut ColumnCursor, ys: &mut ColumnCursor, row: usize) -> Option<f64> {
    let x = xs.at(row);
    (x.is_finite() && ys.at(row).is_finite()).then_some(x)
}

/// One pass over the samples of a series.
struct NativeSeriesScan {
    bounds: DataBounds,
    all_x_finite: bool,
    all_points_finite: bool,
    x_is_monotonic: bool,
    x_direction: i8,
    previous_x: Option<f64>,
    line_envelope: Option<ChunkedMinMaxBuilder>,
    finite_runs: Option<FiniteRuns>,
    gaps: LineGaps,
}

/// The values that have no place on the y axis. They interrupt a line.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(super) enum LineGaps {
    Missing,
    /// A log axis has no place for zero and negative values.
    MissingOrNotPositive,
}

/// What a mark needs to know about its samples beyond their bounds.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(super) struct SeriesIndexes {
    /// The lowest and highest value of any stretch, to draw many samples per pixel.
    pub(super) envelope: bool,
    /// Where a line or an area is interrupted.
    pub(super) runs: bool,
    /// The nearest sample of an x value where x is not sorted.
    pub(super) nearest_x: bool,
}

impl SeriesIndexes {
    /// The other edge of an area. It is only drawn, never picked.
    pub(super) const BASELINE: Self = Self {
        envelope: true,
        runs: true,
        nearest_x: false,
    };

    pub(super) fn of(mark: MarkKind) -> Self {
        Self {
            envelope: matches!(mark, MarkKind::Line | MarkKind::Area | MarkKind::Bar),
            runs: matches!(mark, MarkKind::Line | MarkKind::Area),
            nearest_x: true,
        }
    }
}

impl LineGaps {
    pub(super) fn of(scale: &NativePreparedScale) -> Self {
        if scale.scale.kind == NativeScaleType::Log {
            Self::MissingOrNotPositive
        } else {
            Self::Missing
        }
    }

    #[inline]
    pub(super) fn apply(self, y: f64) -> f64 {
        if self == Self::MissingOrNotPositive && y <= 0.0 {
            f64::NAN
        } else {
            y
        }
    }
}

impl NativeSeriesScan {
    const CHUNK: usize = 4096;

    /// Takes a chunk per call, out of line: V8 replaces its baseline WASM code
    /// between calls, so one call for a whole series would never be optimized.
    #[inline(never)]
    fn extend(
        &mut self,
        x: &mut ColumnCursor<'_>,
        y: &mut ColumnCursor<'_>,
        samples: std::ops::Range<usize>,
    ) -> KvickResult<()> {
        for index in samples.clone() {
            let x = x.at(index);
            let y = y.at(index);
            if x.is_finite() {
                if let Some(previous_x) = self.previous_x {
                    let delta = x - previous_x;
                    if delta.abs() > f64::EPSILON {
                        let next_direction = if delta > 0.0 { 1 } else { -1 };
                        if self.x_direction == 0 {
                            self.x_direction = next_direction;
                        } else if self.x_direction != next_direction {
                            self.x_is_monotonic = false;
                        }
                    }
                }
                self.previous_x = Some(x);
            } else {
                self.all_x_finite = false;
            }
            let y = self.gaps.apply(y);
            let finite = x.is_finite() && y.is_finite();
            if finite {
                self.bounds.include_point(x, y);
            } else {
                self.all_points_finite = false;
            }
            if let Some(runs) = &mut self.finite_runs {
                runs.push(index, finite)?;
            }
        }
        if let Some(envelope) = &mut self.line_envelope {
            envelope.extend(|index| self.gaps.apply(y.at(index)), samples);
        }
        Ok(())
    }
}

/// Out of line and for a chunk at a time, like the scan above.
#[inline(never)]
fn smallest_sorted_step(
    drawn: &mut impl FnMut(usize) -> Option<f64>,
    samples: std::ops::Range<usize>,
    last: &mut Option<f64>,
) -> f64 {
    let mut smallest = f64::INFINITY;
    for value in samples.filter_map(drawn) {
        if let Some(last) = last.replace(value) {
            let step = (value - last).abs();
            // Bars at the same place share one.
            if step > 0.0 {
                smallest = smallest.min(step);
            }
        }
    }
    smallest
}

impl DataStore {
    pub(super) fn remove(&mut self, field_id: &str) -> bool {
        self.changes.remove(field_id);
        self.provenance.remove(field_id);
        self.columns.remove(field_id).is_some()
    }

    /// Registers a column under a new name, or gives an existing one other values.
    pub(super) fn write_numeric(
        &mut self,
        field_id: &str,
        count: usize,
        write: impl FnMut(usize, &mut [f64]),
    ) -> Result<DataColumnHandle, NumericError> {
        validate_field_id(field_id).map_err(NumericError::Other)?;
        self.provenance.remove(field_id);
        // The values before leave first, so that both never have to fit.
        let revision = self
            .columns
            .remove(field_id)
            .map(|column| column.revision().wrapping_add(1))
            .unwrap_or(1);
        let mut values = NumericValues::default();
        let result = self.fill(&mut values, count, write);
        self.columns.insert(
            field_id.to_string(),
            StoredColumn::Numeric {
                values: Arc::new(values),
                revision,
            },
        );
        self.changes
            .insert(field_id.to_string(), StoredColumnChange::Replace);
        result.map_err(|error| NumericError::of(field_id, error))?;
        Ok(self
            .column_handle(field_id)
            .expect("written numeric column should have a handle"))
    }

    pub(super) fn extend_numeric(
        &mut self,
        field_id: &str,
        count: usize,
        write: impl FnMut(usize, &mut [f64]),
    ) -> Result<DataColumnHandle, NumericError> {
        validate_field_id(field_id).map_err(NumericError::Other)?;
        let Some(StoredColumn::Numeric { values, revision }) = self.columns.get_mut(field_id)
        else {
            return Err(NumericError::Other(JsValue::from_str(&format!(
                "Column {field_id} must be registered as numeric before append"
            ))));
        };
        let base_revision = *revision;
        let mut column = std::mem::take(values);
        let base_length = column.len();
        let result = self.fill(Arc::make_mut(&mut column), count, write);
        let Some(StoredColumn::Numeric { values, revision }) = self.columns.get_mut(field_id)
        else {
            unreachable!("the column was there above");
        };
        *values = column;
        result.map_err(|error| NumericError::of(field_id, error))?;
        *revision = base_revision.wrapping_add(1);
        self.record_append(field_id, base_revision, base_length);
        Ok(self
            .column_handle(field_id)
            .expect("appended numeric column should have a handle"))
    }

    /// Drops the last values of a numeric column.
    pub(super) fn keep_values(&mut self, field_id: &str, length: usize) {
        let Some(StoredColumn::Numeric { values, revision }) = self.columns.get_mut(field_id)
        else {
            return;
        };
        if values.len() <= length {
            return;
        }
        Arc::make_mut(values).truncate(length);
        *revision = revision.wrapping_add(1);
        // If only new values leave, the column still extends the one that is prepared.
        let extends = matches!(
            self.changes.get(field_id),
            Some(StoredColumnChange::Append { base_length, .. }) if *base_length <= length
        );
        if !extends {
            self.changes
                .insert(field_id.to_owned(), StoredColumnChange::Replace);
        }
    }

    fn fill(
        &mut self,
        values: &mut NumericValues,
        count: usize,
        write: impl FnMut(usize, &mut [f64]),
    ) -> Result<(), AppendError> {
        let before = values.len();
        let unprepared = self.unprepared_values + count;
        values.append_if(count, write, || {
            before.div_ceil(BLOCK) == (before + count).div_ceil(BLOCK)
                || memory_has_room_to_draw(unprepared)
        })?;
        self.unprepared_values = unprepared;
        Ok(())
    }

    pub(super) fn register_range(
        &mut self,
        field_id: String,
        start: f64,
        step: f64,
        length: usize,
    ) -> Result<DataColumnHandle, JsValue> {
        validate_field_id(&field_id)?;
        validate_range_column(&field_id, start, step, length)?;
        self.provenance.remove(&field_id);
        self.columns.insert(
            field_id.clone(),
            StoredColumn::Range {
                start,
                step,
                length,
                revision: 1,
            },
        );
        self.changes
            .insert(field_id.clone(), StoredColumnChange::Replace);
        Ok(self
            .column_handle(&field_id)
            .expect("registered range column should have a handle"))
    }

    pub(super) fn replace_range(
        &mut self,
        field_id: String,
        start: f64,
        step: f64,
        length: usize,
    ) -> Result<DataColumnHandle, JsValue> {
        validate_field_id(&field_id)?;
        validate_range_column(&field_id, start, step, length)?;
        self.provenance.remove(&field_id);
        let revision = self
            .columns
            .get(&field_id)
            .map(|column| column.revision().wrapping_add(1))
            .unwrap_or(1);
        self.columns.insert(
            field_id.clone(),
            StoredColumn::Range {
                start,
                step,
                length,
                revision,
            },
        );
        self.changes
            .insert(field_id.clone(), StoredColumnChange::Replace);
        Ok(self
            .column_handle(&field_id)
            .expect("replaced range column should have a handle"))
    }

    pub(super) fn append_range(
        &mut self,
        field_id: String,
        appended_length: usize,
    ) -> Result<DataColumnHandle, JsValue> {
        validate_field_id(&field_id)?;
        let (base_revision, base_length) = {
            let Some(StoredColumn::Range {
                length, revision, ..
            }) = self.columns.get_mut(&field_id)
            else {
                return Err(JsValue::from_str(&format!(
                    "Column {field_id} must be registered as range before append"
                )));
            };
            let base_revision = *revision;
            let base_length = *length;
            *length = length
                .checked_add(appended_length)
                .ok_or_else(|| JsValue::from_str(&format!("Column {field_id} length overflow")))?;
            *revision = (*revision).wrapping_add(1);
            (base_revision, base_length)
        };
        self.record_append(&field_id, base_revision, base_length);
        Ok(self
            .column_handle(&field_id)
            .expect("appended range column should have a handle"))
    }

    pub(super) fn column_handle(&self, field_id: &str) -> Option<DataColumnHandle> {
        self.columns.get(field_id).map(|column| {
            let (start, step) = match column {
                StoredColumn::Range { start, step, .. } => (Some(*start), Some(*step)),
                StoredColumn::Numeric { .. } | StoredColumn::Packed { .. } => (None, None),
            };
            DataColumnHandle {
                field_id: field_id.to_string(),
                kind: column.kind(),
                length: column.length(),
                revision: column.revision(),
                start,
                step,
            }
        })
    }

    pub(super) fn record_append(&mut self, field_id: &str, base_revision: u64, base_length: usize) {
        match self.changes.get(field_id).copied() {
            Some(StoredColumnChange::Replace | StoredColumnChange::Append { .. }) => {}
            Some(StoredColumnChange::Clean) | None => {
                self.changes.insert(
                    field_id.to_string(),
                    StoredColumnChange::Append {
                        base_revision,
                        base_length,
                    },
                );
            }
        }
    }

    pub(super) fn mark_prepared(&mut self) {
        self.unprepared_values = 0;
        for field_id in self.columns.keys() {
            self.changes
                .insert(field_id.clone(), StoredColumnChange::Clean);
        }
    }

    /// Whether the column still begins with the `length` values that it had at `revision`.
    pub(super) fn keeps_values_of(&self, field_id: &str, revision: u64, length: usize) -> bool {
        self.column_revision(field_id) == Some(revision)
            || matches!(
                self.changes.get(field_id),
                Some(StoredColumnChange::Append {
                    base_revision,
                    base_length,
                }) if *base_revision == revision && *base_length >= length
            )
    }

    pub(super) fn series_data_meta(
        &self,
        x_field_id: &str,
        y_field_id: &str,
        length: usize,
        indexes: SeriesIndexes,
        gaps: LineGaps,
    ) -> KvickResult<NativeSeriesDataMeta> {
        let x = self
            .columns
            .get(x_field_id)
            .ok_or_else(|| KvickError::message(format!("Column {x_field_id} is not registered")))?;
        let y = self
            .columns
            .get(y_field_id)
            .ok_or_else(|| KvickError::message(format!("Column {y_field_id} is not registered")))?;
        let length = length.min(x.length()).min(y.length());
        let mut scan = NativeSeriesScan {
            bounds: DataBounds::empty(),
            all_x_finite: true,
            all_points_finite: true,
            x_is_monotonic: true,
            x_direction: 0,
            previous_x: None,
            // Without an envelope a chart draws slowly, without memory not at all.
            line_envelope: (indexes.envelope && memory_has_room_to_draw(length))
                .then(ChunkedMinMaxBuilder::new),
            finite_runs: indexes.runs.then(FiniteRuns::default),
            gaps,
        };
        let (mut xs, mut ys) = (ColumnCursor::new(x), ColumnCursor::new(y));
        for start in (0..length).step_by(NativeSeriesScan::CHUNK) {
            scan.extend(
                &mut xs,
                &mut ys,
                start..length.min(start + NativeSeriesScan::CHUNK),
            )?;
        }
        let NativeSeriesScan {
            bounds,
            all_x_finite,
            all_points_finite,
            x_is_monotonic,
            x_direction,
            line_envelope,
            finite_runs,
            ..
        } = scan;
        let mut finite_runs = finite_runs.filter(|_| !all_points_finite);
        if let Some(runs) = &mut finite_runs {
            runs.store()?;
        }

        let x_direction = (all_x_finite && x_is_monotonic).then_some(x_direction);
        let x_pick_index = if indexes.nearest_x && !matches!(x_direction, Some(1) | Some(-1)) {
            let mut index = NativeXPickIndex::default();
            index.extend(length, |row| point_x(&mut xs, &mut ys, row))?;
            Some(Arc::new(index))
        } else {
            None
        };

        Ok(NativeSeriesDataMeta {
            bounds: bounds.is_valid().then_some(bounds),
            x_direction,
            x_pick_index,
            line_envelope: if all_x_finite && x_is_monotonic {
                line_envelope
                    .and_then(ChunkedMinMaxBuilder::finish)
                    .map(Arc::new)
            } else {
                None
            },
            finite_runs: finite_runs.map(Arc::new),
        })
    }

    pub(super) fn series_data_meta_appended(
        &self,
        [x_field_id, y_field_id]: [&str; 2],
        previous: &NativeSeriesDataMeta,
        [previous_length, length]: [usize; 2],
        indexes: SeriesIndexes,
        gaps: LineGaps,
    ) -> KvickResult<NativeSeriesDataMeta> {
        let column = |field_id: &str| {
            self.columns
                .get(field_id)
                .ok_or_else(|| KvickError::message(format!("Column {field_id} is not registered")))
        };
        let (x, y) = (column(x_field_id)?, column(y_field_id)?);
        let length = length.min(x.length()).min(y.length());
        let rescan = || self.series_data_meta(x_field_id, y_field_id, length, indexes, gaps);
        let start = previous_length.min(length);
        let mut bounds = previous.bounds.unwrap_or_else(DataBounds::empty);
        let mut direction = previous.x_direction;
        let mut previous_x = start.checked_sub(1).map(|index| x.value_at(index));
        // Without gaps so far, the first one splits what is there.
        let mut finite_runs = previous.finite_runs.as_deref().cloned();
        let (mut xs, mut ys) = (ColumnCursor::new(x), ColumnCursor::new(y));
        let mut value_at = |index| gaps.apply(ys.at(index));

        for index in start..length {
            let x_value = xs.at(index);
            let y_value = value_at(index);
            if !x_value.is_finite() && direction.is_some() {
                return rescan();
            }
            let finite = x_value.is_finite() && y_value.is_finite();
            if finite {
                bounds.include_point(x_value, y_value);
            }
            if indexes.runs && finite_runs.is_none() && !finite {
                finite_runs = Some(FiniteRuns::unbroken(index)?);
            }
            if let Some(runs) = &mut finite_runs {
                runs.push(index, finite)?;
            }
            if let Some(current_direction) = direction.as_mut()
                && let Some(previous_x) = previous_x
            {
                let delta = x_value - previous_x;
                if delta.abs() > f64::EPSILON {
                    let next_direction = if delta > 0.0 { 1 } else { -1 };
                    if *current_direction == 0 {
                        *current_direction = next_direction;
                    } else if *current_direction != next_direction {
                        return rescan();
                    }
                }
            }
            previous_x = Some(x_value);
        }

        if let Some(runs) = &mut finite_runs {
            runs.store()?;
        }
        let line_envelope = match &previous.line_envelope {
            _ if !indexes.envelope || direction.is_none() => None,
            Some(envelope) => Some(envelope.appended(value_at, start, length)),
            // Without any value so far there was nothing to build one from.
            None if previous.bounds.is_none() => {
                Some(ChunkedMinMaxPyramid::default().appended(value_at, start, length))
            }
            // It did not fit into the memory. One of the new samples alone would hide the rest.
            None => memory_has_room_to_draw(length)
                .then(|| ChunkedMinMaxPyramid::default().appended(value_at, 0, length)),
        }
        .map(Arc::new);
        let x_pick_index = if indexes.nearest_x && !matches!(direction, Some(1) | Some(-1)) {
            let mut index = previous
                .x_pick_index
                .as_deref()
                .cloned()
                .unwrap_or_default();
            index.extend(length, |row| point_x(&mut xs, &mut ys, row))?;
            Some(Arc::new(index))
        } else {
            None
        };
        Ok(NativeSeriesDataMeta {
            bounds: bounds.is_valid().then_some(bounds),
            x_direction: direction,
            x_pick_index,
            line_envelope,
            finite_runs: finite_runs.map(Arc::new),
        })
    }

    pub(super) fn transform_pair(
        &self,
        x_field_id: &str,
        y_field_id: &str,
        transforms: &[NativeDataTransform],
    ) -> KvickResult<NativeTransformedPair> {
        let mut pair = NativeTransformedPair {
            x: self.column_values(x_field_id)?,
            y: self.column_values(y_field_id)?,
            provenance: NativeProvenance::default(),
        };
        let length = pair.x.len().min(pair.y.len());
        pair.x.truncate(length);
        pair.y.truncate(length);
        pair.provenance = NativeProvenance::identity(length);

        for transform in transforms {
            match transform {
                NativeDataTransform::Filter {
                    field,
                    operator,
                    value,
                    max,
                } => pair.filter(field, operator, *value, *max)?,
                NativeDataTransform::Calculate {
                    field,
                    operation,
                    value,
                } => pair.calculate(field, operation, *value)?,
                NativeDataTransform::Bin {
                    field,
                    step,
                    max_bins,
                } => pair.bin(field, *step, *max_bins)?,
                NativeDataTransform::Aggregate {
                    group_by,
                    operation,
                } => pair.aggregate(group_by, operation)?,
                NativeDataTransform::Window {
                    field,
                    operation,
                    size,
                } => pair.window(field, operation, *size)?,
                NativeDataTransform::Histogram { field, bins } => pair.histogram(field, *bins)?,
            }
        }
        Ok(pair)
    }

    pub(super) fn column_values(&self, field_id: &str) -> KvickResult<Vec<f64>> {
        let column = self
            .columns
            .get(field_id)
            .ok_or_else(|| KvickError::message(format!("Column {field_id} is not registered")))?;
        Ok(match column {
            StoredColumn::Numeric { values, .. } => {
                let mut result = Vec::new();
                result
                    .try_reserve_exact(values.len())
                    .map_err(|_| KvickError::message(MEMORY_FULL))?;
                result.extend(values.iter());
                result
            }
            StoredColumn::Packed { values, .. } => {
                (0..values.length).map(|i| values.value_at(i)).collect()
            }
            StoredColumn::Range {
                start,
                step,
                length,
                ..
            } => (0..*length)
                .map(|index| *start + *step * index as f64)
                .collect(),
        })
    }

    pub(super) fn column_value_at(&self, field_id: &str, index: usize) -> Option<f64> {
        self.columns
            .get(field_id)
            .map(|column| column.value_at(index))
    }

    /// The smallest distance between two drawn samples along a scale, before it becomes pixels.
    /// `previous` is what the first `from` samples had.
    pub(super) fn smallest_x_step(
        x: &StoredColumn,
        y: &StoredColumn,
        samples: std::ops::Range<usize>,
        direction: Option<i8>,
        scale: NativeScaleSpec,
        previous: Option<f64>,
    ) -> Option<f64> {
        let length = samples.end.min(x.length()).min(y.length());
        let sorted = matches!(direction, Some(1) | Some(-1));
        let (mut xs, mut ys) = (ColumnCursor::new(x), ColumnCursor::new(y));
        let mut drawn = |index: usize| {
            let value = scale::transform(scale, xs.at(index));
            (value.is_finite() && ys.at(index).is_finite()).then_some(value)
        };
        if !sorted {
            return native_smallest_step((0..length).filter_map(drawn));
        }
        // The last sample before the new ones also has a distance to the first of them.
        let before = (0..samples.start.min(length)).rev().find_map(&mut drawn);
        let mut smallest = previous.unwrap_or(f64::INFINITY);
        let mut last = before;
        for start in (samples.start..length).step_by(NativeSeriesScan::CHUNK) {
            smallest = smallest.min(smallest_sorted_step(
                &mut drawn,
                start..length.min(start + NativeSeriesScan::CHUNK),
                &mut last,
            ));
        }
        smallest.is_finite().then_some(smallest)
    }

    /// The lowest value above zero, where a log axis can begin.
    pub(super) fn lowest_positive_value(
        &self,
        field_id: &str,
        length: usize,
        direction: Option<i8>,
    ) -> Option<f64> {
        let column = self.columns.get(field_id)?;
        let length = length.min(column.length());
        let value = match direction {
            Some(direction @ (1 | -1)) => {
                let (start, end) = column.x_index_range(
                    length,
                    f64::MIN_POSITIVE,
                    f64::INFINITY,
                    direction > 0,
                    true,
                );
                if start == end {
                    return None;
                }
                column.value_at(if direction > 0 { start } else { end - 1 })
            }
            _ => (0..length)
                .map(|index| column.value_at(index))
                .filter(|value| *value > 0.0)
                .fold(f64::INFINITY, f64::min),
        };
        value.is_finite().then_some(value)
    }

    pub(super) fn series_x_index_range(
        &self,
        x_field_id: &str,
        length: usize,
        domain: [f64; 2],
        increasing: bool,
    ) -> KvickResult<(usize, usize)> {
        self.series_x_index_range_with_right_edge(
            x_field_id, length, domain[0], domain[1], increasing, true,
        )
    }

    pub(super) fn series_x_index_range_with_right_edge(
        &self,
        x_field_id: &str,
        length: usize,
        x0: f64,
        x1: f64,
        increasing: bool,
        include_right_edge: bool,
    ) -> KvickResult<(usize, usize)> {
        let x = self
            .columns
            .get(x_field_id)
            .ok_or_else(|| KvickError::message(format!("Column {x_field_id} is not registered")))?;
        Ok(x.x_index_range(
            length.min(x.length()),
            x0,
            x1,
            increasing,
            include_right_edge,
        ))
    }

    pub(super) fn column_length(&self, field_id: &str) -> Option<usize> {
        self.columns.get(field_id).map(StoredColumn::length)
    }

    pub(super) fn column_revision(&self, field_id: &str) -> Option<u64> {
        self.columns.get(field_id).map(StoredColumn::revision)
    }

    #[cfg(test)]
    pub(super) fn numeric_values(&self, field_id: &str) -> Option<Vec<f64>> {
        match self.columns.get(field_id)? {
            StoredColumn::Numeric { values, .. } => Some(values.iter().collect()),
            StoredColumn::Range { .. } | StoredColumn::Packed { .. } => None,
        }
    }

    pub(super) fn series_nearest_x_indexes(
        &self,
        x_field_id: &str,
        length: usize,
        target: f64,
        increasing: bool,
    ) -> Option<Vec<usize>> {
        let x = self.columns.get(x_field_id)?;
        x.nearest_x_indexes(length.min(x.length()), target, increasing)
    }
}

impl NativeTransformedPair {
    pub(super) fn values(&self, field: &str) -> KvickResult<&[f64]> {
        match field {
            "x" => Ok(&self.x),
            "y" => Ok(&self.y),
            _ => Err(KvickError::message(format!(
                "Transform field must be x or y, received {field}"
            ))),
        }
    }

    pub(super) fn values_mut(&mut self, field: &str) -> KvickResult<&mut Vec<f64>> {
        match field {
            "x" => Ok(&mut self.x),
            "y" => Ok(&mut self.y),
            _ => Err(KvickError::message(format!(
                "Transform field must be x or y, received {field}"
            ))),
        }
    }

    pub(super) fn filter(
        &mut self,
        field: &str,
        operator: &str,
        value: f64,
        max: Option<f64>,
    ) -> KvickResult<()> {
        if !value.is_finite() {
            return Err(KvickError::message("Filter value must be finite"));
        }
        let values = self.values(field)?;
        let keep: Vec<bool> = values
            .iter()
            .map(|candidate| match operator {
                "eq" => *candidate == value,
                "neq" => *candidate != value,
                "lt" => *candidate < value,
                "lte" => *candidate <= value,
                "gt" => *candidate > value,
                "gte" => *candidate >= value,
                "between" => max.filter(|max| max.is_finite()).is_some_and(|max| {
                    *candidate >= value.min(max) && *candidate <= value.max(max)
                }),
                _ => false,
            })
            .collect();
        if !matches!(
            operator,
            "eq" | "neq" | "lt" | "lte" | "gt" | "gte" | "between"
        ) {
            return Err(KvickError::message(format!(
                "Unknown filter operator {operator}"
            )));
        }
        let mut index = 0usize;
        self.x.retain(|_| {
            let retain = keep[index];
            index += 1;
            retain
        });
        index = 0;
        self.y.retain(|_| {
            let retain = keep[index];
            index += 1;
            retain
        });
        index = 0;
        self.provenance.rows.retain(|_| {
            let retain = keep[index];
            index += 1;
            retain
        });
        Ok(())
    }

    pub(super) fn calculate(
        &mut self,
        field: &str,
        operation: &str,
        value: Option<f64>,
    ) -> KvickResult<()> {
        let requires_value = !matches!(operation, "abs" | "log");
        if requires_value && value.is_none_or(|value| !value.is_finite()) {
            return Err(KvickError::message(format!(
                "Calculate operation {operation} requires a finite value"
            )));
        }
        for candidate in self.values_mut(field)? {
            let result = match operation {
                "add" => *candidate + value.unwrap_or_default(),
                "subtract" => *candidate - value.unwrap_or_default(),
                "multiply" => *candidate * value.unwrap_or_default(),
                "divide" => *candidate / value.unwrap_or_default(),
                "pow" => candidate.powf(value.unwrap_or_default()),
                "log" => candidate.ln(),
                "abs" => candidate.abs(),
                _ => {
                    return Err(KvickError::message(format!(
                        "Unknown calculate operation {operation}"
                    )));
                }
            };
            // The logarithm of zero and a division by zero have no place on an axis: a gap.
            *candidate = if result.is_finite() { result } else { f64::NAN };
        }
        Ok(())
    }

    pub(super) fn bin(
        &mut self,
        field: &str,
        step: Option<f64>,
        max_bins: Option<usize>,
    ) -> KvickResult<()> {
        let values = self.values(field)?;
        // An earlier filter may leave nothing to bin; the series stays empty.
        let Some((min, max)) = finite_min_max(values) else {
            return Ok(());
        };
        let step = step.unwrap_or_else(|| {
            let bins = max_bins.unwrap_or(40).max(1) as f64;
            ((max - min) / bins).max(f64::EPSILON)
        });
        if !step.is_finite() || step <= 0.0 {
            return Err(KvickError::message("Bin step must be finite and positive"));
        }
        for value in self.values_mut(field)? {
            if value.is_finite() {
                *value = min + ((*value - min) / step).floor() * step + step * 0.5;
            }
        }
        Ok(())
    }

    pub(super) fn aggregate(&mut self, group_by: &str, operation: &str) -> KvickResult<()> {
        let group_values = self.values(group_by)?.to_vec();
        let aggregate_values = self.values(if group_by == "x" { "y" } else { "x" })?;
        let mut order: Vec<usize> = (0..group_values.len())
            .filter(|index| group_values[*index].is_finite())
            .collect();
        order.sort_by(|left, right| group_values[*left].total_cmp(&group_values[*right]));
        let mut groups: Vec<(f64, Vec<usize>)> = Vec::new();
        for index in order {
            let group = group_values[index];
            if let Some((last, indexes)) = groups.last_mut()
                && *last == group
            {
                indexes.push(index);
            } else {
                groups.push((group, vec![index]));
            }
        }

        let mut grouped = Vec::with_capacity(groups.len());
        let mut aggregated = Vec::with_capacity(groups.len());
        let mut grouped_rows = Vec::with_capacity(groups.len());
        for (group, indexes) in groups {
            let values: Vec<f64> = indexes
                .iter()
                .map(|index| aggregate_values[*index])
                .filter(|value| value.is_finite())
                .collect();
            grouped.push(group);
            aggregated.push(aggregate_values_for_operation(operation, &values)?);
            grouped_rows.push(indexes);
        }
        if group_by == "x" {
            self.x = grouped;
            self.y = aggregated;
        } else if group_by == "y" {
            self.x = aggregated;
            self.y = grouped;
        } else {
            return Err(KvickError::message("Aggregate groupBy must be x or y"));
        }
        self.provenance.group(grouped_rows)
    }

    pub(super) fn window(&mut self, field: &str, operation: &str, size: usize) -> KvickResult<()> {
        if size == 0 {
            return Err(KvickError::message("Window size must be positive"));
        }
        let (identity, combine): (f64, fn(f64, f64) -> f64) = match operation {
            "sum" | "mean" => (0.0, |left, right| left + right),
            "min" => (f64::INFINITY, f64::min),
            "max" => (f64::NEG_INFINITY, f64::max),
            _ => {
                return Err(KvickError::message(format!(
                    "Unknown window operation {operation}"
                )));
            }
        };
        let input = self.values(field)?.to_vec();
        let mut output = Vec::with_capacity(input.len());
        let mut window = SlidingAggregate::new(identity, combine);
        for (end, value) in input.iter().copied().enumerate() {
            window.push(value.is_finite().then_some(value));
            if end >= size {
                window.pop();
            }
            let (aggregate, count) = window.query();
            output.push(match (count, operation) {
                (0, _) => f64::NAN,
                (_, "mean") => aggregate / count as f64,
                _ => aggregate,
            });
        }
        *self.values_mut(field)? = output;
        self.provenance.window(size);
        Ok(())
    }

    pub(super) fn histogram(&mut self, field: &str, bins: Option<usize>) -> KvickResult<()> {
        let values = self.values(field)?;
        // No finite input yields no bins, so the series renders empty instead of failing.
        let Some((min, max)) = finite_min_max(values) else {
            self.x.clear();
            self.y.clear();
            self.provenance = NativeProvenance::default();
            return Ok(());
        };
        let bins = bins.unwrap_or(40).max(1);
        if bins > MAX_HISTOGRAM_BINS {
            return Err(KvickError::message(format!(
                "Histogram bins must not exceed {MAX_HISTOGRAM_BINS}"
            )));
        }
        let width = if max > min {
            (max - min) / bins as f64
        } else {
            1.0
        };
        let mut counts = vec![0.0; bins];
        let mut binned_rows = vec![Vec::new(); bins];
        for (index, value) in values.iter().copied().enumerate() {
            if !value.is_finite() {
                continue;
            }
            let bin = if max > min {
                (((value - min) / width).floor() as usize).min(bins - 1)
            } else {
                0
            };
            counts[bin] += 1.0;
            binned_rows[bin].push(index);
        }
        self.x = (0..bins)
            .map(|bin| min + (bin as f64 + 0.5) * width)
            .collect();
        self.y = counts;
        self.provenance.group(binned_rows)
    }
}

/// Trailing-window aggregation for associative operations in amortized O(1)
/// per step. Two stacks avoid subtracting departing values, so a large value
/// leaving the window cannot cancel the precision of what remains.
struct SlidingAggregate {
    identity: f64,
    combine: fn(f64, f64) -> f64,
    // Each entry aggregates itself and every newer entry in the front stack.
    front: Vec<(f64, usize)>,
    back: Vec<Option<f64>>,
    back_aggregate: (f64, usize),
}

impl SlidingAggregate {
    fn new(identity: f64, combine: fn(f64, f64) -> f64) -> Self {
        Self {
            identity,
            combine,
            front: Vec::new(),
            back: Vec::new(),
            back_aggregate: (identity, 0),
        }
    }

    fn push(&mut self, value: Option<f64>) {
        self.back.push(value);
        if let Some(value) = value {
            self.back_aggregate = (
                (self.combine)(self.back_aggregate.0, value),
                self.back_aggregate.1 + 1,
            );
        }
    }

    fn pop(&mut self) {
        if self.front.is_empty() {
            let mut suffix = (self.identity, 0);
            for value in self.back.drain(..).rev() {
                if let Some(value) = value {
                    suffix = ((self.combine)(value, suffix.0), suffix.1 + 1);
                }
                self.front.push(suffix);
            }
            self.back_aggregate = (self.identity, 0);
        }
        self.front.pop();
    }

    fn query(&self) -> (f64, usize) {
        let front = self.front.last().copied().unwrap_or((self.identity, 0));
        (
            (self.combine)(front.0, self.back_aggregate.0),
            front.1 + self.back_aggregate.1,
        )
    }
}

pub(super) fn finite_min_max(values: &[f64]) -> Option<(f64, f64)> {
    let mut min = f64::INFINITY;
    let mut max = f64::NEG_INFINITY;
    for value in values.iter().copied().filter(|value| value.is_finite()) {
        min = min.min(value);
        max = max.max(value);
    }
    (min.is_finite() && max.is_finite()).then_some((min, max))
}

pub(super) fn aggregate_values_for_operation(operation: &str, values: &[f64]) -> KvickResult<f64> {
    if operation == "count" {
        return Ok(values.len() as f64);
    }
    if values.is_empty() {
        return Ok(f64::NAN);
    }
    match operation {
        "sum" => Ok(values.iter().sum()),
        "mean" => Ok(values.iter().sum::<f64>() / values.len() as f64),
        "min" => Ok(values.iter().copied().fold(f64::INFINITY, f64::min)),
        "max" => Ok(values.iter().copied().fold(f64::NEG_INFINITY, f64::max)),
        _ => Err(KvickError::message(format!(
            "Unknown aggregate operation {operation}"
        ))),
    }
}

/// Reads rows that are close to each other without finding their chunk each time.
pub(super) struct NearbyValues<'a> {
    source: ValueSource<'a>,
    chunk: std::cell::Cell<(usize, &'a [f64])>,
}

enum ValueSource<'a> {
    Column(&'a StoredColumn),
    Values(&'a NumericValues),
}

impl<'a> NearbyValues<'a> {
    pub(super) fn new(column: &'a StoredColumn) -> Self {
        Self {
            source: ValueSource::Column(column),
            chunk: Default::default(),
        }
    }

    pub(super) fn of(values: &'a NumericValues) -> Self {
        Self {
            source: ValueSource::Values(values),
            chunk: Default::default(),
        }
    }

    #[inline(always)]
    pub(super) fn at(&self, index: usize) -> f64 {
        let (start, values) = self.chunk.get();
        match values.get(index.wrapping_sub(start)) {
            Some(value) => *value,
            None => self.move_to(index),
        }
    }

    /// The values of some rows, if they lie next to each other in memory.
    #[inline]
    pub(super) fn slice(&self, rows: Range<usize>) -> Option<&'a [f64]> {
        let part = || {
            let (start, values) = self.chunk.get();
            values.get(rows.start.wrapping_sub(start)..rows.end.wrapping_sub(start))
        };
        part().or_else(|| {
            self.move_to(rows.start);
            part()
        })
    }

    #[inline(never)]
    fn move_to(&self, index: usize) -> f64 {
        let chunk = match self.source {
            ValueSource::Column(StoredColumn::Packed { values, .. }) => values.dense_chunk(index),
            ValueSource::Column(StoredColumn::Numeric { values, .. }) => values.block(index),
            ValueSource::Values(values) => values.block(index),
            ValueSource::Column(StoredColumn::Range { .. }) => None,
        };
        if let Some(chunk) = chunk {
            self.chunk.set(chunk);
            return chunk.1[index - chunk.0];
        }
        match self.source {
            ValueSource::Column(column) => column.value_at(index),
            ValueSource::Values(_) => f64::NAN,
        }
    }
}

/// Reads a column in order, a part at a time, because finding one value takes a while in a
/// column of many chunks.
struct ColumnCursor<'a> {
    column: &'a StoredColumn,
    start: usize,
    part: Vec<f64>,
}

impl<'a> ColumnCursor<'a> {
    const PART: usize = 4096;

    fn new(column: &'a StoredColumn) -> Self {
        Self {
            column,
            start: 0,
            part: Vec::new(),
        }
    }

    #[inline]
    fn at(&mut self, index: usize) -> f64 {
        if let Some(value) = self.part.get(index.wrapping_sub(self.start)) {
            return *value;
        }
        self.move_to(index)
    }

    #[inline(never)]
    fn move_to(&mut self, index: usize) -> f64 {
        self.start = index - index % Self::PART;
        self.part.clear();
        let range = self.start..self.column.length().min(self.start + Self::PART);
        match self.column {
            StoredColumn::Numeric { values, .. } => {
                for slice in values.slices(range) {
                    self.part.extend_from_slice(slice);
                }
            }
            StoredColumn::Packed { values, .. } => values.read(range, &mut self.part),
            StoredColumn::Range { .. } => {
                self.part
                    .extend(range.map(|index| self.column.value_at(index)));
            }
        }
        self.part
            .get(index - self.start)
            .copied()
            .unwrap_or(f64::NAN)
    }
}

impl StoredColumn {
    pub(super) fn kind(&self) -> &'static str {
        match self {
            Self::Numeric { .. } | Self::Packed { .. } => "numeric",
            Self::Range { .. } => "range",
        }
    }

    pub(super) fn length(&self) -> usize {
        match self {
            Self::Numeric { values, .. } => values.len(),
            Self::Packed { values, .. } => values.length,
            Self::Range { length, .. } => *length,
        }
    }

    pub(super) fn revision(&self) -> u64 {
        match self {
            Self::Numeric { revision, .. }
            | Self::Packed { revision, .. }
            | Self::Range { revision, .. } => *revision,
        }
    }

    pub(super) fn value_at(&self, index: usize) -> f64 {
        match self {
            Self::Numeric { values, .. } => values.get(index).unwrap_or(f64::NAN),
            Self::Packed { values, .. } => values.value_at(index),
            Self::Range { start, step, .. } => *start + *step * index as f64,
        }
    }

    pub(super) fn x_index_range(
        &self,
        length: usize,
        x0: f64,
        x1: f64,
        increasing: bool,
        include_right_edge: bool,
    ) -> (usize, usize) {
        match self {
            Self::Numeric { .. } | Self::Packed { .. } => {
                let bound = |target, lower| self.sorted_bound(length, target, increasing, lower);
                let (start, end) = if increasing {
                    (bound(x0, true), bound(x1, !include_right_edge))
                } else {
                    (bound(x1, include_right_edge), bound(x0, false))
                };
                (start, end.max(start))
            }
            Self::Range { start, step, .. } => {
                if increasing {
                    let range_start = regular_column_lower_bound(*start, *step, length, x0);
                    let range_end = if include_right_edge {
                        regular_column_upper_bound(*start, *step, length, x1)
                    } else {
                        regular_column_lower_bound(*start, *step, length, x1)
                    };
                    (range_start, range_end.max(range_start))
                } else {
                    let range_start = if include_right_edge {
                        regular_column_lower_bound(*start, *step, length, x1)
                    } else {
                        regular_column_upper_bound(*start, *step, length, x1)
                    };
                    let range_end = regular_column_upper_bound(*start, *step, length, x0);
                    (range_start, range_end.max(range_start))
                }
            }
        }
    }

    pub(super) fn sorted_bound(
        &self,
        length: usize,
        target: f64,
        increasing: bool,
        lower: bool,
    ) -> usize {
        let mut lo = 0;
        let mut hi = length.min(self.length());
        while lo < hi {
            let mid = lo + (hi - lo) / 2;
            let value = self.value_at(mid);
            let before = if increasing {
                value < target || (!lower && value <= target)
            } else {
                value > target || (!lower && value >= target)
            };
            if before {
                lo = mid + 1;
            } else {
                hi = mid;
            }
        }
        lo
    }

    pub(super) fn nearest_x_indexes(
        &self,
        length: usize,
        target: f64,
        increasing: bool,
    ) -> Option<Vec<usize>> {
        if length == 0 || !target.is_finite() {
            return None;
        }
        let boundary = match self {
            Self::Numeric { .. } | Self::Packed { .. } => {
                if length.min(self.length()) == 0 {
                    return None;
                }
                self.sorted_bound(length, target, increasing, true)
            }
            Self::Range { start, step, .. } => {
                regular_column_lower_bound(*start, *step, length, target)
            }
        };
        let mut indexes = Vec::with_capacity(4);
        push_unique_index(&mut indexes, boundary.saturating_sub(1), length);
        push_unique_index(&mut indexes, boundary, length);
        push_unique_index(&mut indexes, boundary.saturating_add(1), length);
        (!indexes.is_empty()).then_some(indexes)
    }
}

pub(super) fn push_unique_index(indexes: &mut Vec<usize>, index: usize, length: usize) {
    if index >= length || indexes.contains(&index) {
        return;
    }
    indexes.push(index);
}

pub(super) fn regular_column_lower_bound(start: f64, step: f64, len: usize, target: f64) -> usize {
    regular_column_bound(start, step, len, target, true)
}

pub(super) fn regular_column_upper_bound(start: f64, step: f64, len: usize, target: f64) -> usize {
    regular_column_bound(start, step, len, target, false)
}

pub(super) fn regular_column_bound(
    start: f64,
    step: f64,
    len: usize,
    target: f64,
    lower: bool,
) -> usize {
    let mut lo = 0usize;
    let mut hi = len;
    while lo < hi {
        let mid = lo + (hi - lo) / 2;
        let value = start + step * mid as f64;
        let before = if step >= 0.0 {
            value < target || (!lower && value <= target)
        } else {
            value > target || (!lower && value >= target)
        };
        if before {
            lo = mid + 1;
        } else {
            hi = mid;
        }
    }
    lo
}

pub(super) fn column_handle_value(handle: DataColumnHandle) -> Result<JsValue, JsValue> {
    serde_wasm_bindgen::to_value(&handle).map_err(js_error)
}

pub(super) fn validate_field_id(field_id: &str) -> Result<(), JsValue> {
    if field_id.is_empty() {
        return Err(JsValue::from_str("Column field ID must not be empty"));
    }
    Ok(())
}

#[derive(Debug)]
pub(super) enum NumericError {
    MemoryFull,
    Other(JsValue),
}

impl NumericError {
    fn of(field_id: &str, error: AppendError) -> Self {
        match error {
            AppendError::MemoryFull => Self::MemoryFull,
            AppendError::Infinite => Self::Other(JsValue::from_str(&format!(
                "Column {field_id} contains infinite values"
            ))),
        }
    }
}

impl From<NumericError> for JsValue {
    fn from(error: NumericError) -> Self {
        match error {
            NumericError::MemoryFull => JsValue::from_str(MEMORY_FULL),
            NumericError::Other(error) => error,
        }
    }
}

pub(super) fn validate_range_column(
    field_id: &str,
    start: f64,
    step: f64,
    length: usize,
) -> Result<(), JsValue> {
    if length == 0 {
        return Err(JsValue::from_str(&format!(
            "Column {field_id} range length must be at least 1"
        )));
    }
    if !start.is_finite() || !step.is_finite() {
        return Err(JsValue::from_str(&format!(
            "Column {field_id} range start and step must be finite"
        )));
    }
    let end = start + step * length.saturating_sub(1) as f64;
    if !end.is_finite() {
        return Err(JsValue::from_str(&format!(
            "Column {field_id} range end is not finite"
        )));
    }
    Ok(())
}

pub(super) fn set_panic_hook() {
    #[cfg(feature = "console_error_panic_hook")]
    console_error_panic_hook::set_once();
}

pub(super) fn js_error(error: impl std::fmt::Display) -> JsValue {
    JsValue::from_str(&error.to_string())
}

#[cfg(test)]
impl DataStore {
    pub(super) fn register_numeric(
        &mut self,
        field_id: String,
        values: Vec<f64>,
    ) -> Result<DataColumnHandle, NumericError> {
        self.write_numeric(&field_id, values.len(), copy_slice(&values))
    }

    pub(super) fn append_numeric(
        &mut self,
        field_id: String,
        values: Vec<f64>,
    ) -> Result<DataColumnHandle, NumericError> {
        self.extend_numeric(&field_id, values.len(), copy_slice(&values))
    }
}
