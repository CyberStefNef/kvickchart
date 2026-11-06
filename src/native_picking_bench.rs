//! Fixture and benchmark for nearest-mode picking across many dense traces.
//!
//! The shape mirrors the raw sensor timeline that regressed: one shared
//! implicit range x-axis at one-minute resolution over seven days, and a
//! nullable numeric y column per inverter trace.

use super::*;
use crate::axis_ticks::AxisKind;
use std::time::{Duration, Instant};

pub(super) const BENCH_SERIES_COUNT: usize = 629;
pub(super) const BENCH_LENGTH: usize = 7 * 24 * 60;
pub(super) const BENCH_X_START: f64 = 1_767_225_600_000.0;
pub(super) const BENCH_X_STEP: f64 = 60_000.0;

pub(super) const BENCH_PLOT_LEFT: f64 = 80.0;
pub(super) const BENCH_PLOT_TOP: f64 = 40.0;
pub(super) const BENCH_PLOT_WIDTH: f64 = 1_480.0;
pub(super) const BENCH_PLOT_HEIGHT: f64 = 700.0;

pub(super) fn bench_series_id(index: usize) -> String {
    format!("inverter{index:03}")
}

/// Nullable one-minute samples for one trace.
///
/// Traces drop out in runs rather than at isolated samples, matching how the
/// raw feed reports inverter downtime, so the finite-run structure the picker
/// walks is representative.
fn bench_series_values(series_index: usize) -> Vec<f64> {
    let phase = series_index as f64 * 0.137;
    let gap_period = 320 + (series_index % 47) * 13;
    let gap_length = 40 + (series_index % 29) * 3;
    let gap_offset = (series_index * 173) % gap_period;
    (0..BENCH_LENGTH)
        .map(|index| {
            if (index + gap_offset) % gap_period < gap_length {
                return f64::NAN;
            }
            let t = index as f64 / 60.0;
            let daily = ((t / 24.0) * std::f64::consts::TAU + phase).sin();
            420.0 * daily.max(0.0) + 6.0 * (t * 1.7 + phase).sin()
        })
        .collect()
}

pub(super) fn bench_finite_value_count(store: &DataStore) -> usize {
    (0..BENCH_SERIES_COUNT)
        .map(|index| {
            store
                .numeric_values(&bench_series_id(index))
                .expect("bench series column should be numeric")
                .iter()
                .filter(|value| value.is_finite())
                .count()
        })
        .sum()
}

pub(super) fn bench_data_store() -> DataStore {
    let mut store = DataStore::default();
    store
        .register_range(
            "time".to_string(),
            BENCH_X_START,
            BENCH_X_STEP,
            BENCH_LENGTH,
        )
        .expect("bench time column should register");
    for series_index in 0..BENCH_SERIES_COUNT {
        store
            .register_numeric(
                bench_series_id(series_index),
                bench_series_values(series_index),
            )
            .expect("bench series column should register");
    }
    store
}

pub(super) fn bench_render_input(x_domain: [f64; 2]) -> NativeRenderInput {
    let mut fields = Vec::with_capacity(BENCH_SERIES_COUNT + 1);
    fields.push(NativeRenderDataField {
        field_id: "time".to_string(),
        kind: "range".to_string(),
        length: BENCH_LENGTH,
        start: Some(BENCH_X_START),
        step: Some(BENCH_X_STEP),
    });
    let mut series = Vec::with_capacity(BENCH_SERIES_COUNT);
    let mut visibility = HashMap::new();
    let mut contributors = Vec::with_capacity(BENCH_SERIES_COUNT);
    for series_index in 0..BENCH_SERIES_COUNT {
        let series_id = bench_series_id(series_index);
        fields.push(NativeRenderDataField {
            field_id: series_id.clone(),
            kind: "numeric".to_string(),
            length: BENCH_LENGTH,
            start: None,
            step: None,
        });
        series.push(NativeRenderSeries {
            point_styles: Vec::new(),
            options: None,
            id: series_id.clone(),
            mark: MarkKind::Line,
            pane: "main".to_string(),
            x: "time".to_string(),
            x_axis: "timeAxis".to_string(),
            y: series_id.clone(),
            y_axis: "powerAxis".to_string(),
            visible: true,
            length: BENCH_LENGTH,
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
            curve: LineCurve::Linear,
        });
        visibility.insert(series_id.clone(), true);
        contributors.push(series_id);
    }

    NativeRenderInput {
        reveal: None,
        surface: Some(NativeRenderSurface {
            width: BENCH_PLOT_LEFT + BENCH_PLOT_WIDTH + 40.0,
            height: BENCH_PLOT_TOP + BENCH_PLOT_HEIGHT + 60.0,
            device_pixel_ratio: 1.0,
        }),
        data: NativeRenderData {
            row_count: BENCH_LENGTH,
            fields,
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
                id: "powerAxis".to_string(),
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
            y_axes: vec!["powerAxis".to_string()],
        }],
        series,
        plot_rects: vec![NativeRenderPlotRect {
            pane_id: "main".to_string(),
            x: BENCH_PLOT_LEFT,
            y: BENCH_PLOT_TOP,
            width: BENCH_PLOT_WIDTH,
            height: BENCH_PLOT_HEIGHT,
        }],
        axis_domains: HashMap::from([
            (
                "timeAxis".to_string(),
                NativeResolvedAxisDomain {
                    source: "fixed".to_string(),
                    domain: x_domain,
                    source_detail: None,
                    contributors: contributors.clone(),
                    data_domain: None,
                },
            ),
            (
                "powerAxis".to_string(),
                NativeResolvedAxisDomain {
                    source: "fixed".to_string(),
                    domain: [0.0, 440.0],
                    source_detail: None,
                    contributors,
                    data_domain: None,
                },
            ),
        ]),
        series_visibility: visibility,
        theme: ThemeSpec::default(),
    }
}

pub(super) fn bench_full_domain() -> [f64; 2] {
    [
        BENCH_X_START,
        BENCH_X_START + BENCH_X_STEP * (BENCH_LENGTH - 1) as f64,
    ]
}

/// The zoom the raw page was sitting at when hovers went slow.
pub(super) fn bench_zoomed_domain() -> [f64; 2] {
    let span = BENCH_X_STEP * 14.0 * 60.0;
    let start = BENCH_X_START + BENCH_X_STEP * 60.0 * 30.0;
    [start, start + span]
}

pub(super) fn bench_layout(store: &DataStore, x_domain: [f64; 2]) -> NativePreparedLayout {
    prepare_native_layout(&bench_render_input(x_domain), store)
        .expect("bench layout should prepare")
}

fn bench_pick_options() -> NativePickOptions {
    NativePickOptions {
        mode: "nearest".to_string(),
        scope: "pane".to_string(),
        tolerance_px: None,
    }
}

/// Sweeps the pointer over a grid covering the plot.
///
/// Hover cost has to be bounded at every pointer position, not on average: a
/// pointer sitting near a trace shrinks the search tolerance for every later
/// series, so sampling only dense regions hides the expensive case where
/// nothing is within tolerance and each series pays the full bracket.
fn bench_pick_grid(
    layout: &NativePreparedLayout,
    store: &DataStore,
    columns: usize,
    rows: usize,
) -> (Duration, Duration) {
    let mut total = Duration::ZERO;
    let mut worst = Duration::ZERO;
    for row in 0..rows {
        let y_fraction = (row as f64 + 0.5) / rows as f64;
        let canvas_y = BENCH_PLOT_TOP + BENCH_PLOT_HEIGHT * y_fraction;
        for column in 0..columns {
            let x_fraction = (column as f64 + 0.5) / columns as f64;
            let canvas_x = BENCH_PLOT_LEFT + BENCH_PLOT_WIDTH * x_fraction;
            let started = Instant::now();
            let result = native_pick(layout, store, canvas_x, canvas_y, bench_pick_options());
            let elapsed = started.elapsed();
            total += elapsed;
            worst = worst.max(elapsed);
            std::hint::black_box(result);
        }
    }
    (total / (columns * rows) as u32, worst)
}

#[test]
#[ignore = "timing benchmark; run with cargo test --release -- --ignored --nocapture"]
fn bench_native_pick_nearest_mode_across_zoom_levels() {
    let store = bench_data_store();
    let finite_values = bench_finite_value_count(&store);
    let full = bench_layout(&store, bench_full_domain());
    let zoomed = bench_layout(&store, bench_zoomed_domain());

    // Warm the layouts so the first grid does not pay for cold caches.
    bench_pick_grid(&full, &store, 4, 4);
    bench_pick_grid(&zoomed, &store, 4, 4);

    let (full_mean, full_worst) = bench_pick_grid(&full, &store, 16, 12);
    let (zoomed_mean, zoomed_worst) = bench_pick_grid(&zoomed, &store, 16, 12);

    println!(
        "nearest pick: {BENCH_SERIES_COUNT} series x {BENCH_LENGTH} samples, \
         {finite_values} finite values"
    );
    println!("  {:<20} {:>10} {:>10}", "domain", "mean ms", "worst ms");
    println!(
        "  {:<20} {:>10.3} {:>10.3}",
        "full 7-day",
        full_mean.as_secs_f64() * 1e3,
        full_worst.as_secs_f64() * 1e3
    );
    println!(
        "  {:<20} {:>10.3} {:>10.3}",
        "14-hour zoom",
        zoomed_mean.as_secs_f64() * 1e3,
        zoomed_worst.as_secs_f64() * 1e3
    );
}

#[test]
#[ignore = "timing benchmark; run with cargo test --release -- --ignored --nocapture"]
fn bench_native_pick_nearest_mode_zoom_sweep() {
    let store = bench_data_store();
    let full_span = BENCH_X_STEP * (BENCH_LENGTH - 1) as f64;
    let hour = 3_600_000.0;
    let spans = [
        ("7 days", full_span),
        ("3 days", 72.0 * hour),
        ("36 hours", 36.0 * hour),
        ("24 hours", 24.0 * hour),
        ("14 hours", 14.0 * hour),
        ("8 hours", 8.0 * hour),
        ("4 hours", 4.0 * hour),
        ("2 hours", 2.0 * hour),
        ("1 hour", hour),
        ("30 minutes", 0.5 * hour),
        ("10 minutes", hour / 6.0),
        ("2 minutes", hour / 30.0),
    ];
    let center = BENCH_X_START + full_span * 0.5;
    println!("nearest pick sweep ({BENCH_SERIES_COUNT} series x {BENCH_LENGTH} samples)");
    println!(
        "  {:<12} {:>10} {:>10} {:>12}",
        "span", "mean ms", "worst ms", "samples/px"
    );
    for (label, span) in spans {
        let domain = [center - span * 0.5, center + span * 0.5];
        let layout = bench_layout(&store, domain);
        bench_pick_grid(&layout, &store, 4, 4);
        let (mean, worst) = bench_pick_grid(&layout, &store, 16, 12);
        let samples_per_px = (span / BENCH_X_STEP) / BENCH_PLOT_WIDTH;
        println!(
            "  {label:<12} {:>10.3} {:>10.3} {:>12.3}",
            mean.as_secs_f64() * 1e3,
            worst.as_secs_f64() * 1e3,
            samples_per_px
        );
    }
}

#[derive(Default, Debug)]
struct BenchPickWork {
    series_evaluated: usize,
    scan_series: usize,
    envelope_series: usize,
    segments_scanned: usize,
    tolerance_collapsed_after: Option<usize>,
}

/// Replays the nearest-mode loop and tallies which search each series took, so
/// the cost model can be read off instead of inferred from wall time.
fn bench_pick_work(
    layout: &NativePreparedLayout,
    data_store: &DataStore,
    canvas_x: f64,
    canvas_y: f64,
) -> BenchPickWork {
    let tolerance_px = default_native_pick_tolerance_px();
    let mut work = BenchPickWork::default();
    let Some(hovered_pane) = layout
        .panes
        .iter()
        .find(|pane| rect_contains_point(pane.rect, canvas_x, canvas_y))
    else {
        return work;
    };
    let mut best: Option<NativeNearestPlacement> = None;
    for series in layout
        .series
        .iter()
        .filter(|series| series.pane_id == hovered_pane.pane_id)
    {
        work.series_evaluated += 1;
        let series_tolerance_px = best
            .as_ref()
            .map(|placement| placement.distance_px.min(tolerance_px))
            .unwrap_or(tolerance_px);
        if series_tolerance_px < tolerance_px && work.tolerance_collapsed_after.is_none() {
            work.tolerance_collapsed_after = Some(work.series_evaluated);
        }
        let (scan_length, column_span) =
            bench_series_search_shape(layout, data_store, series, canvas_x, series_tolerance_px);
        if scan_length <= column_span * HOVER_ENVELOPE_COLUMN_SEGMENT_COST {
            work.scan_series += 1;
            work.segments_scanned += scan_length;
        } else {
            work.envelope_series += 1;
        }
        let placement = native_pick_nearest_series_candidate_accelerated_search(
            layout,
            data_store,
            series,
            canvas_x,
            canvas_y,
            series_tolerance_px,
        )
        .placement();
        if let Some(placement) = placement
            && best
                .as_ref()
                .map(|current| placement.distance_px < current.distance_px)
                .unwrap_or(true)
        {
            let resolved = placement.distance_px <= f64::EPSILON;
            best = Some(placement);
            if resolved {
                break;
            }
        }
    }
    work
}

/// The bracket length and pixel-column span the nearest-line search compares.
fn bench_series_search_shape(
    layout: &NativePreparedLayout,
    data_store: &DataStore,
    series: &NativePreparedSeries,
    canvas_x: f64,
    tolerance_px: f64,
) -> (usize, usize) {
    let Some(x_scale) = native_scale(layout, &series.pane_id, &series.x_axis_id) else {
        return (0, 0);
    };
    let range_min = x_scale.range[0].min(x_scale.range[1]);
    let range_max = x_scale.range[0].max(x_scale.range[1]);
    let left = (canvas_x - tolerance_px).clamp(range_min, range_max);
    let right = (canvas_x + tolerance_px).clamp(range_min, range_max);
    let x0 = inverse_interpolate_scale_position(left, x_scale);
    let x1 = inverse_interpolate_scale_position(right, x_scale);
    let Ok((start, end)) = data_store.series_x_index_range(
        &series.x_field_id,
        series.length,
        [x0.min(x1), x0.max(x1)],
        series.x_direction == Some(1),
    ) else {
        return (0, 0);
    };
    let scan_start = start.saturating_sub(1);
    let scan_end = (end + 1).min(series.length);
    let column_span = ((right.ceil() as i64 + 1) - (left.floor() as i64 - 1)).max(0) as usize;
    (scan_end.saturating_sub(scan_start), column_span)
}

/// A layout whose y-axis leaves whitespace above the data band.
///
/// Hovering in that whitespace is the upper bound on hover cost: no series
/// produces a candidate, so the search tolerance never shrinks and every
/// series pays the full 2 x tolerance bracket. It is an ordinary pointer
/// position on the raw page, and it is where the zoom-dependent cliff showed
/// up: the shared scan budget pushed most series onto the per-pixel-column
/// envelope search, which costs more than the bracket scan it replaced once
/// the bracket is only a few dozen samples wide.
fn bench_empty_space_layout(store: &DataStore, x_domain: [f64; 2]) -> NativePreparedLayout {
    let mut input = bench_render_input(x_domain);
    input
        .axis_domains
        .get_mut("powerAxis")
        .expect("bench power axis domain")
        .domain = [0.0, 4_000.0];
    prepare_native_layout(&input, store).expect("bench empty-space layout should prepare")
}

fn bench_empty_space_pointer() -> (f64, f64) {
    (
        BENCH_PLOT_LEFT + BENCH_PLOT_WIDTH * 0.5,
        BENCH_PLOT_TOP + BENCH_PLOT_HEIGHT * 0.1,
    )
}

fn bench_time_pick(layout: &NativePreparedLayout, store: &DataStore) -> Duration {
    let (canvas_x, canvas_y) = bench_empty_space_pointer();
    for _ in 0..4 {
        std::hint::black_box(native_pick(
            layout,
            store,
            canvas_x,
            canvas_y,
            bench_pick_options(),
        ));
    }
    let rounds = 16;
    let started = Instant::now();
    for _ in 0..rounds {
        std::hint::black_box(native_pick(
            layout,
            store,
            canvas_x,
            canvas_y,
            bench_pick_options(),
        ));
    }
    started.elapsed() / rounds
}

fn bench_spans() -> Vec<(&'static str, f64)> {
    let hour = 3_600_000.0;
    vec![
        ("7 days", BENCH_X_STEP * (BENCH_LENGTH - 1) as f64),
        ("36 hours", 36.0 * hour),
        ("14 hours", 14.0 * hour),
        ("8 hours", 8.0 * hour),
        ("2 hours", 2.0 * hour),
    ]
}

fn bench_centered_domain(span: f64) -> [f64; 2] {
    let center = BENCH_X_START + BENCH_X_STEP * (BENCH_LENGTH - 1) as f64 * 0.5;
    [center - span * 0.5, center + span * 0.5]
}

#[test]
#[ignore = "timing benchmark; run with cargo test --release -- --ignored --nocapture"]
fn bench_native_pick_nearest_mode_empty_space() {
    let store = bench_data_store();
    let (canvas_x, canvas_y) = bench_empty_space_pointer();
    println!(
        "nearest pick with no candidate in range ({BENCH_SERIES_COUNT} series x {BENCH_LENGTH})"
    );
    println!(
        "  {:<10} {:>7} {:>9} {:>10} {:>10}",
        "span", "scan", "envelope", "segments", "mean ms"
    );
    for (label, span) in bench_spans() {
        let layout = bench_empty_space_layout(&store, bench_centered_domain(span));
        let work = bench_pick_work(&layout, &store, canvas_x, canvas_y);
        let mean = bench_time_pick(&layout, &store);
        println!(
            "  {label:<10} {:>7} {:>9} {:>10} {:>10.3}",
            work.scan_series,
            work.envelope_series,
            work.segments_scanned,
            mean.as_secs_f64() * 1e3
        );
    }
}

/// Regression guard for the zoom-dependent hover cliff.
///
/// The failure this pins down is not an absolute time but a shape: hover cost
/// used to swing by an order of magnitude with the x domain, because a budget
/// shared across the pick made each series' search depend on how many series
/// came before it. Asserting the spread rather than a threshold keeps the test
/// meaningful on machines of different speeds.
#[test]
fn native_pick_nearest_mode_cost_is_stable_across_zoom() {
    let store = bench_data_store();
    let (canvas_x, canvas_y) = bench_empty_space_pointer();
    let mut worst_ratio: f64 = 1.0;
    let mut slowest = 0.0f64;
    let mut fastest = f64::INFINITY;
    for (_, span) in bench_spans() {
        let layout = bench_empty_space_layout(&store, bench_centered_domain(span));
        let work = bench_pick_work(&layout, &store, canvas_x, canvas_y);
        assert_eq!(
            work.series_evaluated, BENCH_SERIES_COUNT,
            "every series should be considered when nothing is within tolerance"
        );
        // Each series must stay bounded by the pixel-column span whichever
        // search it picks, so no zoom level can make one series scan the
        // whole trace.
        let bounded_segments = BENCH_SERIES_COUNT
            * 2
            * default_native_pick_tolerance_px() as usize
            * HOVER_ENVELOPE_COLUMN_SEGMENT_COST;
        assert!(
            work.segments_scanned <= bounded_segments,
            "segment scans should stay bounded per series, got {} over {}",
            work.segments_scanned,
            bounded_segments
        );
        let elapsed = bench_time_pick(&layout, &store).as_secs_f64();
        slowest = slowest.max(elapsed);
        fastest = fastest.min(elapsed);
        worst_ratio = slowest / fastest.max(f64::MIN_POSITIVE);
    }
    assert!(
        worst_ratio <= 8.0,
        "hover cost should not swing by more than 8x across zoom levels, got {worst_ratio:.1}x"
    );
}
