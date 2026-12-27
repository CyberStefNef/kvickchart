//! Regression guard for nearest-mode picking across many dense traces.
//!
//! The shape mirrors the raw sensor timeline that regressed: one shared
//! implicit range x-axis at one-minute resolution over seven days, and a
//! nullable numeric y column per inverter trace.

use super::*;
use crate::data_store_tests::{native_render_input, set_fixed_axis_domain};
use std::time::{Duration, Instant};

const SERIES_COUNT: usize = 629;
const LENGTH: usize = 7 * 24 * 60;
const X_START: f64 = 1_767_225_600_000.0;
const X_STEP: f64 = 60_000.0;
/// The upper end of the y axis, far above the traces.
const TOP: f64 = 4_000.0;
/// The left and upper edge, the width and the height.
const PLOT: [f64; 4] = [80.0, 40.0, 1_480.0, 700.0];

fn series_id(index: usize) -> String {
    format!("inverter{index:03}")
}

/// Nullable one-minute samples for one trace.
///
/// Traces drop out in runs rather than at isolated samples, matching how the
/// raw feed reports inverter downtime, so the finite-run structure the picker
/// walks is representative.
fn series_values(series_index: usize) -> Vec<f64> {
    let phase = series_index as f64 * 0.137;
    let gap_period = 320 + (series_index % 47) * 13;
    let gap_length = 40 + (series_index % 29) * 3;
    let gap_offset = (series_index * 173) % gap_period;
    let mut values: Vec<f64> = (0..LENGTH)
        .map(|index| {
            if (index + gap_offset) % gap_period < gap_length {
                return f64::NAN;
            }
            let t = index as f64 / 60.0;
            let daily = ((t / 24.0) * std::f64::consts::TAU + phase).sin();
            420.0 * daily.max(0.0) + 6.0 * (t * 1.7 + phase).sin()
        })
        .collect();
    // One outlier far from the pointer, so that the bounds of the trace do not rule it out.
    values[0] = TOP;
    values
}

fn data_store() -> DataStore {
    let mut store = DataStore::default();
    store
        .register_range("time".to_string(), X_START, X_STEP, LENGTH)
        .unwrap();
    for index in 0..SERIES_COUNT {
        store
            .register_numeric(series_id(index), series_values(index))
            .unwrap();
    }
    store
}

fn bench_layout(store: &DataStore, x_domain: [f64; 2]) -> NativePreparedLayout {
    let mut input = native_render_input();
    let surface = input.surface.as_mut().unwrap();
    surface.width = PLOT[0] + PLOT[2] + 40.0;
    surface.height = PLOT[1] + PLOT[3] + 60.0;
    let rect = &mut input.plot_rects[0];
    [rect.x, rect.y, rect.width, rect.height] = PLOT;
    input.data.row_count = LENGTH;
    let y_field = input.data.fields.pop().unwrap();
    let series = input.series.pop().unwrap();
    let time = &mut input.data.fields[0];
    (time.length, time.start, time.step) = (LENGTH, Some(X_START), Some(X_STEP));
    for id in (0..SERIES_COUNT).map(series_id) {
        input.data.fields.push(NativeRenderDataField {
            field_id: id.clone(),
            length: LENGTH,
            ..y_field.clone()
        });
        input.series_visibility.insert(id.clone(), true);
        input.series.push(NativeRenderSeries {
            id: id.clone(),
            y: id,
            length: LENGTH,
            ..series.clone()
        });
    }
    set_fixed_axis_domain(&mut input, "timeAxis", x_domain);
    set_fixed_axis_domain(&mut input, "temperatureAxis", [0.0, TOP]);
    prepare_native_layout(&input, store).unwrap()
}

/// The quickest of some rounds. Other programs on the machine can only make a round slower.
///
/// The pointer is in the empty space above the traces. That is the upper bound on hover cost: no
/// series produces a candidate, so the search tolerance never shrinks and every series pays the
/// full 2 x tolerance bracket.
fn time_pick(layout: &NativePreparedLayout, store: &DataStore) -> Duration {
    let [left, top, width, height] = PLOT;
    let pick = || {
        let options = NativePickOptions {
            mode: "nearest".to_string(),
            ..NativePickOptions::default()
        };
        let started = Instant::now();
        let picked = native_pick(
            layout,
            store,
            left + width * 0.5,
            top + height * 0.1,
            options,
        );
        let elapsed = started.elapsed();
        assert!(!picked.active);
        elapsed
    };
    (0..20).map(|_| pick()).min().unwrap()
}

/// Regression guard for the zoom-dependent hover cliff.
///
/// A narrow view has few samples near the pointer, so looking at each of them is cheap. A budget
/// shared across the pick once left most series to the search by pixel column, which made every
/// zoom as slow as the whole extent. Comparing the zooms with each other keeps the test
/// meaningful on machines of different speeds.
#[test]
fn native_pick_nearest_mode_is_cheaper_in_a_narrow_view() {
    let store = data_store();
    let extent = X_STEP * (LENGTH - 1) as f64;
    let hour = 3_600_000.0;
    let [whole, narrow @ ..] = [extent, 14.0 * hour, 8.0 * hour, 2.0 * hour].map(|span| {
        let start = X_START + (extent - span) * 0.5;
        time_pick(&bench_layout(&store, [start, start + span]), &store)
    });
    assert!(
        narrow.iter().all(|time| *time * 2 <= whole),
        "{whole:?} for the whole extent, but {narrow:?} for 14, 8 and 2 hours"
    );
}
