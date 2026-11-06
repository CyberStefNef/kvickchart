//! Pointer picking and keyboard navigation over prepared native layout.

use super::*;

#[derive(Clone, Debug)]
pub(super) struct NativePickCandidate {
    pub(super) item: NativePickItem,
    pub(super) canvas_x: f64,
    pub(super) canvas_y: f64,
}

#[derive(Clone, Copy, Debug)]
pub(super) struct NativeSeriesCoordinate {
    pub(super) x: f64,
    pub(super) y: f64,
    pub(super) canvas_x: f64,
    pub(super) canvas_y: f64,
}

#[derive(Clone, Copy)]
pub(super) struct NativeSeriesCoordinateAccess<'a> {
    x_scale: &'a NativePreparedScale,
    y_scale: &'a NativePreparedScale,
    x_column: &'a StoredColumn,
    y_column: &'a StoredColumn,
    length: usize,
}

/// Where the nearest search currently stands, without the owned identifiers a
/// `NativePickItem` carries.
///
/// Nearest-mode picking visits every series in the pane and improves its best
/// candidate many times within a series. Building a `NativePickItem` at each
/// improvement clones four series identifiers and allocates a provenance vector
/// that is discarded as soon as anything closer appears. This carries only what
/// the winner needs, and the item is materialized once the search has finished.
#[derive(Clone, Copy, Debug)]
pub(super) struct NativeNearestPlacement {
    pub(super) index: usize,
    pub(super) x: f64,
    pub(super) y: f64,
    pub(super) distance_px: f64,
    pub(super) canvas_x: f64,
    pub(super) canvas_y: f64,
    pub(super) geometry: NativePlacementGeometry,
}

/// Geometry that can be resolved without the data store, deferring the mark
/// lookup and provenance allocation to materialization.
#[derive(Clone, Copy, Debug)]
pub(super) enum NativePlacementGeometry {
    Point,
    Segment {
        start_index: usize,
        end_index: usize,
        t: f64,
    },
}

pub(super) enum NativeNearestCandidateSearch {
    Hit(NativeNearestPlacement),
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
    pub(super) fn placement(self) -> Option<NativeNearestPlacement> {
        match self {
            Self::Hit(placement) => Some(placement),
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

    let mut options = options;
    if options.mode == "auto" {
        let shared = layout.series.iter().any(|s| {
            s.pane_id == hovered_pane.pane_id
                && matches!(s.mark, MarkKind::Line | MarkKind::Area | MarkKind::Bar)
        });
        options.mode = if shared { "x" } else { "nearest" }.into();
        if !shared && options.tolerance_px.is_none() {
            options.tolerance_px = Some(12.0);
        }
    }
    if options.mode == "x"
        && let Some(result) = native_category_bar_pick(
            layout,
            hovered_pane,
            canvas_x,
            canvas_y,
            options.tolerance_px,
        )
    {
        return result;
    }
    let tolerance_px = match options.tolerance_px {
        Some(value) if value.is_finite() && value >= 0.0 => value,
        None if options.mode == "x" => f64::INFINITY,
        _ => default_native_pick_tolerance_px(),
    };
    let ordinary = if options.mode == "nearest" {
        native_pick_nearest_mode(
            layout,
            data_store,
            hovered_pane,
            hovered_x_scale,
            canvas_x,
            canvas_y,
            tolerance_px,
        )
    } else {
        native_pick_x_mode(
            layout,
            data_store,
            hovered_pane,
            hovered_x_scale,
            canvas_x,
            canvas_y,
            tolerance_px,
            options.scope == "axis",
            options.mode == "x-interpolate",
        )
    };
    if let Some(candidate) =
        native_extended_pick(layout, hovered_pane, canvas_x, canvas_y, tolerance_px)
        && (!ordinary.active
            || ordinary
                .items
                .first()
                .is_none_or(|item| candidate.item.distance_px <= item.distance_px))
    {
        return native_navigate_pick_result(&hovered_pane.pane_id, candidate);
    }
    ordinary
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
    if series.mark == MarkKind::Interval {
        let data = native_mark_series(layout, series)?;
        let xs = &layout.scales[series.x_scale_index];
        let ys = &layout.scales[series.y_scale_index];
        let indices = interval_indices(
            data,
            xs.domain[0].min(xs.domain[1]),
            xs.domain[0].max(xs.domain[1]),
            ys.domain[0].min(ys.domain[1]),
            ys.domain[0].max(ys.domain[1]),
        );
        let row = if forward {
            indices
                .map(|i| &data.rows[i])
                .filter(|row| start.is_none_or(|start| row.index >= start))
                .min_by_key(|row| row.index)
        } else {
            indices
                .map(|i| &data.rows[i])
                .filter(|row| start.is_none_or(|start| row.index <= start))
                .max_by_key(|row| row.index)
        }?;
        return Some(native_extended_point(layout, series, data, row, 0.0));
    }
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
    mut candidate: NativePickCandidate,
) -> NativePickResult {
    candidate.item.canvas_x = Some(candidate.canvas_x);
    candidate.item.canvas_y = Some(candidate.canvas_y);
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
    interpolate: bool,
) -> NativePickResult {
    let mut anchor: Option<NativePickCandidate> = None;
    for series in layout.series.iter() {
        if native_mark_series(layout, series).is_some() {
            continue;
        }
        if !native_pick_x_mode_series_matches_scope(
            series,
            hovered_pane,
            hovered_x_scale,
            axis_scope,
        ) {
            continue;
        }
        let candidate_search = if interpolate {
            native_pick_series_x_candidate_accelerated_search(
                layout,
                data_store,
                series,
                canvas_x,
                tolerance_px,
            )
        } else {
            native_pick_series_sample_x_candidate_accelerated_search(
                layout,
                data_store,
                series,
                canvas_x,
                tolerance_px,
            )
        };
        let candidate = match candidate_search {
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
    for series in layout.series.iter() {
        if native_mark_series(layout, series).is_some() {
            continue;
        }
        if !native_pick_x_mode_series_matches_scope(
            series,
            hovered_pane,
            hovered_x_scale,
            axis_scope,
        ) {
            continue;
        }
        let candidate = if interpolate {
            native_pick_series_shared_x_candidate(
                layout,
                data_store,
                series,
                anchor_x,
                canvas_y,
                tolerance_px,
            )
        } else {
            native_pick_series_exact_x_candidate(layout, data_store, series, anchor_x, canvas_y)
        };
        if let Some(mut candidate) = candidate {
            candidate.item.canvas_x = Some(candidate.canvas_x);
            candidate.item.canvas_y = Some(candidate.canvas_y);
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
    // Only the winning placement becomes a `NativePickItem`. Materializing every
    // series' candidate cloned four identifiers and a provenance vector per
    // series, all but one of which was discarded.
    let mut best: Option<(&NativePreparedSeries, NativeNearestPlacement)> = None;
    for series in layout
        .series
        .iter()
        .filter(|series| series.pane_id == hovered_pane.pane_id)
    {
        if native_mark_series(layout, series).is_some() {
            continue;
        }
        let series_tolerance_px = best
            .as_ref()
            .map(|(_, placement)| placement.distance_px.min(tolerance_px))
            .unwrap_or(tolerance_px);
        if !native_series_y_bounds_may_reach_pointer(layout, series, canvas_y, series_tolerance_px)
        {
            continue;
        }
        let placement = match native_pick_nearest_series_candidate_accelerated_search(
            layout,
            data_store,
            series,
            canvas_x,
            canvas_y,
            series_tolerance_px,
        ) {
            NativeNearestCandidateSearch::Hit(placement) => Some(placement),
            NativeNearestCandidateSearch::Miss => None,
            NativeNearestCandidateSearch::Unsupported => native_pick_nearest_series_placement(
                layout,
                data_store,
                series,
                0..series.length,
                canvas_x,
                canvas_y,
                tolerance_px,
            ),
        };
        if let Some(placement) = placement
            && best
                .as_ref()
                .map(|(_, current)| placement.distance_px < current.distance_px)
                .unwrap_or(true)
        {
            let resolved = placement.distance_px <= f64::EPSILON;
            best = Some((series, placement));
            if resolved {
                break;
            }
        }
    }

    let Some((series, placement)) = best else {
        return NativePickResult::inactive();
    };
    let candidate = native_pick_candidate_from_placement(data_store, series, placement);
    let mut item = candidate.item;
    item.canvas_x = Some(candidate.canvas_x);
    item.canvas_y = Some(candidate.canvas_y);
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

fn native_series_y_bounds_may_reach_pointer(
    layout: &NativePreparedLayout,
    series: &NativePreparedSeries,
    canvas_y: f64,
    tolerance_px: f64,
) -> bool {
    if !matches!(series.mark, MarkKind::Line | MarkKind::Scatter) {
        return true;
    }
    let Some(bounds) = series.bounds else {
        return true;
    };
    let Some(y_scale) = layout.scales.get(series.y_scale_index) else {
        return true;
    };
    let y0 = interpolate_scale_position(bounds.y_min, y_scale);
    let y1 = interpolate_scale_position(bounds.y_max, y_scale);
    if !y0.is_finite() || !y1.is_finite() {
        return true;
    }
    let marker_padding = if series.show_markers || series.mark == MarkKind::Scatter {
        f64::from(series.marker_radius)
    } else {
        0.0
    };
    canvas_y >= y0.min(y1) - marker_padding - tolerance_px
        && canvas_y <= y0.max(y1) + marker_padding + tolerance_px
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
    .placement()
    .map(|placement| native_pick_candidate_from_placement(data_store, series, placement))
}

pub(super) fn native_pick_nearest_series_candidate_accelerated_search(
    layout: &NativePreparedLayout,
    data_store: &DataStore,
    series: &NativePreparedSeries,
    canvas_x: f64,
    canvas_y: f64,
    tolerance_px: f64,
) -> NativeNearestCandidateSearch {
    if let Some(placement) = native_pick_nearest_line_placement(
        layout,
        data_store,
        series,
        canvas_x,
        canvas_y,
        tolerance_px,
    ) {
        return placement
            .map(NativeNearestCandidateSearch::Hit)
            .unwrap_or(NativeNearestCandidateSearch::Miss);
    }
    let Some(x_scale) = layout.scales.get(series.x_scale_index) else {
        return NativeNearestCandidateSearch::Unsupported;
    };
    let reach = tolerance_px
        + if series.mark == MarkKind::Scatter {
            f64::from(series.marker_radius)
        } else {
            0.0
        };
    let domain = native_pick_x_tolerance_domain(canvas_x, reach, x_scale);
    let domain = [domain[0].next_down(), domain[1].next_up()];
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
            native_pick_nearest_series_placement(
                layout,
                data_store,
                series,
                start..end,
                canvas_x,
                canvas_y,
                tolerance_px,
            )
            .map(NativeNearestCandidateSearch::Hit)
            .unwrap_or(NativeNearestCandidateSearch::Miss)
        }
        _ => {
            if series.x_pick_index.is_none() {
                return NativeNearestCandidateSearch::Unsupported;
            }
            native_pick_nearest_series_placement_from_x_index(
                layout,
                data_store,
                series,
                domain,
                canvas_x,
                canvas_y,
                tolerance_px,
            )
            .map(NativeNearestCandidateSearch::Hit)
            .unwrap_or(NativeNearestCandidateSearch::Miss)
        }
    }
}

pub(super) fn native_pick_nearest_series_placement_from_x_index(
    layout: &NativePreparedLayout,
    data_store: &DataStore,
    series: &NativePreparedSeries,
    domain: [f64; 2],
    canvas_x: f64,
    canvas_y: f64,
    tolerance_px: f64,
) -> Option<NativeNearestPlacement> {
    let x_pick_index = series.x_pick_index.as_ref()?;
    let mut best: Option<NativeNearestPlacement> = None;
    x_pick_index.visit_overlapping_blocks(domain, series.length, |indexes| {
        if let Some(placement) = native_pick_nearest_series_placement(
            layout,
            data_store,
            series,
            indexes,
            canvas_x,
            canvas_y,
            tolerance_px,
        ) && best
            .as_ref()
            .map(|current| placement.distance_px < current.distance_px)
            .unwrap_or(true)
        {
            best = Some(placement);
        }
    });
    best
}

#[cfg(test)]
pub(super) fn native_pick_nearest_line_candidate(
    layout: &NativePreparedLayout,
    data_store: &DataStore,
    series: &NativePreparedSeries,
    canvas_x: f64,
    canvas_y: f64,
    tolerance_px: f64,
) -> Option<Option<NativePickCandidate>> {
    native_pick_nearest_line_placement(layout, data_store, series, canvas_x, canvas_y, tolerance_px)
        .map(|placement| {
            placement.map(|placement| {
                native_pick_candidate_from_placement(data_store, series, placement)
            })
        })
}

pub(super) fn native_pick_nearest_line_placement(
    layout: &NativePreparedLayout,
    data_store: &DataStore,
    series: &NativePreparedSeries,
    canvas_x: f64,
    canvas_y: f64,
    tolerance_px: f64,
) -> Option<Option<NativeNearestPlacement>> {
    if series.mark != MarkKind::Line || !canvas_x.is_finite() || !canvas_y.is_finite() {
        return None;
    }
    let increasing = match series.x_direction {
        Some(1) => true,
        Some(-1) => false,
        _ => return None,
    };
    let line_envelope = series.line_envelope.as_ref()?;
    let access = native_series_coordinate_access(layout, data_store, series)?;
    let x_scale = access.x_scale;
    let y_values = &series.y_column;
    let length = access.length.min(y_values.length());
    if length == 0 {
        return Some(None);
    }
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
    let (visible_start, visible_end) =
        access
            .x_column
            .x_index_range(length, x0.min(x1), x0.max(x1), increasing, true);
    let scan_start = visible_start.saturating_sub(1);
    let scan_end = (visible_end + 1).min(length);
    if scan_start >= scan_end {
        return Some(None);
    }

    // Choose the cheaper of the two exact-equivalent searches for this series.
    // The segment scan costs one test per sample in the bracket; the envelope
    // search costs one range query per pixel column the bracket covers. Taking
    // the smaller bounds every series at O(tolerance_px) whatever the zoom,
    // without spending a budget shared across the pick: a shared budget makes
    // a series' path depend on how many series preceded it, which is what
    // turned a mid-range zoom into a cliff.
    let start_column = left.floor() as i64 - 1;
    let end_column = right.ceil() as i64 + 1;
    let column_span = end_column.saturating_sub(start_column).max(0) as usize;
    let scan_length = scan_end - scan_start;
    if scan_length <= column_span.saturating_mul(HOVER_ENVELOPE_COLUMN_SEGMENT_COST) {
        let mut best = None;
        native_update_line_segment_range(
            &mut best, layout, series, scan_start, scan_end, canvas_x, canvas_y,
        );
        return Some(native_filter_nearest_placement(best, tolerance_px));
    }

    let mut best = None;
    let mut previous_range: Option<(usize, usize)> = None;
    for column in start_column..end_column {
        let column_left = (column as f64).max(left).min(range_max);
        let column_right = ((column + 1) as f64).min(right).max(range_min);
        if column_left > column_right {
            continue;
        }
        let column_x0 = inverse_interpolate_scale_position(column_left, x_scale);
        let column_x1 = inverse_interpolate_scale_position(column_right, x_scale);
        let (start, end) = access.x_column.x_index_range(
            length,
            column_x0.min(column_x1),
            column_x0.max(column_x1),
            increasing,
            true,
        );
        let start = start.max(visible_start).min(length);
        let end = end.min(visible_end).min(length);
        if start >= end || previous_range == Some((start, end)) {
            continue;
        }
        previous_range = Some((start, end));

        let Some(min_max) = line_envelope.query(|index| y_values.value_at(index), start, end)
        else {
            continue;
        };
        if !native_envelope_may_reach_pointer(
            min_max,
            access.y_scale,
            series,
            column_left,
            column_right,
            canvas_x,
            canvas_y,
            tolerance_px,
        ) {
            continue;
        }
        native_update_envelope_vertex_candidates(
            &mut best, layout, data_store, series, &access, min_max, start, end, canvas_x, canvas_y,
        );
    }

    // Envelope extrema bound the dense search, but they need not include the
    // sample nearest the pointer's exact x coordinate. Always fold that small
    // local neighborhood into the result so dense and direct scans agree at
    // supplied samples and on nearby marker geometry.
    let target_x = inverse_interpolate_scale_position(canvas_x, x_scale);
    let nearest_indexes = access
        .x_column
        .nearest_x_indexes(length, target_x, increasing);
    if let Some(nearest_indexes) = nearest_indexes {
        for index in nearest_indexes {
            native_update_nearest_x_vertices(
                &mut best, layout, data_store, series, &access, index, length, canvas_x, canvas_y,
            );
        }
    }
    Some(native_filter_nearest_placement(best, tolerance_px))
}

#[allow(clippy::too_many_arguments)]
fn native_envelope_may_reach_pointer(
    min_max: MinMax,
    y_scale: &NativePreparedScale,
    series: &NativePreparedSeries,
    column_left: f64,
    column_right: f64,
    canvas_x: f64,
    canvas_y: f64,
    tolerance_px: f64,
) -> bool {
    // Envelope values are stored as f32. Expand them by one f32 epsilon before
    // projecting so this lower-bound test cannot reject a segment because its
    // rounded envelope was microscopically narrower than the source values.
    let min = f64::from(min_max.min);
    let max = f64::from(min_max.max);
    let magnitude = min.abs().max(max.abs()).max(1.0);
    let data_padding = magnitude * f64::from(f32::EPSILON);
    let y0 = interpolate_scale_position(min - data_padding, y_scale);
    let y1 = interpolate_scale_position(max + data_padding, y_scale);
    if !y0.is_finite() || !y1.is_finite() {
        return true;
    }
    let marker_padding = if series.show_markers {
        f64::from(series.marker_radius)
    } else {
        0.0
    };
    native_distance_to_rect(
        canvas_x,
        canvas_y,
        column_left,
        column_right,
        y0.min(y1) - marker_padding,
        y0.max(y1) + marker_padding,
    ) <= tolerance_px
}

// Candidate updates share prepared state, series bounds, and pointer coordinates.
#[allow(clippy::too_many_arguments)]
pub(super) fn native_update_line_segment_range(
    best: &mut Option<NativeNearestPlacement>,
    layout: &NativePreparedLayout,
    series: &NativePreparedSeries,
    start: usize,
    end: usize,
    canvas_x: f64,
    canvas_y: f64,
) {
    let Some(x_scale) = layout.scales.get(series.x_scale_index) else {
        return;
    };
    let Some(y_scale) = layout.scales.get(series.y_scale_index) else {
        return;
    };
    // Resolved once per range: looking the columns up per index made every
    // segment test pay two hash lookups keyed by field id, which dominated the
    // scan for wide brackets.
    let x_column = &series.x_column;
    let y_column = &series.y_column;
    let mut previous = None;
    for index in start..end {
        let Some(point) =
            native_segment_pick_point_from_columns(x_column, y_column, x_scale, y_scale, index)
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
    best: &mut Option<NativeNearestPlacement>,
    layout: &NativePreparedLayout,
    data_store: &DataStore,
    series: &NativePreparedSeries,
    access: &NativeSeriesCoordinateAccess<'_>,
    index: usize,
    length: usize,
    canvas_x: f64,
    canvas_y: f64,
) {
    let start = index.saturating_sub(2);
    let end = (index + 3).min(length);
    for index in start..end {
        native_update_nearest_point_candidate(
            best, layout, data_store, series, access, index, canvas_x, canvas_y,
        );
    }
}

// Candidate updates share prepared state, envelope bounds, and pointer coordinates.
#[allow(clippy::too_many_arguments)]
pub(super) fn native_update_envelope_vertex_candidates(
    best: &mut Option<NativeNearestPlacement>,
    layout: &NativePreparedLayout,
    data_store: &DataStore,
    series: &NativePreparedSeries,
    access: &NativeSeriesCoordinateAccess<'_>,
    min_max: MinMax,
    start: usize,
    end: usize,
    canvas_x: f64,
    canvas_y: f64,
) {
    native_update_nearest_point_candidate(
        best, layout, data_store, series, access, start, canvas_x, canvas_y,
    );
    native_update_nearest_point_candidate(
        best,
        layout,
        data_store,
        series,
        access,
        end - 1,
        canvas_x,
        canvas_y,
    );
    native_update_nearest_point_candidate(
        best,
        layout,
        data_store,
        series,
        access,
        min_max.min_index,
        canvas_x,
        canvas_y,
    );
    native_update_nearest_point_candidate(
        best,
        layout,
        data_store,
        series,
        access,
        min_max.max_index,
        canvas_x,
        canvas_y,
    );
}

fn native_segment_pick_point_from_columns(
    x_column: &StoredColumn,
    y_column: &StoredColumn,
    x_scale: &NativePreparedScale,
    y_scale: &NativePreparedScale,
    index: usize,
) -> Option<NativeSegmentPickPoint> {
    let x = x_column.value_at(index);
    let y = y_column.value_at(index);
    if !x.is_finite() || !y.is_finite() {
        return None;
    }
    let canvas_x = interpolate_scale_position(x, x_scale);
    let canvas_y = interpolate_scale_position(y, y_scale);
    (canvas_x.is_finite() && canvas_y.is_finite()).then_some(NativeSegmentPickPoint {
        index,
        x,
        y,
        canvas_x,
        canvas_y,
    })
}

pub(super) fn native_update_best_segment_candidate(
    best: &mut Option<NativeNearestPlacement>,
    series: &NativePreparedSeries,
    start: NativeSegmentPickPoint,
    end: NativeSegmentPickPoint,
    canvas_x: f64,
    canvas_y: f64,
) {
    if series.curve != LineCurve::Linear {
        let corner = if series.curve == LineCurve::StepBefore {
            NativeSegmentPickPoint {
                index: end.index,
                x: start.x,
                y: end.y,
                canvas_x: start.canvas_x,
                canvas_y: end.canvas_y,
            }
        } else {
            NativeSegmentPickPoint {
                index: end.index,
                x: end.x,
                y: start.y,
                canvas_x: end.canvas_x,
                canvas_y: start.canvas_y,
            }
        };
        native_update_best_linear_segment_candidate(best, start, corner, canvas_x, canvas_y);
        native_update_best_linear_segment_candidate(best, corner, end, canvas_x, canvas_y);
        return;
    }
    native_update_best_linear_segment_candidate(best, start, end, canvas_x, canvas_y);
}

fn native_update_best_linear_segment_candidate(
    best: &mut Option<NativeNearestPlacement>,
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
    if best
        .as_ref()
        .is_some_and(|current| distance_px >= current.distance_px)
    {
        return;
    }
    let placement = NativeNearestPlacement {
        index,
        x,
        y,
        distance_px,
        canvas_x: candidate_canvas_x,
        canvas_y: candidate_canvas_y,
        geometry: NativePlacementGeometry::Segment {
            start_index: start.index,
            end_index: end.index,
            t,
        },
    };

    if native_should_replace_nearest_placement(best, &placement) {
        *best = Some(placement);
    }
}

#[allow(clippy::too_many_arguments)]
pub(super) fn native_update_nearest_point_candidate(
    best: &mut Option<NativeNearestPlacement>,
    layout: &NativePreparedLayout,
    data_store: &DataStore,
    series: &NativePreparedSeries,
    access: &NativeSeriesCoordinateAccess<'_>,
    index: usize,
    canvas_x: f64,
    canvas_y: f64,
) {
    let Some(coordinate) = native_series_coordinate_from_access(access, index) else {
        return;
    };
    let distance_px = native_mark_distance_px(
        layout,
        data_store,
        series,
        index,
        coordinate.canvas_x,
        coordinate.canvas_y,
        canvas_x,
        canvas_y,
    );
    if !distance_px.is_finite() {
        return;
    }
    if best
        .as_ref()
        .is_none_or(|current| distance_px < current.distance_px)
    {
        *best = Some(NativeNearestPlacement {
            index,
            x: coordinate.x,
            y: coordinate.y,
            distance_px,
            canvas_x: coordinate.canvas_x,
            canvas_y: coordinate.canvas_y,
            geometry: NativePlacementGeometry::Point,
        });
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
        MarkKind::Line
        | MarkKind::Interval
        | MarkKind::Heatmap
        | MarkKind::Pie
        | MarkKind::Radar
        | MarkKind::Radial
        | MarkKind::PolarBar
        | MarkKind::Candlestick
        | MarkKind::Ohlc
        | MarkKind::Boxplot
        | MarkKind::Errorbar => center_distance,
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
            let baseline = interpolate_scale_position(
                native_series_baseline_value(data_store, series, index),
                y_scale,
            );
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
            let baseline = interpolate_scale_position(
                native_series_baseline_value(data_store, series, index),
                y_scale,
            );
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

pub(super) fn native_should_replace_nearest_placement(
    current: &Option<NativeNearestPlacement>,
    placement: &NativeNearestPlacement,
) -> bool {
    current
        .as_ref()
        .map(|current| placement.distance_px < current.distance_px)
        .unwrap_or(true)
}

pub(super) fn native_filter_nearest_placement(
    placement: Option<NativeNearestPlacement>,
    tolerance_px: f64,
) -> Option<NativeNearestPlacement> {
    placement.filter(|placement| placement.distance_px <= tolerance_px)
}

pub(super) fn native_pick_nearest_series_placement(
    layout: &NativePreparedLayout,
    data_store: &DataStore,
    series: &NativePreparedSeries,
    indexes: std::ops::Range<usize>,
    canvas_x: f64,
    canvas_y: f64,
    tolerance_px: f64,
) -> Option<NativeNearestPlacement> {
    let access = native_series_coordinate_access(layout, data_store, series)?;
    let domains = (series.mark == MarkKind::Scatter).then(|| {
        let reach = tolerance_px + f64::from(series.marker_radius);
        let x = native_pick_x_tolerance_domain(canvas_x, reach, access.x_scale);
        let y = native_pick_x_tolerance_domain(canvas_y, reach, access.y_scale);
        (
            [x[0].next_down(), x[1].next_up()],
            [y[0].next_down(), y[1].next_up()],
        )
    });
    let mut best: Option<NativeNearestPlacement> = None;
    for index in indexes {
        let coordinate = if let Some((x_domain, y_domain)) = domains {
            if index >= access.length {
                continue;
            }
            // Coarse unsorted-X blocks can overlap a narrow pointer window
            // while none of their original values do. Reject before reading Y
            // or projecting, without changing exact marker-distance semantics.
            let x = access.x_column.value_at(index);
            if !x.is_finite()
                || (!access.x_scale.scale.clamp
                    && x_domain.iter().all(|v| v.is_finite())
                    && (x < x_domain[0] || x > x_domain[1]))
            {
                continue;
            }
            let y = access.y_column.value_at(index);
            if !y.is_finite()
                || (!access.y_scale.scale.clamp
                    && y_domain.iter().all(|v| v.is_finite())
                    && (y < y_domain[0] || y > y_domain[1]))
            {
                continue;
            }
            native_series_coordinate_from_values(&access, x, y)
        } else {
            native_series_coordinate_from_access(&access, index)
        };
        let Some(coordinate) = coordinate else {
            continue;
        };
        let distance_px = native_mark_distance_px(
            layout,
            data_store,
            series,
            index,
            coordinate.canvas_x,
            coordinate.canvas_y,
            canvas_x,
            canvas_y,
        );
        if distance_px > tolerance_px {
            continue;
        }
        if best
            .as_ref()
            .map(|current| distance_px < current.distance_px)
            .unwrap_or(true)
        {
            best = Some(NativeNearestPlacement {
                index,
                x: coordinate.x,
                y: coordinate.y,
                distance_px,
                canvas_x: coordinate.canvas_x,
                canvas_y: coordinate.canvas_y,
                geometry: NativePlacementGeometry::Point,
            });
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
    native_pick_series_sample_x_candidate_accelerated_search(
        layout,
        data_store,
        series,
        canvas_x,
        tolerance_px,
    )
}

pub(super) fn native_pick_series_sample_x_candidate_accelerated_search(
    layout: &NativePreparedLayout,
    data_store: &DataStore,
    series: &NativePreparedSeries,
    canvas_x: f64,
    tolerance_px: f64,
) -> NativeXCandidateSearch {
    let Some(x_scale) = native_scale(layout, &series.pane_id, &series.x_axis_id) else {
        return NativeXCandidateSearch::Unsupported;
    };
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

pub(super) fn native_pick_series_exact_x_candidate(
    layout: &NativePreparedLayout,
    data_store: &DataStore,
    series: &NativePreparedSeries,
    target_x: f64,
    canvas_y: f64,
) -> Option<NativePickCandidate> {
    let x_scale = native_scale(layout, &series.pane_id, &series.x_axis_id)?;
    let target_canvas_x = interpolate_scale_position(target_x, x_scale);
    if !target_canvas_x.is_finite() {
        return None;
    }
    let mut best: Option<NativePickCandidate> = None;
    let mut consider = |index| {
        let Some(candidate) = native_series_point(layout, data_store, series, index) else {
            return;
        };
        if !native_same_data_x(candidate.item.x, target_x) {
            return;
        }
        if native_should_replace_shared_x_candidate(&best, &candidate, target_canvas_x, canvas_y) {
            best = Some(candidate);
        }
    };

    match series.x_direction {
        Some(1) | Some(-1) => {
            let increasing = series.x_direction == Some(1);
            for index in data_store.series_nearest_x_indexes(
                &series.x_field_id,
                series.length,
                target_x,
                increasing,
            )? {
                consider(index);
            }
        }
        _ => {
            if let Some(x_pick_index) = &series.x_pick_index {
                x_pick_index.visit_overlapping_blocks(
                    [target_x, target_x],
                    series.length,
                    |indexes| {
                        for index in indexes {
                            consider(index);
                        }
                    },
                );
            } else {
                for index in 0..series.length {
                    consider(index);
                }
            }
        }
    }
    best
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
            data_store,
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
    let step_point = match series.curve {
        LineCurve::StepBefore if nearest.index > neighbor.index => nearest,
        LineCurve::StepBefore => neighbor,
        _ if nearest.index < neighbor.index => nearest,
        _ => neighbor,
    };
    let y = if series.curve != LineCurve::Linear {
        step_point.y
    } else {
        nearest.y + (neighbor.y - nearest.y) * t
    };
    if !y.is_finite() {
        return None;
    }
    let index = if series.curve != LineCurve::Linear {
        step_point.index
    } else if (target_x - nearest.x).abs() <= (target_x - neighbor.x).abs() {
        nearest.index
    } else {
        neighbor.index
    };
    native_series_candidate_from_xy(layout, data_store, series, index, target_x, y, 0.0)
}

#[derive(Clone, Copy)]
pub(super) struct NativeSeriesXy {
    index: usize,
    x: f64,
    y: f64,
}

pub(super) fn native_finite_series_xy(
    _data_store: &DataStore,
    series: &NativePreparedSeries,
    index: usize,
) -> Option<NativeSeriesXy> {
    let x = series.x_column.value_at(index);
    let y = series.y_column.value_at(index);
    (x.is_finite() && y.is_finite()).then_some(NativeSeriesXy { index, x, y })
}

pub(super) fn native_series_candidate_from_xy(
    layout: &NativePreparedLayout,
    data_store: &DataStore,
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
            native_point_geometry(data_store, series, index),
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
        color: None,
        canvas_x: None,
        canvas_y: None,
        values: None,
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

pub(super) fn native_point_geometry(
    data_store: &DataStore,
    series: &NativePreparedSeries,
    index: usize,
) -> NativePickGeometry {
    match series.mark {
        MarkKind::Bar => NativePickGeometry::Bar {
            baseline: series.baseline,
            width: series.bar_width,
        },
        MarkKind::Area => NativePickGeometry::Area {
            baseline: native_series_baseline_value(data_store, series, index),
        },
        _ => NativePickGeometry::Point,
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
    if let Some(data) = native_mark_series(layout, series) {
        if let Some(grid) = &data.grid {
            return grid
                .row(index)
                .map(|row| native_extended_point(layout, series, data, &row, 0.0));
        }
        return data
            .rows
            .binary_search_by_key(&index, |row| row.index)
            .ok()
            .map(|i| native_extended_point(layout, series, data, &data.rows[i], 0.0));
    }
    let coordinate = native_series_coordinate(layout, data_store, series, index)?;
    Some(native_pick_candidate_from_coordinate(
        data_store, series, index, coordinate, 0.0,
    ))
}

/// Builds the owned pick item for a placement that survived the whole search.
pub(super) fn native_pick_candidate_from_placement(
    data_store: &DataStore,
    series: &NativePreparedSeries,
    placement: NativeNearestPlacement,
) -> NativePickCandidate {
    let (geometry, provenance) = match placement.geometry {
        NativePlacementGeometry::Point => (
            native_point_geometry(data_store, series, placement.index),
            native_index_provenance(series, placement.index),
        ),
        NativePlacementGeometry::Segment {
            start_index,
            end_index,
            t,
        } => (
            NativePickGeometry::Segment {
                start_index,
                end_index,
                t,
            },
            native_segment_provenance(series, start_index, end_index),
        ),
    };
    NativePickCandidate {
        item: native_pick_item(
            series,
            placement.index,
            placement.x,
            placement.y,
            placement.distance_px,
            geometry,
            provenance,
        ),
        canvas_x: placement.canvas_x,
        canvas_y: placement.canvas_y,
    }
}

fn native_pick_candidate_from_coordinate(
    data_store: &DataStore,
    series: &NativePreparedSeries,
    index: usize,
    coordinate: NativeSeriesCoordinate,
    distance_px: f64,
) -> NativePickCandidate {
    NativePickCandidate {
        item: native_pick_item(
            series,
            index,
            coordinate.x,
            coordinate.y,
            distance_px,
            native_point_geometry(data_store, series, index),
            native_index_provenance(series, index),
        ),
        canvas_x: coordinate.canvas_x,
        canvas_y: coordinate.canvas_y,
    }
}

pub(super) fn native_series_coordinate(
    layout: &NativePreparedLayout,
    data_store: &DataStore,
    series: &NativePreparedSeries,
    index: usize,
) -> Option<NativeSeriesCoordinate> {
    let access = native_series_coordinate_access(layout, data_store, series)?;
    native_series_coordinate_from_access(&access, index)
}

pub(super) fn native_series_coordinate_access<'a>(
    layout: &'a NativePreparedLayout,
    _data_store: &'a DataStore,
    series: &'a NativePreparedSeries,
) -> Option<NativeSeriesCoordinateAccess<'a>> {
    let x_scale = layout.scales.get(series.x_scale_index)?;
    let y_scale = layout.scales.get(series.y_scale_index)?;
    let x_column = &series.x_column;
    let y_column = &series.y_column;
    let length = series.length.min(x_column.length()).min(y_column.length());
    Some(NativeSeriesCoordinateAccess {
        x_scale,
        y_scale,
        x_column,
        y_column,
        length,
    })
}

pub(super) fn native_series_coordinate_from_access(
    access: &NativeSeriesCoordinateAccess<'_>,
    index: usize,
) -> Option<NativeSeriesCoordinate> {
    if index >= access.length {
        return None;
    }
    let x = access.x_column.value_at(index);
    let y = access.y_column.value_at(index);
    native_series_coordinate_from_values(access, x, y)
}

/// Project already-validated source candidates without reading packed columns
/// a second time after native index and viewport rejection.
pub(super) fn native_series_coordinate_from_values(
    access: &NativeSeriesCoordinateAccess<'_>,
    x: f64,
    y: f64,
) -> Option<NativeSeriesCoordinate> {
    if !x.is_finite() || !y.is_finite() {
        return None;
    }
    let canvas_x = interpolate_scale_position(x, access.x_scale);
    let canvas_y = interpolate_scale_position(y, access.y_scale);
    if !canvas_x.is_finite() || !canvas_y.is_finite() {
        return None;
    }
    Some(NativeSeriesCoordinate {
        x,
        y,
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
