//! The scene of every kind of chart, with many samples in each column of pixels.
//! For timings, run `cargo test --release scene_of_every_mark -- --ignored --nocapture`.
use super::*;
use crate::data_store_tests::native_render_input;
use std::time::Instant;

fn noise(index: usize) -> f64 {
    ((index as u64).wrapping_mul(2_654_435_761) % 4_294_967_296) as f64 / 4_294_967_296.0
}

fn input_of(
    mark: MarkKind,
    length: usize,
    options: Option<NativeMarkOptions>,
) -> NativeRenderInput {
    let mut input = native_render_input();
    input.series[0].mark = mark;
    input.series[0].length = length;
    input.series[0].options = options;
    input.data.row_count = length;
    input.data.fields.truncate(1);
    input.data.fields[0].kind = "numeric".into();
    input.data.fields[0].length = length;
    input
}

fn add_column(input: &mut NativeRenderInput, store: &mut DataStore, id: &str, values: Vec<f64>) {
    let length = values.len();
    store.register_numeric(id.into(), values).unwrap();
    input.data.fields.retain(|field| field.field_id != id);
    input.data.fields.push(NativeRenderDataField {
        field_id: id.into(),
        kind: "numeric".into(),
        length,
        start: None,
        step: None,
    });
}

fn time<T>(work: impl FnOnce() -> T) -> (f64, T) {
    let start = Instant::now();
    let value = work();
    (start.elapsed().as_secs_f64() * 1000.0, value)
}

/// Charts of every kind, by name.
fn cases(length: usize) -> Vec<(&'static str, MarkKind, Option<NativeMarkOptions>)> {
    let some = |name: &str| Some(name.to_string());
    let stack = NativeMarkOptions {
        stack: some("a"),
        ..Default::default()
    };
    let horizontal = NativeMarkOptions {
        orientation: some("horizontal"),
        ..Default::default()
    };
    let candle = NativeMarkOptions {
        open: some("open"),
        low: some("low"),
        high: some("high"),
        ..Default::default()
    };
    let boxes = NativeMarkOptions {
        low: some("low"),
        q1: some("q1"),
        q3: some("q3"),
        high: some("high"),
        ..Default::default()
    };
    let interval = NativeMarkOptions {
        x2: some("end"),
        ..Default::default()
    };
    let cell = NativeMarkOptions {
        value: some("open"),
        cell_width: Some(length as f64 / 300.0),
        cell_height: Some(0.05),
        ..Default::default()
    };
    vec![
        ("line", MarkKind::Line, None),
        ("area", MarkKind::Area, None),
        ("bar", MarkKind::Bar, None),
        ("stacked", MarkKind::Bar, Some(stack)),
        ("horizontal", MarkKind::Bar, Some(horizontal)),
        ("candlestick", MarkKind::Candlestick, Some(candle.clone())),
        ("ohlc", MarkKind::Ohlc, Some(candle.clone())),
        ("errorbar", MarkKind::Errorbar, Some(candle)),
        ("boxplot", MarkKind::Boxplot, Some(boxes)),
        ("interval", MarkKind::Interval, Some(interval)),
        ("heatmap", MarkKind::Heatmap, Some(cell)),
        ("scatter", MarkKind::Scatter, None),
    ]
}

fn chart_of(
    name: &str,
    mark: MarkKind,
    options: Option<NativeMarkOptions>,
    length: usize,
) -> (NativeRenderInput, DataStore) {
    let wave = |shift: f64| -> Vec<f64> {
        (0..length)
            .map(|i| 10.0 + (i as f64 / length as f64 * 40.0 + shift).sin() * 4.0 + noise(i) * 2.0)
            .collect()
    };
    let mut store = DataStore::default();
    let mut input = input_of(mark, length, options);
    let time_column = (0..length).map(|i| i as f64).collect();
    add_column(&mut input, &mut store, "time", time_column);
    let y = wave(0.0);
    for (id, offset) in [("low", -3.0), ("q1", -1.0), ("q3", 1.0), ("high", 3.0)] {
        add_column(
            &mut input,
            &mut store,
            id,
            y.iter().map(|y| y + offset).collect(),
        );
    }
    let open = y
        .iter()
        .enumerate()
        .map(|(i, y)| y + noise(i + 5) - 0.5)
        .collect();
    add_column(&mut input, &mut store, "open", open);
    let end = (0..length)
        .map(|i| i as f64 + noise(i) * 20.0 + 0.1)
        .collect();
    add_column(&mut input, &mut store, "end", end);
    if mark == MarkKind::Interval {
        let lanes = (0..length).map(|i| (i % 20) as f64).collect();
        add_column(&mut input, &mut store, "temperature", lanes);
    } else {
        add_column(&mut input, &mut store, "temperature", y);
    }
    if name == "stacked" {
        for copy in ["b", "c", "d"] {
            let mut series = input.series[0].clone();
            series.id = copy.into();
            input.series_visibility.insert(copy.into(), true);
            input.series.push(series);
        }
    }
    if name == "horizontal" {
        let [x, y] = [input.series[0].x.clone(), input.series[0].y.clone()];
        (input.series[0].x, input.series[0].y) = (y, x);
    }
    (input, store)
}

fn viewport_scene(
    layout: &NativePreparedLayout,
    store: &DataStore,
    metrics: RenderMetrics,
) -> PreparedScene {
    let mut builder = NativeSceneBuilder::for_viewport(layout, metrics);
    while !builder.step(layout, store).unwrap() {}
    builder.scene
}

fn bytes_of(scene: &PreparedScene) -> usize {
    std::mem::size_of_val(scene.solid_vertices.as_slice())
        + std::mem::size_of_val(scene.fills.as_slice())
        + std::mem::size_of_val(scene.line_segments.as_slice())
        + std::mem::size_of_val(scene.marker_instances.as_slice())
        + scene
            .point_layers
            .iter()
            .map(PointLayer::len)
            .sum::<usize>()
            * 8
        + std::mem::size_of_val(scene.resident_points.as_slice())
}

#[test]
fn a_view_takes_as_much_as_its_pixels_not_as_its_rows() {
    let metrics = RenderMetrics::new(500, 300, 1.0);
    for (name, mark, options) in cases(0) {
        // Points and cells stay on the GPU. A frame does not send them again.
        if matches!(mark, MarkKind::Scatter | MarkKind::Heatmap) {
            continue;
        }
        let [few, many] = [20_000, 160_000].map(|length| {
            let (input, store) = chart_of(name, mark, options.clone(), length);
            let layout = prepare_native_layout(&input, &store).unwrap();
            bytes_of(&viewport_scene(&layout, &store, metrics))
        });
        assert!(few > 0, "{name}");
        assert!(many < few * 2, "{name}: {few} and then {many} bytes");
    }
}

#[test]
#[ignore = "timing benchmark; run with cargo test --release -- --ignored --nocapture"]
fn scene_of_every_mark() {
    let length = std::env::var("ROWS").map_or(1_000_000, |rows| rows.parse().unwrap());
    let only = std::env::var("MARK").unwrap_or_default();
    for (name, mark, options) in cases(length) {
        if !name.starts_with(&only) {
            continue;
        }
        let (input, mut store) = chart_of(name, mark, options, length);
        let metrics = RenderMetrics::new(1000, 500, 1.0);
        let (prepare, layout) = time(|| prepare_native_layout(&input, &store).unwrap());
        store.mark_prepared();
        let view = |zoom: f64| {
            let mut layout = layout.clone();
            for scale in &mut layout.scales {
                if (scale.dimension == "x") != (name == "horizontal") {
                    let [start, end] = scale.domain;
                    let (middle, half) = ((start + end) * 0.5, (end - start) * 0.5 * zoom);
                    scale.domain = [middle - half, middle + half];
                }
            }
            let mut best = f64::INFINITY;
            let mut scene = None;
            for _ in 0..5 {
                let (ms, built) = time(|| viewport_scene(&layout, &store, metrics));
                best = best.min(ms);
                scene = Some(built);
            }
            let scene = scene.unwrap();
            let bytes = bytes_of(&scene);
            format!("{best:.2} ms {} KB", bytes / 1024)
        };
        let views = [1.0, 0.1, 0.001].map(view);
        for field in &input.data.fields {
            let last = store.columns[&field.field_id].value_at(length - 1);
            let next = if field.field_id == "time" || field.field_id == "end" {
                last + 1.0
            } else {
                last
            };
            store
                .append_numeric(field.field_id.clone(), vec![next])
                .unwrap();
        }
        let mut longer = input.clone();
        longer.data.row_count += 1;
        longer
            .data
            .fields
            .iter_mut()
            .for_each(|field| field.length += 1);
        longer
            .series
            .iter_mut()
            .for_each(|series| series.length += 1);
        let (append, _) =
            time(|| prepare_native_layout_with_previous(&longer, &store, Some(&layout)).unwrap());
        println!(
            "{name:12} prepare {prepare:7.1} ms | all {} | tenth {} | deep {} | append {append:.2} ms",
            views[0], views[1], views[2]
        );
    }
}

/// Lines that share their x column, as many as `LINES`.
#[test]
#[ignore = "timing benchmark; run with cargo test --release -- --ignored --nocapture"]
fn scene_of_many_lines() {
    let of = |name: &str, usual| std::env::var(name).map_or(usual, |value| value.parse().unwrap());
    let (length, lines) = (of("ROWS", 500_000), of("LINES", 100));
    let mut store = DataStore::default();
    let mut input = input_of(MarkKind::Line, length, None);
    let times = (0..length).map(|i| i as f64).collect();
    add_column(&mut input, &mut store, "time", times);
    let first = input.series[0].clone();
    input.series.clear();
    for line in 0..lines {
        let id = format!("line-{line}");
        let values = (0..length)
            .map(|i| line as f64 + (i as f64 * 1e-3 + line as f64).sin() * 4.0 + noise(i + line))
            .collect();
        add_column(&mut input, &mut store, &id, values);
        let mut series = first.clone();
        series.id.clone_from(&id);
        input.series_visibility.insert(id.clone(), true);
        series.y = id;
        input.series.push(series);
    }
    let (prepare, mut layout) = time(|| prepare_native_layout(&input, &store).unwrap());
    store.mark_prepared();
    // Such a scene also has half a view on both sides.
    for scale in layout
        .scales
        .iter_mut()
        .filter(|scale| scale.dimension == "x")
    {
        scale.domain = [0.25, 0.75].map(|part| part * length as f64);
    }
    let metrics = RenderMetrics::new(1000, 500, 1.0);
    let views = of("VIEWS", 9);
    let mut times: Vec<_> = (0..views)
        .map(|_| time(|| viewport_scene(&layout, &store, metrics)).0)
        .collect();
    times.sort_by(f64::total_cmp);
    println!(
        "{lines} lines: prepare {prepare:.0} ms, a view {:.2} ms, at best {:.2} ms",
        times[views / 2],
        times[0]
    );
}
