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

    pub(super) fn into_extent(self, axis_id: &str) -> Option<NativeAxisExtent> {
        (self.min.is_finite() && self.max.is_finite() && self.min <= self.max).then(|| {
            let domain = if self.min == self.max {
                widened_constant_domain(self.min)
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

/// Gives equal values a usable domain. One unit is lost to rounding from 2^53, so large values
/// widen by a share of their own size instead.
fn widened_constant_domain(value: f64) -> [f64; 2] {
    let span = native_minimum_interaction_domain_span([value, value]).max(1.0);
    if (value + span).is_finite() {
        [value, value + span]
    } else {
        [value - span, value]
    }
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
    if handle.length != field.length {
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
    pub(super) fn append_point(&mut self, x: f64, index: usize) {
        let block_start = (index / NATIVE_X_PICK_INDEX_BLOCK) * NATIVE_X_PICK_INDEX_BLOCK;
        if let Some(block) = self
            .blocks
            .last_mut()
            .filter(|block| block.start == block_start)
        {
            block.include(x);
        } else {
            self.blocks.push(NativeXPickIndexBlock::new(block_start, x));
        }
    }

    pub(super) fn visit_overlapping_blocks(
        &self,
        domain: [f64; 2],
        length: usize,
        mut visit: impl FnMut(std::ops::Range<usize>),
    ) -> bool {
        let x0 = domain[0].min(domain[1]);
        let x1 = domain[0].max(domain[1]);
        if !x0.is_finite() || !x1.is_finite() {
            return false;
        }

        let mut visited = false;
        for block in &self.blocks {
            let end = block.end.min(length);
            if block.start >= end {
                continue;
            }
            if block.min <= x1 && block.max >= x0 {
                visited = true;
                visit(block.start..end);
            }
        }
        visited
    }
}

impl NativeXPickIndexBlock {
    pub(super) fn new(block_start: usize, x: f64) -> Self {
        Self {
            start: block_start,
            end: block_start + NATIVE_X_PICK_INDEX_BLOCK,
            min: x,
            max: x,
        }
    }

    pub(super) fn include(&mut self, x: f64) {
        self.min = self.min.min(x);
        self.max = self.max.max(x);
    }
}

impl NativeXPickIndexBuilder {
    pub(super) fn new() -> Self {
        Self {
            blocks: Vec::new(),
            current: None,
        }
    }

    pub(super) fn push(&mut self, x: f64, index: usize) {
        let block_start = (index / NATIVE_X_PICK_INDEX_BLOCK) * NATIVE_X_PICK_INDEX_BLOCK;
        if self
            .current
            .as_ref()
            .is_none_or(|block| block.start != block_start)
        {
            self.flush();
            self.current = Some(NativeXPickIndexBlock::new(block_start, x));
            return;
        }

        self.current
            .as_mut()
            .expect("current x pick block exists")
            .include(x);
    }

    pub(super) fn finish(mut self) -> Option<NativeXPickIndex> {
        self.flush();
        (!self.blocks.is_empty()).then_some(NativeXPickIndex {
            blocks: self.blocks,
        })
    }

    pub(super) fn flush(&mut self) {
        let Some(block) = self.current.take() else {
            return;
        };
        self.blocks.push(block);
    }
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
    finite_runs: Vec<std::ops::Range<usize>>,
    finite_run_start: Option<usize>,
}

impl NativeSeriesScan {
    const CHUNK: usize = 4096;

    /// Takes a chunk per call, out of line: V8 replaces its baseline WASM code
    /// between calls, so one call for a whole series would never be optimized.
    #[inline(never)]
    fn extend(&mut self, x: &StoredColumn, y: &StoredColumn, samples: std::ops::Range<usize>) {
        for index in samples {
            let x = x.value_at(index);
            let y = y.value_at(index);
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
            if x.is_finite() && y.is_finite() {
                self.bounds.include_point(x, y);
                if self.finite_run_start.is_none() {
                    self.finite_run_start = Some(index);
                }
            } else {
                self.all_points_finite = false;
                if let Some(start) = self.finite_run_start.take() {
                    self.finite_runs.push(start..index);
                }
            }
            if let Some(envelope) = &mut self.line_envelope {
                envelope.push(y, index);
            }
        }
    }
}

impl DataStore {
    pub(super) fn remove(&mut self, field_id: &str) -> bool {
        self.changes.remove(field_id);
        self.provenance.remove(field_id);
        self.columns.remove(field_id).is_some()
    }

    pub(super) fn register_numeric(
        &mut self,
        field_id: String,
        values: Vec<f64>,
    ) -> Result<DataColumnHandle, JsValue> {
        validate_field_id(&field_id)?;
        validate_numeric_values(&field_id, &values)?;
        self.provenance.remove(&field_id);
        self.columns.insert(
            field_id.clone(),
            StoredColumn::Numeric {
                values: Arc::new(values),
                revision: 1,
            },
        );
        self.changes
            .insert(field_id.clone(), StoredColumnChange::Replace);
        Ok(self
            .column_handle(&field_id)
            .expect("registered numeric column should have a handle"))
    }

    pub(super) fn replace_numeric(
        &mut self,
        field_id: String,
        values: Vec<f64>,
    ) -> Result<DataColumnHandle, JsValue> {
        validate_field_id(&field_id)?;
        validate_numeric_values(&field_id, &values)?;
        self.provenance.remove(&field_id);
        let revision = self
            .columns
            .get(&field_id)
            .map(|column| column.revision().wrapping_add(1))
            .unwrap_or(1);
        self.columns.insert(
            field_id.clone(),
            StoredColumn::Numeric {
                values: Arc::new(values),
                revision,
            },
        );
        self.changes
            .insert(field_id.clone(), StoredColumnChange::Replace);
        Ok(self
            .column_handle(&field_id)
            .expect("replaced numeric column should have a handle"))
    }

    pub(super) fn append_numeric(
        &mut self,
        field_id: String,
        values: Vec<f64>,
    ) -> Result<DataColumnHandle, JsValue> {
        validate_field_id(&field_id)?;
        validate_numeric_values(&field_id, &values)?;
        let (base_revision, base_length) = {
            let Some(StoredColumn::Numeric {
                values: current,
                revision,
            }) = self.columns.get_mut(&field_id)
            else {
                return Err(JsValue::from_str(&format!(
                    "Column {field_id} must be registered as numeric before append"
                )));
            };
            let base_revision = *revision;
            let base_length = current.len();
            let current = Arc::make_mut(current);
            current.reserve_exact(values.len());
            current.extend(values);
            *revision = (*revision).wrapping_add(1);
            (base_revision, base_length)
        };
        self.record_append(&field_id, base_revision, base_length);
        Ok(self
            .column_handle(&field_id)
            .expect("appended numeric column should have a handle"))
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
        for field_id in self.columns.keys() {
            self.changes
                .insert(field_id.clone(), StoredColumnChange::Clean);
        }
    }

    pub(super) fn was_appended_since(&self, field_id: &str, revision: u64, length: usize) -> bool {
        matches!(
            self.changes.get(field_id),
            Some(StoredColumnChange::Append {
                base_revision,
                base_length,
            }) if *base_revision == revision && *base_length == length
        )
    }

    pub(super) fn series_data_meta(
        &self,
        x_field_id: &str,
        y_field_id: &str,
        length: usize,
        mark: MarkKind,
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
            line_envelope: (mark == MarkKind::Line).then(ChunkedMinMaxBuilder::new),
            finite_runs: Vec::new(),
            finite_run_start: None,
        };
        for start in (0..length).step_by(NativeSeriesScan::CHUNK) {
            scan.extend(x, y, start..length.min(start + NativeSeriesScan::CHUNK));
        }
        let NativeSeriesScan {
            bounds,
            all_x_finite,
            all_points_finite,
            x_is_monotonic,
            x_direction,
            line_envelope,
            mut finite_runs,
            finite_run_start,
            ..
        } = scan;
        if let Some(start) = finite_run_start {
            finite_runs.push(start..length);
        }

        let x_direction = (all_x_finite && x_is_monotonic).then_some(x_direction);
        let x_pick_index = (!matches!(x_direction, Some(1) | Some(-1)))
            .then(|| {
                let mut index_builder = NativeXPickIndexBuilder::new();
                for index in 0..length {
                    let xv = x.value_at(index);
                    if xv.is_finite() && y.value_at(index).is_finite() {
                        index_builder.push(xv, index);
                    }
                }
                index_builder.finish()
            })
            .flatten()
            .map(Arc::new);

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
            finite_runs: (mark == MarkKind::Line && !all_points_finite)
                .then(|| Arc::new(finite_runs)),
        })
    }

    pub(super) fn series_data_meta_appended(
        &self,
        previous: &NativePreparedSeries,
        length: usize,
        mark: MarkKind,
    ) -> KvickResult<NativeSeriesDataMeta> {
        let x = self.columns.get(&previous.x_field_id).ok_or_else(|| {
            KvickError::message(format!("Column {} is not registered", previous.x_field_id))
        })?;
        let y = self.columns.get(&previous.y_field_id).ok_or_else(|| {
            KvickError::message(format!("Column {} is not registered", previous.y_field_id))
        })?;
        let length = length.min(x.length()).min(y.length());
        if previous.finite_runs.is_some() {
            return self.series_data_meta(&previous.x_field_id, &previous.y_field_id, length, mark);
        }
        let start = previous.length.min(length);
        let mut bounds = previous.data_bounds.unwrap_or_else(DataBounds::empty);
        let mut direction = previous.x_direction;
        let mut previous_x = start.checked_sub(1).map(|index| x.value_at(index));
        let mut x_pick_index = previous
            .x_pick_index
            .as_deref()
            .cloned()
            .unwrap_or(NativeXPickIndex { blocks: Vec::new() });

        for index in start..length {
            let x_value = x.value_at(index);
            let y_value = y.value_at(index);
            if !x_value.is_finite() || !y_value.is_finite() {
                return self.series_data_meta(
                    &previous.x_field_id,
                    &previous.y_field_id,
                    length,
                    mark,
                );
            }
            bounds.include_point(x_value, y_value);
            if let Some(current_direction) = direction.as_mut()
                && let Some(previous_x) = previous_x
            {
                let delta = x_value - previous_x;
                if delta.abs() > f64::EPSILON {
                    let next_direction = if delta > 0.0 { 1 } else { -1 };
                    if *current_direction == 0 {
                        *current_direction = next_direction;
                    } else if *current_direction != next_direction {
                        return self.series_data_meta(
                            &previous.x_field_id,
                            &previous.y_field_id,
                            length,
                            mark,
                        );
                    }
                }
            }
            previous_x = Some(x_value);
            if direction.is_none() || matches!(direction, Some(0)) {
                x_pick_index.append_point(x_value, index);
            }
        }

        let x_pick_index =
            (!matches!(direction, Some(1) | Some(-1))).then_some(Arc::new(x_pick_index));
        let line_envelope = if mark == MarkKind::Line && direction.is_some() {
            match (
                &previous.line_envelope,
                self.numeric_values(&previous.y_field_id),
            ) {
                (Some(envelope), Some(values)) => {
                    Some(Arc::new(envelope.appended(values, start, length)))
                }
                _ => {
                    return self.series_data_meta(
                        &previous.x_field_id,
                        &previous.y_field_id,
                        length,
                        mark,
                    );
                }
            }
        } else {
            None
        };

        Ok(NativeSeriesDataMeta {
            bounds: bounds.is_valid().then_some(bounds),
            x_direction: direction,
            x_pick_index,
            line_envelope,
            finite_runs: None,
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
            StoredColumn::Numeric { values, .. } => values.as_ref().clone(),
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

    pub(super) fn include_y_field_bounds(
        &self,
        bounds: &mut DataBounds,
        x_field_id: &str,
        y_field_id: &str,
        length: usize,
    ) -> KvickResult<()> {
        let x = self
            .columns
            .get(x_field_id)
            .ok_or_else(|| KvickError::message(format!("Column {x_field_id} is not registered")))?;
        let y = self
            .columns
            .get(y_field_id)
            .ok_or_else(|| KvickError::message(format!("Column {y_field_id} is not registered")))?;
        for index in 0..length.min(x.length()).min(y.length()) {
            let x_value = x.value_at(index);
            let y_value = y.value_at(index);
            if x_value.is_finite() && y_value.is_finite() {
                bounds.include_point(x_value, y_value);
            }
        }
        Ok(())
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

    pub(super) fn numeric_values(&self, field_id: &str) -> Option<&[f64]> {
        match self.columns.get(field_id)? {
            StoredColumn::Numeric { values, .. } => Some(values.as_slice()),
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
            *candidate = match operation {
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

impl StoredColumn {
    #[expect(dead_code, reason = "Retained optional contiguous-column accessor")]
    pub(super) fn numeric_values(&self) -> Option<&[f64]> {
        match self {
            Self::Numeric { values, .. } => Some(values.as_slice()),
            Self::Range { .. } | Self::Packed { .. } => None,
        }
    }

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
            Self::Numeric { values, .. } => values.get(index).copied().unwrap_or(f64::NAN),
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
            Self::Numeric { values, .. } => {
                let values = &values[..length.min(values.len())];
                if increasing {
                    let start = lower_bound_ascending(values, x0);
                    let end = if include_right_edge {
                        upper_bound_ascending(values, x1)
                    } else {
                        lower_bound_ascending(values, x1)
                    };
                    (start, end.max(start))
                } else {
                    let start = if include_right_edge {
                        lower_bound_descending(values, x1)
                    } else {
                        upper_bound_descending(values, x1)
                    };
                    let end = upper_bound_descending(values, x0);
                    (start, end.max(start))
                }
            }
            Self::Packed { .. } => {
                let bound = |target, lower| self.packed_bound(length, target, increasing, lower);
                if increasing {
                    (bound(x0, true), bound(x1, !include_right_edge))
                } else {
                    (bound(x1, include_right_edge), bound(x0, false))
                }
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

    fn packed_bound(&self, length: usize, target: f64, increasing: bool, lower: bool) -> usize {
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
            Self::Numeric { values, .. } => {
                let values = &values[..length.min(values.len())];
                if values.is_empty() {
                    return None;
                }
                if increasing {
                    lower_bound_ascending(values, target)
                } else {
                    lower_bound_descending(values, target)
                }
            }
            Self::Packed { .. } => self.packed_bound(length, target, increasing, true),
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

pub(super) fn validate_numeric_values(field_id: &str, values: &[f64]) -> Result<(), JsValue> {
    if values.iter().any(|value| value.is_infinite()) {
        return Err(JsValue::from_str(&format!(
            "Column {field_id} contains infinite values"
        )));
    }
    Ok(())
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
