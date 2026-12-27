//! Rows that are read from the columns, against plain ways to get the same.
use super::native_mark_rows::MarkReader;
use super::*;
use crate::data_store_tests::{native_render_input, set_fixed_axis_domain};
use crate::test_numbers::noise;

const METRICS: (u32, u32) = (800, 400);

/// A chart with one series per entry: its id, its x field, its y field and its options.
struct Chart {
    input: NativeRenderInput,
    store: DataStore,
}

impl Chart {
    fn new(mark: MarkKind, series: &[(&str, &str, &str, NativeMarkOptions)]) -> Self {
        let mut input = native_render_input();
        let template = input.series[0].clone();
        input.data.fields.clear();
        input.series = series
            .iter()
            .map(|(id, x, y, options)| {
                let mut next = template.clone();
                (next.id, next.x, next.y) = (id.to_string(), x.to_string(), y.to_string());
                next.mark = mark;
                next.options = Some(options.clone());
                next
            })
            .collect();
        input.series_visibility = series
            .iter()
            .map(|(id, ..)| (id.to_string(), true))
            .collect();
        for domain in input.axis_domains.values_mut() {
            domain.source = "data".into();
        }
        Self {
            input,
            store: DataStore::default(),
        }
    }

    fn column(mut self, id: &str, values: Vec<f64>) -> Self {
        self.append(&[(id, values)]);
        self
    }

    fn append(&mut self, columns: &[(&str, Vec<f64>)]) {
        for (id, values) in columns {
            if self.store.columns.contains_key(*id) {
                let values = values.clone();
                self.store.append_numeric(id.to_string(), values).unwrap();
            } else {
                self.store
                    .register_numeric(id.to_string(), values.clone())
                    .unwrap();
            }
            let length = self.store.column_length(id).unwrap();
            self.input.data.fields.retain(|field| field.field_id != *id);
            self.input.data.fields.push(NativeRenderDataField {
                field_id: id.to_string(),
                kind: "numeric".into(),
                length,
                start: None,
                step: None,
            });
            self.input.data.row_count = length;
            for series in &mut self.input.series {
                series.length = length;
            }
        }
    }

    fn view(&mut self, axis: &str, domain: [f64; 2]) {
        set_fixed_axis_domain(&mut self.input, axis, domain);
    }

    fn layout(&self) -> NativePreparedLayout {
        prepare_native_layout(&self.input, &self.store).unwrap()
    }

    fn error(&self) -> String {
        prepare_native_layout(&self.input, &self.store)
            .unwrap_err()
            .to_string()
    }
}

/// Every shape of the first series, as drawn: left, top, right, bottom in pixels, and the color.
fn shapes(layout: &NativePreparedLayout, store: &DataStore) -> Vec<([f64; 4], Color)> {
    let metrics = RenderMetrics::new(METRICS.0, METRICS.1, 1.0);
    let scene = native_prepared_scene(layout, store, metrics).unwrap();
    let x = |clip: f32| (f64::from(clip) + 1.0) * 0.5 * f64::from(METRICS.0);
    let y = |clip: f32| (1.0 - f64::from(clip)) * 0.5 * f64::from(METRICS.1);
    scene.fills[scene.layer_ranges[0].fill.clone()]
        .iter()
        .map(|fill| {
            let (a, b) = (y(fill.ends[0]), y(fill.ends[1]));
            // The scissor of the plot cuts off the rest of a rectangle with round corners.
            let [left, top, width, height] = layout.panes[0].rect;
            let rect = [
                x(fill.sides[0]).max(left),
                a.min(b).max(top),
                x(fill.sides[1]).min(left + width),
                a.max(b).min(top + height),
            ];
            (rect, fill.color)
        })
        .collect()
}

fn mark<'a>(layout: &'a NativePreparedLayout, id: &str) -> &'a NativeMarkSeriesData {
    &layout.mark_data.as_ref().unwrap().series[id]
}

fn options(change: impl FnOnce(&mut NativeMarkOptions)) -> NativeMarkOptions {
    let mut options = NativeMarkOptions::default();
    change(&mut options);
    options
}

fn some(name: &str) -> Option<String> {
    Some(name.to_string())
}

/// Values with gaps and with both signs.
fn values(rows: Range<usize>, seed: usize) -> Vec<f64> {
    rows.map(|row| match (row * 7 + seed) % 11 {
        0 => f64::NAN,
        1 => 0.0,
        _ => noise(row + seed * 1000) * 3.0 - 1.0,
    })
    .collect()
}

fn assert_same(a: &NativePreparedLayout, b: &NativePreparedLayout, id: &str) {
    let (a, b) = (mark(a, id), mark(b, id));
    let print = |data: &NativeMarkSeriesData| {
        let rows: Vec<_> = data
            .all_rows()
            .iter()
            .map(|row| (row.index, row.x, row.y, row.rect, row.values))
            .collect();
        let bounds = data.bounds.map(|b| [b.x_min, b.x_max, b.y_min, b.y_max]);
        format!("{rows:?} {bounds:?} {:?}", data.color_domain)
    };
    assert_eq!(print(a), print(b), "{id}");
    let (a, b) = (a.columns.as_ref().unwrap(), b.columns.as_ref().unwrap());
    let (x, y) = (MarkReader::new(a), MarkReader::new(b));
    let everywhere = [f64::NEG_INFINITY, f64::INFINITY];
    let places = |reader: &MarkReader<'_>| -> Vec<usize> {
        if a.mark == MarkKind::Heatmap {
            let mut cells: Vec<_> = reader.cells(everywhere, everywhere).collect();
            cells.sort_unstable();
            return cells;
        }
        let places = reader.places(everywhere[0], everywhere[1]);
        let rows = places.filter_map(|place| reader.row_at(place));
        rows.map(|row| row.index).collect()
    };
    assert_eq!(places(&x), places(&y), "{id}");
    let intervals = |reader: &MarkReader<'_>| -> Vec<usize> {
        let rows = interval_rows(reader, everywhere, everywhere);
        rows.map(|row| row.index).collect()
    };
    assert_eq!(intervals(&x), intervals(&y), "{id}");
    for below in [false, true] {
        for start in (0..a.length).step_by(37) {
            let part = start..(start + 300).min(a.length);
            let found = |reader: &MarkReader<'_>| {
                let found = reader.extremes(&part, below);
                found.map(|found| (found.low, found.high))
            };
            assert_eq!(found(&x), found(&y), "{id} {part:?} {below}");
        }
    }
}

type Stacked = (Vec<f64>, Vec<f64>);

/// The plain way to stack: a map from each category to its sums.
fn expected_stack(members: &[Stacked], percent: bool) -> Vec<Vec<Option<[f64; 2]>>> {
    let there = |category: f64, value: f64| category.is_finite() && value.is_finite();
    let mut totals: HashMap<(u64, bool), f64> = HashMap::new();
    for (categories, values) in members {
        for (category, value) in categories.iter().zip(values) {
            if there(*category, *value) {
                *totals
                    .entry((category.to_bits(), *value < 0.0))
                    .or_default() += value.abs();
            }
        }
    }
    let mut sums: HashMap<(u64, bool), f64> = HashMap::new();
    let mut stack = |(categories, values): &Stacked| {
        let rows = categories.iter().zip(values);
        rows.map(|(category, value)| {
            if !there(*category, *value) {
                return None;
            }
            let key = (category.to_bits(), *value < 0.0);
            let total = if percent { totals[&key] } else { 1.0 };
            let share = if total == 0.0 { 0.0 } else { value / total };
            let sum = sums.entry(key).or_default();
            let start = *sum;
            *sum += share;
            Some([start, *sum])
        })
        .collect()
    };
    members.iter().map(&mut stack).collect()
}

#[test]
fn stacks_match_a_plain_sum_for_each_category() {
    let count = 9000;
    let ascending: Vec<f64> = (0..count).map(|row| row as f64).collect();
    let mut mixed: Vec<f64> = ascending.iter().map(|row| (row * 7.0) % 9000.0).collect();
    mixed[17] = f64::NAN;
    // The same rows for all, in order and not, and every series with categories of its own.
    let cases = [
        [&ascending, &ascending, &ascending],
        [&mixed, &mixed, &mixed],
        [&ascending, &mixed, &ascending],
    ];
    for (case, categories) in cases.into_iter().enumerate() {
        for percent in [false, true] {
            let stack = options(|o| {
                o.stack = some("all");
                o.stack_mode = percent.then(|| "percent".to_string());
            });
            let own = case == 2;
            let x = |series: usize| {
                if own {
                    ["x0", "x1", "x2"][series]
                } else {
                    "x0"
                }
            };
            let mut chart = Chart::new(
                MarkKind::Bar,
                &[
                    ("a", x(0), "a", stack.clone()),
                    ("b", x(1), "b", stack.clone()),
                    ("c", x(2), "c", stack.clone()),
                ],
            );
            let mut members = Vec::new();
            for (series, id) in ["a", "b", "c"].into_iter().enumerate() {
                let mut values = values(0..count, series);
                if own && series == 1 {
                    // Half of the categories have no bar of this series.
                    values[count / 2..].fill(f64::NAN);
                }
                chart.append(&[(x(series), Vec::new()), (id, values.clone())]);
                if chart.store.column_length(x(series)) == Some(0) {
                    chart.append(&[(x(series), categories[series].clone())]);
                }
                members.push((categories[series].clone(), values));
            }
            let layout = chart.layout();
            let expected = expected_stack(&members, percent);
            let last_with = |row: usize, below: bool| {
                let category = members[0].0[row];
                (0..3).rev().find(|series| {
                    let (categories, values) = &members[*series];
                    let row = categories.iter().position(|other| *other == category);
                    row.is_some_and(|row| values[row] != 0.0 && (values[row] < 0.0) == below)
                        && row.is_some_and(|row| values[row].is_finite())
                })
            };
            for (series, id) in ["a", "b", "c"].into_iter().enumerate() {
                let data = mark(&layout, id);
                for (row, expected) in expected[series].iter().enumerate() {
                    let found = data.row(row).map(|row| [row.values[1], row.values[2]]);
                    assert_eq!(found, *expected, "{case} {percent} {id} {row}");
                }
                if !own && series == 0 {
                    for row in (0..count).step_by(97) {
                        let Some(found) = data.row(row) else { continue };
                        let top = found.y != 0.0 && last_with(row, found.y < 0.0) == Some(0);
                        assert_eq!(found.values[3] == 1.0, top, "{case} {percent} {row}");
                    }
                }
            }
        }
    }
}

#[test]
fn appended_rows_give_the_same_marks_as_all_rows_at_once() {
    let bars = |change: fn(&mut NativeMarkOptions)| {
        options(|o| {
            o.stack = some("all");
            change(o);
        })
    };
    let candle = options(|o| (o.open, o.low, o.high) = (some("mid"), some("low"), some("high")));
    let boxes = options(|o| {
        (o.low, o.q1, o.q3, o.high) = (some("low"), some("mid"), some("top"), some("high"));
    });
    let cells = options(|o| {
        (o.value, o.cell_width, o.cell_height) = (some("mid"), Some(1.0), Some(1.0));
    });
    let interval = options(|o| o.x2 = some("end"));
    let cases = [
        (MarkKind::Bar, bars(|_| {})),
        (MarkKind::Bar, bars(|o| o.stack_mode = some("percent"))),
        (MarkKind::Bar, options(|o| o.band_width = Some(0.5))),
        (MarkKind::Candlestick, candle.clone()),
        (MarkKind::Errorbar, candle),
        (MarkKind::Boxplot, boxes),
        (MarkKind::Heatmap, cells),
        (MarkKind::Interval, interval),
    ];
    // In order, with a missing place, with a late row now and then, and backwards.
    let place = |order: usize, row: usize| match (order, row % 500) {
        (1, 250) => f64::NAN,
        (2, 250) => row as f64 - 100.5,
        (3, _) => 9000.0 - row as f64,
        _ => row as f64,
    };
    for (kind, options) in cases {
        for order in 0..4 {
            let columns = |rows: Range<usize>| -> Vec<(&str, Vec<f64>)> {
                let x: Vec<f64> = rows.clone().map(|row| place(order, row)).collect();
                let of = |offset: f64| -> Vec<f64> {
                    let rows = rows.clone();
                    rows.map(|row| (row as f64 * 0.01).sin() * 5.0 + noise(row) + offset)
                        .collect()
                };
                let y = if kind == MarkKind::Interval {
                    rows.clone().map(|row| (row * 5 % 7) as f64).collect()
                } else if kind == MarkKind::Bar {
                    values(rows.clone(), 3)
                } else {
                    of(1.0)
                };
                vec![
                    (
                        "end",
                        x.iter().map(|x| x + noise(rows.start) * 30.0).collect(),
                    ),
                    ("x", x),
                    ("y", y),
                    ("other", values(rows.clone(), 5)),
                    ("low", of(-1.0)),
                    ("mid", of(0.5)),
                    ("top", of(1.5)),
                    ("high", of(3.0)),
                ]
            };
            let series = [
                ("a", "x", "y", options.clone()),
                ("b", "x", "other", options.clone()),
            ];
            let series = &series[..if kind == MarkKind::Bar { 2 } else { 1 }];
            let mut growing = Chart::new(kind, series);
            growing.append(&columns(0..3000));
            let mut layout = growing.layout();
            growing.store.mark_prepared();
            let mut rows = 3000;
            for more in [1, 1, 700, 1, 4500] {
                growing.append(&columns(rows..rows + more));
                rows += more;
                layout = prepare_native_layout_with_previous(
                    &growing.input,
                    &growing.store,
                    Some(&layout),
                )
                .unwrap();
                growing.store.mark_prepared();
            }
            let mut whole = Chart::new(kind, series);
            whole.append(&columns(0..rows));
            // Each part of the end column has its own shift, so take the values as they are.
            let ends = growing.store.numeric_values("end").unwrap();
            whole.store = DataStore::default();
            for (id, values) in columns(0..rows) {
                let values = if id == "end" { ends.clone() } else { values };
                whole.append(&[(id, values)]);
            }
            let expected = whole.layout();
            for (id, ..) in series {
                assert_same(&layout, &expected, id);
            }
            if order == 0 {
                let data = mark(&layout, "a");
                assert!(data.columns.as_ref().unwrap().is_sorted());
            }
        }
    }
}

#[test]
fn cells_are_found_wherever_and_whenever_they_come() {
    let size = options(|o| {
        o.value = some("value");
        (o.cell_width, o.cell_height) = (Some(2.5), Some(0.5));
    });
    // In order, column by column, row by row, and without any order.
    let place = |order: usize, row: usize| match order {
        0 => [(row / 40) as f64, (row % 40) as f64],
        1 => [(row % 90) as f64, (row / 90) as f64],
        _ => [(noise(row) * 1e4).round() / 1e2, noise(row * 3 + 1) * 100.0],
    };
    for order in 0..3 {
        for gaps in [false, true] {
            let columns = |rows: Range<usize>| {
                let at = |axis: usize| -> Vec<f64> {
                    let there = |row: usize| !gaps || !(row * 5 + axis).is_multiple_of(13);
                    let value = |row| match axis {
                        2 => noise(row + 9),
                        _ => place(order, row)[axis],
                    };
                    let rows = rows.clone();
                    rows.map(|row| if there(row) { value(row) } else { f64::NAN })
                        .collect()
                };
                [("x", at(0)), ("y", at(1)), ("value", at(2))]
            };
            let series = [("a", "x", "y", size.clone())];
            let mut chart = Chart::new(MarkKind::Heatmap, &series);
            chart.append(&columns(0..2000));
            let mut layout = chart.layout();
            chart.store.mark_prepared();
            let mut rows = 2000;
            let mut waited = 0;
            for more in [1, 300, 1, 3000, 900, 2, 200] {
                chart.append(&columns(rows..rows + more));
                rows += more;
                let previous = Some(&layout);
                layout = prepare_native_layout_with_previous(&chart.input, &chart.store, previous)
                    .unwrap();
                chart.store.mark_prepared();
                let cells = mark(&layout, "a").columns.as_ref().unwrap();
                waited = waited.max(cells.recent_cells());
                assert!(cells.recent_cells() <= 4096);

                let [x, y, value] = columns(0..rows).map(|(_, values)| values);
                for (x_domain, y_domain) in [
                    ([-1e9, 1e9], [-1e9, 1e9]),
                    ([20.0, 20.0], [20.0, 20.0]),
                    ([3.0, 40.0], [30.2, 31.0]),
                    ([200.0, 300.0], [0.0, 10.0]),
                ] {
                    let mut found: Vec<_> =
                        MarkReader::new(cells).cells(x_domain, y_domain).collect();
                    found.sort_unstable();
                    let within = |value: f64, [from, to]: [f64; 2], half: f64| {
                        value >= from - half && value <= to + half
                    };
                    let expected: Vec<_> = (0..rows)
                        .filter(|row| {
                            value[*row].is_finite()
                                && within(x[*row], x_domain, 1.25)
                                && within(y[*row], y_domain, 0.25)
                        })
                        .collect();
                    assert_eq!(found, expected, "{order} {gaps} {rows} {x_domain:?}");
                }
            }
            assert_eq!(waited > 0, order > 0 || gaps);

            // Neither a cell from the start nor one of the last ones may come again.
            // (Rows 1 and 14, 27… have all three values.)
            for row in [1003, rows - 3].map(|row| row / 13 * 13 + 1) {
                let mut again = Chart::new(MarkKind::Heatmap, &series);
                again.append(&columns(0..rows - 1));
                let before = again.layout();
                again.store.mark_prepared();
                again.append(&columns(rows - 1..rows));
                let before =
                    prepare_native_layout_with_previous(&again.input, &again.store, Some(&before))
                        .unwrap();
                again.store.mark_prepared();
                again.append(&columns(row..row + 1));
                let error =
                    prepare_native_layout_with_previous(&again.input, &again.store, Some(&before))
                        .unwrap_err()
                        .to_string();
                assert!(
                    error.contains("Duplicate heatmap cell"),
                    "{order} {row} {error}"
                );
            }
        }
    }
}

#[test]
fn the_uppermost_of_many_scattered_cells_is_picked() {
    const ROWS: usize = 20_000;
    let size = options(|o| {
        o.value = some("value");
        (o.cell_width, o.cell_height) = (Some(1.0), Some(2.0));
    });
    // `noise` alone would leave them on a few lines.
    let mixed = |index: usize| {
        ((index as f64 * 12.9898).sin() * 43_758.545_3)
            .fract()
            .abs()
    };
    let x: Vec<f64> = (0..ROWS).map(|row| mixed(row) * 100.0).collect();
    let y: Vec<f64> = (0..ROWS).map(|row| mixed(row * 7 + 1) * 100.0).collect();
    let chart = Chart::new(MarkKind::Heatmap, &[("a", "x", "y", size)])
        .column("x", x.clone())
        .column("y", y.clone())
        .column("value", values(0..ROWS, 3));
    let layout = chart.layout();
    let cells = MarkReader::new(mark(&layout, "a").columns.as_ref().unwrap());
    let pane = &layout.panes[0];
    let mut hits = 0;
    for attempt in 0..100 {
        let at = [mixed(attempt * 11) * 100.0, mixed(attempt * 13 + 5) * 100.0];
        let [canvas_x, canvas_y] =
            [0, 1].map(|axis| interpolate_scale_position(at[axis], &layout.scales[axis]));
        let picked = native_extended_pick(&layout, pane, canvas_x, canvas_y, 0.0);
        let covers = |row: &usize| {
            (x[*row] - at[0]).abs() <= 0.5
                && (y[*row] - at[1]).abs() <= 1.0
                && cells.row(*row).is_some()
        };
        let expected = (0..ROWS).rev().find(covers);
        assert_eq!(picked.map(|picked| picked.item.index), expected);
        hits += usize::from(expected.is_some());
    }
    assert!(hits > 50);
}

#[test]
fn a_changed_value_is_not_mistaken_for_more_rows() {
    let stack = options(|o| o.stack = some("all"));
    let series = [("a", "x", "a", stack.clone()), ("b", "x", "b", stack)];
    let mut chart = Chart::new(MarkKind::Bar, &series)
        .column("x", vec![0.0, 1.0, 2.0])
        .column("a", vec![1.0, 2.0, 3.0])
        .column("b", vec![4.0, 5.0, 6.0]);
    let before = chart.layout();
    chart.store.mark_prepared();
    chart
        .store
        .register_numeric("a".into(), vec![9.0, 9.0, 9.0])
        .unwrap();
    chart.append(&[("x", vec![3.0]), ("a", vec![1.0]), ("b", vec![1.0])]);
    let after =
        prepare_native_layout_with_previous(&chart.input, &chart.store, Some(&before)).unwrap();
    assert_eq!(mark(&after, "b").row(0).unwrap().values[1..3], [9.0, 13.0]);
    assert_eq!(mark(&after, "b").row(3).unwrap().values[1..3], [1.0, 2.0]);
}

#[test]
fn wrong_rows_are_named_wherever_they_come() {
    let bar = options(|o| o.stack = some("all"));
    let chart = |x: Vec<f64>| {
        let y = vec![1.0; x.len()];
        Chart::new(MarkKind::Bar, &[("a", "x", "y", bar.clone())])
            .column("x", x)
            .column("y", y)
    };
    for x in [vec![0.0, 1.0, 1.0], vec![3.0, 1.0, 2.0, 1.0]] {
        assert!(chart(x).error().contains("duplicate categories"));
    }
    let mut growing = chart(vec![0.0, 1.0]);
    let before = growing.layout();
    growing.store.mark_prepared();
    growing.append(&[("x", vec![1.0]), ("y", vec![1.0])]);
    let result = prepare_native_layout_with_previous(&growing.input, &growing.store, Some(&before));
    let error = result.unwrap_err().to_string();
    assert!(error.contains("duplicate categories"), "{error}");

    let candle = options(|o| (o.open, o.low, o.high) = (some("y"), some("low"), some("high")));
    let error = Chart::new(MarkKind::Candlestick, &[("a", "x", "y", candle)])
        .column("x", (0..5000).map(f64::from).collect())
        .column("y", vec![1.0; 5000])
        .column("low", vec![0.0; 5000])
        .column(
            "high",
            (0..5000).map(|row| f64::from(row != 4321) * 2.0).collect(),
        )
        .error();
    assert_eq!(error, "Invalid interval ordering in series a row 4321");
}

/// The pixels whose centers any of the shapes cover, for each column of pixels.
fn covered(shapes: &[([f64; 4], Color)]) -> Vec<Vec<bool>> {
    let mut pixels = vec![vec![false; METRICS.1 as usize]; METRICS.0 as usize];
    for ([left, top, right, bottom], _) in shapes {
        let span = |from: f64, to: f64, end: u32| {
            let first = (from - 0.5).ceil().max(0.0) as usize;
            let last = (to - 0.5).ceil().clamp(0.0, f64::from(end)) as usize;
            first.min(last)..last
        };
        for column in &mut pixels[span(*left, *right, METRICS.0)] {
            column[span(*top, *bottom, METRICS.1)].fill(true);
        }
    }
    pixels
}

fn position(layout: &NativePreparedLayout, axis: &str, value: f64) -> f64 {
    let scale = layout.scales.iter().find(|scale| scale.axis_id == axis);
    interpolate_scale_position(value, scale.unwrap())
}

#[test]
fn dense_bars_show_the_reach_of_every_column_of_pixels() {
    let count = 60_000;
    let stack = options(|o| o.stack = some("all"));
    let mut b: Vec<f64> = (0..count).map(|row| 1.0 + noise(row)).collect();
    // One tall bar, one deep one and a stretch without any.
    (b[31_234], b[44_444]) = (30.0, -20.0);
    b[10_000..11_000].fill(f64::NAN);
    for horizontal in [false, true] {
        let series = [
            ("b", "x", "b", stack.clone()),
            ("a", "x", "a", stack.clone()),
        ];
        let mut chart = Chart::new(MarkKind::Bar, &series)
            .column("x", (0..count).map(|row| row as f64).collect())
            .column("b", b.clone())
            .column("a", (0..count).map(|row| noise(row + 9)).collect());
        let mut axes = ["timeAxis", "temperatureAxis"];
        if horizontal {
            axes.reverse();
            for series in &mut chart.input.series {
                std::mem::swap(&mut series.x, &mut series.y);
                series.options.as_mut().unwrap().orientation = some("horizontal");
            }
        }
        chart.view(axes[0], [-0.5, count as f64 - 0.5]);
        chart.view(axes[1], [-25.0, 40.0]);
        let layout = chart.layout();
        let drawn = shapes(&layout, &chart.store);
        let pixels = layout.panes[0].rect[2 + usize::from(horizontal)] as usize;
        assert!(drawn.len() <= pixels * 2 + 2, "{}", drawn.len());
        let covered = covered(&drawn);
        // Whether the bar of a row, or one next to it, covers the pixel at a value.
        let shows = |row: usize, value: f64| {
            let along = position(&layout, axes[0], row as f64) as usize;
            let across = position(&layout, axes[1], value) as usize;
            [along - 1, along, along + 1].iter().any(|along| {
                if horizontal {
                    covered[across][*along]
                } else {
                    covered[*along][across]
                }
            })
        };
        for (row, end) in [(31_234, 30.0), (44_444, -20.0), (30_000, 1.0)] {
            assert!(shows(row, end * 0.97), "{horizontal} {row}");
            assert!(shows(row, end * 0.5), "{horizontal} {row}");
            assert!(
                !shows(row, end * 1.1 + end.signum() * 1.5),
                "{horizontal} {row}"
            );
        }
        assert!(!shows(10_500, 0.5));
    }
}

#[test]
fn cells_of_a_large_batch_get_their_order_with_its_last_part() {
    let value = options(|o| {
        o.value = some("value");
        (o.cell_width, o.cell_height) = (Some(1.0), Some(1.0));
    });
    let columns = |rows: Range<usize>| {
        let at = |axis: usize| -> Vec<f64> {
            let value = |row: usize| noise(row * 3 + axis) * 100.0;
            rows.clone().map(value).collect()
        };
        [("x", at(0)), ("y", at(1)), ("value", at(2))]
    };
    let mut chart = Chart::new(MarkKind::Heatmap, &[("a", "x", "y", value)]);
    chart.append(&columns(0..500));
    let mut layout = chart.layout();
    chart.store.mark_prepared();
    let found = |layout: &NativePreparedLayout| {
        let cells = mark(layout, "a").columns.as_ref().unwrap();
        let everywhere = [-1e9, 1e9];
        let mut found: Vec<_> = MarkReader::new(cells)
            .cells(everywhere, everywhere)
            .collect();
        found.sort_unstable();
        (found, cells.has_order())
    };
    // More memory may turn out to be missing, so the last part can also bring nothing.
    let mut rows = 500;
    for (more, arriving) in [(700, true), (40, true), (0, false), (900, true), (3, false)] {
        chart.append(&columns(rows..rows + more));
        let known = if arriving {
            found(&layout).0.len()
        } else {
            rows + more
        };
        rows += more;
        chart.input.data.arriving = arriving;
        layout =
            prepare_native_layout_with_previous(&chart.input, &chart.store, Some(&layout)).unwrap();
        chart.store.mark_prepared();
        assert_eq!(found(&layout), ((0..known).collect(), !arriving), "{rows}");
    }
}

/// The intervals of three lanes, each on its own and at least a pixel wide.
fn every_interval(
    layout: &NativePreparedLayout,
    rows: Range<usize>,
    ends: impl Fn(usize) -> [f64; 2],
) -> Vec<([f64; 4], Color)> {
    let pane = layout.panes[0].rect;
    rows.filter(|row| ends(*row)[1].is_finite())
        .map(|row| {
            let [left, right] = ends(row).map(|x| position(layout, "timeAxis", x));
            let lane = (row % 3) as f64;
            let [bottom, top] =
                [lane - 0.4, lane + 0.4].map(|y| position(layout, "temperatureAxis", y));
            let (left, right) = (left.max(pane[0]), right.max(left + 1.0));
            ([left, top, right.min(pane[0] + pane[2]), bottom], [0.0; 4])
        })
        .filter(|([left, _, right, _], _)| left < right)
        .collect()
}

#[test]
fn live_intervals_leave_the_rest_of_their_lane_as_it_is() {
    let ends = |row: usize| {
        let start = row as f64 + noise(row) * 0.9;
        let length = if row.is_multiple_of(5000) {
            900.0
        } else {
            2.5 + noise(row + 7) * 3.0
        };
        [start, start + length]
    };
    let columns = |rows: Range<usize>| {
        let of = |value: &dyn Fn(usize) -> f64| rows.clone().map(value).collect::<Vec<_>>();
        [
            ("x", of(&|row| ends(row)[0])),
            ("lane", of(&|row| (row % 3) as f64)),
            ("end", of(&|row| ends(row)[1])),
        ]
    };
    let series = [("a", "x", "lane", options(|o| o.x2 = some("end")))];
    let mut chart = Chart::new(MarkKind::Interval, &series);
    let mut layout: Option<NativePreparedLayout> = None;
    let (mut count, mut kept) = (0, 0);
    for more in [40_000, 1, 1, 3, 40, 1, 700, 1, 1, 9000, 1, 1] {
        chart.append(&columns(count..count + more));
        count += more;
        chart.view("timeAxis", [0.0, count as f64]);
        let next = prepare_native_layout_with_previous(&chart.input, &chart.store, layout.as_ref())
            .unwrap();
        chart.store.mark_prepared();
        let drawn = covered(&shapes(&next, &chart.store));
        let all = covered(&every_interval(&next, 0..count, ends));
        for (x, (drawn, all)) in drawn.iter().zip(&all).enumerate() {
            assert_eq!(drawn, all, "{count} {x}");
        }
        let known = |layout: &NativePreparedLayout| {
            let columns = mark(layout, "a").columns.as_ref().unwrap();
            columns.shown_lanes()
        };
        if let Some(before) = &layout {
            let (before, now) = (known(before), known(&next));
            let same = before.iter().zip(&now).all(|(a, b)| Arc::ptr_eq(a, b));
            kept += usize::from(same);
            // Such a batch makes room for itself.
            assert!(!same || more < 700, "{count}");
        }
        layout = Some(next);
    }
    // Now and then a row opens another column of pixels.
    assert!(kept >= 5, "{kept}");
}

#[test]
fn dense_intervals_cover_what_all_of_them_cover() {
    let count = 40_000;
    let place = |row: usize| row as f64 + noise(row) * 40.0;
    let length = |row: usize| match row {
        20_000 => 5000.0,
        _ if (25_000..31_000).contains(&row) => f64::NAN,
        _ => 0.1 + noise(row + 7) * 3.0,
    };
    let series = [("a", "x", "lane", options(|o| o.x2 = some("end")))];
    let mut chart = Chart::new(MarkKind::Interval, &series)
        .column("x", (0..count).map(place).collect())
        .column("lane", (0..count).map(|row| (row % 3) as f64).collect())
        .column(
            "end",
            (0..count).map(|row| place(row) + length(row)).collect(),
        );
    for view in [[0.0, 40_000.0], [18_000.0, 34_000.0]] {
        chart.view("timeAxis", view);
        let layout = chart.layout();
        let drawn = shapes(&layout, &chart.store);
        // They touch, so those of a lane are drawn as one.
        assert!(drawn.len() < 20, "{}", drawn.len());
        let all = every_interval(&layout, 0..count, |row| {
            [place(row), place(row) + length(row)]
        });
        let (drawn, all) = (covered(&drawn), covered(&all));
        for (x, (drawn, all)) in drawn.iter().zip(&all).enumerate() {
            assert_eq!(drawn, all, "{view:?} {x}");
        }
    }
}

#[test]
fn dense_intervals_only_merge_with_neighbors_of_the_same_color() {
    let count = 40_000;
    let options = options(|o| {
        (o.x2, o.color_field) = (some("end"), some("state"));
        o.colors = vec![[1.0, 0.0, 0.0, 1.0], [0.0, 0.0, 1.0, 1.0]];
    });
    // The state changes every 4,000 rows. A single row in between has the other one.
    let state = |row: usize| ((row / 4000 + usize::from(row == 21_999)) % 2) as f64;
    let mut chart = Chart::new(MarkKind::Interval, &[("a", "x", "lane", options)])
        .column("x", (0..count).map(|row| row as f64).collect())
        .column("lane", vec![0.0; count])
        .column("end", (0..count).map(|row| row as f64 + 1.0).collect())
        .column("state", (0..count).map(state).collect());
    chart.view("timeAxis", [0.0, count as f64]);
    let layout = chart.layout();
    let drawn = shapes(&layout, &chart.store);
    assert!((10..=14).contains(&drawn.len()), "{}", drawn.len());
    let at = |row: f64| position(&layout, "timeAxis", row);
    for row in (0..count).step_by(500).map(|row| row + 250) {
        let x = at(row as f64 + 0.5);
        let shown = drawn.iter().rev();
        let mut shown = shown.filter(|([left, _, right, _], _)| *left <= x && x < *right);
        let color = shown.next().unwrap().1;
        assert_eq!(color[2] > 0.5, state(row) == 1.0, "{row}");
    }
}

#[test]
fn more_candles_than_pixels_show_as_candles_of_many() {
    let count = 20_000;
    let options = options(|o| (o.open, o.low, o.high) = (some("open"), some("low"), some("high")));
    let close = |row: usize| 10.0 + (row as f64 * 0.001).sin() * 4.0 + noise(row);
    let mut chart = Chart::new(MarkKind::Candlestick, &[("a", "x", "y", options)])
        .column("x", (0..count).map(|row| row as f64).collect())
        .column("y", (0..count).map(close).collect())
        .column("open", (0..count).map(|row| close(row + 1)).collect())
        .column(
            "low",
            (0..count).map(|row| 8.0 - noise(row) * 3.0 - 3.0).collect(),
        )
        .column(
            "high",
            (0..count).map(|row| 16.0 + noise(row) * 9.0).collect(),
        );
    chart.view("temperatureAxis", [0.0, 30.0]);
    let mut bodies = Vec::new();
    for start in [2000.0, 2010.0, 2600.0] {
        chart.view("timeAxis", [start, start + 8000.0]);
        let layout = chart.layout();
        let columns = mark(&layout, "a").columns.as_ref().unwrap();
        let reader = MarkReader::new(columns);
        let scale = &layout.scales[0];
        let places = reader.places(start, start + 8000.0);
        let parts = reader.steps(scale, 128.0, places);
        for part in &parts {
            assert_eq!((part.start % 128, part.len()), (0, 128));
            let candle = reader.candle(part.clone()).unwrap();
            assert_eq!(candle.values[0], close(part.start + 1));
            assert_eq!(candle.y, close(part.end - 1));
            let high = part.clone().map(|row| 16.0 + noise(row) * 9.0);
            assert_eq!(candle.values[2], high.fold(0.0, f64::max));
            let low = part.clone().map(|row| 8.0 - noise(row) * 3.0 - 3.0);
            assert_eq!(candle.values[1], low.fold(f64::INFINITY, f64::min));
        }
        // 500 pixels, and 8 of them for a candle.
        let drawn = shapes(&layout, &chart.store);
        assert!((30..=62).contains(&drawn.len()), "{}", drawn.len());
        let shift = position(&layout, "timeAxis", start);
        let unit = position(&layout, "timeAxis", start + 1.0) - shift;
        bodies.push(
            drawn
                .iter()
                .map(|([left, top, right, _], _)| {
                    let middle = start + ((left + right) * 0.5 - shift) / unit;
                    (middle.round() as i64, top.round() as i64)
                })
                .collect::<Vec<_>>(),
        );
    }
    // A pan moves the candles but makes no new ones.
    for moved in &bodies[1..] {
        let near = |candle: &(i64, i64)| {
            let mut first = bodies[0].iter();
            first.any(|other| (other.0 - candle.0).abs() <= 1 && other.1 == candle.1)
        };
        let same = moved.iter().filter(|candle| near(candle)).count();
        assert!(same >= moved.len() - 7, "{same} of {}", moved.len());
    }
    // With a pixel for each, every candle is itself.
    chart.view("timeAxis", [2000.0, 2400.0]);
    assert!(shapes(&chart.layout(), &chart.store).len() >= 400);
}

#[test]
fn hover_finds_the_row_under_the_pointer_among_many() {
    let count = 200_000;
    let mut tall: Vec<f64> = (0..count).map(|row| 1.0 + noise(row)).collect();
    tall[123_456] = 9.0;
    let bar = options(|o| o.band_width = Some(0.8));
    let mut chart = Chart::new(MarkKind::Bar, &[("a", "x", "y", bar)])
        .column("x", (0..count).map(|row| row as f64).collect())
        .column("y", tall);
    chart.view("temperatureAxis", [0.0, 10.0]);
    let layout = chart.layout();
    let pick = |row: f64, value: f64, tolerance: f64| {
        let x = position(&layout, "timeAxis", row);
        let y = position(&layout, "temperatureAxis", value);
        native_extended_pick(&layout, &layout.panes[0], x, y, tolerance)
    };
    let found = pick(123_456.0, 8.0, 20.0).unwrap();
    assert_eq!((found.item.index, found.item.y), (123_456, 9.0));
    // Beside it and above all others, it is still the nearest one.
    let beside = pick(123_456.0 + 1500.0, 8.0, 20.0).unwrap();
    assert_eq!(beside.item.index, 123_456);
    // On the bars, one of those right below the pointer.
    let on = pick(50_000.0, 0.5, 20.0).unwrap();
    assert!(on.item.index.abs_diff(50_000) <= 400, "{}", on.item.index);
    assert_eq!(on.item.distance_px, 0.0);
    assert!(pick(50_000.0, 9.5, 5.0).is_none());
}

#[test]
fn hover_finds_a_wide_bar_from_edge_to_edge() {
    let bar = options(|o| o.band_width = Some(8.0));
    let mut chart = Chart::new(MarkKind::Bar, &[("a", "x", "y", bar)])
        .column("x", vec![10.0, 30.0])
        .column("y", vec![5.0, 5.0]);
    chart.view("timeAxis", [0.0, 40.0]);
    chart.view("temperatureAxis", [0.0, 10.0]);
    let layout = chart.layout();
    let y = position(&layout, "temperatureAxis", 2.0);
    let pick = |x: f64| {
        let x = position(&layout, "timeAxis", x);
        let found = native_extended_pick(&layout, &layout.panes[0], x, y, 1.0);
        found.map(|found| (found.item.index, found.item.distance_px))
    };
    for x in [6.1, 10.0, 13.9] {
        assert_eq!(pick(x), Some((0, 0.0)), "{x}");
    }
    assert_eq!(pick(33.9), Some((1, 0.0)));
    assert_eq!(pick(15.0), None);
}
