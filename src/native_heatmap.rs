//! Regular heatmap lanes retain the authoritative columns, not expanded cell rows.
use super::*;

pub(super) fn only_grids(layout: &NativePreparedLayout) -> bool {
    !layout.series.is_empty()
        && layout.series.iter().all(|series| {
            native_marks::native_mark_series(layout, series).is_some_and(|data| data.grid.is_some())
        })
}

/// The colors of a heatmap from its lowest to its highest value, or by their index.
pub(super) fn cell_colors(data: &native_marks::NativeMarkSeriesData) -> &[Color] {
    if data.options.color_field.is_some() {
        return &data.options.colors;
    }
    scale_colors(data.options.color_scale.as_ref())
}

/// The colors of a scale from its lowest to its highest value.
pub(super) fn scale_colors(scale: Option<&native_marks::NativeColorScale>) -> &[Color] {
    scale
        .map(|scale| scale.colors.as_slice())
        .filter(|colors| !colors.is_empty())
        .unwrap_or(&[[0.94, 0.97, 1.0, 1.0], [0.04, 0.2, 0.6, 1.0]])
}

/// The cells of a heatmap that has no regular lanes, if they can stay on the GPU.
pub(super) fn cells<'a>(
    layout: &'a NativePreparedLayout,
    series: &NativePreparedSeries,
) -> Option<(
    &'a native_marks::NativeMarkSeriesData,
    &'a native_mark_rows::MarkColumns,
)> {
    if series.mark != MarkKind::Heatmap {
        return None;
    }
    let data = native_marks::native_mark_series(layout, series)?;
    let columns = data.columns.as_ref()?;
    // A cell has the same size everywhere only where a scale is linear.
    let linear = |scale: usize| {
        matches!(
            layout.scales[scale].scale.kind,
            NativeScaleType::Linear | NativeScaleType::Time
        )
    };
    let fits = (1..=crate::geometry::CELL_COLORS).contains(&cell_colors(data).len());
    (fits && linear(series.x_scale_index) && linear(series.y_scale_index))
        .then_some((data, columns))
}

#[derive(Clone, Debug)]
pub(crate) struct HeatmapGrid {
    pub(crate) values: StoredColumn,
    pub(crate) length: usize,
    pub(crate) start: f64,
    pub(crate) step: f64,
    pub(crate) y: f64,
    pub(crate) width: f64,
    pub(crate) height: f64,
    pub(crate) domain: [f64; 2],
    pub(crate) colors: Vec<Color>,
    pub(crate) valid_count: usize,
    /// The mean. Where cells are smaller than pixels, the one farthest from it is drawn.
    pub(crate) typical: f64,
}

impl HeatmapGrid {
    pub(super) fn prepare(
        source: &NativeRenderSeries,
        options: &native_marks::NativeMarkOptions,
        input: &NativeRenderInput,
        store: &DataStore,
    ) -> KvickResult<Option<(Arc<Self>, Option<DataBounds>)>> {
        if source.mark != MarkKind::Heatmap || source.length == 0 || options.color_field.is_some() {
            return Ok(None);
        }
        // Preserve the established draw order in mixed-mark panes.
        if input.series.iter().any(|other| {
            other.visible && other.pane == source.pane && other.mark != MarkKind::Heatmap
        }) {
            return Ok(None);
        }
        let StoredColumn::Range { start, step, .. } = store.columns[&source.x] else {
            return Ok(None);
        };
        let width = options.cell_width.unwrap_or(1.0);
        let height = options.cell_height.unwrap_or(1.0);
        // Nonoverlapping regular cells have an exact inverse in the fragment
        // shader. Arbitrary positions/overlaps keep the indexed rectangle path.
        if !step.is_finite() || step == 0.0 || width > step.abs() {
            return Ok(None);
        }
        let last_x = start + step * (source.length - 1) as f64;
        let largest = start.abs().max(last_x.abs());
        if source.length > 1 && step.abs() < largest.next_up() - largest {
            return Ok(None);
        }
        if input
            .axes
            .iter()
            .filter(|axis| axis.id == source.x_axis || axis.id == source.y_axis)
            .any(|axis| {
                axis.scale.clamp
                    || !matches!(
                        axis.scale.kind,
                        NativeScaleType::Linear | NativeScaleType::Time
                    )
            })
        {
            return Ok(None);
        }
        let y_column = &store.columns[&source.y];
        let y = y_column.value_at(0);
        let constant_y = match y_column {
            StoredColumn::Range { step, .. } => *step == 0.0,
            StoredColumn::Numeric { values, .. } => values.iter().all(|value| value == y),
            _ => false,
        };
        if !constant_y || !y.is_finite() {
            return Ok(None);
        }
        for (field, first, last) in [
            (
                &source.x_axis,
                start,
                start + step * (source.length - 1) as f64,
            ),
            (&source.y_axis, y, y),
        ] {
            if let Some(count) = input
                .axes
                .iter()
                .find(|axis| &axis.id == field)
                .and_then(|axis| axis.category_count)
                && (first.fract() != 0.0
                    || last.fract() != 0.0
                    || first.min(last) < 0.0
                    || first.max(last) >= count as f64
                    || (field == &source.x_axis && step.fract() != 0.0))
            {
                return Err(KvickError::message(format!(
                    "Category code outside dictionary in {}",
                    source.id
                )));
            }
        }
        let values = store.columns[options.value.as_ref().unwrap()].clone();
        let mut domain = [f64::INFINITY, f64::NEG_INFINITY];
        let mut first = usize::MAX;
        let mut last = 0;
        let mut valid_count = 0;
        let mut typical = 0.0;
        values.visit_present(0..source.length, |index, value| {
            if value.is_finite() {
                domain[0] = domain[0].min(value);
                domain[1] = domain[1].max(value);
                first = first.min(index);
                last = last.max(index);
                valid_count += 1;
                typical += (value - typical) / valid_count as f64;
            }
        });
        let bounds = (valid_count > 0).then(|| {
            let a = start + step * first as f64;
            let b = start + step * last as f64;
            DataBounds {
                x_min: a.min(b) - width * 0.5,
                x_max: a.max(b) + width * 0.5,
                y_min: y - height * 0.5,
                y_max: y + height * 0.5,
            }
        });
        let scale = options.color_scale.as_ref();
        domain = scale.and_then(|scale| scale.domain).unwrap_or(domain);
        let colors = scale_colors(scale).to_vec();
        // The uniform palette is bounded; longer user palettes retain the
        // existing generic path rather than silently truncating their colors.
        if colors.len() > crate::geometry::GRID_COLORS {
            return Ok(None);
        }
        Ok(Some((
            Arc::new(Self {
                values,
                length: source.length,
                start,
                step,
                y,
                width,
                height,
                domain,
                colors,
                valid_count,
                typical,
            }),
            bounds,
        )))
    }

    pub(super) fn row(&self, index: usize) -> Option<native_marks::NativeMarkRow> {
        if index >= self.length {
            return None;
        }
        let value = self.values.value_at(index);
        if !value.is_finite() {
            return None;
        }
        let x = self.start + self.step * index as f64;
        Some(native_marks::NativeMarkRow {
            index,
            x,
            y: self.y,
            rect: [
                x - self.width * 0.5,
                self.y - self.height * 0.5,
                x + self.width * 0.5,
                self.y + self.height * 0.5,
            ],
            values: [value, 0.0, 0.0, 0.0, 0.0],
        })
    }
}

impl StoredColumn {
    fn nearest_present(&self, range: Range<usize>, at: f64) -> Option<usize> {
        if range.start >= range.end {
            return None;
        }
        let split = (at.floor() + 1.0)
            .max(range.start as f64)
            .min(range.end as f64) as usize;
        let left = range.start..split;
        let right = split..range.end;
        let first = |range: Range<usize>, forward: bool| match self {
            Self::Packed { values, .. } => values.first_present(range, forward),
            _ => {
                let mut indices: Box<dyn Iterator<Item = usize>> = if forward {
                    Box::new(range)
                } else {
                    Box::new(range.rev())
                };
                indices.find(|index| self.value_at(*index).is_finite())
            }
        };
        match (first(left, false), first(right, true)) {
            (Some(a), Some(b)) => Some(if (a as f64 - at).abs() <= (b as f64 - at).abs() {
                a
            } else {
                b
            }),
            (a, b) => a.or(b),
        }
    }
    pub(crate) fn visit_present(&self, range: Range<usize>, mut visit: impl FnMut(usize, f64)) {
        let end = range.end.min(self.length());
        if range.start >= end {
            return;
        }
        match self {
            Self::Numeric { values, .. } => {
                let present = values.slices(range.start..end).flatten();
                for (index, value) in (range.start..).zip(present) {
                    visit(index, *value);
                }
            }
            Self::Packed { values, .. } => values.visit_present(range.start.min(end)..end, visit),
            Self::Range { start, step, .. } => {
                for index in range.start..end {
                    visit(index, start + step * index as f64);
                }
            }
        }
    }
}

pub(super) fn scene(
    layout: &NativePreparedLayout,
    pane: &NativePreparedPane,
    series: &NativePreparedSeries,
    metrics: RenderMetrics,
) -> Option<crate::geometry::HeatmapScene> {
    let data = native_marks::native_mark_series(layout, series)?;
    let grid = data.grid.clone()?;
    let xs = &layout.scales[series.x_scale_index];
    let ys = &layout.scales[series.y_scale_index];
    let direction = if xs.scale.reverse { -1.0 } else { 1.0 };
    let view = crate::geometry::HeatmapView {
        rect: pane.rect,
        index_at_left: (inverse_interpolate_scale_position(pane.rect[0], xs) - grid.start)
            / grid.step,
        index_per_pixel: direction * (xs.domain[1] - xs.domain[0])
            / (xs.range[1] - xs.range[0])
            / grid.step,
        y: [
            interpolate_scale_position(grid.y - grid.height * 0.5, ys),
            interpolate_scale_position(grid.y + grid.height * 0.5, ys),
        ],
    };
    Some(crate::geometry::HeatmapScene {
        pane_id: pane.pane_id.clone(),
        series_id: series.series_id.clone(),
        grid,
        opacity: series.opacity.unwrap_or(1.0),
        dim: 1.0,
        gap: data.options.cell_gap.unwrap_or(0.0) * metrics.device_pixel_ratio,
        view,
    })
}

pub(super) fn pick_grid(
    layout: &NativePreparedLayout,
    series: &NativePreparedSeries,
    data: &native_marks::NativeMarkSeriesData,
    grid: &HeatmapGrid,
    x: f64,
    y: f64,
    tolerance: f64,
) -> Option<NativePickCandidate> {
    let xs = &layout.scales[series.x_scale_index];
    let ys = &layout.scales[series.y_scale_index];
    let top = interpolate_scale_position(grid.y - grid.height * 0.5, ys);
    let bottom = interpolate_scale_position(grid.y + grid.height * 0.5, ys);
    let dy = native_distance_to_rect(x, y, x, x, top.min(bottom), top.max(bottom));
    if dy > tolerance {
        return None;
    }
    let at = (inverse_interpolate_scale_position(x, xs) - grid.start) / grid.step;
    let radius = ((inverse_interpolate_scale_position(x + tolerance, xs)
        - inverse_interpolate_scale_position(x, xs))
        / grid.step)
        .abs()
        + grid.width / grid.step.abs() * 0.5;
    let start = (at - radius).ceil().max(0.0) as usize;
    let end = ((at + radius).floor().max(-1.0) + 1.0).max(0.0) as usize;
    let best = grid
        .values
        .nearest_present(start.min(grid.length)..end.min(grid.length), at)?;
    let row = grid.row(best)?;
    let left = interpolate_scale_position(row.rect[0], xs);
    let right = interpolate_scale_position(row.rect[2], xs);
    let best_distance = native_distance_to_rect(
        x,
        y,
        left.min(right),
        left.max(right),
        top.min(bottom),
        top.max(bottom),
    );
    if best_distance > tolerance {
        return None;
    }
    Some(native_marks::native_extended_point(
        layout,
        series,
        data,
        &row,
        best_distance,
    ))
}
