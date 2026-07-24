use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum AxisKind {
    #[default]
    Number,
    #[serde(alias = "time", alias = "datetime")]
    Date,
}

pub fn build_axis_tick_values(min: f64, max: f64, tick_count: usize, kind: AxisKind) -> Vec<f64> {
    if !min.is_finite() || !max.is_finite() || min >= max {
        return Vec::new();
    }

    let tick_count = tick_count.clamp(2, 16);
    let step = axis_tick_step(min, max, tick_count, kind);
    if !step.is_finite() || step <= 0.0 {
        return Vec::new();
    }

    let epsilon = step * 1e-9;
    let start = (min / step).ceil() * step;
    let mut value = start;
    let mut ticks = Vec::new();
    while value <= max + epsilon && ticks.len() < 64 {
        if value >= min - epsilon {
            ticks.push(value);
        }
        value += step;
    }

    ticks
}

pub fn axis_tick_step(min: f64, max: f64, tick_count: usize, kind: AxisKind) -> f64 {
    if !min.is_finite() || !max.is_finite() || min >= max {
        return 0.0;
    }

    let tick_count = tick_count.clamp(2, 16);
    match kind {
        AxisKind::Number => nice_number_step(max - min, tick_count),
        AxisKind::Date => nice_date_step_ms(max - min, tick_count),
    }
}

fn nice_number_step(span: f64, tick_count: usize) -> f64 {
    let raw = span / (tick_count.saturating_sub(1).max(1) as f64);
    if !raw.is_finite() || raw <= 0.0 {
        return 1.0;
    }

    let exponent = raw.log10().floor();
    let magnitude = 10_f64.powf(exponent);
    let normalized = raw / magnitude;
    let nice = if normalized <= 1.0 {
        1.0
    } else if normalized <= 2.0 {
        2.0
    } else if normalized <= 5.0 {
        5.0
    } else {
        10.0
    };
    nice * magnitude
}

fn nice_date_step_ms(span_ms: f64, tick_count: usize) -> f64 {
    let raw = span_ms / (tick_count.saturating_sub(1).max(1) as f64);
    const SECOND: f64 = 1_000.0;
    const MINUTE: f64 = 60.0 * SECOND;
    const HOUR: f64 = 60.0 * MINUTE;
    const DAY: f64 = 24.0 * HOUR;
    const DATE_STEPS: [f64; 22] = [
        SECOND,
        5.0 * SECOND,
        15.0 * SECOND,
        30.0 * SECOND,
        MINUTE,
        5.0 * MINUTE,
        15.0 * MINUTE,
        30.0 * MINUTE,
        HOUR,
        3.0 * HOUR,
        6.0 * HOUR,
        12.0 * HOUR,
        DAY,
        2.0 * DAY,
        7.0 * DAY,
        14.0 * DAY,
        30.0 * DAY,
        90.0 * DAY,
        182.0 * DAY,
        365.0 * DAY,
        2.0 * 365.0 * DAY,
        5.0 * 365.0 * DAY,
    ];

    DATE_STEPS
        .into_iter()
        .find(|step| *step >= raw)
        .unwrap_or_else(|| nice_number_step(span_ms, tick_count))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn nice_number_step_rounds_to_nice_values() {
        let step = nice_number_step(100.0, 5);
        assert!(step > 0.0);
        assert!(step <= 100.0);
    }

    #[test]
    fn nice_number_step_single_point() {
        let step = nice_number_step(0.0, 5);
        assert!(step > 0.0);
    }

    #[test]
    fn nice_date_step_picks_appropriate_intervals() {
        let hour_ms = 3_600_000.0;
        let step = nice_date_step_ms(hour_ms * 12.0, 6);
        assert!(step >= hour_ms);
    }

    #[test]
    fn nice_date_step_falls_back_to_nice_number_for_large_spans() {
        let year_ms = 365.0 * 24.0 * 3_600_000.0;
        let step = nice_date_step_ms(year_ms * 10.0, 5);
        assert!(step > 0.0);
    }

    #[test]
    fn build_axis_tick_values_empty_for_invalid_range() {
        assert!(build_axis_tick_values(10.0, 5.0, 5, AxisKind::Number).is_empty());
    }

    #[test]
    fn build_axis_tick_values_produces_ticks() {
        let ticks = build_axis_tick_values(0.0, 100.0, 5, AxisKind::Number);
        assert!(!ticks.is_empty());
        assert!(ticks[0] >= 0.0);
        assert!(*ticks.last().unwrap() <= 100.0);
    }

    #[test]
    fn axis_tick_step_zero_for_invalid() {
        assert_eq!(axis_tick_step(5.0, 5.0, 5, AxisKind::Number), 0.0);
    }
}
