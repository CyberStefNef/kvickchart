use crate::axis_ticks::{AxisKind, build_axis_tick_values, build_time_tick_values};
use crate::{NativePreparedScale, NativeScaleSpec, NativeScaleType};

pub(super) fn tick_values(scale: &NativePreparedScale, tick_count: usize) -> Vec<f64> {
    if let Some(values) = &scale.tick_values {
        let lo = scale.domain[0].min(scale.domain[1]);
        let hi = scale.domain[0].max(scale.domain[1]);
        return values
            .iter()
            .copied()
            .filter(|v| v.is_finite() && *v >= lo && *v <= hi)
            .collect();
    }
    if let Some(count) = scale.category_count {
        return build_axis_tick_values(
            scale.domain[0],
            scale.domain[1],
            tick_count,
            AxisKind::Category,
        )
        .into_iter()
        .filter(|value| *value >= 0.0 && *value < count as f64)
        .collect();
    }
    match scale.scale.kind {
        NativeScaleType::Linear | NativeScaleType::Time if scale.kind == AxisKind::Date => {
            let time_zone = scale.time_zone.as_deref();
            build_time_tick_values(scale.domain[0], scale.domain[1], tick_count, &mut |utc| {
                crate::time_zone::utc_offset_ms(time_zone, utc)
            })
        }
        NativeScaleType::Linear | NativeScaleType::Time => {
            build_axis_tick_values(scale.domain[0], scale.domain[1], tick_count, scale.kind)
        }
        NativeScaleType::Log | NativeScaleType::Symlog => {
            let transformed = [
                transform(scale.scale, scale.domain[0]),
                transform(scale.scale, scale.domain[1]),
            ];
            build_axis_tick_values(transformed[0], transformed[1], tick_count, AxisKind::Number)
                .into_iter()
                .map(|value| untransform(scale.scale, value))
                .filter(|value| value.is_finite())
                .collect()
        }
    }
}

pub(super) fn interpolate_position(value: f64, scale: &NativePreparedScale) -> f64 {
    let domain = [
        transform(scale.scale, scale.domain[0]),
        transform(scale.scale, scale.domain[1]),
    ];
    let transformed = transform(scale.scale, value);
    let mut range = scale.range;
    if scale.scale.reverse {
        range.swap(0, 1);
    }
    let span = domain[1] - domain[0];
    if !span.is_finite() || span.abs() <= f64::EPSILON || !transformed.is_finite() {
        return f64::NAN;
    }
    let mut fraction = (transformed - domain[0]) / span;
    if scale.scale.clamp {
        fraction = fraction.clamp(0.0, 1.0);
    }
    range[0] + fraction * (range[1] - range[0])
}

pub(super) fn inverse_interpolate_position(pixel: f64, scale: &NativePreparedScale) -> f64 {
    let transformed_domain = [
        transform(scale.scale, scale.domain[0]),
        transform(scale.scale, scale.domain[1]),
    ];
    let mut range = scale.range;
    if scale.scale.reverse {
        range.swap(0, 1);
    }
    let transformed = inverse_interpolate_axis_position(pixel, transformed_domain, range);
    untransform(scale.scale, transformed)
}

pub(super) fn inverse_interpolate_axis_position(
    pixel: f64,
    domain: [f64; 2],
    range: [f64; 2],
) -> f64 {
    let span = range[1] - range[0];
    if !span.is_finite() || span.abs() <= f64::EPSILON {
        return domain[0];
    }
    let fraction = (pixel - range[0]) / span;
    domain[0] + fraction * (domain[1] - domain[0])
}

pub(super) fn transform(scale: NativeScaleSpec, value: f64) -> f64 {
    match scale.kind {
        NativeScaleType::Linear | NativeScaleType::Time => value,
        NativeScaleType::Log => value.log(scale.base),
        NativeScaleType::Symlog => value.signum() * (1.0 + value.abs() / scale.constant).ln(),
    }
}

pub(super) fn untransform(scale: NativeScaleSpec, value: f64) -> f64 {
    match scale.kind {
        NativeScaleType::Linear | NativeScaleType::Time => value,
        NativeScaleType::Log => scale.base.powf(value),
        NativeScaleType::Symlog => value.signum() * value.abs().exp_m1() * scale.constant,
    }
}
