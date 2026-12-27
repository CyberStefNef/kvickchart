//! Deterministic native tick formatting shared by raster and vector presentation.
//! Explicit tick labels bypass automatic formatting; unsupported options fail.
use super::*;

/// The smallest distance between two neighbors.
pub(super) fn tick_step(ticks: &[NativeAxisTick]) -> Option<f64> {
    let steps = ticks
        .windows(2)
        .map(|pair| (pair[1].value - pair[0].value).abs());
    steps.filter(|step| *step > 0.0).reduce(f64::min)
}

pub(super) fn format_tick(
    axis: &Value,
    value: f64,
    step: Option<f64>,
    layout: &NativePreparedLayout,
) -> Result<String> {
    if let (Some(values), Some(labels)) =
        (axis["tickValues"].as_array(), axis["tickLabels"].as_array())
        && let Some(i) = values.iter().position(|v| v.as_f64() == Some(value))
    {
        return Ok(labels
            .get(i)
            .and_then(Value::as_str)
            .unwrap_or("")
            .to_owned());
    }
    if axis["type"] == "category" {
        return Ok(axis["categories"]
            .as_array()
            .and_then(|a| a.get(value.round() as usize))
            .map(|v| {
                v.as_str()
                    .or_else(|| v["label"].as_str())
                    .or_else(|| v["id"].as_str())
                    .unwrap_or("")
                    .to_owned()
            })
            .unwrap_or_default());
    }
    let format = &axis["format"];
    let locale = format["locale"]
        .as_str()
        .or_else(|| {
            format["locale"]
                .as_array()
                .and_then(|a| a.first())
                .and_then(Value::as_str)
        })
        .unwrap_or("en");
    let language = locale.split('-').next().unwrap_or("").to_ascii_lowercase();
    if !["en", "de", "sv", "da", "nb", "fr", "es", "it", "nl"].contains(&language.as_str())
        || locale.contains("-u-")
    {
        return Err(format!(
            "Native automatic formatting does not support locale {locale}; provide explicit tick labels"
        ));
    }
    if axis["type"] == "time" {
        if language != "en" {
            return Err("Native automatic date labels currently require an English locale; provide explicit tick labels for other languages".into());
        }
        let time = chrono::DateTime::from_timestamp_millis(value.round() as i64)
            .ok_or("Time-axis timestamp out of range")?;
        let zone = axis
            .pointer("/format/timeZone")
            .and_then(Value::as_str)
            .unwrap_or("UTC")
            .parse::<chrono_tz::Tz>()
            .map_err(|e| e.to_string())?;
        let time = time.with_timezone(&zone);
        let scale = layout
            .scales
            .iter()
            .find(|s| s.axis_id == axis["id"].as_str().unwrap());
        let span = scale
            .map(|s| s.domain[1] - s.domain[0])
            .unwrap_or(86_400_000.0 * 31.0);
        const SECOND: f64 = 1_000.0;
        const DAY: f64 = 86_400.0 * SECOND;
        // Without a second tick only the span tells how much a label has to say.
        let step = step.unwrap_or(if span < DAY {
            3_600.0 * SECOND
        } else if span > 180.0 * DAY {
            28.0 * DAY
        } else {
            DAY
        });
        let pattern = match step {
            step if step < SECOND => "%H:%M:%S%.3f",
            step if step < 60.0 * SECOND => "%H:%M:%S",
            // With the clock set forward or back, a day has 23 or 25 hours.
            step if step < 23.0 * 3_600.0 * SECOND && span < DAY => "%H:%M",
            step if step < 23.0 * 3_600.0 * SECOND => "%d %b %H:%M",
            step if step < 28.0 * DAY => "%d %b %Y",
            step if step < 365.0 * DAY => "%b %Y",
            _ => "%Y",
        };
        return Ok(time.format(pattern).to_string());
    }
    let notation = format["notation"].as_str().unwrap_or("standard");
    if !["standard", "si", "percent"].contains(&notation) {
        return Err("Invalid numeric notation".into());
    }
    let decimals = if format["maximumFractionDigits"].is_null() {
        3
    } else {
        format["maximumFractionDigits"]
            .as_u64()
            .filter(|n| *n <= 20)
            .ok_or("maximumFractionDigits must be an integer from 0 to 20")? as usize
    };
    let raw_value = value;
    let percent = notation == "percent";
    let value = if percent { value * 100.0 } else { value };
    let (value, suffix) = if notation == "si" {
        let prefix = format["siPrefix"].as_str().unwrap_or("auto");
        let exponent = if prefix == "auto" {
            let domain = layout
                .scales
                .iter()
                .find(|s| s.axis_id == axis["id"].as_str().unwrap_or(""))
                .map(|s| s.domain)
                .unwrap_or([value, value]);
            let magnitude = domain[0].abs().max(domain[1].abs());
            if magnitude == 0.0 {
                0
            } else {
                ((magnitude.log10() / 3.0).floor() as i32 * 3).clamp(-24, 24)
            }
        } else {
            SI_PREFIXES
                .iter()
                .find(|(_, p)| *p == prefix)
                .map(|(e, _)| *e)
                .ok_or("Invalid SI prefix")?
        };
        let suffix = SI_PREFIXES
            .iter()
            .find(|(e, _)| *e == exponent)
            .map(|(_, p)| *p)
            .unwrap_or("");
        (
            value / 10_f64.powi(exponent),
            if value == 0.0 { "" } else { suffix },
        )
    } else {
        if !format["siPrefix"].is_null() {
            return Err("siPrefix requires SI notation".into());
        }
        (value, "")
    };
    // Neighbors need different labels, unless the chart says how many decimals it wants.
    let step = step.unwrap_or(raw_value.abs()) * (value / raw_value).abs();
    let size = if axis["scale"]["type"] == "log" {
        step.min(value.abs())
    } else {
        step
    };
    let decimals = if format["maximumFractionDigits"].is_null() && size.is_finite() {
        (decimals..20)
            .find(|decimals| {
                let power = 10_f64.powi(*decimals as i32);
                (value * power - (value * power).round()).abs() <= size * power / 20.0
            })
            .unwrap_or(20)
    } else {
        decimals
    };
    let mut label = format!("{value:.decimals$}");
    if label.contains('.') {
        label = label.trim_end_matches('0').trim_end_matches('.').to_owned();
    }
    if label == "-0" {
        label = "0".into();
    }
    if language != "en" {
        label = label.replace('.', ",");
    }
    if percent {
        label.push('%')
    }
    label.push_str(suffix);
    Ok(label)
}

const SI_PREFIXES: [(i32, &str); 17] = [
    (-24, "y"),
    (-21, "z"),
    (-18, "a"),
    (-15, "f"),
    (-12, "p"),
    (-9, "n"),
    (-6, "µ"),
    (-3, "m"),
    (0, ""),
    (3, "k"),
    (6, "M"),
    (9, "G"),
    (12, "T"),
    (15, "P"),
    (18, "E"),
    (21, "Z"),
    (24, "Y"),
];
