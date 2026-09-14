use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum AxisKind {
    #[default]
    Number,
    Category,
    #[serde(alias = "time", alias = "datetime")]
    Date,
}

pub fn build_axis_tick_values(min: f64, max: f64, tick_count: usize, kind: AxisKind) -> Vec<f64> {
    if !min.is_finite() || !max.is_finite() || min >= max {
        return Vec::new();
    }
    if kind == AxisKind::Date {
        return build_time_tick_values(min, max, tick_count, &mut |_| 0.0);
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
            ticks.push(if value.abs() < epsilon { 0.0 } else { value });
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
        AxisKind::Category => ((max - min) / tick_count as f64).ceil().max(1.0),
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
    let nice = if normalized < 2.0_f64.sqrt() {
        1.0
    } else if normalized < 10.0_f64.sqrt() {
        2.0
    } else if normalized < 50.0_f64.sqrt() {
        5.0
    } else {
        10.0
    };
    nice * magnitude
}

fn nice_date_step_ms(span_ms: f64, tick_count: usize) -> f64 {
    time_interval(span_ms, tick_count).approximate_ms()
}

const SECOND: f64 = 1_000.0;
const MINUTE: f64 = 60.0 * SECOND;
const HOUR: f64 = 60.0 * MINUTE;
const DAY: f64 = 24.0 * HOUR;
const MAX_TICKS: usize = 64;

/// A tick interval on a time axis. Durations below an hour are exact; hours and
/// longer follow the civil calendar of the axis time zone, so months, leap years
/// and daylight-saving transitions land on real boundaries.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum TimeInterval {
    Fixed(f64),
    Hours(u32),
    Days(u32),
    Weeks(u32),
    Months(u32),
    Years(f64),
}

impl TimeInterval {
    fn approximate_ms(self) -> f64 {
        match self {
            Self::Fixed(step) => step,
            Self::Hours(count) => f64::from(count) * HOUR,
            Self::Days(count) => f64::from(count) * DAY,
            Self::Weeks(count) => f64::from(count) * 7.0 * DAY,
            Self::Months(count) => f64::from(count) * 30.436_875 * DAY,
            Self::Years(count) => count * 365.2425 * DAY,
        }
    }
}

pub fn time_interval(span_ms: f64, tick_count: usize) -> TimeInterval {
    use TimeInterval::*;
    const INTERVALS: [TimeInterval; 36] = [
        Fixed(1.0),
        Fixed(2.0),
        Fixed(5.0),
        Fixed(10.0),
        Fixed(20.0),
        Fixed(50.0),
        Fixed(100.0),
        Fixed(200.0),
        Fixed(500.0),
        Fixed(SECOND),
        Fixed(2.0 * SECOND),
        Fixed(5.0 * SECOND),
        Fixed(10.0 * SECOND),
        Fixed(15.0 * SECOND),
        Fixed(30.0 * SECOND),
        Fixed(MINUTE),
        Fixed(2.0 * MINUTE),
        Fixed(5.0 * MINUTE),
        Fixed(10.0 * MINUTE),
        Fixed(15.0 * MINUTE),
        Fixed(30.0 * MINUTE),
        Hours(1),
        Hours(2),
        Hours(3),
        Hours(6),
        Hours(12),
        Days(1),
        Days(2),
        Weeks(1),
        Weeks(2),
        Months(1),
        Months(3),
        Months(6),
        Years(1.0),
        Years(2.0),
        Years(5.0),
    ];
    let tick_count = tick_count.clamp(2, 16);
    let raw = span_ms / (tick_count - 1) as f64;
    if raw < 1.0 {
        return Fixed(nice_number_step(span_ms, tick_count));
    }
    INTERVALS
        .into_iter()
        .find(|interval| interval.approximate_ms() >= raw)
        .unwrap_or_else(|| {
            let years = nice_number_step(span_ms / (365.2425 * DAY), tick_count);
            Years(years.max(1.0).round())
        })
}

/// Builds calendar-aligned ticks for epoch-millisecond domains.
///
/// `utc_offset_ms` returns the axis time zone's offset from UTC at a UTC
/// instant (local = utc + offset). Pass `|_| 0.0` for UTC alignment.
pub fn build_time_tick_values(
    min: f64,
    max: f64,
    tick_count: usize,
    utc_offset_ms: &mut dyn FnMut(f64) -> f64,
) -> Vec<f64> {
    if !min.is_finite() || !max.is_finite() || min >= max {
        return Vec::new();
    }
    let interval = time_interval(max - min, tick_count);
    let mut ticks = Vec::new();
    let push = |ticks: &mut Vec<f64>, value: f64| {
        let epsilon = 1e-9 * (max - min);
        if value >= min - epsilon
            && value <= max + epsilon
            && ticks.last().is_none_or(|last| value > *last)
        {
            ticks.push(value);
        }
    };

    if let TimeInterval::Fixed(step) = interval {
        if !step.is_finite() || step <= 0.0 {
            return Vec::new();
        }
        // Offsets are whole minutes, so aligning once keeps sub-hour ticks on
        // local boundaries across daylight-saving changes as well.
        let offset = if step >= MINUTE {
            utc_offset_ms(min)
        } else {
            0.0
        };
        let first = ((min + offset) / step).ceil() * step - offset;
        for index in 0..MAX_TICKS {
            let value = first + index as f64 * step;
            if value > max + step * 1e-9 {
                break;
            }
            push(
                &mut ticks,
                if value.abs() < step * 1e-9 {
                    0.0
                } else {
                    value
                },
            );
        }
        return ticks;
    }

    let local_min = min + utc_offset_ms(min);
    let start_day = (local_min / DAY).floor() as i64;
    let (year, month, day) = civil_from_days(start_day);
    let mut cursor = match interval {
        TimeInterval::Hours(count) => {
            let hour = ((local_min - start_day as f64 * DAY) / HOUR).floor() as i64;
            LocalCursor::Hour(start_day, hour - hour.rem_euclid(i64::from(count)))
        }
        TimeInterval::Days(count) => {
            let aligned = (day - 1) - (day - 1).rem_euclid(i64::from(count)) + 1;
            LocalCursor::Day(year, month, aligned)
        }
        TimeInterval::Weeks(count) => {
            // 1969-12-29 was a Monday; ISO weeks start on Monday.
            let weeks = (start_day + 3).div_euclid(7);
            LocalCursor::Week(weeks - weeks.rem_euclid(i64::from(count)))
        }
        TimeInterval::Months(count) => {
            let aligned = (month - 1) - (month - 1).rem_euclid(i64::from(count)) + 1;
            LocalCursor::Month(year, aligned)
        }
        TimeInterval::Years(count) => {
            let count = count as i64;
            LocalCursor::Year(year - year.rem_euclid(count.max(1)))
        }
        TimeInterval::Fixed(_) => unreachable!(),
    };

    for _ in 0..MAX_TICKS * 4 {
        let local = cursor.local_ms();
        let value = local_to_utc(local, utc_offset_ms);
        if value > max {
            break;
        }
        push(&mut ticks, value);
        if ticks.len() >= MAX_TICKS {
            break;
        }
        cursor = cursor.advance(interval);
    }
    ticks
}

#[derive(Clone, Copy, Debug)]
enum LocalCursor {
    Hour(i64, i64),
    Day(i64, i64, i64),
    Week(i64),
    Month(i64, i64),
    Year(i64),
}

impl LocalCursor {
    fn local_ms(self) -> f64 {
        match self {
            Self::Hour(day, hour) => day as f64 * DAY + hour as f64 * HOUR,
            Self::Day(year, month, day) => days_from_civil(year, month, day) as f64 * DAY,
            Self::Week(week) => (week * 7 - 3) as f64 * DAY,
            Self::Month(year, month) => days_from_civil(year, month, 1) as f64 * DAY,
            Self::Year(year) => days_from_civil(year, 1, 1) as f64 * DAY,
        }
    }

    fn advance(self, interval: TimeInterval) -> Self {
        match (self, interval) {
            (Self::Hour(day, hour), TimeInterval::Hours(count)) => {
                let next = hour + i64::from(count);
                if next >= 24 {
                    Self::Hour(day + 1, 0)
                } else {
                    Self::Hour(day, next)
                }
            }
            (Self::Day(year, month, day), TimeInterval::Days(count)) => {
                let next = day + i64::from(count);
                if next > days_in_month(year, month) {
                    let (year, month) = if month == 12 {
                        (year + 1, 1)
                    } else {
                        (year, month + 1)
                    };
                    Self::Day(year, month, 1)
                } else {
                    Self::Day(year, month, next)
                }
            }
            (Self::Week(week), TimeInterval::Weeks(count)) => Self::Week(week + i64::from(count)),
            (Self::Month(year, month), TimeInterval::Months(count)) => {
                let index = year * 12 + (month - 1) + i64::from(count);
                Self::Month(index.div_euclid(12), index.rem_euclid(12) + 1)
            }
            (Self::Year(year), TimeInterval::Years(count)) => {
                Self::Year(year + (count as i64).max(1))
            }
            (cursor, _) => cursor,
        }
    }
}

// Resolves a local wall-clock instant to UTC. Wall times skipped by a
// daylight-saving gap resolve to the equivalent instant after the transition.
fn local_to_utc(local: f64, utc_offset_ms: &mut dyn FnMut(f64) -> f64) -> f64 {
    let guess = local - utc_offset_ms(local);
    let offset = utc_offset_ms(guess);
    let value = local - offset;
    let corrected = utc_offset_ms(value);
    if corrected == offset {
        value
    } else {
        (local - corrected).max(value)
    }
}

fn is_leap_year(year: i64) -> bool {
    (year % 4 == 0 && year % 100 != 0) || year % 400 == 0
}

fn days_in_month(year: i64, month: i64) -> i64 {
    match month {
        2 if is_leap_year(year) => 29,
        2 => 28,
        4 | 6 | 9 | 11 => 30,
        _ => 31,
    }
}

// Howard Hinnant's proleptic Gregorian conversions, days relative to 1970-01-01.
pub(crate) fn days_from_civil(year: i64, month: i64, day: i64) -> i64 {
    let year = if month <= 2 { year - 1 } else { year };
    let era = year.div_euclid(400);
    let year_of_era = year - era * 400;
    let month_index = if month > 2 { month - 3 } else { month + 9 };
    let day_of_year = (153 * month_index + 2) / 5 + day - 1;
    let day_of_era = year_of_era * 365 + year_of_era / 4 - year_of_era / 100 + day_of_year;
    era * 146_097 + day_of_era - 719_468
}

pub(crate) fn civil_from_days(days: i64) -> (i64, i64, i64) {
    let days = days + 719_468;
    let era = days.div_euclid(146_097);
    let day_of_era = days - era * 146_097;
    let year_of_era =
        (day_of_era - day_of_era / 1_460 + day_of_era / 36_524 - day_of_era / 146_096) / 365;
    let day_of_year = day_of_era - (365 * year_of_era + year_of_era / 4 - year_of_era / 100);
    let month_index = (5 * day_of_year + 2) / 153;
    let day = day_of_year - (153 * month_index + 2) / 5 + 1;
    let month = if month_index < 10 {
        month_index + 3
    } else {
        month_index - 9
    };
    let year = year_of_era + era * 400 + i64::from(month <= 2);
    (year, month, day)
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

#[cfg(test)]
mod modern_tick_tests {
    use super::*;
    #[test]
    fn compact_domains_keep_useful_nice_ticks() {
        assert_eq!(
            build_axis_tick_values(40.0, 75.0, 5, AxisKind::Number),
            vec![40.0, 50.0, 60.0, 70.0]
        );
        assert_eq!(
            build_axis_tick_values(18.0, 50.0, 5, AxisKind::Number),
            vec![20.0, 30.0, 40.0, 50.0]
        );
        for tick in build_axis_tick_values(-0.3, 0.3, 7, AxisKind::Number) {
            if tick.abs() < 1e-9 {
                assert_eq!(tick.to_bits(), 0.0f64.to_bits());
            }
        }
    }
}

#[cfg(test)]
mod calendar_tick_tests {
    use super::*;

    fn utc(year: i64, month: i64, day: i64, hour: i64) -> f64 {
        days_from_civil(year, month, day) as f64 * DAY + hour as f64 * HOUR
    }

    #[test]
    fn civil_conversions_round_trip_across_leap_years() {
        for days in [-719_468, -1, 0, 11_016, 19_782, 20_089, 2_932_896] {
            let (year, month, day) = civil_from_days(days);
            assert_eq!(days_from_civil(year, month, day), days);
        }
        assert_eq!(
            civil_from_days(days_from_civil(2024, 2, 29) + 1),
            (2024, 3, 1)
        );
        assert_eq!(
            civil_from_days(days_from_civil(2100, 2, 28) + 1),
            (2100, 3, 1)
        );
    }

    #[test]
    fn month_ticks_land_on_calendar_month_starts() {
        let ticks =
            build_axis_tick_values(utc(2026, 1, 1, 0), utc(2026, 3, 1, 0), 4, AxisKind::Date);
        assert_eq!(
            ticks,
            vec![utc(2026, 1, 1, 0), utc(2026, 2, 1, 0), utc(2026, 3, 1, 0)]
        );

        let quarters =
            build_axis_tick_values(utc(2025, 2, 10, 0), utc(2026, 2, 10, 0), 5, AxisKind::Date);
        assert_eq!(
            quarters,
            vec![
                utc(2025, 4, 1, 0),
                utc(2025, 7, 1, 0),
                utc(2025, 10, 1, 0),
                utc(2026, 1, 1, 0)
            ]
        );
    }

    #[test]
    fn day_and_year_ticks_respect_leap_days() {
        let days =
            build_axis_tick_values(utc(2024, 2, 27, 12), utc(2024, 3, 2, 0), 5, AxisKind::Date);
        assert_eq!(
            days,
            vec![
                utc(2024, 2, 28, 0),
                utc(2024, 2, 29, 0),
                utc(2024, 3, 1, 0),
                utc(2024, 3, 2, 0)
            ]
        );

        let years =
            build_axis_tick_values(utc(2019, 6, 1, 0), utc(2031, 6, 1, 0), 8, AxisKind::Date);
        assert_eq!(years.first(), Some(&utc(2020, 1, 1, 0)));
        assert!(years.windows(2).all(|pair| {
            let (a, ..) = civil_from_days((pair[0] / DAY) as i64);
            let (b, ..) = civil_from_days((pair[1] / DAY) as i64);
            b - a == 2
        }));
    }

    #[test]
    fn week_ticks_start_on_monday() {
        let ticks =
            build_axis_tick_values(utc(2026, 1, 1, 0), utc(2026, 2, 1, 0), 6, AxisKind::Date);
        assert!(!ticks.is_empty());
        for tick in ticks {
            let days = (tick / DAY) as i64;
            assert_eq!((days + 3).rem_euclid(7), 0, "tick {tick} is not a Monday");
        }
    }

    #[test]
    fn subsecond_ranges_produce_millisecond_ticks() {
        let base = utc(2026, 1, 1, 0);
        assert_eq!(
            build_axis_tick_values(base, base + 100.0, 5, AxisKind::Date),
            vec![base, base + 50.0, base + 100.0]
        );
        let micro = build_axis_tick_values(base, base + 0.5, 6, AxisKind::Date);
        assert!(micro.len() >= 4);
    }

    #[test]
    fn hourly_ticks_follow_local_hours_across_daylight_saving_changes() {
        // Europe/Berlin: +1h before 2026-03-29T01:00Z, +2h after.
        let switch = utc(2026, 3, 29, 1);
        let mut berlin = |value: f64| if value < switch { HOUR } else { 2.0 * HOUR };
        let ticks =
            build_time_tick_values(utc(2026, 3, 28, 22), utc(2026, 3, 29, 4), 8, &mut berlin);
        let local_hours: Vec<i64> = ticks
            .iter()
            .map(|tick| (((tick + berlin(*tick)) / HOUR) as i64).rem_euclid(24))
            .collect();
        assert_eq!(local_hours, vec![23, 0, 1, 3, 4, 5, 6]);

        // Six-hour ticks in a +05:30 zone align to local midnight and 06:00.
        let mut india = |_| 5.5 * HOUR;
        let ticks = build_time_tick_values(utc(2026, 1, 1, 0), utc(2026, 1, 2, 12), 6, &mut india);
        for tick in &ticks {
            assert_eq!(((tick + 5.5 * HOUR) / HOUR).rem_euclid(6.0), 0.0);
        }
    }
}
