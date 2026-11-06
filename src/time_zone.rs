//! UTC offsets for calendar-aligned time-axis ticks.
//!
//! Tick generation is bounded, but grid lines are rebuilt with each scene, so
//! offsets are cached per zone and UTC hour. UTC axes never call into JS.

/// Returns the offset of `time_zone` from UTC, in milliseconds, at `utc_ms`.
pub(crate) fn utc_offset_ms(time_zone: Option<&str>, utc_ms: f64) -> f64 {
    match time_zone {
        None | Some("UTC" | "Etc/UTC" | "GMT" | "Etc/GMT") => 0.0,
        Some(zone) => zone_offset_ms(zone, utc_ms),
    }
}

#[cfg(target_arch = "wasm32")]
fn zone_offset_ms(zone: &str, utc_ms: f64) -> f64 {
    use std::cell::RefCell;
    use std::collections::HashMap;

    use wasm_bindgen::JsValue;

    thread_local! {
        static FORMATTERS: RefCell<HashMap<String, js_sys::Intl::DateTimeFormat>> =
            RefCell::new(HashMap::new());
        static OFFSETS: RefCell<HashMap<(String, i64), f64>> = RefCell::new(HashMap::new());
    }

    // Every IANA zone offset is a whole number of minutes, and transitions
    // happen on the hour or half hour, so a quarter-hour bucket is exact.
    let bucket = (utc_ms / (15.0 * 60_000.0)).floor() as i64;
    let key = (zone.to_string(), bucket);
    if let Some(offset) = OFFSETS.with(|offsets| offsets.borrow().get(&key).copied()) {
        return offset;
    }

    let offset = FORMATTERS.with(|formatters| {
        let mut formatters = formatters.borrow_mut();
        let formatter = formatters.entry(zone.to_string()).or_insert_with(|| {
            let options = js_sys::Object::new();
            for (name, value) in [
                ("timeZone", zone),
                ("hourCycle", "h23"),
                ("year", "numeric"),
                ("month", "numeric"),
                ("day", "numeric"),
                ("hour", "numeric"),
                ("minute", "numeric"),
            ] {
                let _ = js_sys::Reflect::set(&options, &name.into(), &value.into());
            }
            let _ = js_sys::Reflect::set(&options, &"era".into(), &"short".into());
            js_sys::Intl::DateTimeFormat::new(&js_sys::Array::of1(&"en-US".into()), &options)
        });
        let instant = bucket as f64 * 15.0 * 60_000.0;
        let parts = formatter.format_to_parts(&js_sys::Date::new(&JsValue::from_f64(instant)));
        let mut fields = [0_i64; 5];
        let mut before_common_era = false;
        for part in parts.iter() {
            let kind = js_sys::Reflect::get(&part, &"type".into())
                .ok()
                .and_then(|value| value.as_string());
            let value = js_sys::Reflect::get(&part, &"value".into())
                .ok()
                .and_then(|value| value.as_string())
                .unwrap_or_default();
            let index = match kind.as_deref() {
                Some("year") => 0,
                Some("month") => 1,
                Some("day") => 2,
                Some("hour") => 3,
                Some("minute") => 4,
                Some("era") => {
                    before_common_era = value.starts_with('B');
                    continue;
                }
                _ => continue,
            };
            fields[index] = value.parse().unwrap_or(0);
        }
        let year = if before_common_era {
            1 - fields[0]
        } else {
            fields[0]
        };
        let local = crate::axis_ticks::days_from_civil(year, fields[1], fields[2]) as f64
            * 86_400_000.0
            + fields[3] as f64 * 3_600_000.0
            + fields[4] as f64 * 60_000.0;
        local - instant
    });

    OFFSETS.with(|offsets| {
        let mut offsets = offsets.borrow_mut();
        if offsets.len() >= 4_096 {
            offsets.clear();
        }
        offsets.insert(key, offset);
    });
    offset
}

// Native builds (tests and benchmarks) have no time zone database.
#[cfg(all(not(target_arch = "wasm32"), not(feature = "native")))]
fn zone_offset_ms(_zone: &str, _utc_ms: f64) -> f64 {
    0.0
}

#[cfg(all(not(target_arch = "wasm32"), feature = "native"))]
fn zone_offset_ms(zone: &str, utc_ms: f64) -> f64 {
    use chrono::{Offset, TimeZone};
    let Ok(zone) = zone.parse::<chrono_tz::Tz>() else {
        return 0.0;
    };
    zone.timestamp_millis_opt(utc_ms as i64)
        .single()
        .map(|time| f64::from(time.offset().fix().local_minus_utc()) * 1000.0)
        .unwrap_or(0.0)
}
