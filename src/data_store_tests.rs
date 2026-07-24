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
        .replace_numeric("temperature".to_string(), vec![20.0])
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
    assert_eq!(pair.provenance, vec![vec![2], vec![2, 3], vec![3, 4]]);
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
    assert_eq!(aggregated.provenance, vec![vec![0, 1], vec![2]]);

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
    assert_eq!(histogram.provenance, vec![vec![0], vec![1, 2]]);
}

#[test]
fn native_x_pick_index_acceleration_uses_monotonic_column_bounds() {
    let ascending = StoredColumn::Numeric {
        values: vec![0.0, 2.0, 4.0, 6.0, 8.0],
        revision: 1,
    };
    assert_eq!(
        ascending.nearest_x_indexes(5, 4.2, true).unwrap(),
        vec![2, 3, 4]
    );

    let descending = StoredColumn::Numeric {
        values: vec![8.0, 6.0, 4.0, 2.0, 0.0],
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
    assert_eq!(layout.scales[1].domain, [10.0, 20.0]);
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
        .replace_numeric("temperature".to_string(), vec![30.0, 40.0, 50.0])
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
        .query(y, 3, 5)
        .unwrap();
    assert_eq!(appended.min, 5.0);
    assert_eq!(appended.max, 25.0);
}

#[test]
fn native_prepared_layout_skips_line_envelope_for_gap_series() {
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
    assert_eq!(layout.series[0].x_direction, None);
    assert!(layout.series[0].x_pick_index.is_some());
    assert!(layout.series[0].line_envelope.is_none());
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
    assert!(layout.series[0].line_envelope.is_none());
    let x_pick_index = layout.series[0]
        .x_pick_index
        .as_ref()
        .expect("finite non-monotonic series should build an x pick index");
    assert_eq!(x_pick_index.blocks.len(), 4);

    let mut ranges = Vec::new();
    assert!(
        x_pick_index.visit_overlapping_blocks([42.0, 42.0], 256, |range| {
            ranges.push(range);
        })
    );
    assert_eq!(ranges, vec![64..128]);
}

#[test]
fn native_axis_ticks_use_prepared_scale_geometry() {
    let input = native_render_input();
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
        axis_id: "axis".to_string(),
        pane_id: "pane".to_string(),
        dimension: "x".to_string(),
        side: "bottom".to_string(),
        kind: AxisKind::Number,
        domain: [-100.0, 100.0],
        range: [10.0, 410.0],
        orthogonal_range: [0.0, 200.0],
        tick_count: None,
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
fn native_prepared_scene_uses_registered_columns_for_line_segments() {
    let input = native_render_input();
    let store = native_render_data_store();
    let layout = prepare_native_layout(&input, &store).unwrap();

    let scene = native_prepared_scene(&layout, &store, RenderMetrics::new(800, 400, 1.0)).unwrap();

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
    assert_eq!(scene.marker_instances.len(), 0);
    assert_eq!(scene.layer_ranges.len(), 1);
    assert_eq!(scene.layer_ranges[0].line, 0..2);
    assert_eq!(scene.layer_ranges[0].compact_line, 0..0);
    assert_eq!(scene.layer_ranges[0].line, group.line);
    assert_eq!(group.compact_line, 0..0);
    assert_eq!(group.line_draws, 0..1);
    assert_eq!(scene.line_draws.len(), 1);
    assert_eq!(scene.line_draws[0].kind, LineSceneKind::Expanded);
    assert_eq!(scene.line_draws[0].range, 0..2);
    assert_eq!(scene.line_segments.len(), 2);
    assert_eq!(scene.compact_line_segments.len(), 0);
    assert_eq!(scene.line_segments[0].previous, [80.0, 300.0]);
    assert_eq!(scene.line_segments[0].start, [80.0, 300.0]);
    assert_eq!(scene.line_segments[0].end, [330.0, 40.0]);
    assert_eq!(scene.line_segments[0].next, [580.0, 170.0]);
    assert_eq!(scene.line_segments[0].width, 2.0);
    assert_eq!(scene.line_segments[0].antialias, 0.5);
    assert_eq!(scene.line_segments[0].caps, [1.0, 1.0]);
    assert_eq!(scene.line_segments[1].previous, [80.0, 300.0]);
    assert_eq!(scene.line_segments[1].start, [330.0, 40.0]);
    assert_eq!(scene.line_segments[1].end, [580.0, 170.0]);
    assert_eq!(scene.line_segments[1].next, [580.0, 170.0]);
    assert_eq!(scene.line_segments[1].caps, [0.0, 1.0]);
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

    assert!(layout.series[0].line_envelope.is_some());
    assert_eq!(layout.series[0].x_direction, Some(1));
    assert_eq!(scene.line_segments.len(), 0);
    assert!(!scene.compact_line_segments.is_empty());
    assert_eq!(scene.layer_ranges[0].line, 0..0);
    assert_eq!(
        scene.layer_ranges[0].compact_line,
        0..scene.compact_line_segments.len()
    );
    assert_eq!(scene.draw_groups[0].line, 0..0);
    assert_eq!(
        scene.draw_groups[0].compact_line,
        0..scene.compact_line_segments.len()
    );
    assert_eq!(scene.draw_groups[0].line_draws, 0..1);
    assert_eq!(scene.line_draws[0].kind, LineSceneKind::Compact);
    assert_eq!(
        scene.line_draws[0].range,
        0..scene.compact_line_segments.len()
    );
    assert!(
        scene.compact_line_segments.len() < length / 2,
        "expected dense native line to be reduced below raw segment count, got {}",
        scene.compact_line_segments.len()
    );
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

    match path {
        NativeSeriesLinePath::Exact(points) => {
            assert!(
                points.len() <= 34,
                "expected exact zoomed path to use only the visible line window, got {} points",
                points.len()
            );
            assert!(points.len() > 2);
        }
        NativeSeriesLinePath::Reduced(points) => {
            panic!(
                "expected exact path at low visible density, got reduced path with {} points",
                points.len()
            );
        }
    }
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

    assert!(layout.series[0].line_envelope.is_none());
    assert_eq!(layout.series[0].x_direction, None);
    assert_eq!(scene.line_segments.len(), 2);
    assert!(scene.line_segments.iter().all(|segment| {
        segment.start[0] < 330.0 && segment.end[0] <= 205.0
            || segment.start[0] >= 455.0 && segment.end[0] > 455.0
    }));
}

#[test]
fn native_prepared_scene_scales_css_layout_to_device_pixels() {
    let input = native_render_input();
    let store = native_render_data_store();
    let layout = prepare_native_layout(&input, &store).unwrap();

    let scene = native_prepared_scene(&layout, &store, RenderMetrics::new(1600, 800, 2.0)).unwrap();

    assert_eq!(scene.plot_area, [160, 80, 1000, 520]);
    assert_eq!(scene.line_segments.len(), 2);
    assert_eq!(scene.line_segments[0].start, [160.0, 600.0]);
    assert_eq!(scene.line_segments[0].end, [660.0, 80.0]);
    assert_eq!(scene.line_segments[0].width, 4.0);
    assert_eq!(scene.line_segments[0].antialias, 1.0);
}

#[test]
fn native_prepared_scene_clips_boundary_crossing_line_segments_to_pane() {
    let mut input = native_render_input();
    set_fixed_axis_domain(&mut input, "temperatureAxis", [10.0, 20.0]);
    let mut store = DataStore::default();
    store
        .register_range("time".to_string(), 0.0, 1.0, 3)
        .unwrap();
    store
        .register_numeric("temperature".to_string(), vec![0.0, 15.0, 0.0])
        .unwrap();
    let layout = prepare_native_layout(&input, &store).unwrap();

    let scene = native_prepared_scene(&layout, &store, RenderMetrics::new(800, 400, 1.0)).unwrap();

    assert_eq!(scene.line_segments.len(), 2);
    assert_close_f32(scene.line_segments[0].start[0], 246.66666);
    assert_close_f32(scene.line_segments[0].start[1], 300.0);
    assert_eq!(scene.line_segments[0].end, [330.0, 170.0]);
    assert_eq!(
        scene.line_segments[0].previous,
        scene.line_segments[0].start
    );
    assert_eq!(scene.line_segments[0].caps, [1.0, 1.0]);
    assert_eq!(scene.line_segments[1].start, [330.0, 170.0]);
    assert_close_f32(scene.line_segments[1].end[0], 413.33334);
    assert_close_f32(scene.line_segments[1].end[1], 300.0);
    assert_eq!(scene.line_segments[1].next, scene.line_segments[1].end);
    assert_eq!(scene.line_segments[1].caps, [0.0, 1.0]);
}

#[test]
fn native_prepared_scene_uses_preview_axis_domains() {
    let input = native_render_input();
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

    assert_eq!(scene.line_segments.len(), 2);
    assert_close_f32(scene.line_segments[0].start[0], 80.0);
    assert_close_f32(scene.line_segments[0].start[1], 170.0);
    assert_eq!(scene.line_segments[0].end, [330.0, 40.0]);
    assert_eq!(scene.line_segments[1].start, [330.0, 40.0]);
    assert_close_f32(scene.line_segments[1].end[0], 580.0);
    assert_close_f32(scene.line_segments[1].end[1], 105.0);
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
    assert_eq!(scene.draw_groups[0].line, 0..2);
    assert_eq!(scene.draw_groups[1].line, 2..4);
    assert_eq!(scene.layer_ranges.len(), 2);
    assert_eq!(scene.layer_ranges[0].line, scene.draw_groups[0].line);
    assert_eq!(scene.layer_ranges[1].line, scene.draw_groups[1].line);
    assert!(scene.draw_groups[0].overlay_solid.end <= scene.draw_groups[1].grid_solid.start);
}

#[test]
fn native_prepared_scene_clips_boundary_crossing_area_solids_to_pane() {
    let mut input = native_render_input();
    input.series[0].mark = MarkKind::Area;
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
    assert_eq!(scene.marker_instances.len(), 0);
    assert!(scene.layer_ranges[0].solid.start < scene.layer_ranges[0].solid.end);
    assert_eq!(scene.layer_ranges[0].solid, scene.draw_groups[0].data_solid);
    for vertex in &scene.solid_vertices[scene.layer_ranges[0].solid.clone()] {
        let pixel = native_clip_to_pixel(vertex.position, RenderMetrics::new(800, 400, 1.0));
        assert!(
            pixel[0] >= 80.0 - 1e-4
                && pixel[0] <= 580.0 + 1e-4
                && pixel[1] >= 40.0 - 1e-4
                && pixel[1] <= 300.0 + 1e-4,
            "area vertex should be clipped inside pane, got {pixel:?}"
        );
    }
}

#[test]
fn native_prepared_scene_clips_boundary_crossing_bar_solids_to_pane() {
    let mut input = native_render_input();
    input.series[0].mark = MarkKind::Bar;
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
    assert_eq!(scene.marker_instances.len(), 0);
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
            color: Some([0.2, 0.4, 0.8, 0.9]),
            opacity: None,
        },
        stroke: StrokeStyle {
            color: Some([0.9, 0.8, 0.1, 1.0]),
            width: Some(1.5),
            opacity: Some(0.5),
        },
    };
    let store = native_render_data_store();
    let layout = prepare_native_layout(&input, &store).unwrap();

    let scene = native_prepared_scene(&layout, &store, RenderMetrics::new(800, 400, 1.0)).unwrap();

    assert_eq!(scene.line_segments.len(), 0);
    assert_eq!(scene.marker_instances.len(), 3);
    assert_eq!(scene.layer_ranges[0].marker, 0..3);
    assert_eq!(scene.marker_instances[0].radius, 6.0);
    assert_eq!(scene.marker_instances[0].shape, 2.0);
    assert_eq!(scene.marker_instances[0].color, [0.2, 0.4, 0.8, 0.9]);
    assert_eq!(scene.marker_instances[0].center, [-0.79875, -0.50250006]);
    assert_eq!(scene.marker_instances[0].stroke_width, 1.5);
    assert_eq!(scene.marker_instances[0].stroke_color, [0.9, 0.8, 0.1, 0.5]);
}

#[test]
fn native_prepared_scene_renders_line_markers_from_theme() {
    let mut input = native_render_input();
    input.theme.marks.line.markers = Some(MarkerStyle {
        shape: Some(MarkerShape::Square),
        radius: Some(5.0),
        fill: FillStyle {
            color: Some([0.3, 0.6, 0.9, 1.0]),
            opacity: None,
        },
        stroke: StrokeStyle::default(),
    });
    let store = native_render_data_store();
    let layout = prepare_native_layout(&input, &store).unwrap();

    let scene = native_prepared_scene(&layout, &store, RenderMetrics::new(800, 400, 1.0)).unwrap();

    assert!(layout.series[0].show_markers);
    assert_eq!(scene.line_segments.len(), 2);
    assert_eq!(scene.marker_instances.len(), 3);
    assert!(
        scene
            .marker_instances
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
    assert_eq!(scene.marker_instances.len(), point_count);
    assert_eq!(scene.layer_ranges[0].marker, 0..point_count);
}

#[test]
fn native_prepared_scene_applies_series_color_and_opacity() {
    let mut input = native_render_input();
    input.series[0].color = Some([0.2, 0.4, 0.8, 0.9]);
    input.series[0].opacity = Some(0.35);
    let store = native_render_data_store();
    let layout = prepare_native_layout(&input, &store).unwrap();

    let scene = native_prepared_scene(&layout, &store, RenderMetrics::new(800, 400, 1.0)).unwrap();

    assert_eq!(scene.line_segments[0].color, [0.2, 0.4, 0.8, 0.35]);
}

#[test]
fn native_prepared_scene_routes_color_overrides_through_the_gpu_palette() {
    let mut input = native_render_input();
    input.series[0].color_override = Some([0.9, 0.1, 0.2, 1.0]);
    let store = native_render_data_store();
    let layout = prepare_native_layout(&input, &store).unwrap();

    let scene = native_prepared_scene(&layout, &store, RenderMetrics::new(800, 400, 1.0)).unwrap();

    assert_eq!(scene.palette.colors[0], [0.9, 0.1, 0.2, 1.0]);
    assert_eq!(scene.line_segments[0].color, [-1.0, 1.0, -1.0, 0.0]);
}

#[test]
fn native_series_styles_inherit_from_theme_and_allow_explicit_overrides() {
    let mut input = native_render_input();
    input.theme.palette = vec![[0.9, 0.1, 0.1, 1.0]];
    input.theme.marks.line.stroke = StrokeStyle {
        color: Some([0.1, 0.8, 0.2, 1.0]),
        width: Some(5.0),
        opacity: Some(0.5),
    };
    let store = native_render_data_store();

    let themed = prepare_native_layout(&input, &store).unwrap();
    assert_eq!(themed.series[0].line_width, 5.0);
    assert_eq!(themed.series[0].stroke_color, Some([0.1, 0.8, 0.2, 0.5]));

    input.series[0].stroke = StrokeStyle {
        color: Some([0.2, 0.3, 0.9, 1.0]),
        width: Some(3.0),
        opacity: Some(0.25),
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
    assert_eq!(scene.marker_instances.len(), 0);
    assert_eq!(scene.draw_groups.len(), 1);
    assert_eq!(scene.layer_ranges[0].solid, scene.draw_groups[0].data_solid);
    assert_eq!(
        scene.layer_ranges[0].solid.end - scene.layer_ranges[0].solid.start,
        12
    );
}

#[test]
fn native_prepared_scene_renders_bar_solids_from_registered_columns() {
    let mut input = native_render_input();
    input.series[0].mark = MarkKind::Bar;
    let store = native_render_data_store();
    let layout = prepare_native_layout(&input, &store).unwrap();

    let scene = native_prepared_scene(&layout, &store, RenderMetrics::new(800, 400, 1.0)).unwrap();

    assert_eq!(scene.line_segments.len(), 0);
    assert_eq!(scene.marker_instances.len(), 0);
    assert_eq!(scene.draw_groups.len(), 1);
    assert_eq!(scene.layer_ranges[0].solid, scene.draw_groups[0].data_solid);
    assert_eq!(
        scene.layer_ranges[0].solid.end - scene.layer_ranges[0].solid.start,
        12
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
        };
        let store = native_render_data_store();
        let layout = prepare_native_layout(&input, &store).unwrap();

        let scene =
            native_prepared_scene(&layout, &store, RenderMetrics::new(800, 400, 1.0)).unwrap();

        assert!(
            !scene.line_segments.is_empty(),
            "{mark:?} stroke is missing"
        );
        assert_eq!(scene.layer_ranges[0].line, 0..scene.line_segments.len());
        assert!(
            scene
                .line_segments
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
    assert_close(domain[0], 0.3934693402873666);
    assert_close(domain[1], 1.6065306597126334);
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
    let input = native_render_input();
    let store = native_render_data_store();
    let layout = prepare_native_layout(&input, &store).unwrap();
    let mut pan_cache = None;

    let proposal = native_axis_domain_proposal(
        &layout,
        &mut pan_cache,
        &NativeAxisDomainProposalRequest::Select {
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
fn native_pick_x_mode_uses_one_shared_anchor_x_across_series() {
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

    let pick = native_pick(
        &layout,
        &store,
        canvas_x,
        170.0,
        NativePickOptions {
            tolerance_px: 128.0,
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
    let input = native_render_input();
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
            tolerance_px: 1.0,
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
            tolerance_px: 1.0,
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

fn native_render_input() -> NativeRenderInput {
    NativeRenderInput {
        surface: Some(NativeRenderSurface {
            width: 800.0,
            height: 400.0,
            device_pixel_ratio: 1.0,
        }),
        data: NativeRenderData {
            row_count: 3,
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
                id: "timeAxis".to_string(),
                dimension: "x".to_string(),
                kind: AxisKind::Date,
                side: "bottom".to_string(),
                label: Some("Time".to_string()),
                tick_count: None,
                scale: NativeScaleSpec {
                    kind: NativeScaleType::Time,
                    ..NativeScaleSpec::default()
                },
            },
            NativeRenderAxis {
                id: "temperatureAxis".to_string(),
                dimension: "y".to_string(),
                kind: AxisKind::Number,
                side: "left".to_string(),
                label: None,
                tick_count: None,
                scale: NativeScaleSpec::default(),
            },
        ],
        panes: vec![NativeRenderPane {
            id: "main".to_string(),
            x_axes: vec!["timeAxis".to_string()],
            y_axes: vec!["temperatureAxis".to_string()],
        }],
        series: vec![NativeRenderSeries {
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
                },
            ),
            (
                "temperatureAxis".to_string(),
                NativeResolvedAxisDomain {
                    source: "data".to_string(),
                    domain: [10.0, 20.0],
                    source_detail: Some("data".to_string()),
                    contributors: vec!["temperature".to_string()],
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

fn set_fixed_axis_domain(input: &mut NativeRenderInput, axis_id: &str, domain: [f64; 2]) {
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
