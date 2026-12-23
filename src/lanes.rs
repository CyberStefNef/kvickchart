//! Four f32 lanes: WASM SIMD in the shipped module, arrays everywhere else.
//! Both run the same callers, so native tests cover the browser algorithm.

use std::ops::{Add, Mul, Sub};

#[cfg(all(target_arch = "wasm32", target_feature = "simd128"))]
mod imp {
    use core::arch::wasm32::*;

    pub(super) type Lanes = v128;

    #[inline(always)]
    pub(super) fn splat(value: f32) -> Lanes {
        f32x4_splat(value)
    }
    #[inline(always)]
    pub(super) fn unzip(points: &[[f32; 2]; 4]) -> [Lanes; 2] {
        let [a, b, c, d] = *points;
        let low = f32x4(a[0], a[1], b[0], b[1]);
        let high = f32x4(c[0], c[1], d[0], d[1]);
        [
            i32x4_shuffle::<0, 2, 4, 6>(low, high),
            i32x4_shuffle::<1, 3, 5, 7>(low, high),
        ]
    }
    #[inline(always)]
    pub(super) fn add(a: Lanes, b: Lanes) -> Lanes {
        f32x4_add(a, b)
    }
    #[inline(always)]
    pub(super) fn sub(a: Lanes, b: Lanes) -> Lanes {
        f32x4_sub(a, b)
    }
    #[inline(always)]
    pub(super) fn mul(a: Lanes, b: Lanes) -> Lanes {
        f32x4_mul(a, b)
    }
    #[inline(always)]
    pub(super) fn greater(a: Lanes, b: Lanes) -> Lanes {
        f32x4_gt(a, b)
    }
    #[inline(always)]
    pub(super) fn select(a: Lanes, b: Lanes, mask: Lanes) -> Lanes {
        v128_bitselect(a, b, mask)
    }
    #[inline(always)]
    pub(super) fn to_array(a: Lanes) -> [f32; 4] {
        [
            f32x4_extract_lane::<0>(a),
            f32x4_extract_lane::<1>(a),
            f32x4_extract_lane::<2>(a),
            f32x4_extract_lane::<3>(a),
        ]
    }
}

#[cfg(not(all(target_arch = "wasm32", target_feature = "simd128")))]
mod imp {
    use std::array::from_fn;

    pub(super) type Lanes = [f32; 4];

    #[inline(always)]
    pub(super) fn splat(value: f32) -> Lanes {
        [value; 4]
    }
    #[inline(always)]
    pub(super) fn unzip(points: &[[f32; 2]; 4]) -> [Lanes; 2] {
        [points.map(|point| point[0]), points.map(|point| point[1])]
    }
    #[inline(always)]
    pub(super) fn add(a: Lanes, b: Lanes) -> Lanes {
        from_fn(|lane| a[lane] + b[lane])
    }
    #[inline(always)]
    pub(super) fn sub(a: Lanes, b: Lanes) -> Lanes {
        from_fn(|lane| a[lane] - b[lane])
    }
    #[inline(always)]
    pub(super) fn mul(a: Lanes, b: Lanes) -> Lanes {
        from_fn(|lane| a[lane] * b[lane])
    }
    /// All mask bits of a lane are set or clear, as in WASM.
    #[inline(always)]
    pub(super) fn greater(a: Lanes, b: Lanes) -> Lanes {
        from_fn(|lane| f32::from_bits(if a[lane] > b[lane] { u32::MAX } else { 0 }))
    }
    #[inline(always)]
    pub(super) fn select(a: Lanes, b: Lanes, mask: Lanes) -> Lanes {
        from_fn(|lane| {
            if mask[lane].to_bits() == 0 {
                b[lane]
            } else {
                a[lane]
            }
        })
    }
    #[inline(always)]
    pub(super) fn to_array(a: Lanes) -> [f32; 4] {
        a
    }
}

#[derive(Clone, Copy)]
pub(crate) struct F32x4(imp::Lanes);

impl F32x4 {
    #[inline(always)]
    pub(crate) fn splat(value: f32) -> Self {
        Self(imp::splat(value))
    }
    /// The x lanes and the y lanes of four points.
    #[inline(always)]
    pub(crate) fn unzip(points: &[[f32; 2]; 4]) -> [Self; 2] {
        imp::unzip(points).map(Self)
    }
    /// Lane mask for `select`. False where either side is NaN.
    #[inline(always)]
    pub(crate) fn greater(self, other: Self) -> Self {
        Self(imp::greater(self.0, other.0))
    }
    /// `self` where `mask` is set, otherwise `other`.
    #[inline(always)]
    pub(crate) fn select(self, other: Self, mask: Self) -> Self {
        Self(imp::select(self.0, other.0, mask.0))
    }
    /// Clamp to 0..=1. NaN becomes 0.
    #[inline(always)]
    pub(crate) fn clamp_unit(self) -> Self {
        let (zero, one) = (Self::splat(0.0), Self::splat(1.0));
        let positive = self.select(zero, self.greater(zero));
        one.select(positive, positive.greater(one))
    }
    #[inline(always)]
    pub(crate) fn to_array(self) -> [f32; 4] {
        imp::to_array(self.0)
    }
}

impl Add for F32x4 {
    type Output = Self;
    #[inline(always)]
    fn add(self, other: Self) -> Self {
        Self(imp::add(self.0, other.0))
    }
}
impl Sub for F32x4 {
    type Output = Self;
    #[inline(always)]
    fn sub(self, other: Self) -> Self {
        Self(imp::sub(self.0, other.0))
    }
}
impl Mul for F32x4 {
    type Output = Self;
    #[inline(always)]
    fn mul(self, other: Self) -> Self {
        Self(imp::mul(self.0, other.0))
    }
}
