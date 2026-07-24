//! Pointer picking and keyboard navigation over prepared native layout.

use super::*;

#[derive(Clone, Debug)]
pub(super) struct NativePickCandidate {
    pub(super) item: NativePickItem,
    pub(super) canvas_x: f64,
    pub(super) canvas_y: f64,
}

pub(super) enum NativeNearestCandidateSearch {
    Hit(Box<NativePickCandidate>),
    Miss,
    Unsupported,
}

pub(super) enum NativeXCandidateSearch {
    Hit(Box<NativePickCandidate>),
    Miss,
    Unsupported,
}

#[cfg(test)]
impl NativeNearestCandidateSearch {
    pub(super) fn candidate(self) -> Option<NativePickCandidate> {
        match self {
            Self::Hit(candidate) => Some(*candidate),
            Self::Miss | Self::Unsupported => None,
        }
    }
}

#[cfg(test)]
impl NativeXCandidateSearch {
    pub(super) fn candidate(self) -> Option<NativePickCandidate> {
        match self {
            Self::Hit(candidate) => Some(*candidate),
            Self::Miss | Self::Unsupported => None,
        }
    }
}

#[derive(Clone, Copy)]
pub(super) struct NativeSegmentPickPoint {
    index: usize,
    x: f64,
    y: f64,
    canvas_x: f64,
    canvas_y: f64,
}

pub(super) fn native_pick(
    layout: &NativePreparedLayout,
    data_store: &DataStore,
    canvas_x: f64,
    canvas_y: f64,
    options: NativePickOptions,
) -> NativePickResult {
    let Some(hovered_pane) = layout
        .panes
        .iter()
        .find(|pane| rect_contains_point(pane.rect, canvas_x, canvas_y))
    else {
        return NativePickResult::inactive();
    };
    let Some(hovered_x_scale) = native_scale_for_dimension(layout, &hovered_pane.pane_id, "x")
    else {
        return NativePickResult::inactive();
    };

    let tolerance_px = if options.tolerance_px.is_finite() && options.tolerance_px >= 0.0 {
        options.tolerance_px
    } else {
        default_native_pick_tolerance_px()
    };
    if options.mode == "nearest" {
        return native_pick_nearest_mode(
            layout,
            data_store,
            hovered_pane,
            hovered_x_scale,
            canvas_x,
            canvas_y,
            tolerance_px,
        );
    }
    native_pick_x_mode(
        layout,
        data_store,
        hovered_pane,
        hovered_x_scale,
        canvas_x,
        canvas_y,
        tolerance_px,
        options.scope == "axis",
    )
}

pub(super) fn native_navigate_pick(
    layout: &NativePreparedLayout,
    data_store: &DataStore,
    request: &NativeNavigatePickRequest,
) -> NativePickResult {
    let current_series = request.current.as_ref().and_then(|current| {
        layout
            .series
            .iter()
            .find(|series| series.series_id == current.series_id)
    });
    let pane_id = request
        .pane_id
        .as_deref()
        .or_else(|| current_series.map(|series| series.pane_id.as_str()))
        .or_else(|| layout.panes.first().map(|pane| pane.pane_id.as_str()));
    let Some(pane_id) = pane_id else {
        return NativePickResult::inactive();
    };
    let Some(pane) = layout.panes.iter().find(|pane| pane.pane_id == pane_id) else {
        return NativePickResult::inactive();
    };
    let pane_series: Vec<&NativePreparedSeries> = layout
        .series
        .iter()
        .filter(|series| series.pane_id == pane_id)
        .collect();
    if pane_series.is_empty() {
        return NativePickResult::inactive();
    }

    let current_position = request.current.as_ref().and_then(|current| {
        pane_series
            .iter()
            .position(|series| series.series_id == current.series_id)
    });
    let candidate = match request.direction.as_str() {
        "previous-series" | "next-series" => {
            let target_position = match (request.direction.as_str(), current_position) {
                ("previous-series", Some(position)) => position.checked_sub(1),
                ("next-series", Some(position)) if position + 1 < pane_series.len() => {
                    Some(position + 1)
                }
                ("previous-series", None) => pane_series.len().checked_sub(1),
                ("next-series", None) => Some(0),
                _ => None,
            };
            let Some(target_series) =
                target_position.and_then(|position| pane_series.get(position))
            else {
                return NativePickResult::inactive();
            };
            let target_x = current_series
                .and_then(|series| {
                    request.current.as_ref().and_then(|current| {
                        native_series_point(layout, data_store, series, current.index)
                    })
                })
                .map(|candidate| candidate.item.x)
                .or_else(|| {
                    native_scale_for_dimension(layout, pane_id, "x")
                        .map(|scale| (scale.domain[0] + scale.domain[1]) * 0.5)
                });
            target_x.and_then(|target_x| {
                native_navigate_nearest_visible_point(
                    layout,
                    data_store,
                    pane,
                    target_series,
                    target_x,
                )
            })
        }
        "first" | "last" | "previous-x" | "next-x" => {
            let series = current_position
                .and_then(|position| pane_series.get(position).copied())
                .unwrap_or(pane_series[0]);
            let step = request.step.clamp(1, 1_000);
            let (start, forward) = match request.direction.as_str() {
                "first" => (None, true),
                "last" => (None, false),
                "previous-x" => {
                    let start = match request.current.as_ref() {
                        Some(current) => {
                            let Some(index) = current.index.checked_sub(step) else {
                                return NativePickResult::inactive();
                            };
                            Some(index)
                        }
                        None => None,
                    };
                    (start, false)
                }
                "next-x" => (
                    request
                        .current
                        .as_ref()
                        .map(|current| current.index.saturating_add(step)),
                    true,
                ),
                _ => unreachable!(),
            };
            native_navigate_visible_point(layout, data_store, pane, series, start, forward)
        }
        _ => return NativePickResult::inactive(),
    };

    candidate
        .map(|candidate| native_navigate_pick_result(pane_id, candidate))
        .unwrap_or_else(NativePickResult::inactive)
}

pub(super) fn native_navigate_visible_point(
    layout: &NativePreparedLayout,
    data_store: &DataStore,
    pane: &NativePreparedPane,
    series: &NativePreparedSeries,
    start: Option<usize>,
    forward: bool,
) -> Option<NativePickCandidate> {
    let (visible_start, visible_end) =
        native_series_visible_index_window(layout, data_store, series)
            .ok()
            .flatten()
            .unwrap_or((0, series.length));
    if visible_start >= visible_end {
        return None;
    }

    if forward {
        let start = start.unwrap_or(visible_start).max(visible_start);
        for index in start..visible_end {
            let Some(candidate) = native_series_point(layout, data_store, series, index) else {
                continue;
            };
            if rect_contains_point(pane.rect, candidate.canvas_x, candidate.canvas_y) {
                return Some(candidate);
            }
        }
    } else {
        let start = start
            .unwrap_or_else(|| visible_end.saturating_sub(1))
            .min(visible_end.saturating_sub(1));
        for index in (visible_start..=start).rev() {
            let Some(candidate) = native_series_point(layout, data_store, series, index) else {
                continue;
            };
            if rect_contains_point(pane.rect, candidate.canvas_x, candidate.canvas_y) {
                return Some(candidate);
            }
        }
    }
    None
}

pub(super) fn native_navigate_nearest_visible_point(
    layout: &NativePreparedLayout,
    data_store: &DataStore,
    pane: &NativePreparedPane,
    series: &NativePreparedSeries,
    target_x: f64,
) -> Option<NativePickCandidate> {
    if matches!(series.x_direction, Some(1) | Some(-1)) {
        let increasing = series.x_direction == Some(1);
        if let Some(indexes) = data_store.series_nearest_x_indexes(
            &series.x_field_id,
            series.length,
            target_x,
            increasing,
        ) {
            let mut best: Option<NativePickCandidate> = None;
            for index in indexes {
                let Some(candidate) = native_series_point(layout, data_store, series, index) else {
                    continue;
                };
                if !rect_contains_point(pane.rect, candidate.canvas_x, candidate.canvas_y) {
                    continue;
                }
                if best.as_ref().is_none_or(|current| {
                    (candidate.item.x - target_x).abs() < (current.item.x - target_x).abs()
                }) {
                    best = Some(candidate);
                }
            }
            if best.is_some() {
                return best;
            }
        }
    }

    let (start, end) = native_series_visible_index_window(layout, data_store, series)
        .ok()
        .flatten()
        .unwrap_or((0, series.length));
    let mut best: Option<NativePickCandidate> = None;
    for index in start..end {
        let Some(candidate) = native_series_point(layout, data_store, series, index) else {
            continue;
        };
        if !rect_contains_point(pane.rect, candidate.canvas_x, candidate.canvas_y) {
            continue;
        }
        if best.as_ref().is_none_or(|current| {
            (candidate.item.x - target_x).abs() < (current.item.x - target_x).abs()
        }) {
            best = Some(candidate);
        }
    }
    best
}

pub(super) fn native_navigate_pick_result(
    pane_id: &str,
    candidate: NativePickCandidate,
) -> NativePickResult {
    NativePickResult {
        active: true,
        pane_id: Some(pane_id.to_string()),
        x_axis_id: Some(candidate.item.x_axis_id.clone()),
        x: Some(candidate.item.x),
        canvas_x: Some(candidate.canvas_x),
        canvas_y: Some(candidate.canvas_y),
        items: vec![candidate.item],
    }
}

// Picking keeps prepared state and pointer constraints explicit and borrowed.
#[allow(clippy::too_many_arguments)]
pub(super) fn native_pick_x_mode(
    layout: &NativePreparedLayout,
    data_store: &DataStore,
    hovered_pane: &NativePreparedPane,
    hovered_x_scale: &NativePreparedScale,
    canvas_x: f64,
    canvas_y: f64,
    tolerance_px: f64,
    axis_scope: bool,
) -> NativePickResult {
    let mut anchor: Option<NativePickCandidate> = None;
    for series in &layout.series {
        if !native_pick_x_mode_series_matches_scope(
            series,
            hovered_pane,
            hovered_x_scale,
            axis_scope,
        ) {
            continue;
        }
        let candidate = match native_pick_series_x_candidate_accelerated_search(
            layout,
            data_store,
            series,
            canvas_x,
            tolerance_px,
        ) {
            NativeXCandidateSearch::Hit(candidate) => Some(*candidate),
            NativeXCandidateSearch::Miss => None,
            NativeXCandidateSearch::Unsupported => {
                native_pick_series_x_candidate(layout, data_store, series, canvas_x, tolerance_px)
            }
        };
        if let Some(candidate) = candidate
            && anchor
                .as_ref()
                .map(|current| candidate.item.distance_px < current.item.distance_px)
                .unwrap_or(true)
        {
            anchor = Some(candidate);
        }
    }

    let Some(anchor) = anchor else {
        return NativePickResult::inactive();
    };
    let anchor_x = anchor.item.x;
    let anchor_canvas_x = interpolate_scale_position(anchor_x, hovered_x_scale);
    if !anchor_canvas_x.is_finite() {
        return NativePickResult::inactive();
    }

    let mut items = Vec::new();
    for series in &layout.series {
        if !native_pick_x_mode_series_matches_scope(
            series,
            hovered_pane,
            hovered_x_scale,
            axis_scope,
        ) {
            continue;
        }
        if let Some(candidate) = native_pick_series_shared_x_candidate(
            layout,
            data_store,
            series,
            anchor_x,
            canvas_y,
            tolerance_px,
        ) {
            items.push(candidate.item);
        }
    }

    if items.is_empty() {
        return NativePickResult::inactive();
    }
    NativePickResult {
        active: true,
        pane_id: Some(hovered_pane.pane_id.clone()),
        x_axis_id: Some(hovered_x_scale.axis_id.clone()),
        x: Some(anchor_x),
        canvas_x: Some(anchor_canvas_x),
        canvas_y: Some(canvas_y),
        items,
    }
}

pub(super) fn native_pick_x_mode_series_matches_scope(
    series: &NativePreparedSeries,
    hovered_pane: &NativePreparedPane,
    hovered_x_scale: &NativePreparedScale,
    axis_scope: bool,
) -> bool {
    if axis_scope {
        series.x_axis_id == hovered_x_scale.axis_id
    } else {
        series.pane_id == hovered_pane.pane_id
    }
}

pub(super) fn native_pick_nearest_mode(
    layout: &NativePreparedLayout,
    data_store: &DataStore,
    hovered_pane: &NativePreparedPane,
    hovered_x_scale: &NativePreparedScale,
    canvas_x: f64,
    canvas_y: f64,
    tolerance_px: f64,
) -> NativePickResult {
    let mut best: Option<NativePickCandidate> = None;
    for series in layout
        .series
        .iter()
        .filter(|series| series.pane_id == hovered_pane.pane_id)
    {
        let candidate = match native_pick_nearest_series_candidate_accelerated_search(
            layout,
            data_store,
            series,
            canvas_x,
            canvas_y,
            tolerance_px,
        ) {
            NativeNearestCandidateSearch::Hit(candidate) => Some(*candidate),
            NativeNearestCandidateSearch::Miss => None,
            NativeNearestCandidateSearch::Unsupported => native_pick_nearest_series_candidate(
                layout,
                data_store,
                series,
                0..series.length,
                canvas_x,
                canvas_y,
                tolerance_px,
            ),
        };
        if let Some(candidate) = candidate
            && best
                .as_ref()
                .map(|current| candidate.item.distance_px < current.item.distance_px)
                .unwrap_or(true)
        {
            best = Some(candidate);
        }
    }

    let Some(candidate) = best else {
        return NativePickResult::inactive();
    };
    let item = candidate.item;
    NativePickResult {
        active: true,
        pane_id: Some(hovered_pane.pane_id.clone()),
        x_axis_id: Some(hovered_x_scale.axis_id.clone()),
        x: Some(item.x),
        canvas_x: Some(candidate.canvas_x),
        canvas_y: Some(candidate.canvas_y),
        items: vec![item],
    }
}

#[cfg(test)]
pub(super) fn native_pick_nearest_series_candidate_accelerated(
    layout: &NativePreparedLayout,
    data_store: &DataStore,
    series: &NativePreparedSeries,
    canvas_x: f64,
    canvas_y: f64,
    tolerance_px: f64,
) -> Option<NativePickCandidate> {
    native_pick_nearest_series_candidate_accelerated_search(
        layout,
        data_store,
        series,
        canvas_x,
        canvas_y,
        tolerance_px,
    )
    .candidate()
}

pub(super) fn native_pick_nearest_series_candidate_accelerated_search(
    layout: &NativePreparedLayout,
    data_store: &DataStore,
    series: &NativePreparedSeries,
    canvas_x: f64,
    canvas_y: f64,
    tolerance_px: f64,
) -> NativeNearestCandidateSearch {
    if let Some(candidate) = native_pick_nearest_line_candidate(
        layout,
        data_store,
        series,
        canvas_x,
        canvas_y,
        tolerance_px,
    ) {
        return candidate
            .map(Box::new)
            .map(NativeNearestCandidateSearch::Hit)
            .unwrap_or(NativeNearestCandidateSearch::Miss);
    }
    let Some(x_scale) = native_scale(layout, &series.pane_id, &series.x_axis_id) else {
        return NativeNearestCandidateSearch::Unsupported;
    };
    let domain = native_pick_x_tolerance_domain(canvas_x, tolerance_px, x_scale);
    match series.x_direction {
        Some(1) | Some(-1) => {
            let increasing = series.x_direction == Some(1);
            let Ok((start, end)) = data_store.series_x_index_range(
                &series.x_field_id,
                series.length,
                domain,
                increasing,
            ) else {
                return NativeNearestCandidateSearch::Unsupported;
            };
            if start >= end {
                return NativeNearestCandidateSearch::Miss;
            }
            native_pick_nearest_series_candidate(
                layout,
                data_store,
                series,
                start..end,
                canvas_x,
                canvas_y,
                tolerance_px,
            )
            .map(Box::new)
            .map(NativeNearestCandidateSearch::Hit)
            .unwrap_or(NativeNearestCandidateSearch::Miss)
        }
        _ => {
            if series.x_pick_index.is_none() {
                return NativeNearestCandidateSearch::Unsupported;
            }
            native_pick_nearest_series_candidate_from_x_index(
                layout,
                data_store,
                series,
                domain,
                canvas_x,
                canvas_y,
                tolerance_px,
            )
            .map(Box::new)
            .map(NativeNearestCandidateSearch::Hit)
            .unwrap_or(NativeNearestCandidateSearch::Miss)
        }
    }
}

pub(super) fn native_pick_nearest_series_candidate_from_x_index(
    layout: &NativePreparedLayout,
    data_store: &DataStore,
    series: &NativePreparedSeries,
    domain: [f64; 2],
    canvas_x: f64,
    canvas_y: f64,
    tolerance_px: f64,
) -> Option<NativePickCandidate> {
    let x_pick_index = series.x_pick_index.as_ref()?;
    let mut best: Option<NativePickCandidate> = None;
    x_pick_index.visit_overlapping_blocks(domain, series.length, |indexes| {
        if let Some(candidate) = native_pick_nearest_series_candidate(
            layout,
            data_store,
            series,
            indexes,
            canvas_x,
            canvas_y,
            tolerance_px,
        ) && best
            .as_ref()
            .map(|current| candidate.item.distance_px < current.item.distance_px)
            .unwrap_or(true)
        {
            best = Some(candidate);
        }
    });
    best
}

pub(super) fn native_pick_nearest_line_candidate(
    layout: &NativePreparedLayout,
    data_store: &DataStore,
    series: &NativePreparedSeries,
    canvas_x: f64,
    canvas_y: f64,
    tolerance_px: f64,
) -> Option<Option<NativePickCandidate>> {
    if series.mark != MarkKind::Line || !canvas_x.is_finite() || !canvas_y.is_finite() {
        return None;
    }
    let increasing = match series.x_direction {
        Some(1) => true,
        Some(-1) => false,
        _ => return None,
    };
    let line_envelope = series.line_envelope.as_ref()?;
    let x_scale = native_scale(layout, &series.pane_id, &series.x_axis_id)?;
    let y_values = data_store.numeric_values(&series.y_field_id)?;
    let length = native_series_data_length(data_store, series)?.min(y_values.len());
    if length == 0 {
        return Some(None);
    }
    let y_values = &y_values[..length];

    let tolerance_px = tolerance_px.max(0.0);
    let range_min = x_scale.range[0].min(x_scale.range[1]);
    let range_max = x_scale.range[0].max(x_scale.range[1]);
    if !range_min.is_finite() || !range_max.is_finite() || range_min >= range_max {
        return Some(None);
    }
    let left = (canvas_x - tolerance_px).clamp(range_min, range_max);
    let right = (canvas_x + tolerance_px).clamp(range_min, range_max);
    if left > right {
        return Some(None);
    }

    let x0 = inverse_interpolate_scale_position(left, x_scale);
    let x1 = inverse_interpolate_scale_position(right, x_scale);
    let Ok((visible_start, visible_end)) = data_store.series_x_index_range(
        &series.x_field_id,
        length,
        [x0.min(x1), x0.max(x1)],
        increasing,
    ) else {
        return Some(None);
    };
    let scan_start = visible_start.saturating_sub(1);
    let scan_end = (visible_end + 1).min(length);
    if scan_start >= scan_end {
        return Some(None);
    }

    if scan_end - scan_start <= HOVER_LINE_SEGMENT_SCAN_BUDGET {
        let mut best = None;
        native_update_line_segment_range(
            &mut best, layout, data_store, series, scan_start, scan_end, canvas_x, canvas_y,
        );
        return Some(native_filter_nearest_candidate(best, tolerance_px));
    }

    let mut best = None;
    let start_column = left.floor() as i64 - 1;
    let end_column = right.ceil() as i64 + 1;
    let mut previous_range: Option<(usize, usize)> = None;
    for column in start_column..end_column {
        let column_left = (column as f64).max(left).min(range_max);
        let column_right = ((column + 1) as f64).min(right).max(range_min);
        if column_left > column_right {
            continue;
        }
        let column_x0 = inverse_interpolate_scale_position(column_left, x_scale);
        let column_x1 = inverse_interpolate_scale_position(column_right, x_scale);
        let Ok((start, end)) = data_store.series_x_index_range_with_right_edge(
            &series.x_field_id,
            length,
            column_x0.min(column_x1),
            column_x0.max(column_x1),
            increasing,
            true,
        ) else {
            continue;
        };
        let start = start.max(visible_start).min(length);
        let end = end.min(visible_end).min(length);
        if start >= end || previous_range == Some((start, end)) {
            continue;
        }
        previous_range = Some((start, end));

        let Some(min_max) = line_envelope.query(y_values, start, end) else {
            continue;
        };
        native_update_envelope_vertex_candidates(
            &mut best, layout, data_store, series, min_max, start, end, canvas_x, canvas_y,
        );
    }

    if best.is_some() {
        return Some(native_filter_nearest_candidate(best, tolerance_px));
    }

    let target_x = inverse_interpolate_scale_position(canvas_x, x_scale);
    let Some(nearest_indexes) =
        data_store.series_nearest_x_indexes(&series.x_field_id, length, target_x, increasing)
    else {
        return Some(None);
    };
    for index in nearest_indexes {
        native_update_nearest_x_vertices(
            &mut best, layout, data_store, series, index, length, canvas_x, canvas_y,
        );
    }
    Some(native_filter_nearest_candidate(best, tolerance_px))
}

// Candidate updates share prepared state, series bounds, and pointer coordinates.
#[allow(clippy::too_many_arguments)]
pub(super) fn native_update_line_segment_range(
    best: &mut Option<NativePickCandidate>,
    layout: &NativePreparedLayout,
    data_store: &DataStore,
    series: &NativePreparedSeries,
    start: usize,
    end: usize,
    canvas_x: f64,
    canvas_y: f64,
) {
    let Some(x_scale) = native_scale(layout, &series.pane_id, &series.x_axis_id) else {
        return;
    };
    let Some(y_scale) = native_scale(layout, &series.pane_id, &series.y_axis_id) else {
        return;
    };
    let mut previous = None;
    for index in start..end {
        let Some(point) = native_segment_pick_point_at(data_store, series, x_scale, y_scale, index)
        else {
            previous = None;
            continue;
        };
        if let Some(previous_point) = previous {
            native_update_best_segment_candidate(
                best,
                series,
                previous_point,
                point,
                canvas_x,
                canvas_y,
            );
        }
        previous = Some(point);
    }
}

// Candidate updates share prepared state, series bounds, and pointer coordinates.
#[allow(clippy::too_many_arguments)]
pub(super) fn native_update_nearest_x_vertices(
    best: &mut Option<NativePickCandidate>,
    layout: &NativePreparedLayout,
    data_store: &DataStore,
    series: &NativePreparedSeries,
    index: usize,
    length: usize,
    canvas_x: f64,
    canvas_y: f64,
) {
    let start = index.saturating_sub(2);
    let end = (index + 3).min(length);
    for index in start..end {
        native_update_nearest_point_candidate(
            best, layout, data_store, series, index, canvas_x, canvas_y,
        );
    }
}

// Candidate updates share prepared state, envelope bounds, and pointer coordinates.
#[allow(clippy::too_many_arguments)]
pub(super) fn native_update_envelope_vertex_candidates(
    best: &mut Option<NativePickCandidate>,
    layout: &NativePreparedLayout,
    data_store: &DataStore,
    series: &NativePreparedSeries,
    min_max: MinMax,
    start: usize,
    end: usize,
    canvas_x: f64,
    canvas_y: f64,
) {
    native_update_nearest_point_candidate(
        best, layout, data_store, series, start, canvas_x, canvas_y,
    );
    native_update_nearest_point_candidate(
        best,
        layout,
        data_store,
        series,
        end - 1,
        canvas_x,
        canvas_y,
    );
    native_update_nearest_point_candidate(
        best,
        layout,
        data_store,
        series,
        min_max.min_index,
        canvas_x,
        canvas_y,
    );
    native_update_nearest_point_candidate(
        best,
        layout,
        data_store,
        series,
        min_max.max_index,
        canvas_x,
        canvas_y,
    );
}

pub(super) fn native_segment_pick_point_at(
    data_store: &DataStore,
    series: &NativePreparedSeries,
    x_scale: &NativePreparedScale,
    y_scale: &NativePreparedScale,
    index: usize,
) -> Option<NativeSegmentPickPoint> {
    let point = native_finite_series_xy(data_store, series, index)?;
    let canvas_x = interpolate_scale_position(point.x, x_scale);
    let canvas_y = interpolate_scale_position(point.y, y_scale);
    (canvas_x.is_finite() && canvas_y.is_finite()).then_some(NativeSegmentPickPoint {
        index,
        x: point.x,
        y: point.y,
        canvas_x,
        canvas_y,
    })
}

pub(super) fn native_update_best_segment_candidate(
    best: &mut Option<NativePickCandidate>,
    series: &NativePreparedSeries,
    start: NativeSegmentPickPoint,
    end: NativeSegmentPickPoint,
    canvas_x: f64,
    canvas_y: f64,
) {
    let delta_x = end.canvas_x - start.canvas_x;
    let delta_y = end.canvas_y - start.canvas_y;
    let len_squared = delta_x * delta_x + delta_y * delta_y;
    if !len_squared.is_finite() || len_squared <= f64::EPSILON {
        return;
    }

    let t = (((canvas_x - start.canvas_x) * delta_x + (canvas_y - start.canvas_y) * delta_y)
        / len_squared)
        .clamp(0.0, 1.0);
    let candidate_canvas_x = start.canvas_x + delta_x * t;
    let candidate_canvas_y = start.canvas_y + delta_y * t;
    let distance_px =
        ((candidate_canvas_x - canvas_x).powi(2) + (candidate_canvas_y - canvas_y).powi(2)).sqrt();
    let index = if t <= 0.5 { start.index } else { end.index };
    let x = start.x + (end.x - start.x) * t;
    let y = start.y + (end.y - start.y) * t;
    if !distance_px.is_finite() || !x.is_finite() || !y.is_finite() {
        return;
    }
    let candidate = NativePickCandidate {
        item: native_pick_item(
            series,
            index,
            x,
            y,
            distance_px,
            NativePickGeometry::Segment {
                start_index: start.index,
                end_index: end.index,
                t,
            },
            native_segment_provenance(series, start.index, end.index),
        ),
        canvas_x: candidate_canvas_x,
        canvas_y: candidate_canvas_y,
    };

    if native_should_replace_nearest_candidate(best, &candidate) {
        *best = Some(candidate);
    }
}

pub(super) fn native_update_nearest_point_candidate(
    best: &mut Option<NativePickCandidate>,
    layout: &NativePreparedLayout,
    data_store: &DataStore,
    series: &NativePreparedSeries,
    index: usize,
    canvas_x: f64,
    canvas_y: f64,
) {
    let Some(mut candidate) = native_series_point(layout, data_store, series, index) else {
        return;
    };
    let distance_px = native_mark_distance_px(
        layout,
        data_store,
        series,
        index,
        candidate.canvas_x,
        candidate.canvas_y,
        canvas_x,
        canvas_y,
    );
    if !distance_px.is_finite() {
        return;
    }
    candidate.item.distance_px = distance_px;
    if native_should_replace_nearest_candidate(best, &candidate) {
        *best = Some(candidate);
    }
}

#[allow(clippy::too_many_arguments)]
pub(super) fn native_mark_distance_px(
    layout: &NativePreparedLayout,
    data_store: &DataStore,
    series: &NativePreparedSeries,
    index: usize,
    point_x: f64,
    point_y: f64,
    canvas_x: f64,
    canvas_y: f64,
) -> f64 {
    let center_distance = ((point_x - canvas_x).powi(2) + (point_y - canvas_y).powi(2)).sqrt();
    match series.mark {
        MarkKind::Line if series.show_markers => native_marker_distance_px(
            point_x - canvas_x,
            point_y - canvas_y,
            f64::from(series.marker_radius),
            series.marker_shape,
        ),
        MarkKind::Line => center_distance,
        MarkKind::Scatter => native_marker_distance_px(
            point_x - canvas_x,
            point_y - canvas_y,
            f64::from(series.marker_radius),
            series.marker_shape,
        ),
        MarkKind::Bar => {
            let Some(y_scale) = native_scale(layout, &series.pane_id, &series.y_axis_id) else {
                return center_distance;
            };
            let baseline = interpolate_scale_position(series.baseline, y_scale);
            let half_width = f64::from(
                series
                    .bar_width
                    .unwrap_or_else(|| native_pick_bar_width(data_store, layout, series, index)),
            ) * 0.5;
            native_distance_to_rect(
                canvas_x,
                canvas_y,
                point_x - half_width,
                point_x + half_width,
                point_y.min(baseline),
                point_y.max(baseline),
            )
        }
        MarkKind::Area => {
            let Some(y_scale) = native_scale(layout, &series.pane_id, &series.y_axis_id) else {
                return center_distance;
            };
            let baseline = interpolate_scale_position(series.baseline, y_scale);
            let vertical_distance = if canvas_y < point_y.min(baseline) {
                point_y.min(baseline) - canvas_y
            } else if canvas_y > point_y.max(baseline) {
                canvas_y - point_y.max(baseline)
            } else {
                0.0
            };
            (canvas_x - point_x).abs().hypot(vertical_distance)
        }
    }
}

pub(super) fn native_marker_distance_px(dx: f64, dy: f64, radius: f64, shape: MarkerShape) -> f64 {
    let signed_distance = match shape {
        MarkerShape::Circle => dx.hypot(dy) - radius,
        MarkerShape::Square => dx.abs().max(dy.abs()) - radius,
        MarkerShape::Diamond => (dx.abs() + dy.abs()) * std::f64::consts::FRAC_1_SQRT_2 - radius,
    };
    signed_distance.max(0.0)
}

pub(super) fn native_pick_bar_width(
    data_store: &DataStore,
    layout: &NativePreparedLayout,
    series: &NativePreparedSeries,
    index: usize,
) -> f32 {
    let neighbors = [
        index.checked_sub(1),
        (index + 1 < series.length).then_some(index + 1),
    ];
    let center =
        native_series_point(layout, data_store, series, index).map(|candidate| candidate.canvas_x);
    let Some(center) = center else {
        return 18.0;
    };
    neighbors
        .into_iter()
        .flatten()
        .filter_map(|neighbor| {
            native_series_point(layout, data_store, series, neighbor)
                .map(|candidate| (candidate.canvas_x - center).abs() as f32)
        })
        .filter(|distance| *distance > f32::EPSILON)
        .fold(f32::INFINITY, f32::min)
        .mul_add(0.8, 0.0)
        .min(18.0)
}

pub(super) fn native_distance_to_rect(
    x: f64,
    y: f64,
    left: f64,
    right: f64,
    top: f64,
    bottom: f64,
) -> f64 {
    let dx = if x < left {
        left - x
    } else if x > right {
        x - right
    } else {
        0.0
    };
    let dy = if y < top {
        top - y
    } else if y > bottom {
        y - bottom
    } else {
        0.0
    };
    dx.hypot(dy)
}

pub(super) fn native_should_replace_nearest_candidate(
    current: &Option<NativePickCandidate>,
    candidate: &NativePickCandidate,
) -> bool {
    current
        .as_ref()
        .map(|current| candidate.item.distance_px < current.item.distance_px)
        .unwrap_or(true)
}

pub(super) fn native_filter_nearest_candidate(
    candidate: Option<NativePickCandidate>,
    tolerance_px: f64,
) -> Option<NativePickCandidate> {
    candidate.filter(|candidate| candidate.item.distance_px <= tolerance_px)
}

pub(super) fn native_pick_nearest_series_candidate(
    layout: &NativePreparedLayout,
    data_store: &DataStore,
    series: &NativePreparedSeries,
    indexes: std::ops::Range<usize>,
    canvas_x: f64,
    canvas_y: f64,
    tolerance_px: f64,
) -> Option<NativePickCandidate> {
    let mut best: Option<NativePickCandidate> = None;
    for index in indexes {
        let Some(mut candidate) = native_series_point(layout, data_store, series, index) else {
            continue;
        };
        let distance_px = native_mark_distance_px(
            layout,
            data_store,
            series,
            index,
            candidate.canvas_x,
            candidate.canvas_y,
            canvas_x,
            canvas_y,
        );
        if distance_px > tolerance_px {
            continue;
        }
        candidate.item.distance_px = distance_px;
        if best
            .as_ref()
            .map(|current| distance_px < current.item.distance_px)
            .unwrap_or(true)
        {
            best = Some(candidate);
        }
    }
    best
}

#[cfg(test)]
pub(super) fn native_pick_series_x_candidate_accelerated(
    layout: &NativePreparedLayout,
    data_store: &DataStore,
    series: &NativePreparedSeries,
    canvas_x: f64,
    tolerance_px: f64,
) -> Option<NativePickCandidate> {
    native_pick_series_x_candidate_accelerated_search(
        layout,
        data_store,
        series,
        canvas_x,
        tolerance_px,
    )
    .candidate()
}

pub(super) fn native_pick_series_x_candidate_accelerated_search(
    layout: &NativePreparedLayout,
    data_store: &DataStore,
    series: &NativePreparedSeries,
    canvas_x: f64,
    tolerance_px: f64,
) -> NativeXCandidateSearch {
    let Some(x_scale) = native_scale(layout, &series.pane_id, &series.x_axis_id) else {
        return NativeXCandidateSearch::Unsupported;
    };
    if matches!(series.mark, MarkKind::Line | MarkKind::Area)
        && matches!(series.x_direction, Some(1) | Some(-1))
    {
        let target_x = inverse_interpolate_scale_position(canvas_x, x_scale);
        return native_pick_series_interpolated_x_candidate(layout, data_store, series, target_x)
            .map(Box::new)
            .map(NativeXCandidateSearch::Hit)
            .unwrap_or(NativeXCandidateSearch::Miss);
    }
    if !matches!(series.x_direction, Some(1) | Some(-1)) {
        if series.x_pick_index.is_none() {
            return NativeXCandidateSearch::Unsupported;
        }
        return native_pick_series_x_candidate_from_x_index(
            layout,
            data_store,
            series,
            x_scale,
            canvas_x,
            tolerance_px,
        )
        .map(Box::new)
        .map(NativeXCandidateSearch::Hit)
        .unwrap_or(NativeXCandidateSearch::Miss);
    }
    let increasing = series.x_direction == Some(1);
    let target_x = inverse_interpolate_scale_position(canvas_x, x_scale);
    let Some(candidate_indexes) = data_store.series_nearest_x_indexes(
        &series.x_field_id,
        series.length,
        target_x,
        increasing,
    ) else {
        return NativeXCandidateSearch::Unsupported;
    };
    let mut best: Option<NativePickCandidate> = None;
    for index in candidate_indexes {
        update_native_pick_x_candidate(
            &mut best,
            layout,
            data_store,
            series,
            index,
            canvas_x,
            tolerance_px,
        );
    }
    best.map(Box::new)
        .map(NativeXCandidateSearch::Hit)
        .unwrap_or(NativeXCandidateSearch::Miss)
}

pub(super) fn native_pick_series_x_candidate_from_x_index(
    layout: &NativePreparedLayout,
    data_store: &DataStore,
    series: &NativePreparedSeries,
    x_scale: &NativePreparedScale,
    canvas_x: f64,
    tolerance_px: f64,
) -> Option<NativePickCandidate> {
    let x_pick_index = series.x_pick_index.as_ref()?;
    let domain = native_pick_x_tolerance_domain(canvas_x, tolerance_px, x_scale);
    let mut best: Option<NativePickCandidate> = None;
    x_pick_index.visit_overlapping_blocks(domain, series.length, |indexes| {
        for index in indexes {
            update_native_pick_x_candidate(
                &mut best,
                layout,
                data_store,
                series,
                index,
                canvas_x,
                tolerance_px,
            );
        }
    });
    best
}

pub(super) fn native_pick_series_x_candidate(
    layout: &NativePreparedLayout,
    data_store: &DataStore,
    series: &NativePreparedSeries,
    canvas_x: f64,
    tolerance_px: f64,
) -> Option<NativePickCandidate> {
    let mut best: Option<NativePickCandidate> = None;
    for index in 0..series.length {
        update_native_pick_x_candidate(
            &mut best,
            layout,
            data_store,
            series,
            index,
            canvas_x,
            tolerance_px,
        );
    }
    best
}

pub(super) fn native_pick_series_shared_x_candidate(
    layout: &NativePreparedLayout,
    data_store: &DataStore,
    series: &NativePreparedSeries,
    target_x: f64,
    canvas_y: f64,
    tolerance_px: f64,
) -> Option<NativePickCandidate> {
    let x_scale = native_scale(layout, &series.pane_id, &series.x_axis_id)?;
    let target_canvas_x = interpolate_scale_position(target_x, x_scale);
    if !target_canvas_x.is_finite() {
        return None;
    }
    if matches!(series.mark, MarkKind::Line | MarkKind::Area)
        && matches!(series.x_direction, Some(1) | Some(-1))
    {
        return native_pick_series_interpolated_x_candidate(layout, data_store, series, target_x);
    }
    let domain = native_pick_x_tolerance_domain(target_canvas_x, tolerance_px, x_scale);
    match series.x_direction {
        Some(1) | Some(-1) => {
            let increasing = series.x_direction == Some(1);
            let (start, end) = data_store
                .series_x_index_range(&series.x_field_id, series.length, domain, increasing)
                .ok()?;
            if start >= end {
                return None;
            }
            native_pick_series_shared_x_candidate_from_range(
                layout,
                data_store,
                series,
                start..end,
                target_canvas_x,
                canvas_y,
                tolerance_px,
            )
        }
        _ => native_pick_series_shared_x_candidate_from_x_index(
            layout,
            data_store,
            series,
            domain,
            target_canvas_x,
            canvas_y,
            tolerance_px,
        )
        .or_else(|| {
            native_pick_series_shared_x_candidate_from_range(
                layout,
                data_store,
                series,
                0..series.length,
                target_canvas_x,
                canvas_y,
                tolerance_px,
            )
        }),
    }
}

pub(super) fn native_pick_series_interpolated_x_candidate(
    layout: &NativePreparedLayout,
    data_store: &DataStore,
    series: &NativePreparedSeries,
    target_x: f64,
) -> Option<NativePickCandidate> {
    if !target_x.is_finite() {
        return None;
    }
    let increasing = match series.x_direction {
        Some(1) => true,
        Some(-1) => false,
        _ => return None,
    };
    let x_column = data_store.columns.get(&series.x_field_id)?;
    let y_column = data_store.columns.get(&series.y_field_id)?;
    let length = series.length.min(x_column.length()).min(y_column.length());
    if length == 0 {
        return None;
    }
    let nearest = data_store
        .series_nearest_x_indexes(&series.x_field_id, length, target_x, increasing)?
        .into_iter()
        .filter_map(|index| native_finite_series_xy(data_store, series, index))
        .min_by(|left, right| {
            (left.x - target_x)
                .abs()
                .total_cmp(&(right.x - target_x).abs())
        })?;

    if native_same_data_x(nearest.x, target_x) || length == 1 {
        return native_series_candidate_from_xy(
            layout,
            series,
            nearest.index,
            target_x,
            nearest.y,
            0.0,
        );
    }

    let neighbor_index = if (nearest.x < target_x) == increasing {
        nearest
            .index
            .checked_add(1)
            .filter(|&index| index < length)?
    } else {
        nearest.index.checked_sub(1)?
    };
    let neighbor = native_finite_series_xy(data_store, series, neighbor_index)?;
    if !native_contains_x_segment(nearest.x, neighbor.x, target_x)
        || native_same_data_x(nearest.x, neighbor.x)
    {
        return None;
    }

    let t = (target_x - nearest.x) / (neighbor.x - nearest.x);
    let y = nearest.y + (neighbor.y - nearest.y) * t;
    if !y.is_finite() {
        return None;
    }
    let index = if (target_x - nearest.x).abs() <= (target_x - neighbor.x).abs() {
        nearest.index
    } else {
        neighbor.index
    };
    native_series_candidate_from_xy(layout, series, index, target_x, y, 0.0)
}

#[derive(Clone, Copy)]
pub(super) struct NativeSeriesXy {
    index: usize,
    x: f64,
    y: f64,
}

pub(super) fn native_series_data_length(
    data_store: &DataStore,
    series: &NativePreparedSeries,
) -> Option<usize> {
    Some(
        series
            .length
            .min(data_store.column_length(&series.x_field_id)?)
            .min(data_store.column_length(&series.y_field_id)?),
    )
}

pub(super) fn native_finite_series_xy(
    data_store: &DataStore,
    series: &NativePreparedSeries,
    index: usize,
) -> Option<NativeSeriesXy> {
    let x = data_store.columns.get(&series.x_field_id)?.value_at(index);
    let y = data_store.columns.get(&series.y_field_id)?.value_at(index);
    (x.is_finite() && y.is_finite()).then_some(NativeSeriesXy { index, x, y })
}

pub(super) fn native_series_candidate_from_xy(
    layout: &NativePreparedLayout,
    series: &NativePreparedSeries,
    index: usize,
    x: f64,
    y: f64,
    distance_px: f64,
) -> Option<NativePickCandidate> {
    let x_scale = native_scale(layout, &series.pane_id, &series.x_axis_id)?;
    let y_scale = native_scale(layout, &series.pane_id, &series.y_axis_id)?;
    let canvas_x = interpolate_scale_position(x, x_scale);
    let canvas_y = interpolate_scale_position(y, y_scale);
    if !canvas_x.is_finite() || !canvas_y.is_finite() {
        return None;
    }
    Some(NativePickCandidate {
        item: native_pick_item(
            series,
            index,
            x,
            y,
            distance_px,
            native_point_geometry(series),
            native_index_provenance(series, index),
        ),
        canvas_x,
        canvas_y,
    })
}

pub(super) fn native_contains_x_segment(x0: f64, x1: f64, target_x: f64) -> bool {
    target_x >= x0.min(x1) && target_x <= x0.max(x1)
}

pub(super) fn native_same_data_x(left: f64, right: f64) -> bool {
    (left - right).abs() <= f64::EPSILON * left.abs().max(right.abs()).max(1.0)
}

pub(super) fn native_pick_series_shared_x_candidate_from_x_index(
    layout: &NativePreparedLayout,
    data_store: &DataStore,
    series: &NativePreparedSeries,
    domain: [f64; 2],
    target_canvas_x: f64,
    canvas_y: f64,
    tolerance_px: f64,
) -> Option<NativePickCandidate> {
    let x_pick_index = series.x_pick_index.as_ref()?;
    let mut best: Option<NativePickCandidate> = None;
    x_pick_index.visit_overlapping_blocks(domain, series.length, |indexes| {
        if let Some(candidate) = native_pick_series_shared_x_candidate_from_range(
            layout,
            data_store,
            series,
            indexes,
            target_canvas_x,
            canvas_y,
            tolerance_px,
        ) && native_should_replace_shared_x_candidate(
            &best,
            &candidate,
            target_canvas_x,
            canvas_y,
        ) {
            best = Some(candidate);
        }
    });
    best
}

pub(super) fn native_pick_series_shared_x_candidate_from_range(
    layout: &NativePreparedLayout,
    data_store: &DataStore,
    series: &NativePreparedSeries,
    indexes: std::ops::Range<usize>,
    target_canvas_x: f64,
    canvas_y: f64,
    tolerance_px: f64,
) -> Option<NativePickCandidate> {
    let mut best: Option<NativePickCandidate> = None;
    for index in indexes {
        let Some(mut candidate) = native_series_point(layout, data_store, series, index) else {
            continue;
        };
        let distance_px = (candidate.canvas_x - target_canvas_x).abs();
        if distance_px > tolerance_px {
            continue;
        }
        candidate.item.distance_px = distance_px;
        if native_should_replace_shared_x_candidate(&best, &candidate, target_canvas_x, canvas_y) {
            best = Some(candidate);
        }
    }
    best
}

pub(super) fn native_should_replace_shared_x_candidate(
    current: &Option<NativePickCandidate>,
    candidate: &NativePickCandidate,
    target_canvas_x: f64,
    canvas_y: f64,
) -> bool {
    let Some(current) = current else {
        return true;
    };
    let distance_delta = candidate.item.distance_px - current.item.distance_px;
    if distance_delta.abs() > f64::EPSILON {
        return distance_delta < 0.0;
    }
    let candidate_screen_distance = ((candidate.canvas_x - target_canvas_x).powi(2)
        + (candidate.canvas_y - canvas_y).powi(2))
    .sqrt();
    let current_screen_distance = ((current.canvas_x - target_canvas_x).powi(2)
        + (current.canvas_y - canvas_y).powi(2))
    .sqrt();
    candidate_screen_distance < current_screen_distance
}

pub(super) fn update_native_pick_x_candidate(
    best: &mut Option<NativePickCandidate>,
    layout: &NativePreparedLayout,
    data_store: &DataStore,
    series: &NativePreparedSeries,
    index: usize,
    canvas_x: f64,
    tolerance_px: f64,
) {
    let Some(mut candidate) = native_series_point(layout, data_store, series, index) else {
        return;
    };
    let distance_px = (candidate.canvas_x - canvas_x).abs();
    if distance_px > tolerance_px {
        return;
    }
    candidate.item.distance_px = distance_px;
    if best
        .as_ref()
        .map(|current| distance_px < current.item.distance_px)
        .unwrap_or(true)
    {
        *best = Some(candidate);
    }
}

pub(super) fn native_pick_x_tolerance_domain(
    canvas_x: f64,
    tolerance_px: f64,
    x_scale: &NativePreparedScale,
) -> [f64; 2] {
    let left_x = inverse_interpolate_scale_position(canvas_x - tolerance_px, x_scale);
    let right_x = inverse_interpolate_scale_position(canvas_x + tolerance_px, x_scale);
    [left_x.min(right_x), left_x.max(right_x)]
}

pub(super) fn native_pick_item(
    series: &NativePreparedSeries,
    index: usize,
    x: f64,
    y: f64,
    distance_px: f64,
    geometry: NativePickGeometry,
    source_indices: Vec<usize>,
) -> NativePickItem {
    NativePickItem {
        pane_id: series.pane_id.clone(),
        series_id: series.series_id.clone(),
        x_axis_id: series.x_axis_id.clone(),
        y_axis_id: series.y_axis_id.clone(),
        index,
        x,
        y,
        distance_px,
        mark: series.mark,
        provenance: NativePickProvenance { source_indices },
        geometry,
    }
}

pub(super) fn native_point_geometry(series: &NativePreparedSeries) -> NativePickGeometry {
    match series.mark {
        MarkKind::Bar => NativePickGeometry::Bar {
            baseline: series.baseline,
            width: series.bar_width,
        },
        MarkKind::Area => NativePickGeometry::Area {
            baseline: series.baseline,
        },
        MarkKind::Line | MarkKind::Scatter => NativePickGeometry::Point,
    }
}

pub(super) fn native_index_provenance(series: &NativePreparedSeries, index: usize) -> Vec<usize> {
    series
        .provenance
        .as_ref()
        .and_then(|provenance| provenance.get(index))
        .cloned()
        .unwrap_or_else(|| vec![index])
}

pub(super) fn native_segment_provenance(
    series: &NativePreparedSeries,
    start_index: usize,
    end_index: usize,
) -> Vec<usize> {
    let mut provenance = native_index_provenance(series, start_index);
    provenance.extend(native_index_provenance(series, end_index));
    provenance.sort_unstable();
    provenance.dedup();
    provenance
}

pub(super) fn native_series_point(
    layout: &NativePreparedLayout,
    data_store: &DataStore,
    series: &NativePreparedSeries,
    index: usize,
) -> Option<NativePickCandidate> {
    let x_scale = native_scale(layout, &series.pane_id, &series.x_axis_id)?;
    let y_scale = native_scale(layout, &series.pane_id, &series.y_axis_id)?;
    let x_column = data_store.columns.get(&series.x_field_id)?;
    let y_column = data_store.columns.get(&series.y_field_id)?;
    let length = series.length.min(x_column.length()).min(y_column.length());
    if index >= length {
        return None;
    }
    let x = x_column.value_at(index);
    let y = y_column.value_at(index);
    if !x.is_finite() || !y.is_finite() {
        return None;
    }
    let canvas_x = interpolate_scale_position(x, x_scale);
    let canvas_y = interpolate_scale_position(y, y_scale);
    if !canvas_x.is_finite() || !canvas_y.is_finite() {
        return None;
    }
    Some(NativePickCandidate {
        item: native_pick_item(
            series,
            index,
            x,
            y,
            0.0,
            native_point_geometry(series),
            native_index_provenance(series, index),
        ),
        canvas_x,
        canvas_y,
    })
}

pub(super) fn native_scale_for_dimension<'a>(
    layout: &'a NativePreparedLayout,
    pane_id: &str,
    dimension: &str,
) -> Option<&'a NativePreparedScale> {
    layout
        .scales
        .iter()
        .find(|scale| scale.pane_id == pane_id && scale.dimension == dimension)
}

pub(super) fn native_scale<'a>(
    layout: &'a NativePreparedLayout,
    pane_id: &str,
    axis_id: &str,
) -> Option<&'a NativePreparedScale> {
    layout
        .scales
        .iter()
        .find(|scale| scale.pane_id == pane_id && scale.axis_id == axis_id)
}

pub(super) fn rect_contains_point(rect: [f64; 4], x: f64, y: f64) -> bool {
    let [left, top, width, height] = rect;
    x >= left && x <= left + width && y >= top && y <= top + height
}

#[cfg(test)]
pub(super) fn interpolate_axis_position(value: f64, domain: [f64; 2], range: [f64; 2]) -> f64 {
    let span = domain[1] - domain[0];
    if !span.is_finite() || span.abs() <= f64::EPSILON {
        return range[0];
    }
    let fraction = (value - domain[0]) / span;
    range[0] + fraction * (range[1] - range[0])
}

pub(super) fn default_native_pick_mode() -> String {
    "x".to_string()
}

pub(super) fn default_native_pick_scope() -> String {
    "pane".to_string()
}

pub(super) fn default_native_pick_tolerance_px() -> f64 {
    32.0
}

pub(super) fn default_native_navigate_step() -> usize {
    1
}

pub(super) fn default_native_scale_type() -> NativeScaleType {
    NativeScaleType::Linear
}

pub(super) fn default_log_base() -> f64 {
    10.0
}

pub(super) fn default_symlog_constant() -> f64 {
    1.0
}
