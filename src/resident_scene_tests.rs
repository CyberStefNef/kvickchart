//! The rows that a growing chart adds to its scene must look as if they had been there before.
use super::*;
use crate::data_store_tests::{add_column, native_render_input, nearest};
use crate::test_numbers::noise;

const METRICS: RenderMetrics = RenderMetrics {
    width: 800,
    height: 400,
    device_pixel_ratio: 1.0,
};

struct Growing {
    input: NativeRenderInput,
    store: DataStore,
    layout: NativePreparedLayout,
}

impl Growing {
    fn new(change: impl FnOnce(&mut NativeRenderSeries), columns: [&[f64]; 3]) -> Self {
        Self::with(|input| change(&mut input.series[0]), columns)
    }

    fn with(change: impl FnOnce(&mut NativeRenderInput), columns: [&[f64]; 3]) -> Self {
        let mut input = native_render_input();
        let mut store = DataStore::default();
        input.data.fields.clear();
        change(&mut input);
        for (id, values) in ["time", "temperature", "low"].into_iter().zip(columns) {
            add_column(&mut input, &mut store, id, values.to_vec());
        }
        for series in &mut input.series {
            series.length = columns[0].len();
        }
        input.data.row_count = columns[0].len();
        let layout = prepare_native_layout(&input, &store).unwrap();
        store.mark_prepared();
        Self {
            input,
            store,
            layout,
        }
    }

    fn append(&mut self, columns: [&[f64]; 3]) {
        for (field, values) in self.input.data.fields.iter_mut().zip(columns) {
            self.store
                .append_numeric(field.field_id.clone(), values.to_vec())
                .unwrap();
            field.length += values.len();
        }
        for series in &mut self.input.series {
            series.length += columns[0].len();
        }
        self.input.data.row_count += columns[0].len();
        self.layout =
            prepare_native_layout_with_previous(&self.input, &self.store, Some(&self.layout))
                .unwrap();
        self.store.mark_prepared();
    }

    fn scene(
        &self,
        mut builder: NativeSceneBuilder,
        layout: &NativePreparedLayout,
    ) -> PreparedScene {
        assert!(builder.full_coverage);
        while !builder.step(layout, &self.store).unwrap() {}
        builder.scene
    }
}

/// The runs of a line as drawn, without what only pads them.
fn drawn_runs(points: &[[f32; 2]]) -> Vec<Vec<[f32; 2]>> {
    points
        .split(|point| point[1] == f32::MAX)
        .filter(|run| run.len() > 1)
        .map(|run| match run {
            [_, inner @ .., last] if inner.last() == Some(last) => inner.to_vec(),
            _ => run.to_vec(),
        })
        .collect()
}

fn height_at(from: [f32; 2], to: [f32; 2], x: f32) -> f32 {
    from[1] + (to[1] - from[1]) * ((x - from[0]) / (to[0] - from[0])).clamp(0.0, 1.0)
}

type Change = fn(&mut NativeRenderSeries);

#[test]
fn new_rows_continue_every_kind_of_resident_series() {
    const ROWS: usize = 900;
    const KNOWN: usize = 500;
    let cases: [(&str, Change); 7] = [
        ("line", |_| {}),
        ("line with markers", |series| series.show_markers = true),
        ("area", |series| series.mark = MarkKind::Area),
        ("band", |series| {
            series.mark = MarkKind::Area;
            series.baseline_field = Some("low".into());
        }),
        ("steps", |series| {
            series.mark = MarkKind::Area;
            series.curve = LineCurve::StepAfter;
        }),
        ("scatter", |series| series.mark = MarkKind::Scatter),
        ("unsorted scatter", |series| series.mark = MarkKind::Scatter),
    ];
    for (name, change) in cases {
        for gaps in [false, true] {
            for descending in [false, true] {
                let x: Vec<f64> = (0..ROWS)
                    .map(|i| match name {
                        "unsorted scatter" => noise(i * 3) * 1000.0,
                        _ if descending => -(i as f64),
                        _ => i as f64,
                    })
                    .collect();
                let y: Vec<f64> = (0..ROWS)
                    .map(|i| {
                        if gaps && noise(i + 7) < 0.1 && i + 3 != KNOWN && i + 2 != KNOWN {
                            f64::NAN
                        } else {
                            noise(i) * 10.0
                        }
                    })
                    .collect();
                let low: Vec<f64> = (0..ROWS).map(|i| -noise(i + 9)).collect();
                let part =
                    |range: Range<usize>| [&x[range.clone()], &y[range.clone()], &low[range]];
                let mut chart = Growing::new(change, part(0..KNOWN));
                let resident = chart.layout.clone();
                let base = chart.scene(NativeSceneBuilder::new(&resident, METRICS), &resident);
                chart.append(part(KNOWN..KNOWN + 1));
                chart.append(part(KNOWN + 1..ROWS));
                let live = chart.layout.clone();
                assert!(native_full_scene_extended(&resident, &live), "{name}");
                let extended = NativePreparedLayout {
                    scales: resident.scales.clone(),
                    panes: resident.panes.clone(),
                    ..live
                };
                let builder =
                    NativeSceneBuilder::for_new_rows(&extended, METRICS, vec![KNOWN]).unwrap();
                let tail = chart.scene(builder, &extended);
                assert_eq!(tail.draw_groups.len(), base.draw_groups.len());
                assert!(tail.solid_vertices.is_empty(), "the scene has the grid");

                // The same rows in one scene at the same scale.
                let builder =
                    NativeSceneBuilder::for_new_rows(&extended, METRICS, vec![0]).unwrap();
                let whole = chart.scene(builder, &extended);
                if name.contains("scatter") || name.contains("markers") {
                    let centers = |scene: &PreparedScene| -> Vec<[f32; 2]> {
                        scene.markers(0).map(|marker| marker.center).collect()
                    };
                    assert_eq!(
                        [centers(&base), centers(&tail)].concat(),
                        centers(&whole),
                        "{name}"
                    );
                }
                let series = &extended.series[0];
                let pixel = |index: usize| {
                    native_series_coordinate(&extended, series, index)
                        .map(|point| [point.canvas_x as f32, point.canvas_y as f32])
                };
                if name.starts_with("line") {
                    let [known, new] =
                        [&base, &tail].map(|scene| drawn_runs(&scene.resident_points));
                    let joint = pixel(KNOWN - 1).unwrap();
                    if pixel(KNOWN).is_some() {
                        assert_eq!(known.last().unwrap().last(), Some(&joint));
                        // A short piece of the last segment leads to it.
                        assert_eq!(new[0][1], joint);
                        let [dx, dy] = [0, 1].map(|axis| new[0][0][axis] - joint[axis]);
                        assert!(dx.hypot(dy) < 0.06);
                        assert_eq!(tail.resident_points[0], pixel(KNOWN - 2).unwrap());
                    }
                    for index in KNOWN..ROWS {
                        let Some([x, y]) = pixel(index) else {
                            continue;
                        };
                        let near = new.iter().flat_map(|run| run.windows(2)).any(|pair| {
                            let inside = (pair[0][0] - x) * (pair[1][0] - x) <= 0.0;
                            inside && (height_at(pair[0], pair[1], x) - y).abs() < 0.13
                        });
                        let alone = pixel(index - 1).is_none()
                            && (index + 1 == ROWS || pixel(index + 1).is_none());
                        assert!(near || alone, "{name} at {index}");
                    }
                    if !name.contains("markers") {
                        assert_eq!(
                            base.markers(0).count() + tail.markers(0).count(),
                            whole.markers(0).count(),
                            "a dot for each sample without neighbors"
                        );
                    }
                }
                if series.mark == MarkKind::Area {
                    // Without its first part, the area is the same one.
                    let corners = |scene: &PreparedScene| -> Vec<[f32; 6]> {
                        let fills = scene.fills.iter();
                        fills
                            .map(|fill| {
                                let [x0, x1] = fill.sides;
                                let [a, b, c, d] = fill.ends;
                                [x0, x1, a, b, c, d]
                            })
                            .collect()
                    };
                    let [known, new, whole] = [&base, &tail, &whole].map(corners);
                    if name == "steps" {
                        assert_eq!([known, new].concat(), whole);
                    } else {
                        let width = |fills: &[[f32; 6]]| -> f32 {
                            fills.iter().map(|fill| (fill[1] - fill[0]).abs()).sum()
                        };
                        let difference = width(&known) + width(&new) - width(&whole);
                        assert!(difference.abs() < 1e-3, "{name} {difference}");
                    }
                }
            }
        }
    }
}

fn cells(series: &mut NativeRenderSeries) {
    series.mark = MarkKind::Heatmap;
    series.options = Some(NativeMarkOptions {
        value: Some("low".into()),
        cell_width: Some(2.0),
        cell_height: Some(0.5),
        ..Default::default()
    });
}

/// The place of each cell between the colors of its layer.
fn cell_colors(scene: &PreparedScene, domain: [f64; 2]) -> Vec<f32> {
    let mut layer = scene.cell_layers[0].clone();
    layer.domain = domain;
    let [factor, summand] = layer.value_map();
    let cells = scene.cells.iter();
    cells.map(|cell| cell.value * factor + summand).collect()
}

#[test]
fn new_heatmap_cells_continue_the_resident_ones_and_stretch_their_colors() {
    const ROWS: usize = 3000;
    const KNOWN: usize = 2500;
    let x: Vec<f64> = (0..ROWS).map(|i| noise(i * 3) * 1000.0).collect();
    let y: Vec<f64> = (0..ROWS).map(|i| noise(i * 5 + 1) * 10.0).collect();
    let value: Vec<f64> = (0..ROWS)
        .map(|i| match i {
            7 | 2600 => f64::NAN,
            _ if i < KNOWN => noise(i),
            _ => noise(i) * 4.0 - 1.0,
        })
        .collect();
    let part = |range: Range<usize>| [&x[range.clone()], &y[range.clone()], &value[range]];
    let mut chart = Growing::new(cells, part(0..KNOWN));
    let resident = chart.layout.clone();
    let base = chart.scene(NativeSceneBuilder::new(&resident, METRICS), &resident);
    chart.append(part(KNOWN..ROWS));
    let live = chart.layout.clone();
    assert!(native_full_scene_extended(&resident, &live));
    let extended = NativePreparedLayout {
        scales: resident.scales.clone(),
        panes: resident.panes.clone(),
        ..live
    };
    let since = |rows| {
        let builder = NativeSceneBuilder::for_new_rows(&extended, METRICS, vec![rows]);
        chart.scene(builder.unwrap(), &extended)
    };
    let (tail, whole) = (since(KNOWN), since(0));
    assert_eq!((base.cells.len(), tail.cells.len()), (KNOWN - 1, 499));

    let centers = |scene: &PreparedScene| -> Vec<[f32; 2]> {
        scene.cells.iter().map(|cell| cell.center).collect()
    };
    assert_eq!([centers(&base), centers(&tail)].concat(), centers(&whole));
    let domain = tail.cell_layers[0].domain;
    assert!(domain[0] < -0.9 && domain[1] > 2.9);
    assert_ne!(base.cell_layers[0].domain, domain);
    let grown = [cell_colors(&base, domain), cell_colors(&tail, domain)].concat();
    for (index, (grown, whole)) in grown.iter().zip(cell_colors(&whole, domain)).enumerate() {
        let row = index + usize::from(index >= 7) + usize::from(index >= 2599);
        let expected = (value[row] - domain[0]) / (domain[1] - domain[0]);
        assert!((grown - whole).abs() < 1e-6);
        assert!((f64::from(whole) - expected).abs() < 1e-6, "{row}");
    }

    let layer = &whole.cell_layers[0];
    assert_eq!(layer.cells, 0..ROWS - 2);
    let mut next = 0;
    for cells in &layer.boxes {
        assert_eq!(cells.range.start, next);
        next = cells.range.end;
        for cell in &whole.cells[cells.range.clone()] {
            for axis in 0..2 {
                let half = layer.half_size[axis];
                assert!(cells.min[axis] <= cell.center[axis] - half);
                assert!(cells.max[axis] >= cell.center[axis] + half);
            }
        }
    }
    assert_eq!(next, ROWS - 2);
}

#[test]
fn levels_of_cells_end_where_a_large_surface_has_no_room_for_finer_ones() {
    // Most of the cells hide each other.
    const PLACES: usize = 500;
    const CELLS: usize = 6000;
    let places = |seed: usize, reach: f64| -> Vec<f64> {
        (0..CELLS)
            .map(|i| noise(i % PLACES * 3 + seed) * reach + i as f64 * 1e-7)
            .collect()
    };
    let large = |series: &mut NativeRenderSeries| {
        cells(series);
        let options = series.options.as_mut().unwrap();
        options.cell_width = Some(100.0);
        options.cell_height = Some(1.0);
    };
    let [x, y, value] = [places(0, 1000.0), places(1, 10.0), places(2, 1.0)];
    let chart = Growing::new(large, [&x, &y, &value]);
    let metrics = RenderMetrics::new(2400, 1200, 3.0);
    let mut builder = NativeSceneBuilder::new(&chart.layout, metrics);
    let mut steps = 0;
    while !builder.step(&chart.layout, &chart.store).unwrap() {
        steps += 1;
        assert!(steps < 1000, "the levels never end");
    }
    let levels = &builder.scene.cell_layers[0].levels;
    let scales: Vec<f32> = levels.iter().map(|level| level.scale).collect();
    assert_eq!(scales, [1.0, 2.0, 4.0, 8.0]);
}

#[test]
fn heatmap_cells_lie_where_their_rectangles_would() {
    let [x, y, value] = [[10.0, 20.0, 30.0], [10.0, 12.0, 20.0], [1.0, 2.0, 3.0]];
    let chart = Growing::new(cells, [&x, &y, &value]);
    let scene = chart.scene(
        NativeSceneBuilder::new(&chart.layout, METRICS),
        &chart.layout,
    );
    let mut builder = NativeSceneBuilder::for_viewport(&chart.layout, METRICS);
    while !builder.step(&chart.layout, &chart.store).unwrap() {}
    let rectangles = builder.scene.fills;
    assert_eq!((rectangles.len(), scene.cells.len()), (3, 3));
    let layer = &scene.cell_layers[0];
    // The one in the middle is not cut off by the edge of the pane.
    let (cell, fill) = (&scene.cells[1], &rectangles[1]);
    let [half_width, half_height] = layer.half_size;
    let expected = [
        cell.center[0] - half_width,
        cell.center[0] + half_width,
        cell.center[1] + half_height,
        cell.center[1] - half_height,
    ];
    let actual = [fill.sides[0], fill.sides[1], fill.ends[0], fill.ends[1]];
    for (a, b) in expected.into_iter().zip(actual) {
        assert!((a - b).abs() < 1e-5, "{expected:?} {actual:?}");
    }
}

#[test]
fn heatmaps_that_a_transform_cannot_show_are_built_for_each_view() {
    let [x, y, value] = [[1.0, 2.0, 3.0]; 3];
    let resident = |change: fn(&mut NativeRenderInput)| {
        let mut chart = Growing::new(cells, [&x, &y, &value]);
        change(&mut chart.input);
        let layout = prepare_native_layout(&chart.input, &chart.store).unwrap();
        let mut builder = NativeSceneBuilder::new(&layout, METRICS);
        let full = builder.full_coverage;
        while !builder.step(&layout, &chart.store).unwrap() {}
        assert_eq!(builder.scene.cells.is_empty(), !full);
        assert_eq!(builder.scene.fills.is_empty(), full);
        full
    };
    assert!(resident(|_| {}));
    // Equal steps of a value do not have the same size on this axis.
    assert!(!resident(
        |input| input.axes[1].scale.kind = NativeScaleType::Symlog
    ));
    fn set_colors(input: &mut NativeRenderInput, count: usize) {
        input.series[0].options.as_mut().unwrap().color_scale = Some(NativeColorScale {
            colors: vec![[0.5, 0.5, 0.5, 1.0]; count],
            domain: None,
        });
    }
    assert!(resident(|input| set_colors(input, 256)));
    // The shader has no room for more.
    assert!(!resident(|input| set_colors(input, 257)));
}

#[test]
fn other_changes_than_new_rows_need_another_scene() {
    let x: Vec<f64> = (0..20).map(f64::from).collect();
    let y: Vec<f64> = (0..20).map(noise).collect();
    let part = |range: Range<usize>| [&x[range.clone()], &y[range.clone()], &y[range]];
    let mut chart = Growing::new(|_| {}, part(0..10));
    let before = chart.layout.clone();
    chart.append(part(10..15));
    assert!(native_full_scene_extended(&before, &chart.layout));
    assert!(!native_full_scene_source_unchanged(&before, &chart.layout));
    let grown = chart.layout.clone();
    // A layout with fewer rows does not follow one with more.
    assert!(!native_full_scene_extended(&grown, &before));

    let mut colored = grown.clone();
    Arc::make_mut(&mut colored.series)[0].line_width += 1.0;
    assert!(!native_full_scene_extended(&before, &colored));

    // Other values of the same length, and then new rows behind them.
    let other: Vec<f64> = y[..15].iter().map(|value| value + 1.0).collect();
    chart
        .store
        .register_numeric("temperature".into(), other)
        .unwrap();
    chart.append(part(15..20));
    assert!(!native_full_scene_extended(&before, &chart.layout));
    assert!(!native_full_scene_extended(&grown, &chart.layout));

    // A backward step ends the order that lines need.
    let mut chart = Growing::new(|_| {}, part(0..10));
    let before = chart.layout.clone();
    chart.append(part(3..5));
    assert!(!native_full_scene_extended(&before, &chart.layout));

    // The last known sample shows as a dot, which must go once it has a neighbor.
    let gap = [f64::NAN];
    let mut chart = Growing::new(
        |_| {},
        [&x[..9], &[&y[..7], &gap, &y[8..9]].concat(), &y[..9]],
    );
    assert!(native_ends_with_dot(&chart.layout.series[0], 9));
    assert!(!native_ends_with_dot(&chart.layout.series[0], 8));
    chart.append(part(9..12));
    assert!(native_ends_with_dot(&chart.layout.series[0], 9));
    assert!(!native_ends_with_dot(&chart.layout.series[0], 11));
}

#[test]
fn a_line_that_goes_back_and_forth_keeps_every_sample_and_its_levels_stay_near_them() {
    const ROWS: usize = 20_000;
    let turns = |i: usize, speed: f64| i as f64 / ROWS as f64 * speed;
    let x: Vec<f64> = (0..ROWS)
        .map(|i| turns(i, 60.0).cos() + noise(i) * 0.002)
        .collect();
    let mut y: Vec<f64> = (0..ROWS)
        .map(|i| turns(i, 61.0).sin() + noise(i * 3 + 1) * 0.002)
        .collect();
    y[1000] = f64::NAN;
    let chart = Growing::new(|_| {}, [&x, &y, &y]);
    let layout = &chart.layout;
    let scene = chart.scene(NativeSceneBuilder::new(layout, METRICS), layout);
    let pixels: Vec<[f32; 2]> = (0..ROWS)
        .filter_map(|index| native_series_coordinate(layout, &layout.series[0], index))
        .map(|point| [point.canvas_x as f32, point.canvas_y as f32])
        .collect();
    let points = |range: &Range<usize>| &scene.resident_points[range.start..range.end + 3];
    let all = &scene.line_draws[0].range;
    assert_eq!(drawn_runs(points(all)).concat(), pixels);

    let levels = &scene.resident_lods[0];
    assert!(!levels.is_empty());
    for level in levels {
        let [scale, vertical] = level.max_scale;
        assert_eq!(scale, vertical);
        let runs = drawn_runs(points(&level.range));
        assert_eq!(runs.len(), 2);
        let kept: usize = runs.iter().map(Vec::len).sum();
        assert!(kept * 5 < pixels.len() * 4);
        for point in pixels.iter().step_by(97) {
            let distance = runs
                .iter()
                .flat_map(|run| run.windows(2))
                .map(|pair| {
                    let [dx, dy] = [0, 1].map(|axis| pair[1][axis] - pair[0][axis]);
                    let [px, py] = [0, 1].map(|axis| point[axis] - pair[0][axis]);
                    let part = (px * dx + py * dy) / (dx * dx + dy * dy).max(f32::MIN_POSITIVE);
                    let part = part.clamp(0.0, 1.0);
                    (px - dx * part).hypot(py - dy * part)
                })
                .fold(f32::INFINITY, f32::min);
            assert!(distance * scale < 0.38, "{distance} at scale {scale}");
        }
    }

    // The boxes cover each level without gaps, and each holds its points.
    let mut boxes = scene.resident_boxes[0].iter().peekable();
    for range in std::iter::once(all).chain(levels.iter().map(|level| &level.range)) {
        let mut next = range.start;
        while let Some(line) = boxes.next_if(|line| line.range.end <= range.end) {
            assert_eq!(line.range.start, next);
            next = line.range.end;
            for point in &scene.resident_points[line.range.start + 1..line.range.end + 2] {
                let inside =
                    (0..2).all(|axis| (line.min[axis]..=line.max[axis]).contains(&point[axis]));
                assert!(inside || point[1] == f32::MAX);
            }
        }
        assert_eq!(next, range.end);
    }
    assert!(boxes.next().is_none());
}

#[test]
fn an_index_of_points_gets_ready_in_steps_and_follows_new_rows() {
    const ROWS: usize = 150_000;
    let mixed = |index: usize| {
        ((index as f64 * 12.9898).sin() * 43_758.545_3)
            .fract()
            .abs()
    };
    let x: Vec<f64> = (0..ROWS).map(|row| mixed(row * 2)).collect();
    let y: Vec<f64> = (0..ROWS).map(|row| mixed(row * 2 + 1)).collect();
    let part = |range: Range<usize>| [&x[range.clone()], &y[range.clone()], &y[range]];
    let mut chart = Growing::new(
        |series| series.mark = MarkKind::Scatter,
        part(0..ROWS - 5000),
    );
    // The same points a second time, on an axis that needs an index of its own.
    let mut other = chart.input.series[0].clone();
    other.id = "other".into();
    other.y_axis = "logAxis".into();
    let mut axis = chart.input.axes[1].clone();
    axis.id = "logAxis".into();
    axis.scale.kind = NativeScaleType::Log;
    let domain = chart.input.axis_domains["temperatureAxis"].clone();
    chart.input.axis_domains.insert("logAxis".into(), domain);
    chart.input.axes.push(axis);
    chart.input.panes[0].y_axes.push("logAxis".into());
    chart.input.series_visibility.insert("other".into(), true);
    chart.input.series.push(other);
    chart.layout = prepare_native_layout(&chart.input, &chart.store).unwrap();
    let steps = (0..1000)
        .take_while(|_| chart.store.index_points_step(&chart.layout))
        .count();
    assert!((2..1000).contains(&steps), "{steps}");
    assert!(!chart.store.index_points_step(&chart.layout));

    let check = |chart: &Growing, at: [f64; 2]| {
        let [canvas_x, canvas_y] =
            [0, 1].map(|axis| interpolate_scale_position(at[axis], &chart.layout.scales[axis]));
        let picked = native_pick(
            &chart.layout,
            &chart.store,
            canvas_x,
            canvas_y,
            nearest(24.0),
        );
        // Point by point.
        let series = &chart.layout.series[0];
        let expected = native_pick_nearest_series_placement(
            &chart.layout,
            &chart.store,
            series,
            0..series.length,
            canvas_x,
            canvas_y,
            24.0,
        );
        assert_eq!(
            picked.items.first().map(|item| item.index),
            expected.map(|placement| placement.index)
        );
        picked.active
    };
    for row in [3, 77_777, ROWS - 5001] {
        assert!(check(&chart, [x[row], y[row]]));
    }
    chart.input.series.truncate(1);
    chart.append(part(ROWS - 5000..ROWS));
    assert!(!chart.store.index_points_step(&chart.layout), "still good");
    for row in [3, 77_777, ROWS - 4000, ROWS - 1] {
        assert!(check(&chart, [x[row], y[row]]));
    }
}

#[test]
fn a_pointer_far_from_all_points_finds_the_nearest() {
    // A ring, most of whose points lie at its left and right edge.
    let ring = |index: usize| {
        let angle = (index as f64 * 12.9898).sin() * 1000.0;
        let radius = 1.0 + 0.1 * noise(index);
        [angle.cos() * radius, angle.sin() * radius]
    };
    let points: Vec<_> = (0..40_000).map(ring).collect();
    let [x, y] = [0, 1].map(|axis| points.iter().map(|point| point[axis]).collect::<Vec<_>>());
    for mark in [MarkKind::Scatter, MarkKind::Line] {
        let mut chart = Growing::new(|series| series.mark = mark, [&x, &y, &y]);
        for (scale, domain) in [(0, [-1.5, 6.0]), (1, [-2.0, 2.0])] {
            chart.layout.scales[scale].domain = domain;
        }
        let layout = &chart.layout;
        let series = &layout.series[0];
        for at in [[0.0, 0.0], [0.1, 0.3], [1.3, 0.0], [5.0, 1.0], [2.0, -1.9]] {
            let [canvas_x, canvas_y] =
                [0, 1].map(|axis| interpolate_scale_position(at[axis], &layout.scales[axis]));
            for tolerance in [16.0, 700.0, f64::INFINITY] {
                let found = native_pick_nearest_series_placement_from_x_index(
                    layout,
                    &chart.store,
                    series,
                    canvas_x,
                    canvas_y,
                    tolerance,
                );
                let expected = native_pick_nearest_series_placement(
                    layout,
                    &chart.store,
                    series,
                    0..series.length,
                    canvas_x,
                    canvas_y,
                    tolerance,
                );
                assert_eq!(
                    found.map(|placement| placement.index),
                    expected.map(|placement| placement.index),
                    "{mark:?} {at:?} {tolerance}"
                );
            }
        }
    }
}

type ChartChange = fn(&mut NativeRenderInput);

/// Another series over the same rows.
fn add_series(input: &mut NativeRenderInput, change: impl FnOnce(&mut NativeRenderSeries)) {
    let mut series = input.series[0].clone();
    series.id = "other".into();
    series.y = "low".into();
    change(&mut series);
    input.series.push(series);
}

#[test]
fn points_stay_while_other_series_follow_the_view() {
    const ROWS: usize = 24_000;
    const LONG: usize = 220_000;
    let cases: [(&str, usize, ChartChange); 4] = [
        ("a long line with markers", LONG, |input| {
            input.series[0].show_markers = true;
        }),
        ("points and a dashed line", ROWS, |input| {
            add_series(input, |line| line.stroke.dash = Some(StrokeDash::Dash));
            input.series[0].mark = MarkKind::Scatter;
        }),
        ("bars and points", ROWS, |input| {
            add_series(input, |points| points.mark = MarkKind::Scatter);
            input.series[0].mark = MarkKind::Bar;
        }),
        ("points on a logarithmic axis", ROWS, |input| {
            input.series[0].mark = MarkKind::Scatter;
            input.axes[1].scale.kind = NativeScaleType::Log;
        }),
    ];
    for (name, rows, change) in cases {
        let known = rows - 1000;
        let x: Vec<f64> = (0..rows).map(|i| i as f64).collect();
        let y: Vec<f64> = (0..rows).map(|i| 20.0 + noise(i) * 900.0).collect();
        let low: Vec<f64> = (0..rows).map(|i| 5.0 + noise(i + 9)).collect();
        let part = |range: Range<usize>| [&x[range.clone()], &y[range.clone()], &low[range]];
        let mut chart = Growing::with(change, part(0..known));
        let resident = chart.layout.clone();
        let base = chart.scene(NativeSceneBuilder::new(&resident, METRICS), &resident);
        let points = |scene: &PreparedScene| -> usize {
            scene.point_layers.iter().map(PointLayer::len).sum()
        };
        assert_eq!(points(&base), known, "{name}");
        assert!(!native_view_is_cheaper(&resident), "{name}");

        // A narrow view. The points only move, and the rest is as in a scene of this view.
        let mut view = resident.clone();
        for (scale, domain) in view
            .scales
            .iter_mut()
            .zip([[4000.0, 4400.0], [100.0, 700.0]])
        {
            scale.domain = domain;
        }
        assert!(native_full_scene_reusable(&resident, &view), "{name}");
        let live = native_live_scene(&view, &chart.store, METRICS, None).unwrap();
        let mut builder = NativeSceneBuilder::for_viewport(&view, METRICS);
        while !builder.step(&view, &chart.store).unwrap() {}
        let fresh = builder.scene;
        assert_eq!(points(&live), 0, "{name}");
        let shapes = |scene: &PreparedScene| {
            [
                bytemuck::cast_slice::<_, u8>(&scene.solid_vertices).to_vec(),
                bytemuck::cast_slice(&scene.fills).to_vec(),
                bytemuck::cast_slice(&scene.line_segments).to_vec(),
                bytemuck::cast_slice(&scene.resident_points).to_vec(),
            ]
        };
        assert!(shapes(&live) == shapes(&fresh), "{name}");
        assert_eq!(live.draw_groups.len(), base.draw_groups.len(), "{name}");
        let previews = native_pane_axis_previews(&view, &resident.scales, &HashMap::new());
        let previews = previews.expect("a transform of the points");
        let layer = &base.point_layers[0];
        let group = &base.draw_groups[layer.group];
        let preview = previews.iter().find(|p| p.axes == group.axes).unwrap();
        let (scale, translate) = renderer::pane_axes::clip_transform(
            preview.scale,
            preview.translate_pixels,
            METRICS,
            METRICS,
        );
        let series = &view.series[layer.series];
        let mut compared = 0;
        for row in 4000..4400 {
            let Some(at) = native_series_coordinate(&view, series, row) else {
                continue;
            };
            let expected = [at.canvas_x as f32, at.canvas_y as f32];
            let near = layer.centers.iter().any(|center| {
                let clip = [0, 1].map(|axis| center[axis] * scale[axis] + translate[axis]);
                let pixel = [(clip[0] + 1.0) * 400.0, (1.0 - clip[1]) * 200.0];
                (pixel[0] - expected[0]).hypot(pixel[1] - expected[1]) < 0.1
            });
            assert!(near, "{name}: row {row} at {expected:?}");
            compared += 1;
        }
        assert_eq!(compared, 400);

        // New rows only add points. Nothing else is part of the resident scene.
        chart.append(part(known..rows));
        assert!(
            native_full_scene_extended(&resident, &chart.layout),
            "{name}"
        );
        let extended = NativePreparedLayout {
            scales: resident.scales.clone(),
            panes: resident.panes.clone(),
            ..chart.layout.clone()
        };
        let before = vec![known; extended.series.len()];
        let builder = NativeSceneBuilder::for_new_rows(&extended, METRICS, before).unwrap();
        let tail = chart.scene(builder, &extended);
        assert_eq!(points(&tail), rows - known, "{name}");
        assert!(tail.fills.is_empty() && tail.solid_vertices.is_empty());
        assert!(tail.line_segments.is_empty() && tail.resident_points.is_empty());
    }
}

#[test]
fn gaps_that_share_a_pixel_take_no_room_on_the_gpu() {
    const ROWS: usize = 60_000;
    let x: Vec<f64> = (0..ROWS).map(|i| i as f64).collect();
    // A gap after every second sample, a long one, and none.
    let y: Vec<f64> = (0..ROWS)
        .map(|i| match i {
            0..30_000 if i % 3 == 0 => f64::NAN,
            30_000..34_000 => f64::NAN,
            _ => (i as f64 / 9000.0).sin() * 10.0 + noise(i),
        })
        .collect();
    let chart = Growing::new(|_| {}, [&x, &y, &y]);
    let layout = &chart.layout;
    let scene = chart.scene(NativeSceneBuilder::new(layout, METRICS), layout);
    let points = |range: &Range<usize>| &scene.resident_points[range.start..range.end + 3];
    let all = drawn_runs(points(&scene.line_draws[0].range));
    assert_eq!(all.len(), 10_001);

    // The highest and the lowest pixel of each column.
    let columns = |runs: &[Vec<[f32; 2]>]| {
        let mut columns = vec![[f32::INFINITY, f32::NEG_INFINITY]; METRICS.width as usize + 1];
        for [x, y] in runs.iter().flatten() {
            let column = &mut columns[*x as usize];
            *column = [column[0].min(*y), column[1].max(*y)];
        }
        columns
    };
    let coarse = &scene.resident_lods[0][0];
    assert_eq!(coarse.max_scale[0], 1.0);
    let runs = drawn_runs(points(&coarse.range));
    assert_eq!(runs.len(), 2, "the long gap stays");
    let kept: usize = runs.iter().map(Vec::len).sum();
    assert!(kept < METRICS.width as usize * 40, "{kept}");
    for (column, (all, coarse)) in columns(&all).iter().zip(columns(&runs)).enumerate() {
        // A sample can lie an eighth of a pixel away, in the column beside.
        assert_eq!(all[0].is_finite(), coarse[0].is_finite(), "{column}");
        if all[0].is_finite() && column < 350 {
            assert!(
                (all[0] - coarse[0]).abs() < 3.0,
                "{column}: {all:?} {coarse:?}"
            );
            assert!(
                (all[1] - coarse[1]).abs() < 3.0,
                "{column}: {all:?} {coarse:?}"
            );
        }
    }
    // Closer up, each gap has its place again.
    let close = scene.resident_lods[0].last().expect("a level");
    let last = drawn_runs(points(&close.range)).len();
    assert!(close.max_scale[0] < 2.0 || last > 1000, "{last}");
}

/// The layout of `chart` with another x domain, as parts of all samples.
fn view_of(chart: &Growing, parts: [f64; 2]) -> NativePreparedLayout {
    let last = (chart.input.data.row_count - 1) as f64;
    let mut layout = chart.layout.clone();
    for scale in layout.scales.iter_mut().filter(|s| s.dimension == "x") {
        scale.domain = parts.map(|part| part * last);
    }
    layout
}

fn long_line() -> Growing {
    let x: Vec<f64> = (0..400_000).map(|i| i as f64).collect();
    let y: Vec<f64> = (0..400_000)
        .map(|i| (i as f64 * 1e-4).sin() * 20.0 + noise(i))
        .collect();
    Growing::with(
        |input| add_series(input, |series| series.id = "second".into()),
        [&x, &y, &y],
    )
}

#[test]
fn a_scene_of_one_view_serves_the_views_beside_it() {
    use crate::moving_view::ViewScene;
    let mut chart = long_line();
    let scene = |chart: &Growing, parts| ViewScene::new(view_of(chart, parts), METRICS, 10.0);
    let made = scene(&chart, [0.4, 0.6]);
    let stretch = |parts| made.stretch_for(&view_of(&chart, parts));
    assert!((stretch([0.4, 0.6]).unwrap() - 1.0).abs() < 1e-9);
    // It reaches half a view farther on both sides.
    assert!((stretch([0.45, 0.65]).unwrap() - 1.0).abs() < 1e-9);
    assert!(stretch([0.49, 0.71]).is_none());
    assert!(!made.is_near_edge(&view_of(&chart, [0.41, 0.61])));
    assert!(made.is_near_edge(&view_of(&chart, [0.48, 0.68])));
    // Its columns of pixels can be a bit wider or narrower.
    assert!((stretch([0.43, 0.57]).unwrap() - 0.2 / 0.14).abs() < 1e-6);
    assert!((stretch([0.36, 0.64]).unwrap() - 0.28 / 0.2).abs() < 1e-6);
    assert!(stretch([0.47, 0.53]).is_none());
    assert!(stretch([0.29, 0.71]).is_none());
    // Beyond the first sample there is nothing that it could lack.
    let start = scene(&chart, [0.0, 0.2]);
    assert!(start.stretch_for(&view_of(&chart, [-0.18, 0.02])).is_some());
    assert!(!start.is_near_edge(&view_of(&chart, [0.0, 0.2])));
    // A line at another height is a stretch as well, and other data needs another scene.
    let mut higher = view_of(&chart, [0.4, 0.6]);
    for scale in higher.scales.iter_mut().filter(|s| s.dimension == "y") {
        let [low, high] = scale.domain;
        scale.domain = [low, low + (high - low) * 3.0];
    }
    assert!(made.stretch_for(&higher).is_none());
    chart.append([&[400_000.0], &[0.0], &[0.0]]);
    assert!(made.stretch_for(&view_of(&chart, [0.4, 0.6])).is_none());
}

#[test]
fn lines_with_the_same_x_share_their_columns_of_pixels() {
    let chart = long_line();
    let layout = view_of(&chart, [0.2, 0.8]);
    let columns = |layout: &NativePreparedLayout, series: usize, visible| {
        let series = &layout.series[series];
        let scale = &layout.scales[series.x_scale_index];
        layout
            .pixel_columns(series, scale, true, 1.0, visible)
            .unwrap()
    };
    let first = columns(&layout, 0, 80_000..320_000);
    assert!(Arc::ptr_eq(&first, &columns(&layout, 1, 80_000..320_000)));
    assert!(!Arc::ptr_eq(&first, &columns(&layout, 1, 80_000..310_000)));
    // Another view of the same data has others.
    let other = view_of(&chart, [0.25, 0.75]);
    assert_ne!(first, columns(&other, 0, 80_000..320_000));
}

#[test]
fn a_dense_line_reaches_as_far_in_each_column_of_pixels_as_all_of_its_samples() {
    let chart = long_line();
    // From very many samples in a column of pixels to only a few.
    for parts in [[0.0, 1.0], [0.1, 0.9], [0.3, 0.6], [0.4, 0.5], [0.4, 0.45]] {
        let layout = view_of(&chart, parts);
        let series = &layout.series[0];
        let path = native_series_line_pixel_path(&layout, &chart.store, series, 1.0).unwrap();
        let NativeSeriesLinePath::Reduced(runs) = path else {
            panic!("a reduced path");
        };
        let mut drawn = HashMap::<i64, [f32; 2]>::new();
        for [x, y] in runs.iter().flatten() {
            let ends = drawn.entry(x.floor() as i64).or_insert([*y; 2]);
            *ends = [ends[0].min(*y), ends[1].max(*y)];
        }
        // The border of a column moves by up to an eighth of a pixel, so the samples that
        // surely lie inside have to show, and none that surely lie outside may.
        let access = native_series_coordinate_access(&layout, series);
        let [mut inner, mut outer] = [(); 2].map(|()| HashMap::<i64, [f64; 2]>::new());
        for point in (0..series.length)
            .filter_map(|index| native_series_coordinate_from_access(&access, index))
        {
            let (x, y) = (point.canvas_x, point.canvas_y);
            let add = |map: &mut HashMap<i64, [f64; 2]>, column| {
                let ends = map.entry(column).or_insert([y; 2]);
                *ends = [ends[0].min(y), ends[1].max(y)];
            };
            let [before, after] = [x - 0.13, x + 0.13].map(|x| x.floor() as i64);
            if before == after {
                add(&mut inner, before);
            }
            add(&mut outer, before);
            add(&mut outer, after);
        }
        let visible = layout.scales[series.x_scale_index].range;
        let mut checked = 0;
        for (column, drawn) in drawn {
            let place = column as f64;
            if place <= visible[0] + 1.0 || place >= visible[1] - 2.0 {
                continue;
            }
            let ([top, bottom], [highest, lowest]) = (inner[&column], outer[&column]);
            let [from, to] = drawn.map(f64::from);
            assert!(from <= top + 1e-3 && to >= bottom - 1e-3, "{column}");
            assert!(from >= highest - 1e-3 && to <= lowest + 1e-3, "{column}");
            checked += 1;
        }
        // All of them but the outermost.
        assert!(f64::from(checked) >= visible[1] - visible[0] - 5.0);
    }
}

/// Both layouts of a chart that gets the rows after `known`.
fn grow(
    change: impl FnOnce(&mut NativeRenderSeries),
    columns: [&[f64]; 3],
    known: usize,
) -> [NativePreparedLayout; 2] {
    let mut chart = Growing::new(change, columns.map(|values| &values[..known]));
    let before = chart.layout.clone();
    chart.append(columns.map(|values| &values[known..]));
    [before, chart.layout]
}

#[test]
fn the_rows_before_can_stay_until_a_scene_that_cannot_take_in_the_new_ones_is_ready() {
    let y: Vec<f64> = (0..2000).map(noise).collect();
    let sorted: Vec<f64> = (0..2000).map(f64::from).collect();
    let turning: Vec<f64> = sorted.iter().map(|x| (x - 1000.0).abs()).collect();
    // Up to the last row that is there, it goes on in one direction.
    let [before, after] = grow(|_| {}, [&turning, &y, &y], 900);
    assert!(!native_full_scene_extended(&before, &after));
    assert!(native_only_rows_added(&before, &after));

    // The first row that makes a tangle of an unsorted line.
    const TANGLE: usize = (1 << 20) + 1;
    let x: Vec<f64> = (0..TANGLE).map(noise).collect();
    let [before, after] = grow(|_| {}, [&x, &x, &x], TANGLE - 1);
    let is_tangle = |layout: &NativePreparedLayout| native_is_tangle(&layout.series[0]);
    assert_eq!([&before, &after].map(is_tangle), [false, true]);
    assert!(!native_full_scene_extended(&before, &after));
    assert!(native_only_rows_added(&before, &after));
    assert!(NativeSceneBuilder::quick(&after, METRICS).full_coverage);
}

/// A heatmap with one row of cells next to each other.
fn lane(rows: usize) -> Growing {
    let values: Vec<f64> = (0..rows).map(noise).collect();
    let mut chart = Growing::new(cells, [&values, &values, &values]);
    chart.store = DataStore::default();
    let store = &mut chart.store;
    store.register_range("time".into(), 0.0, 2.0, rows).unwrap();
    let height = "temperature";
    store.register_range(height.into(), 5.0, 0.0, rows).unwrap();
    store.register_numeric("low".into(), values).unwrap();
    for (field, [start, step]) in chart
        .input
        .data
        .fields
        .iter_mut()
        .zip([[0.0, 2.0], [5.0, 0.0]])
    {
        (field.start, field.step) = (Some(start), Some(step));
        field.kind = "range".into();
    }
    chart.layout = prepare_native_layout(&chart.input, &chart.store).unwrap();
    chart.store.mark_prepared();
    chart
}

#[test]
fn a_heatmap_keeps_its_cells_until_a_scene_of_the_larger_grid_is_ready() {
    let mut chart = lane(100);
    let before = chart.layout.clone();
    chart.store.append_range("time".into(), 20).unwrap();
    chart.store.append_range("temperature".into(), 20).unwrap();
    let new: Vec<f64> = (100..120).map(noise).collect();
    chart.store.append_numeric("low".into(), new).unwrap();
    for field in &mut chart.input.data.fields {
        field.length = 120;
    }
    chart.input.data.row_count = 120;
    chart.input.series[0].length = 120;
    let after =
        prepare_native_layout_with_previous(&chart.input, &chart.store, Some(&before)).unwrap();
    let grid = |layout: &NativePreparedLayout| {
        let data = native_marks::native_mark_series(layout, &layout.series[0]).unwrap();
        Arc::clone(data.grid.as_ref().expect("a grid"))
    };
    assert_eq!(
        [&before, &after].map(|layout| grid(layout).length),
        [100, 120]
    );
    assert!(!native_full_scene_extended(&before, &after));
    assert!(native_only_rows_added(&before, &after));
    assert!(!native_only_rows_added(&after, &before));
    // The same number of cells from another source.
    assert!(!native_only_rows_added(&lane(100).layout, &after));
}

#[test]
fn a_chart_does_not_go_on_with_older_rows_if_anything_else_has_changed() {
    let x: Vec<f64> = (0..20).map(f64::from).collect();
    let y: Vec<f64> = (0..20).map(noise).collect();
    let [before, after] = grow(|_| {}, [&x, &y, &y], 10);
    assert!(native_only_rows_added(&before, &after));
    assert!(!native_only_rows_added(&after, &before), "fewer rows");

    let changed = |change: fn(&mut NativePreparedLayout)| {
        let mut layout = after.clone();
        change(&mut layout);
        assert!(!native_only_rows_added(&before, &layout));
    };
    fn series(layout: &mut NativePreparedLayout) -> &mut Vec<NativePreparedSeries> {
        Arc::make_mut(&mut layout.series)
    }
    changed(|layout| series(layout)[0].line_width += 1.0);
    changed(|layout| series(layout)[0].color = Some([0.5; 4]));
    changed(|layout| series(layout)[0].mark = MarkKind::Scatter);
    changed(|layout| series(layout)[0].show_markers = true);
    changed(|layout| series(layout)[0].line_gaps = LineGaps::MissingOrNotPositive);
    changed(|layout| series(layout).clear());
    changed(|layout| {
        let second = series(layout)[0].clone();
        series(layout).push(second);
    });
    changed(|layout| layout.scales[0].scale.kind = NativeScaleType::Log);
    changed(|layout| layout.scales[1].scale.reverse = true);
    changed(|layout| layout.theme.background = Some([0.5; 4]));

    // Another view is no such change.
    let mut zoomed = after.clone();
    zoomed.scales[0].domain = [3.0, 4.0];
    assert!(native_only_rows_added(&before, &zoomed));

    // Other values of the same length, and then new rows behind them.
    let mut chart = Growing::new(|_| {}, [&x[..10], &y[..10], &y[..10]]);
    let before = chart.layout.clone();
    let other = y[..10].iter().map(|value| value + 1.0).collect();
    chart
        .store
        .register_numeric("temperature".into(), other)
        .unwrap();
    chart.append([&x[10..], &y[10..], &y[10..]]);
    assert!(!native_only_rows_added(&before, &chart.layout));
}

#[test]
fn older_rows_stand_in_the_view_of_the_new_ones() {
    let x: Vec<f64> = (0..20).map(f64::from).collect();
    let [before, mut after] = grow(|_| {}, [&x, &x, &x], 10);
    after.scales[0].domain = [3.0, 30.0];
    let shown = late_rows::older_rows(&before, &after);
    assert_eq!(shown.series[0].length, 10);
    assert_eq!(shown.scales, after.scales);
    assert!(native_full_scene_source_unchanged(&before, &shown));
    assert!(native_only_rows_added(&shown, &after));
}

/// `count` cells of which the view shows those up to `end`.
fn long_heatmap(count: usize, end: f64) -> Growing {
    let x: Vec<f64> = (0..count).map(|i| i as f64).collect();
    let y: Vec<f64> = (0..count).map(|i| (i % 100) as f64).collect();
    let mut chart = Growing::new(cells, [&x, &y, &y]);
    for scale in chart
        .layout
        .scales
        .iter_mut()
        .filter(|s| s.dimension == "x")
    {
        scale.domain = [0.0, end];
    }
    chart
}

#[test]
fn a_deep_zoom_waits_for_the_scene_of_all_cells() {
    // The first rows filled the view, and then the cells reached very far.
    let chart = long_heatmap(250_000, 10.0);
    let view = &chart.layout;
    assert!(!NativeSceneBuilder::quick(view, METRICS).full_coverage);
    let all = native_view_of_all(view).unwrap();
    assert!(NativeSceneBuilder::quick(&all, METRICS).full_coverage);
    assert_eq!(all.series[0].length, view.series[0].length);
    assert!(all.scales[0].domain[0] <= 0.0 && all.scales[0].domain[1] >= 249_999.0);
    assert_eq!(view.scales[0].domain, [0.0, 10.0]);
    // A line has its min/max envelopes for this.
    assert!(native_view_of_all(&view_of(&long_line(), [0.4, 0.4001])).is_none());
}

#[test]
fn a_scene_of_cells_serves_the_views_around_it_where_the_resident_one_has_too_few() {
    use crate::moving_view::ViewScene;
    let mut chart = long_heatmap(2000, 100.0);
    let view = |domain| {
        let mut view = chart.layout.clone();
        view.scales[0].domain = domain;
        view
    };
    let made_for = view([500.0, 600.0]);
    let made = ViewScene::new(made_for.clone(), METRICS, 10.0);
    let stretch = |domain| made.stretch_for(&view(domain));
    assert!((stretch([540.0, 590.0]).unwrap() - 2.0).abs() < 1e-9);
    // The edges stay empty for a moment.
    assert!((stretch([450.0, 650.0]).unwrap() - 2.0).abs() < 1e-9);
    assert!(stretch([540.0, 550.0]).is_none());

    let all = native_view_of_all(&chart.layout).unwrap();
    let mut layers = chart
        .scene(NativeSceneBuilder::new(&all, METRICS), &all)
        .cell_layers;
    let is_sparse =
        |layers: &[_], domain| native_cells_are_sparse(&view(domain), &all.scales, layers);
    assert!(!is_sparse(&layers, [500.0, 500.1]), "all cells are there");
    layers[0].limit = 2.0;
    assert!(!is_sparse(&layers, [500.0, 800.0]));
    assert!(is_sparse(&layers, [500.0, 600.0]));

    // It stays while a scene with new rows gets ready, but not for anything else.
    let same_view = |chart: &Growing| NativePreparedLayout {
        scales: made_for.scales.clone(),
        ..chart.layout.clone()
    };
    chart.append([&[2000.0], &[0.0], &[0.0]]);
    assert_eq!(made.stretch_for(&same_view(&chart)), Some(1.0));
    let mut other = same_view(&chart);
    Arc::make_mut(&mut other.series)[0].opacity = Some(0.5);
    assert_eq!(made.stretch_for(&other), None);
}

#[test]
fn a_tail_must_not_become_much_longer_than_its_scene() {
    use crate::resident_scene::ResidentTail;
    let mut chart = Growing::new(|_| {}, [&[0.0, 1.0], &[0.0, 1.0], &[0.0, 1.0]]);
    let tail = ResidentTail::after(&[2]);
    chart.append([&[2.0], &[0.0], &[0.0]]);
    assert!(!tail.is_too_long(&[2], &chart.layout));
    let x: Vec<f64> = (3..400_000).map(f64::from).collect();
    chart.append([&x, &x, &x]);
    assert!(tail.is_too_long(&[2], &chart.layout));
    // A scene with many rows has room for that.
    assert!(!tail.is_too_long(&[4_000_000], &chart.layout));
}
