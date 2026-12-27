//! Which samples of a sorted column lie in which column of pixels.
use super::*;
use std::sync::Mutex;

/// Columns of pixels from left to right or the other way, each with its samples.
pub(super) type PixelColumns = Vec<(i64, Range<usize>)>;

/// The pixel columns that were found last. The lines of a chart often share their x column, and
/// then each of them needs the same ones.
#[derive(Debug, Default)]
pub(super) struct LastPixelColumns(Mutex<Option<(ColumnsOf, Arc<PixelColumns>)>>);

/// What pixel columns depend on, apart from the data of the layout that they belong to.
#[derive(Debug, PartialEq)]
struct ColumnsOf {
    field: String,
    scale: NativePreparedScale,
    device_pixel_ratio: f64,
    visible: Range<usize>,
}

/// The copy of a layout is there to be changed.
impl Clone for LastPixelColumns {
    fn clone(&self) -> Self {
        Self::default()
    }
}

impl NativePreparedLayout {
    /// The visible samples of a series by the columns of pixels that they lie in. Nothing if a
    /// sample has no place.
    pub(super) fn pixel_columns(
        &self,
        series: &NativePreparedSeries,
        scale: &NativePreparedScale,
        increasing: bool,
        device_pixel_ratio: f64,
        visible: Range<usize>,
    ) -> Option<Arc<PixelColumns>> {
        let of = ColumnsOf {
            field: series.x_field_id.clone(),
            scale: scale.clone(),
            device_pixel_ratio,
            visible: visible.clone(),
        };
        let mut last = self
            .last_pixel_columns
            .0
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
        if let Some((known, columns)) = last.as_ref()
            && *known == of
        {
            return Some(columns.clone());
        }
        let x_values = NearbyValues::new(&series.x_column);
        let columns = Arc::new(native_pixel_columns(
            |index| x_values.at(index),
            scale,
            increasing,
            0.0,
            device_pixel_ratio,
            visible,
            line_envelope::ENVELOPE_BASE_BLOCK,
        )?);
        *last = Some((of, columns.clone()));
        Some(columns)
    }
}

/// The samples in each column of pixels, for sorted `values`. The samples can be gaps, so only
/// these values count. A mark can lie `offset` beside its sample. An index answers for whole
/// blocks of so many samples without reading any. A border between columns of many samples moves
/// to one of those, by at most an eighth of a pixel.
pub(super) fn native_pixel_columns(
    values: impl Fn(usize) -> f64,
    x_scale: &NativePreparedScale,
    increasing: bool,
    offset: f64,
    device_pixel_ratio: f64,
    visible: Range<usize>,
    block: usize,
) -> Option<PixelColumns> {
    if visible.is_empty() {
        return Some(Vec::new());
    }
    let positions = scale::ScalePositions::new(x_scale);
    let column_at = |index: usize| {
        let position = positions.at(values(index)) + offset;
        position
            .is_finite()
            .then(|| native_device_pixel_column(position, device_pixel_ratio))
    };
    let mut column = column_at(visible.start)?;
    let last_column = column_at(visible.end - 1)?;
    let step = if last_column >= column { 1 } else { -1 };
    let mut columns: PixelColumns = Vec::with_capacity(last_column.abs_diff(column) as usize + 1);
    let mut start = visible.start;
    // Most columns have about as many samples as the one before.
    let mut usual = 0;
    while column != last_column {
        let edge = inverse_interpolate_scale_position(
            (column + i64::from(step > 0)) as f64 / device_pixel_ratio - offset,
            x_scale,
        );
        let before = |index: usize| {
            let value = values(index);
            if increasing {
                value < edge
            } else {
                value >= edge
            }
        };
        let end = native_mark_rows::gallop_from(start..visible.end, start + usual, before);
        if start < end {
            columns.push((column, start..end));
        }
        usual = end - start;
        start = end;
        column += step;
    }
    if start < visible.end {
        columns.push((last_column, start..visible.end));
    }
    for index in 1..columns.len() {
        let [(before, samples), (after, further)] = &mut columns[index - 1..=index] else {
            break;
        };
        let least = samples.len().min(further.len());
        if before.abs_diff(*after) == 1 && least >= block * 4 {
            // Of larger blocks a query reads fewer. They still are a small part of a pixel.
            let block = block << (least / (block * 4)).max(1).ilog2();
            let border = (further.start + block / 2) / block * block;
            samples.end = border;
            further.start = border;
        }
    }
    Some(columns)
}
