//! Prepared layout, native ticks, and axis-domain interaction proposals.

use super::*;

#[cfg(test)]
pub(super) fn validate_native_render_input(
    input: &NativeRenderInput,
    data_store: &DataStore,
) -> KvickResult<NativeRenderInputSummary> {
    validate_and_prepare_native_render_input(input, data_store, None).map(|(summary, _)| summary)
}

pub(super) fn validate_and_prepare_native_render_input(
    input: &NativeRenderInput,
    data_store: &DataStore,
    previous_layout: Option<&NativePreparedLayout>,
) -> KvickResult<(NativeRenderInputSummary, NativePreparedLayout)> {
    if let Some(surface) = &input.surface {
        validate_native_surface(surface)?;
    }

    let mut field_ids = HashSet::new();
    let mut field_lengths = HashMap::new();
    for field in &input.data.fields {
        validate_native_data_field(field, data_store)?;
        if !field_ids.insert(field.field_id.as_str()) {
            return Err(KvickError::message(format!(
                "Native render input contains duplicate data field {}",
                field.field_id
            )));
        }
        field_lengths.insert(field.field_id.as_str(), field.length);
    }

    let mut axes_by_id = HashMap::new();
    for axis in &input.axes {
        validate_native_axis(axis)?;
        if axes_by_id.insert(axis.id.as_str(), axis).is_some() {
            return Err(KvickError::message(format!(
                "Native render input contains duplicate axis {}",
                axis.id
            )));
        }
    }

    for (axis_id, domain) in &input.axis_domains {
        if !axes_by_id.contains_key(axis_id.as_str()) {
            return Err(KvickError::message(format!(
                "Native render input contains domain for unknown axis {axis_id}"
            )));
        }
        validate_native_axis_domain(axis_id, domain)?;
    }
    for axis in &input.axes {
        if !input.axis_domains.contains_key(axis.id.as_str()) {
            return Err(KvickError::message(format!(
                "Native render input is missing a resolved domain for axis {}",
                axis.id
            )));
        }
    }

    let mut panes_by_id = HashMap::new();
    for pane in &input.panes {
        validate_native_pane(pane, &axes_by_id)?;
        if panes_by_id.insert(pane.id.as_str(), pane).is_some() {
            return Err(KvickError::message(format!(
                "Native render input contains duplicate pane {}",
                pane.id
            )));
        }
    }

    let mut measured_panes = HashSet::new();
    for rect in &input.plot_rects {
        validate_native_plot_rect(rect, &panes_by_id)?;
        if !measured_panes.insert(rect.pane_id.as_str()) {
            return Err(KvickError::message(format!(
                "Native render input contains duplicate plot rect for pane {}",
                rect.pane_id
            )));
        }
    }

    let mut series_by_id = HashSet::new();
    let mut visible_series_count = 0;
    for series in &input.series {
        validate_native_series(series, &field_lengths, &axes_by_id, &panes_by_id)?;
        if !series_by_id.insert(series.id.as_str()) {
            return Err(KvickError::message(format!(
                "Native render input contains duplicate series {}",
                series.id
            )));
        }
        let expected_visible = input
            .series_visibility
            .get(series.id.as_str())
            .copied()
            .unwrap_or(true);
        if series.visible != expected_visible {
            return Err(KvickError::message(format!(
                "Native render input series {} visible flag does not match seriesVisibility",
                series.id
            )));
        }
        if series.visible {
            visible_series_count += 1;
        }
    }
    for series_id in input.series_visibility.keys() {
        if !series_by_id.contains(series_id.as_str()) {
            return Err(KvickError::message(format!(
                "Native render input contains visibility for unknown series {series_id}"
            )));
        }
    }

    let layout = prepare_native_layout_with_previous(input, data_store, previous_layout)?;
    let summary = NativeRenderInputSummary {
        pane_count: input.panes.len(),
        measured_pane_count: measured_panes.len(),
        axis_count: input.axes.len(),
        scale_count: layout.scales.len(),
        series_count: input.series.len(),
        prepared_series_count: layout.series.len(),
        visible_series_count,
        bounded_series_count: layout
            .series
            .iter()
            .filter(|series| series.bounds.is_some())
            .count(),
        data_extent_axis_count: layout.axis_extents.len(),
        registered_field_count: field_ids.len(),
        row_count: input.data.row_count,
    };
    Ok((summary, layout))
}

#[cfg(test)]
pub(super) fn prepare_native_layout(
    input: &NativeRenderInput,
    data_store: &DataStore,
) -> KvickResult<NativePreparedLayout> {
    prepare_native_layout_with_previous(input, data_store, None)
}

pub(super) fn prepare_native_layout_with_previous(
    input: &NativeRenderInput,
    data_store: &DataStore,
    previous_layout: Option<&NativePreparedLayout>,
) -> KvickResult<NativePreparedLayout> {
    let mark_data = prepare_native_marks(input, data_store, previous_layout)?;
    let panes_by_id: HashMap<&str, &NativeRenderPane> = input
        .panes
        .iter()
        .map(|pane| (pane.id.as_str(), pane))
        .collect();
    let axes_by_id: HashMap<&str, &NativeRenderAxis> = input
        .axes
        .iter()
        .map(|axis| (axis.id.as_str(), axis))
        .collect();
    let mut prepared_panes = Vec::new();
    let mut prepared_scales = Vec::new();
    let mut scale_keys = HashSet::new();

    for rect in &input.plot_rects {
        let pane = panes_by_id.get(rect.pane_id.as_str()).ok_or_else(|| {
            KvickError::message(format!(
                "Native render input plot rect references unknown pane {}",
                rect.pane_id
            ))
        })?;
        prepared_panes.push(NativePreparedPane {
            pane_id: rect.pane_id.clone(),
            rect: [rect.x, rect.y, rect.width, rect.height],
        });

        for axis_id in &pane.x_axes {
            let axis = axes_by_id.get(axis_id.as_str()).ok_or_else(|| {
                KvickError::message(format!(
                    "Native render input pane {} references unknown axis {axis_id}",
                    pane.id
                ))
            })?;
            let domain = input.axis_domains.get(axis_id).ok_or_else(|| {
                KvickError::message(format!(
                    "Native render input is missing a resolved domain for axis {axis_id}",
                ))
            })?;
            prepared_scales.push(NativePreparedScale {
                constrain_to_data: axis.constrain_to_data,
                reset_domain: axis.reset_domain,
                category_count: axis.category_count,
                pane_id: rect.pane_id.clone(),
                axis_id: axis_id.clone(),
                dimension: "x".to_string(),
                kind: axis.kind,
                side: axis.side.clone(),
                tick_count: axis.tick_count,
                tick_values: axis.tick_values.clone(),
                zero_line: axis.zero_line,
                scale: axis.scale,
                time_zone: axis.time_zone.as_deref().map(Arc::from),
                domain: domain.domain,
                range: [rect.x, rect.x + rect.width],
                orthogonal_range: [rect.y + rect.height, rect.y],
            });
            scale_keys.insert((rect.pane_id.as_str(), axis_id.as_str()));
        }

        for axis_id in &pane.y_axes {
            let axis = axes_by_id.get(axis_id.as_str()).ok_or_else(|| {
                KvickError::message(format!(
                    "Native render input pane {} references unknown axis {axis_id}",
                    pane.id
                ))
            })?;
            let domain = input.axis_domains.get(axis_id).ok_or_else(|| {
                KvickError::message(format!(
                    "Native render input is missing a resolved domain for axis {axis_id}",
                ))
            })?;
            prepared_scales.push(NativePreparedScale {
                constrain_to_data: axis.constrain_to_data,
                reset_domain: axis.reset_domain,
                category_count: axis.category_count,
                pane_id: rect.pane_id.clone(),
                axis_id: axis_id.clone(),
                dimension: "y".to_string(),
                kind: axis.kind,
                side: axis.side.clone(),
                tick_count: axis.tick_count,
                tick_values: axis.tick_values.clone(),
                zero_line: axis.zero_line,
                scale: axis.scale,
                time_zone: axis.time_zone.as_deref().map(Arc::from),
                domain: domain.domain,
                range: [rect.y + rect.height, rect.y],
                orthogonal_range: [rect.x, rect.x + rect.width],
            });
            scale_keys.insert((rect.pane_id.as_str(), axis_id.as_str()));
        }
    }

    let measured_panes: HashSet<&str> = input
        .plot_rects
        .iter()
        .map(|rect| rect.pane_id.as_str())
        .collect();
    let previous_by_id: HashMap<&str, (&NativePreparedSeries, NativeScaleSpec)> = previous_layout
        .into_iter()
        .flat_map(|layout| {
            let scale = |series: &NativePreparedSeries| layout.scales[series.x_scale_index].scale;
            layout
                .series
                .iter()
                .map(move |series| (series, scale(series)))
        })
        .map(|(series, scale)| (series.series_id.as_str(), (series, scale)))
        .collect();
    let mut prepared_series = Vec::new();
    let mut pixel_mark_padding = false;
    let mut axis_bounds: HashMap<&str, NativeAxisBoundsBuilder> = HashMap::new();
    for series in input.series.iter().filter(|series| series.visible) {
        if !measured_panes.contains(series.pane.as_str()) {
            continue;
        }
        if !scale_keys.contains(&(series.pane.as_str(), series.x_axis.as_str())) {
            return Err(KvickError::message(format!(
                "Native render input series {} is missing prepared x scale {} in pane {}",
                series.id, series.x_axis, series.pane
            )));
        }
        if !scale_keys.contains(&(series.pane.as_str(), series.y_axis.as_str())) {
            return Err(KvickError::message(format!(
                "Native render input series {} is missing prepared y scale {} in pane {}",
                series.id, series.y_axis, series.pane
            )));
        }
        let x_revision = data_store
            .column_revision(&series.x)
            .ok_or_else(|| KvickError::message(format!("Column {} is not registered", series.x)))?;
        let y_revision = data_store
            .column_revision(&series.y)
            .ok_or_else(|| KvickError::message(format!("Column {} is not registered", series.y)))?;
        let x_scale_index = prepared_scales
            .iter()
            .position(|scale| scale.pane_id == series.pane && scale.axis_id == series.x_axis)
            .expect("validated series should have a prepared x scale");
        let y_scale_index = prepared_scales
            .iter()
            .position(|scale| scale.pane_id == series.pane && scale.axis_id == series.y_axis)
            .expect("validated series should have a prepared y scale");
        let x_column = data_store
            .columns
            .get(&series.x)
            .expect("validated series should have a registered x column")
            .clone();
        let y_column = data_store
            .columns
            .get(&series.y)
            .expect("validated series should have a registered y column")
            .clone();
        pixel_mark_padding |= matches!(
            series.mark,
            MarkKind::Scatter
                | MarkKind::Bar
                | MarkKind::Candlestick
                | MarkKind::Ohlc
                | MarkKind::Boxplot
                | MarkKind::Errorbar
        );
        let line_gaps = LineGaps::of(&prepared_scales[y_scale_index]);
        let previous = previous_by_id
            .get(series.id.as_str())
            .copied()
            .filter(|(previous, _)| previous.line_gaps == line_gaps);
        let previous_x_scale = previous.map(|(_, scale)| scale);
        let previous = previous.map(|(previous, _)| previous);
        let mut data_meta = if let Some(mark) = mark_data
            .as_ref()
            .and_then(|data| data.series.get(&series.id))
        {
            NativeSeriesDataMeta {
                bounds: mark.bounds,
                x_direction: mark
                    .grid
                    .as_ref()
                    .map(|grid| if grid.step > 0.0 { 1 } else { -1 }),
                x_pick_index: None,
                line_envelope: None,
                finite_runs: None,
            }
        } else {
            previous
                .and_then(|previous| {
                    native_reusable_series_data_meta(
                        previous,
                        series,
                        series.length,
                        x_revision,
                        y_revision,
                    )
                })
                .or_else(|| {
                    previous.and_then(|previous| {
                        native_appended_series_data_meta(
                            previous,
                            data_store,
                            series,
                            series.length,
                        )
                    })
                })
                .unwrap_or_else(|| {
                    data_store.series_data_meta(
                        &series.x,
                        &series.y,
                        series.length,
                        SeriesIndexes::of(series.mark),
                        line_gaps,
                    )
                })?
        };
        let x_scale = prepared_scales[x_scale_index].scale;
        let prepared = mark_data
            .as_ref()
            .and_then(|data| data.series.get(&series.id));
        let x_step = match series.mark {
            MarkKind::Bar => prepared.is_none(),
            MarkKind::Candlestick | MarkKind::Ohlc => {
                prepared.is_some_and(|data| data.options.width.is_none())
            }
            _ => false,
        }
        .then(|| {
            let before = previous
                .filter(|_| previous_x_scale == Some(x_scale))
                .filter(|previous| {
                    previous.mark == series.mark
                        && previous.x_field_id == series.x
                        && previous.y_field_id == series.y
                        && previous.length <= series.length
                        && previous.x_direction == data_meta.x_direction
                        && data_store.keeps_values_of(
                            &series.x,
                            previous.x_revision,
                            previous.length,
                        )
                        && data_store.keeps_values_of(
                            &series.y,
                            previous.y_revision,
                            previous.length,
                        )
                });
            match before {
                Some(before) if before.length == series.length => before.x_step,
                _ => DataStore::smallest_x_step(
                    &x_column,
                    &y_column,
                    before.map_or(0, |before| before.length)..series.length,
                    data_meta.x_direction,
                    x_scale,
                    before.and_then(|before| before.x_step),
                ),
            }
        })
        .flatten();
        // Reuse starts from the source bounds; the baseline below may change without new data.
        let data_bounds = data_meta.bounds;
        let extended_since = native_extended_since(previous, data_store, series);
        let baseline_values = series
            .baseline_field
            .as_deref()
            .map(|field| native_baseline_values(data_store, series, field, line_gaps, previous))
            .transpose()?;
        if let Some(baseline) = &baseline_values {
            data_meta.bounds = match (data_meta.bounds, baseline.meta.bounds) {
                (Some(mut bounds), Some(baseline)) => {
                    bounds.include_point(baseline.x_min, baseline.y_min);
                    bounds.include_point(baseline.x_max, baseline.y_max);
                    Some(bounds)
                }
                (bounds, baseline) => bounds.or(baseline),
            };
        } else if (series.mark == MarkKind::Area || series.mark == MarkKind::Bar)
            && let Some(mut bounds) = data_meta.bounds
        {
            let baseline = series
                .baseline
                .or(match series.mark {
                    MarkKind::Area => input.theme.marks.area.baseline,
                    MarkKind::Bar => input.theme.marks.bar.baseline,
                    _ => None,
                })
                .unwrap_or(0.0);
            // On a log axis, a baseline at zero lies below every value.
            let baseline = line_gaps.apply(baseline);
            bounds.y_min = bounds.y_min.min(baseline);
            bounds.y_max = bounds.y_max.max(baseline);
            data_meta.bounds = Some(bounds);
        }
        if let Some(mark) = mark_data
            .as_ref()
            .and_then(|data| data.series.get(&series.id))
        {
            data_meta.bounds = mark.bounds;
        }
        data_meta.bounds = data_meta.bounds.and_then(|bounds| {
            native_bounds_on_scales(
                bounds,
                [
                    prepared_scales[x_scale_index].scale.kind,
                    prepared_scales[y_scale_index].scale.kind,
                ],
                mark_data
                    .as_ref()
                    .and_then(|data| data.series.get(&series.id)),
                || {
                    data_store.lowest_positive_value(
                        &series.x,
                        series.length,
                        data_meta.x_direction,
                    )
                },
            )
        });
        if let Some(bounds) = data_meta.bounds {
            axis_bounds
                .entry(series.x_axis.as_str())
                .or_insert_with(|| NativeAxisBoundsBuilder::new("x"))
                .include_series(&series.id, bounds);
            axis_bounds
                .entry(series.y_axis.as_str())
                .or_insert_with(|| NativeAxisBoundsBuilder::new("y"))
                .include_series(&series.id, bounds);
        }
        if !series.point_styles.is_empty() {
            if series.mark != MarkKind::Scatter && !series.show_markers {
                return Err(KvickError::message(
                    "pointStyles requires scatter or line markers",
                ));
            }
            if series.point_styles.len() != series.length {
                return Err(KvickError::message(
                    "pointStyles must match the source row count",
                ));
            }
            for style in &series.point_styles {
                if style
                    .radius
                    .is_some_and(|v| !v.is_finite() || !(0.0..=4096.0).contains(&v))
                    || style
                        .opacity
                        .is_some_and(|v| !v.is_finite() || !(0.0..=1.0).contains(&v))
                    || style.color.is_some_and(|c| {
                        c.iter().any(|v| !v.is_finite() || !(0.0..=1.0).contains(v))
                    })
                {
                    return Err(KvickError::message("Invalid per-point marker style"));
                }
            }
        }
        let resolved_style = native_resolve_series_style(&input.theme, series);
        prepared_series.push(NativePreparedSeries {
            point_styles: Arc::new(series.point_styles.clone()),
            series_id: series.id.clone(),
            pane_id: series.pane.clone(),
            x_axis_id: series.x_axis.clone(),
            y_axis_id: series.y_axis.clone(),
            x_field_id: series.x.clone(),
            y_field_id: series.y.clone(),
            x_scale_index,
            y_scale_index,
            x_column,
            y_column,
            mark: series.mark,
            length: series.length,
            x_revision,
            y_revision,
            extended_since,
            bounds: data_meta.bounds,
            data_bounds,
            x_direction: data_meta.x_direction,
            x_pick_index: data_meta.x_pick_index,
            line_envelope: data_meta.line_envelope,
            line_gaps,
            finite_runs: data_meta.finite_runs,
            baseline_values,
            x_step,
            color: series.color,
            color_override: series.color_override,
            opacity: series.opacity,
            line_width: resolved_style.line_width,
            marker_radius: resolved_style.marker_radius,
            marker_shape: resolved_style.marker_shape,
            marker_stroke_width: resolved_style.marker_stroke_width,
            marker_stroke_color: resolved_style.marker_stroke_color,
            show_markers: series.show_markers
                || (series.mark == MarkKind::Line && input.theme.marks.line.markers.is_some()),
            bar_width: resolved_style.bar_width,
            bar_band: None,
            corner_radius: resolved_style.corner_radius,
            area_gradient: resolved_style.area_gradient,
            baseline: resolved_style.baseline,
            baseline_field: series.baseline_field.clone(),
            stacked: series.stacked,
            curve: match series.curve {
                LineCurve::Smooth
                    if series.length > smooth::MOST_ROWS || data_meta.x_direction.is_none() =>
                {
                    LineCurve::Linear
                }
                curve => curve,
            },
            stroke_dash: resolved_style.stroke_dash,
            stroke_join: resolved_style.stroke_join,
            fill_color: resolved_style.fill_color,
            stroke_color: resolved_style.stroke_color,
            fill_opacity: resolved_style.fill_opacity,
            stroke_opacity: resolved_style.stroke_opacity,
            area_line: resolved_style.area_line,
            provenance: data_store.provenance.get(&series.x).cloned(),
        });
    }
    let axis_extents: Vec<NativeAxisExtent> = input
        .axes
        .iter()
        .filter_map(|axis| {
            axis_bounds
                .remove(axis.id.as_str())
                .and_then(|bounds| bounds.into_extent(&axis.id, axis.kind, axis.scale.kind))
        })
        .collect();
    let extents_by_axis: HashMap<&str, &NativeAxisExtent> = axis_extents
        .iter()
        .map(|extent| (extent.axis_id.as_str(), extent))
        .collect();
    let mut resolved_axis_domains = HashMap::new();
    for axis in &input.axes {
        let intent = input.axis_domains.get(axis.id.as_str()).ok_or_else(|| {
            KvickError::message(format!(
                "Native render input is missing a domain intent for axis {}",
                axis.id
            ))
        })?;
        let extent = extents_by_axis.get(axis.id.as_str()).copied();
        // Padding depends only on scale type and pixel range, never on the
        // current domain, so fixed axes can report their data-following domain.
        let data_domain = extent
            .filter(|_| axis.kind != crate::axis_ticks::AxisKind::Category)
            .map(|extent| {
                let display_domain = native_value_axis_domain(
                    mark_data.as_deref(),
                    &prepared_scales,
                    &prepared_series,
                    axis.id.as_str(),
                    extent.domain,
                );
                if let Some(fraction) = axis.range_padding {
                    native_marks::padded_axis_domain(
                        &prepared_scales,
                        &prepared_series,
                        &axis.id,
                        fraction,
                    )
                    .unwrap_or(display_domain)
                } else if pixel_mark_padding {
                    native_mark_axis_domain(
                        mark_data.as_deref(),
                        &prepared_scales,
                        &prepared_series,
                        axis.id.as_str(),
                        display_domain,
                    )
                } else {
                    display_domain
                }
            });
        let resolved =
            if intent.source == "fixed" || axis.kind == crate::axis_ticks::AxisKind::Category {
                NativeResolvedAxisDomain {
                    source: intent.source.clone(),
                    domain: intent.domain,
                    source_detail: None,
                    contributors: extent
                        .map(|extent| extent.contributors.clone())
                        .unwrap_or_default(),
                    data_domain,
                }
            } else if let (Some(extent), Some(domain)) = (extent, data_domain) {
                NativeResolvedAxisDomain {
                    source: "data".to_string(),
                    domain,
                    source_detail: Some("data".to_string()),
                    contributors: extent.contributors.clone(),
                    data_domain,
                }
            } else {
                NativeResolvedAxisDomain {
                    source: "data".to_string(),
                    domain: if axis.scale.kind == NativeScaleType::Log {
                        [1.0, 10.0]
                    } else {
                        [0.0, 1.0]
                    },
                    source_detail: Some("fallback".to_string()),
                    contributors: Vec::new(),
                    data_domain: None,
                }
            };
        resolved_axis_domains.insert(axis.id.clone(), resolved);
    }
    for scale in &mut prepared_scales {
        let resolved = resolved_axis_domains
            .get(scale.axis_id.as_str())
            .ok_or_else(|| {
                KvickError::message(format!(
                    "Native render input is missing a resolved domain for axis {}",
                    scale.axis_id
                ))
            })?;
        scale.domain = resolved.domain;
        validate_native_scale_domain(scale)?;
    }

    let mut layout = NativePreparedLayout {
        source_columns: Arc::new(
            input
                .data
                .fields
                .iter()
                .map(|field| {
                    (
                        field.field_id.clone(),
                        data_store.columns[&field.field_id].clone(),
                    )
                })
                .collect(),
        ),
        mark_data,
        panes: prepared_panes,
        scales: prepared_scales,
        series: Arc::new(prepared_series),
        axis_extents: Arc::new(axis_extents),
        resolved_axis_domains: Arc::new(resolved_axis_domains),
        theme: input.theme.clone(),
        last_pixel_columns: Default::default(),
    };
    resolve_native_bar_bands(&mut layout);
    Ok(layout)
}

pub(super) fn native_reusable_series_data_meta(
    previous: &NativePreparedSeries,
    series: &NativeRenderSeries,
    length: usize,
    x_revision: u64,
    y_revision: u64,
) -> Option<KvickResult<NativeSeriesDataMeta>> {
    Some(previous)
        .filter(|previous| {
            previous.series_id == series.id
                && previous.x_field_id == series.x
                && previous.y_field_id == series.y
                && previous.mark == series.mark
                && previous.length == length
                && previous.x_revision == x_revision
                && previous.y_revision == y_revision
        })
        .map(|previous| {
            Ok(NativeSeriesDataMeta {
                bounds: previous.data_bounds,
                x_direction: previous.x_direction,
                x_pick_index: previous.x_pick_index.clone(),
                line_envelope: previous.line_envelope.clone(),
                finite_runs: previous.finite_runs.clone(),
            })
        })
}

pub(super) fn native_appended_series_data_meta(
    previous: &NativePreparedSeries,
    data_store: &DataStore,
    series: &NativeRenderSeries,
    length: usize,
) -> Option<KvickResult<NativeSeriesDataMeta>> {
    let previous = Some(previous).filter(|previous| {
        previous.series_id == series.id
            && previous.x_field_id == series.x
            && previous.y_field_id == series.y
            && previous.mark == series.mark
            && length >= previous.length
    })?;
    if !data_store.keeps_values_of(&series.x, previous.x_revision, previous.length)
        || !data_store.keeps_values_of(&series.y, previous.y_revision, previous.length)
    {
        return None;
    }
    let meta = NativeSeriesDataMeta {
        bounds: previous.data_bounds,
        x_direction: previous.x_direction,
        x_pick_index: previous.x_pick_index.clone(),
        line_envelope: previous.line_envelope.clone(),
        finite_runs: previous.finite_runs.clone(),
    };
    Some(data_store.series_data_meta_appended(
        [&series.x, &series.y],
        &meta,
        [previous.length, length],
        SeriesIndexes::of(series.mark),
        previous.line_gaps,
    ))
}

/// See `NativePreparedSeries::extended_since`.
fn native_extended_since(
    previous: Option<&NativePreparedSeries>,
    data_store: &DataStore,
    series: &NativeRenderSeries,
) -> [u64; 3] {
    let previous = previous.filter(|previous| {
        let baseline = previous.baseline_values.as_ref();
        previous.x_field_id == series.x
            && previous.y_field_id == series.y
            && previous.baseline_field == series.baseline_field
            && data_store.keeps_values_of(&series.x, previous.x_revision, previous.length)
            && data_store.keeps_values_of(&series.y, previous.y_revision, previous.length)
            && baseline
                .zip(series.baseline_field.as_deref())
                .is_none_or(|(values, field)| {
                    data_store.keeps_values_of(field, values.revision, values.length)
                })
    });
    previous.map_or_else(
        || {
            let fields = [
                Some(&series.x),
                Some(&series.y),
                series.baseline_field.as_ref(),
            ];
            fields.map(|field| {
                let revision = field.and_then(|field| data_store.column_revision(field));
                revision.unwrap_or_default()
            })
        },
        |previous| previous.extended_since,
    )
}

/// The other edge of an area between two fields. Only what is new gets read.
fn native_baseline_values(
    data_store: &DataStore,
    series: &NativeRenderSeries,
    field: &str,
    gaps: LineGaps,
    previous: Option<&NativePreparedSeries>,
) -> KvickResult<Arc<NativeBaselineValues>> {
    let missing = || KvickError::message(format!("Column {field} is not registered"));
    let revision = data_store.column_revision(field).ok_or_else(missing)?;
    let length = series
        .length
        .min(data_store.column_length(field).ok_or_else(missing)?);
    let before = previous
        .filter(|previous| {
            previous.x_field_id == series.x
                && previous.baseline_field.as_deref() == Some(field)
                && data_store.keeps_values_of(&series.x, previous.x_revision, previous.length)
        })
        .and_then(|previous| previous.baseline_values.as_ref())
        .filter(|before| {
            before.length <= length
                && data_store.keeps_values_of(field, before.revision, before.length)
        });
    if let Some(before) =
        before.filter(|before| before.length == length && before.revision == revision)
    {
        return Ok(before.clone());
    }
    let meta = match before {
        Some(before) => data_store.series_data_meta_appended(
            [&series.x, field],
            &before.meta,
            [before.length, length],
            SeriesIndexes::BASELINE,
            gaps,
        ),
        None => {
            data_store.series_data_meta(&series.x, field, length, SeriesIndexes::BASELINE, gaps)
        }
    }?;
    Ok(Arc::new(NativeBaselineValues {
        revision,
        length,
        meta,
    }))
}

/// A log axis has no place for zero and below, so it follows the values above.
fn native_bounds_on_scales(
    mut bounds: DataBounds,
    [x_kind, y_kind]: [NativeScaleType; 2],
    mark: Option<&native_marks::NativeMarkSeriesData>,
    lowest_x: impl FnOnce() -> Option<f64>,
) -> Option<DataBounds> {
    if x_kind == NativeScaleType::Log && bounds.x_min <= 0.0 {
        bounds.x_min = if mark.is_some() {
            mark?.lowest_edge(0)?
        } else {
            lowest_x()?
        };
    }
    if y_kind == NativeScaleType::Log && bounds.y_min <= 0.0 {
        bounds.y_min = mark?.lowest_edge(1)?;
    }
    (bounds.x_min <= bounds.x_max && bounds.y_min <= bounds.y_max).then_some(bounds)
}

pub(super) fn native_layout_with_preview_domains<'a>(
    layout: &'a NativePreparedLayout,
    preview_domains: Option<&HashMap<String, [f64; 2]>>,
) -> Cow<'a, NativePreparedLayout> {
    let Some(preview_domains) = preview_domains else {
        return Cow::Borrowed(layout);
    };
    if preview_domains.is_empty() {
        return Cow::Borrowed(layout);
    }

    let mut preview_layout = layout.clone();
    for scale in &mut preview_layout.scales {
        if let Some(domain) = preview_domains.get(&scale.axis_id) {
            scale.domain = *domain;
        }
    }
    resolve_native_bar_bands(&mut preview_layout);
    Cow::Owned(preview_layout)
}

pub(super) fn native_axis_ticks(
    layout: &NativePreparedLayout,
    pane_id: &str,
    axis_id: &str,
    requested_tick_count: Option<usize>,
) -> NativeAxisTicksResult {
    let Some(scale) = layout
        .scales
        .iter()
        .find(|scale| scale.pane_id == pane_id && scale.axis_id == axis_id)
    else {
        return NativeAxisTicksResult::inactive();
    };
    let tick_count = requested_tick_count
        .or(scale.tick_count)
        .unwrap_or_else(|| native_default_tick_count(scale));
    let ticks = native_scale_tick_values(scale, tick_count)
        .into_iter()
        .map(|value| native_axis_tick_position(value, scale))
        .collect();

    NativeAxisTicksResult {
        active: true,
        pane_id: Some(scale.pane_id.clone()),
        axis_id: Some(scale.axis_id.clone()),
        dimension: Some(scale.dimension.clone()),
        side: Some(scale.side.clone()),
        ticks: super::native_polar::polar_bar_ticks(layout, pane_id, axis_id).unwrap_or(ticks),
    }
}

pub(super) fn native_default_tick_count(scale: &NativePreparedScale) -> usize {
    let span = (scale.range[1] - scale.range[0]).abs();
    if scale.dimension == "x" {
        // Two would often leave a time axis with a single one.
        let fewest = if span < 160.0 { 2 } else { 3 };
        ((span / 100.0).floor() as usize + 1).clamp(fewest, 8)
    } else if scale.category_count.is_some() {
        // Names have the height of a line of text.
        ((span / 18.0).floor() as usize).clamp(2, 16)
    } else {
        ((span / 56.0).floor() as usize + 1).clamp(2, 8)
    }
}

pub(super) fn native_axis_tick_position(value: f64, scale: &NativePreparedScale) -> NativeAxisTick {
    let position = interpolate_scale_position(value, scale);
    let [orthogonal_min, orthogonal_max] = scale.orthogonal_range;
    let (x, y) = if scale.dimension == "x" {
        let y = if scale.side == "top" {
            orthogonal_max
        } else {
            orthogonal_min
        };
        (position, y)
    } else {
        let x = if scale.side == "left" {
            orthogonal_min
        } else {
            orthogonal_max
        };
        (x, position)
    };
    NativeAxisTick {
        polar: false,
        value,
        position,
        x,
        y,
    }
}

pub(super) fn native_axis_domain_proposal(
    layout: &NativePreparedLayout,
    pan_cache: &mut Option<NativePanProposalBasis>,
    request: &NativeAxisDomainProposalRequest,
) -> NativeAxisDomainProposalResult {
    let mode = native_axis_domain_proposal_mode(request);
    let (target_x, target_y) = native_axis_domain_proposal_target_point(request);
    let Some(hovered_pane) = layout.panes.iter().find(|pane| {
        request.target().map_or_else(
            || rect_contains_point(pane.rect, target_x, target_y),
            |target| pane.pane_id == target.pane_id,
        )
    }) else {
        return NativeAxisDomainProposalResult::inactive();
    };

    if layout
        .series
        .iter()
        .any(|series| series.pane_id == hovered_pane.pane_id && series.mark.is_polar())
    {
        return NativeAxisDomainProposalResult::inactive();
    }
    if !matches!(
        request,
        NativeAxisDomainProposalRequest::Pan { .. } | NativeAxisDomainProposalRequest::Pinch { .. }
    ) {
        *pan_cache = None;
    }

    let mut proposal = match request {
        NativeAxisDomainProposalRequest::Reset { .. } => native_active_domain_proposal(
            &hovered_pane.pane_id,
            native_axis_domain_proposal_targets(
                layout,
                &hovered_pane.pane_id,
                mode,
                request.target().map(|target| target.axis_id.as_str()),
            )
            .into_iter()
            .map(|axis| {
                let next = layout
                    .scales
                    .iter()
                    .find(|scale| scale.axis_id == axis.axis_id)
                    .and_then(|scale| scale.reset_domain)
                    .map_or(NativeAxisDomainProposalNext::Data, |domain| {
                        NativeAxisDomainProposalNext::Fixed { domain }
                    });
                NativeAxisDomainProposalAxis {
                    axis_id: axis.axis_id,
                    dimension: axis.dimension,
                    next,
                }
            })
            .collect(),
        ),
        NativeAxisDomainProposalRequest::Wheel {
            basis,
            x,
            y,
            delta_y,
            delta_mode,
            ..
        } => {
            let Some(scale) = native_wheel_zoom_scale(*delta_y, *delta_mode) else {
                return NativeAxisDomainProposalResult::inactive();
            };
            native_active_domain_proposal(
                &hovered_pane.pane_id,
                native_axis_domain_proposal_targets(
                    layout,
                    &hovered_pane.pane_id,
                    mode,
                    request.target().map(|target| target.axis_id.as_str()),
                )
                .into_iter()
                .filter_map(|mut axis| {
                    let domain = *basis.get(&axis.axis_id)?;
                    if !domain.iter().all(|v| v.is_finite()) || domain[0] == domain[1] {
                        return None;
                    }
                    axis.domain = domain;
                    let anchor = native_axis_anchor(&axis, *x, *y);
                    let domain = native_scaled_zoomed_domain(&axis, anchor, scale);
                    Some(NativeAxisDomainProposalAxis {
                        axis_id: axis.axis_id,
                        dimension: axis.dimension,
                        next: NativeAxisDomainProposalNext::Fixed { domain },
                    })
                })
                .collect(),
            )
        }
        NativeAxisDomainProposalRequest::Pan {
            interaction_id,
            start_x,
            start_y,
            x,
            y,
            ..
        } => {
            let dx = x - start_x;
            let dy = y - start_y;
            if !dx.is_finite() || !dy.is_finite() {
                return NativeAxisDomainProposalResult::inactive();
            }
            let basis = native_pan_proposal_basis(
                layout,
                pan_cache,
                &hovered_pane.pane_id,
                mode,
                request.target().map(|target| target.axis_id.as_str()),
                interaction_id.as_ref(),
                [*start_x, *start_y],
            );
            native_active_domain_proposal(
                &hovered_pane.pane_id,
                basis
                    .into_iter()
                    .map(|axis| {
                        let domain = native_scaled_panned_domain(&axis, dx, dy);
                        NativeAxisDomainProposalAxis {
                            axis_id: axis.axis_id,
                            dimension: axis.dimension,
                            next: NativeAxisDomainProposalNext::Fixed { domain },
                        }
                    })
                    .collect(),
            )
        }
        NativeAxisDomainProposalRequest::Pinch {
            interaction_id,
            start_x,
            start_y,
            x,
            y,
            scale,
            ..
        } => {
            if ![start_x, start_y, x, y, scale]
                .into_iter()
                .all(|v| v.is_finite())
                || *scale <= 0.0
            {
                return NativeAxisDomainProposalResult::inactive();
            }
            let basis = native_pan_proposal_basis(
                layout,
                pan_cache,
                &hovered_pane.pane_id,
                mode,
                request.target().map(|target| target.axis_id.as_str()),
                Some(interaction_id),
                [*start_x, *start_y],
            );
            native_active_domain_proposal(
                &hovered_pane.pane_id,
                basis
                    .into_iter()
                    .map(|axis| {
                        // Invert the original scale at the pixels that now occupy its
                        // endpoints. This preserves the datum under the moving midpoint,
                        // including logarithmic and reversed axes.
                        let source = |pixel: f64| {
                            if axis.dimension == "x" {
                                native_axis_anchor(&axis, start_x + (pixel - x) * scale, *start_y)
                            } else {
                                native_axis_anchor(&axis, *start_x, start_y + (pixel - y) * scale)
                            }
                        };
                        let domain = if axis.scale.reverse {
                            [source(axis.range[1]), source(axis.range[0])]
                        } else {
                            [source(axis.range[0]), source(axis.range[1])]
                        };
                        NativeAxisDomainProposalAxis {
                            axis_id: axis.axis_id,
                            dimension: axis.dimension,
                            next: NativeAxisDomainProposalNext::Fixed {
                                domain: native_stable_interaction_domain(domain, axis.domain),
                            },
                        }
                    })
                    .collect(),
            )
        }
        NativeAxisDomainProposalRequest::Select {
            start_x,
            start_y,
            x,
            y,
            ..
        } => native_active_domain_proposal(
            &hovered_pane.pane_id,
            native_axis_domain_proposal_targets(
                layout,
                &hovered_pane.pane_id,
                mode,
                request.target().map(|target| target.axis_id.as_str()),
            )
            .into_iter()
            .filter_map(|axis| {
                let start = native_axis_anchor(&axis, *start_x, *start_y);
                let end = native_axis_anchor(&axis, *x, *y);
                let domain = [start.min(end), start.max(end)];
                native_valid_domain(domain).then_some(NativeAxisDomainProposalAxis {
                    axis_id: axis.axis_id,
                    dimension: axis.dimension,
                    next: NativeAxisDomainProposalNext::Fixed { domain },
                })
            })
            .collect(),
        ),
    };
    // Bound the proposal before the resident preview can present it.
    for axis in &mut proposal.axes {
        let NativeAxisDomainProposalNext::Fixed { domain } = &mut axis.next else {
            continue;
        };
        let Some(scale) = layout
            .scales
            .iter()
            .find(|scale| scale.axis_id == axis.axis_id && scale.constrain_to_data)
        else {
            continue;
        };
        let Some(bounds) = scale
            .category_count
            .filter(|count| *count > 0)
            .map(|count| [-0.5, count as f64 - 0.5])
            .or_else(|| {
                layout
                    .resolved_axis_domains
                    .get(&axis.axis_id)
                    .and_then(|axis| axis.data_domain)
            })
        else {
            continue;
        };
        *domain = native_bounded_navigation_domain(*domain, bounds, scale.scale);
    }
    proposal
}

fn native_bounded_navigation_domain(
    domain: [f64; 2],
    bounds: [f64; 2],
    scale: NativeScaleSpec,
) -> [f64; 2] {
    if domain[0] >= bounds[0] && domain[1] <= bounds[1] {
        return domain;
    }
    let limits = bounds.map(|v| native_scale_transform(scale, v));
    let proposed = domain.map(|v| native_scale_transform(scale, v));
    let span = proposed[1] - proposed[0];
    if !native_valid_domain(limits) || !span.is_finite() || span >= limits[1] - limits[0] {
        return bounds;
    }
    let start = proposed[0].clamp(limits[0], limits[1] - span);
    [
        native_scale_untransform(scale, start).max(bounds[0]),
        native_scale_untransform(scale, start + span).min(bounds[1]),
    ]
}

pub(super) fn native_axis_domain_proposal_mode(
    request: &NativeAxisDomainProposalRequest,
) -> &'static str {
    let mode = match request {
        NativeAxisDomainProposalRequest::Wheel { mode, .. }
        | NativeAxisDomainProposalRequest::Pan { mode, .. }
        | NativeAxisDomainProposalRequest::Pinch { mode, .. }
        | NativeAxisDomainProposalRequest::Select { mode, .. }
        | NativeAxisDomainProposalRequest::Reset { mode, .. } => mode.as_deref(),
    };
    match mode {
        Some("x") => "x",
        Some("y") => "y",
        Some("xy") => "xy",
        _ if matches!(request, NativeAxisDomainProposalRequest::Reset { .. }) => "xy",
        _ => "x",
    }
}

pub(super) fn native_axis_domain_proposal_target_point(
    request: &NativeAxisDomainProposalRequest,
) -> (f64, f64) {
    match request {
        NativeAxisDomainProposalRequest::Wheel { x, y, .. }
        | NativeAxisDomainProposalRequest::Reset { x, y, .. } => (*x, *y),
        NativeAxisDomainProposalRequest::Pan {
            start_x, start_y, ..
        }
        | NativeAxisDomainProposalRequest::Pinch {
            start_x, start_y, ..
        }
        | NativeAxisDomainProposalRequest::Select {
            start_x, start_y, ..
        } => (*start_x, *start_y),
    }
}

pub(super) fn native_active_domain_proposal(
    pane_id: &str,
    axes: Vec<NativeAxisDomainProposalAxis>,
) -> NativeAxisDomainProposalResult {
    if axes.is_empty() {
        return NativeAxisDomainProposalResult::inactive();
    }
    NativeAxisDomainProposalResult {
        active: true,
        pane_id: Some(pane_id.to_string()),
        axes,
    }
}

pub(super) fn native_axis_domain_proposal_targets(
    layout: &NativePreparedLayout,
    pane_id: &str,
    mode: &str,
    axis_id: Option<&str>,
) -> Vec<NativeAxisDomainProposalTarget> {
    let mut axes = Vec::new();
    let mut seen_axis_ids = HashSet::new();
    if matches!(mode, "x" | "xy")
        && let Some(scale) = layout
            .scales
            .iter()
            .find(|scale| {
                scale.pane_id == pane_id
                    && scale.dimension == "x"
                    && axis_id.is_none_or(|id| scale.axis_id == id)
            })
            .filter(|scale| native_valid_domain(scale.domain))
    {
        seen_axis_ids.insert(scale.axis_id.as_str());
        axes.push(NativeAxisDomainProposalTarget {
            axis_id: scale.axis_id.clone(),
            dimension: scale.dimension.clone(),
            domain: scale.domain,
            range: scale.range,
            scale: scale.scale,
        });
    }
    if matches!(mode, "y" | "xy") {
        for scale in layout
            .scales
            .iter()
            .filter(|scale| {
                scale.pane_id == pane_id
                    && scale.dimension == "y"
                    && axis_id.is_none_or(|id| scale.axis_id == id)
            })
            .filter(|scale| native_valid_domain(scale.domain))
        {
            if !seen_axis_ids.insert(scale.axis_id.as_str()) {
                continue;
            }
            axes.push(NativeAxisDomainProposalTarget {
                axis_id: scale.axis_id.clone(),
                dimension: scale.dimension.clone(),
                domain: scale.domain,
                range: scale.range,
                scale: scale.scale,
            });
        }
    }
    axes
}

pub(super) fn native_pan_proposal_basis(
    layout: &NativePreparedLayout,
    pan_cache: &mut Option<NativePanProposalBasis>,
    pane_id: &str,
    mode: &str,
    axis_id: Option<&str>,
    interaction_id: Option<&NativeInteractionId>,
    start: [f64; 2],
) -> Vec<NativeAxisDomainProposalTarget> {
    let [start_x, start_y] = start;
    let key = format!(
        "{}|{pane_id}|{start_x}|{start_y}|{mode}|{axis_id:?}",
        interaction_id
            .map(NativeInteractionId::cache_key)
            .unwrap_or_default()
    );
    if let Some(cache) = pan_cache.as_ref()
        && cache.key == key
    {
        return cache.axes.clone();
    }
    let axes = native_axis_domain_proposal_targets(layout, pane_id, mode, axis_id);
    *pan_cache = Some(NativePanProposalBasis {
        key,
        axes: axes.clone(),
    });
    axes
}

pub(super) fn native_axis_anchor(axis: &NativeAxisDomainProposalTarget, x: f64, y: f64) -> f64 {
    let pixel = if axis.dimension == "x" { x } else { y };
    let transformed_domain = [
        native_scale_transform(axis.scale, axis.domain[0]),
        native_scale_transform(axis.scale, axis.domain[1]),
    ];
    let mut range = axis.range;
    if axis.scale.reverse {
        range.swap(0, 1);
    }
    native_scale_untransform(
        axis.scale,
        inverse_interpolate_axis_position(pixel, transformed_domain, range),
    )
}

pub(super) fn native_zoomed_domain(domain: [f64; 2], anchor: f64, scale: f64) -> [f64; 2] {
    let next = [
        anchor - (anchor - domain[0]) * scale,
        anchor + (domain[1] - anchor) * scale,
    ];
    native_stable_interaction_domain(next, domain)
}

pub(super) fn native_scaled_zoomed_domain(
    axis: &NativeAxisDomainProposalTarget,
    anchor: f64,
    scale: f64,
) -> [f64; 2] {
    let transformed_domain = [
        native_scale_transform(axis.scale, axis.domain[0]),
        native_scale_transform(axis.scale, axis.domain[1]),
    ];
    let transformed_anchor = native_scale_transform(axis.scale, anchor);
    let transformed = native_zoomed_domain(transformed_domain, transformed_anchor, scale);
    [
        native_scale_untransform(axis.scale, transformed[0]),
        native_scale_untransform(axis.scale, transformed[1]),
    ]
}

pub(super) fn native_panned_domain(
    domain: [f64; 2],
    range: [f64; 2],
    dx: f64,
    dy: f64,
    dimension: &str,
) -> [f64; 2] {
    let pixel_delta = if dimension == "x" { dx } else { dy };
    let range_span = range[1] - range[0];
    let domain_span = domain[1] - domain[0];
    if !range_span.is_finite() || range_span.abs() <= f64::EPSILON || !domain_span.is_finite() {
        return domain;
    }
    let delta = -(pixel_delta / range_span) * domain_span;
    let next = [domain[0] + delta, domain[1] + delta];
    if native_valid_domain(next) {
        next
    } else {
        domain
    }
}

pub(super) fn native_scaled_panned_domain(
    axis: &NativeAxisDomainProposalTarget,
    dx: f64,
    dy: f64,
) -> [f64; 2] {
    let transformed_domain = [
        native_scale_transform(axis.scale, axis.domain[0]),
        native_scale_transform(axis.scale, axis.domain[1]),
    ];
    let mut range = axis.range;
    if axis.scale.reverse {
        range.swap(0, 1);
    }
    let transformed = native_panned_domain(transformed_domain, range, dx, dy, &axis.dimension);
    [
        native_scale_untransform(axis.scale, transformed[0]),
        native_scale_untransform(axis.scale, transformed[1]),
    ]
}

pub(super) fn native_wheel_zoom_scale(delta_y: f64, delta_mode: Option<f64>) -> Option<f64> {
    if !delta_y.is_finite() || delta_y == 0.0 {
        return None;
    }
    let multiplier = match delta_mode.unwrap_or(0.0) as i32 {
        1 => 16.0,
        2 => 800.0,
        _ => 1.0,
    };
    // React coalesces wheel events while a proposal is in flight. Clamping
    // their sum discards input and makes zoom depend on renderer load.
    let delta = delta_y * multiplier;
    let scale = (delta * 0.001).exp();
    (scale.is_finite() && scale > 0.0).then_some(scale)
}

pub(super) fn native_valid_domain(domain: [f64; 2]) -> bool {
    domain[0].is_finite() && domain[1].is_finite() && domain[0] < domain[1]
}

pub(super) fn native_stable_interaction_domain(domain: [f64; 2], fallback: [f64; 2]) -> [f64; 2] {
    if !native_valid_domain(domain) {
        return fallback;
    }
    let span = domain[1] - domain[0];
    let minimum_span = native_minimum_interaction_domain_span(fallback);
    if span >= minimum_span {
        return domain;
    }
    let center = ((domain[0] + domain[1]) * 0.5).clamp(fallback[0], fallback[1]);
    [center - minimum_span * 0.5, center + minimum_span * 0.5]
}

pub(super) fn native_minimum_interaction_domain_span(domain: [f64; 2]) -> f64 {
    let magnitude = domain[0].abs().max(domain[1].abs()).max(1.0);
    (magnitude * f64::EPSILON * 1024.0).max(f64::EPSILON * 1024.0)
}

pub(super) fn commit_native_axis_domains(
    input: &mut NativeRenderInput,
    layout: &mut NativePreparedLayout,
    previews: &[NativeAxisDomainPreview],
) -> KvickResult<()> {
    for preview in previews {
        if !input.axis_domains.contains_key(&preview.axis_id)
            || !layout.resolved_axis_domains.contains_key(&preview.axis_id)
            || !preview.domain.iter().all(|v| v.is_finite())
            || preview.domain[0] >= preview.domain[1]
        {
            return Err(KvickError::message("Invalid committed axis domain"));
        }
    }
    let resolved = Arc::make_mut(&mut layout.resolved_axis_domains);
    for preview in previews {
        for domain in [
            input.axis_domains.get_mut(&preview.axis_id).unwrap(),
            resolved.get_mut(&preview.axis_id).unwrap(),
        ] {
            domain.source = "fixed".to_string();
            domain.domain = preview.domain;
            domain.source_detail = None;
        }
        for scale in &mut layout.scales {
            if scale.axis_id == preview.axis_id {
                scale.domain = preview.domain;
            }
        }
    }
    Ok(())
}
