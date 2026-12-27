use super::*;
use crate::axis_ticks::AxisKind;

#[test]
fn native_emphasis_color_dims_literal_and_palette_backed_alpha() {
    assert_eq!(
        native_emphasis_color([0.2, 0.3, 0.4, 0.8], 0.25),
        [0.2, 0.3, 0.4, 0.2]
    );
    assert_eq!(
        native_emphasis_color([-2.0, 0.8, -1.0, 0.0], 0.25),
        [-2.0, 0.2, -1.0, 0.0]
    );
}

#[test]
fn numeric_columns_register_append_and_replace_with_revisions() {
    let mut store = DataStore::default();

    let registered = store
        .register_numeric("temperature".to_string(), vec![10.0, f64::NAN])
        .unwrap();
    assert_eq!(registered.kind, "numeric");
    assert_eq!(registered.length, 2);
    assert_eq!(registered.revision, 1);

    let appended = store
        .append_numeric("temperature".to_string(), vec![12.0, 13.0])
        .unwrap();
    assert_eq!(appended.length, 4);
    assert_eq!(appended.revision, 2);

    let replaced = store
        .register_numeric("temperature".to_string(), vec![20.0])
        .unwrap();
    assert_eq!(replaced.length, 1);
    assert_eq!(replaced.revision, 3);
}

#[test]
fn range_columns_preserve_metadata_and_append_length() {
    let mut store = DataStore::default();

    let registered = store
        .register_range("time".to_string(), 100.0, 5.0, 3)
        .unwrap();
    assert_eq!(registered.kind, "range");
    assert_eq!(registered.length, 3);
    assert_eq!(registered.revision, 1);
    assert_eq!(registered.start, Some(100.0));
    assert_eq!(registered.step, Some(5.0));

    let appended = store.append_range("time".to_string(), 2).unwrap();
    assert_eq!(appended.length, 5);
    assert_eq!(appended.revision, 2);
    assert_eq!(appended.start, Some(100.0));
    assert_eq!(appended.step, Some(5.0));
}

fn source_rows(pair: &NativeTransformedPair) -> Vec<Vec<usize>> {
    (0..)
        .map_while(|index| pair.provenance.row(index))
        .collect()
}

#[test]
fn series_transforms_filter_calculate_and_window_with_provenance() {
    let mut store = DataStore::default();
    store.register_range("x".to_string(), 0.0, 1.0, 5).unwrap();
    store
        .register_numeric("y".to_string(), vec![1.0, 2.0, 3.0, 4.0, 5.0])
        .unwrap();

    let pair = store
        .transform_pair(
            "x",
            "y",
            &[
                NativeDataTransform::Filter {
                    field: "y".to_string(),
                    operator: "gt".to_string(),
                    value: 2.0,
                    max: None,
                },
                NativeDataTransform::Calculate {
                    field: "y".to_string(),
                    operation: "multiply".to_string(),
                    value: Some(2.0),
                },
                NativeDataTransform::Window {
                    field: "y".to_string(),
                    operation: "mean".to_string(),
                    size: 2,
                },
            ],
        )
        .unwrap();

    assert_eq!(pair.x, vec![2.0, 3.0, 4.0]);
    assert_eq!(pair.y, vec![6.0, 7.0, 9.0]);
    assert_eq!(source_rows(&pair), vec![vec![2], vec![2, 3], vec![3, 4]]);
}

#[test]
fn series_transforms_bin_aggregate_and_histogram() {
    let mut store = DataStore::default();
    store
        .register_numeric("x".to_string(), vec![0.1, 0.2, 1.1])
        .unwrap();
    store
        .register_numeric("y".to_string(), vec![1.0, 3.0, 5.0])
        .unwrap();

    let aggregated = store
        .transform_pair(
            "x",
            "y",
            &[
                NativeDataTransform::Bin {
                    field: "x".to_string(),
                    step: Some(1.0),
                    max_bins: None,
                },
                NativeDataTransform::Aggregate {
                    group_by: "x".to_string(),
                    operation: "mean".to_string(),
                },
            ],
        )
        .unwrap();
    assert_eq!(aggregated.x, vec![0.6, 1.6]);
    assert_eq!(aggregated.y, vec![2.0, 5.0]);
    assert_eq!(source_rows(&aggregated), vec![vec![0, 1], vec![2]]);

    let histogram = store
        .transform_pair(
            "x",
            "y",
            &[NativeDataTransform::Histogram {
                field: "y".to_string(),
                bins: Some(2),
            }],
        )
        .unwrap();
    assert_eq!(histogram.y, vec![1.0, 2.0]);
    assert_eq!(source_rows(&histogram), vec![vec![0], vec![1, 2]]);
}

#[test]
fn repeated_windows_share_source_ranges_and_histogram_bins_are_limited() {
    let window = |size| NativeDataTransform::Window {
        field: "y".to_string(),
        operation: "sum".to_string(),
        size,
    };
    let from_two = NativeDataTransform::Filter {
        field: "x".to_string(),
        operator: "gte".to_string(),
        value: 2.0,
        max: None,
    };
    let histogram = |bins| NativeDataTransform::Histogram {
        field: "x".to_string(),
        bins: Some(bins),
    };
    let mut store = DataStore::default();
    // Would need 40 GB when every row stores its own source list.
    store
        .register_range("x".to_string(), 0.0, 1.0, 100_000)
        .unwrap();
    store
        .register_range("y".to_string(), 0.0, 1.0, 100_000)
        .unwrap();
    let pair = store
        .transform_pair("x", "y", &[window(50_000), from_two, window(3)])
        .unwrap();
    assert_eq!(pair.provenance.row(0).unwrap(), vec![0, 1, 2]);
    assert_eq!(pair.provenance.row(3).unwrap(), vec![0, 1, 2, 3, 4, 5]);
    assert_eq!(pair.provenance.row(99_997).unwrap().len(), 50_002);

    let binned = store
        .transform_pair("x", "y", &[window(50_000), histogram(4)])
        .unwrap();
    assert_eq!(binned.provenance.row(0).unwrap().len(), 25_000);
    assert_eq!(binned.provenance.row(3).unwrap().len(), 74_999);
    assert!(
        store
            .transform_pair("x", "y", &[histogram(usize::MAX)])
            .is_err()
    );

    // Interleaved groups cannot share ranges, so the copied sources are limited.
    let alternating = (0..100_000)
        .map(|index| ((index * 7_919) % 100_000) as f64)
        .collect();
    store
        .register_numeric("group".to_string(), alternating)
        .unwrap();
    let aggregate = NativeDataTransform::Aggregate {
        group_by: "x".to_string(),
        operation: "sum".to_string(),
    };
    let aggregated = store
        .transform_pair("group", "y", &[window(2), aggregate.clone()])
        .unwrap();
    assert_eq!(aggregated.provenance.row(7_919).unwrap(), vec![0, 1]);
    assert!(
        store
            .transform_pair("group", "y", &[window(50_000), aggregate])
            .is_err()
    );
}

#[test]
fn dropped_rows_do_not_return_through_a_window() {
    let mut store = DataStore::default();
    store.register_range("x".to_string(), 0.0, 1.0, 6).unwrap();
    store
        .register_numeric("y".to_string(), vec![1.0, 9.0, 1.0, 9.0, 9.0, 1.0])
        .unwrap();
    let pair = store
        .transform_pair(
            "x",
            "y",
            &[
                NativeDataTransform::Filter {
                    field: "y".to_string(),
                    operator: "lt".to_string(),
                    value: 5.0,
                    max: None,
                },
                NativeDataTransform::Window {
                    field: "y".to_string(),
                    operation: "sum".to_string(),
                    size: 2,
                },
            ],
        )
        .unwrap();
    assert_eq!(source_rows(&pair), vec![vec![0], vec![0, 2], vec![2, 5]]);
}

#[test]
fn filtering_every_row_before_bin_or_histogram_yields_an_empty_series() {
    let mut store = DataStore::default();
    store
        .register_numeric("x".to_string(), vec![0.0, 1.0, 2.0])
        .unwrap();
    store
        .register_numeric("y".to_string(), vec![1.0, 3.0, 5.0])
        .unwrap();
    let filter = NativeDataTransform::Filter {
        field: "y".to_string(),
        operator: "gt".to_string(),
        value: 100.0,
        max: None,
    };

    let binned = store
        .transform_pair(
            "x",
            "y",
            &[
                filter.clone(),
                NativeDataTransform::Bin {
                    field: "y".to_string(),
                    step: None,
                    max_bins: Some(4),
                },
                NativeDataTransform::Aggregate {
                    group_by: "y".to_string(),
                    operation: "count".to_string(),
                },
            ],
        )
        .unwrap();
    assert!(binned.x.is_empty() && binned.y.is_empty() && source_rows(&binned).is_empty());

    let histogram = store
        .transform_pair(
            "x",
            "y",
            &[
                filter,
                NativeDataTransform::Histogram {
                    field: "y".to_string(),
                    bins: Some(4),
                },
            ],
        )
        .unwrap();
    assert!(histogram.x.is_empty() && histogram.y.is_empty() && source_rows(&histogram).is_empty());
}

#[test]
fn sorted_bounds_find_the_place_of_a_value() {
    let bound = |values: &[f64], target, increasing, lower| {
        let column = StoredColumn::Numeric {
            values: Arc::new(NumericValues::try_from(values).unwrap()),
            revision: 1,
        };
        column.sorted_bound(values.len(), target, increasing, lower)
    };
    assert_eq!(bound(&[], 5.0, true, true), 0);
    let ascending = [1.0, 3.0, 5.0, 7.0, 9.0];
    for (target, lower, upper) in [
        (4.0, 2, 2),
        (1.0, 0, 1),
        (10.0, 5, 5),
        (5.0, 2, 3),
        (0.0, 0, 0),
    ] {
        assert_eq!(bound(&ascending, target, true, true), lower);
        assert_eq!(bound(&ascending, target, true, false), upper);
    }
    let descending = [9.0, 7.0, 5.0, 3.0, 1.0];
    for (target, lower, upper) in [
        (4.0, 3, 3),
        (9.0, 0, 1),
        (0.0, 5, 5),
        (5.0, 2, 3),
        (10.0, 0, 0),
    ] {
        assert_eq!(bound(&descending, target, false, true), lower);
        assert_eq!(bound(&descending, target, false, false), upper);
    }
}

#[test]
fn native_x_pick_index_acceleration_uses_monotonic_column_bounds() {
    let ascending = StoredColumn::Numeric {
        values: Arc::new(NumericValues::try_from([0.0, 2.0, 4.0, 6.0, 8.0].as_slice()).unwrap()),
        revision: 1,
    };
    assert_eq!(
        ascending.nearest_x_indexes(5, 4.2, true).unwrap(),
        vec![2, 3, 4]
    );

    let descending = StoredColumn::Numeric {
        values: Arc::new(NumericValues::try_from([8.0, 6.0, 4.0, 2.0, 0.0].as_slice()).unwrap()),
        revision: 1,
    };
    assert_eq!(
        descending.nearest_x_indexes(5, 4.2, false).unwrap(),
        vec![1, 2, 3]
    );

    let range = StoredColumn::Range {
        start: 0.0,
        step: 2.0,
        length: 5,
        revision: 1,
    };
    assert_eq!(
        range.nearest_x_indexes(5, 4.2, true).unwrap(),
        vec![2, 3, 4]
    );
}

#[test]
fn native_render_input_validates_registered_columns_and_layout() {
    let mut store = DataStore::default();
    store
        .register_range("time".to_string(), 0.0, 1.0, 3)
        .unwrap();
    store
        .register_numeric("temperature".to_string(), vec![10.0, 20.0, 15.0])
        .unwrap();

    let summary =
        validate_native_render_input(&native_render_input(), &store).expect("valid input");

    assert_eq!(
        summary,
        NativeRenderInputSummary {
            pane_count: 1,
            measured_pane_count: 1,
            axis_count: 2,
            scale_count: 2,
            series_count: 1,
            prepared_series_count: 1,
            visible_series_count: 1,
            bounded_series_count: 1,
            data_extent_axis_count: 2,
            registered_field_count: 2,
            row_count: 3,
        }
    );
}

#[test]
fn native_prepared_layout_derives_pane_scales_and_visible_series() {
    let input = native_render_input();
    let store = native_render_data_store();

    let layout = prepare_native_layout(&input, &store).unwrap();

    assert_eq!(layout.panes.len(), 1);
    assert_eq!(layout.panes[0].pane_id, "main");
    assert_eq!(layout.panes[0].rect, [80.0, 40.0, 500.0, 260.0]);
    assert_eq!(layout.scales.len(), 2);
    assert_eq!(layout.scales[0].pane_id, "main");
    assert_eq!(layout.scales[0].axis_id, "timeAxis");
    assert_eq!(layout.scales[0].dimension, "x");
    assert_eq!(layout.scales[0].kind, AxisKind::Date);
    assert_eq!(layout.scales[0].side, "bottom");
    assert_eq!(layout.scales[0].tick_count, None);
    assert_eq!(layout.scales[0].domain, [0.0, 2.0]);
    assert_eq!(layout.scales[0].range, [80.0, 580.0]);
    assert_eq!(layout.scales[0].orthogonal_range, [300.0, 40.0]);
    assert_eq!(layout.scales[1].axis_id, "temperatureAxis");
    assert_eq!(layout.scales[1].dimension, "y");
    assert_eq!(layout.scales[1].kind, AxisKind::Number);
    assert_eq!(layout.scales[1].side, "left");
    assert_eq!(layout.scales[1].tick_count, None);
    assert_eq!(layout.scales[1].domain, [9.5, 20.5]);
    assert_eq!(layout.scales[1].range, [300.0, 40.0]);
    assert_eq!(layout.scales[1].orthogonal_range, [80.0, 580.0]);
    assert_eq!(layout.series.len(), 1);
    assert_eq!(layout.series[0].series_id, "temperature");
    assert_eq!(layout.series[0].pane_id, "main");
    assert_eq!(layout.series[0].x_axis_id, "timeAxis");
    assert_eq!(layout.series[0].y_axis_id, "temperatureAxis");
    assert_eq!(layout.series[0].x_field_id, "time");
    assert_eq!(layout.series[0].y_field_id, "temperature");
    assert_eq!(layout.series[0].mark, MarkKind::Line);
    assert_eq!(layout.series[0].length, 3);
    assert_eq!(layout.series[0].bounds.unwrap().x_min, 0.0);
    assert_eq!(layout.series[0].bounds.unwrap().x_max, 2.0);
    assert_eq!(layout.series[0].bounds.unwrap().y_min, 10.0);
    assert_eq!(layout.series[0].bounds.unwrap().y_max, 20.0);
    assert_eq!(layout.series[0].x_direction, Some(1));
    assert!(layout.series[0].x_pick_index.is_none());
    assert!(layout.series[0].line_envelope.is_some());
    assert_eq!(layout.series[0].color, None);
    assert_eq!(layout.series[0].opacity, None);
    assert_eq!(layout.axis_extents.len(), 2);
    assert_eq!(layout.axis_extents[0].axis_id, "timeAxis");
    assert_eq!(layout.axis_extents[0].dimension, "x");
    assert_eq!(layout.axis_extents[0].domain, [0.0, 2.0]);
    assert_eq!(
        layout.axis_extents[0].contributors,
        vec!["temperature".to_string()]
    );
    assert_eq!(layout.axis_extents[1].axis_id, "temperatureAxis");
    assert_eq!(layout.axis_extents[1].dimension, "y");
    assert_eq!(layout.axis_extents[1].domain, [10.0, 20.0]);
    assert_eq!(
        layout.axis_extents[1].contributors,
        vec!["temperature".to_string()]
    );
}

#[test]
fn native_prepared_layout_ignores_typescript_data_domain_guesses() {
    let mut input = native_render_input();
    let time_intent = input.axis_domains.get_mut("timeAxis").unwrap();
    time_intent.source = "data".to_string();
    time_intent.domain = [100.0, 200.0];
    time_intent.contributors.clear();
    let store = native_render_data_store();

    let layout = prepare_native_layout(&input, &store).unwrap();

    assert_eq!(layout.scales[0].domain, [0.0, 2.0]);
    assert_eq!(
        layout.resolved_axis_domains.get("timeAxis").unwrap().domain,
        [0.0, 2.0]
    );
    assert_eq!(
        layout
            .resolved_axis_domains
            .get("timeAxis")
            .unwrap()
            .contributors,
        vec!["temperature".to_string()]
    );
}

#[test]
fn native_prepared_layout_reuses_series_metadata_for_axis_domain_updates() {
    let input = native_render_input();
    let store = native_render_data_store();
    let layout = prepare_native_layout(&input, &store).unwrap();
    let mut next_input = input.clone();
    set_fixed_axis_domain(&mut next_input, "timeAxis", [0.5, 1.5]);

    let next_layout =
        prepare_native_layout_with_previous(&next_input, &store, Some(&layout)).unwrap();

    assert_eq!(next_layout.scales[0].domain, [0.5, 1.5]);
    assert_eq!(
        next_layout.series[0].x_revision,
        layout.series[0].x_revision
    );
    assert_eq!(
        next_layout.series[0].y_revision,
        layout.series[0].y_revision
    );
    assert_eq!(next_layout.series[0].bounds.unwrap().x_min, 0.0);
    assert_eq!(next_layout.series[0].bounds.unwrap().x_max, 2.0);
    assert!(next_layout.series[0].line_envelope.is_some());
    assert!(Arc::ptr_eq(
        layout.series[0].line_envelope.as_ref().unwrap(),
        next_layout.series[0].line_envelope.as_ref().unwrap()
    ));
}

#[test]
fn native_prepared_layout_rebuilds_series_metadata_after_data_revision_changes() {
    let input = native_render_input();
    let mut store = native_render_data_store();
    let layout = prepare_native_layout(&input, &store).unwrap();
    store
        .register_numeric("temperature".to_string(), vec![30.0, 40.0, 50.0])
        .unwrap();

    let next_layout = prepare_native_layout_with_previous(&input, &store, Some(&layout)).unwrap();

    assert_ne!(
        next_layout.series[0].y_revision,
        layout.series[0].y_revision
    );
    assert_eq!(next_layout.series[0].bounds.unwrap().y_min, 30.0);
    assert_eq!(next_layout.series[0].bounds.unwrap().y_max, 50.0);
    assert!(!Arc::ptr_eq(
        layout.series[0].line_envelope.as_ref().unwrap(),
        next_layout.series[0].line_envelope.as_ref().unwrap()
    ));
}

#[test]
fn native_prepared_layout_extends_series_metadata_after_append() {
    let mut input = native_render_input();
    let mut store = native_render_data_store();
    let layout = prepare_native_layout(&input, &store).unwrap();
    store.mark_prepared();
    store.append_range("time".to_string(), 2).unwrap();
    store
        .append_numeric("temperature".to_string(), vec![25.0, 5.0])
        .unwrap();
    input.data.row_count = 5;
    input.data.fields[0].length = 5;
    input.data.fields[1].length = 5;
    input.series[0].length = 5;

    let next_layout = prepare_native_layout_with_previous(&input, &store, Some(&layout)).unwrap();
    let series = &next_layout.series[0];

    assert_eq!(series.bounds.unwrap().x_max, 4.0);
    assert_eq!(series.bounds.unwrap().y_min, 5.0);
    assert_eq!(series.bounds.unwrap().y_max, 25.0);
    assert_eq!(series.x_direction, Some(1));
    assert!(series.line_envelope.is_some());
    let y = store.numeric_values("temperature").unwrap();
    let appended = series
        .line_envelope
        .as_ref()
        .unwrap()
        .query(|index| y[index], 3, 5)
        .unwrap();
    assert_eq!(appended.min, 5.0);
    assert_eq!(appended.max, 25.0);
}

#[test]
fn native_packed_layout_keeps_gaps_bounds_and_envelope_without_dense_storage() {
    let input = native_render_input();
    let mut store = DataStore::default();
    store
        .register_range("time".to_string(), 0.0, 1.0, 3)
        .unwrap();
    store.reset_nullable("temperature".to_string()).unwrap();
    store
        .append_nullable("temperature", 3, 2, &[5], vec![10.0, 15.0])
        .unwrap();

    let layout = prepare_native_layout(&input, &store).unwrap();

    assert_eq!(layout.series.len(), 1);
    assert_eq!(layout.series[0].x_direction, Some(1));
    assert!(layout.series[0].x_pick_index.is_none());
    assert!(layout.series[0].line_envelope.is_some());
    assert_eq!(
        layout.series[0]
            .finite_runs
            .as_ref()
            .map(|runs| runs.from(0).collect()),
        Some(vec![0..1, 2..3])
    );
    assert!(store.numeric_values("temperature").is_none());
    let y = &store.columns["temperature"];
    let envelope = layout.series[0]
        .line_envelope
        .as_ref()
        .unwrap()
        .query(|index| y.value_at(index), 0, 3)
        .unwrap();
    assert_eq!(envelope.min, 10.0);
    assert_eq!(envelope.max, 15.0);
    assert_eq!(layout.series[0].bounds.unwrap().x_min, 0.0);
    assert_eq!(layout.series[0].bounds.unwrap().x_max, 2.0);
    assert_eq!(layout.series[0].bounds.unwrap().y_min, 10.0);
    assert_eq!(layout.series[0].bounds.unwrap().y_max, 15.0);
}

#[test]
fn native_prepared_layout_keeps_monotonic_x_acceleration_for_gap_series() {
    let input = native_render_input();
    let mut store = DataStore::default();
    store
        .register_range("time".to_string(), 0.0, 1.0, 3)
        .unwrap();
    store
        .register_numeric("temperature".to_string(), vec![10.0, f64::NAN, 15.0])
        .unwrap();

    let layout = prepare_native_layout(&input, &store).unwrap();

    assert_eq!(layout.series.len(), 1);
    assert_eq!(layout.series[0].x_direction, Some(1));
    assert!(layout.series[0].x_pick_index.is_none());
    assert!(layout.series[0].line_envelope.is_some());
    assert_eq!(
        layout.series[0]
            .finite_runs
            .as_ref()
            .map(|runs| runs.from(0).collect()),
        Some(vec![0..1, 2..3])
    );
    let y = store.numeric_values("temperature").unwrap();
    let envelope = layout.series[0]
        .line_envelope
        .as_ref()
        .unwrap()
        .query(|index| y[index], 0, 3)
        .unwrap();
    assert_eq!(envelope.min, 10.0);
    assert_eq!(envelope.max, 15.0);
    assert_eq!(layout.series[0].bounds.unwrap().x_min, 0.0);
    assert_eq!(layout.series[0].bounds.unwrap().x_max, 2.0);
    assert_eq!(layout.series[0].bounds.unwrap().y_min, 10.0);
    assert_eq!(layout.series[0].bounds.unwrap().y_max, 15.0);
}

#[test]
fn native_prepared_layout_builds_x_pick_index_for_non_monotonic_series() {
    let (input, store, _) = native_non_monotonic_pick_fixture();

    let layout = prepare_native_layout(&input, &store).unwrap();

    assert_eq!(layout.series[0].x_direction, None);
    let x_pick_index = layout.series[0]
        .x_pick_index
        .as_ref()
        .expect("finite non-monotonic series should build an x pick index");
    assert_eq!(x_pick_index.blocks.len(), 4);

    let mut ranges = Vec::new();
    x_pick_index.visit_overlapping_blocks([42.0, 42.0], 256, |range| ranges.push(range));
    assert_eq!(ranges, vec![64..128]);
}

#[test]
fn native_axis_ticks_use_prepared_scale_geometry() {
    let mut input = native_render_input();
    // Keep this geometry test independent of automatic domain headroom.
    set_fixed_axis_domain(&mut input, "temperatureAxis", [10.0, 20.0]);
    let store = native_render_data_store();
    let layout = prepare_native_layout(&input, &store).unwrap();

    let ticks = native_axis_ticks(&layout, "main", "temperatureAxis", Some(3));

    assert!(ticks.active);
    assert_eq!(ticks.pane_id.as_deref(), Some("main"));
    assert_eq!(ticks.axis_id.as_deref(), Some("temperatureAxis"));
    assert_eq!(ticks.dimension.as_deref(), Some("y"));
    assert_eq!(ticks.side.as_deref(), Some("left"));
    assert_eq!(ticks.ticks.len(), 3);
    assert_eq!(ticks.ticks[0].value, 10.0);
    assert_eq!(ticks.ticks[0].position, 300.0);
    assert_eq!(ticks.ticks[0].x, 80.0);
    assert_eq!(ticks.ticks[0].y, 300.0);
    assert_eq!(ticks.ticks[1].value, 15.0);
    assert_eq!(ticks.ticks[1].position, 170.0);
    assert_eq!(ticks.ticks[1].x, 80.0);
    assert_eq!(ticks.ticks[1].y, 170.0);
    assert_eq!(ticks.ticks[2].value, 20.0);
    assert_eq!(ticks.ticks[2].position, 40.0);
    assert_eq!(ticks.ticks[2].x, 80.0);
    assert_eq!(ticks.ticks[2].y, 40.0);

    assert!(!native_axis_ticks(&layout, "main", "missingAxis", Some(3)).active);
}

#[test]
fn native_log_scale_ticks_are_evenly_spaced_in_transformed_space() {
    let input = native_render_input();
    let store = native_render_data_store();
    let mut layout = prepare_native_layout(&input, &store).unwrap();
    let scale = layout
        .scales
        .iter_mut()
        .find(|scale| scale.axis_id == "temperatureAxis")
        .unwrap();
    scale.domain = [1.0, 1_000.0];
    scale.scale = NativeScaleSpec {
        kind: NativeScaleType::Log,
        base: 10.0,
        ..NativeScaleSpec::default()
    };

    let ticks = native_axis_ticks(&layout, "main", "temperatureAxis", Some(4));

    assert_eq!(
        ticks
            .ticks
            .iter()
            .map(|tick| tick.value.round())
            .collect::<Vec<_>>(),
        vec![1.0, 10.0, 100.0, 1_000.0]
    );
    assert_eq!(ticks.ticks[0].position, 300.0);
    assert!((ticks.ticks[1].position - 213.33333333333331).abs() < 1e-9);
    assert!((ticks.ticks[2].position - 126.66666666666666).abs() < 1e-9);
    assert_eq!(ticks.ticks[3].position, 40.0);
}

#[test]
fn native_symlog_scale_round_trips_and_honors_reverse() {
    let scale = NativePreparedScale {
        constrain_to_data: false,
        reset_domain: None,
        category_count: None,
        axis_id: "axis".to_string(),
        pane_id: "pane".to_string(),
        dimension: "x".to_string(),
        side: "bottom".to_string(),
        kind: AxisKind::Number,
        domain: [-100.0, 100.0],
        range: [10.0, 410.0],
        orthogonal_range: [0.0, 200.0],
        tick_count: None,
        tick_values: None,
        zero_line: None,
        time_zone: None,
        scale: NativeScaleSpec {
            kind: NativeScaleType::Symlog,
            constant: 2.0,
            reverse: true,
            ..NativeScaleSpec::default()
        },
    };

    for value in [-100.0, -10.0, 0.0, 10.0, 100.0] {
        let pixel = interpolate_scale_position(value, &scale);
        let round_trip = inverse_interpolate_scale_position(pixel, &scale);
        assert!((round_trip - value).abs() < 1e-9);
    }
    assert_eq!(interpolate_scale_position(-100.0, &scale), 410.0);
    assert_eq!(interpolate_scale_position(100.0, &scale), 10.0);
}

#[test]
fn native_line_axis_preview_maps_committed_pixels_to_preview_domains() {
    let input = native_render_input();
    let store = native_render_data_store();
    let mut layout = prepare_native_layout(&input, &store).unwrap();
    let preview = HashMap::from([("timeAxis".to_string(), [0.5, 1.5])]);

    let transform = native_line_axis_preview(&layout, &preview).unwrap();

    assert_eq!(transform.scale, [2.0, 1.0]);
    assert_eq!(transform.translate_pixels, [-330.0, 0.0]);

    Arc::make_mut(&mut layout.series)[0].show_markers = true;
    assert!(native_line_axis_preview(&layout, &preview).is_none());
}

#[test]
fn native_line_axis_preview_transforms_from_the_scene_basis_after_a_commit() {
    let input = native_render_input();
    let store = native_render_data_store();
    let layout = prepare_native_layout(&input, &store).unwrap();
    let basis = layout.scales.clone();

    // A commit moves the layout to the domain the preview already displayed.
    // The cached geometry still belongs to the basis, so the transform has to
    // keep mapping from there or the view jumps when the commit lands.
    let mut committed = layout.clone();
    for scale in &mut committed.scales {
        if scale.axis_id == "timeAxis" {
            scale.domain = [0.5, 1.5];
        }
    }

    let preview = HashMap::from([("timeAxis".to_string(), [0.5, 1.5])]);
    let from_basis = native_line_axis_preview_from_basis(&committed, &basis, &preview).unwrap();
    let from_layout = native_line_axis_preview(&layout, &preview).unwrap();
    assert_eq!(from_basis.scale, from_layout.scale);
    assert_eq!(from_basis.translate_pixels, from_layout.translate_pixels);

    // Reading the live layout instead would collapse to the identity and draw
    // the pre-commit geometry unscaled.
    let from_committed = native_line_axis_preview(&committed, &preview).unwrap();
    assert_eq!(from_committed.scale, [1.0, 1.0]);
    assert_ne!(from_basis.scale, from_committed.scale);

    // An axis without a preview domain still resolves to the committed domain,
    // so a scene built before the commit is displayed under it rather than
    // being left untransformed.
    let no_preview = HashMap::from([("valueAxis".to_string(), [0.0, 1.0])]);
    let resolved = native_line_axis_preview_from_basis(&committed, &basis, &no_preview).unwrap();
    assert_eq!(resolved.scale[0], from_basis.scale[0]);
}

#[test]
fn native_prepared_scene_uses_the_theme_background() {
    let mut input = native_render_input();
    input.theme.background = Some([0.125, 0.25, 0.5, 1.0]);
    let store = native_render_data_store();
    let layout = prepare_native_layout(&input, &store).unwrap();

    let scene = native_prepared_scene(&layout, &store, RenderMetrics::new(800, 400, 1.0)).unwrap();

    assert_eq!(
        scene.clear_color,
        [0.388_572_87, 0.537_098_7, 0.735_357, 1.0]
    );
}

#[test]
fn native_prepared_scene_uses_registered_columns_for_line_segments() {
    let mut input = native_render_input();
    // Keep this geometry test independent of automatic domain headroom.
    set_fixed_axis_domain(&mut input, "temperatureAxis", [10.0, 20.0]);
    let store = native_render_data_store();
    let layout = prepare_native_layout(&input, &store).unwrap();

    let scene = native_prepared_scene(&layout, &store, RenderMetrics::new(800, 400, 1.0)).unwrap();
    let segments = resident_test_segments(&scene);

    assert_eq!(scene.plot_area, [80, 40, 500, 260]);
    assert_eq!(scene.draw_groups.len(), 1);
    let group = &scene.draw_groups[0];
    assert_eq!(group.scissor, [80, 40, 500, 260]);
    assert_eq!(group.grid_solid.start, 0);
    assert!(group.grid_solid.end > group.grid_solid.start);
    assert_eq!(group.overlay_solid.start, group.grid_solid.end);
    assert!(group.overlay_solid.end > group.overlay_solid.start);
    assert_eq!(
        group.data_solid,
        group.overlay_solid.end..group.overlay_solid.end
    );
    assert_eq!(scene.solid_vertices.len(), group.overlay_solid.end);
    assert_eq!(all_markers(&scene).len(), 0);
    assert_eq!(scene.layer_ranges.len(), 1);
    assert_eq!(scene.layer_ranges[0].line, 0..0);
    assert_eq!(scene.layer_ranges[0].compact_line, 0..0);
    assert_eq!(scene.layer_ranges[0].line, group.line);
    assert_eq!(group.compact_line, 0..0);
    assert_eq!(group.line_draws, 0..1);
    assert_eq!(scene.line_draws.len(), 1);
    assert_eq!(scene.line_draws[0].kind, LineSceneKind::Resident(0));
    assert_eq!(scene.line_draws[0].range, 0..5);
    assert_eq!(segments.len(), 2);
    assert_eq!(scene.compact_line_segments.len(), 0);
    assert_eq!(segments[0].previous, [80.0, 300.0]);
    assert_eq!(segments[0].start, [80.0, 300.0]);
    assert_eq!(segments[0].end, [330.0, 40.0]);
    assert_eq!(segments[0].next, [580.0, 170.0]);
    assert_eq!(segments[0].width, 2.0);
    assert_eq!(segments[0].antialias, 0.5);
    assert_eq!(segments[0].caps, [1.0, 1.0]);
    assert_eq!(segments[1].previous, [80.0, 300.0]);
    assert_eq!(segments[1].start, [330.0, 40.0]);
    assert_eq!(segments[1].end, [580.0, 170.0]);
    assert_eq!(segments[1].next, [580.0, 170.0]);
    assert_eq!(segments[1].caps, [0.0, 1.0]);
}

#[test]
fn native_prepared_scene_preserves_adjacent_resident_series_draw_order() {
    let mut input = native_render_input();
    input.data.fields.push(NativeRenderDataField {
        field_id: "pressure".to_string(),
        kind: "numeric".to_string(),
        length: 3,
        start: None,
        step: None,
    });
    let mut pressure = input.series[0].clone();
    pressure.id = "pressure".to_string();
    pressure.y = "pressure".to_string();
    input.series.push(pressure);
    input.series_visibility.insert("pressure".to_string(), true);

    let mut store = native_render_data_store();
    store
        .register_numeric("pressure".to_string(), vec![11.0, 18.0, 16.0])
        .unwrap();
    let layout = prepare_native_layout(&input, &store).unwrap();

    let scene = native_prepared_scene(&layout, &store, RenderMetrics::new(800, 400, 1.0)).unwrap();

    assert_eq!(scene.line_draws.len(), 2);
    assert_eq!(scene.line_draws[0].kind, LineSceneKind::Resident(0));
    assert_eq!(scene.line_draws[1].kind, LineSceneKind::Resident(1));
    assert_eq!(resident_test_segments(&scene).len(), 4);
    assert_eq!(scene.draw_groups[0].line_draws, 0..2);
}

#[test]
fn native_line_width_uses_thin_antialias_fringe() {
    assert_eq!(native_line_antialias_for_width(1.0), 0.5);
    assert_eq!(native_line_antialias_for_width(2.0), 0.5);
    assert_eq!(native_line_antialias_for_width(8.0), 1.0);
}

#[test]
fn native_prepared_scene_reduces_dense_monotonic_line_segments() {
    let length = 2_000usize;
    let mut input = native_render_input();
    input.data.row_count = length;
    input.data.fields[0].length = length;
    input.data.fields[1].length = length;
    input.series[0].length = length;
    set_fixed_axis_domain(&mut input, "timeAxis", [0.0, 1_999.0]);
    set_fixed_axis_domain(&mut input, "temperatureAxis", [-1.0, 1.0]);
    input.plot_rects[0].width = 100.0;

    let mut store = DataStore::default();
    store
        .register_range("time".to_string(), 0.0, 1.0, length)
        .unwrap();
    store
        .register_numeric(
            "temperature".to_string(),
            (0..length)
                .map(|index| ((index as f64) / 20.0).sin())
                .collect(),
        )
        .unwrap();
    let layout = prepare_native_layout(&input, &store).unwrap();

    let scene = native_prepared_scene(&layout, &store, RenderMetrics::new(800, 400, 1.0)).unwrap();
    let segments = resident_test_segments(&scene);

    assert!(layout.series[0].line_envelope.is_some());
    assert_eq!(layout.series[0].x_direction, Some(1));
    assert!(!segments.is_empty());
    assert_eq!(scene.compact_line_segments.len(), 0);
    assert_eq!(scene.layer_ranges[0].line, 0..0);
    assert_eq!(scene.layer_ranges[0].compact_line, 0..0);
    assert_eq!(scene.draw_groups[0].line, 0..0);
    assert_eq!(scene.draw_groups[0].compact_line, 0..0);
    assert_eq!(scene.draw_groups[0].line_draws, 0..1);
    assert_eq!(scene.line_draws[0].kind, LineSceneKind::Resident(0));
    assert_eq!(scene.line_draws[0].range.len(), segments.len() + 3);
    assert!(
        segments.len() < length,
        "expected dense native line to be reduced below raw segment count, got {}",
        segments.len()
    );
    assert!(segments.iter().all(|segment| segment.join == [0.0, 2.0]));
}

#[test]
fn native_prepared_scene_reduces_dense_area_while_preserving_both_envelopes() {
    let length = 2_000usize;
    let mut input = native_render_input();
    input.data.row_count = length;
    input.data.fields[0].length = length;
    input.data.fields[1].length = length;
    input.data.fields.push(NativeRenderDataField {
        field_id: "lower".to_string(),
        kind: "numeric".to_string(),
        length,
        start: None,
        step: None,
    });
    input.series[0].length = length;
    input.series[0].mark = MarkKind::Area;
    input.series[0].baseline_field = Some("lower".to_string());
    input.series[0].stroke = StrokeStyle {
        color: Some([0.8, 0.2, 0.1, 1.0]),
        width: Some(1.0),
        opacity: None,
        dash: None,
        join: None,
    };
    input.plot_rects[0].width = 100.0;
    set_fixed_axis_domain(&mut input, "timeAxis", [0.0, 1_999.0]);
    set_fixed_axis_domain(&mut input, "temperatureAxis", [-120.0, 120.0]);

    let mut upper = vec![20.0; length];
    upper[777] = 110.0;
    let mut lower = vec![-20.0; length];
    lower[778] = -110.0;
    let mut store = DataStore::default();
    store
        .register_range("time".to_string(), 0.0, 1.0, length)
        .unwrap();
    store
        .register_numeric("temperature".to_string(), upper)
        .unwrap();
    store.register_numeric("lower".to_string(), lower).unwrap();
    let layout = prepare_native_layout(&input, &store).unwrap();

    let path = native_series_area_pixel_path(&layout, &store, &layout.series[0], 1.0).unwrap();
    let finite: Vec<_> = path.iter().copied().flatten().collect();
    assert!(finite.len() < length / 2);
    assert!(finite.iter().any(|point| point.top.pixel[1] < 55.0));
    assert!(finite.iter().any(|point| point.bottom[1] > 285.0));

    let scene = native_prepared_scene(&layout, &store, RenderMetrics::new(800, 400, 1.0)).unwrap();
    assert!(!scene.fills.is_empty());
    assert!(scene.fills.len() < length / 2);
    assert!(scene.line_segments.len() < length / 2);
    assert_eq!(scene.compact_line_segments.len(), 0);
}

#[test]
fn native_exact_monotonic_line_path_uses_visible_index_window() {
    let length = 100_000usize;
    let mut input = native_render_input();
    input.data.row_count = length;
    input.data.fields[0].length = length;
    input.data.fields[1].length = length;
    input.series[0].length = length;
    set_fixed_axis_domain(&mut input, "timeAxis", [50_000.25, 50_030.75]);
    set_fixed_axis_domain(&mut input, "temperatureAxis", [49_990.0, 50_040.0]);

    let mut store = DataStore::default();
    store
        .register_range("time".to_string(), 0.0, 1.0, length)
        .unwrap();
    store
        .register_numeric(
            "temperature".to_string(),
            (0..length).map(|index| index as f64).collect(),
        )
        .unwrap();
    let layout = prepare_native_layout(&input, &store).unwrap();

    let path = native_series_line_pixel_path(&layout, &store, &layout.series[0], 1.0).unwrap();

    let NativeSeriesLinePath::Reduced(runs) = path else {
        panic!("expected stable linear path");
    };
    let [points] = runs.as_slice() else {
        panic!("expected one unbroken run");
    };
    assert_eq!(
        points.len(),
        2,
        "collinear visible window needs only its endpoints"
    );
    let expected =
        native_series_visible_pixel_path(&layout, &store, &layout.series[0], 1.0).unwrap();
    assert_eq!(
        *points.first().unwrap(),
        expected.first().unwrap().unwrap().pixel
    );
    assert_eq!(
        *points.last().unwrap(),
        expected.last().unwrap().unwrap().pixel
    );
}

#[test]
fn native_prepared_scene_preserves_line_gaps_without_reduction() {
    let mut input = native_render_input();
    input.data.row_count = 5;
    input.data.fields[0].length = 5;
    input.data.fields[1].length = 5;
    input.series[0].length = 5;
    set_fixed_axis_domain(&mut input, "timeAxis", [0.0, 4.0]);
    set_fixed_axis_domain(&mut input, "temperatureAxis", [0.0, 2.0]);
    let mut store = DataStore::default();
    store
        .register_range("time".to_string(), 0.0, 1.0, 5)
        .unwrap();
    store
        .register_numeric(
            "temperature".to_string(),
            vec![0.0, 1.0, f64::NAN, 1.0, 2.0],
        )
        .unwrap();
    let layout = prepare_native_layout(&input, &store).unwrap();

    let scene = native_prepared_scene(&layout, &store, RenderMetrics::new(800, 400, 1.0)).unwrap();
    let segments = resident_test_segments(&scene);

    assert!(layout.series[0].line_envelope.is_some());
    assert_eq!(layout.series[0].x_direction, Some(1));
    assert_eq!(segments.len(), 2);
    assert!(segments.iter().all(|segment| {
        segment.start[0] < 330.0 && segment.end[0] <= 205.0
            || segment.start[0] >= 455.0 && segment.end[0] > 455.0
    }));
}

#[test]
fn native_prepared_scene_reduces_dense_gap_series_without_joining_across_nulls() {
    let length = 10_000usize;
    let mut input = native_render_input();
    input.data.row_count = length;
    input.data.fields[0].length = length;
    input.data.fields[1].length = length;
    input.series[0].length = length;
    input.plot_rects[0].width = 500.0;
    set_fixed_axis_domain(&mut input, "timeAxis", [0.0, (length - 1) as f64]);
    set_fixed_axis_domain(&mut input, "temperatureAxis", [0.0, 2.0]);

    let mut values = vec![1.0; length];
    values[4_000..6_000].fill(f64::NAN);
    let mut store = DataStore::default();
    store
        .register_range("time".to_string(), 0.0, 1.0, length)
        .unwrap();
    store
        .register_numeric("temperature".to_string(), values)
        .unwrap();
    let layout = prepare_native_layout(&input, &store).unwrap();

    let scene = native_prepared_scene(&layout, &store, RenderMetrics::new(800, 400, 1.0)).unwrap();
    let segments = resident_test_segments(&scene);

    assert_eq!(layout.series[0].x_direction, Some(1));
    assert!(layout.series[0].line_envelope.is_some());
    assert!(segments.len() < 1_100);
    assert!(segments.iter().all(|segment| {
        let min_x = segment.start[0].min(segment.end[0]);
        let max_x = segment.start[0].max(segment.end[0]);
        !(min_x < 330.0 && max_x > 330.0)
    }));
}

#[test]
fn native_prepared_scene_scales_css_layout_to_device_pixels() {
    let mut input = native_render_input();
    // Keep this geometry test independent of automatic domain headroom.
    set_fixed_axis_domain(&mut input, "temperatureAxis", [10.0, 20.0]);
    let store = native_render_data_store();
    let layout = prepare_native_layout(&input, &store).unwrap();

    let scene = native_prepared_scene(&layout, &store, RenderMetrics::new(1600, 800, 2.0)).unwrap();
    let segments = resident_test_segments(&scene);

    assert_eq!(scene.plot_area, [160, 80, 1000, 520]);
    assert_eq!(segments.len(), 2);
    assert_eq!(segments[0].start, [160.0, 600.0]);
    assert_eq!(segments[0].end, [660.0, 80.0]);
    assert_eq!(segments[0].width, 4.0);
    assert_eq!(segments[0].antialias, 1.0);
}

#[test]
fn native_prepared_scene_retains_vertical_neighbors_but_scissors_to_pane() {
    let mut input = native_render_input();
    set_fixed_axis_domain(&mut input, "temperatureAxis", [10.0, 20.0]);
    let mut store = DataStore::default();
    store.register_range("time".into(), 0.0, 1.0, 3).unwrap();
    store
        .register_numeric("temperature".into(), vec![0.0, 15.0, 0.0])
        .unwrap();
    let layout = prepare_native_layout(&input, &store).unwrap();
    let scene = native_prepared_scene(&layout, &store, RenderMetrics::new(800, 400, 1.0)).unwrap();
    let segments = resident_test_segments(&scene);
    assert_eq!(segments.len(), 2);
    assert_eq!(scene.draw_groups[0].scissor, [80, 40, 500, 260]);
    assert_eq!(segments[0].start, [80.0, 560.0]);
    assert_eq!(segments[0].end, [330.0, 170.0]);
    assert_eq!(segments[1].end, [580.0, 560.0]);
    // The GPU scissor has the same visible intersection as CPU clipping, while
    // the retained endpoints become visible immediately during vertical pan.
    let segment = &segments[0];
    let t = (300.0 - segment.start[1]) / (segment.end[1] - segment.start[1]);
    assert_close_f32(
        segment.start[0] + t * (segment.end[0] - segment.start[0]),
        246.66666,
    );
}

#[test]
fn native_prepared_scene_uses_preview_axis_domains() {
    let mut input = native_render_input();
    // Keep this geometry test independent of automatic domain headroom.
    set_fixed_axis_domain(&mut input, "temperatureAxis", [10.0, 20.0]);
    let store = native_render_data_store();
    let layout = prepare_native_layout(&input, &store).unwrap();
    let preview_domains = HashMap::from([("timeAxis".to_string(), [0.5_f64, 1.5_f64])]);
    let preview_layout = native_layout_with_preview_domains(&layout, Some(&preview_domains));

    let scene = native_prepared_scene(
        preview_layout.as_ref(),
        &store,
        RenderMetrics::new(800, 400, 1.0),
    )
    .unwrap();
    let segments = resident_test_segments(&scene);

    assert_eq!(segments.len(), 2);
    // Overscan keeps the real neighbouring points, while the original scissor
    // and clipping still produce exactly the same visible line intersections.
    assert!(segments[0].start[0] < 80.0);
    assert!(segments[1].end[0] > 580.0);
    assert_eq!(scene.draw_groups[0].scissor, [80, 40, 500, 260]);
    let first = &segments[0];
    let last = &segments[1];
    let y_at = |segment: &LineSegmentInstance, x: f32| {
        segment.start[1]
            + (segment.end[1] - segment.start[1]) * (x - segment.start[0])
                / (segment.end[0] - segment.start[0])
    };
    assert_close_f32(y_at(first, 80.0), 170.0);
    assert_eq!(first.end, [330.0, 40.0]);
    assert_eq!(last.start, [330.0, 40.0]);
    assert_close_f32(y_at(last, 580.0), 105.0);
}

#[test]
fn native_prepared_scene_groups_geometry_by_measured_pane_scissor() {
    let mut input = native_render_input();
    input.panes.push(NativeRenderPane {
        id: "diagnostics".to_string(),
        x_axes: vec!["timeAxis".to_string()],
        y_axes: vec!["temperatureAxis".to_string()],
    });
    input.plot_rects[0].height = 120.0;
    input.plot_rects.push(NativeRenderPlotRect {
        pane_id: "diagnostics".to_string(),
        x: 80.0,
        y: 180.0,
        width: 500.0,
        height: 100.0,
    });
    input.series.push(NativeRenderSeries {
        point_styles: Vec::new(),
        options: None,
        id: "diagnosticTemperature".to_string(),
        mark: MarkKind::Line,
        pane: "diagnostics".to_string(),
        x: "time".to_string(),
        x_axis: "timeAxis".to_string(),
        y: "temperature".to_string(),
        y_axis: "temperatureAxis".to_string(),
        visible: true,
        length: 3,
        color: None,
        color_override: None,
        opacity: None,
        stroke: StrokeStyle::default(),
        fill: FillStyle::default(),
        marker: MarkerStyle::default(),
        show_markers: false,
        width: None,
        baseline: None,
        baseline_field: None,
        stacked: false,
        curve: LineCurve::Linear,
    });
    input
        .series_visibility
        .insert("diagnosticTemperature".to_string(), true);
    input
        .axis_domains
        .get_mut("timeAxis")
        .unwrap()
        .contributors
        .push("diagnosticTemperature".to_string());
    input
        .axis_domains
        .get_mut("temperatureAxis")
        .unwrap()
        .contributors
        .push("diagnosticTemperature".to_string());
    let store = native_render_data_store();
    let layout = prepare_native_layout(&input, &store).unwrap();

    let scene = native_prepared_scene(&layout, &store, RenderMetrics::new(800, 400, 1.0)).unwrap();

    assert_eq!(scene.draw_groups.len(), 2);
    assert_eq!(scene.draw_groups[0].scissor, [80, 40, 500, 120]);
    assert_eq!(scene.draw_groups[1].scissor, [80, 180, 500, 100]);
    assert_eq!(scene.draw_groups[0].line_draws, 0..1);
    assert_eq!(scene.draw_groups[1].line_draws, 1..2);
    assert_eq!(scene.layer_ranges.len(), 2);
    assert_eq!(scene.layer_ranges[0].line, scene.draw_groups[0].line);
    assert_eq!(scene.layer_ranges[1].line, scene.draw_groups[1].line);
    assert!(scene.draw_groups[0].overlay_solid.end <= scene.draw_groups[1].grid_solid.start);
}

#[test]
fn native_prepared_scene_keeps_boundary_crossing_areas_for_the_scissor_of_the_pane() {
    let mut input = native_render_input();
    input.series[0].mark = MarkKind::Area;
    set_fixed_axis_domain(&mut input, "temperatureAxis", [0.0, 10.0]);
    let mut store = DataStore::default();
    store
        .register_range("time".to_string(), 0.0, 1.0, 3)
        .unwrap();
    store
        .register_numeric("temperature".to_string(), vec![0.0, 15.0, 0.0])
        .unwrap();
    let layout = prepare_native_layout(&input, &store).unwrap();

    let scene = native_prepared_scene(&layout, &store, RenderMetrics::new(800, 400, 1.0)).unwrap();

    assert_eq!(scene.line_segments.len(), 0);
    assert_eq!(all_markers(&scene).len(), 0);
    assert_eq!(scene.layer_ranges[0].fill, 0..2);
    assert_eq!(scene.layer_ranges[0].fill, scene.draw_groups[0].fill);
    assert_eq!(scene.draw_groups[0].scissor, [80, 40, 500, 260]);
    // The peak keeps its place above the pane, so the edges that leave the pane keep their slope.
    let corners = fill_corners(&scene.fills, RenderMetrics::new(800, 400, 1.0));
    assert!((corners[2][0] - 330.0).abs() < 1e-3);
    assert!((corners[2][1] + 90.0).abs() < 1e-3, "{corners:?}");
}

#[test]
fn native_prepared_scene_clips_boundary_crossing_bar_solids_to_pane() {
    let mut input = native_render_input();
    input.series[0].mark = MarkKind::Bar;
    input.theme.marks.bar.corner_radius = Some(6.0);
    let mut store = DataStore::default();
    store
        .register_range("time".to_string(), 0.0, 1.0, 3)
        .unwrap();
    store
        .register_numeric("temperature".to_string(), vec![0.0, 15.0, 25.0])
        .unwrap();
    let layout = prepare_native_layout(&input, &store).unwrap();

    let scene = native_prepared_scene(&layout, &store, RenderMetrics::new(800, 400, 1.0)).unwrap();

    assert_eq!(scene.line_segments.len(), 0);
    assert_eq!(all_markers(&scene).len(), 0);
    assert!(scene.layer_ranges[0].solid.start < scene.layer_ranges[0].solid.end);
    assert_eq!(scene.layer_ranges[0].solid, scene.draw_groups[0].data_solid);
    for vertex in &scene.solid_vertices[scene.layer_ranges[0].solid.clone()] {
        let pixel = native_clip_to_pixel(vertex.position, RenderMetrics::new(800, 400, 1.0));
        assert!(
            pixel[0] >= 80.0 - 1e-4
                && pixel[0] <= 580.0 + 1e-4
                && pixel[1] >= 40.0 - 1e-4
                && pixel[1] <= 300.0 + 1e-4,
            "bar vertex should be clipped inside pane, got {pixel:?}"
        );
    }
}

#[test]
fn native_prepared_scene_renders_scatter_markers_from_registered_columns() {
    let mut input = native_render_input();
    input.series[0].mark = MarkKind::Scatter;
    input.series[0].marker = MarkerStyle {
        shape: Some(MarkerShape::Diamond),
        radius: Some(6.0),
        fill: FillStyle {
            gradient: None,
            color: Some([0.2, 0.4, 0.8, 0.9]),
            opacity: None,
        },
        stroke: StrokeStyle {
            color: Some([0.9, 0.8, 0.1, 1.0]),
            width: Some(1.5),
            opacity: Some(0.5),
            dash: None,
            join: None,
        },
    };
    let store = native_render_data_store();
    let layout = prepare_native_layout(&input, &store).unwrap();

    let scene = native_prepared_scene(&layout, &store, RenderMetrics::new(800, 400, 1.0)).unwrap();

    assert_eq!(scene.line_segments.len(), 0);
    assert_eq!(all_markers(&scene).len(), 3);
    assert_eq!(all_markers(&scene)[0].radius, 6.0);
    assert_eq!(all_markers(&scene)[0].shape, 2.0);
    assert_eq!(all_markers(&scene)[0].color, [0.2, 0.4, 0.8, 0.9]);
    // Automatic domains keep the whole marker and its stroke inside the plot.
    let points = native_series_pixel_points(&layout, &store, &layout.series[0], 1.0, 0).unwrap();
    assert_eq!(
        all_markers(&scene)[0].center,
        native_pixel_to_clip(points[0].pixel, RenderMetrics::new(800, 400, 1.0))
    );
    assert_eq!(all_markers(&scene)[0].stroke_width, 1.5);
    assert_eq!(all_markers(&scene)[0].stroke_color, [0.9, 0.8, 0.1, 0.5]);
}

#[test]
fn native_marker_centers_keep_subpixel_positions_for_zoom() {
    let metrics = RenderMetrics::new(800, 400, 1.0);
    let points = [100.1, 100.2].map(|x| [x, 120.25]);
    let centers = points.map(|point| native_pixel_to_clip(point, metrics));
    assert_ne!(centers[0], centers[1]);
    for (center, point) in centers.iter().zip(points) {
        let projected = [(center[0] + 1.0) * 400.0, (1.0 - center[1]) * 200.0];
        assert!((projected[0] - point[0]).abs() < 0.0001);
        assert!((projected[1] - point[1]).abs() < 0.0001);
    }
}

#[test]
fn native_prepared_scene_renders_line_markers_from_theme() {
    let mut input = native_render_input();
    input.theme.marks.line.markers = Some(MarkerStyle {
        shape: Some(MarkerShape::Square),
        radius: Some(5.0),
        fill: FillStyle {
            gradient: None,
            color: Some([0.3, 0.6, 0.9, 1.0]),
            opacity: None,
        },
        stroke: StrokeStyle::default(),
    });
    let store = native_render_data_store();
    let layout = prepare_native_layout(&input, &store).unwrap();

    let scene = native_prepared_scene(&layout, &store, RenderMetrics::new(800, 400, 1.0)).unwrap();
    let segments = resident_test_segments(&scene);

    assert!(layout.series[0].show_markers);
    assert_eq!(segments.len(), 2);
    assert_eq!(all_markers(&scene).len(), 3);
    assert!(
        all_markers(&scene)
            .iter()
            .all(|marker| marker.radius == 5.0 && marker.shape == 1.0)
    );
}

#[test]
fn native_prepared_scene_renders_every_dense_scatter_marker() {
    let point_count = 6_001usize;
    let mut input = native_render_input();
    input.data.row_count = point_count;
    input.data.fields[0].length = point_count;
    input.data.fields[1].length = point_count;
    input.series[0].mark = MarkKind::Scatter;
    input.series[0].length = point_count;
    set_fixed_axis_domain(&mut input, "timeAxis", [0.0, (point_count - 1) as f64]);
    set_fixed_axis_domain(&mut input, "temperatureAxis", [0.0, 1.0]);

    let mut store = DataStore::default();
    store
        .register_range("time".to_string(), 0.0, 1.0, point_count)
        .unwrap();
    store
        .register_numeric("temperature".to_string(), vec![0.5; point_count])
        .unwrap();
    let layout = prepare_native_layout(&input, &store).unwrap();

    let scene = native_prepared_scene(&layout, &store, RenderMetrics::new(800, 400, 1.0)).unwrap();

    assert_eq!(scene.line_segments.len(), 0);
    assert_eq!(all_markers(&scene).len(), point_count);
}

#[test]
fn native_prepared_scene_applies_series_color_and_opacity() {
    let mut input = native_render_input();
    input.series[0].color = Some([0.2, 0.4, 0.8, 0.9]);
    input.series[0].opacity = Some(0.35);
    let store = native_render_data_store();
    let layout = prepare_native_layout(&input, &store).unwrap();

    let scene = native_prepared_scene(&layout, &store, RenderMetrics::new(800, 400, 1.0)).unwrap();
    let segments = resident_test_segments(&scene);

    assert_eq!(segments[0].color, [0.2, 0.4, 0.8, 0.35]);
}

#[test]
fn native_prepared_scene_routes_color_overrides_through_the_gpu_palette() {
    let mut input = native_render_input();
    input.series[0].color_override = Some([0.9, 0.1, 0.2, 1.0]);
    let store = native_render_data_store();
    let layout = prepare_native_layout(&input, &store).unwrap();

    let scene = native_prepared_scene(&layout, &store, RenderMetrics::new(800, 400, 1.0)).unwrap();
    let segments = resident_test_segments(&scene);

    assert_eq!(scene.palette.colors[0], [0.9, 0.1, 0.2, 1.0]);
    assert_eq!(segments[0].color, [-1.0, 1.0, -1.0, 0.0]);
}

#[test]
fn native_series_styles_inherit_from_theme_and_allow_explicit_overrides() {
    let mut input = native_render_input();
    input.theme.palette = vec![[0.9, 0.1, 0.1, 1.0]];
    input.theme.marks.line.stroke = StrokeStyle {
        color: Some([0.1, 0.8, 0.2, 1.0]),
        width: Some(5.0),
        opacity: Some(0.5),
        dash: None,
        join: None,
    };
    let store = native_render_data_store();

    let themed = prepare_native_layout(&input, &store).unwrap();
    assert_eq!(themed.series[0].line_width, 5.0);
    assert_eq!(themed.series[0].stroke_color, Some([0.1, 0.8, 0.2, 0.5]));

    input.series[0].stroke = StrokeStyle {
        color: Some([0.2, 0.3, 0.9, 1.0]),
        width: Some(3.0),
        opacity: Some(0.25),
        dash: None,
        join: None,
    };
    let overridden = prepare_native_layout(&input, &store).unwrap();
    assert_eq!(overridden.series[0].line_width, 3.0);
    assert_eq!(
        overridden.series[0].stroke_color,
        Some([0.2, 0.3, 0.9, 0.25])
    );
}

#[test]
fn native_prepared_scene_renders_area_solids_from_registered_columns() {
    let mut input = native_render_input();
    input.series[0].mark = MarkKind::Area;
    let store = native_render_data_store();
    let layout = prepare_native_layout(&input, &store).unwrap();

    let scene = native_prepared_scene(&layout, &store, RenderMetrics::new(800, 400, 1.0)).unwrap();

    assert_eq!(scene.line_segments.len(), 0);
    assert_eq!(all_markers(&scene).len(), 0);
    assert_eq!(scene.draw_groups.len(), 1);
    assert_eq!(scene.layer_ranges[0].fill, scene.draw_groups[0].fill);
    assert_eq!(scene.layer_ranges[0].fill, 0..2);
}

#[test]
fn native_prepared_scene_renders_step_after_paths_and_picks_the_held_value() {
    let mut input = native_render_input();
    // Keep this geometry test independent of automatic domain headroom.
    set_fixed_axis_domain(&mut input, "temperatureAxis", [10.0, 20.0]);
    input.series[0].curve = LineCurve::StepAfter;
    let store = native_render_data_store();
    let layout = prepare_native_layout(&input, &store).unwrap();

    let scene = native_prepared_scene(&layout, &store, RenderMetrics::new(800, 400, 1.0)).unwrap();

    assert_eq!(scene.line_segments.len(), 4);
    assert_eq!(scene.line_segments[0].start, [80.0, 300.0]);
    assert_eq!(scene.line_segments[0].end, [330.0, 300.0]);
    assert_eq!(scene.line_segments[1].start, [330.0, 300.0]);
    assert_eq!(scene.line_segments[1].end, [330.0, 40.0]);

    let pick = native_pick_series_interpolated_x_candidate(&layout, &store, &layout.series[0], 0.5)
        .expect("step path should be pickable");
    assert_eq!(pick.item.y, 10.0);
    assert_eq!(pick.item.index, 0);
}

#[test]
fn native_prepared_scene_step_before_draws_and_picks_preceding_interval() {
    let mut input = native_render_input();
    set_fixed_axis_domain(&mut input, "temperatureAxis", [10.0, 20.0]);
    input.series[0].curve = LineCurve::StepBefore;
    let store = native_render_data_store();
    let layout = prepare_native_layout(&input, &store).unwrap();
    let scene = native_prepared_scene(&layout, &store, RenderMetrics::new(800, 400, 1.0)).unwrap();
    assert_eq!(scene.line_segments.len(), 4);
    assert_eq!(scene.line_segments[0].start, [80.0, 300.0]);
    assert_eq!(scene.line_segments[0].end, [80.0, 40.0]);
    assert_eq!(scene.line_segments[1].start, [80.0, 40.0]);
    assert_eq!(scene.line_segments[1].end, [330.0, 40.0]);
    let pick = native_pick_series_interpolated_x_candidate(&layout, &store, &layout.series[0], 0.5)
        .unwrap();
    assert_eq!(pick.item.y, 20.0);
    assert_eq!(pick.item.index, 1);
    let exact =
        native_pick_series_interpolated_x_candidate(&layout, &store, &layout.series[0], 0.0)
            .unwrap();
    assert_eq!(exact.item.y, 10.0);
    let mut gap_store = native_render_data_store();
    gap_store
        .register_numeric("temperature".to_string(), vec![10.0, f64::NAN, 20.0])
        .unwrap();
    let gap_layout = prepare_native_layout(&input, &gap_store).unwrap();
    assert!(
        native_pick_series_interpolated_x_candidate(
            &gap_layout,
            &gap_store,
            &gap_layout.series[0],
            0.5
        )
        .is_none()
    );
}

#[test]
fn native_prepared_scene_step_before_area_fills_preceding_interval() {
    let mut input = native_render_input();
    set_fixed_axis_domain(&mut input, "temperatureAxis", [0.0, 20.0]);
    input.series[0].curve = LineCurve::StepBefore;
    input.series[0].mark = MarkKind::Area;
    input.series[0].baseline = Some(0.0);
    let store = native_render_data_store();
    let layout = prepare_native_layout(&input, &store).unwrap();
    let metrics = RenderMetrics::new(800, 400, 1.0);
    let scene = native_prepared_scene(&layout, &store, metrics).unwrap();
    let fills = &scene.fills[scene.layer_ranges[0].fill.clone()];
    assert!(!fills.is_empty());
    for pixel in fill_corners(&fills[..1], metrics) {
        assert!((pixel[1] - 40.0).abs() < 1e-3 || (pixel[1] - 300.0).abs() < 1e-3);
    }
}

#[test]
fn native_prepared_scene_expands_named_dash_patterns() {
    let mut input = native_render_input();
    input.series[0].stroke.dash = Some(StrokeDash::DashDot);
    let store = native_render_data_store();
    let layout = prepare_native_layout(&input, &store).unwrap();

    let scene = native_prepared_scene(&layout, &store, RenderMetrics::new(800, 400, 1.0)).unwrap();

    assert!(scene.line_segments.len() > 2);
    assert!(
        scene
            .line_segments
            .iter()
            .all(|segment| segment.caps == [1.0, 1.0])
    );
}

#[test]
fn native_prepared_scene_renders_variable_baseline_area_bands() {
    let mut input = native_render_input();
    input.series[0].mark = MarkKind::Area;
    input.series[0].baseline_field = Some("lower".to_string());
    input.data.fields.push(NativeRenderDataField {
        field_id: "lower".to_string(),
        kind: "numeric".to_string(),
        length: 3,
        start: None,
        step: None,
    });
    set_fixed_axis_domain(&mut input, "temperatureAxis", [0.0, 20.0]);
    let mut store = native_render_data_store();
    store
        .register_numeric("lower".to_string(), vec![5.0, 8.0, 12.0])
        .unwrap();
    let layout = prepare_native_layout(&input, &store).unwrap();

    assert_eq!(layout.axis_extents[1].domain, [5.0, 20.0]);
    let scene = native_prepared_scene(&layout, &store, RenderMetrics::new(800, 400, 1.0)).unwrap();
    let band_pixels = fill_corners(
        &scene.fills[scene.layer_ranges[0].fill.clone()],
        RenderMetrics::new(800, 400, 1.0),
    );
    assert!(
        band_pixels
            .iter()
            .any(|pixel| (pixel[1] - 235.0).abs() < 1e-3)
    );
    assert!(
        band_pixels
            .iter()
            .any(|pixel| (pixel[1] - 196.0).abs() < 1e-3)
    );

    let point = native_series_point(&layout, &store, &layout.series[0], 1).unwrap();
    assert!(matches!(
        point.item.geometry,
        NativePickGeometry::Area { baseline } if baseline == 8.0
    ));
}

#[test]
fn native_prepared_scene_draws_a_styled_zero_line_inside_the_domain() {
    let mut input = native_render_input();
    set_fixed_axis_domain(&mut input, "temperatureAxis", [-10.0, 20.0]);
    input.axes[1].zero_line = Some(StrokeStyle {
        color: Some([0.9, 0.1, 0.2, 1.0]),
        width: Some(2.0),
        opacity: Some(0.5),
        dash: None,
        join: None,
    });
    let store = native_render_data_store();
    let layout = prepare_native_layout(&input, &store).unwrap();

    let scene = native_prepared_scene(&layout, &store, RenderMetrics::new(800, 400, 1.0)).unwrap();

    assert!(
        scene
            .solid_vertices
            .iter()
            .any(|vertex| vertex.color == [0.9, 0.1, 0.2, 0.5])
    );
}

#[test]
fn native_prepared_scene_renders_bar_solids_from_registered_columns() {
    let mut input = native_render_input();
    input.series[0].mark = MarkKind::Bar;
    input.theme.marks.bar.corner_radius = Some(6.0);
    let store = native_render_data_store();
    let layout = prepare_native_layout(&input, &store).unwrap();

    let scene = native_prepared_scene(&layout, &store, RenderMetrics::new(800, 400, 1.0)).unwrap();

    assert_eq!(scene.line_segments.len(), 0);
    assert_eq!(all_markers(&scene).len(), 0);
    assert_eq!(scene.draw_groups.len(), 1);
    assert_eq!(scene.layer_ranges[0].solid, scene.draw_groups[0].data_solid);
    assert_eq!(
        scene.layer_ranges[0].solid.end - scene.layer_ranges[0].solid.start,
        18
    );
}

#[test]
fn native_prepared_scene_renders_area_and_bar_strokes() {
    for mark in [MarkKind::Area, MarkKind::Bar] {
        let mut input = native_render_input();
        input.series[0].mark = mark;
        input.series[0].stroke = StrokeStyle {
            color: Some([0.8, 0.2, 0.1, 1.0]),
            width: Some(3.0),
            opacity: None,
            dash: None,
            join: None,
        };
        let store = native_render_data_store();
        let layout = prepare_native_layout(&input, &store).unwrap();

        let scene =
            native_prepared_scene(&layout, &store, RenderMetrics::new(800, 400, 1.0)).unwrap();

        let outline = resident_test_segments(&scene);
        assert!(
            !outline.is_empty()
                || scene
                    .solid_vertices
                    .iter()
                    .any(|v| v.stroke_width == 3.0 && v.stroke == [0.8, 0.2, 0.1, 1.0]),
            "{mark:?} stroke is missing"
        );
        assert_eq!(scene.layer_ranges[0].line, 0..scene.line_segments.len());
        assert!(
            outline
                .iter()
                .all(|segment| { segment.color == [0.8, 0.2, 0.1, 1.0] && segment.width == 3.0 })
        );
    }
}

#[test]
fn native_axis_domain_proposal_wheel_uses_prepared_scale_geometry() {
    let input = native_render_input();
    let store = native_render_data_store();
    let layout = prepare_native_layout(&input, &store).unwrap();
    let mut pan_cache = None;

    let proposal = native_axis_domain_proposal(
        &layout,
        &mut pan_cache,
        &NativeAxisDomainProposalRequest::Wheel {
            target: None,
            basis: layout
                .scales
                .iter()
                .map(|scale| (scale.axis_id.clone(), scale.domain))
                .collect(),
            x: 330.0,
            y: 170.0,
            delta_y: -600.0,
            delta_mode: Some(0.0),
            mode: Some("x".to_string()),
        },
    );

    assert!(proposal.active);
    assert_eq!(proposal.pane_id.as_deref(), Some("main"));
    assert_eq!(proposal.axes.len(), 1);
    assert_eq!(proposal.axes[0].axis_id, "timeAxis");
    assert_eq!(proposal.axes[0].dimension, "x");
    let domain = fixed_proposal_domain(&proposal.axes[0]);
    assert_close(domain[0], 1.0 - (-0.6_f64).exp());
    assert_close(domain[1], 1.0 + (-0.6_f64).exp());
}

#[test]
fn native_zoomed_domain_preserves_precision_floor_for_deep_zoom() {
    let domain = [1_700_000_000_000.0, 1_700_000_001_000.0];
    let next = native_zoomed_domain(domain, 1_700_000_000_500.0, f64::MIN_POSITIVE);
    let span = next[1] - next[0];

    assert!(native_valid_domain(next));
    assert!(span >= native_minimum_interaction_domain_span(domain) * 0.99);
}

#[test]
fn native_axis_domain_proposal_pan_reuses_drag_start_basis() {
    let input = native_render_input();
    let store = native_render_data_store();
    let layout = prepare_native_layout(&input, &store).unwrap();
    let mut pan_cache = None;

    let first = native_axis_domain_proposal(
        &layout,
        &mut pan_cache,
        &NativeAxisDomainProposalRequest::Pan {
            target: None,
            interaction_id: Some(NativeInteractionId::String("drag-1".to_string())),
            start_x: 330.0,
            start_y: 170.0,
            x: 430.0,
            y: 170.0,
            mode: Some("x".to_string()),
        },
    );
    let first_domain = fixed_proposal_domain(&first.axes[0]);
    assert_close(first_domain[0], -0.4);
    assert_close(first_domain[1], 1.6);

    let mut panned_input = native_render_input();
    set_fixed_axis_domain(&mut panned_input, "timeAxis", [-0.4, 1.6]);
    let panned_layout = prepare_native_layout(&panned_input, &store).unwrap();

    let second = native_axis_domain_proposal(
        &panned_layout,
        &mut pan_cache,
        &NativeAxisDomainProposalRequest::Pan {
            target: None,
            interaction_id: Some(NativeInteractionId::String("drag-1".to_string())),
            start_x: 330.0,
            start_y: 170.0,
            x: 580.0,
            y: 170.0,
            mode: Some("x".to_string()),
        },
    );
    let second_domain = fixed_proposal_domain(&second.axes[0]);
    assert_close(second_domain[0], -1.0);
    assert_close(second_domain[1], 1.0);
    let returned = native_axis_domain_proposal(
        &panned_layout,
        &mut pan_cache,
        &NativeAxisDomainProposalRequest::Pan {
            target: None,
            interaction_id: Some(NativeInteractionId::String("drag-1".to_string())),
            start_x: 330.0,
            start_y: 170.0,
            x: 330.0,
            y: 170.0,
            mode: Some("x".to_string()),
        },
    );
    assert!(returned.active);
    assert_eq!(fixed_proposal_domain(&returned.axes[0]), [0.0, 2.0]);
}

#[test]
fn native_axis_domain_proposal_pan_preserves_span_outside_visible_range() {
    let input = native_render_input();
    let store = native_render_data_store();
    let layout = prepare_native_layout(&input, &store).unwrap();
    let mut pan_cache = None;

    let proposal = native_axis_domain_proposal(
        &layout,
        &mut pan_cache,
        &NativeAxisDomainProposalRequest::Pan {
            target: None,
            interaction_id: Some(NativeInteractionId::String("drag-outside".to_string())),
            start_x: 330.0,
            start_y: 170.0,
            x: 2830.0,
            y: 170.0,
            mode: Some("x".to_string()),
        },
    );

    assert!(proposal.active);
    let domain = fixed_proposal_domain(&proposal.axes[0]);
    assert_close(domain[0], -10.0);
    assert_close(domain[1], -8.0);
    assert_close(domain[1] - domain[0], 2.0);
}

#[test]
fn native_axis_domain_proposal_select_inverts_prepared_scale_geometry() {
    let mut input = native_render_input();
    // Keep this geometry test independent of automatic domain headroom.
    set_fixed_axis_domain(&mut input, "temperatureAxis", [10.0, 20.0]);
    let store = native_render_data_store();
    let layout = prepare_native_layout(&input, &store).unwrap();
    let mut pan_cache = None;

    let proposal = native_axis_domain_proposal(
        &layout,
        &mut pan_cache,
        &NativeAxisDomainProposalRequest::Select {
            target: None,
            start_x: 205.0,
            start_y: 105.0,
            x: 455.0,
            y: 235.0,
            mode: Some("xy".to_string()),
        },
    );

    assert!(proposal.active);
    assert_eq!(proposal.pane_id.as_deref(), Some("main"));
    assert_eq!(proposal.axes.len(), 2);
    assert_eq!(proposal.axes[0].axis_id, "timeAxis");
    assert_eq!(fixed_proposal_domain(&proposal.axes[0]), [0.5, 1.5]);
    assert_eq!(proposal.axes[1].axis_id, "temperatureAxis");
    assert_eq!(fixed_proposal_domain(&proposal.axes[1]), [12.5, 17.5]);
}

#[test]
fn native_axis_domain_proposal_reset_targets_pane_axes() {
    let input = native_render_input();
    let store = native_render_data_store();
    let layout = prepare_native_layout(&input, &store).unwrap();
    let mut pan_cache = None;

    let proposal = native_axis_domain_proposal(
        &layout,
        &mut pan_cache,
        &NativeAxisDomainProposalRequest::Reset {
            target: None,
            x: 330.0,
            y: 170.0,
            mode: None,
        },
    );

    assert!(proposal.active);
    assert_eq!(proposal.pane_id.as_deref(), Some("main"));
    assert_eq!(proposal.axes.len(), 2);
    assert_eq!(proposal.axes[0].axis_id, "timeAxis");
    assert_eq!(proposal.axes[0].dimension, "x");
    assert!(matches!(
        proposal.axes[0].next,
        NativeAxisDomainProposalNext::Data
    ));
    assert_eq!(proposal.axes[1].axis_id, "temperatureAxis");
    assert_eq!(proposal.axes[1].dimension, "y");
    assert!(matches!(
        proposal.axes[1].next,
        NativeAxisDomainProposalNext::Data
    ));
}

#[test]
fn native_axis_domain_proposal_returns_inactive_outside_measured_panes() {
    let input = native_render_input();
    let store = native_render_data_store();
    let layout = prepare_native_layout(&input, &store).unwrap();
    let mut pan_cache = None;

    let proposal = native_axis_domain_proposal(
        &layout,
        &mut pan_cache,
        &NativeAxisDomainProposalRequest::Wheel {
            target: None,
            basis: layout
                .scales
                .iter()
                .map(|scale| (scale.axis_id.clone(), scale.domain))
                .collect(),
            x: 0.0,
            y: 0.0,
            delta_y: -100.0,
            delta_mode: None,
            mode: Some("x".to_string()),
        },
    );

    assert!(!proposal.active);
    assert!(proposal.axes.is_empty());
}

#[test]
fn native_pick_x_mode_uses_prepared_layout_and_registered_columns() {
    let input = native_render_input();
    let store = native_render_data_store();
    let layout = prepare_native_layout(&input, &store).unwrap();

    let pick = native_pick(&layout, &store, 330.0, 170.0, NativePickOptions::default());

    assert!(pick.active);
    assert_eq!(pick.pane_id.as_deref(), Some("main"));
    assert_eq!(pick.x_axis_id.as_deref(), Some("timeAxis"));
    assert_eq!(pick.x, Some(1.0));
    assert_eq!(pick.canvas_x, Some(330.0));
    assert_eq!(pick.canvas_y, Some(170.0));
    assert_eq!(pick.items.len(), 1);
    assert_eq!(pick.items[0].pane_id, "main");
    assert_eq!(pick.items[0].series_id, "temperature");
    assert_eq!(pick.items[0].x_axis_id, "timeAxis");
    assert_eq!(pick.items[0].y_axis_id, "temperatureAxis");
    assert_eq!(pick.items[0].index, 1);
    assert_eq!(pick.items[0].x, 1.0);
    assert_eq!(pick.items[0].y, 20.0);
    assert_eq!(pick.items[0].distance_px, 0.0);
    assert_eq!(pick.items[0].mark, MarkKind::Line);
    assert_eq!(pick.items[0].provenance.source_indices, vec![1]);
    assert!(matches!(pick.items[0].geometry, NativePickGeometry::Point));
}

#[test]
fn native_pick_x_mode_snaps_to_the_nearest_supplied_x_value() {
    let input = native_render_input();
    let store = native_render_data_store();
    let layout = prepare_native_layout(&input, &store).unwrap();
    let pointer_canvas_x =
        interpolate_axis_position(1.24, layout.scales[0].domain, layout.scales[0].range);
    assert!(
        (pointer_canvas_x - 330.0).abs() > default_native_pick_tolerance_px(),
        "fixture must place the pointer beyond the ordinary hover tolerance"
    );

    let pick = native_pick(
        &layout,
        &store,
        pointer_canvas_x,
        170.0,
        NativePickOptions::default(),
    );

    assert!(pick.active);
    assert_eq!(pick.x, Some(1.0));
    assert_eq!(pick.canvas_x, Some(330.0));
    assert_eq!(pick.items.len(), 1);
    assert_eq!(pick.items[0].index, 1);
    assert_eq!(pick.items[0].x, 1.0);
    assert_eq!(pick.items[0].y, 20.0);
    assert_eq!(pick.items[0].provenance.source_indices, vec![1]);
    assert!(matches!(pick.items[0].geometry, NativePickGeometry::Point));

    let cutoff_pick = native_pick(
        &layout,
        &store,
        pointer_canvas_x,
        170.0,
        NativePickOptions {
            tolerance_px: Some(default_native_pick_tolerance_px()),
            ..NativePickOptions::default()
        },
    );
    assert!(!cutoff_pick.active);
}

#[test]
fn native_keyboard_navigation_moves_between_visible_samples_and_reports_boundaries() {
    let input = native_render_input();
    let store = native_render_data_store();
    let layout = prepare_native_layout(&input, &store).unwrap();

    let first = native_navigate_pick(
        &layout,
        &store,
        &NativeNavigatePickRequest {
            pane_id: Some("main".to_string()),
            current: None,
            direction: "first".to_string(),
            step: 1,
        },
    );
    assert!(first.active);
    assert_eq!(first.items[0].index, 0);
    assert_eq!(first.items[0].x, 0.0);

    let next = native_navigate_pick(
        &layout,
        &store,
        &NativeNavigatePickRequest {
            pane_id: Some("main".to_string()),
            current: Some(NativeNavigatePickCurrent {
                series_id: "temperature".to_string(),
                index: 0,
            }),
            direction: "next-x".to_string(),
            step: 2,
        },
    );
    assert!(next.active);
    assert_eq!(next.items[0].index, 2);
    assert_eq!(next.items[0].x, 2.0);

    let before_first = native_navigate_pick(
        &layout,
        &store,
        &NativeNavigatePickRequest {
            pane_id: Some("main".to_string()),
            current: Some(NativeNavigatePickCurrent {
                series_id: "temperature".to_string(),
                index: 0,
            }),
            direction: "previous-x".to_string(),
            step: 1,
        },
    );
    assert!(!before_first.active);
}

#[test]
fn native_pick_x_modes_distinguish_samples_from_interpolation_across_series() {
    let mut input = native_render_input();
    input.data.fields.push(NativeRenderDataField {
        field_id: "offsetTime".to_string(),
        kind: "numeric".to_string(),
        length: 3,
        start: None,
        step: None,
    });
    input.data.fields.push(NativeRenderDataField {
        field_id: "pressure".to_string(),
        kind: "numeric".to_string(),
        length: 3,
        start: None,
        step: None,
    });
    input.series.push(NativeRenderSeries {
        point_styles: Vec::new(),
        options: None,
        id: "pressure".to_string(),
        mark: MarkKind::Line,
        pane: "main".to_string(),
        x: "offsetTime".to_string(),
        x_axis: "timeAxis".to_string(),
        y: "pressure".to_string(),
        y_axis: "temperatureAxis".to_string(),
        visible: true,
        length: 3,
        color: None,
        color_override: None,
        opacity: None,
        stroke: StrokeStyle::default(),
        fill: FillStyle::default(),
        marker: MarkerStyle::default(),
        show_markers: false,
        width: None,
        baseline: None,
        baseline_field: None,
        stacked: false,
        curve: LineCurve::Linear,
    });
    input
        .axis_domains
        .get_mut("timeAxis")
        .unwrap()
        .contributors
        .push("pressure".to_string());
    input
        .axis_domains
        .get_mut("temperatureAxis")
        .unwrap()
        .contributors
        .push("pressure".to_string());
    input.series_visibility.insert("pressure".to_string(), true);

    let mut store = native_render_data_store();
    store
        .register_numeric("offsetTime".to_string(), vec![0.2, 1.4, 1.8])
        .unwrap();
    store
        .register_numeric("pressure".to_string(), vec![12.0, 18.0, 14.0])
        .unwrap();
    let layout = prepare_native_layout(&input, &store).unwrap();
    let canvas_x = interpolate_axis_position(1.24, layout.scales[0].domain, layout.scales[0].range);

    let snapped = native_pick(
        &layout,
        &store,
        canvas_x,
        170.0,
        NativePickOptions {
            tolerance_px: Some(128.0),
            ..NativePickOptions::default()
        },
    );

    assert!(snapped.active);
    assert_eq!(snapped.x, Some(1.4));
    assert_eq!(snapped.items.len(), 1);
    assert_eq!(snapped.items[0].series_id, "pressure");
    assert_eq!(snapped.items[0].index, 1);
    assert_eq!(snapped.items[0].x, 1.4);
    assert_eq!(snapped.items[0].y, 18.0);
    assert!(matches!(
        snapped.items[0].geometry,
        NativePickGeometry::Point
    ));

    let pick = native_pick(
        &layout,
        &store,
        canvas_x,
        170.0,
        NativePickOptions {
            mode: "x-interpolate".to_string(),
            tolerance_px: Some(128.0),
            ..NativePickOptions::default()
        },
    );

    assert!(pick.active);
    assert_eq!(pick.x, Some(1.24));
    assert_eq!(pick.canvas_x, Some(canvas_x));
    assert_eq!(pick.items.len(), 2);
    assert_eq!(pick.items[0].series_id, "temperature");
    assert_eq!(pick.items[0].index, 1);
    assert_eq!(pick.items[0].x, 1.24);
    assert_close(pick.items[0].y, 18.8);
    assert_eq!(pick.items[1].series_id, "pressure");
    assert_eq!(pick.items[1].index, 1);
    assert_eq!(pick.items[1].x, 1.24);
    assert_close(pick.items[1].y, 17.2);
    assert_close(pick.items[1].distance_px, 0.0);
}

#[test]
fn stacked_areas_report_what_they_add_wherever_they_are_picked() {
    let mut input = native_render_input();
    input.data.fields.push(NativeRenderDataField {
        field_id: "below".to_string(),
        kind: "numeric".to_string(),
        length: 3,
        start: None,
        step: None,
    });
    input.series.truncate(1);
    input.series[0].mark = MarkKind::Area;
    input.series[0].baseline_field = Some("below".into());
    set_fixed_axis_domain(&mut input, "timeAxis", [0.0, 2.0]);
    set_fixed_axis_domain(&mut input, "temperatureAxis", [0.0, 60.0]);
    let mut store = DataStore::default();
    store
        .register_range("time".to_string(), 0.0, 1.0, 3)
        .unwrap();
    // On its own the area is 14.6, 0.2 and then -5.
    let below = vec![10.0, 0.1, 40.0];
    let edge = vec![24.6, 0.1 + 0.2, 35.0];
    store.register_numeric("below".to_string(), below).unwrap();
    store
        .register_numeric("temperature".to_string(), edge)
        .unwrap();
    let mut values = |curve: LineCurve, stacked: bool, mode: &str, x: f64, y: f64| {
        input.series[0].curve = curve;
        input.series[0].stacked = stacked;
        let layout = prepare_native_layout(&input, &store).unwrap();
        let [x, y] = [x, y]
            .into_iter()
            .zip(&layout.scales)
            .map(|(value, scale)| interpolate_scale_position(value, scale))
            .collect::<Vec<_>>()[..]
        else {
            unreachable!()
        };
        let options = NativePickOptions {
            mode: mode.to_string(),
            tolerance_px: Some(1.0),
            ..NativePickOptions::default()
        };
        let picked = native_pick(&layout, &store, x, y, options).items.remove(0);
        let values = picked.values?;
        assert_eq!(values.stack_end, Some(picked.y));
        Some([values.value.unwrap(), values.stack_start.unwrap()])
    };
    // Without a stack, an area between two fields only has the edges that it had before.
    assert_eq!(values(LineCurve::Linear, false, "x", 0.0, 24.6), None);
    // The digits that rounding left behind are gone.
    assert_eq!(
        values(LineCurve::Linear, true, "x", 0.0, 24.6),
        Some([14.6, 10.0])
    );
    assert_eq!(
        values(LineCurve::Linear, true, "x", 1.0, 0.3),
        Some([0.2, 0.1])
    );
    assert_eq!(
        values(LineCurve::Linear, true, "x", 2.0, 35.0),
        Some([-5.0, 40.0])
    );
    let near = |found: Option<[f64; 2]>, expected: [f64; 2]| {
        for (found, expected) in found.unwrap().into_iter().zip(expected) {
            assert!((found - expected).abs() < 1e-6, "{found} {expected}");
        }
    };
    // Halfway between two rows, both edges lie halfway, too.
    near(
        values(LineCurve::Linear, true, "x-interpolate", 0.5, 12.45),
        [7.4, 5.05],
    );
    // A step keeps the values of one row.
    near(
        values(LineCurve::StepAfter, true, "x-interpolate", 0.7, 24.6),
        [14.6, 10.0],
    );
    near(
        values(LineCurve::StepBefore, true, "x-interpolate", 1.3, 35.0),
        [-5.0, 40.0],
    );
    near(
        values(LineCurve::Linear, true, "nearest", 0.0, 24.6),
        [14.6, 10.0],
    );
}

#[test]
fn native_pick_x_mode_uses_monotonic_x_acceleration() {
    let length = 10_000usize;
    let mut input = native_render_input();
    input.data.row_count = length;
    input.data.fields[0].length = length;
    input.data.fields[1].length = length;
    input.series[0].length = length;
    set_fixed_axis_domain(&mut input, "timeAxis", [0.0, 9_999.0]);
    set_fixed_axis_domain(&mut input, "temperatureAxis", [0.0, 10_000.0]);

    let mut store = DataStore::default();
    store
        .register_range("time".to_string(), 0.0, 1.0, length)
        .unwrap();
    store
        .register_numeric(
            "temperature".to_string(),
            (0..length).map(|index| index as f64).collect(),
        )
        .unwrap();
    let layout = prepare_native_layout(&input, &store).unwrap();
    let series = &layout.series[0];
    let canvas_x =
        interpolate_axis_position(7_777.25, layout.scales[0].domain, layout.scales[0].range);

    let candidate =
        native_pick_series_x_candidate_accelerated(&layout, &store, series, canvas_x, 1.0)
            .expect("monotonic range x should use accelerated x pick");

    assert_eq!(candidate.item.index, 7_777);
    assert_close(candidate.item.x, 7_777.25);
    assert_close(candidate.item.y, 7_777.25);
    assert_close(candidate.item.distance_px, 0.0);
}

#[test]
fn native_pick_x_mode_treats_monotonic_acceleration_miss_as_final() {
    let length = 10_000usize;
    let mut input = native_render_input();
    input.data.row_count = length;
    input.data.fields[0].length = length;
    input.data.fields[1].length = length;
    input.series[0].length = length;
    set_fixed_axis_domain(&mut input, "timeAxis", [0.0, 9_999.0]);
    set_fixed_axis_domain(&mut input, "temperatureAxis", [0.0, 10_000.0]);

    let mut store = DataStore::default();
    store
        .register_range("time".to_string(), 0.0, 1.0, length)
        .unwrap();
    store
        .register_numeric(
            "temperature".to_string(),
            (0..length).map(|index| index as f64).collect(),
        )
        .unwrap();
    let layout = prepare_native_layout(&input, &store).unwrap();
    let series = &layout.series[0];
    let canvas_x =
        interpolate_axis_position(-100.0, layout.scales[0].domain, layout.scales[0].range);

    let search =
        native_pick_series_x_candidate_accelerated_search(&layout, &store, series, canvas_x, 1.0);

    assert!(matches!(search, NativeXCandidateSearch::Miss));
}

#[test]
fn native_pick_x_mode_uses_non_monotonic_x_index_acceleration() {
    let (input, store, target_index) = native_non_monotonic_pick_fixture();
    let layout = prepare_native_layout(&input, &store).unwrap();
    let series = &layout.series[0];
    let canvas_x = interpolate_axis_position(42.0, layout.scales[0].domain, layout.scales[0].range);

    let candidate =
        native_pick_series_x_candidate_accelerated(&layout, &store, series, canvas_x, 0.1)
            .expect("finite non-monotonic x should use x pick index acceleration");

    assert_eq!(candidate.item.index, target_index);
    assert_eq!(candidate.item.x, 42.0);
    assert_eq!(candidate.item.y, target_index as f64);
    assert_close(candidate.item.distance_px, 0.0);
}

#[test]
fn native_pick_x_mode_treats_non_monotonic_index_miss_as_final() {
    let (input, store, _) = native_non_monotonic_pick_fixture();
    let layout = prepare_native_layout(&input, &store).unwrap();
    let series = &layout.series[0];
    let canvas_x =
        interpolate_axis_position(1_500.0, layout.scales[0].domain, layout.scales[0].range);

    let search =
        native_pick_series_x_candidate_accelerated_search(&layout, &store, series, canvas_x, 0.1);

    assert!(matches!(search, NativeXCandidateSearch::Miss));
}

#[test]
fn native_pick_nearest_mode_anchors_to_closest_point() {
    let mut input = native_render_input();
    // Keep this geometry test independent of automatic domain headroom.
    set_fixed_axis_domain(&mut input, "temperatureAxis", [10.0, 20.0]);
    let store = native_render_data_store();
    let layout = prepare_native_layout(&input, &store).unwrap();

    let pick = native_pick(
        &layout,
        &store,
        330.0,
        40.0,
        NativePickOptions {
            mode: "nearest".to_string(),
            ..NativePickOptions::default()
        },
    );

    assert!(pick.active);
    assert_eq!(pick.pane_id.as_deref(), Some("main"));
    assert_eq!(pick.x_axis_id.as_deref(), Some("timeAxis"));
    assert_eq!(pick.x, Some(1.0));
    assert_eq!(pick.canvas_x, Some(330.0));
    assert_eq!(pick.canvas_y, Some(40.0));
    assert_eq!(pick.items.len(), 1);
    assert_eq!(pick.items[0].series_id, "temperature");
    assert_eq!(pick.items[0].index, 1);
    assert_eq!(pick.items[0].distance_px, 0.0);
}

#[test]
fn native_pick_nearest_mode_projects_to_line_segments() {
    let length = 100usize;
    let mut input = native_render_input();
    input.data.row_count = length;
    input.data.fields[0].length = length;
    input.data.fields[1].length = length;
    input.series[0].length = length;
    set_fixed_axis_domain(&mut input, "timeAxis", [0.0, 99.0]);
    set_fixed_axis_domain(&mut input, "temperatureAxis", [0.0, 99.0]);

    let mut store = DataStore::default();
    store
        .register_range("time".to_string(), 0.0, 1.0, length)
        .unwrap();
    store
        .register_numeric(
            "temperature".to_string(),
            (0..length).map(|index| index as f64).collect(),
        )
        .unwrap();
    let layout = prepare_native_layout(&input, &store).unwrap();
    let canvas_x = interpolate_axis_position(10.5, layout.scales[0].domain, layout.scales[0].range);
    let canvas_y = interpolate_axis_position(10.5, layout.scales[1].domain, layout.scales[1].range);

    let pick = native_pick(
        &layout,
        &store,
        canvas_x,
        canvas_y,
        NativePickOptions {
            mode: "nearest".to_string(),
            tolerance_px: Some(1.0),
            ..NativePickOptions::default()
        },
    );

    assert!(pick.active);
    assert_close(pick.x.unwrap(), 10.5);
    assert_close(pick.canvas_x.unwrap(), canvas_x);
    assert_close(pick.canvas_y.unwrap(), canvas_y);
    assert_eq!(pick.items.len(), 1);
    assert_close(pick.items[0].x, 10.5);
    assert_close(pick.items[0].y, 10.5);
    assert_close(pick.items[0].distance_px, 0.0);
    assert_eq!(pick.items[0].mark, MarkKind::Line);
    assert_eq!(pick.items[0].provenance.source_indices, vec![10, 11]);
    assert!(matches!(
        pick.items[0].geometry,
        NativePickGeometry::Segment {
            start_index: 10,
            end_index: 11,
            t
        } if (t - 0.5).abs() < 1e-9
    ));
}

#[test]
fn native_pick_nearest_mode_uses_bar_geometry() {
    let mut input = native_render_input();
    input.series[0].mark = MarkKind::Bar;
    input.series[0].width = Some(40.0);
    input.series[0].baseline = Some(0.0);
    set_fixed_axis_domain(&mut input, "temperatureAxis", [0.0, 20.0]);
    let store = native_render_data_store();
    let layout = prepare_native_layout(&input, &store).unwrap();

    let pick = native_pick(
        &layout,
        &store,
        330.0,
        170.0,
        NativePickOptions {
            mode: "nearest".to_string(),
            tolerance_px: Some(1.0),
            ..NativePickOptions::default()
        },
    );

    assert!(pick.active);
    assert_eq!(pick.items.len(), 1);
    assert_eq!(pick.items[0].mark, MarkKind::Bar);
    assert_eq!(pick.items[0].provenance.source_indices, vec![1]);
    assert_close(pick.items[0].distance_px, 0.0);
    assert!(matches!(
        pick.items[0].geometry,
        NativePickGeometry::Bar {
            baseline: 0.0,
            width: Some(width)
        } if (width - 40.0).abs() < f32::EPSILON
    ));
}

#[test]
fn native_pick_nearest_mode_uses_monotonic_x_window_acceleration() {
    let length = 10_000usize;
    let mut input = native_render_input();
    input.data.row_count = length;
    input.data.fields[0].length = length;
    input.data.fields[1].length = length;
    input.series[0].length = length;
    set_fixed_axis_domain(&mut input, "timeAxis", [0.0, 9_999.0]);
    set_fixed_axis_domain(&mut input, "temperatureAxis", [0.0, 10_000.0]);

    let mut store = DataStore::default();
    store
        .register_range("time".to_string(), 0.0, 1.0, length)
        .unwrap();
    store
        .register_numeric(
            "temperature".to_string(),
            (0..length).map(|index| index as f64).collect(),
        )
        .unwrap();
    let layout = prepare_native_layout(&input, &store).unwrap();
    let series = &layout.series[0];
    let canvas_x =
        interpolate_axis_position(7_777.0, layout.scales[0].domain, layout.scales[0].range);
    let canvas_y =
        interpolate_axis_position(7_777.0, layout.scales[1].domain, layout.scales[1].range);

    let candidate = native_pick_nearest_series_candidate_accelerated(
        &layout, &store, series, canvas_x, canvas_y, 1.0,
    )
    .expect("monotonic range x should window nearest-mode candidates");

    assert_eq!(candidate.item.index, 7_777);
    assert_eq!(candidate.item.x, 7_777.0);
    assert_eq!(candidate.item.y, 7_777.0);
    assert_close(candidate.item.distance_px, 0.0);
}

#[test]
fn native_pick_nearest_mode_uses_line_envelope_for_dense_windows() {
    let length = 100_000usize;
    let mut input = native_render_input();
    input.data.row_count = length;
    input.data.fields[0].length = length;
    input.data.fields[0].start = Some(1_767_225_600_000.0);
    input.data.fields[0].step = Some(60_000.0);
    input.data.fields[1].length = length;
    input.series[0].length = length;
    set_fixed_axis_domain(
        &mut input,
        "timeAxis",
        [
            1_767_225_600_000.0,
            1_767_225_600_000.0 + 60_000.0 * (length - 1) as f64,
        ],
    );
    set_fixed_axis_domain(&mut input, "temperatureAxis", [10.0, 30.0]);

    let mut store = DataStore::default();
    store
        .register_range("time".to_string(), 1_767_225_600_000.0, 60_000.0, length)
        .unwrap();
    store
        .register_numeric(
            "temperature".to_string(),
            (0..length)
                .map(|index| {
                    let t = index as f64 / 12.0;
                    22.0 + t.sin() * 4.0 + (t * 0.2).cos() * 0.8
                })
                .collect(),
        )
        .unwrap();
    let layout = prepare_native_layout(&input, &store).unwrap();
    let series = &layout.series[0];
    assert!(series.line_envelope.is_some());
    let canvas_x = interpolate_axis_position(
        1_767_225_600_000.0 + 60_000.0 * 50_000.0,
        layout.scales[0].domain,
        layout.scales[0].range,
    );

    let candidate =
        native_pick_nearest_line_candidate(&layout, &store, series, canvas_x, 170.0, 32.0)
            .expect("dense monotonic line nearest picks should use the line envelope")
            .expect("pointer should be within the dense line tolerance");

    assert_eq!(candidate.item.series_id, "temperature");
    assert!(candidate.item.distance_px <= 32.0);
}

#[test]
fn native_pick_nearest_mode_does_not_fall_back_after_line_envelope_miss() {
    let length = 100_000usize;
    let mut input = native_render_input();
    input.data.row_count = length;
    input.data.fields[0].length = length;
    input.data.fields[1].length = length;
    input.series[0].length = length;
    set_fixed_axis_domain(&mut input, "timeAxis", [0.0, (length - 1) as f64]);
    set_fixed_axis_domain(&mut input, "temperatureAxis", [0.0, 100.0]);

    let mut store = DataStore::default();
    store
        .register_range("time".to_string(), 0.0, 1.0, length)
        .unwrap();
    store
        .register_numeric("temperature".to_string(), vec![10.0; length])
        .unwrap();
    let layout = prepare_native_layout(&input, &store).unwrap();
    let series = &layout.series[0];
    assert!(series.line_envelope.is_some());
    let canvas_x =
        interpolate_axis_position(50_000.0, layout.scales[0].domain, layout.scales[0].range);
    let canvas_y = interpolate_axis_position(90.0, layout.scales[1].domain, layout.scales[1].range);

    let line_candidate =
        native_pick_nearest_line_candidate(&layout, &store, series, canvas_x, canvas_y, 8.0)
            .expect("dense monotonic line miss should still be handled by the line envelope");
    let candidate = native_pick_nearest_series_candidate_accelerated(
        &layout, &store, series, canvas_x, canvas_y, 8.0,
    );

    assert!(line_candidate.is_none());
    assert!(candidate.is_none());
}

#[test]
fn native_pick_nearest_mode_uses_non_monotonic_x_index_acceleration() {
    let (input, store, target_index) = native_non_monotonic_pick_fixture();
    let layout = prepare_native_layout(&input, &store).unwrap();
    let series = &layout.series[0];
    let canvas_x = interpolate_axis_position(42.0, layout.scales[0].domain, layout.scales[0].range);
    let canvas_y = interpolate_axis_position(
        target_index as f64,
        layout.scales[1].domain,
        layout.scales[1].range,
    );

    let candidate = native_pick_nearest_series_candidate_accelerated(
        &layout, &store, series, canvas_x, canvas_y, 0.1,
    )
    .expect("finite non-monotonic x should window nearest candidates through x pick index");

    assert_eq!(candidate.item.index, target_index);
    assert_eq!(candidate.item.x, 42.0);
    assert_eq!(candidate.item.y, target_index as f64);
    assert_close(candidate.item.distance_px, 0.0);
}

#[test]
fn native_pick_returns_inactive_outside_measured_panes() {
    let input = native_render_input();
    let store = native_render_data_store();
    let layout = prepare_native_layout(&input, &store).unwrap();

    let pick = native_pick(&layout, &store, 0.0, 0.0, NativePickOptions::default());

    assert!(!pick.active);
    assert!(pick.items.is_empty());
}

#[test]
fn native_render_input_rejects_unregistered_series_fields() {
    let mut store = DataStore::default();
    store
        .register_range("time".to_string(), 0.0, 1.0, 3)
        .unwrap();

    let error = validate_native_render_input(&native_render_input(), &store).unwrap_err();

    assert!(
        error
            .to_string()
            .contains("unregistered data field temperature")
    );
}

pub(super) fn native_render_input() -> NativeRenderInput {
    NativeRenderInput {
        reveal: None,
        surface: Some(NativeRenderSurface {
            width: 800.0,
            height: 400.0,
            device_pixel_ratio: 1.0,
        }),
        data: NativeRenderData {
            row_count: 3,
            arriving: false,
            fields: vec![
                NativeRenderDataField {
                    field_id: "time".to_string(),
                    kind: "range".to_string(),
                    length: 3,
                    start: Some(0.0),
                    step: Some(1.0),
                },
                NativeRenderDataField {
                    field_id: "temperature".to_string(),
                    kind: "numeric".to_string(),
                    length: 3,
                    start: None,
                    step: None,
                },
            ],
        },
        axes: vec![
            NativeRenderAxis {
                constrain_to_data: false,
                reset_domain: None,
                category_count: None,
                id: "timeAxis".to_string(),
                dimension: "x".to_string(),
                kind: AxisKind::Date,
                side: "bottom".to_string(),
                label: Some("Time".to_string()),
                tick_count: None,
                tick_values: None,
                range_padding: None,
                zero_line: None,
                time_zone: None,
                scale: NativeScaleSpec {
                    kind: NativeScaleType::Time,
                    ..NativeScaleSpec::default()
                },
            },
            NativeRenderAxis {
                constrain_to_data: false,
                reset_domain: None,
                category_count: None,
                id: "temperatureAxis".to_string(),
                dimension: "y".to_string(),
                kind: AxisKind::Number,
                side: "left".to_string(),
                label: None,
                tick_count: None,
                tick_values: None,
                range_padding: None,
                zero_line: None,
                scale: NativeScaleSpec::default(),
                time_zone: None,
            },
        ],
        panes: vec![NativeRenderPane {
            id: "main".to_string(),
            x_axes: vec!["timeAxis".to_string()],
            y_axes: vec!["temperatureAxis".to_string()],
        }],
        series: vec![NativeRenderSeries {
            point_styles: Vec::new(),
            options: None,
            id: "temperature".to_string(),
            mark: MarkKind::Line,
            pane: "main".to_string(),
            x: "time".to_string(),
            x_axis: "timeAxis".to_string(),
            y: "temperature".to_string(),
            y_axis: "temperatureAxis".to_string(),
            visible: true,
            length: 3,
            color: None,
            color_override: None,
            opacity: None,
            stroke: StrokeStyle::default(),
            fill: FillStyle::default(),
            marker: MarkerStyle::default(),
            show_markers: false,
            width: None,
            baseline: None,
            baseline_field: None,
            stacked: false,
            curve: LineCurve::Linear,
        }],
        plot_rects: vec![NativeRenderPlotRect {
            pane_id: "main".to_string(),
            x: 80.0,
            y: 40.0,
            width: 500.0,
            height: 260.0,
        }],
        axis_domains: HashMap::from([
            (
                "timeAxis".to_string(),
                NativeResolvedAxisDomain {
                    source: "data".to_string(),
                    domain: [0.0, 2.0],
                    source_detail: Some("data".to_string()),
                    contributors: vec!["temperature".to_string()],
                    data_domain: None,
                },
            ),
            (
                "temperatureAxis".to_string(),
                NativeResolvedAxisDomain {
                    source: "data".to_string(),
                    domain: [10.0, 20.0],
                    source_detail: Some("data".to_string()),
                    contributors: vec!["temperature".to_string()],
                    data_domain: None,
                },
            ),
        ]),
        series_visibility: HashMap::from([("temperature".to_string(), true)]),
        theme: ThemeSpec::default(),
    }
}

fn native_render_data_store() -> DataStore {
    let mut store = DataStore::default();
    store
        .register_range("time".to_string(), 0.0, 1.0, 3)
        .unwrap();
    store
        .register_numeric("temperature".to_string(), vec![10.0, 20.0, 15.0])
        .unwrap();
    store
}

pub(super) fn set_fixed_axis_domain(
    input: &mut NativeRenderInput,
    axis_id: &str,
    domain: [f64; 2],
) {
    let axis = input
        .axis_domains
        .get_mut(axis_id)
        .unwrap_or_else(|| panic!("missing test axis domain {axis_id}"));
    axis.source = "fixed".to_string();
    axis.source_detail = None;
    axis.domain = domain;
}

fn native_non_monotonic_pick_fixture() -> (NativeRenderInput, DataStore, usize) {
    let length = NATIVE_X_PICK_INDEX_BLOCK * 4;
    let target_index = NATIVE_X_PICK_INDEX_BLOCK + 42;
    let mut input = native_render_input();
    input.data.row_count = length;
    input.data.fields[0].kind = "numeric".to_string();
    input.data.fields[0].length = length;
    input.data.fields[0].start = None;
    input.data.fields[0].step = None;
    input.data.fields[1].length = length;
    input.series[0].length = length;
    set_fixed_axis_domain(&mut input, "timeAxis", [0.0, 3_063.0]);
    set_fixed_axis_domain(&mut input, "temperatureAxis", [0.0, length as f64]);

    let mut x_values = Vec::with_capacity(length);
    for index in 0..length {
        let block = index / NATIVE_X_PICK_INDEX_BLOCK;
        let offset = index % NATIVE_X_PICK_INDEX_BLOCK;
        let block_base = match block {
            0 => 1_000.0,
            1 => 0.0,
            2 => 2_000.0,
            _ => 3_000.0,
        };
        x_values.push(block_base + offset as f64);
    }

    let mut store = DataStore::default();
    store
        .register_numeric("time".to_string(), x_values)
        .unwrap();
    store
        .register_numeric(
            "temperature".to_string(),
            (0..length).map(|index| index as f64).collect(),
        )
        .unwrap();
    (input, store, target_index)
}

fn fixed_proposal_domain(axis: &NativeAxisDomainProposalAxis) -> [f64; 2] {
    match &axis.next {
        NativeAxisDomainProposalNext::Fixed { domain } => *domain,
        NativeAxisDomainProposalNext::Data => panic!("expected fixed proposal domain"),
    }
}

fn assert_close(actual: f64, expected: f64) {
    assert!(
        (actual - expected).abs() <= 1e-9,
        "expected {actual} to be close to {expected}"
    );
}

fn assert_close_f32(actual: f32, expected: f32) {
    assert!(
        (actual - expected).abs() <= 1e-4,
        "expected {actual} to be close to {expected}"
    );
}

fn native_clip_to_pixel(position: [f32; 2], metrics: RenderMetrics) -> [f32; 2] {
    [
        (position[0] + 1.0) * metrics.width as f32 * 0.5,
        (1.0 - position[1]) * metrics.height as f32 * 0.5,
    ]
}

#[test]
fn native_scene_refinement_advances_one_series_and_preserves_draw_order() {
    let input = native_render_input();
    let store = native_render_data_store();
    let layout = prepare_native_layout(&input, &store).unwrap();
    let mut builder = NativeSceneBuilder::new(&layout, RenderMetrics::new(800, 400, 1.0));
    for _ in 0..layout.series.len() {
        assert!(!builder.step(&layout, &store).unwrap());
    }
    assert!(builder.step(&layout, &store).unwrap());
    assert_eq!(builder.scene.layer_ranges.len(), layout.series.len());
    assert!(!builder.scene.resident_points.is_empty());
    assert_eq!(builder.scene.draw_groups.len(), layout.panes.len());
}

#[test]
fn native_preview_shares_series_and_picks_in_the_visible_domain() {
    let input = native_render_input();
    let store = native_render_data_store();
    let layout = prepare_native_layout(&input, &store).unwrap();
    let domains = HashMap::from([("timeAxis".to_string(), [0.5, 1.5])]);
    let preview = native_layout_with_preview_domains(&layout, Some(&domains));
    assert!(Arc::ptr_eq(&layout.series, &preview.series));
    let scale = native_scale(&preview, "main", "timeAxis").unwrap();
    assert_eq!(interpolate_scale_position(1.0, scale), 330.0);
    let result = native_pick(&preview, &store, 330.0, 170.0, NativePickOptions::default());
    assert!(result.active);
    assert_eq!(result.x, Some(1.0));
}

#[test]
fn native_preview_refreshes_grid_without_touching_data_geometry() {
    let input = native_render_input();
    let store = native_render_data_store();
    let layout = prepare_native_layout(&input, &store).unwrap();
    let metrics = RenderMetrics::new(800, 400, 1.0);
    let mut scene = native_prepared_scene(&layout, &store, metrics).unwrap();
    let original_lines = bytemuck::cast_slice::<_, u8>(&scene.line_segments).to_vec();
    let domains = HashMap::from([("timeAxis".to_string(), [0.5, 1.5])]);
    let preview = native_layout_with_preview_domains(&layout, Some(&domains));
    native_refresh_preview_overlays(&preview, metrics, None, &mut scene);
    let reference = native_prepared_scene(&preview, &store, metrics).unwrap();
    assert_eq!(
        bytemuck::cast_slice::<_, u8>(&scene.solid_vertices),
        bytemuck::cast_slice::<_, u8>(&reference.solid_vertices)
    );
    assert_eq!(
        bytemuck::cast_slice::<_, u8>(&scene.line_segments),
        original_lines
    );
}

#[test]
fn wheel_proposal_uses_explicit_basis_after_stale_layout_installation() {
    let input = native_render_input();
    let store = native_render_data_store();
    let mut layout = prepare_native_layout(&input, &store).unwrap();
    let request = NativeAxisDomainProposalRequest::Wheel {
        target: None,
        basis: layout
            .scales
            .iter()
            .map(|scale| (scale.axis_id.clone(), scale.domain))
            .collect(),
        x: 330.0,
        y: 170.0,
        delta_y: -60.0,
        delta_mode: Some(0.0),
        mode: Some("x".into()),
    };
    let first = native_axis_domain_proposal(&layout, &mut None, &request);
    for scale in &mut layout.scales {
        scale.domain = [1000.0, 2000.0];
    }
    let stale = native_axis_domain_proposal(&layout, &mut None, &request);
    assert!(first.active && stale.active);
    assert_eq!(first.axes.len(), stale.axes.len());
    for (a, b) in first.axes.iter().zip(&stale.axes) {
        let NativeAxisDomainProposalNext::Fixed { domain: a } = a.next else {
            panic!("fixed domain expected")
        };
        let NativeAxisDomainProposalNext::Fixed { domain: b } = b.next else {
            panic!("fixed domain expected")
        };
        assert_eq!(a, b);
    }
}

#[test]
fn overscan_does_not_count_empty_space_as_occupied_pixel_columns() {
    let length = 3001;
    let mut input = native_render_input();
    input.data.row_count = length;
    input.data.fields[0].length = length;
    input.data.fields[1].length = length;
    input.series[0].length = length;
    set_fixed_axis_domain(&mut input, "timeAxis", [0.0, 3000.0]);
    set_fixed_axis_domain(&mut input, "temperatureAxis", [0.0, 1.0]);
    let mut store = DataStore::default();
    store
        .register_range("time".into(), 0.0, 1.0, length)
        .unwrap();
    store
        .register_numeric("temperature".into(), vec![0.5; length])
        .unwrap();
    let layout = prepare_native_layout(&input, &store).unwrap();
    let scene = native_prepared_scene(&layout, &store, RenderMetrics::new(800, 400, 1.0)).unwrap();
    let segments = resident_test_segments(&scene);
    assert!(segments.len() + scene.compact_line_segments.len() <= 1002);
    assert!(!segments.is_empty() || !scene.compact_line_segments.is_empty());
}

#[test]
fn resident_noisy_lines_preserve_spikes_at_every_time_zoom() {
    let length = 2000;
    let mut input = native_render_input();
    input.data.row_count = length;
    input.data.fields[0].length = length;
    input.data.fields[1].length = length;
    input.series[0].length = length;
    input.plot_rects[0].width = 100.0;
    set_fixed_axis_domain(&mut input, "timeAxis", [0.0, 1999.0]);
    set_fixed_axis_domain(&mut input, "temperatureAxis", [-1.0, 1.0]);
    let mut store = DataStore::default();
    store
        .register_range("time".into(), 0.0, 1.0, length)
        .unwrap();
    store
        .register_numeric(
            "temperature".into(),
            (0..length)
                .map(|i| if i % 2 == 0 { -1.0 } else { 1.0 })
                .collect(),
        )
        .unwrap();
    let layout = prepare_native_layout(&input, &store).unwrap();
    let scene = native_prepared_scene(&layout, &store, RenderMetrics::new(800, 400, 1.0)).unwrap();
    let segments = resident_test_segments(&scene);
    assert!(!segments.is_empty());
    assert_eq!(segments.len(), length - 1);
}

#[test]
fn coalesced_wheel_zoom_preserves_all_input_under_load() {
    let batch = native_wheel_zoom_scale(-1080.0, Some(0.0)).unwrap();
    let individual = native_wheel_zoom_scale(-60.0, Some(0.0)).unwrap().powi(18);
    assert_close(batch, individual);
    let reverse = native_wheel_zoom_scale(1080.0, Some(0.0)).unwrap();
    assert_close(batch * reverse, 1.0);
}

#[test]
fn nearby_full_geometry_keeps_data_for_pan_and_zoom_out() {
    let length = 101;
    let mut input = native_render_input();
    input.data.row_count = length;
    input.data.fields[0].length = length;
    input.data.fields[1].length = length;
    input.series[0].length = length;
    set_fixed_axis_domain(&mut input, "timeAxis", [25.0, 75.0]);
    set_fixed_axis_domain(&mut input, "temperatureAxis", [0.0, 1.0]);
    let mut store = DataStore::default();
    store
        .register_range("time".into(), 0.0, 1.0, length)
        .unwrap();
    store
        .register_numeric("temperature".into(), vec![0.5; length])
        .unwrap();
    let layout = prepare_native_layout(&input, &store).unwrap();
    let scene = native_prepared_scene(&layout, &store, RenderMetrics::new(800, 400, 1.0)).unwrap();
    let segments = resident_test_segments(&scene);
    let left = segments
        .iter()
        .map(|s| s.start[0].min(s.end[0]))
        .fold(f32::INFINITY, f32::min);
    let right = segments
        .iter()
        .map(|s| s.start[0].max(s.end[0]))
        .fold(f32::NEG_INFINITY, f32::max);
    assert_close(f64::from(left), -170.0);
    assert_close(f64::from(right), 830.0);
    assert_eq!(scene.draw_groups[0].scissor, [80, 40, 500, 260]);
    let mut pan = layout.clone();
    pan.scales[0].domain = [50.0, 100.0];
    assert!(native_full_scene_reusable(&layout, &pan));
    let mut out = layout.clone();
    out.scales[0].domain = [0.0, 100.0];
    assert!(native_full_scene_reusable(&layout, &out));
    let mut zoom = layout.clone();
    zoom.scales[0].domain = [30.0, 70.0];
    assert!(native_full_scene_reusable(&layout, &zoom));
    let mut changed = pan.clone();
    Arc::make_mut(&mut changed.series)[0].y_revision += 1;
    assert!(!native_full_scene_reusable(&layout, &changed));
    changed = pan.clone();
    if let StoredColumn::Numeric { values, .. } =
        &mut Arc::make_mut(&mut changed.series)[0].y_column
    {
        *values = Arc::new(NumericValues::try_from(vec![0.75; length].as_slice()).unwrap());
    }
    assert!(!native_full_scene_reusable(&layout, &changed));
    changed = pan.clone();
    Arc::make_mut(&mut changed.series)[0].line_width += 1.0;
    assert!(!native_full_scene_reusable(&layout, &changed));
    changed = pan.clone();
    changed.panes[0].rect[2] += 1.0;
    changed.scales[0].range[1] += 1.0;
    assert!(native_full_scene_reusable(&layout, &changed));
    changed = pan.clone();
    changed.scales[1].domain = [0.0, 2.0];
    assert!(native_full_scene_reusable(&layout, &changed));
    changed.scales[1].domain = [0.1, 1.1];
    assert!(native_full_scene_reusable(&layout, &changed));
    changed.scales[1].domain = [0.2, 0.8];
    assert!(!native_full_scene_reusable(&layout, &changed));
}

#[test]
fn shared_resident_points_preserve_runs_and_stroke_without_expanded_instances() {
    let length = 10000;
    let mut input = native_render_input();
    input.data.row_count = length;
    input.data.fields[0].length = length;
    input.data.fields[1].length = length;
    input.series[0].length = length;
    set_fixed_axis_domain(&mut input, "timeAxis", [4000.0, 4100.0]);
    set_fixed_axis_domain(&mut input, "temperatureAxis", [0.0, 1.0]);
    let mut store = DataStore::default();
    store
        .register_range("time".into(), 0.0, 1.0, length)
        .unwrap();
    store
        .register_numeric(
            "temperature".into(),
            (0..length)
                .map(|i| {
                    if (5000..6000).contains(&i) {
                        f64::NAN
                    } else {
                        (i % 2) as f64
                    }
                })
                .collect(),
        )
        .unwrap();
    let layout = prepare_native_layout(&input, &store).unwrap();
    let scene = native_prepared_scene(&layout, &store, RenderMetrics::new(800, 400, 1.0)).unwrap();
    assert!(scene.line_segments.is_empty());
    assert!(scene.compact_line_segments.is_empty());
    assert_eq!(scene.line_draws.len(), 1);
    assert_eq!(scene.line_draws[0].kind, LineSceneKind::Resident(0));
    assert!(scene.resident_points.len() >= 9010);
    assert_eq!(scene.resident_styles.len(), 6);
    assert_eq!(
        scene.resident_styles[0].join[0],
        native_line_join_code(layout.series[0].stroke_join)
    );
    for pair in scene.resident_points.windows(2) {
        if pair.iter().all(|p| p[1] != f32::MAX) {
            assert!(
                (pair[1][0] - pair[0][0]).abs() <= 5.01,
                "A segment bridged missing source data"
            );
        }
    }
    assert!(scene.resident_points[0][0] < 0.0);
    assert!(scene.resident_points.last().unwrap()[0] > 800.0);
    assert_eq!(scene.draw_groups[0].scissor, [80, 40, 500, 260]);
}

#[test]
fn domain_commit_preserves_series_and_updates_resolved_domains_atomically() {
    let mut input = native_render_input();
    let store = native_render_data_store();
    let mut layout = prepare_native_layout(&input, &store).unwrap();
    let series = layout.series.clone();
    commit_native_axis_domains(
        &mut input,
        &mut layout,
        &[NativeAxisDomainPreview {
            axis_id: "timeAxis".into(),
            domain: [100.0, 200.0],
        }],
    )
    .unwrap();
    assert!(Arc::ptr_eq(&series, &layout.series));
    assert_eq!(
        layout.resolved_axis_domains["timeAxis"].domain,
        [100.0, 200.0]
    );
    assert_eq!(layout.resolved_axis_domains["timeAxis"].source, "fixed");
    assert!(
        layout
            .scales
            .iter()
            .filter(|s| s.axis_id == "timeAxis")
            .all(|s| s.domain == [100.0, 200.0])
    );
    assert!(
        commit_native_axis_domains(
            &mut input,
            &mut layout,
            &[
                NativeAxisDomainPreview {
                    axis_id: "timeAxis".into(),
                    domain: [1.0, 2.0]
                },
                NativeAxisDomainPreview {
                    axis_id: "missing".into(),
                    domain: [1.0, 2.0]
                },
            ]
        )
        .is_err()
    );
    assert_eq!(input.axis_domains["timeAxis"].domain, [100.0, 200.0]);
}

// Decode the shader inputs for geometry assertions. Keep assertions about
// coordinates, null breaks and physical stroke style independent of storage.
fn resident_test_segments(scene: &PreparedScene) -> Vec<LineSegmentInstance> {
    let mut segments = scene.line_segments.clone();
    for draw in &scene.line_draws {
        let LineSceneKind::Resident(style) = draw.kind else {
            continue;
        };
        let style = scene.resident_styles[style * 6];
        for index in draw.range.clone() {
            let p = &scene.resident_points[index..index + 4];
            if p[1][1] == f32::MAX || p[2][1] == f32::MAX || p[1] == p[2] {
                continue;
            }
            let previous = if p[0][1] == f32::MAX { p[1] } else { p[0] };
            let next = if p[3][1] == f32::MAX { p[2] } else { p[3] };
            segments.push(LineSegmentInstance {
                previous,
                start: p[1],
                end: p[2],
                next,
                color: style.color,
                width: style.width,
                antialias: style.antialias,
                caps: [if previous == p[1] { 1.0 } else { 0.0 }, 1.0],
                join: style.join,
            });
        }
    }
    segments
}

#[test]
fn viewport_geometry_preserves_gaps_and_style_without_expanded_storage_or_full_extent_claim() {
    let length = 8193;
    let mut input = native_render_input();
    input.data.row_count = length;
    input.data.fields[0].length = length;
    input.data.fields[1].length = length;
    input.series[0].length = length;
    set_fixed_axis_domain(&mut input, "timeAxis", [0.0, 8192.0]);
    set_fixed_axis_domain(&mut input, "temperatureAxis", [0.0, 1.0]);
    let mut store = DataStore::default();
    store
        .register_range("time".into(), 0.0, 1.0, length)
        .unwrap();
    store
        .register_numeric(
            "temperature".into(),
            (0..length)
                .map(|i| {
                    if (2048..4096).contains(&i) {
                        f64::NAN
                    } else {
                        (i % 2) as f64
                    }
                })
                .collect(),
        )
        .unwrap();
    let mut layout = prepare_native_layout(&input, &store).unwrap();
    // A clamped axis cannot claim reusable complete-source geometry.
    layout.scales[0].scale.clamp = true;
    let scene = native_prepared_scene(&layout, &store, RenderMetrics::new(800, 400, 1.0)).unwrap();
    assert!(!scene.resident_full_coverage);
    assert!(scene.resident_lods.iter().all(Vec::is_empty));
    assert!(scene.line_segments.is_empty());
    assert!(scene.compact_line_segments.is_empty());
    let segments = resident_test_segments(&scene);
    assert!(!segments.is_empty());
    for segment in &segments {
        assert_eq!(segment.width, 2.0);
        assert_eq!(segment.antialias, 0.5);
        assert_eq!(segment.join, [0.0, 2.0]);
        assert!(
            !(segment.start[0] < 267.5 && segment.end[0] > 267.5),
            "bridged a source gap"
        );
    }
    assert!(
        scene.resident_points.len() * 8
            < segments.len() * std::mem::size_of::<LineSegmentInstance>()
    );
}

#[test]
fn oversized_source_selects_viewport_geometry_before_allocating_full_history_lods() {
    let mut input = native_render_input();
    let length = 43_201;
    input.data.row_count = length;
    for field in &mut input.data.fields {
        field.length = length;
    }
    input.series[0].length = length;
    let mut store = DataStore::default();
    store
        .register_range("time".to_string(), 0.0, 1.0, length)
        .unwrap();
    store.reset_nullable("temperature".to_string()).unwrap();
    store
        .append_nullable("temperature", length, 1, &[], vec![1.0; length])
        .unwrap();
    let mut layout = prepare_native_layout(&input, &store).unwrap();
    let series = layout.series[0].clone();
    // Share one native source; this test checks plan selection without allocating
    // the actual multi-gigabyte workload that the browser replay exercises.
    layout.series = Arc::new(vec![series; 11_322]);
    let builder = NativeSceneBuilder::new(&layout, RenderMetrics::new(800, 400, 1.0));
    assert!(!builder.full_coverage);
    assert!(!builder.scene.resident_full_coverage);
    assert!(builder.scene.resident_points.is_empty());
    assert!(builder.scene.resident_lods.iter().all(Vec::is_empty));
}

#[test]
fn native_category_bars_group_stack_and_reuse_preparation() {
    let mut input = native_render_input();
    input.axes[0].kind = AxisKind::Category;
    input.axes[0].category_count = Some(3);
    input.axis_domains.get_mut("timeAxis").unwrap().domain = [-0.5, 2.5];
    input.series[0].mark = MarkKind::Bar;
    input.series[0].options = Some(NativeMarkOptions {
        width: Some(36.0),
        ..Default::default()
    });
    let mut sibling = input.series[0].clone();
    sibling.id = "second".into();
    input.series.push(sibling);
    input.series_visibility.insert("second".into(), true);
    let store = native_render_data_store();
    let grouped = prepare_native_layout(&input, &store).unwrap();
    let [first, second] = [&grouped.series[0], &grouped.series[1]].map(|s| s.bar_band.unwrap());
    assert!((second[0] - second[1] * 0.5 - first[0] - first[1] * 0.5 - 4.0).abs() < 1e-9);
    assert_eq!(grouped.scales[0].domain, [-0.5, 2.5]);
    assert_eq!(first, [-20.0, 36.0]);
    assert_eq!(second, [20.0, 36.0]);
    let preview = native_layout_with_preview_domains(
        &grouped,
        Some(&HashMap::from([("timeAxis".into(), [-0.5, 1000.5])])),
    )
    .into_owned();
    assert!(preview.series[0].bar_band.unwrap()[1] < 1.0);
    assert_eq!(grouped.series[0].bar_band.unwrap(), first);
    assert!(Arc::ptr_eq(
        grouped.mark_data.as_ref().unwrap(),
        preview.mark_data.as_ref().unwrap()
    ));
    let mut single_input = input.clone();
    single_input.series[1].visible = false;
    single_input
        .series_visibility
        .insert("second".into(), false);
    let single =
        prepare_native_layout_with_previous(&single_input, &store, Some(&grouped)).unwrap();
    assert_eq!(single.series[0].bar_band.unwrap(), [0.0, 36.0]);

    input.series.iter_mut().for_each(|s| {
        s.options = Some(NativeMarkOptions {
            stack: Some("total".into()),
            ..Default::default()
        })
    });
    let stacked = prepare_native_layout(&input, &store).unwrap();
    assert_eq!(
        stacked.mark_data.as_ref().unwrap().series["second"]
            .row(1)
            .unwrap()
            .values[1..3],
        [20.0, 40.0]
    );
    set_fixed_axis_domain(&mut input, "timeAxis", [0.0, 1.0]);
    let zoomed = prepare_native_layout_with_previous(&input, &store, Some(&stacked)).unwrap();
    assert!(Arc::ptr_eq(
        stacked.mark_data.as_ref().unwrap(),
        zoomed.mark_data.as_ref().unwrap()
    ));
    input.series[0].visible = false;
    input.series_visibility.insert("temperature".into(), false);
    let hidden = prepare_native_layout_with_previous(&input, &store, Some(&zoomed)).unwrap();
    assert_eq!(
        hidden.mark_data.as_ref().unwrap().series["second"]
            .row(1)
            .unwrap()
            .values[1],
        0.0
    );
}

#[test]
fn native_new_marks_render_pick_values_and_refresh_extra_columns() {
    for mark in [
        MarkKind::Heatmap,
        MarkKind::Candlestick,
        MarkKind::Ohlc,
        MarkKind::Boxplot,
        MarkKind::Errorbar,
    ] {
        let mut input = native_render_input();
        let mut store = native_render_data_store();
        for (name, values) in [
            ("low", vec![1.0, 2.0, 3.0]),
            ("high", vec![30.0, 40.0, 50.0]),
            ("open", vec![8.0, 22.0, 12.0]),
        ] {
            store.register_numeric(name.into(), values).unwrap();
            input.data.fields.push(NativeRenderDataField {
                field_id: name.into(),
                kind: "numeric".into(),
                length: 3,
                start: None,
                step: None,
            });
        }
        input.series[0].mark = mark;
        input.series[0].options = Some(NativeMarkOptions {
            low: Some("low".into()),
            high: Some("high".into()),
            open: Some("open".into()),
            q1: Some("low".into()),
            q3: Some("high".into()),
            value: Some("high".into()),
            cell_width: Some(1.0),
            cell_height: Some(5.0),
            ..Default::default()
        });
        let layout = prepare_native_layout(&input, &store).unwrap();
        let scene =
            native_prepared_scene(&layout, &store, RenderMetrics::new(800, 400, 1.0)).unwrap();
        assert!(!scene.solid_vertices.is_empty() || !scene.line_segments.is_empty());
        let series = &layout.series[0];
        let row = &layout.mark_data.as_ref().unwrap().series["temperature"]
            .row(1)
            .unwrap();
        let point = native_extended_point(
            &layout,
            series,
            native_mark_series(&layout, series).unwrap(),
            row,
            0.0,
        );
        let picked = native_pick(
            &layout,
            &store,
            point.canvas_x,
            point.canvas_y,
            NativePickOptions {
                mode: "nearest".into(),
                scope: "pane".into(),
                tolerance_px: Some(2.0),
            },
        );
        assert!(picked.active, "{mark:?}");
        assert!(picked.items[0].values.is_some());
        store
            .register_numeric("high".into(), vec![60.0, 70.0, 80.0])
            .unwrap();
        let updated = prepare_native_layout_with_previous(&input, &store, Some(&layout)).unwrap();
        assert!(!Arc::ptr_eq(
            layout.mark_data.as_ref().unwrap(),
            updated.mark_data.as_ref().unwrap()
        ));
    }
}

#[test]
fn emphasis_dims_item_colors_and_restores_them_exactly() {
    let colors = |scene: &PreparedScene| {
        let solids = scene
            .solid_vertices
            .iter()
            .flat_map(|vertex| [vertex.color, vertex.stroke]);
        let lines = scene.line_segments.iter().map(|segment| segment.color);
        let markers = all_markers(scene).into_iter().map(|marker| marker.color);
        let styles = scene.resident_styles.iter().map(|style| style.color);
        let fills = scene.fills.iter().map(|fill| fill.color);
        solids
            .chain(fills)
            .chain(lines)
            .chain(markers)
            .chain(styles)
            .map(|color| color.map(f32::to_bits))
            .collect::<Vec<_>>()
    };
    let emphasis = |series_id: &str| {
        Some(SeriesEmphasis {
            series_id: series_id.into(),
            dim_opacity: 0.18,
        })
    };
    for mark in [
        MarkKind::Candlestick,
        MarkKind::Bar,
        MarkKind::Area,
        MarkKind::Scatter,
        MarkKind::Pie,
        MarkKind::Radar,
    ] {
        let mut input = if mark == MarkKind::Radar {
            polar_input(mark)
        } else {
            native_render_input()
        };
        let mut store = native_render_data_store();
        for (field, values) in [
            ("open", vec![8.0, 22.0, 12.0]),
            ("low", vec![1.0, 2.0, 3.0]),
            ("high", vec![30.0, 40.0, 50.0]),
        ] {
            store.register_numeric(field.into(), values).unwrap();
            input.data.fields.push(NativeRenderDataField {
                field_id: field.into(),
                kind: "numeric".into(),
                length: 3,
                start: None,
                step: None,
            });
        }
        input.series[0].mark = mark;
        if mark == MarkKind::Candlestick {
            input.series[0].options = Some(NativeMarkOptions {
                open: Some("open".into()),
                low: Some("low".into()),
                high: Some("high".into()),
                ..Default::default()
            });
        }
        let mut line = native_render_input().series.remove(0);
        line.id = "line".into();
        if mark == MarkKind::Radar {
            line.mark = MarkKind::Radar;
            line.options = Some(NativeMarkOptions::default());
        }
        if mark != MarkKind::Pie {
            input.series.push(line);
            input.series_visibility.insert("line".into(), true);
        }
        let layout = prepare_native_layout(&input, &store).unwrap();
        let metrics = RenderMetrics::new(800, 400, 1.0);
        let original = native_prepared_scene(&layout, &store, metrics).unwrap();
        let mut scene = original.clone();
        if mark == MarkKind::Pie {
            scene.layer_ids.push("other".into());
            scene.layer_ranges.push(crate::geometry::LayerSceneRange {
                solid: 0..0,
                fill: 0..0,
                line: 0..0,
                compact_line: 0..0,
                marker: 0..0,
                marker_monotonic: false,
            });
            assert_eq!(scene.set_emphasis(emphasis("other").as_ref()), [0]);
        } else {
            assert_eq!(scene.set_emphasis(emphasis("line").as_ref()), [0]);
            assert!(scene.set_emphasis(emphasis("line").as_ref()).is_empty());
        }
        assert_ne!(colors(&scene), colors(&original), "{mark:?}");
        let layer = original.layer_ranges[0].clone();
        let paints = |scene: &PreparedScene| -> Vec<Color> {
            let solids = scene.solid_vertices[layer.solid.clone()].iter();
            let fills = scene.fills[layer.fill.clone()].iter();
            solids
                .map(|vertex| vertex.color)
                .chain(fills.map(|fill| fill.color))
                .collect()
        };
        for (dimmed, color) in paints(&scene).into_iter().zip(paints(&original)) {
            assert_eq!(dimmed[..3], color[..3], "{mark:?}");
            assert_eq!(dimmed[3], color[3] * 0.18, "{mark:?}");
        }
        if mark != MarkKind::Pie {
            // The other side of the same highlight, then a series this scene lacks.
            assert_eq!(scene.set_emphasis(emphasis("temperature").as_ref()), [0, 1]);
            assert_eq!(scene.set_emphasis(emphasis("hidden").as_ref()), [1]);
        } else {
            scene.set_emphasis(None);
        }
        assert_eq!(colors(&scene), colors(&original), "{mark:?}");
    }
}

#[test]
fn style_updates_repaint_plain_layers_and_rebuild_item_colors() {
    let store = native_render_data_store();
    let metrics = RenderMetrics::new(800, 400, 1.0);
    for (mark, gradient, plain) in [
        (MarkKind::Line, None, true),
        (MarkKind::Bar, None, true),
        (MarkKind::Scatter, None, true),
        (MarkKind::Area, None, true),
        (MarkKind::Area, Some([0.5, 0.0]), true),
        (MarkKind::Pie, None, false),
    ] {
        let mut input = native_render_input();
        input.series[0].mark = mark;
        let mut layout = prepare_native_layout(&input, &store).unwrap();
        Arc::make_mut(&mut layout.series)[0].area_gradient = gradient;
        let mut scene = native_prepared_scene(&layout, &store, metrics).unwrap();
        let series = &layout.series[0];
        let fill_alpha = match mark {
            MarkKind::Area => 0.28,
            _ => 1.0,
        };
        let fill = native_series_fill_color(&layout.theme, series, 0, fill_alpha);
        let stroke = native_series_stroke_color(&layout.theme, series, 0, 1.0);
        let new = [0.1, 0.2, 0.3, 0.5];
        assert_eq!(
            scene.recolor_layer(0, [fill, new], [stroke, new]),
            plain,
            "{mark:?} {gradient:?}"
        );
    }
}

#[test]
fn native_multisampling_is_scoped_to_pie_panes() {
    for mark in [MarkKind::Line, MarkKind::Pie] {
        let mut input = native_render_input();
        let store = native_render_data_store();
        input.series[0].mark = mark;
        let layout = prepare_native_layout(&input, &store).unwrap();
        let mut builder = NativeSceneBuilder::new(&layout, RenderMetrics::new(640, 360, 1.0));
        while !builder.step(&layout, &store).unwrap() {}
        assert_eq!(
            builder.scene.draw_groups[0].multisample,
            mark == MarkKind::Pie
        );
    }
}

#[test]
fn native_unpadded_pie_does_not_overpaint_shared_slice_boundaries() {
    for inner_radius in [0.0, 0.6] {
        let mut input = native_render_input();
        let store = native_render_data_store();
        input.series[0].mark = MarkKind::Pie;
        input.series[0].options = Some(NativeMarkOptions {
            inner_radius: Some(inner_radius),
            ..Default::default()
        });
        let layout = prepare_native_layout(&input, &store).unwrap();
        let series = &layout.series[0];
        let pane = &layout.panes[0];
        let data = native_mark_series(&layout, series).unwrap();
        let mut solids = Vec::new();
        let mut lines = Vec::new();
        render_native_mark(
            &layout,
            series,
            data,
            pane,
            RenderMetrics::new(640, 360, 1.0),
            &mut solids,
            &mut lines,
            &mut Vec::new(),
            0,
        );
        assert!(!solids.is_empty());
        assert!(
            lines.is_empty(),
            "pie coverage must come from the mesh, not strokes"
        );
    }
}

#[test]
fn native_pie_edge_coverage_fits_inside_the_pane() {
    for inner_radius in [0.0, 0.6] {
        for dpr in [1.0, 1.5, 2.0] {
            let mut input = native_render_input();
            let store = native_render_data_store();
            input.series[0].mark = MarkKind::Pie;
            input.series[0].options = Some(NativeMarkOptions {
                inner_radius: Some(inner_radius),
                ..Default::default()
            });
            let layout = prepare_native_layout(&input, &store).unwrap();
            let series = &layout.series[0];
            let pane = &layout.panes[0];
            let data = native_mark_series(&layout, series).unwrap();
            let mut solids = Vec::new();
            let mut lines = Vec::new();
            render_native_mark(
                &layout,
                series,
                data,
                pane,
                RenderMetrics::new(1280, 720, dpr),
                &mut solids,
                &mut lines,
                &mut Vec::new(),
                0,
            );
            assert!(!solids.is_empty());
            assert!(lines.is_empty());
            let [x, y, w, h] = pane.rect.map(|v| v as f32 * dpr);
            for vertex in solids {
                let px = (vertex.position[0] + 1.0) * 640.0;
                let py = (1.0 - vertex.position[1]) * 360.0;
                assert!(px - 1.0 >= x && px + 1.0 <= x + w);
                assert!(py - 1.0 >= y && py + 1.0 <= y + h);
            }
        }
    }
}

#[test]
fn native_pie_fully_padded_slices_emit_no_visible_edges() {
    let mut input = native_render_input();
    let store = native_render_data_store();
    input.series[0].mark = MarkKind::Pie;
    input.series[0].options = Some(NativeMarkOptions {
        pad_angle: Some(std::f64::consts::TAU),
        ..Default::default()
    });
    let layout = prepare_native_layout(&input, &store).unwrap();
    let series = &layout.series[0];
    let data = native_mark_series(&layout, series).unwrap();
    let mut solids = Vec::new();
    let mut lines = Vec::new();
    render_native_mark(
        &layout,
        series,
        data,
        &layout.panes[0],
        RenderMetrics::new(640, 360, 1.0),
        &mut solids,
        &mut lines,
        &mut Vec::new(),
        0,
    );
    assert!(solids.is_empty());
    assert!(lines.is_empty());
}

#[test]
fn native_donut_has_a_real_hole_and_slice_provenance() {
    let mut input = native_render_input();
    let store = native_render_data_store();
    input.series[0].mark = MarkKind::Pie;
    input.series[0].options = Some(NativeMarkOptions {
        inner_radius: Some(0.6),
        ..Default::default()
    });
    let layout = prepare_native_layout(&input, &store).unwrap();
    let data = native_mark_series(&layout, &layout.series[0]).unwrap();
    let point = native_extended_point(&layout, &layout.series[0], data, &data.row(1).unwrap(), 0.0);
    let picked = native_pick(
        &layout,
        &store,
        point.canvas_x,
        point.canvas_y,
        NativePickOptions {
            mode: "nearest".into(),
            scope: "pane".into(),
            tolerance_px: Some(2.0),
        },
    );
    assert_eq!(picked.items[0].provenance.source_indices, vec![1]);
    assert!(
        (picked.items[0].values.as_ref().unwrap().fraction.unwrap() - 20.0 / 45.0).abs() < 1e-12
    );
    let center = native_pick(
        &layout,
        &store,
        330.0,
        170.0,
        NativePickOptions {
            mode: "nearest".into(),
            scope: "pane".into(),
            tolerance_px: Some(2.0),
        },
    );
    assert!(!center.active);
}

#[test]
fn native_signed_percent_bars_and_horizontal_bounds() {
    let mut input = native_render_input();
    input.theme.marks.bar.corner_radius = Some(6.0);
    let mut store = native_render_data_store();
    store
        .register_numeric("temperature".into(), vec![10.0, -20.0, 15.0])
        .unwrap();
    input.axes[0].kind = AxisKind::Category;
    input.axes[0].category_count = Some(3);
    input.axis_domains.get_mut("timeAxis").unwrap().domain = [-0.5, 2.5];
    input.series[0].mark = MarkKind::Bar;
    input.series[0].options = Some(NativeMarkOptions {
        stack: Some("total".into()),
        stack_mode: Some("percent".into()),
        ..Default::default()
    });
    let mut sibling = input.series[0].clone();
    sibling.id = "b".into();
    input.series.push(sibling);
    input.series_visibility.insert("b".into(), true);
    let layout = prepare_native_layout(&input, &store).unwrap();
    let series = &layout.mark_data.as_ref().unwrap().series["b"];
    assert_eq!(series.row(0).unwrap().values[1..3], [0.5, 1.0]);
    assert_eq!(series.row(1).unwrap().values[1..3], [-0.5, -1.0]);
    assert_eq!(layout.scales[1].domain, [-1.0, 1.0]);
    assert!(series.all_rows().iter().all(|row| row.values[3] == 1.0));
    assert!(
        layout.mark_data.as_ref().unwrap().series["temperature"]
            .all_rows()
            .iter()
            .all(|row| row.values[3] == 0.0)
    );
    input.series[1].visible = false;
    let hidden = prepare_native_layout_with_previous(&input, &store, Some(&layout)).unwrap();
    assert!(
        hidden.mark_data.as_ref().unwrap().series["temperature"]
            .all_rows()
            .iter()
            .all(|row| row.values[3] == 1.0)
    );
    input.series.truncate(1);
    input.series_visibility.remove("b");
    input.series[0].x = "temperature".into();
    input.series[0].y = "time".into();
    input.series[0].options = Some(NativeMarkOptions {
        orientation: Some("horizontal".into()),
        ..Default::default()
    });
    input.axes[0].kind = AxisKind::Number;
    input.axes[0].category_count = None;
    input.axes[1].kind = AxisKind::Category;
    input.axes[1].category_count = Some(3);
    input
        .axis_domains
        .get_mut("temperatureAxis")
        .unwrap()
        .domain = [-0.5, 2.5];
    let horizontal = prepare_native_layout(&input, &store).unwrap();
    assert_eq!(
        horizontal.mark_data.as_ref().unwrap().series["temperature"]
            .row(1)
            .unwrap()
            .rect[0],
        -20.0
    );

    // Only heatmaps validate a cell size, so a bar can carry any value.
    let metrics = RenderMetrics::new(800, 400, 1.0);
    let expected = native_prepared_scene(&horizontal, &store, metrics).unwrap();
    input.series[0].options.as_mut().unwrap().cell_height = Some(-100.0);
    let ignored = prepare_native_layout(&input, &store).unwrap();
    let ignored = native_prepared_scene(&ignored, &store, metrics).unwrap();
    assert!(!expected.layer_ranges[0].solid.is_empty());
    assert_eq!(
        ignored.layer_ranges[0].solid,
        expected.layer_ranges[0].solid
    );
}

#[test]
fn markers_beyond_the_available_memory_return_an_error() {
    let mut markers = Vec::new();
    native_reserve_markers(&mut markers, 1_000).unwrap();
    assert!(markers.capacity() >= 1_000);
    assert!(native_reserve_markers(&mut markers, usize::MAX / 2).is_err());
}

#[test]
fn native_regular_heatmap_retains_columns_gaps_picks_and_view_reuse() {
    let mut input = native_render_input();
    let mut store = DataStore::default();
    store.register_range("time".into(), 10.0, 1.0, 4).unwrap();
    store
        .register_range("temperature".into(), 17.0, 0.0, 4)
        .unwrap();
    store.reset_nullable("intensity".into()).unwrap();
    store
        .append_nullable("intensity", 4, 2, &[0b1011], vec![3.0, 4.0, 6.0])
        .unwrap();
    input.data.row_count = 4;
    input.data.fields = ["time", "temperature", "intensity"]
        .into_iter()
        .map(|field| {
            let column = &store.columns[field];
            let (start, step) = if field == "time" {
                (Some(10.0), Some(1.0))
            } else if field == "temperature" {
                (Some(17.0), Some(0.0))
            } else {
                (None, None)
            };
            NativeRenderDataField {
                field_id: field.into(),
                kind: column.kind().into(),
                length: 4,
                start,
                step,
            }
        })
        .collect();
    input.series[0].mark = MarkKind::Heatmap;
    input.series[0].length = 4;
    input.series[0].options = Some(NativeMarkOptions {
        value: Some("intensity".into()),
        cell_width: Some(1.0),
        cell_height: Some(1.0),
        ..Default::default()
    });
    set_fixed_axis_domain(&mut input, "timeAxis", [9.5, 13.5]);
    set_fixed_axis_domain(&mut input, "temperatureAxis", [16.5, 17.5]);
    let layout = prepare_native_layout(&input, &store).unwrap();
    let data = &layout.mark_data.as_ref().unwrap().series["temperature"];
    let grid = data.grid.as_ref().unwrap();
    assert!(data.rows.is_empty() && data.order.is_empty() && data.columns.is_none());
    assert_eq!(grid.valid_count, 3);
    assert_eq!(grid.domain, [3.0, 6.0]);
    assert!(native_scene_column_unchanged(
        &grid.values,
        &store.columns["intensity"]
    ));
    assert!(grid.row(2).is_none());
    let scene = native_prepared_scene(&layout, &store, RenderMetrics::new(800, 400, 1.0)).unwrap();
    assert!(scene.resident_full_coverage);
    assert!(all_markers(&scene).is_empty());
    assert_eq!(scene.heatmaps.len(), 1);
    // Texture strips dim with their layer, in new scenes and in previews.
    let highlight = SeriesEmphasis {
        series_id: "other".into(),
        dim_opacity: 0.18,
    };
    let mut dimmed = scene.clone();
    dimmed.layer_ids.push("other".into());
    dimmed.layer_ranges.push(dimmed.layer_ranges[0].clone());
    assert_eq!(dimmed.set_emphasis(Some(&highlight)), [0]);
    assert_eq!(dimmed.heatmaps[0].dim, 0.18);
    dimmed.set_emphasis(None);
    assert_eq!(dimmed.heatmaps[0].dim, 1.0);
    let mut preview_layout = layout.clone();
    let mut other = preview_layout.series[0].clone();
    other.series_id = "other".into();
    other.mark = MarkKind::Line;
    std::sync::Arc::make_mut(&mut preview_layout.series).push(other);
    native_refresh_preview_overlays(
        &preview_layout,
        RenderMetrics::new(800, 400, 1.0),
        Some(&highlight),
        &mut dimmed,
    );
    assert_eq!(dimmed.heatmaps[0].dim, 0.18);
    for (index, expected) in [(1, Some(4.0)), (2, None)] {
        let x = interpolate_scale_position(10.0 + index as f64, &layout.scales[0]);
        let y = interpolate_scale_position(17.0, &layout.scales[1]);
        let picked = native_pick(
            &layout,
            &store,
            x,
            y,
            NativePickOptions {
                mode: "nearest".into(),
                scope: "pane".into(),
                tolerance_px: Some(0.0),
            },
        );
        assert_eq!(picked.active, expected.is_some());
        if let Some(value) = expected {
            assert_eq!(picked.items[0].index, index);
            assert_eq!(picked.items[0].values.as_ref().unwrap().value, Some(value));
            let keyboard = native_series_point(&layout, &store, &layout.series[0], index).unwrap();
            assert_eq!(keyboard.item.index, index);
            assert_eq!(keyboard.item.values.as_ref().unwrap().value, Some(value));
        }
    }
    set_fixed_axis_domain(&mut input, "timeAxis", [10.999999, 11.000001]);
    set_fixed_axis_domain(&mut input, "temperatureAxis", [16.99, 17.01]);
    let zoomed = prepare_native_layout_with_previous(&input, &store, Some(&layout)).unwrap();
    assert!(native_full_scene_reusable(&layout, &zoomed));
    assert!(native_axis_preview_precision_reusable(
        &zoomed,
        &layout.scales,
        &HashMap::new(),
        RenderMetrics::new(800, 400, 3.0),
        RenderMetrics::new(800, 400, 3.0)
    ));
    assert!(Arc::ptr_eq(
        layout.mark_data.as_ref().unwrap(),
        zoomed.mark_data.as_ref().unwrap()
    ));
    store
        .replace_range("intensity".into(), 30.0, 0.0, 4)
        .unwrap();
    let changed = prepare_native_layout_with_previous(&input, &store, Some(&zoomed)).unwrap();
    assert!(!native_full_scene_source_unchanged(&zoomed, &changed));
}

#[test]
fn a_dense_heatmap_keeps_all_cells_and_a_deep_view_builds_only_its_own() {
    let mut input = native_render_input();
    let mut store = DataStore::default();
    let side = 256usize;
    let length = side * side;
    store
        .register_numeric(
            "time".into(),
            (0..length).map(|i| (i % side) as f64).collect(),
        )
        .unwrap();
    store
        .register_numeric(
            "temperature".into(),
            (0..length).map(|i| (i / side) as f64).collect(),
        )
        .unwrap();
    store
        .register_numeric("intensity".into(), (0..length).map(|i| i as f64).collect())
        .unwrap();
    input.data.row_count = length;
    input.data.fields = vec!["time", "temperature", "intensity"]
        .into_iter()
        .map(|field| NativeRenderDataField {
            field_id: field.into(),
            kind: "numeric".into(),
            length,
            start: None,
            step: None,
        })
        .collect();
    input.series[0].mark = MarkKind::Heatmap;
    input.series[0].length = length;
    input.series[0].options = Some(NativeMarkOptions {
        value: Some("intensity".into()),
        cell_width: Some(1.0),
        cell_height: Some(1.0),
        ..Default::default()
    });
    let layout = prepare_native_layout(&input, &store).unwrap();
    let full = native_prepared_scene(&layout, &store, RenderMetrics::new(800, 400, 1.0)).unwrap();
    set_fixed_axis_domain(&mut input, "timeAxis", [100.0, 104.0]);
    set_fixed_axis_domain(&mut input, "temperatureAxis", [120.0, 124.0]);
    let zoomed = prepare_native_layout_with_previous(&input, &store, Some(&layout)).unwrap();
    assert!(Arc::ptr_eq(
        layout.mark_data.as_ref().unwrap(),
        zoomed.mark_data.as_ref().unwrap()
    ));
    let grid = full.cell_layers[0].grid.as_ref().unwrap();
    assert_eq!((grid.size, grid.count), ([side, side], length));
    assert_eq!((full.cells.len(), full.fills.len()), (0, 0));
    assert!(native_full_scene_reusable(&layout, &zoomed));
    let mut builder = NativeSceneBuilder::for_viewport(&zoomed, RenderMetrics::new(800, 400, 1.0));
    while !builder.step(&zoomed, &store).unwrap() {}
    let detail = builder.scene;
    assert!(detail.cells.is_empty());
    assert!((16..64).contains(&detail.fills.len()));
    assert!(
        detail
            .fills
            .iter()
            .all(|cell| cell.sides[0] < cell.sides[1] && cell.ends[0] > cell.ends[1])
    );
    let picked = native_pick(
        &zoomed,
        &store,
        330.0,
        170.0,
        NativePickOptions {
            mode: "nearest".into(),
            scope: "pane".into(),
            tolerance_px: Some(0.0),
        },
    );
    assert!(picked.active);
    assert_eq!(picked.items[0].index, 122 * side + 102);
    assert_eq!(
        picked.items[0].values.as_ref().unwrap().value,
        Some((122 * side + 102) as f64)
    );
}

#[test]
fn native_category_marks_reject_invalid_codes_duplicates_and_stack_overflow() {
    let mut input = native_render_input();
    input.axes[0].kind = AxisKind::Category;
    input.axes[0].category_count = Some(3);
    input.axis_domains.get_mut("timeAxis").unwrap().domain = [-0.5, 2.5];
    input.series[0].mark = MarkKind::Bar;
    let mut store = native_render_data_store();
    store
        .register_numeric("time".into(), vec![0.0, 1.0, 3.0])
        .unwrap();
    assert!(prepare_native_layout(&input, &store).is_err());
    store
        .register_numeric("time".into(), vec![0.0, 1.0, 1.0])
        .unwrap();
    assert!(prepare_native_layout(&input, &store).is_err());
    store
        .register_numeric("time".into(), vec![0.0, 1.0, 2.0])
        .unwrap();
    store
        .register_numeric("temperature".into(), vec![f64::MAX; 3])
        .unwrap();
    input.series[0].options = Some(NativeMarkOptions {
        stack: Some("total".into()),
        ..Default::default()
    });
    let mut other = input.series[0].clone();
    other.id = "second".into();
    input.series.push(other);
    input.series_visibility.insert("second".into(), true);
    assert!(prepare_native_layout(&input, &store).is_err());
}

#[test]
fn automatic_value_domains_reserve_headroom_without_changing_data_extents() {
    for kind in [
        NativeScaleType::Linear,
        NativeScaleType::Log,
        NativeScaleType::Symlog,
    ] {
        for reverse in [false, true] {
            let mut input = native_render_input();
            input.axes[1].scale.kind = kind;
            input.axes[1].scale.reverse = reverse;
            let store = native_render_data_store();
            let layout = prepare_native_layout(&input, &store).unwrap();
            let scale = &layout.scales[1];
            assert!(scale.domain[0] < 10.0 && scale.domain[1] > 20.0);
            assert_eq!(layout.axis_extents[1].domain, [10.0, 20.0]);
            for value in [10.0, 20.0] {
                let pixel = interpolate_scale_position(value, scale);
                assert!(pixel > 42.0 && pixel < 298.0);
            }
            set_fixed_axis_domain(&mut input, "temperatureAxis", [10.0, 20.0]);
            let fixed = prepare_native_layout(&input, &store).unwrap();
            assert_eq!(fixed.scales[1].domain, [10.0, 20.0]);
        }
    }
}

#[test]
fn automatic_bars_keep_zero_baselines_and_give_positive_and_negative_values_room() {
    for values in [vec![10.0, 20.0, 15.0], vec![-10.0, -20.0, -15.0]] {
        let mut input = native_render_input();
        let mut store = native_render_data_store();
        store
            .register_numeric("temperature".into(), values.clone())
            .unwrap();
        input.series[0].mark = MarkKind::Bar;
        let layout = prepare_native_layout(&input, &store).unwrap();
        let domain = layout.scales[1].domain;
        if values[0] > 0.0 {
            assert_eq!(domain[0], 0.0);
            assert!(domain[1] > 20.0);
        } else {
            assert!(domain[0] < -20.0);
            assert_eq!(domain[1], 0.0);
        }
    }
}

#[test]
fn automatic_domains_follow_a_changed_baseline() {
    let mut input = native_render_input();
    let mut store = native_render_data_store();
    store
        .register_numeric("temperature".into(), vec![100.0, 200.0, 150.0])
        .unwrap();
    input.series[0].mark = MarkKind::Area;
    input.series[0].baseline = Some(0.0);
    let zero = prepare_native_layout(&input, &store).unwrap();
    store.mark_prepared();
    input.series[0].baseline = Some(100.0);
    let expected = prepare_native_layout(&input, &store).unwrap();
    let reused = prepare_native_layout_with_previous(&input, &store, Some(&zero)).unwrap();
    assert_ne!(zero.scales[1].domain, expected.scales[1].domain);
    assert_eq!(reused.scales[1].domain, expected.scales[1].domain);

    store.append_range("time".into(), 1).unwrap();
    store
        .append_numeric("temperature".into(), vec![180.0])
        .unwrap();
    input.data.row_count = 4;
    input.data.fields[0].length = 4;
    input.data.fields[1].length = 4;
    input.series[0].length = 4;
    let appended = prepare_native_layout_with_previous(&input, &store, Some(&zero)).unwrap();
    assert_eq!(appended.scales[1].domain, expected.scales[1].domain);
}

#[test]
fn equal_values_beyond_exact_integers_get_a_usable_domain() {
    for value in [9_007_199_254_740_992.0, -1e300, f64::MAX, f64::MIN] {
        let input = native_render_input();
        let mut store = native_render_data_store();
        store
            .register_numeric("temperature".into(), vec![value; 3])
            .unwrap();
        let domain = prepare_native_layout(&input, &store).unwrap().axis_extents[1].domain;
        assert!(domain[0] < domain[1] && domain.iter().all(|edge| edge.is_finite()));
        assert!((domain[0]..=domain[1]).contains(&value));
    }
}

#[test]
fn pixel_mark_padding_preserves_fixed_domains_and_line_extents() {
    let mut input = native_render_input();
    let store = native_render_data_store();
    let line = prepare_native_layout(&input, &store).unwrap();
    input.series[0].mark = MarkKind::Scatter;
    let scatter = prepare_native_layout(&input, &store).unwrap();
    assert!(scatter.scales[0].domain[0] < line.scales[0].domain[0]);
    assert!(scatter.scales[0].domain[1] > line.scales[0].domain[1]);
    let domain = line.scales[0].domain;
    set_fixed_axis_domain(&mut input, "timeAxis", domain);
    let fixed = prepare_native_layout(&input, &store).unwrap();
    assert_eq!(fixed.scales[0].domain, domain);
}

#[test]
fn fixed_axes_report_the_domain_they_would_follow_from_data() {
    let mut input = native_render_input();
    input.series[0].mark = MarkKind::Scatter;
    let store = native_render_data_store();
    let following = prepare_native_layout(&input, &store).unwrap();
    set_fixed_axis_domain(&mut input, "temperatureAxis", [0.0, 50.0]);
    let fixed = prepare_native_layout(&input, &store).unwrap();
    let following = &following.resolved_axis_domains["temperatureAxis"];
    let fixed = &fixed.resolved_axis_domains["temperatureAxis"];
    assert_eq!(fixed.domain, [0.0, 50.0]);
    assert_eq!(following.data_domain, Some(following.domain));
    assert_eq!(fixed.data_domain, Some(following.domain));
}

#[test]
fn zero_height_bars_emit_neither_fill_nor_outline() {
    for categorical in [false, true] {
        for values in [vec![0.0, 0.0, 0.0], vec![-0.001, 0.0, 0.001]] {
            let mut input = native_render_input();
            input.series[0].mark = MarkKind::Bar;
            let outline = [0.8, 0.2, 0.1, 1.0];
            input.series[0].stroke.color = Some(outline);
            input.series[0].stroke.width = Some(1.0);
            if categorical {
                input.axes[0].kind = AxisKind::Category;
                input.axes[0].category_count = Some(3);
            }
            set_fixed_axis_domain(&mut input, "timeAxis", [-0.5, 2.5]);
            set_fixed_axis_domain(&mut input, "temperatureAxis", [-1.0, 1.0]);
            let mut store = native_render_data_store();
            store
                .register_numeric("temperature".into(), values.clone())
                .unwrap();
            let layout = prepare_native_layout(&input, &store).unwrap();
            for dpr in [1.0, 2.0] {
                let scene =
                    native_prepared_scene(&layout, &store, RenderMetrics::new(800, 400, dpr))
                        .unwrap();
                let range = &scene.layer_ranges[0];
                let nonzero = values.iter().filter(|&&v| v != 0.0).count();
                assert!(range.line.is_empty() && range.solid.is_empty());
                assert_eq!(range.fill.len(), nonzero);
                // The outline covers all of a bar that is thinner than it.
                assert!(
                    scene.fills[range.fill.clone()]
                        .iter()
                        .all(|bar| bar.color == outline),
                    "small signed bars lost their outlines"
                );
            }
        }
    }
}

#[test]
fn surface_background_encodes_rgb_before_premultiplying_alpha() {
    let clear = crate::chart::surface_clear_color([0.0, 0.003, 1.0, 0.25]);
    assert_eq!(clear[0], 0.0);
    assert!((clear[1] - 0.00969).abs() < 1e-8);
    assert!((clear[2] - 0.25).abs() < 1e-8);
    assert_eq!(clear[3], 0.25);
    assert_eq!(
        crate::chart::surface_clear_color([1.0, 0.5, 0.25, 0.0]),
        [0.0; 4]
    );
}

#[test]
fn rounded_bars_clamp_radius_and_keep_constant_geometry() {
    for radius in [0.0_f32, 4.0, 1000.0] {
        let mut vertices = Vec::new();
        let mut fills = Vec::new();
        native_add_bar(
            &mut vertices,
            &mut fills,
            RenderMetrics::new(200, 100, 1.0),
            [10.0, 10.0, 18.0, 90.0],
            [radius, radius, 0.0, 0.0],
            [0.0, 0.0, 200.0, 100.0],
            [1.0; 4],
            None,
        );
        // A plain bar needs no more than its four sides.
        assert_eq!(
            [vertices.len(), fills.len()],
            if radius > 0.0 { [6, 0] } else { [0, 1] }
        );
        for vertex in vertices {
            assert_eq!(vertex.radii, [radius.min(4.0), radius.min(4.0), 0.0, 0.0]);
        }
    }
}

#[test]
fn area_gradient_changes_only_fill_alpha() {
    let mut input = native_render_input();
    input.series[0].mark = MarkKind::Area;
    input.series[0].fill.color = Some([0.1, 0.2, 0.3, 0.8]);
    input.series[0].fill.gradient = Some([1.0; 2]);
    let store = native_render_data_store();
    let metrics = RenderMetrics::new(800, 400, 1.0);
    let solid = native_prepared_scene(
        &prepare_native_layout(&input, &store).unwrap(),
        &store,
        metrics,
    )
    .unwrap();
    input.series[0].fill.gradient = Some([1.0, 0.0]);
    let faded = native_prepared_scene(
        &prepare_native_layout(&input, &store).unwrap(),
        &store,
        metrics,
    )
    .unwrap();
    assert!(!solid.fills.is_empty());
    assert_eq!(solid.fills.len(), faded.fills.len());
    for (a, b) in solid.fills.iter().zip(&faded.fills) {
        assert_eq!(
            [a.sides, a.color[..2].try_into().unwrap()],
            [b.sides, b.color[..2].try_into().unwrap()]
        );
        assert_eq!(a.ends, b.ends);
        assert_eq!([a.fade, b.fade], [[1.0, 1.0], [1.0, 0.0]]);
    }
}

#[test]
fn unchanged_scene_reuses_areas_markers_and_baselines_but_rejects_changes() {
    let mut input = native_render_input();
    let mut store = native_render_data_store();
    input.series[0].mark = MarkKind::Area;
    input.series[0].baseline_field = Some("temperature".into());
    let original = prepare_native_layout(&input, &store).unwrap();
    let same = prepare_native_layout_with_previous(&input, &store, Some(&original)).unwrap();
    assert!(native_scene_layout_unchanged(&original, &same));
    input.series[0].fill.gradient = Some([1.0, 0.0]);
    let changed = prepare_native_layout_with_previous(&input, &store, Some(&same)).unwrap();
    assert!(!native_scene_layout_unchanged(&same, &changed));
    store
        .register_numeric("temperature".into(), vec![4.0, 5.0, 6.0])
        .unwrap();
    let replaced = prepare_native_layout_with_previous(&input, &store, Some(&changed)).unwrap();
    assert!(!native_scene_layout_unchanged(&changed, &replaced));
    input.series[0].mark = MarkKind::Line;
    input.series[0].show_markers = true;
    let markers = prepare_native_layout(&input, &store).unwrap();
    let same = prepare_native_layout_with_previous(&input, &store, Some(&markers)).unwrap();
    assert!(native_scene_layout_unchanged(&markers, &same));
    input.series[0].marker.radius = Some(9.0);
    let changed = prepare_native_layout_with_previous(&input, &store, Some(&same)).unwrap();
    assert!(!native_scene_layout_unchanged(&same, &changed));
}

#[test]
fn automatic_category_hover_collects_visible_members_from_cached_indexes() {
    let mut input = native_render_input();
    input.axes[0].kind = AxisKind::Category;
    input.axes[0].category_count = Some(3);
    input.axis_domains.get_mut("timeAxis").unwrap().domain = [-0.5, 2.5];
    input.series[0].mark = MarkKind::Bar;
    let mut sibling = input.series[0].clone();
    sibling.id = "forecast".into();
    input.series.push(sibling);
    input.series_visibility.insert("forecast".into(), true);
    let store = native_render_data_store();
    let layout = prepare_native_layout(&input, &store).unwrap();
    let cached = layout.mark_data.as_ref().unwrap().clone();
    for y in [50.0, 170.0, 290.0] {
        let result = native_pick(
            &layout,
            &store,
            330.0,
            y,
            NativePickOptions {
                mode: "auto".into(),
                scope: "pane".into(),
                tolerance_px: None,
            },
        );
        assert!(result.active);
        assert_eq!(result.items.len(), 2);
        assert!(
            result
                .items
                .iter()
                .all(|item| item.index == 1 && item.y == 20.0)
        );
    }
    assert!(Arc::ptr_eq(&cached, layout.mark_data.as_ref().unwrap()));
    input.series[1].visible = false;
    let hidden = prepare_native_layout_with_previous(&input, &store, Some(&layout)).unwrap();
    let result = native_pick(
        &hidden,
        &store,
        330.0,
        50.0,
        NativePickOptions {
            mode: "auto".into(),
            scope: "pane".into(),
            tolerance_px: None,
        },
    );
    assert_eq!(result.items.len(), 1);
}

#[test]
fn automatic_hover_uses_existing_line_coordinates_and_bounded_scatter_picks() {
    let mut input = native_render_input();
    let store = native_render_data_store();
    let layout = prepare_native_layout(&input, &store).unwrap();
    let result = native_pick(
        &layout,
        &store,
        330.0,
        280.0,
        NativePickOptions {
            mode: "auto".into(),
            scope: "pane".into(),
            tolerance_px: None,
        },
    );
    assert!(result.active);
    let item = &result.items[0];
    assert!(item.canvas_x.is_some());
    assert_ne!(item.canvas_y, result.canvas_y);
    input.series[0].mark = MarkKind::Scatter;
    let layout = prepare_native_layout(&input, &store).unwrap();
    let result = native_pick(
        &layout,
        &store,
        330.0,
        280.0,
        NativePickOptions {
            mode: "auto".into(),
            scope: "pane".into(),
            tolerance_px: None,
        },
    );
    assert!(!result.active);
}

fn polar_input(mark: MarkKind) -> NativeRenderInput {
    let mut input = native_render_input();
    input.axes[0].kind = AxisKind::Category;
    input.axes[0].category_count = Some(3);
    input.series[0].mark = mark;
    input.series[0].options = Some(NativeMarkOptions::default());
    set_fixed_axis_domain(&mut input, "temperatureAxis", [0.0, 40.0]);
    input
}

#[test]
fn native_polar_geometry_and_pick_share_coordinates_and_cached_columns() {
    for mark in [MarkKind::Radar, MarkKind::Radial] {
        let input = polar_input(mark);
        let store = native_render_data_store();
        let layout = prepare_native_layout(&input, &store).unwrap();
        let reused = prepare_native_layout_with_previous(&input, &store, Some(&layout)).unwrap();
        assert!(Arc::ptr_eq(
            layout.mark_data.as_ref().unwrap(),
            reused.mark_data.as_ref().unwrap()
        ));
        let s = &layout.series[0];
        let pane = &layout.panes[0];
        let data = native_mark_series(&layout, s).unwrap();
        for row in &data.rows {
            let p = super::native_polar::polar_anchor(&layout, s, data, pane, row);
            let hit = native_extended_pick(&layout, pane, p[0], p[1], 1.0).unwrap();
            assert_eq!(hit.item.index, row.index);
            assert_eq!(hit.item.values.unwrap().value, Some(row.y));
            assert!((hit.canvas_x - p[0]).abs() < 1e-9);
        }
        let [x, y, w, h] = pane.rect;
        assert!(native_extended_pick(&layout, pane, x + w * 0.5, y + h * 0.5, 1.0).is_none());
        for dpr in [1.0, 2.0] {
            let scene =
                native_prepared_scene(&layout, &store, RenderMetrics::new(800, 400, dpr)).unwrap();
            assert!(!scene.solid_vertices.is_empty());
            assert!(scene.draw_groups[0].multisample);
            for vertex in &scene.solid_vertices {
                assert!(vertex.position.iter().all(|v| v.is_finite()));
            }
        }
    }
}

#[test]
fn native_polar_rejects_negative_duplicate_and_invalid_category_values() {
    for mark in [MarkKind::Radar, MarkKind::Radial] {
        let input = polar_input(mark);
        let mut store = native_render_data_store();
        store
            .register_numeric("temperature".into(), vec![10.0, -1.0, 20.0])
            .unwrap();
        assert!(prepare_native_layout(&input, &store).is_err());
        store
            .register_numeric("temperature".into(), vec![10.0, 20.0, 30.0])
            .unwrap();
        store
            .register_numeric("time".into(), vec![0.0, 0.0, 2.0])
            .unwrap();
        assert!(prepare_native_layout(&input, &store).is_err());
        store
            .register_numeric("time".into(), vec![0.0, 1.0, 3.0])
            .unwrap();
        assert!(prepare_native_layout(&input, &store).is_err());
    }
}

#[test]
fn native_radial_track_and_gap_are_not_data_hits() {
    let mut input = polar_input(MarkKind::Radial);
    input.series[0].options.as_mut().unwrap().end_angle = Some(std::f64::consts::FRAC_PI_2);
    let store = native_render_data_store();
    let layout = prepare_native_layout(&input, &store).unwrap();
    let pane = &layout.panes[0];
    let [x, y, w, h] = pane.rect;
    let cx = x + w * 0.5;
    let cy = y + h * 0.5;
    let r = w.min(h) * 0.5 - 2.0;
    // The left half is outside the configured half-circle; bottom is unfilled track.
    for radius in [0.4, 0.65, 0.9] {
        assert!(native_extended_pick(&layout, pane, cx - r * radius, cy, 12.0).is_none());
        assert!(native_extended_pick(&layout, pane, cx, cy + r * radius, 12.0).is_none());
    }
}

#[test]
fn radial_categories_that_share_a_pixel_show_the_highest_of_them() {
    let rings = |count: usize| {
        let mut input = polar_input(MarkKind::Radial);
        input.theme.marks.bar.corner_radius = Some(100.0);
        let options = input.series[0].options.as_mut().unwrap();
        (options.inner_radius, options.colors) = (Some(0.5), Vec::new());
        input.axes[0].category_count = Some(count);
        input.series[0].length = count;
        input.data.row_count = count;
        for field in &mut input.data.fields {
            field.length = count;
        }
        let mut store = DataStore::default();
        let value = |row: usize| if row % 100 == 42 { 20.0 } else { 0.0 };
        for (id, values) in [
            ("time", (0..count).map(|row| row as f64).collect::<Vec<_>>()),
            ("temperature", (0..count).map(value).collect()),
        ] {
            store.register_numeric(id.into(), values).unwrap();
        }
        let layout = prepare_native_layout(&input, &store).unwrap();
        let metrics = RenderMetrics::new(800, 400, 1.0);
        let scene = native_prepared_scene(&layout, &store, metrics).unwrap();
        let track = layout.theme.grid_color();
        let vertices = &scene.solid_vertices[scene.layer_ranges[0].solid.clone()];
        let filled = vertices.iter().filter(|vertex| vertex.color != track);
        [vertices.len(), filled.count()]
    };
    let [few, many] = [50, 100_000].map(rings);
    assert!(few[1] > 0);
    // The outer half of a radius of less than 200 pixels, each with a track and an arc.
    assert!(many[0] < 200_000, "{many:?}");
    assert!(many[1] * 2 >= many[0] * 9 / 10, "{many:?}");
}

#[test]
fn native_polar_auto_scale_starts_at_zero_and_zero_radial_values_only_draw_tracks() {
    for mark in [MarkKind::Radar, MarkKind::Radial] {
        let mut input = polar_input(mark);
        input
            .axis_domains
            .get_mut("temperatureAxis")
            .unwrap()
            .source = "data".into();
        let mut store = native_render_data_store();
        store
            .register_numeric("temperature".into(), vec![0.0, 20.0, 10.0])
            .unwrap();
        let layout = prepare_native_layout(&input, &store).unwrap();
        assert_eq!(
            layout.scales[layout.series[0].y_scale_index].domain,
            [0.0, 20.0]
        );
        assert_eq!(
            super::native_polar::polar_fraction(&layout, &layout.series[0], 0.0),
            0.0
        );
    }
}

#[test]
fn native_radar_category_order_is_independent_of_row_order_and_grid_is_configurable() {
    let input = polar_input(MarkKind::Radar);
    let store = native_render_data_store();
    let layout = prepare_native_layout(&input, &store).unwrap();
    let metrics = RenderMetrics::new(800, 400, 1.0);
    let scene = native_prepared_scene(&layout, &store, metrics).unwrap();
    let mut reordered = native_render_data_store();
    reordered
        .register_numeric("time".into(), vec![2.0, 0.0, 1.0])
        .unwrap();
    reordered
        .register_numeric("temperature".into(), vec![15.0, 10.0, 20.0])
        .unwrap();
    let other = prepare_native_layout(&input, &reordered).unwrap();
    let other_scene = native_prepared_scene(&other, &reordered, metrics).unwrap();
    assert_eq!(
        scene
            .solid_vertices
            .iter()
            .map(|v| v.position)
            .collect::<Vec<_>>(),
        other_scene
            .solid_vertices
            .iter()
            .map(|v| v.position)
            .collect::<Vec<_>>()
    );
    let s = &other.series[0];
    let data = native_mark_series(&other, s).unwrap();
    let p = super::native_polar::polar_anchor(&other, s, data, &other.panes[0], &data.rows[1]);
    assert_eq!(
        native_extended_pick(&other, &other.panes[0], p[0], p[1], 1.0)
            .unwrap()
            .item
            .index,
        1
    );
    for shape in ["circle", "none"] {
        let mut custom = input.clone();
        custom.series[0].options.as_mut().unwrap().grid_shape = Some(shape.into());
        let custom_layout = prepare_native_layout(&custom, &store).unwrap();
        let custom_scene = native_prepared_scene(&custom_layout, &store, metrics).unwrap();
        if shape == "none" {
            assert!(custom_scene.solid_vertices.len() < scene.solid_vertices.len());
        } else {
            assert!(custom_scene.solid_vertices.len() > scene.solid_vertices.len());
        }
    }
}

#[test]
fn fractional_pixel_ratios_preserve_radar_geometry_and_hover_alignment() {
    let mut input = polar_input(MarkKind::Radar);
    input.series[0].options.as_mut().unwrap().marker_radius = Some(0.0);
    let store = native_render_data_store();
    let layout = prepare_native_layout(&input, &store).unwrap();
    let reference =
        native_prepared_scene(&layout, &store, RenderMetrics::new(800, 400, 1.0)).unwrap();
    for dpr in [0.75, 0.9, 1.25, 1.5, 2.0] {
        let metrics = RenderMetrics::new((800.0 * dpr) as u32, (400.0 * dpr) as u32, dpr);
        assert_eq!(metrics.device_pixel_ratio, dpr);
        let scene = native_prepared_scene(&layout, &store, metrics).unwrap();
        assert_eq!(scene.solid_vertices.len(), reference.solid_vertices.len());
        for (actual, expected) in scene.solid_vertices.iter().zip(&reference.solid_vertices) {
            for (a, b) in actual.position.iter().zip(expected.position) {
                assert!(
                    (a - b).abs() < 1e-5,
                    "geometry shifted at pixel ratio {dpr}"
                );
            }
        }
    }
}

#[test]
fn radar_fill_stays_when_the_series_color_is_overridden() {
    let mut input = polar_input(MarkKind::Radar);
    let store = native_render_data_store();
    let metrics = RenderMetrics::new(800, 400, 1.0);
    let layout = prepare_native_layout(&input, &store).unwrap();
    let plain = native_prepared_scene(&layout, &store, metrics).unwrap();
    input.series[0].color_override = Some([0.9, 0.1, 0.2, 1.0]);
    let layout = prepare_native_layout(&input, &store).unwrap();
    let colored = native_prepared_scene(&layout, &store, metrics).unwrap();
    assert_eq!(colored.solid_vertices.len(), plain.solid_vertices.len());
}

#[test]
fn radar_outlines_use_antialiased_connected_line_segments() {
    let input = polar_input(MarkKind::Radar);
    let store = native_render_data_store();
    let layout = prepare_native_layout(&input, &store).unwrap();
    let scene = native_prepared_scene(&layout, &store, RenderMetrics::new(800, 400, 1.0)).unwrap();
    assert_eq!(all_markers(&scene).len(), 3);
    for marker in &all_markers(&scene) {
        assert_eq!(marker.radius, 3.0);
        assert_eq!(marker.shape, 0.0);
        assert_eq!(marker.stroke_width, 0.0);
        assert_eq!(marker.color[3], 1.0);
    }
    assert_eq!(scene.line_segments.len(), 3);
    for (i, line) in scene.line_segments.iter().enumerate() {
        assert_eq!(line.antialias, -1.0);
        assert_eq!(line.previous, scene.line_segments[(i + 2) % 3].start);
        assert_eq!(line.end, scene.line_segments[(i + 1) % 3].start);
        assert_eq!(line.next, scene.line_segments[(i + 1) % 3].end);
    }
}

#[test]
fn rolling_windows_match_direct_aggregation_and_skip_non_finite_values() {
    let values: Vec<f64> = (0..257)
        .map(|index| match index % 11 {
            3 => f64::NAN,
            7 => 1e18,
            _ => ((index * 37) % 101) as f64 - 50.0,
        })
        .collect();
    let mut store = DataStore::default();
    store
        .register_range("x".to_string(), 0.0, 1.0, values.len())
        .unwrap();
    store
        .register_numeric("y".to_string(), values.clone())
        .unwrap();

    for operation in ["sum", "mean", "min", "max"] {
        for size in [1, 2, 5, 16, 300] {
            let pair = store
                .transform_pair(
                    "x",
                    "y",
                    &[NativeDataTransform::Window {
                        field: "y".to_string(),
                        operation: operation.to_string(),
                        size,
                    }],
                )
                .unwrap();
            for (end, actual) in pair.y.iter().enumerate() {
                let start = (end + 1).saturating_sub(size);
                let finite: Vec<f64> = values[start..=end]
                    .iter()
                    .copied()
                    .filter(|value| value.is_finite())
                    .collect();
                let expected = aggregate_values_for_operation(operation, &finite).unwrap();
                let tolerance = expected.abs().max(1.0) * 1e-12;
                assert!(
                    (actual.is_nan() && expected.is_nan())
                        || (actual - expected).abs() <= tolerance,
                    "{operation} size {size} at {end}: {actual} != {expected}"
                );
            }
        }
    }

    // A departing large value must not cancel the precision of the remainder.
    let mut store = DataStore::default();
    store.register_range("x".to_string(), 0.0, 1.0, 4).unwrap();
    store
        .register_numeric("y".to_string(), vec![1e20, 1.0, 2.0, 3.0])
        .unwrap();
    let pair = store
        .transform_pair(
            "x",
            "y",
            &[NativeDataTransform::Window {
                field: "y".to_string(),
                operation: "sum".to_string(),
                size: 2,
            }],
        )
        .unwrap();
    assert_eq!(&pair.y[2..], &[3.0, 5.0]);
}

#[test]
fn native_axis_lane_targets_one_axis_outside_plot_and_preserves_pan_basis() {
    for kind in [
        NativeScaleType::Linear,
        NativeScaleType::Log,
        NativeScaleType::Symlog,
    ] {
        for reverse in [false, true] {
            let mut input = native_render_input();
            input.axes[1].scale.kind = kind;
            input.axes[1].scale.reverse = reverse;
            set_fixed_axis_domain(&mut input, "temperatureAxis", [10.0, 100.0]);
            let mut right_axis = input.axes[1].clone();
            right_axis.id = "rightAxis".into();
            right_axis.side = "right".into();
            input.axes.push(right_axis);
            input.panes[0].y_axes.push("rightAxis".into());
            let mut right_series = input.series[0].clone();
            right_series.id = "right".into();
            right_series.y_axis = "rightAxis".into();
            input.series.push(right_series);
            input.axis_domains.insert(
                "rightAxis".into(),
                input.axis_domains["temperatureAxis"].clone(),
            );
            set_fixed_axis_domain(&mut input, "rightAxis", [10.0, 100.0]);
            let store = native_render_data_store();
            let layout = prepare_native_layout(&input, &store).unwrap();
            let mut pan_cache = None;
            let target = || {
                Some(NativeAxisNavigationTarget {
                    pane_id: "main".into(),
                    axis_id: "rightAxis".into(),
                })
            };
            let pan = |y| NativeAxisDomainProposalRequest::Pan {
                target: target(),
                interaction_id: Some(NativeInteractionId::Number(123.0)),
                start_x: 600.0,
                start_y: 170.0,
                x: 600.0,
                y,
                mode: Some("y".into()),
            };
            let moved = native_axis_domain_proposal(&layout, &mut pan_cache, &pan(235.0));
            assert!(moved.active);
            assert_eq!(moved.axes.len(), 1);
            assert_eq!(moved.axes[0].axis_id, "rightAxis");
            let domain = fixed_proposal_domain(&moved.axes[0]);
            assert_ne!(domain, [10.0, 100.0]);
            let scale = layout
                .scales
                .iter()
                .find(|scale| scale.axis_id == "rightAxis")
                .unwrap()
                .scale;
            let expected_shift = if reverse { -0.25 } else { 0.25 }
                * (native_scale_transform(scale, 100.0) - native_scale_transform(scale, 10.0));
            assert_close(
                native_scale_transform(scale, domain[0]) - native_scale_transform(scale, 10.0),
                expected_shift,
            );
            set_fixed_axis_domain(&mut input, "rightAxis", domain);
            let updated = prepare_native_layout(&input, &store).unwrap();
            let returned = native_axis_domain_proposal(&updated, &mut pan_cache, &pan(170.0));
            let restored = fixed_proposal_domain(&returned.axes[0]);
            assert_close(restored[0], 10.0);
            assert_close(restored[1], 100.0);
            let wheel = native_axis_domain_proposal(
                &updated,
                &mut pan_cache,
                &NativeAxisDomainProposalRequest::Wheel {
                    target: target(),
                    basis: HashMap::from([("rightAxis".into(), [10.0, 100.0])]),
                    x: 600.0,
                    y: 170.0,
                    delta_y: -240.0,
                    delta_mode: Some(0.0),
                    mode: Some("y".into()),
                },
            );
            assert!(wheel.active);
            assert_eq!(wheel.axes.len(), 1);
            assert_eq!(wheel.axes[0].axis_id, "rightAxis");
            let reset = native_axis_domain_proposal(
                &updated,
                &mut pan_cache,
                &NativeAxisDomainProposalRequest::Reset {
                    target: target(),
                    x: 600.0,
                    y: 170.0,
                    mode: Some("y".into()),
                },
            );
            assert_eq!(reset.axes.len(), 1);
            assert_eq!(reset.axes[0].axis_id, "rightAxis");
            assert!(matches!(
                reset.axes[0].next,
                NativeAxisDomainProposalNext::Data
            ));
            for invalid in [
                NativeAxisNavigationTarget {
                    pane_id: "missing".into(),
                    axis_id: "rightAxis".into(),
                },
                NativeAxisNavigationTarget {
                    pane_id: "main".into(),
                    axis_id: "missing".into(),
                },
            ] {
                let proposal = native_axis_domain_proposal(
                    &updated,
                    &mut pan_cache,
                    &NativeAxisDomainProposalRequest::Reset {
                        target: Some(invalid),
                        x: 330.0,
                        y: 170.0,
                        mode: Some("xy".into()),
                    },
                );
                assert!(!proposal.active);
            }
        }
    }
}

#[test]
fn native_axis_feedback_owns_existing_baselines_and_tick_geometry() {
    let mut input = native_render_input();
    input.theme.axis_line.color = Some([0.2, 0.3, 0.4, 0.35]);
    input.theme.axis_line.tick_length = Some(4.0);
    input.theme.axis_line.vertical = Some(true);
    input.theme.axis_line.hover_color = Some([0.2, 0.3, 0.4, 0.7]);
    input.theme.axis_line.active_color = Some([0.2, 0.3, 0.4, 1.0]);
    let store = native_render_data_store();
    for dpr in [1.0, 2.0] {
        let metrics = RenderMetrics::new((800.0 * dpr) as u32, (400.0 * dpr) as u32, dpr);
        let layout = prepare_native_layout(&input, &store).unwrap();
        let scene = native_prepared_scene(&layout, &store, metrics).unwrap();
        assert_eq!(scene.axis_ranges.len(), layout.scales.len());
        for axis in &scene.axis_ranges {
            let scale = layout
                .scales
                .iter()
                .find(|scale| scale.axis_id == axis.axis_id && scale.pane_id == axis.pane_id)
                .unwrap();
            let ticks = native_axis_ticks(&layout, &axis.pane_id, &axis.axis_id, None);
            // Exactly one baseline and one line per tick; feedback adds no geometry.
            assert_eq!(axis.vertices.len(), (ticks.ticks.len() + 1) * 6);
            let normal = axis.navigation_color(None);
            for (state, expected) in [
                (geometry::AxisNavigationPhase::Hover, [0.2, 0.3, 0.4, 0.7]),
                (geometry::AxisNavigationPhase::Active, [0.2, 0.3, 0.4, 1.0]),
            ] {
                let navigation = geometry::AxisNavigation {
                    pane_id: axis.pane_id.clone(),
                    axis_id: axis.axis_id.clone(),
                    state,
                };
                assert_eq!(axis.navigation_color(Some(&navigation)), expected);
                let peer = geometry::AxisNavigation {
                    pane_id: "another-pane".into(),
                    ..navigation
                };
                assert_eq!(axis.navigation_color(Some(&peer)), normal);
            }
            assert!(
                scene.solid_vertices[axis.vertices.clone()]
                    .iter()
                    .all(|vertex| vertex.color == normal)
            );
            assert!(scale.range[0].is_finite());
        }
    }
}

#[test]
fn native_pinch_preserves_the_moving_anchor_and_original_basis_across_scales() {
    for kind in [
        NativeScaleType::Linear,
        NativeScaleType::Log,
        NativeScaleType::Symlog,
    ] {
        for reverse in [false, true] {
            let mut input = native_render_input();
            input.axes[1].scale.kind = kind;
            input.axes[1].scale.reverse = reverse;
            set_fixed_axis_domain(&mut input, "temperatureAxis", [10.0, 100.0]);
            let store = native_render_data_store();
            let layout = prepare_native_layout(&input, &store).unwrap();
            let mut cache = None;
            let request = |x, y, scale| NativeAxisDomainProposalRequest::Pinch {
                interaction_id: NativeInteractionId::Number(821.0),
                target: None,
                start_x: 330.0,
                start_y: 170.0,
                x,
                y,
                scale,
                mode: Some("xy".into()),
            };
            let moved =
                native_axis_domain_proposal(&layout, &mut cache, &request(360.0, 190.0, 0.5));
            assert!(moved.active);
            assert_eq!(moved.axes.len(), 2);
            for changed in &moved.axes {
                let original = native_axis_domain_proposal_targets(&layout, "main", "xy", None)
                    .into_iter()
                    .find(|axis| axis.axis_id == changed.axis_id)
                    .unwrap();
                let mut zoomed = original.clone();
                zoomed.domain = fixed_proposal_domain(changed);
                assert_close(
                    native_axis_anchor(&zoomed, 360.0, 190.0),
                    native_axis_anchor(&original, 330.0, 170.0),
                );
                let span = |axis: &NativeAxisDomainProposalTarget| {
                    native_scale_transform(axis.scale, axis.domain[1])
                        - native_scale_transform(axis.scale, axis.domain[0])
                };
                assert_close(span(&zoomed), span(&original) * 0.5);
                set_fixed_axis_domain(&mut input, &changed.axis_id, zoomed.domain);
            }
            let updated = prepare_native_layout(&input, &store).unwrap();
            let returned =
                native_axis_domain_proposal(&updated, &mut cache, &request(330.0, 170.0, 1.0));
            for restored in &returned.axes {
                let original = layout
                    .scales
                    .iter()
                    .find(|axis| axis.axis_id == restored.axis_id)
                    .unwrap();
                let domain = fixed_proposal_domain(restored);
                assert_close(domain[0], original.domain[0]);
                assert_close(domain[1], original.domain[1]);
            }
            for scale in [0.0, -1.0, f64::NAN, f64::INFINITY] {
                assert!(
                    !native_axis_domain_proposal(
                        &layout,
                        &mut cache,
                        &request(330.0, 170.0, scale)
                    )
                    .active
                );
            }
        }
    }
}

fn mixed_pan_layout() -> (NativePreparedLayout, DataStore) {
    let store = native_render_data_store();
    let mut layout = prepare_native_layout(&native_render_input(), &store).unwrap();
    Arc::make_mut(&mut layout.series)[0].mark = MarkKind::Area;
    let mut pane = layout.panes[0].clone();
    pane.pane_id = "deviation".into();
    pane.rect[1] += 280.0;
    layout.panes.push(pane);
    let mut x = layout.scales[0].clone();
    x.pane_id = "deviation".into();
    let mut y = layout.scales[1].clone();
    y.pane_id = "deviation".into();
    y.axis_id = "deviationAxis".into();
    y.range = y.range.map(|v| v + 280.0);
    let mut line = layout.series[0].clone();
    line.series_id = "deviation".into();
    line.pane_id = "deviation".into();
    line.y_axis_id = "deviationAxis".into();
    line.x_scale_index = layout.scales.len();
    line.y_scale_index = layout.scales.len() + 1;
    line.mark = MarkKind::Line;
    line.show_markers = true;
    Arc::make_mut(&mut layout.series).push(line);
    layout.scales.extend([x, y]);
    (layout, store)
}

#[test]
fn same_pane_independent_value_axes_keep_resident_preview_groups() {
    let (mut layout, store) = mixed_pan_layout();
    layout.panes.truncate(1);
    let pane = layout.panes[0].pane_id.clone();
    layout.scales[3].pane_id = pane.clone();
    layout.scales[3].range = layout.scales[1].range;
    layout.scales.remove(2);
    let series = Arc::make_mut(&mut layout.series);
    series[1].pane_id = pane;
    series[1].x_scale_index = 0;
    series[1].y_scale_index = 2;
    let basis = layout.scales.clone();
    let domain = basis[1].domain;
    for scale in [1.0, 2.0, 0.5] {
        let span = domain[1] - domain[0];
        let domains = HashMap::from([(
            "temperatureAxis".into(),
            [
                domain[0] + span * 0.1,
                domain[0] + span * (0.1 + 1.0 / scale),
            ],
        )]);
        let previews = native_pane_axis_previews(&layout, &basis, &domains)
            .expect("independent Y axes must not fall back to synchronous scene construction");
        assert_eq!(previews.len(), 2);
        assert_eq!(previews[0].scale, [1.0, scale as f32]);
        assert_eq!(previews[1].scale, [1.0, 1.0]);
        assert_eq!(previews[1].translate_pixels, [0.0, 0.0]);
    }
    for density in [1.0, 2.0] {
        let scene =
            native_prepared_scene(&layout, &store, RenderMetrics::new(800, 700, density)).unwrap();
        assert!(scene.resident_full_coverage);
        assert_eq!(scene.draw_groups.len(), 2);
        assert_eq!(scene.draw_groups[0].pane_id, scene.draw_groups[1].pane_id);
        assert!(!scene.draw_groups[0].grid_solid.is_empty());
        assert!(scene.draw_groups[1].grid_solid.is_empty());
        assert!(scene.draw_groups[0].overlay_solid.is_empty());
        assert!(!scene.draw_groups[1].overlay_solid.is_empty());
        assert_eq!(
            scene.draw_groups[0].line_draws.end,
            scene.draw_groups[1].line_draws.start
        );
        let mut overlays = native_empty_prepared_scene(RenderMetrics::new(800, 700, density));
        overlays.draw_groups = scene.draw_groups.clone();
        native_refresh_preview_overlays(
            &layout,
            RenderMetrics::new(800, 700, density),
            None,
            &mut overlays,
        );
        assert!(overlays.draw_groups[1].grid_solid.is_empty());
        assert!(overlays.draw_groups[0].overlay_solid.is_empty());
    }
}

#[test]
fn pane_axes_translates_shared_time_and_independent_values_from_resident_basis() {
    let (layout, _) = mixed_pan_layout();
    let basis = layout.scales.clone();
    let shift = |scale: &NativePreparedScale, fraction: f64| {
        scale
            .domain
            .map(|v| v + (scale.domain[1] - scale.domain[0]) * fraction)
    };
    let domains = HashMap::from([
        ("timeAxis".into(), shift(&basis[0], 0.25)),
        ("temperatureAxis".into(), shift(&basis[1], 0.1)),
        ("deviationAxis".into(), shift(&basis[3], -0.2)),
    ]);
    let previews = native_pane_axis_previews(&layout, &basis, &domains).unwrap();
    assert_eq!(previews.len(), 2);
    assert_eq!(
        previews[0].translate_pixels[0],
        previews[1].translate_pixels[0]
    );
    assert_ne!(
        previews[0].translate_pixels[1],
        previews[1].translate_pixels[1]
    );
    let mut committed = layout.clone();
    for scale in &mut committed.scales {
        scale.domain = domains[&scale.axis_id];
    }
    assert!(native_full_scene_reusable(&layout, &committed));
    let after_commit = native_pane_axis_previews(&committed, &basis, &HashMap::new()).unwrap();
    for (before, after) in previews.iter().zip(after_commit) {
        assert_eq!(before.translate_pixels, after.translate_pixels);
    }
    // Full area boundaries retain a vertical error bound under horizontal zoom.
    let mut zoom = domains.clone();
    let time = zoom.get_mut("timeAxis").unwrap();
    time[1] = time[0] + (basis[0].domain[1] - basis[0].domain[0]) * 0.5;
    let time = *time;
    let zoomed = native_pane_axis_previews(&layout, &basis, &zoom).unwrap();
    assert_eq!(zoomed[0].scale, [2.0, 1.0]);
    assert_eq!(zoomed[1].scale, [2.0, 1.0]);
    committed.scales[0].domain = time;
    committed.scales[2].domain = time;
    assert!(native_full_scene_reusable(&layout, &committed));
    let value = domains["temperatureAxis"];
    let value = [value[0], value[0] + (value[1] - value[0]) * 0.5];
    zoom.insert("temperatureAxis".into(), value);
    let zoomed = native_pane_axis_previews(&layout, &basis, &zoom).unwrap();
    assert_eq!(zoomed[0].scale, [2.0, 2.0]);
    assert_eq!(zoomed[1].scale, [2.0, 1.0]);
    committed.scales[1].domain = value;
    assert!(native_full_scene_source_unchanged(&layout, &committed));
    assert!(!native_full_scene_reusable(&layout, &committed));
}

#[test]
fn full_extent_pan_retains_fills_markers_and_offscreen_geometry() {
    let (mut layout, store) = mixed_pan_layout();
    for scale in &mut layout.scales {
        let mid = (scale.domain[0] + scale.domain[1]) * 0.5;
        let span = (scale.domain[1] - scale.domain[0]) * 0.25;
        scale.domain = [mid - span, mid + span];
    }
    for density in [1.0, 2.0, 3.0] {
        let metrics =
            RenderMetrics::new((800.0 * density) as u32, (700.0 * density) as u32, density);
        let scene = native_prepared_scene(&layout, &store, metrics).unwrap();
        assert!(scene.resident_full_coverage);
        assert!(!scene.draw_groups[0].fill.is_empty());
        assert_eq!(all_markers(&scene).len(), 3);
        assert_eq!(scene.draw_groups.len(), 2);
        assert!(all_markers(&scene).iter().any(|m| m.center[0] < -0.5));
    }
    let mut changed = layout.clone();
    Arc::make_mut(&mut changed.series)[0].baseline_field = Some("other".into());
    assert!(!native_full_scene_reusable(&layout, &changed));
    let mut changed = layout.clone();
    Arc::make_mut(&mut changed.series)[1].show_markers = false;
    assert!(!native_full_scene_reusable(&layout, &changed));
    let mut changed = layout.clone();
    Arc::make_mut(&mut changed.series)[0].y_revision += 1;
    assert!(!native_full_scene_reusable(&layout, &changed));
}

#[test]
fn a_fading_area_keeps_its_geometry() {
    let (mut layout, _) = mixed_pan_layout();
    Arc::make_mut(&mut layout.series)[0].area_gradient = Some([1.0, 0.0]);
    let builder = NativeSceneBuilder::new(&layout, RenderMetrics::new(800, 700, 1.0));
    assert!(builder.full_coverage);
    assert!(native_full_scene_reusable(&layout, &layout));
}

#[test]
fn full_extent_preflight_bounds_area_and_marker_allocations_before_building() {
    let (mut layout, _) = mixed_pan_layout();
    for mark in [MarkKind::Area, MarkKind::Scatter, MarkKind::Line] {
        let series = Arc::make_mut(&mut layout.series);
        series[0].mark = mark;
        series[0].show_markers = mark == MarkKind::Line;
        // Metadata is enough to reject the plan; no source/geometry allocation.
        series[0].length = if mark == MarkKind::Area {
            10_000_000
        } else {
            40_000_000
        };
        let builder = NativeSceneBuilder::new(&layout, RenderMetrics::new(800, 700, 1.0));
        // Of so many points only those stay that show.
        assert_eq!(builder.full_coverage, mark != MarkKind::Area, "{mark:?}");
        assert!(builder.scene.solid_vertices.is_empty());
        assert!(all_markers(&builder.scene).is_empty());
        assert!(builder.scene.resident_points.is_empty());
    }
    let series = Arc::make_mut(&mut layout.series);
    series[0].mark = MarkKind::Area;
    series[0].show_markers = false;
    series[0].length = 263_520;
    assert!(NativeSceneBuilder::new(&layout, RenderMetrics::new(800, 700, 1.0)).full_coverage);
    Arc::make_mut(&mut layout.series)[0].length = usize::MAX;
    assert!(!NativeSceneBuilder::new(&layout, RenderMetrics::new(800, 700, 1.0)).full_coverage);
}

#[test]
fn full_area_zoom_keeps_baseline_gaps_and_rejects_changed_baseline_source() {
    let mut input = native_render_input();
    let length = 4097;
    input.data.row_count = length;
    for field in &mut input.data.fields {
        field.length = length;
    }
    let mut field = input.data.fields[1].clone();
    field.field_id = "baseline".into();
    input.data.fields.push(field);
    input.series[0].length = length;
    input.series[0].mark = MarkKind::Area;
    input.series[0].baseline_field = Some("baseline".into());
    set_fixed_axis_domain(&mut input, "timeAxis", [0.0, (length - 1) as f64]);
    set_fixed_axis_domain(&mut input, "temperatureAxis", [-10.0, 20.0]);
    let mut store = DataStore::default();
    store
        .register_range("time".into(), 0.0, 1.0, length)
        .unwrap();
    store
        .register_numeric(
            "temperature".into(),
            (0..length)
                .map(|i| 10.0 + (i as f64 * 0.01).sin())
                .collect(),
        )
        .unwrap();
    let baseline: Vec<_> = (0..length)
        .map(|i| {
            if i == 2048 {
                f64::NAN
            } else {
                (i as f64 * 0.013).cos()
            }
        })
        .collect();
    store.register_numeric("baseline".into(), baseline).unwrap();
    let layout = prepare_native_layout(&input, &store).unwrap();
    for density in [1.0, 2.0, 3.0] {
        let metrics =
            RenderMetrics::new((800.0 * density) as u32, (400.0 * density) as u32, density);
        let scene = native_prepared_scene(&layout, &store, metrics).unwrap();
        assert!(scene.resident_full_coverage);
        let group = &scene.draw_groups[0];
        let gap_x = interpolate_scale_position(2048.0, &layout.scales[0]) as f32;
        for triangle in scene.solid_vertices[group.data_solid.clone()]
            .as_chunks::<3>()
            .0
        {
            let xs: Vec<_> = triangle
                .iter()
                .map(|v| (v.position[0] + 1.0) * metrics.width as f32 * 0.5 / density)
                .collect();
            assert!(
                !(xs.iter().any(|x| *x < gap_x - 0.01) && xs.iter().any(|x| *x > gap_x + 0.01)),
                "filled a missing baseline"
            );
        }
    }
    let mut zoom = layout.clone();
    zoom.scales[0].domain = [2000.0, 2100.0];
    assert!(native_full_scene_reusable(&layout, &zoom));
    store
        .register_numeric("baseline".into(), vec![0.0; length])
        .unwrap();
    let changed = prepare_native_layout_with_previous(&input, &store, Some(&layout)).unwrap();
    assert!(!native_full_scene_source_unchanged(&layout, &changed));
}

#[test]
fn native_affine_precision_rebases_deep_zoom_and_large_pan() {
    let mut input = native_render_input();
    set_fixed_axis_domain(&mut input, "timeAxis", [0.0, 263_520.0]);
    let store = native_render_data_store();
    let layout = prepare_native_layout(&input, &store).unwrap();
    for density in [1.0, 2.0, 3.0] {
        let metrics =
            RenderMetrics::new((800.0 * density) as u32, (400.0 * density) as u32, density);
        let check = |domain| {
            native_axis_preview_precision_reusable(
                &layout,
                &layout.scales,
                &HashMap::from([("timeAxis".to_string(), domain)]),
                metrics,
                metrics,
            )
        };
        assert!(check([0.0, 263_520.0]));
        assert!(check([100_000.0, 200_000.0]));
        assert!(!check([190_000.0, 190_001.0]));
        assert!(!check([1e12, 1e12 + 263_520.0]));
        let mut rebased = layout.clone();
        for axis in &mut rebased.scales {
            if axis.axis_id == "timeAxis" {
                axis.domain = [190_000.0, 190_001.0];
            }
        }
        assert!(native_axis_preview_precision_reusable(
            &rebased,
            &rebased.scales,
            &HashMap::new(),
            metrics,
            metrics
        ));
    }
}

#[test]
fn native_intervals_render_pick_overlaps_and_keep_source_boundaries_through_zoom() {
    let mut input = native_render_input();
    let mut store = native_render_data_store();
    store
        .register_numeric("temperature".into(), vec![10.0, 10.0, 20.0])
        .unwrap();
    for (name, values) in [
        ("finish", vec![4.0, 1.5, 2.5]),
        ("colors", vec![0.0, 1.0, 0.0]),
    ] {
        store.register_numeric(name.into(), values).unwrap();
        input.data.fields.push(NativeRenderDataField {
            field_id: name.into(),
            kind: "numeric".into(),
            length: 3,
            start: None,
            step: None,
        });
    }
    input.series[0].mark = MarkKind::Interval;
    input.series[0].options = Some(NativeMarkOptions {
        x2: Some("finish".into()),
        color_field: Some("colors".into()),
        colors: vec![[1.0, 0.0, 0.0, 1.0], [0.0, 1.0, 0.0, 1.0]],
        ..Default::default()
    });
    set_fixed_axis_domain(&mut input, "timeAxis", [0.0, 4.0]);
    set_fixed_axis_domain(&mut input, "temperatureAxis", [0.0, 30.0]);
    let layout = prepare_native_layout(&input, &store).unwrap();
    let scene = native_prepared_scene(&layout, &store, RenderMetrics::new(800, 400, 1.0)).unwrap();
    assert!(!scene.solid_vertices.is_empty());
    let series = &layout.series[0];
    let x = interpolate_scale_position(3.0, &layout.scales[series.x_scale_index]);
    let y = interpolate_scale_position(10.0, &layout.scales[series.y_scale_index]);
    let pick = native_pick(
        &layout,
        &store,
        x,
        y,
        NativePickOptions {
            mode: "nearest".into(),
            scope: "pane".into(),
            tolerance_px: Some(0.0),
        },
    );
    assert!(pick.active);
    assert_eq!(pick.items[0].index, 0);
    assert_eq!(pick.items[0].values.as_ref().unwrap().start, Some(0.0));
    assert_eq!(pick.items[0].values.as_ref().unwrap().end, Some(4.0));
    assert_eq!(pick.items[0].provenance.source_indices, vec![0]);
    assert_eq!(pick.items[0].color, Some([1.0, 0.0, 0.0, 1.0]));
    for (at, expected) in [(1.25, 1), (1.5, 0)] {
        let overlap = native_pick(
            &layout,
            &store,
            interpolate_scale_position(at, &layout.scales[series.x_scale_index]),
            y,
            NativePickOptions {
                mode: "nearest".into(),
                scope: "pane".into(),
                tolerance_px: Some(0.0),
            },
        );
        assert!(overlap.active);
        // The later painted rectangle wins, and its original end is exclusive.
        assert_eq!(overlap.items[0].index, expected);
    }
    set_fixed_axis_domain(&mut input, "timeAxis", [2.5, 3.5]);
    let zoomed = prepare_native_layout_with_previous(&input, &store, Some(&layout)).unwrap();
    assert!(Arc::ptr_eq(
        layout.mark_data.as_ref().unwrap(),
        zoomed.mark_data.as_ref().unwrap()
    ));
    assert!(
        !native_prepared_scene(&zoomed, &store, RenderMetrics::new(800, 400, 1.0))
            .unwrap()
            .fills
            .is_empty()
    );
    let point = native_series_point(&zoomed, &store, &zoomed.series[0], 0).unwrap();
    assert_eq!(point.item.values.unwrap().end, Some(4.0));
    let cursor = native_navigate_visible_point(
        &zoomed,
        &store,
        &zoomed.panes[0],
        &zoomed.series[0],
        None,
        true,
    )
    .unwrap();
    assert_eq!(cursor.item.index, 0);
    assert_eq!(cursor.item.values.unwrap().end, Some(4.0));
    assert!(rect_contains_point(
        zoomed.panes[0].rect,
        cursor.canvas_x,
        cursor.canvas_y
    ));
    store
        .register_numeric("finish".into(), vec![0.5, 1.5, 2.5])
        .unwrap();
    let updated = prepare_native_layout_with_previous(&input, &store, Some(&zoomed)).unwrap();
    assert!(!Arc::ptr_eq(
        zoomed.mark_data.as_ref().unwrap(),
        updated.mark_data.as_ref().unwrap()
    ));
    store
        .register_numeric("finish".into(), vec![-1.0, 1.5, 2.5])
        .unwrap();
    assert!(prepare_native_layout(&input, &store).is_err());
}

#[test]
fn native_navigation_data_bounds_cap_zoom_and_preserve_pan_span() {
    let mut input = native_render_input();
    for axis in &mut input.axes {
        axis.constrain_to_data = true;
    }
    let store = native_render_data_store();
    let mut layout = prepare_native_layout(&input, &store).unwrap();
    let basis = layout
        .scales
        .iter()
        .map(|axis| (axis.axis_id.clone(), axis.domain))
        .collect();
    let mut cache = None;
    let out = native_axis_domain_proposal(
        &layout,
        &mut cache,
        &NativeAxisDomainProposalRequest::Wheel {
            target: None,
            basis,
            x: 330.0,
            y: 170.0,
            delta_y: 2000.0,
            delta_mode: Some(0.0),
            mode: Some("xy".into()),
        },
    );
    for axis in &out.axes {
        assert_eq!(
            fixed_proposal_domain(axis),
            layout.resolved_axis_domains[&axis.axis_id]
                .data_domain
                .unwrap()
        );
    }
    let zoom = native_axis_domain_proposal(
        &layout,
        &mut cache,
        &NativeAxisDomainProposalRequest::Wheel {
            target: None,
            basis: layout
                .scales
                .iter()
                .map(|axis| (axis.axis_id.clone(), axis.domain))
                .collect(),
            x: 330.0,
            y: 170.0,
            delta_y: -1000.0,
            delta_mode: Some(0.0),
            mode: Some("xy".into()),
        },
    );
    for axis in &zoom.axes {
        let next = fixed_proposal_domain(axis);
        layout
            .scales
            .iter_mut()
            .find(|scale| scale.axis_id == axis.axis_id)
            .unwrap()
            .domain = next;
    }
    for movement in [-10000.0, 10000.0] {
        let pan = native_axis_domain_proposal(
            &layout,
            &mut None,
            &NativeAxisDomainProposalRequest::Pan {
                target: None,
                interaction_id: None,
                start_x: 330.0,
                start_y: 170.0,
                x: 330.0 + movement,
                y: 170.0 + movement,
                mode: Some("xy".into()),
            },
        );
        for axis in &pan.axes {
            let domain = fixed_proposal_domain(axis);
            let bounds = layout.resolved_axis_domains[&axis.axis_id]
                .data_domain
                .unwrap();
            let old = fixed_proposal_domain(
                zoom.axes
                    .iter()
                    .find(|old| old.axis_id == axis.axis_id)
                    .unwrap(),
            );
            assert!(domain[0] >= bounds[0] && domain[1] <= bounds[1]);
            assert_close(domain[1] - domain[0], old[1] - old[0]);
        }
    }
    let pinch = native_axis_domain_proposal(
        &layout,
        &mut None,
        &NativeAxisDomainProposalRequest::Pinch {
            target: None,
            interaction_id: NativeInteractionId::String("bounds".into()),
            start_x: 330.0,
            start_y: 170.0,
            x: 330.0,
            y: 170.0,
            scale: 100.0,
            mode: Some("xy".into()),
        },
    );
    for axis in &pinch.axes {
        assert_eq!(
            fixed_proposal_domain(axis),
            layout.resolved_axis_domains[&axis.axis_id]
                .data_domain
                .unwrap()
        );
    }
}

#[test]
fn native_navigation_data_bounds_keep_empty_categories_and_reversed_axes() {
    let mut input = native_render_input();
    input.series.clear();
    input.data.fields.clear();
    input.data.row_count = 0;
    input.axes[1].kind = AxisKind::Category;
    input.axes[1].category_count = Some(3);
    input.axes[1].constrain_to_data = true;
    input.axes[1].scale.reverse = true;
    input
        .axis_domains
        .get_mut("temperatureAxis")
        .unwrap()
        .domain = [-0.5, 2.5];
    let layout = prepare_native_layout(&input, &DataStore::default()).unwrap();
    let result = native_axis_domain_proposal(
        &layout,
        &mut None,
        &NativeAxisDomainProposalRequest::Wheel {
            target: None,
            basis: layout
                .scales
                .iter()
                .map(|axis| (axis.axis_id.clone(), axis.domain))
                .collect(),
            x: 330.0,
            y: 170.0,
            delta_y: 2000.0,
            delta_mode: Some(0.0),
            mode: Some("y".into()),
        },
    );
    assert_eq!(fixed_proposal_domain(&result.axes[0]), [-0.5, 2.5]);
}

#[test]
fn unsorted_scatter_retains_every_source_marker_for_xy_pan_and_zoom() {
    let length = 7;
    let mut input = native_render_input();
    input.data.row_count = length;
    for field in &mut input.data.fields {
        field.length = length;
    }
    input.series[0].mark = MarkKind::Scatter;
    input.series[0].length = length;
    input.series[0].marker.radius = Some(1.5);
    set_fixed_axis_domain(&mut input, "timeAxis", [30.0, 60.0]);
    set_fixed_axis_domain(&mut input, "temperatureAxis", [0.0, 1.0]);
    let mut store = DataStore::default();
    store
        .register_numeric(
            "time".into(),
            vec![0.0, 100.0, 40.0, 40.0, f64::NAN, 20.0, 75.0],
        )
        .unwrap();
    store
        .register_numeric("temperature".into(), vec![0.5; length])
        .unwrap();
    let layout = prepare_native_layout(&input, &store).unwrap();
    assert_eq!(layout.series[0].x_direction, None);
    let domains = HashMap::from([
        ("timeAxis".into(), [80.0, 120.0]),
        ("temperatureAxis".into(), [0.4, 0.6]),
    ]);
    let moved = native_layout_with_preview_domains(&layout, Some(&domains));
    assert!(native_full_scene_reusable(&layout, &moved));
    for density in [1.0, 2.0, 3.0] {
        let metrics =
            RenderMetrics::new((800.0 * density) as u32, (400.0 * density) as u32, density);
        let scene = native_prepared_scene(&layout, &store, metrics).unwrap();
        assert!(scene.resident_full_coverage);
        assert!(!scene.layer_ranges[0].marker_monotonic);
        assert_eq!(
            all_markers(&scene).len(),
            6,
            "Keep coincident points and offscreen sources; skip only missing pairs"
        );
        assert_eq!(all_markers(&scene)[2].center, all_markers(&scene)[3].center);
        assert!(
            all_markers(&scene)
                .iter()
                .all(|marker| marker.radius == 1.5 * density)
        );
        assert!(native_axis_preview_precision_reusable(
            &moved,
            &layout.scales,
            &HashMap::new(),
            metrics,
            metrics
        ));
    }
    let x = interpolate_scale_position(100.0, &moved.scales[0]);
    let y = interpolate_scale_position(0.5, &moved.scales[1]);
    let picked = native_pick(
        &moved,
        &store,
        x,
        y,
        NativePickOptions {
            mode: "nearest".into(),
            scope: "pane".into(),
            tolerance_px: Some(0.01),
        },
    );
    assert!(picked.active);
    assert_eq!(picked.items[0].index, 1);
    let mut changed = moved.into_owned();
    Arc::make_mut(&mut changed.series)[0].marker_radius = 4.0;
    assert!(!native_full_scene_reusable(&layout, &changed));
}

#[test]
fn scatter_y_zoom_reuses_geometry_without_relaxing_line_refinement_in_other_panes() {
    let (mut layout, _) = mixed_pan_layout();
    Arc::make_mut(&mut layout.series)[0].mark = MarkKind::Scatter;
    let mut domains = HashMap::from([("temperatureAxis".into(), [0.4, 0.6])]);
    assert!(native_axis_preview_geometry_reusable(
        &layout,
        &layout.scales,
        &domains
    ));
    let moved = native_layout_with_preview_domains(&layout, Some(&domains));
    assert!(native_full_scene_reusable(&layout, &moved));
    let scale = &layout.scales[3];
    domains.insert(
        "deviationAxis".into(),
        [scale.domain[0], (scale.domain[0] + scale.domain[1]) * 0.5],
    );
    assert!(!native_axis_preview_geometry_reusable(
        &layout,
        &layout.scales,
        &domains
    ));
    let moved = native_layout_with_preview_domains(&layout, Some(&domains));
    assert!(!native_full_scene_reusable(&layout, &moved));
}

#[test]
fn deep_scatter_rebases_from_indexed_original_pairs_with_exact_gaps_and_order() {
    let length = 16_384;
    let mut input = native_render_input();
    input.data.row_count = length;
    for field in &mut input.data.fields {
        field.length = length;
    }
    input.series[0].length = length;
    input.series[0].mark = MarkKind::Scatter;
    let mut store = DataStore::default();
    store
        .register_numeric(
            "time".into(),
            (0..length).map(|i| (i % 4096) as f64).collect(),
        )
        .unwrap();
    let mut y = vec![0.5; length];
    y[5096] = f64::NAN;
    y[13288] = 0.6;
    store.register_numeric("temperature".into(), y).unwrap();
    set_fixed_axis_domain(&mut input, "timeAxis", [1000.0 - 1e-6, 1000.0 + 1e-6]);
    set_fixed_axis_domain(&mut input, "temperatureAxis", [0.0, 1.0]);
    let layout = prepare_native_layout(&input, &store).unwrap();
    assert_eq!(layout.series[0].x_direction, None);
    let [x, y] = [0, 1].map(|axis: usize| layout.scales[axis].domain);
    let ranges = native_marker_index_ranges(&layout, &store, &layout.series[0], x, y).unwrap();
    assert!(ranges.iter().map(|range| range.len()).sum::<usize>() <= 4 * 64);
    for density in [1.0, 2.0, 3.0] {
        let metrics =
            RenderMetrics::new((800.0 * density) as u32, (400.0 * density) as u32, density);
        let builder = NativeSceneBuilder::new(&layout, metrics);
        assert!(
            !builder.full_coverage,
            "Deep scatter must not build the entire source extent"
        );
        let scene = native_prepared_scene(&layout, &store, metrics).unwrap();
        assert!(!scene.resident_full_coverage);
        assert_eq!(scene.raw_points, length);
        assert_eq!(all_markers(&scene).len(), 3);
        assert_eq!(all_markers(&scene)[0].center, all_markers(&scene)[1].center);
        let points =
            native_series_pixel_points(&layout, &store, &layout.series[0], f64::from(density), 0)
                .unwrap();
        for (point, index) in points.iter().zip([1000, 9192, 13288]) {
            let original = native_series_coordinate_from_access(
                &native_series_coordinate_access(&layout, &store, &layout.series[0]).unwrap(),
                index,
            )
            .unwrap();
            assert_eq!(
                point.pixel,
                [
                    (original.canvas_x * f64::from(density)) as f32,
                    (original.canvas_y * f64::from(density)) as f32
                ]
            );
        }
    }
    assert_eq!(store.columns["time"].length(), length);
    let x = interpolate_scale_position(1000.0, &layout.scales[0]);
    let y = interpolate_scale_position(0.5, &layout.scales[1]);
    let pick = native_pick(
        &layout,
        &store,
        x,
        y,
        NativePickOptions {
            mode: "nearest".into(),
            scope: "pane".into(),
            tolerance_px: Some(0.01),
        },
    );
    assert!(pick.active);
    assert_eq!(pick.items[0].index, 1000);
}

#[test]
fn indexed_scatter_keeps_offscreen_marker_footprints_and_clamped_sources() {
    let mut input = native_render_input();
    input.series[0].mark = MarkKind::Scatter;
    set_fixed_axis_domain(&mut input, "timeAxis", [0.0, 1.0]);
    set_fixed_axis_domain(&mut input, "temperatureAxis", [0.0, 1.0]);
    let mut store = DataStore::default();
    store
        .register_numeric("time".into(), vec![-0.001, 2.0, 0.5])
        .unwrap();
    store
        .register_numeric("temperature".into(), vec![0.5, 2.0, 0.5])
        .unwrap();
    let layout = prepare_native_layout(&input, &store).unwrap();
    let points = native_series_pixel_points(&layout, &store, &layout.series[0], 1.0, 0).unwrap();
    assert_eq!(points.len(), 2);
    assert!(points[0].pixel[0] < layout.panes[0].rect[0] as f32);
    for axis in &mut input.axes {
        axis.scale.clamp = true;
    }
    let layout = prepare_native_layout(&input, &store).unwrap();
    let points = native_series_pixel_points(&layout, &store, &layout.series[0], 1.0, 0).unwrap();
    assert_eq!(
        points.len(),
        3,
        "Clamped source positions are visible at the axis edges"
    );
}

#[test]
fn full_scatter_reset_yields_within_a_series_and_preserves_every_original_marker() {
    let length = 33_001;
    let mut input = native_render_input();
    input.data.row_count = length;
    for field in &mut input.data.fields {
        field.length = length;
    }
    input.series[0].length = length;
    input.series[0].mark = MarkKind::Scatter;
    let mut store = DataStore::default();
    store
        .register_numeric(
            "time".into(),
            (0..length).map(|i| (i % 123) as f64).collect(),
        )
        .unwrap();
    let mut values = vec![0.5; length];
    values[8192] = f64::NAN;
    store
        .register_numeric("temperature".into(), values)
        .unwrap();
    set_fixed_axis_domain(&mut input, "timeAxis", [0.0, 123.0]);
    set_fixed_axis_domain(&mut input, "temperatureAxis", [0.0, 1.0]);
    let layout = prepare_native_layout(&input, &store).unwrap();
    let metrics = RenderMetrics::new(800, 400, 1.0);
    let expected = native_series_pixel_points(&layout, &store, &layout.series[0], 1.0, 0).unwrap();
    let mut builder = NativeSceneBuilder::new(&layout, metrics);
    assert!(builder.full_coverage);
    let mut steps = 0;
    loop {
        let before = all_markers(&builder.scene).len();
        let complete = builder.step(&layout, &store).unwrap();
        assert!(all_markers(&builder.scene).len() - before <= 8192);
        steps += 1;
        if complete {
            break;
        }
    }
    assert!(
        steps > 4,
        "A single large series must yield before completion"
    );
    assert_eq!(builder.scene.raw_points, length);
    assert_eq!(all_markers(&builder.scene).len(), length - 1);
    for (actual, expected) in all_markers(&builder.scene).iter().zip(expected) {
        assert_eq!(actual.center, native_pixel_to_clip(expected.pixel, metrics));
    }
}

#[test]
fn deep_scatter_pointer_candidates_preserve_marker_footprints_and_exact_distance() {
    for domain in [[0.0, 100.0], [1000.0 - 1e-6, 1000.0 + 1e-6]] {
        for shape in [
            MarkerShape::Circle,
            MarkerShape::Square,
            MarkerShape::Diamond,
        ] {
            let mut input = native_render_input();
            input.series[0].mark = MarkKind::Scatter;
            input.series[0].marker.radius = Some(4.0);
            input.series[0].marker.shape = Some(shape);
            set_fixed_axis_domain(&mut input, "timeAxis", domain);
            set_fixed_axis_domain(&mut input, "temperatureAxis", [0.0, 1.0]);
            let store = native_render_data_store();
            let layout = prepare_native_layout(&input, &store).unwrap();
            let pointer_x = (layout.scales[0].range[0] + layout.scales[0].range[1]) * 0.5;
            let pointer_y = interpolate_scale_position(0.5, &layout.scales[1]);
            let x = inverse_interpolate_scale_position(pointer_x + 3.0, &layout.scales[0]);
            for values in [vec![domain[0], x, domain[1]], vec![domain[1], x, domain[0]]] {
                let mut store = DataStore::default();
                store.register_numeric("time".into(), values).unwrap();
                store
                    .register_numeric("temperature".into(), vec![0.0, 0.5, 1.0])
                    .unwrap();
                let layout = prepare_native_layout(&input, &store).unwrap();
                let indexed = native_pick_nearest_series_candidate_accelerated(
                    &layout,
                    &store,
                    &layout.series[0],
                    pointer_x,
                    pointer_y,
                    1.0,
                )
                .unwrap();
                let original =
                    native_series_coordinate(&layout, &store, &layout.series[0], 1).unwrap();
                assert_eq!(indexed.item.index, 1);
                assert_eq!(indexed.item.x, x);
                assert_eq!(
                    indexed.item.distance_px,
                    native_mark_distance_px(
                        &layout,
                        &store,
                        &layout.series[0],
                        1,
                        original.canvas_x,
                        original.canvas_y,
                        pointer_x,
                        pointer_y,
                    )
                );
            }
        }
    }
}

#[test]
fn shared_time_zoom_reuses_symlog_geometry() {
    let (mut layout, store) = mixed_pan_layout();
    for axis in layout
        .scales
        .iter_mut()
        .filter(|axis| axis.dimension == "y")
    {
        axis.scale.kind = NativeScaleType::Symlog;
        axis.scale.constant = 0.1;
        axis.domain = [-100.0, 100.0];
    }
    let basis = layout.scales.clone();
    let scene = native_prepared_scene(&layout, &store, RenderMetrics::new(800, 700, 1.0)).unwrap();
    assert!(scene.resident_full_coverage);
    let mut zoomed = layout.clone();
    for axis in zoomed
        .scales
        .iter_mut()
        .filter(|axis| axis.dimension == "x")
    {
        axis.domain[1] = axis.domain[0] + (axis.domain[1] - axis.domain[0]) * 0.5;
    }
    assert!(native_full_scene_reusable(&layout, &zoomed));
    let previews = native_pane_axis_previews(&zoomed, &basis, &HashMap::new()).unwrap();
    assert_eq!(previews.len(), 2);
    assert_eq!(previews[0].scale, [2.0, 1.0]);
    assert_eq!(previews[1].scale, [2.0, 1.0]);
    assert_eq!(
        previews[0].translate_pixels[0],
        previews[1].translate_pixels[0]
    );
    // Vertical magnification still requires refinement of the pixel-error bound.
    zoomed.scales[1].domain = [-1.0, 1.0];
    assert!(!native_full_scene_reusable(&layout, &zoomed));
    let mut changed = layout.clone();
    changed.scales[1].scale.constant = 1.0;
    assert!(!native_full_scene_reusable(&layout, &changed));
}

#[test]
fn shared_symlog_sparse_bands_keep_bounded_resident_geometry() {
    let length = 100_000;
    let mut input = native_render_input();
    input.data.row_count = length;
    for field in &mut input.data.fields {
        field.length = length;
    }
    let mut store = DataStore::default();
    store
        .register_range("time".into(), 0.0, 1.0, length)
        .unwrap();
    store
        .register_numeric("temperature".into(), vec![2.0; length])
        .unwrap();
    let mut layout = prepare_native_layout(&input, &store).unwrap();
    layout.scales[1].scale.kind = NativeScaleType::Symlog;
    layout.scales[1].scale.constant = 0.1;
    let source = layout.series[0].clone();
    layout.series = Arc::new(
        (0..6)
            .map(|i| {
                let mut band = source.clone();
                band.series_id = format!("band-{i}");
                band.mark = MarkKind::Area;
                band.stroke_color = None;
                band.show_markers = false;
                band.length = length;
                band
            })
            .collect(),
    );
    let scene = native_prepared_scene(&layout, &store, RenderMetrics::new(800, 400, 1.0)).unwrap();
    assert!(scene.resident_full_coverage);
    assert!(!scene.solid_vertices.is_empty());
    let areas: usize = scene.draw_groups.iter().map(|group| group.fill.len()).sum();
    assert_eq!(areas, 6);
}

#[test]
fn shared_time_zoom_reuses_symlog_and_stepped_area_geometry() {
    let (mut layout, store) = mixed_pan_layout();
    for axis in layout
        .scales
        .iter_mut()
        .filter(|axis| axis.dimension == "y")
    {
        axis.scale.kind = NativeScaleType::Symlog;
        axis.scale.constant = 0.1;
    }
    let mut pane = layout.panes[0].clone();
    pane.pane_id = "rainfall".into();
    pane.rect[1] += 560.0;
    layout.panes.push(pane);
    let mut x = layout.scales[0].clone();
    x.pane_id = "rainfall".into();
    let mut y = layout.scales[1].clone();
    y.pane_id = "rainfall".into();
    y.axis_id = "rainfallAxis".into();
    y.scale.kind = NativeScaleType::Linear;
    y.range = y.range.map(|v| v + 560.0);
    let mut rain = layout.series[0].clone();
    rain.series_id = "rainfall".into();
    rain.pane_id = "rainfall".into();
    rain.y_axis_id = y.axis_id.clone();
    rain.x_scale_index = layout.scales.len();
    rain.y_scale_index = layout.scales.len() + 1;
    rain.curve = LineCurve::StepBefore;
    Arc::make_mut(&mut layout.series).push(rain);
    layout.scales.extend([x, y]);
    let scene = native_prepared_scene(&layout, &store, RenderMetrics::new(800, 1000, 1.0)).unwrap();
    assert!(scene.resident_full_coverage);
    assert_eq!(scene.draw_groups.len(), 3);
    let domains = HashMap::from([("timeAxis".into(), [0.5, 1.5])]);
    let zoomed = native_layout_with_preview_domains(&layout, Some(&domains));
    assert!(native_full_scene_reusable(&layout, &zoomed));
    let previews = native_pane_axis_previews(&zoomed, &layout.scales, &HashMap::new()).unwrap();
    assert_eq!(previews.len(), 3);
    for pane in &previews {
        assert_eq!(pane.scale, [2.0, 1.0]);
        assert_eq!(pane.translate_pixels[0], previews[0].translate_pixels[0]);
    }
    let mut changed = layout.clone();
    Arc::make_mut(&mut changed.series)[2].curve = LineCurve::StepAfter;
    assert!(!native_full_scene_reusable(&layout, &changed));
}

#[test]
fn full_step_area_retains_collinear_intervals_and_gaps() {
    let mut input = native_render_input();
    let values = vec![1.0, 2.0, 3.0, f64::NAN, 4.0, 5.0, 6.0];
    let length = values.len();
    input.data.row_count = length;
    for field in &mut input.data.fields {
        field.length = length;
    }
    input.series[0].length = length;
    input.series[0].mark = MarkKind::Area;
    input.series[0].baseline = Some(0.0);
    input.series[0].stroke.color = Some([0.2, 0.5, 0.8, 1.0]);
    input.series[0].curve = LineCurve::StepBefore;
    set_fixed_axis_domain(&mut input, "timeAxis", [1.0, 5.0]);
    set_fixed_axis_domain(&mut input, "temperatureAxis", [0.0, 10.0]);
    let mut store = DataStore::default();
    store
        .register_range("time".into(), 0.0, 1.0, length)
        .unwrap();
    store
        .register_numeric("temperature".into(), values)
        .unwrap();
    let layout = prepare_native_layout(&input, &store).unwrap();
    let metrics = RenderMetrics::new(800, 400, 1.0);
    let scene = native_prepared_scene(&layout, &store, metrics).unwrap();
    assert!(scene.resident_full_coverage);
    assert_eq!(scene.layer_ranges[0].fill.len(), 4);
    assert_eq!(resident_test_segments(&scene).len(), 4 * 2);
    for (x, expected) in [(0.5, 2.0), (1.5, 3.0), (4.5, 5.0), (5.5, 6.0)] {
        let pick =
            native_pick_series_interpolated_x_candidate(&layout, &store, &layout.series[0], x)
                .unwrap();
        assert_eq!(pick.item.y, expected);
    }
    assert!(
        native_pick_series_interpolated_x_candidate(&layout, &store, &layout.series[0], 2.5)
            .is_none()
    );
    let domains = HashMap::from([("timeAxis".into(), [0.0, 6.0])]);
    let reset = native_layout_with_preview_domains(&layout, Some(&domains));
    assert!(native_full_scene_reusable(&layout, &reset));
    let mut oversized = layout.clone();
    Arc::make_mut(&mut oversized.series)[0].length = 10_000_000;
    assert!(!NativeSceneBuilder::new(&oversized, metrics).full_coverage);
}

#[test]
fn mixed_line_step_area_and_category_intervals_share_exact_native_zoom_frames() {
    let mut input = native_render_input();
    let mut store = native_render_data_store();
    for (name, values) in [
        ("finish", vec![0.0001, 1.0001, f64::NAN]),
        ("lane", vec![0.0; 3]),
    ] {
        store.register_numeric(name.into(), values).unwrap();
        input.data.fields.push(NativeRenderDataField {
            field_id: name.into(),
            kind: "numeric".into(),
            length: 3,
            start: None,
            step: None,
        });
    }
    input.axes[1].scale.kind = NativeScaleType::Symlog;
    input.axes[1].scale.constant = 0.1;
    let mut rain_axis = input.axes[1].clone();
    rain_axis.id = "rainAxis".into();
    rain_axis.scale.kind = NativeScaleType::Linear;
    let mut state_axis = rain_axis.clone();
    state_axis.id = "stateAxis".into();
    state_axis.kind = AxisKind::Category;
    state_axis.category_count = Some(1);
    input.axes.extend([rain_axis, state_axis]);
    for (id, y, height) in [("rain", 330.0, 180.0), ("state", 550.0, 20.0)] {
        let axis = if id == "rain" {
            "rainAxis"
        } else {
            "stateAxis"
        };
        input.panes.push(NativeRenderPane {
            id: id.into(),
            x_axes: vec!["timeAxis".into()],
            y_axes: vec![axis.into()],
        });
        input.plot_rects.push(NativeRenderPlotRect {
            pane_id: id.into(),
            x: 80.0,
            y,
            width: 500.0,
            height,
        });
        let mut domain = input.axis_domains["temperatureAxis"].clone();
        domain.source = "fixed".into();
        domain.domain = if id == "state" {
            [-0.5, 0.5]
        } else {
            [0.0, 30.0]
        };
        input.axis_domains.insert(axis.into(), domain);
        let mut series = input.series[0].clone();
        series.id = id.into();
        series.pane = id.into();
        series.y_axis = axis.into();
        if id == "rain" {
            series.mark = MarkKind::Area;
            series.curve = LineCurve::StepBefore;
            series.baseline = Some(0.0);
        } else {
            series.mark = MarkKind::Interval;
            series.y = "lane".into();
            series.options = Some(NativeMarkOptions {
                x2: Some("finish".into()),
                cell_height: Some(1.0),
                ..Default::default()
            });
        }
        input.series.push(series);
    }
    set_fixed_axis_domain(&mut input, "timeAxis", [0.0, 3.0]);
    let layout = prepare_native_layout(&input, &store).unwrap();
    let metrics = RenderMetrics::new(800, 650, 1.0);
    let scene = native_prepared_scene(&layout, &store, metrics).unwrap();
    assert!(scene.resident_full_coverage);
    assert_eq!(scene.draw_groups.len(), 3);
    let before = scene.resident_points.clone();
    set_fixed_axis_domain(&mut input, "timeAxis", [0.9, 1.1]);
    let zoomed = prepare_native_layout_with_previous(&input, &store, Some(&layout)).unwrap();
    assert!(native_full_scene_reusable(&layout, &zoomed));
    assert!(Arc::ptr_eq(
        layout.mark_data.as_ref().unwrap(),
        zoomed.mark_data.as_ref().unwrap()
    ));
    let transforms = native_pane_axis_previews(&zoomed, &layout.scales, &HashMap::new()).unwrap();
    assert_eq!(transforms.len(), 3);
    for transform in transforms {
        assert!((transform.scale[0] - 15.0).abs() < 0.001);
    }
    for dpr in [1.0, 2.0] {
        let metrics = RenderMetrics::new((800.0 * dpr) as u32, (650.0 * dpr) as u32, dpr);
        let overlay = native_live_scene(&zoomed, &store, metrics, None).unwrap();
        assert_eq!(overlay.draw_groups.len(), scene.draw_groups.len());
        assert!(overlay.resident_points.is_empty(), "the lines stay");
        let range = overlay.draw_groups[2].fill.clone();
        assert_eq!(range.len(), 1);
        let pixels = fill_corners(&overlay.fills[range], metrics);
        let left = pixels.iter().map(|p| p[0]).fold(f32::INFINITY, f32::min);
        let right = pixels
            .iter()
            .map(|p| p[0])
            .fold(f32::NEG_INFINITY, f32::max);
        assert!(
            (right - left - dpr).abs() < 0.001,
            "minimum interval width must stay one CSS pixel"
        );
        assert!(overlay.resident_points.is_empty());
    }
    assert_eq!(scene.resident_points, before);
    let state = &zoomed.series[2];
    let pick = native_pick(
        &zoomed,
        &store,
        interpolate_scale_position(1.00005, &zoomed.scales[state.x_scale_index]),
        interpolate_scale_position(0.0, &zoomed.scales[state.y_scale_index]),
        NativePickOptions {
            mode: "nearest".into(),
            scope: "pane".into(),
            tolerance_px: Some(0.0),
        },
    );
    assert!(pick.active);
    assert_eq!(pick.items[0].index, 1);
    assert_eq!(pick.items[0].values.as_ref().unwrap().start, Some(1.0));
    assert_eq!(pick.items[0].values.as_ref().unwrap().end, Some(1.0001));
    store
        .register_numeric("finish".into(), vec![0.0001, 1.0002, f64::NAN])
        .unwrap();
    let replaced = prepare_native_layout_with_previous(&input, &store, Some(&zoomed)).unwrap();
    assert!(!native_full_scene_reusable(&zoomed, &replaced));
    let mut oversized = layout.clone();
    Arc::make_mut(&mut oversized.series)[2].length = usize::MAX;
    assert!(!NativeSceneBuilder::new(&oversized, metrics).full_coverage);
}

#[test]
fn native_reset_domain_preserves_requested_window_with_older_shared_intervals() {
    let mut input = native_render_input();
    let mut store = native_render_data_store();
    input.axes[0].reset_domain = Some([0.0, 3.0]);
    let mut state_axis = input.axes[1].clone();
    state_axis.id = "stateAxis".into();
    state_axis.kind = AxisKind::Category;
    state_axis.category_count = Some(1);
    input.axes.push(state_axis);
    for (name, values) in [
        ("starts", vec![-50.0, 1.0, 2.0]),
        ("ends", vec![1.0, 2.0, 20.0]),
        ("lanes", vec![0.0; 3]),
    ] {
        store.register_numeric(name.into(), values).unwrap();
        input.data.fields.push(NativeRenderDataField {
            field_id: name.into(),
            kind: "numeric".into(),
            length: 3,
            start: None,
            step: None,
        });
    }
    input.panes.push(NativeRenderPane {
        id: "state".into(),
        x_axes: vec!["timeAxis".into()],
        y_axes: vec!["stateAxis".into()],
    });
    input.plot_rects.push(NativeRenderPlotRect {
        pane_id: "state".into(),
        x: 80.0,
        y: 500.0,
        width: 500.0,
        height: 20.0,
    });
    let mut state_domain = input.axis_domains["temperatureAxis"].clone();
    state_domain.domain = [-0.5, 0.5];
    input.axis_domains.insert("stateAxis".into(), state_domain);
    let mut interval = input.series[0].clone();
    interval.id = "state".into();
    interval.pane = "state".into();
    interval.y_axis = "stateAxis".into();
    interval.x = "starts".into();
    interval.y = "lanes".into();
    interval.mark = MarkKind::Interval;
    interval.options = Some(NativeMarkOptions {
        x2: Some("ends".into()),
        cell_height: Some(1.0),
        ..Default::default()
    });
    input.series.push(interval);
    let layout = prepare_native_layout(&input, &store).unwrap();
    let mut pan_cache = None;
    for (y, target) in [
        (170.0, None),
        (510.0, None),
        (
            510.0,
            Some(NativeAxisNavigationTarget {
                pane_id: "state".into(),
                axis_id: "timeAxis".into(),
            }),
        ),
    ] {
        let reset = native_axis_domain_proposal(
            &layout,
            &mut pan_cache,
            &NativeAxisDomainProposalRequest::Reset {
                target,
                x: 330.0,
                y,
                mode: Some("xy".into()),
            },
        );
        assert!(reset.active);
        let time = reset
            .axes
            .iter()
            .find(|axis| axis.axis_id == "timeAxis")
            .unwrap();
        assert!(matches!(
            time.next,
            NativeAxisDomainProposalNext::Fixed { domain: [0.0, 3.0] }
        ));
        for axis in reset.axes.iter().filter(|axis| axis.dimension == "y") {
            assert!(matches!(axis.next, NativeAxisDomainProposalNext::Data));
        }
    }
    let data = &layout.mark_data.as_ref().unwrap().series["state"];
    assert_eq!(data.row(0).unwrap().rect[0], -50.0);
    assert_eq!(data.row(2).unwrap().rect[2], 20.0);
    let mut axis = input.axes[0].clone();
    for invalid in [[1.0, 1.0], [2.0, 1.0], [f64::NAN, 3.0]] {
        axis.reset_domain = Some(invalid);
        assert!(validate_native_axis(&axis).is_err());
    }
    axis.scale.kind = NativeScaleType::Log;
    axis.reset_domain = Some([-1.0, 3.0]);
    assert!(validate_native_axis(&axis).is_err());
}

fn polar_bar_input() -> NativeRenderInput {
    let mut input = native_render_input();
    input.axes[0].kind = AxisKind::Number;
    input.axes[0].scale.kind = NativeScaleType::Linear;
    input.series[0].mark = MarkKind::PolarBar;
    input.series[0].options = Some(NativeMarkOptions {
        angular_width: Some(40.0),
        ..Default::default()
    });
    set_fixed_axis_domain(&mut input, "temperatureAxis", [0.0, 40.0]);
    input
}
#[test]
fn native_polar_bars_share_angles_picking_axes_and_cached_preparation() {
    for clockwise in [true, false] {
        for radians in [false, true] {
            let mut input = polar_bar_input();
            let mut store = native_render_data_store();
            store
                .register_numeric(
                    "time".into(),
                    if radians {
                        vec![0.0, std::f64::consts::FRAC_PI_2, std::f64::consts::PI]
                    } else {
                        vec![0.0, 90.0, 180.0]
                    },
                )
                .unwrap();
            let o = input.series[0].options.as_mut().unwrap();
            o.clockwise = Some(clockwise);
            if radians {
                o.angle_unit = Some("radians".into());
                o.angular_width = Some(40.0_f64.to_radians());
            }
            let layout = prepare_native_layout(&input, &store).unwrap();
            let reused =
                prepare_native_layout_with_previous(&input, &store, Some(&layout)).unwrap();
            assert!(Arc::ptr_eq(
                layout.mark_data.as_ref().unwrap(),
                reused.mark_data.as_ref().unwrap()
            ));
            let s = &layout.series[0];
            let pane = &layout.panes[0];
            let data = native_mark_series(&layout, s).unwrap();
            for row in &data.all_rows() {
                let p = super::native_polar::polar_anchor(&layout, s, data, pane, row);
                let hit = native_extended_pick(&layout, pane, p[0], p[1], 0.0).unwrap();
                assert_eq!(hit.item.index, row.index);
            }
            let ticks = native_axis_ticks(&layout, &pane.pane_id, &s.x_axis_id, None);
            assert_eq!(ticks.ticks.len(), 4);
            assert!(ticks.ticks.iter().all(|t| t.polar));
            let first = &ticks.ticks[0];
            assert!((first.x - (pane.rect[0] + pane.rect[2] / 2.0)).abs() < 1e-6);
            assert!(first.y < pane.rect[1] + pane.rect[3] / 2.0);
            for dpr in [1.0, 2.0] {
                let scene =
                    native_prepared_scene(&layout, &store, RenderMetrics::new(800, 400, dpr))
                        .unwrap();
                assert!(!scene.solid_vertices.is_empty());
                assert!(
                    scene
                        .solid_vertices
                        .iter()
                        .all(|v| v.position.iter().all(|v| v.is_finite()))
                );
            }
        }
    }
}
#[test]
fn native_polar_bars_preserve_negative_radius_baselines_and_reject_invalid_frames() {
    let mut input = polar_bar_input();
    let mut store = native_render_data_store();
    store
        .register_numeric("time".into(), vec![350.0, 90.0, 180.0])
        .unwrap();
    store
        .register_numeric("temperature".into(), vec![-10.0, -20.0, -30.0])
        .unwrap();
    set_fixed_axis_domain(&mut input, "temperatureAxis", [-40.0, 0.0]);
    let layout = prepare_native_layout(&input, &store).unwrap();
    let s = &layout.series[0];
    let data = native_mark_series(&layout, s).unwrap();
    let (a, b, _, _) =
        super::native_polar::polar_bar_geometry(&layout, s, data, &data.row(0).unwrap());
    assert_eq!(a, 1.0);
    assert_eq!(b, 0.75);
    for width in [0.0, -1.0, 361.0, f64::NAN] {
        input.series[0].options.as_mut().unwrap().angular_width = Some(width);
        assert!(prepare_native_layout(&input, &store).is_err());
    }
    input.series[0].options.as_mut().unwrap().angular_width = Some(40.0);
    input.axes[0].kind = AxisKind::Category;
    input.axes[0].category_count = Some(3);
    assert!(prepare_native_layout(&input, &store).is_err());
}

#[test]
fn native_polar_bar_dynamic_series_color_keeps_gpu_geometry() {
    let mut input = polar_bar_input();
    input.series[0].color_override = Some([1.0, 0.0, 0.0, 1.0]);
    let store = native_render_data_store();
    let layout = prepare_native_layout(&input, &store).unwrap();
    let scene = native_prepared_scene(&layout, &store, RenderMetrics::new(800, 400, 1.0)).unwrap();
    assert!(
        scene
            .solid_vertices
            .iter()
            .any(|v| v.color[0] < 0.0 && v.color[2] < 0.0)
    );
}

/// Move and stretch every pane, keeping domains.
fn with_plot_rect(
    layout: &NativePreparedLayout,
    map: impl Fn([f64; 4]) -> [f64; 4],
) -> NativePreparedLayout {
    let mut next = layout.clone();
    for pane in &mut next.panes {
        let old = pane.rect;
        pane.rect = map(old);
        for scale in next.scales.iter_mut().filter(|s| s.pane_id == pane.pane_id) {
            let axis = usize::from(scale.dimension == "y");
            scale.range = scale
                .range
                .map(|v| pane.rect[axis] + (v - old[axis]) / old[axis + 2] * pane.rect[axis + 2]);
            let [x, y, width, height] = pane.rect;
            scale.orthogonal_range = if axis == 0 {
                [y + height, y]
            } else {
                [x, x + width]
            };
        }
    }
    next
}

#[test]
fn plot_rect_changes_map_resident_geometry_onto_the_new_rectangle() {
    let (layout, _) = mixed_pan_layout();
    for (kind, reverse) in [
        (NativeScaleType::Linear, false),
        (NativeScaleType::Linear, true),
        (NativeScaleType::Symlog, false),
        (NativeScaleType::Symlog, true),
    ] {
        let mut built = layout.clone();
        for scale in &mut built.scales {
            scale.scale.kind = kind;
            scale.scale.reverse = reverse;
            scale.scale.constant = 0.5;
        }
        let mut next = with_plot_rect(&built, |[x, y, w, h]| [x - 14.0, y + 3.0, w + 8.8, h - 6.0]);
        for zoomed in [false, true] {
            if zoomed {
                for scale in next.scales.iter_mut().filter(|s| s.dimension == "x") {
                    scale.domain = [0.5, 1.75];
                }
            }
            for (old, new) in built.scales.iter().zip(&next.scales) {
                let (scale, translate) = native_axis_basis_preview(
                    &next,
                    &built.scales,
                    &HashMap::new(),
                    &new.pane_id,
                    &new.axis_id,
                )
                .unwrap();
                for value in [new.domain[0], 0.6, 1.1, new.domain[1]] {
                    assert_close(
                        interpolate_scale_position(value, old) * scale + translate,
                        interpolate_scale_position(value, new),
                    );
                }
            }
        }
    }
}

#[test]
fn resized_surface_keeps_fills_and_markers_where_a_fresh_scene_puts_them() {
    let (layout, store) = mixed_pan_layout();
    for density in [1.0, 2.0] {
        let surface = |w: f64, h: f64| {
            RenderMetrics::new(
                (w * f64::from(density)) as u32,
                (h * f64::from(density)) as u32,
                density,
            )
        };
        let (before, after) = (surface(800.0, 700.0), surface(1130.0, 640.0));
        let next = with_plot_rect(&layout, |[x, y, w, h]| {
            [x + 11.0, y * 0.9, w + 330.0, h * 0.9]
        });
        assert!(native_full_scene_reusable(&layout, &next));
        assert!(native_axis_preview_precision_reusable(
            &next,
            &layout.scales,
            &HashMap::new(),
            after,
            before,
        ));
        let resident = native_prepared_scene(&layout, &store, before).unwrap();
        let fresh = native_prepared_scene(&next, &store, after).unwrap();
        assert!(resident.resident_full_coverage);
        let views = native_pane_axis_previews(&next, &layout.scales, &HashMap::new()).unwrap();
        let mut compared = 0;
        for (index, (group, expected)) in resident
            .draw_groups
            .iter()
            .zip(&fresh.draw_groups)
            .enumerate()
        {
            let view = views.iter().find(|v| v.pane_id == group.pane_id).unwrap();
            let (scale, translate) = renderer::pane_axes::clip_transform(
                view.scale,
                view.translate_pixels.map(|v| v * density),
                before,
                after,
            );
            let corners = |fills: &[FillInstance]| -> Vec<[f32; 2]> {
                fills
                    .iter()
                    .flat_map(|fill| {
                        [(0, 0), (0, 1), (1, 2), (1, 3)]
                            .map(|(side, end)| [fill.sides[side], fill.ends[end]])
                    })
                    .collect()
            };
            let old: Vec<_> = corners(&resident.fills[group.fill.clone()])
                .into_iter()
                .chain(group_markers(&resident, index).iter().map(|m| m.center))
                .collect();
            let new: Vec<_> = corners(&fresh.fills[expected.fill.clone()])
                .into_iter()
                .chain(group_markers(&fresh, index).iter().map(|m| m.center))
                .collect();
            assert_eq!(old.len(), new.len(), "group {index}");
            for (old, new) in old.iter().zip(&new) {
                for (axis, extent) in [after.width, after.height].into_iter().enumerate() {
                    let error = (old[axis] * scale[axis] + translate[axis] - new[axis]).abs()
                        * extent as f32
                        * 0.5;
                    assert!(error < 0.01, "{error} device pixels off in group {index}");
                }
                compared += 1;
            }
        }
        assert!(compared > 6);
        // Clipping must follow the live rectangle, not the one the scene was built in.
        let mut overlay = native_empty_prepared_scene(after);
        overlay.draw_groups = resident.draw_groups.clone();
        native_refresh_preview_overlays(&next, after, None, &mut overlay);
        for (group, expected) in overlay.draw_groups.iter().zip(&fresh.draw_groups) {
            assert_eq!(group.scissor, expected.scissor);
            assert_ne!(group.scissor, resident.draw_groups[0].scissor);
        }
    }
}

#[test]
fn taller_plots_keep_reduced_geometry_only_within_the_error_allowance() {
    let (layout, _) = mixed_pan_layout();
    let taller = |factor: f64| with_plot_rect(&layout, |[x, y, w, h]| [x, y, w, h * factor]);
    assert!(native_full_scene_reusable(&layout, &taller(0.5)));
    assert!(native_full_scene_reusable(&layout, &taller(1.25)));
    assert!(!native_full_scene_reusable(&layout, &taller(1.3)));
    // Width never magnifies the vertical reduction error.
    let wider = with_plot_rect(&layout, |[x, y, w, h]| [x, y, w * 3.0, h]);
    assert!(native_full_scene_reusable(&layout, &wider));
    // The allowance belongs to the surface. A value-axis zoom-in still refines.
    let mut zoomed = taller(1.1);
    for scale in zoomed.scales.iter_mut().filter(|s| s.dimension == "y") {
        scale.domain[1] = scale.domain[0] + (scale.domain[1] - scale.domain[0]) * 0.95;
    }
    assert!(!native_full_scene_reusable(&layout, &zoomed));
    let mut restyled = taller(1.0);
    Arc::make_mut(&mut restyled.series)[1].line_width += 1.0;
    assert!(!native_full_scene_reusable(&layout, &restyled));
}

#[test]
fn resubmitted_input_with_another_plot_rect_reuses_the_resident_scene() {
    let mut input = native_render_input();
    let store = native_render_data_store();
    set_fixed_axis_domain(&mut input, "timeAxis", [0.0, 2.0]);
    set_fixed_axis_domain(&mut input, "temperatureAxis", [0.0, 30.0]);
    let layout = prepare_native_layout(&input, &store).unwrap();
    // Automatic margins move the left edge by a few pixels as labels change.
    input.plot_rects[0].x -= 4.8;
    input.plot_rects[0].width += 4.8;
    input.plot_rects[0].height -= 3.0;
    let next = prepare_native_layout_with_previous(&input, &store, Some(&layout)).unwrap();
    assert_ne!(layout.scales[0].range, next.scales[0].range);
    assert_eq!(
        with_plot_rect(&layout, |_| next.panes[0].rect).scales,
        next.scales
    );
    assert!(native_full_scene_reusable(&layout, &next));
}

/// One line in a plot from x 80 to 580 and y 40 to 300, with fixed axes.
fn plain_line(values: Vec<f64>, domain: [f64; 2]) -> (NativeRenderInput, DataStore) {
    let length = values.len();
    let mut input = native_render_input();
    input.data.row_count = length;
    for field in &mut input.data.fields {
        field.length = length;
    }
    input.series[0].length = length;
    set_fixed_axis_domain(&mut input, "timeAxis", [0.0, (length - 1) as f64]);
    set_fixed_axis_domain(&mut input, "temperatureAxis", domain);
    let mut store = DataStore::default();
    store
        .register_range("time".into(), 0.0, 1.0, length)
        .unwrap();
    store
        .register_numeric("temperature".into(), values)
        .unwrap();
    (input, store)
}

/// The markers of all series, whether they look the same or not.
fn all_markers(scene: &PreparedScene) -> Vec<MarkerInstance> {
    let series = 0..scene.layer_ranges.len();
    series.flat_map(|index| scene.markers(index)).collect()
}

fn group_markers(scene: &PreparedScene, group: usize) -> Vec<MarkerInstance> {
    let series = scene.series_with_markers(group);
    series.flat_map(|index| scene.markers(index)).collect()
}

fn scene_of(input: &NativeRenderInput, store: &DataStore) -> PreparedScene {
    let layout = prepare_native_layout(input, store).unwrap();
    native_prepared_scene(&layout, store, RenderMetrics::new(800, 400, 1.0)).unwrap()
}

/// The corners of filled shapes in pixels: the left side, then the right one, from top to bottom.
fn fill_corners(fills: &[FillInstance], metrics: RenderMetrics) -> Vec<[f32; 2]> {
    fills
        .iter()
        .flat_map(|fill| {
            [(0, 0), (0, 1), (1, 2), (1, 3)].map(|(side, end)| {
                native_clip_to_pixel([fill.sides[side], fill.ends[end]], metrics)
            })
        })
        .collect()
}

fn noise(index: usize) -> f64 {
    ((index * 7919) % 10_007) as f64 / 10_007.0
}

/// Pixel rows from 45 to 150 whose center a filled shape covers, somewhere across the plot.
fn high_pixels(scene: &PreparedScene) -> usize {
    let mut rows = std::collections::HashSet::new();
    let fills = &scene.fills[scene.layer_ranges[0].fill.clone()];
    let corners = fill_corners(fills, RenderMetrics::new(800, 400, 1.0));
    let triangles = corners
        .chunks(4)
        .flat_map(|corners| [[0, 1, 3], [0, 3, 2]].map(|at| at.map(|index| corners[index])));
    for [a, b, c] in triangles {
        let (left, right) = (a[0].min(b[0]).min(c[0]), a[0].max(b[0]).max(c[0]));
        for x in (left - 0.5).ceil() as i32..=(right - 0.5).floor() as i32 {
            for y in 45..150 {
                let p = [x as f32 + 0.5, y as f32 + 0.5];
                let side = |s: [f32; 2], e: [f32; 2]| {
                    (e[0] - s[0]) * (p[1] - s[1]) - (e[1] - s[1]) * (p[0] - s[0])
                };
                let sides = [side(a, b), side(b, c), side(c, a)];
                if sides.iter().all(|s| *s >= 0.0) || sides.iter().all(|s| *s <= 0.0) {
                    rows.insert(y);
                }
            }
        }
    }
    rows.len()
}

#[test]
fn a_dense_line_keeps_a_small_peak_on_a_large_offset() {
    for (offset, amplitude) in [(1.7e9, 20.0), (101_325.0, 0.001)] {
        let mut values: Vec<f64> = (0..200_000)
            .map(|index| offset + amplitude * noise(index))
            .collect();
        values[123_457] = offset + amplitude * 3.0;
        let (mut input, store) = plain_line(values, [offset, offset + amplitude * 3.0]);
        // A dashed line elsewhere in the chart rules out the scene of the full extent.
        let mut dashed = input.series[0].clone();
        dashed.id = "dashed".into();
        dashed.stroke.dash = Some(StrokeDash::Dash);
        dashed.length = 2;
        input.series.push(dashed);
        let mut scene = scene_of(&input, &store);
        assert!(!scene.resident_full_coverage);
        scene.line_segments.clear();
        let top = resident_test_segments(&scene)
            .iter()
            .map(|segment| segment.start[1].min(segment.end[1]))
            .fold(f32::INFINITY, f32::min);
        assert!((top - 40.0).abs() < 0.5, "{offset}: {top}");
    }
}

#[test]
fn zeros_on_a_log_axis_are_gaps_and_hide_no_other_value() {
    let mut values: Vec<f64> = (0..200_000)
        .map(|index| {
            if index % 97 == 0 {
                0.0
            } else {
                100.0 + 900.0 * noise(index)
            }
        })
        .collect();
    values[100_050] = 1.1;
    let (mut input, store) = plain_line(values, [1.0, 1000.0]);
    input.axes[1].scale.kind = NativeScaleType::Log;
    input.axes[1].scale.base = 10.0;
    let bottom = resident_test_segments(&scene_of(&input, &store))
        .iter()
        .map(|segment| segment.start[1].max(segment.end[1]))
        .fold(f32::NEG_INFINITY, f32::max);
    assert!((bottom - 296.4).abs() < 0.5, "{bottom}");

    // The same data on a linear axis has no gaps, so nothing is reused.
    let log = prepare_native_layout(&input, &store).unwrap();
    assert!(log.series[0].finite_runs.is_some());
    input.axes[1].scale.kind = NativeScaleType::Linear;
    let linear = prepare_native_layout_with_previous(&input, &store, Some(&log)).unwrap();
    assert!(linear.series[0].finite_runs.is_none());
}

#[test]
fn an_automatic_log_axis_follows_the_values_above_zero() {
    let domains = |values: Vec<f64>, mark: MarkKind, start: f64| {
        let (mut input, mut store) = plain_line(values.clone(), [0.0, 1.0]);
        store
            .replace_range("time".into(), start, 1.0, values.len())
            .unwrap();
        input.series[0].mark = mark;
        for axis in &mut input.axes {
            axis.scale.kind = NativeScaleType::Log;
            axis.scale.base = 10.0;
        }
        for intent in input.axis_domains.values_mut() {
            intent.source = "data".into();
        }
        let layout = prepare_native_layout(&input, &store).unwrap();
        let domain = |axis: &str| {
            let scale = layout.scales.iter().find(|scale| scale.axis_id == axis);
            scale.unwrap().domain
        };
        (domain("timeAxis"), domain("temperatureAxis"))
    };
    for mark in [MarkKind::Line, MarkKind::Area, MarkKind::Bar] {
        let (x, y) = domains(vec![5.0, 0.0, 2.0, 200.0], mark, 0.0);
        assert!(x[0] > 0.4 && x[0] <= 1.0 && x[1] >= 3.0, "{mark:?} {x:?}");
        assert!(y[0] > 1.0 && y[0] <= 2.0 && y[1] >= 200.0, "{mark:?} {y:?}");
        // Nothing to show yet still gives an axis.
        assert_eq!(domains(vec![0.0], mark, 1.0).1, [1.0, 10.0]);
    }
}

#[test]
fn a_baseline_at_zero_lies_below_a_log_axis() {
    for mark in [MarkKind::Area, MarkKind::Bar] {
        let (mut input, store) = plain_line(vec![10.0; 20], [1.0, 100.0]);
        input.series[0].mark = mark;
        input.axes[1].scale.kind = NativeScaleType::Log;
        input.axes[1].scale.base = 10.0;
        let scene = scene_of(&input, &store);
        assert!(!scene.solid_vertices.is_empty());
        assert!(
            scene
                .solid_vertices
                .iter()
                .all(|vertex| vertex.position.iter().all(|value| value.is_finite()))
        );
    }
}

#[test]
fn bars_and_intervals_thinner_than_a_pixel_stay_visible() {
    for count in [700, 1000, 1300, 5000] {
        for tall in [101, 350, 555] {
            let mut values = vec![1.0; count];
            values[tall] = 10.0;
            let (mut input, store) = plain_line(values, [0.0, 10.0]);
            set_fixed_axis_domain(&mut input, "timeAxis", [-0.5, count as f64 - 0.5]);
            input.axes[0].kind = AxisKind::Category;
            input.axes[0].category_count = Some(count);
            input.axes[0].scale.kind = NativeScaleType::Linear;
            input.series[0].mark = MarkKind::Bar;
            assert!(
                high_pixels(&scene_of(&input, &store)) > 100,
                "{count} {tall}"
            );
        }
    }
}

#[test]
fn an_area_shows_a_peak_that_is_thinner_than_a_pixel() {
    let mut values = vec![1.0; 10_000];
    let (mut input, store) = plain_line(values.clone(), [0.0, 10.0]);
    input.series[0].mark = MarkKind::Area;
    input.series[0].stroke.opacity = Some(0.0);
    assert!(
        resident_test_segments(&scene_of(&input, &store))
            .iter()
            .all(|segment| segment.start[1] > 300.0)
    );
    values[4321] = 10.0;
    let (mut input, store) = plain_line(values, [0.0, 10.0]);
    input.series[0].mark = MarkKind::Area;
    let top = resident_test_segments(&scene_of(&input, &store))
        .iter()
        .map(|segment| segment.start[1].min(segment.end[1]))
        .fold(f32::INFINITY, f32::min);
    assert!((top - 40.0).abs() < 0.5, "{top}");
}

#[test]
fn a_sample_between_gaps_shows_as_a_dot() {
    let gap = f64::NAN;
    let values = vec![1.0, 1.0, gap, 9.0, gap, gap, 5.0];
    for dash in [StrokeDash::Solid, StrokeDash::Dash] {
        let (mut input, store) = plain_line(values.clone(), [0.0, 10.0]);
        input.series[0].stroke.dash = Some(dash);
        let scene = scene_of(&input, &store);
        assert_eq!(all_markers(&scene).len(), 2);
        input.series[0].show_markers = true;
        assert_eq!(all_markers(&scene_of(&input, &store)).len(), 4);
    }
}

#[test]
fn dense_step_curves_keep_flat_parts_and_stay_small() {
    let (mut input, store) = plain_line(
        (0..1_600_000)
            .map(|index| if index < 800_000 { 1.0 } else { 2.0 })
            .collect(),
        [0.0, 3.0],
    );
    input.series[0].curve = LineCurve::StepAfter;
    let scene = scene_of(&input, &store);
    let left = scene
        .line_segments
        .iter()
        .map(|segment| segment.start[0])
        .fold(f32::INFINITY, f32::min);
    assert!(left < 81.0, "{left}");
    assert!(scene.line_segments.len() < 10_000);

    let values = (0..600_000).map(noise).collect();
    let (mut input, store) = plain_line(values, [0.0, 1.0]);
    for (mark, curve) in [
        (MarkKind::Area, LineCurve::StepAfter),
        (MarkKind::Bar, LineCurve::Linear),
    ] {
        input.series[0].mark = mark;
        input.series[0].curve = curve;
        let scene = scene_of(&input, &store);
        let fills = scene.layer_ranges[0].fill.len();
        assert!((160..10_000).contains(&fills), "{mark:?} {fills}");
        assert!(scene.layer_ranges[0].solid.is_empty(), "{mark:?}");
    }
}

#[test]
fn appended_series_metadata_matches_a_new_scan() {
    let value = |index: usize| match index {
        0..=3 => f64::NAN,
        index if index % 41 == 0 => f64::NAN,
        index => noise(index) - 0.2,
    };
    for log in [false, true] {
        let mut length = 3;
        let (mut input, mut store) = plain_line((0..length).map(value).collect(), [0.1, 1.0]);
        if log {
            input.axes[1].scale.kind = NativeScaleType::Log;
            input.axes[1].scale.base = 10.0;
        }
        let mut layout = prepare_native_layout(&input, &store).unwrap();
        store.mark_prepared();
        for rows in [1, 1, 5, 90, 1, 200, 7] {
            store
                .append_numeric(
                    "temperature".into(),
                    (length..length + rows).map(value).collect(),
                )
                .unwrap();
            store.append_range("time".into(), rows).unwrap();
            length += rows;
            input.data.row_count = length;
            input
                .data
                .fields
                .iter_mut()
                .for_each(|field| field.length = length);
            input.series[0].length = length;
            layout = prepare_native_layout_with_previous(&input, &store, Some(&layout)).unwrap();
            store.mark_prepared();
            let fresh = prepare_native_layout(&input, &store).unwrap();
            let (grown, fresh) = (&layout.series[0], &fresh.series[0]);
            let bounds = |series: &NativePreparedSeries| {
                series
                    .data_bounds
                    .map(|bounds| [bounds.x_min, bounds.x_max, bounds.y_min, bounds.y_max])
            };
            assert_eq!(bounds(grown), bounds(fresh));
            assert_eq!(grown.finite_runs, fresh.finite_runs);
            let extrema = |series: &NativePreparedSeries, start| {
                let gaps = LineGaps::of(&layout.scales[series.y_scale_index]);
                series
                    .line_envelope
                    .as_ref()
                    .and_then(|envelope| {
                        envelope.query(|index| gaps.apply(value(index)), start, length)
                    })
                    .map(|found| (found.min, found.max))
            };
            for start in [0, length / 2] {
                assert_eq!(extrema(grown, start), extrema(fresh, start));
            }
        }
    }
}

#[test]
fn a_chart_can_show_fewer_rows_than_its_columns_have() {
    let (mut input, store) = plain_line((0..100).map(f64::from).collect(), [0.0, 100.0]);
    input.data.row_count = 40;
    for field in &mut input.data.fields {
        field.length = 40;
    }
    input.series[0].length = 40;
    let layout = prepare_native_layout(&input, &store).unwrap();
    assert_eq!(layout.series[0].bounds.unwrap().y_max, 39.0);

    // The columns grow, the rows do not: nothing is read again.
    let mut store = store;
    store.mark_prepared();
    store
        .append_numeric("temperature".into(), vec![500.0])
        .unwrap();
    let next = prepare_native_layout_with_previous(&input, &store, Some(&layout)).unwrap();
    assert!(Arc::ptr_eq(
        &next.series[0].line_envelope.as_ref().unwrap().chunk(0),
        &layout.series[0].line_envelope.as_ref().unwrap().chunk(0),
    ));
    for field in &mut input.data.fields {
        field.length = 102;
    }
    assert!(validate_and_prepare_native_render_input(&input, &store, None).is_err());
}

#[test]
fn a_layout_keeps_its_values_while_the_column_grows() {
    let (input, mut store) = plain_line(vec![1.0; 1000], [0.0, 2.0]);
    let layout = prepare_native_layout(&input, &store).unwrap();
    store
        .append_numeric("temperature".into(), vec![3.0; 10])
        .unwrap();
    assert_eq!(layout.series[0].y_column.length(), 1000);
    assert_eq!(store.columns["temperature"].length(), 1010);
    assert_eq!(store.columns["temperature"].value_at(1009), 3.0);
    assert_eq!(store.columns["temperature"].value_at(999), 1.0);
}

#[test]
fn unsorted_series_answer_a_hover_without_a_tolerance() {
    let (input, store, index) = native_non_monotonic_pick_fixture();
    for mark in [MarkKind::Line, MarkKind::Area, MarkKind::Bar] {
        let mut input = input.clone();
        input.series[0].mark = mark;
        let layout = prepare_native_layout(&input, &store).unwrap();
        let point = native_series_point(&layout, &store, &layout.series[0], index).unwrap();
        let picked = native_pick(
            &layout,
            &store,
            point.canvas_x,
            point.canvas_y,
            NativePickOptions::default(),
        );
        assert!(picked.active, "{mark:?}");
        assert!((picked.canvas_x.unwrap() - point.canvas_x).abs() < 1e-6);
    }
}

#[test]
fn a_reading_from_a_second_x_axis_sits_on_its_own_mark() {
    let (mut input, mut store) = plain_line(vec![10.0, 20.0, 15.0], [0.0, 30.0]);
    let mut axis = input.axes[0].clone();
    axis.id = "x2".into();
    input.axes.push(axis);
    input.panes[0].x_axes.push("x2".into());
    let mut series = input.series[0].clone();
    series.id = "second".into();
    series.x = "time2".into();
    series.x_axis = "x2".into();
    input.series.push(series);
    let mut field = input.data.fields[1].clone();
    field.field_id = "time2".into();
    input.data.fields.push(field);
    let mut domain = input.axis_domains["timeAxis"].clone();
    domain.domain = [100.0, 300.0];
    input.axis_domains.insert("x2".into(), domain);
    store
        .register_numeric("time2".into(), vec![100.0, 150.0, 300.0])
        .unwrap();
    let layout = prepare_native_layout(&input, &store).unwrap();
    // 150 on the second axis is a quarter of the plot from the left.
    let picked = native_pick(&layout, &store, 205.0, 170.0, NativePickOptions::default());
    assert_eq!(picked.x_axis_id.as_deref(), Some("x2"));
    assert_eq!(picked.canvas_x, Some(205.0));
}

#[test]
fn a_calculation_without_a_result_leaves_a_gap() {
    let mut store = DataStore::default();
    store
        .register_numeric("x".into(), vec![1.0, 2.0, 3.0])
        .unwrap();
    store
        .register_numeric("y".into(), vec![0.0, 1.0, -1.0])
        .unwrap();
    let calculate = |operation: &str, value| NativeDataTransform::Calculate {
        field: "y".into(),
        operation: operation.into(),
        value,
    };
    let log = store
        .transform_pair("x", "y", &[calculate("log", None)])
        .unwrap();
    assert!(log.y[0].is_nan() && log.y[1] == 0.0 && log.y[2].is_nan());
    let divided = store
        .transform_pair("x", "y", &[calculate("divide", Some(0.0))])
        .unwrap();
    assert!(divided.y.iter().all(|value| value.is_nan()));
}

/// Both samples of the line in view are ever farther outside of it.
#[test]
fn a_deep_zoom_between_distant_samples_keeps_lines_and_areas_in_place() {
    for zoom in [10.0, 1e3, 1e6, 1e9, 1e12] {
        for (mark, dash) in [
            (MarkKind::Line, None),
            (MarkKind::Line, Some(StrokeDash::Dash)),
            (MarkKind::Area, None),
        ] {
            let (mut input, store) = plain_line(vec![0.0, 1.0, 0.0], [0.0, 1.0]);
            let half = 0.5 / zoom;
            // The line goes through this point, a third of the way to the next sample.
            let at = 1.0 / 3.0;
            set_fixed_axis_domain(&mut input, "timeAxis", [at - half, at + half]);
            set_fixed_axis_domain(&mut input, "temperatureAxis", [at - half, at + half]);
            input.series[0].mark = mark;
            input.series[0].stroke.dash = dash;
            let layout = prepare_native_layout(&input, &store).unwrap();
            let scene =
                native_prepared_scene(&layout, &store, RenderMetrics::new(800, 400, 1.0)).unwrap();
            let [x, y, width, height] = layout.panes[0].rect.map(|v| v as f32);
            let expected = |px: f32| y + height * (1.0 - (px - x) / width);
            let mut near = 0;
            if mark == MarkKind::Area {
                let fills = &scene.fills[scene.layer_ranges[0].fill.clone()];
                let corners = fill_corners(fills, RenderMetrics::new(800, 400, 1.0));
                let middle = x + width * 0.5;
                for side in corners.chunks(4) {
                    let [from, _, to, _] = side else { panic!() };
                    if from[0] > middle || to[0] < middle {
                        continue;
                    }
                    let t = (middle - from[0]) / (to[0] - from[0]);
                    let py = from[1] + (to[1] - from[1]) * t;
                    assert!((py - expected(middle)).abs() < 0.1, "{zoom}: {py}");
                    near += 1;
                }
            } else {
                for LineSegmentInstance { start, end, .. } in resident_test_segments(&scene) {
                    let middle = x + width * 0.5;
                    if start[0] > middle || end[0] < middle {
                        continue;
                    }
                    let t = (middle - start[0]) / (end[0] - start[0]);
                    let py = start[1] + (end[1] - start[1]) * t;
                    assert!((py - expected(middle)).abs() < 0.1, "{zoom} {dash:?}: {py}");
                    assert!(start.iter().chain(&end).all(|v| v.abs() < 1_100_000.0));
                    near += 1;
                }
                // A gap of the dashes may be in the middle.
                near += 2 * usize::from(dash.is_some());
            }
            assert!(near > 0, "{zoom} {mark:?} {dash:?}");
        }
    }
}

#[test]
fn bars_without_a_width_have_room_at_both_ends() {
    let (mut input, store) = plain_line(vec![3.0, 4.0, 5.0, 4.0], [0.0, 5.0]);
    let fixed = input.clone();
    let following = native_render_input().axis_domains["timeAxis"].clone();
    input.axis_domains.insert("timeAxis".into(), following);
    input.series[0].mark = MarkKind::Bar;
    input.theme.marks.bar.corner_radius = Some(6.0);
    let layout = prepare_native_layout(&input, &store).unwrap();
    let [left, _, width, _] = layout.panes[0].rect;
    let scene = native_prepared_scene(&layout, &store, RenderMetrics::new(800, 400, 1.0)).unwrap();
    let xs: Vec<f64> = scene.solid_vertices[scene.layer_ranges[0].solid.clone()]
        .iter()
        .map(|vertex| (f64::from(vertex.position[0]) + 1.0) * 400.0)
        .collect();
    let first = xs.iter().copied().fold(f64::INFINITY, f64::min);
    let last = xs.iter().copied().fold(f64::NEG_INFINITY, f64::max);
    assert!((left..left + 5.0).contains(&first), "{first}");
    assert!(
        (left + width - 5.0..=left + width).contains(&last),
        "{last}"
    );

    let domain = fixed.axis_domains["timeAxis"].domain;
    input.axis_domains = fixed.axis_domains;
    let layout = prepare_native_layout(&input, &store).unwrap();
    assert_eq!(layout.scales[0].domain, domain);
}

#[test]
fn an_area_sample_between_two_gaps_shows_as_an_upright_line() {
    let gap = f64::NAN;
    let (mut input, store) = plain_line(vec![1.0, 2.0, gap, 4.0, gap, 3.0], [0.0, 5.0]);
    input.series[0].mark = MarkKind::Area;
    let scene = scene_of(&input, &store);
    let stems: Vec<_> = scene
        .line_segments
        .iter()
        .filter(|segment| segment.start[0] == segment.end[0])
        .collect();
    assert_eq!(stems.len(), 2);
    assert!(
        stems
            .iter()
            .all(|stem| (stem.start[1] - stem.end[1]).abs() > 100.0)
    );
}

#[test]
fn new_values_that_leave_again_do_not_count_as_a_change() {
    const BLOCK: usize = 1 << 17;
    let mut store = DataStore::default();
    let values = |blocks: usize| vec![1.0; blocks * BLOCK];
    store.register_numeric("x".into(), values(3)).unwrap();
    store.mark_prepared();
    let prepared = store.column_revision("x").unwrap();
    store.append_numeric("x".into(), values(2)).unwrap();
    store.keep_values("x", 4 * BLOCK);
    assert_eq!(store.column_length("x"), Some(4 * BLOCK));
    assert!(store.keeps_values_of("x", prepared, 3 * BLOCK));
    store.keep_values("x", 3 * BLOCK);
    assert_eq!(store.column_length("x"), Some(3 * BLOCK));
    assert!(store.keeps_values_of("x", prepared, 3 * BLOCK));
    store.keep_values("x", 2 * BLOCK);
    assert!(!store.keeps_values_of("x", prepared, 2 * BLOCK));
}

#[test]
fn marks_are_plain_until_a_theme_styles_them() {
    let metrics = RenderMetrics::new(800, 400, 1.0);
    let store = native_render_data_store();
    let scene = |mark: MarkKind, theme: ThemeSpec| {
        let mut input = native_render_input();
        input.series[0].mark = mark;
        input.theme = theme;
        native_prepared_scene(
            &prepare_native_layout(&input, &store).unwrap(),
            &store,
            metrics,
        )
        .unwrap()
    };
    let bars = scene(MarkKind::Bar, ThemeSpec::default());
    assert!(bars.layer_ranges[0].solid.is_empty());
    assert!(bars.fills.iter().all(|bar| bar.edge == 0.0));
    let area = scene(MarkKind::Area, ThemeSpec::default());
    assert!(area.fills.iter().all(|part| part.fade == [1.0; 2]));

    let mut theme = ThemeSpec::default();
    theme.marks.bar.corner_radius = Some(2.0);
    assert!(!scene(MarkKind::Bar, theme).layer_ranges[0].solid.is_empty());
}

#[test]
fn a_theme_gives_heatmaps_and_candles_the_colors_they_leave_out() {
    let [low, high, own] = [[0.1; 4], [0.9; 4], [0.5; 4]];
    let mut input = native_render_input();
    input.theme.marks.heatmap = crate::chart::HeatmapMarkStyle {
        colors: vec![low, high],
        gap: Some(1.0),
    };
    input.theme.marks.candlestick = crate::chart::CandlestickMarkStyle {
        rising_color: Some(low),
        falling_color: Some(high),
    };
    let options = |mark: MarkKind, options: NativeMarkOptions| {
        let mut input = input.clone();
        input.series[0].mark = mark;
        input.series[0].options = Some(options);
        input.with_theme().series.remove(0).options.unwrap()
    };
    let cells = options(MarkKind::Heatmap, NativeMarkOptions::default());
    assert_eq!(cells.color_scale.unwrap().colors, [low, high]);
    assert_eq!(cells.cell_gap, Some(1.0));
    let candles = options(
        MarkKind::Candlestick,
        NativeMarkOptions {
            rising_color: Some(own),
            ..NativeMarkOptions::default()
        },
    );
    assert_eq!(
        [candles.rising_color, candles.falling_color],
        [Some(own), Some(high)]
    );
}

#[test]
fn only_small_charts_outline_lines_that_cross_others() {
    let store = native_render_data_store();
    let outlined = |lines: usize, outline: Option<f32>, length: usize| {
        let mut input = native_render_input();
        input.theme.marks.line.outline = outline;
        let line = input.series[0].clone();
        input.series = (0..lines)
            .map(|index| NativeRenderSeries {
                id: format!("line{index}"),
                ..line.clone()
            })
            .collect();
        let mut layout = prepare_native_layout(&input, &store).unwrap();
        for series in Arc::make_mut(&mut layout.series) {
            series.length = length;
        }
        (0..lines)
            .filter(|index| native_line_outline(&layout, *index).is_some())
            .count()
    };
    assert_eq!(outlined(3, None, 3), 0);
    // The lowest line covers nothing.
    assert_eq!(outlined(3, Some(1.5), 3), 2);
    assert_eq!(outlined(1, Some(1.5), 3), 0);
    assert_eq!(outlined(3, Some(1.5), 2000), 0);
}
