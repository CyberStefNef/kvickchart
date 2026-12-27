//! Numbers without a pattern, from 0 to 1, for tests.

pub(super) fn noise(index: usize) -> f64 {
    ((index as u64).wrapping_mul(2_654_435_761) % 4_294_967_296) as f64 / 4_294_967_296.0
}

/// Pairs of these fill an area, where those of `noise` lie on a few lines.
pub(super) fn mixed(index: usize) -> f64 {
    ((index as f64 * 12.9898).sin() * 43758.5453).rem_euclid(1.0)
}
