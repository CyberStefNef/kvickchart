//! GPU-ready scene construction, mark geometry, and clipping.

use super::*;
use crate::cell_scene::{CellBuild, CellPlan, native_cell_bytes};
use crate::geometry::{PointOrder, PointSieve, SIEVE_BITS};
use crate::path_scene::{PathBuild, PathOutput, PathReach, native_is_long_path, native_path_bytes};

pub(super) fn native_empty_prepared_scene(metrics: RenderMetrics) -> PreparedScene {
    PreparedScene {
        heatmaps: Vec::new(),
        cells: Vec::new(),
        cell_layers: Vec::new(),
        palette: PaletteUniforms {
            colors: [[0.0; 4]; PALETTE_CAPACITY],
        },
        solid_vertices: Vec::new(),
        fills: Vec::new(),
        axis_ranges: Vec::new(),
        layer_ranges: Vec::new(),
        layer_ids: Vec::new(),
        dimmed_layers: Vec::new(),
        draw_groups: Vec::new(),
        line_segments: Vec::new(),
        compact_line_segments: Vec::new(),
        line_draws: Vec::new(),
        resident_full_coverage: false,
        resident_points: Vec::new(),
        resident_styles: Vec::new(),
        resident_lods: Vec::new(),
        resident_boxes: Vec::new(),
        resident_limits: Vec::new(),
        raw_points: 0,
        line_uniforms: LineUniforms {
            viewport: [metrics.width as f32, metrics.height as f32],
            scale: [1.0, 1.0],
            translate: [0.0, 0.0],
            _padding: [0.0, 0.0],
        },
        point_layers: Vec::new(),
        marker_instances: Vec::new(),
        marker_uniforms: MarkerUniforms {
            viewport: [metrics.width as f32, metrics.height as f32],
            translate: [0.0, 0.0],
            scale: [1.0, 1.0],
            _padding: [0.0; 2],
        },
        clear_color: [1.0; 4],
        plot_area: [0, 0, metrics.width.max(1), metrics.height.max(1)],
    }
}

/// Millions of points need more memory than a worker may have. Report that instead of aborting.
pub(super) fn native_reserve_markers(
    markers: &mut Vec<MarkerInstance>,
    additional: usize,
) -> KvickResult<()> {
    if markers.capacity() - markers.len() >= additional {
        return Ok(());
    }
    markers
        .try_reserve_exact(additional.max(markers.len() / 2))
        .or_else(|_| markers.try_reserve_exact(additional))
        .map_err(|_| KvickError::message(MEMORY_FULL))
}

/// Whether a scene of one view is much sooner there than one for all of them.
pub(super) fn native_view_is_cheaper(layout: &NativePreparedLayout) -> bool {
    native_has_envelopes(layout) && !native_keeps_only_places(layout)
}

/// Whether the min/max envelopes answer for a view what reducing all samples would take long for.
fn native_has_envelopes(layout: &NativePreparedLayout) -> bool {
    const SAMPLES: usize = 30_000;
    layout.series.iter().all(|series| {
        matches!(series.mark, MarkKind::Line | MarkKind::Area | MarkKind::Bar)
            && series.line_envelope.is_some()
            && !native_goes_back_and_forth(series)
    }) && layout
        .series
        .iter()
        .map(|series| series.length)
        .sum::<usize>()
        > SAMPLES
}

/// Whether the x of a line has no order. All of its samples are part of its resident scene.
pub(super) fn native_goes_back_and_forth(series: &NativePreparedSeries) -> bool {
    series.mark == MarkKind::Line && !matches!(series.x_direction, Some(1) | Some(-1))
}

/// An area has no detail levels: the GPU would draw every edge of it for every frame.
fn native_has_long_area(layout: &NativePreparedLayout) -> bool {
    const EDGES: usize = 100_000;
    let areas = layout.series.iter().filter(|s| s.mark == MarkKind::Area);
    let edges: usize = areas
        .filter_map(|series| series.line_envelope.as_ref())
        .map(|envelope| envelope.varying_samples())
        .sum();
    edges > EDGES && native_has_envelopes(layout)
}

/// Reducing all samples of such a series takes the worker longer than a reader waits for a zoom.
pub(super) fn native_has_long_series(layout: &NativePreparedLayout) -> bool {
    const SAMPLES: usize = 2_000_000;
    layout.series.iter().any(|series| series.length > SAMPLES)
}

/// Scene refinement advances by one series or a bounded scatter chunk so the
/// worker can service input between steps. The visible GPU scene remains resident until completion.
pub(super) struct NativeSceneBuilder {
    pub(super) scene: PreparedScene,
    pub(super) metrics: RenderMetrics,
    pane_index: usize,
    series_index: usize,
    group: Option<SceneDrawGroup>,
    points: Option<NativePointsBuild>,
    /// A line that goes back and forth, while its segments are being read.
    path: Option<PathBuild>,
    /// A heatmap, while its cells are being added.
    cells: Option<CellBuild>,
    geometry_layout: NativePreparedLayout,
    pub(super) full_coverage: bool,
    /// For a tail: the rows of each series that the resident scene has already.
    known_rows: Option<Vec<usize>>,
    /// Only what each frame draws anew, for a resident scene that has the rest.
    live_only: bool,
    /// Whether the picture should be there soon, even if a close view then has to wait for more.
    quick: bool,
    /// Whether such detail is missing.
    pub(super) unfinished: bool,
}

/// Keep half a viewport of real geometry on either side of line charts. Mapping
/// stays identical; the draw group's original scissor still clips the display.
/// This lets zoom-out and pan previews reveal data while refinement catches up.
pub(super) fn native_geometry_layout(
    layout: &NativePreparedLayout,
    metrics: RenderMetrics,
) -> NativePreparedLayout {
    let mut geometry = layout.clone();
    if layout
        .series
        .iter()
        .any(|series| series.mark != MarkKind::Line || series.show_markers)
    {
        return geometry;
    }
    // Leave headroom under the portable 256 MiB buffer limit. Dense reducers
    // can emit first/min/max/last for each occupied pixel column.
    let visible_bytes: f64 = layout
        .series
        .iter()
        .filter_map(|series| {
            let pane = layout
                .panes
                .iter()
                .find(|pane| pane.pane_id == series.pane_id)?;
            Some(
                (pane.rect[2] * f64::from(metrics.device_pixel_ratio) * 4.0 + 2.0)
                    * std::mem::size_of::<LineSegmentInstance>() as f64,
            )
        })
        .sum();
    let coverage = ((240.0 * 1024.0 * 1024.0) / visible_bytes.max(1.0)).clamp(1.0, 2.0);
    let margin = (coverage - 1.0) * 0.5;
    for pane in &mut geometry.panes {
        pane.rect[0] -= pane.rect[2] * margin;
        pane.rect[2] *= coverage;
    }
    for scale in &mut geometry.scales {
        if scale.dimension != "x" {
            continue;
        }
        let transformed = scale.domain.map(|v| native_scale_transform(scale.scale, v));
        let span = (transformed[1] - transformed[0]) * margin;
        let domain = [transformed[0] - span, transformed[1] + span]
            .map(|v| native_scale_untransform(scale.scale, v));
        if !domain.iter().all(|v| v.is_finite()) {
            return layout.clone();
        }
        scale.domain = domain;
        let width = (scale.range[1] - scale.range[0]) * margin;
        scale.range[0] -= width;
        scale.range[1] += width;
    }
    geometry
}

/// Whether a view of the series can be a transform of all of its geometry.
fn native_can_stay(layout: &NativePreparedLayout, series: &NativePreparedSeries) -> bool {
    if native_is_tangle(series) {
        return true;
    }
    let linear = series.curve == LineCurve::Linear;
    let stays = match series.mark {
        MarkKind::Line | MarkKind::Scatter | MarkKind::Interval => linear,
        MarkKind::Area => series.curve != LineCurve::Smooth,
        MarkKind::Heatmap => {
            native_mark_series(layout, series).is_some_and(|data| data.grid.is_some())
                || super::native_heatmap::cells(layout, series).is_some()
        }
        _ => false,
    };
    stays && series.stroke_dash == StrokeDash::Solid
}

/// The points of a tail from which on it pays off to draw only as many as a view needs.
const LONG_POINT_TAIL: usize = 1 << 17;
/// Fewer points and cells are drawn anew as quickly as they would be moved.
const MANY_PLACES: usize = 20_000;

/// Whether rows of the series show as single places: as points or cells. A view of these is a
/// transform of all of them. Points with a look of their own are too large to keep many.
fn native_has_places(layout: &NativePreparedLayout, series: &NativePreparedSeries) -> bool {
    native_has_points(series) && series.point_styles.is_empty()
        || super::native_heatmap::cells(layout, series).is_some()
}

/// Whether the resident scene has only the points and cells of a chart, while each frame draws
/// everything else anew. That is for shapes that change with the view, and for lines so long that
/// reducing them would block the worker.
fn native_keeps_only_places(layout: &NativePreparedLayout) -> bool {
    let places = |series: &&NativePreparedSeries| native_has_places(layout, series);
    let rows = layout
        .series
        .iter()
        .filter(places)
        .map(|series| series.length);
    if rows.sum::<usize>() < MANY_PLACES || native_all_are_places(layout) {
        return false;
    }
    let long = |series: &NativePreparedSeries| {
        series.length > super::resident_scene::RENEWABLE_SAMPLES
            && series.mark == MarkKind::Line
            && !native_goes_back_and_forth(series)
            && series.line_envelope.is_some()
    };
    layout
        .series
        .iter()
        .all(|series| !series.mark.is_polar() && series.point_styles.is_empty())
        && (layout.series.iter().any(long)
            || native_has_long_area(layout)
            || !native_shapes_can_stay(layout))
}

/// Whether each frame draws the shapes of a series anew. Its points may stay nevertheless.
pub(super) fn native_is_live(layout: &NativePreparedLayout, series: &NativePreparedSeries) -> bool {
    series.mark == MarkKind::Interval
        || series.mark != MarkKind::Scatter
            && native_mark_series(layout, series).is_none_or(|data| data.grid.is_none())
            && super::native_heatmap::cells(layout, series).is_none()
            && native_keeps_only_places(layout)
}

/// Whether a scale is one that the points and cells of a resident scene lie on.
fn native_scale_has_places(layout: &NativePreparedLayout, index: usize) -> bool {
    layout.series.iter().any(|series| {
        [series.x_scale_index, series.y_scale_index].contains(&index)
            && native_has_places(layout, series)
    })
}

/// Whether each pair of axes in a pane can move on its own.
pub(super) fn native_axes_are_independent(layout: &NativePreparedLayout, pane_id: &str) -> bool {
    if native_keeps_only_places(layout) {
        return true;
    }
    let mut series = layout.series.iter().filter(|s| s.pane_id == pane_id);
    series.all(|series| {
        matches!(
            series.mark,
            MarkKind::Line | MarkKind::Area | MarkKind::Scatter
        ) || super::native_heatmap::cells(layout, series).is_some()
    })
}

/// Whether a resident scene can have the shapes of all series.
fn native_shapes_can_stay(layout: &NativePreparedLayout) -> bool {
    // Indexed interval panes refresh their small rectangle sets per view. Keep
    // mixed paint ordering on the conservative path within an individual pane.
    let mixed = |s: &NativePreparedSeries| {
        let mut others = layout.series.iter().filter(|o| o.pane_id == s.pane_id);
        others.any(|other| other.mark != MarkKind::Interval)
    };
    layout.series.iter().all(|s| {
        native_can_stay(layout, s)
            && (s.mark != MarkKind::Area || matches!(s.x_direction, Some(1) | Some(-1)))
            && (s.mark != MarkKind::Interval || !mixed(s))
    }) && layout.scales.iter().all(|scale| {
        !scale.scale.clamp
            && matches!(
                scale.scale.kind,
                NativeScaleType::Linear | NativeScaleType::Time | NativeScaleType::Symlog
            )
    })
}

/// Whether a view of places on this scale is a transform of all of them.
fn native_places_can_stay(scale: &NativePreparedScale) -> bool {
    // Values beyond the edge of such an axis lie on it.
    !scale.scale.clamp
        && matches!(
            scale.scale.kind,
            NativeScaleType::Linear
                | NativeScaleType::Time
                | NativeScaleType::Symlog
                | NativeScaleType::Log
        )
}

/// Retain the complete data extent. Vertical-error reduction makes these
/// vertices valid at every time-axis zoom; the original pane scissor clips them.
fn native_full_geometry_layout(layout: &NativePreparedLayout) -> Option<NativePreparedLayout> {
    let only_places = native_has_only_places(layout);
    if !only_places && !native_shapes_can_stay(layout) {
        return None;
    }
    let mut geometry = layout.clone();
    for (index, scale) in geometry.scales.iter_mut().enumerate() {
        if only_places {
            if !native_scale_has_places(layout, index) {
                continue;
            }
            if !native_places_can_stay(scale) {
                return None;
            }
        }
        let mut domain = scale.domain;
        for series in layout.series.iter().filter(|s| {
            (!only_places || native_has_places(layout, s))
                && s.pane_id == scale.pane_id
                && if scale.dimension == "x" {
                    s.x_axis_id == scale.axis_id
                } else {
                    s.y_axis_id == scale.axis_id
                }
        }) {
            if let Some(bounds) = series.bounds {
                let (lo, hi) = if scale.dimension == "x" {
                    (bounds.x_min, bounds.x_max)
                } else {
                    (bounds.y_min, bounds.y_max)
                };
                // What is not above zero has no place on a logarithmic axis.
                if native_scale_transform(scale.scale, lo).is_finite() {
                    domain[0] = domain[0].min(lo);
                }
                domain[1] = domain[1].max(hi);
            }
        }
        if !domain.iter().all(|v| v.is_finite()) {
            return None;
        }
        let mut range = domain.map(|v| interpolate_scale_position(v, scale));
        if scale.scale.reverse {
            range.swap(0, 1);
        }
        scale.domain = domain;
        scale.range = range;
    }
    for pane in &mut geometry.panes {
        let mut left = pane.rect[0];
        let mut right = left + pane.rect[2];
        let mut top = pane.rect[1];
        let mut bottom = top + pane.rect[3];
        for scale in geometry.scales.iter().filter(|s| s.pane_id == pane.pane_id) {
            if scale.dimension == "x" {
                left = left.min(scale.range[0].min(scale.range[1]));
                right = right.max(scale.range[0].max(scale.range[1]));
            } else {
                top = top.min(scale.range[0].min(scale.range[1]));
                bottom = bottom.max(scale.range[0].max(scale.range[1]));
            }
        }
        pane.rect[0] = left;
        pane.rect[2] = right - left;
        pane.rect[1] = top;
        pane.rect[3] = bottom - top;
    }
    Some(geometry)
}

pub(super) fn native_scene_column_unchanged(a: &StoredColumn, b: &StoredColumn) -> bool {
    match (a, b) {
        (StoredColumn::Packed { values: a, .. }, StoredColumn::Packed { values: b, .. }) => {
            Arc::ptr_eq(a, b)
        }
        (StoredColumn::Numeric { values: a, .. }, StoredColumn::Numeric { values: b, .. }) => {
            Arc::ptr_eq(a, b)
        }
        (
            StoredColumn::Range {
                start: a,
                step: a_step,
                length: a_len,
                ..
            },
            StoredColumn::Range {
                start: b,
                step: b_step,
                length: b_len,
                ..
            },
        ) => a == b && a_step == b_step && a_len == b_len,
        _ => false,
    }
}

/// Horizontal zoom preserves the vertical error bound of resident lines and
/// area boundaries. Vertical zoom-in refines that geometry cooperatively.
pub(super) fn native_full_scene_reusable(
    previous: &NativePreparedLayout,
    next: &NativePreparedLayout,
) -> bool {
    native_full_scene_source_unchanged(previous, next)
        && native_axis_preview_geometry_reusable(next, &previous.scales, &HashMap::new())
}

/// Only reduced line/area boundaries owe refinement when magnified vertically.
/// Scatter centers are exact source positions; their shader expands marker size
/// after the affine transform, so XY zoom does not change their error bound.
pub(super) fn native_axis_preview_geometry_reusable(
    layout: &NativePreparedLayout,
    basis: &[NativePreparedScale],
    domains: &HashMap<String, [f64; 2]>,
) -> bool {
    native_has_only_places(layout)
        || layout
            .scales
            .iter()
            .filter(|axis| axis.dimension == "y")
            .all(|axis| {
                !layout.series.iter().any(|series| {
                    series.pane_id == axis.pane_id
                        && series.y_axis_id == axis.axis_id
                        && matches!(series.mark, MarkKind::Line | MarkKind::Area)
                        && !native_goes_back_and_forth(series)
                }) || native_axis_basis_preview(
                    layout,
                    basis,
                    domains,
                    &axis.pane_id,
                    &axis.axis_id,
                )
                .is_some_and(|(scale, _)| {
                    scale <= 1.0 + 1e-10
                        || (scale <= MAX_RESIDENT_SURFACE_GROWTH
                            && scale / native_axis_range_growth(axis, basis) <= 1.0 + 1e-10)
                })
            })
}

/// A taller plot magnifies the reduced geometry without showing any new
/// detail. Up to this factor the 0.125-pixel reduction error stays below 0.16
/// pixels, so a resize drag keeps the resident scene instead of rebuilding it
/// for every step. Domain zoom-in gets no such allowance.
const MAX_RESIDENT_SURFACE_GROWTH: f64 = 1.25;

fn native_axis_range_growth(axis: &NativePreparedScale, basis: &[NativePreparedScale]) -> f64 {
    basis
        .iter()
        .find(|scale| scale.pane_id == axis.pane_id && scale.axis_id == axis.axis_id)
        .map_or(1.0, |scale| {
            (axis.range[1] - axis.range[0]) / (scale.range[1] - scale.range[0])
        })
}

/// Bound f32 storage, uniform conversion and non-fused shader arithmetic in
/// backing pixels. A narrow view or large pan can amplify coordinate rounding
/// even when vertical shape error is unchanged. Rebase cooperatively when the
/// same 0.125-pixel geometry tolerance would no longer hold. `geometry` is the
/// surface the scene was built for: fills and markers store its clip space.
pub(super) fn native_axis_preview_precision_reusable(
    layout: &NativePreparedLayout,
    basis: &[NativePreparedScale],
    domains: &HashMap<String, [f64; 2]>,
    metrics: RenderMetrics,
    geometry: RenderMetrics,
) -> bool {
    // Grid shaders invert each live f64 view into a small local sample index.
    // Their textures contain values, never screen-space coordinates to rebase.
    if super::native_heatmap::only_grids(layout) {
        return true;
    }
    // Rounding must not leave gaps between the cells of a heatmap, see their shader.
    let cells = |series| super::native_heatmap::cells(layout, series).is_some();
    let tolerance = if layout.series.iter().any(cells) {
        1.0 / 32.0
    } else {
        0.125
    };
    fn half_ulp(value: f64) -> f64 {
        let value = value.abs() as f32;
        f64::from(value.next_up() - value) * 0.5
    }
    let only_places = native_has_only_places(layout);
    layout.scales.iter().enumerate().all(|(index, axis)| {
        if only_places && !native_scale_has_places(layout, index) {
            return true;
        }
        let Some((scale, translate)) =
            native_axis_basis_preview(layout, basis, domains, &axis.pane_id, &axis.axis_id)
        else {
            return false;
        };
        let [extent, geometry_extent] = [metrics, geometry].map(|surface| {
            f64::from(if axis.dimension == "x" {
                surface.width
            } else {
                surface.height
            })
        });
        if scale == 1.0 && translate == 0.0 && extent == geometry_extent {
            return true;
        }
        if scale <= 0.0 {
            return false;
        }
        let density = f64::from(metrics.device_pixel_ratio);
        let scale32 = scale as f32;
        let shift32 = translate as f32 * metrics.device_pixel_ratio;
        let shift = translate * density;
        let target = axis.range.map(|v| v * density);
        let source = target.map(|v| (v - shift) / scale);
        let source_max = source[0].abs().max(source[1].abs());
        let target_max = target[0].abs().max(target[1].abs());
        let source_error = half_ulp(source_max);
        let s = f64::from(scale32);
        let product_error = s.abs() * source_error
            + (s - scale).abs() * source_max
            + half_ulp(s.abs() * (source_max + source_error));
        let shift_error = (f64::from(shift32) - shift).abs();
        let pixel_error =
            product_error + shift_error + half_ulp(target_max + product_error + shift_error);
        // Native solids/markers also convert stored pixels into clip space.
        let clip_scale = scale * geometry_extent / extent;
        let clip_scale32 = scale32 * (geometry_extent as f32 / extent as f32);
        let clip_source = source.map(|v| 2.0 * v / geometry_extent - 1.0);
        let clip_max = clip_source[0].abs().max(clip_source[1].abs());
        let division_error = source_error / geometry_extent
            + half_ulp((source_max + source_error) / geometry_extent);
        let clip_source_error = division_error * 2.0 + half_ulp(clip_max + division_error * 2.0);
        let signed_shift = if axis.dimension == "x" { 1.0 } else { -1.0 };
        let clip_shift = signed_shift * (clip_scale - 1.0 + 2.0 * shift / extent);
        let clip_shift32 = if axis.dimension == "x" {
            clip_scale32 - 1.0 + shift32 * 2.0 / extent as f32
        } else {
            1.0 - clip_scale32 - shift32 * 2.0 / extent as f32
        };
        let clip_target_max = target
            .map(|v| (2.0 * v / extent - 1.0).abs())
            .into_iter()
            .fold(0.0, f64::max);
        let s = f64::from(clip_scale32);
        let clip_product_error = s.abs() * clip_source_error
            + (s - clip_scale).abs() * clip_max
            + half_ulp(s.abs() * (clip_max + clip_source_error));
        let clip_shift_error = (f64::from(clip_shift32) - clip_shift).abs();
        let projected_error = clip_product_error
            + clip_shift_error
            + half_ulp(clip_target_max + clip_product_error + clip_shift_error);
        // Marker shaders convert the transformed center back into pixels before
        // snapping. Account for that final addition and multiplication as well.
        let clip_error =
            (projected_error + half_ulp(clip_target_max + projected_error + 1.0)) * extent * 0.5
                + half_ulp(target_max + projected_error * extent * 0.5);
        pixel_error.is_finite()
            && clip_error.is_finite()
            && pixel_error.max(clip_error) <= tolerance
    })
}

const RESIDENT_GEOMETRY_BUDGET_BYTES: usize = 240 * 1024 * 1024;

/// Into how many cells the points of a series are sorted, as a power of two, if all points of the
/// chart are more than the GPU should hold.
fn native_sieve_bits(layout: &NativePreparedLayout) -> Option<u32> {
    let points = layout
        .series
        .iter()
        .filter(|series| native_has_points(series) && series.point_styles.is_empty());
    let rows: usize = points.clone().map(|series| series.length).sum();
    let shares = points.count().next_power_of_two().ilog2();
    (rows > 1 << SIEVE_BITS).then(|| SIEVE_BITS - shares.min(8))
}

/// So many points may lie in one view before those that others cover are left out.
const VIEW_POINTS: usize = 1 << 21;

/// Bound full-source primitives before allocating them. Full area bounds include
/// every top/baseline point, so each interval emits at most one shape.
fn native_full_series_geometry_bytes(
    layout: &NativePreparedLayout,
    series: &NativePreparedSeries,
) -> usize {
    let intervals = series.length.saturating_sub(1);
    let markers = if !native_has_points(series) {
        0
    } else if series.point_styles.is_empty() {
        let most = native_sieve_bits(layout).map_or(usize::MAX, |bits| (9 << bits) / 8);
        series
            .length
            .min(most)
            .saturating_mul(std::mem::size_of::<[f32; 2]>())
    } else {
        series
            .length
            .saturating_mul(std::mem::size_of::<MarkerInstance>())
    };
    let geometry = match series.mark {
        // It takes as much as the pixels of a view can show.
        _ if series.mark != MarkKind::Interval && native_is_live(layout, series) => 0,
        MarkKind::Area => intervals
            .saturating_mul(std::mem::size_of::<FillInstance>())
            .saturating_add(if series.area_line {
                intervals
                    .saturating_mul(if series.curve == LineCurve::Linear {
                        1
                    } else {
                        2
                    })
                    .saturating_mul(std::mem::size_of::<LineSegmentInstance>())
            } else {
                0
            }),
        MarkKind::Interval => series
            .length
            .saturating_mul(6 * std::mem::size_of::<SolidVertex>()),
        MarkKind::Line if native_goes_back_and_forth(series) => native_path_bytes(series),
        MarkKind::Line => series.length.saturating_mul(8),
        MarkKind::Heatmap if super::native_heatmap::cells(layout, series).is_some() => {
            native_cell_bytes(series.length)
        }
        _ => 0,
    };
    geometry.saturating_add(markers)
}

fn native_scene_geometry_bytes(scene: &PreparedScene) -> usize {
    [
        scene.resident_points.len().saturating_mul(8),
        scene
            .line_segments
            .len()
            .saturating_mul(std::mem::size_of::<LineSegmentInstance>()),
        scene
            .compact_line_segments
            .len()
            .saturating_mul(std::mem::size_of::<CompactLineSegmentInstance>()),
        scene
            .solid_vertices
            .len()
            .saturating_mul(std::mem::size_of::<SolidVertex>()),
        scene
            .marker_instances
            .len()
            .saturating_mul(std::mem::size_of::<MarkerInstance>()),
        std::mem::size_of_val(scene.fills.as_slice()),
        std::mem::size_of_val(scene.cells.as_slice()),
        scene
            .cell_layers
            .iter()
            .filter_map(|layer| layer.grid.as_ref())
            .map(|grid| std::mem::size_of_val(grid.values.as_slice()))
            .sum(),
        scene
            .point_layers
            .iter()
            .map(|layer| layer.len().saturating_mul(std::mem::size_of::<[f32; 2]>()))
            .sum(),
    ]
    .into_iter()
    .fold(0usize, usize::saturating_add)
}

/// Domain feedback and metadata-only submissions must reuse the current scene,
/// including areas, markers and auxiliary baseline fields. Compare immutable
/// source identities and render metadata, never observation values.
pub(super) fn native_scene_layout_unchanged(
    a: &NativePreparedLayout,
    b: &NativePreparedLayout,
) -> bool {
    let marks_same = match (&a.mark_data, &b.mark_data) {
        (None, None) => true,
        (Some(a), Some(b)) => Arc::ptr_eq(a, b),
        _ => false,
    };
    a.theme == b.theme
        && a.panes == b.panes
        && a.scales == b.scales
        && marks_same
        && a.source_columns.len() == b.source_columns.len()
        && a.source_columns
            .iter()
            .zip(b.source_columns.iter())
            .all(|((a_id, a), (b_id, b))| {
                a_id == b_id && a.revision() == b.revision() && native_scene_column_unchanged(a, b)
            })
        && a.series.len() == b.series.len()
        && a.series.iter().zip(b.series.iter()).all(|(a, b)| {
            native_series_look_same(a, b)
                && a.length == b.length
                && a.x_revision == b.x_revision
                && a.y_revision == b.y_revision
                && native_scene_column_unchanged(&a.x_column, &b.x_column)
                && native_scene_column_unchanged(&a.y_column, &b.y_column)
        })
}

/// Whether two series would draw the same rows in the same way.
fn native_series_look_same(a: &NativePreparedSeries, b: &NativePreparedSeries) -> bool {
    a.series_id == b.series_id
        && a.pane_id == b.pane_id
        && a.mark == b.mark
        && a.x_axis_id == b.x_axis_id
        && a.y_axis_id == b.y_axis_id
        && a.x_field_id == b.x_field_id
        && a.y_field_id == b.y_field_id
        && a.color == b.color
        && a.color_override == b.color_override
        && a.opacity == b.opacity
        && a.line_width == b.line_width
        && a.marker_radius == b.marker_radius
        && a.marker_shape == b.marker_shape
        && a.marker_stroke_width == b.marker_stroke_width
        && a.marker_stroke_color == b.marker_stroke_color
        && a.show_markers == b.show_markers
        && a.bar_width == b.bar_width
        && a.bar_band == b.bar_band
        && a.corner_radius == b.corner_radius
        && a.area_gradient == b.area_gradient
        && a.baseline == b.baseline
        && a.baseline_field == b.baseline_field
        && a.curve == b.curve
        && a.stroke_dash == b.stroke_dash
        && a.stroke_join == b.stroke_join
        && a.fill_color == b.fill_color
        && a.stroke_color == b.stroke_color
        && a.fill_opacity == b.fill_opacity
        && a.stroke_opacity == b.stroke_opacity
        && a.area_line == b.area_line
}

/// The resident geometry may belong to older domains and an older plot
/// rectangle: both are one affine map away from the new view. Source identity,
/// style and scale types must still match.
pub(super) fn native_full_scene_source_unchanged(
    previous: &NativePreparedLayout,
    next: &NativePreparedLayout,
) -> bool {
    native_resident_view(previous, next)
        .is_some_and(|transformed| native_scene_layout_unchanged(&transformed, next))
}

/// Whether the resident scene lacks only rows that were added to its series.
pub(super) fn native_full_scene_extended(
    previous: &NativePreparedLayout,
    next: &NativePreparedLayout,
) -> bool {
    let lineage = |layout: &NativePreparedLayout| Some(layout.mark_data.as_ref()?.lineage);
    if native_keeps_only_places(previous) != native_keeps_only_places(next) {
        return false;
    }
    let extended = |a: &NativePreparedSeries, b: &NativePreparedSeries| {
        let same_grid = || {
            let grid = |layout, series| native_mark_series(layout, series)?.grid.as_ref();
            grid(previous, a)
                .zip(grid(next, b))
                .is_some_and(|(a, b)| Arc::ptr_eq(a, b))
        };
        native_series_look_same(a, b)
            && match a.mark {
                // Every frame draws these anew.
                _ if native_is_live(next, b) && !native_has_points(b) => true,
                MarkKind::Heatmap => {
                    same_grid()
                        || a.length <= b.length
                            && super::native_heatmap::cells(previous, a).is_some()
                            && super::native_heatmap::cells(next, b).is_some()
                            && lineage(previous) == lineage(next)
                }
                _ => {
                    a.length <= b.length
                        && a.extended_since == b.extended_since
                        && a.x_direction == b.x_direction
                        && native_is_tangle(a) == native_is_tangle(b)
                        && (!native_is_tangle(b) || b.curve == LineCurve::Linear)
                        && a.line_gaps == b.line_gaps
                        && a.point_styles.is_empty()
                        && b.point_styles.is_empty()
                }
            }
    };
    native_resident_view(previous, next).is_some_and(|transformed| {
        transformed.theme == next.theme
            && transformed.panes == next.panes
            && transformed.scales == next.scales
            && transformed.series.len() == next.series.len()
            && transformed
                .series
                .iter()
                .zip(next.series.iter())
                .all(|(a, b)| extended(a, b))
    })
}

/// Whether nothing but rows was added. A scene of the rows before can then stay for a while, even if
/// it could not take in the new ones, as when a line goes back from now on.
pub(super) fn native_only_rows_added(
    previous: &NativePreparedLayout,
    next: &NativePreparedLayout,
) -> bool {
    let lineage = |layout: &NativePreparedLayout| Some(layout.mark_data.as_ref()?.lineage);
    let added = |a: &NativePreparedSeries, b: &NativePreparedSeries| {
        native_series_look_same(a, b)
            && a.length <= b.length
            && a.extended_since == b.extended_since
            && a.line_gaps == b.line_gaps
            && a.point_styles.is_empty()
            && b.point_styles.is_empty()
    };
    native_resident_view(previous, next).is_some_and(|transformed| {
        transformed.theme == next.theme
            && transformed.panes == next.panes
            && transformed.scales == next.scales
            && lineage(previous) == lineage(next)
            && previous.series.len() == next.series.len()
            && previous
                .series
                .iter()
                .zip(next.series.iter())
                .all(|(a, b)| added(a, b))
    })
}

/// The view of all rows, if a resident scene of that can show the present view while it moves. A
/// scene that starts with a deep zoom would lose the precision of all other places.
pub(super) fn native_view_of_all(view: &NativePreparedLayout) -> Option<NativePreparedLayout> {
    let geometry = native_full_geometry_layout(view).filter(|_| native_waits_for_rest(view))?;
    let mut all = view.clone();
    for (scale, full) in all.scales.iter_mut().zip(&geometry.scales) {
        scale.domain = full.domain;
    }
    native_axis_preview_geometry_reusable(view, &all.scales, &HashMap::new()).then_some(all)
}

/// Whether the last of these rows shows as a dot, which a line that goes on from there lacks.
pub(super) fn native_ends_with_dot(series: &NativePreparedSeries, rows: usize) -> bool {
    let visible = |index: usize| {
        series
            .line_gaps
            .apply(series.y_column.value_at(index))
            .is_finite()
    };
    let last = rows.checked_sub(1);
    matches!(series.mark, MarkKind::Line | MarkKind::Area)
        && last.is_some_and(|last| visible(last) && (last == 0 || !visible(last - 1)))
}

/// `previous` with the view of `next`, if a resident scene can show that at all.
fn native_resident_view(
    previous: &NativePreparedLayout,
    next: &NativePreparedLayout,
) -> Option<NativePreparedLayout> {
    let only_places = native_has_only_places(previous);
    let stays = |series| only_places || native_can_stay(previous, series);
    if previous.scales.len() != next.scales.len() || !previous.series.iter().all(stays) {
        return None;
    }
    let mut transformed = previous.clone();
    for (before, after) in transformed.panes.iter_mut().zip(&next.panes) {
        before.rect = after.rect;
    }
    let scales = transformed.scales.iter_mut().zip(&next.scales);
    for (index, (before, after)) in scales.enumerate() {
        let moves = if only_places {
            !native_scale_has_places(previous, index) || native_places_can_stay(before)
        } else {
            !before.scale.clamp
                && matches!(
                    before.scale.kind,
                    NativeScaleType::Linear | NativeScaleType::Time | NativeScaleType::Symlog
                )
        };
        if !moves
            || !before
                .domain
                .iter()
                .chain(&after.domain)
                .all(|v| v.is_finite())
            || before.domain[0] >= before.domain[1]
            || after.domain[0] >= after.domain[1]
        {
            return None;
        }
        before.domain = after.domain;
        before.range = after.range;
        before.orthogonal_range = after.orthogonal_range;
    }
    Some(transformed)
}

/// Whether a resident scene consists of single places, which no other view reduces differently.
pub(super) fn native_has_only_places(layout: &NativePreparedLayout) -> bool {
    native_all_are_places(layout) || native_keeps_only_places(layout)
}

/// Whether a view that needs more detail than the resident scene has gets that once it rests.
pub(super) fn native_waits_for_rest(layout: &NativePreparedLayout) -> bool {
    native_has_only_places(layout) || layout.series.iter().any(native_is_tangle)
}

/// Whether all series consist of single places, so that a deep zoom needs only the few in view.
pub(super) fn native_all_are_places(layout: &NativePreparedLayout) -> bool {
    layout.series.iter().all(|series| {
        series.mark == MarkKind::Scatter || super::native_heatmap::cells(layout, series).is_some()
    })
}

/// Whether the pixels of all samples reach so far that a line would lose its precision.
fn native_is_too_large(geometry: &NativePreparedLayout, metrics: RenderMetrics) -> bool {
    let density = f64::from(metrics.device_pixel_ratio);
    let lines = |series: &NativePreparedSeries| {
        matches!(series.mark, MarkKind::Line | MarkKind::Area) && !native_is_live(geometry, series)
    };
    geometry.series.iter().any(lines)
        && geometry
            .scales
            .iter()
            .flat_map(|scale| scale.range)
            .any(|edge| edge.abs() * density > NATIVE_FULL_SCENE_PIXELS)
}

impl NativeSceneBuilder {
    pub(super) fn new(layout: &NativePreparedLayout, metrics: RenderMetrics) -> Self {
        Self::with_full_coverage(layout, metrics, true)
    }

    /// Only with the detail that the present view needs, where all of it would take long.
    pub(super) fn quick(layout: &NativePreparedLayout, metrics: RenderMetrics) -> Self {
        let mut builder = Self::new(layout, metrics);
        builder.quick = true;
        builder
    }

    pub(super) fn for_viewport(layout: &NativePreparedLayout, metrics: RenderMetrics) -> Self {
        Self::with_full_coverage(layout, metrics, false)
    }

    /// Only the rows after `known`, for a resident scene with the scales of this layout. A
    /// sample too far away for its coordinates returns nothing.
    pub(super) fn for_new_rows(
        layout: &NativePreparedLayout,
        metrics: RenderMetrics,
        known: Vec<usize>,
    ) -> Option<Self> {
        let geometry = native_full_geometry_layout(layout)
            .filter(|geometry| !native_is_too_large(geometry, metrics))?;
        let mut builder = Self::with_geometry(layout, metrics, geometry, true);
        builder.known_rows = Some(known);
        Some(builder)
    }

    /// Only what a resident scene does not have for all views, and the grid and the axes.
    fn for_live_series(layout: &NativePreparedLayout, metrics: RenderMetrics) -> Self {
        let mut builder = Self::with_geometry(layout, metrics, layout.clone(), false);
        builder.live_only = true;
        builder
    }

    fn with_full_coverage(
        layout: &NativePreparedLayout,
        metrics: RenderMetrics,
        full: bool,
    ) -> Self {
        // Reject an oversized full-source plan before building and discarding LODs.
        // The viewport path still reads the complete native source through its index.
        // Area reduction can turn a full-length band into a handful of quads.
        // Bound one unreduced area at a time instead of summing mutually sparse
        // worst cases. step() still checks actual accumulated bytes plus the next
        // series' worst case before allocating it, and checks the finished scene.
        let mut non_area_bytes = 0usize;
        let mut largest_area_bytes = 0usize;
        for series in layout.series.iter() {
            let bytes = native_full_series_geometry_bytes(layout, series);
            if series.mark == MarkKind::Area {
                largest_area_bytes = largest_area_bytes.max(bytes);
            } else {
                non_area_bytes = non_area_bytes.saturating_add(bytes);
            }
        }
        let source_geometry_bytes = non_area_bytes.max(largest_area_bytes);
        let full = full
            && source_geometry_bytes <= RESIDENT_GEOMETRY_BUDGET_BYTES
            && (!native_has_long_area(layout) || native_keeps_only_places(layout));
        let full_geometry = if full {
            native_full_geometry_layout(layout).filter(|geometry| {
                if native_is_too_large(geometry, metrics) {
                    return false;
                }
                // Once a view of single places exceeds the original extent's f32
                // error budget, keep native f64 sources and project indexed visible
                // pairs. Rebuilding every offscreen marker at each rebase would
                // turn deep zoom into repeated full-history scans and uploads.
                if !native_has_only_places(layout) {
                    return true;
                }
                let mut basis = geometry.scales.clone();
                for (axis, live) in basis.iter_mut().zip(&layout.scales) {
                    axis.range = live.range;
                }
                native_axis_preview_precision_reusable(
                    layout,
                    &basis,
                    &HashMap::new(),
                    metrics,
                    metrics,
                )
            })
        } else {
            None
        };
        let full_coverage = full_geometry.is_some();
        let geometry = full_geometry.unwrap_or_else(|| native_geometry_layout(layout, metrics));
        Self::with_geometry(layout, metrics, geometry, full_coverage)
    }

    fn with_geometry(
        layout: &NativePreparedLayout,
        metrics: RenderMetrics,
        geometry_layout: NativePreparedLayout,
        full_coverage: bool,
    ) -> Self {
        let mut scene = native_empty_prepared_scene(metrics);
        scene.resident_full_coverage = full_coverage;
        let background = layout.theme.background_color();
        scene.clear_color = crate::chart::surface_clear_color(background);
        scene.plot_area = native_scene_plot_area(layout, metrics);
        scene.raw_points = layout
            .series
            .iter()
            .fold(0usize, |total, series| total.saturating_add(series.length));
        scene.resident_styles.resize(
            layout.series.len() * 6,
            crate::geometry::ResidentLineStyle::default(),
        );
        scene
            .resident_lods
            .resize_with(layout.series.len(), Vec::new);
        scene
            .resident_boxes
            .resize_with(layout.series.len(), Vec::new);
        scene
            .resident_limits
            .resize(layout.series.len(), f32::INFINITY);
        scene.layer_ranges = vec![
            LayerSceneRange {
                solid: 0..0,
                fill: 0..0,
                line: 0..0,
                compact_line: 0..0,
                marker: 0..0,
                marker_monotonic: false,
            };
            layout.series.len()
        ];
        scene.layer_ids = layout.series.iter().map(|s| s.series_id.clone()).collect();
        for (index, series) in layout.series.iter().enumerate().take(PALETTE_CAPACITY) {
            if let Some(color) = series.color_override {
                scene.palette.colors[index] = color;
            }
        }
        Self {
            scene,
            metrics,
            pane_index: 0,
            series_index: 0,
            group: None,
            points: None,
            path: None,
            cells: None,
            geometry_layout,
            full_coverage,
            known_rows: None,
            live_only: false,
            quick: false,
            unfinished: false,
        }
    }

    /// Returns true only when the whole scene is ready to publish.
    pub(super) fn step(
        &mut self,
        layout: &NativePreparedLayout,
        data_store: &DataStore,
    ) -> KvickResult<bool> {
        while let Some(pane) = layout.panes.get(self.pane_index) {
            let scene = &mut self.scene;
            if self.group.is_none() {
                // The scene that a tail belongs to has the grid and the axes.
                let decorated = self.known_rows.is_none();
                let grid_start = scene.solid_vertices.len();
                if decorated {
                    native_add_pane_grid_overlay(
                        layout,
                        pane,
                        self.metrics,
                        &layout.theme,
                        &mut scene.solid_vertices,
                    );
                }
                let grid_solid = grid_start..scene.solid_vertices.len();
                let overlay_start = scene.solid_vertices.len();
                if decorated {
                    native_add_pane_axis_overlay(
                        layout,
                        pane,
                        self.metrics,
                        &layout.theme,
                        &mut scene.solid_vertices,
                        &mut scene.axis_ranges,
                    );
                }
                self.group = Some(SceneDrawGroup {
                    axes: None,
                    dynamic_data: layout
                        .series
                        .iter()
                        .any(|s| s.pane_id == pane.pane_id && native_is_live(layout, s)),
                    multisample: layout
                        .series
                        .iter()
                        .any(|s| s.pane_id == pane.pane_id && s.mark.is_polar()),
                    pane_id: pane.pane_id.clone(),
                    scissor: native_pane_scissor(pane, self.metrics),
                    grid_solid,
                    overlay_solid: overlay_start..scene.solid_vertices.len(),
                    data_solid: scene.solid_vertices.len()..scene.solid_vertices.len(),
                    fill: scene.fills.len()..scene.fills.len(),
                    line: scene.line_segments.len()..scene.line_segments.len(),
                    compact_line: scene.compact_line_segments.len()
                        ..scene.compact_line_segments.len(),
                    line_draws: scene.line_draws.len()..scene.line_draws.len(),
                    marker: scene.marker_instances.len()..scene.marker_instances.len(),
                });
            }
            let independent_axes = native_axes_are_independent(layout, &pane.pane_id);
            while let Some(series) = layout.series.get(self.series_index) {
                let series_index = self.series_index;
                if series.pane_id != pane.pane_id {
                    self.series_index += 1;
                    continue;
                }
                // A shared pane can contain independent value axes. Keep paint
                // order, but split its resident draws where the axis pair changes.
                // Intervals and polar/mixed marks retain their conservative path.
                if independent_axes {
                    let axes = (series.x_axis_id.clone(), series.y_axis_id.clone());
                    if self
                        .group
                        .as_ref()
                        .unwrap()
                        .axes
                        .as_ref()
                        .is_some_and(|old| *old != axes)
                    {
                        let mut previous = self.group.take().unwrap();
                        previous.data_solid.end = scene.solid_vertices.len();
                        previous.fill.end = scene.fills.len();
                        previous.line.end = scene.line_segments.len();
                        previous.compact_line.end = scene.compact_line_segments.len();
                        previous.line_draws.end = scene.line_draws.len();
                        previous.marker.end = scene.marker_instances.len();
                        let mut next = previous.clone();
                        next.grid_solid = 0..0;
                        next.data_solid = scene.solid_vertices.len()..scene.solid_vertices.len();
                        next.fill = scene.fills.len()..scene.fills.len();
                        next.line = scene.line_segments.len()..scene.line_segments.len();
                        next.compact_line =
                            scene.compact_line_segments.len()..scene.compact_line_segments.len();
                        next.line_draws = scene.line_draws.len()..scene.line_draws.len();
                        next.marker = scene.marker_instances.len()..scene.marker_instances.len();
                        previous.overlay_solid = 0..0;
                        scene.draw_groups.push(previous);
                        self.group = Some(next);
                    }
                    self.group.as_mut().unwrap().axes = Some(axes);
                }
                let maximum_bytes = native_scene_geometry_bytes(scene)
                    .saturating_add(native_full_series_geometry_bytes(layout, series));
                let live = native_is_live(layout, series);
                let grid = native_mark_series(layout, series).and_then(|data| data.grid.as_ref());
                if self.live_only && !live && grid.is_none() {
                    self.series_index += 1;
                    continue;
                }
                let has_points = native_has_points(series) && !self.live_only;
                let known = self.known_rows.as_ref().map(|rows| rows[series_index]);
                let has_cells = if self.full_coverage {
                    super::native_heatmap::cells(layout, series).is_some()
                } else {
                    native_has_long_cells(layout, series)
                };
                if known.is_some_and(|known| known >= series.length)
                    || known.is_some() && !has_cells && native_mark_series(layout, series).is_some()
                    || known.is_some() && live && !has_points
                {
                    self.series_index += 1;
                    continue;
                }
                let known = known.unwrap_or(0);
                if self.full_coverage
                    && known == 0
                    && self.cells.is_none()
                    && self.points.is_none()
                    && self.path.is_none()
                    && maximum_bytes > RESIDENT_GEOMETRY_BUDGET_BYTES
                {
                    *self = Self::for_viewport(layout, self.metrics);
                    return Ok(false);
                }
                if series.mark == MarkKind::Scatter
                    || self.points.is_some()
                    || has_points && live && self.known_rows.is_some()
                {
                    if self.points_step(layout, data_store, known)? {
                        self.series_index += 1;
                    }
                    return Ok(false);
                }
                if has_cells {
                    let quick = self.quick && native_has_long_cells(layout, series);
                    let plan = CellPlan {
                        layout: &self.geometry_layout,
                        series_index,
                        metrics: self.metrics,
                        whole: self.full_coverage,
                        quick,
                    };
                    let mut build = match self.cells.take() {
                        Some(build) => build,
                        None => CellBuild::new(scene, &plan, known),
                    };
                    if build.step(scene, &plan)? {
                        let layer = scene.cell_layers.last().expect("a layer");
                        self.unfinished |= quick && layer.grid.is_none();
                        self.series_index += 1;
                    } else {
                        self.cells = Some(build);
                    }
                    return Ok(false);
                }
                // What each frame draws anew belongs to the view, rather than to the full-source
                // affine basis.
                let live = live && self.full_coverage;
                let draw_layout = if live { layout } else { &self.geometry_layout };
                let whole = self.full_coverage && !live;
                let mut path = None;
                let many = native_is_long_path(series.length - known);
                if (known == 0 || many)
                    && native_goes_back_and_forth(series)
                    && (whole || native_is_tangle(series))
                {
                    let mut build = match self.path.take() {
                        Some(build) => build,
                        None => PathBuild::new(
                            draw_layout,
                            layout,
                            data_store,
                            series_index,
                            self.metrics.device_pixel_ratio,
                            if !whole {
                                PathReach::View
                            } else if self.quick && many {
                                self.unfinished = true;
                                PathReach::FarViews
                            } else {
                                PathReach::AllViews
                            },
                            known,
                        )?,
                    };
                    if !build.step(draw_layout, data_store, &draw_layout.series[series_index])? {
                        self.path = Some(build);
                        return Ok(false);
                    }
                    path = Some(build.finish());
                }
                if !has_points {
                    self.series_index += 1;
                }
                let strip = super::native_heatmap::scene(layout, pane, series, self.metrics);
                if let Some(strip) = strip {
                    scene.heatmaps.push(strip);
                } else {
                    native_append_series_scene(
                        draw_layout,
                        data_store,
                        self.metrics,
                        scene,
                        &draw_layout.panes[self.pane_index],
                        series_index,
                        self.group.as_ref().unwrap().line_draws.start,
                        whole,
                        known,
                        path,
                    )?;
                }
                let geometry_bytes = native_scene_geometry_bytes(scene);
                if self.full_coverage && geometry_bytes > RESIDENT_GEOMETRY_BUDGET_BYTES {
                    // Abort before any GPU allocation; retry once with the
                    // conservative envelope-sized coverage budget.
                    *self = Self::for_viewport(layout, self.metrics);
                } else if has_points {
                    // The markers of a line follow in steps of their own.
                    self.points = Some(self.points_of(layout, data_store, known)?);
                }
                return Ok(false);
            }
            let mut group = self.group.take().unwrap();
            group.data_solid.end = scene.solid_vertices.len();
            group.fill.end = scene.fills.len();
            group.line.end = scene.line_segments.len();
            group.compact_line.end = scene.compact_line_segments.len();
            group.line_draws.end = scene.line_draws.len();
            group.marker.end = scene.marker_instances.len();
            scene.draw_groups.push(group);
            self.pane_index += 1;
            self.series_index = 0;
        }
        Ok(true)
    }
}

impl NativeSceneBuilder {
    /// Starts with the points of the current series.
    fn points_of(
        &mut self,
        layout: &NativePreparedLayout,
        data_store: &DataStore,
        known: usize,
    ) -> KvickResult<NativePointsBuild> {
        let index = self.series_index;
        let query = native_marker_query(
            &self.geometry_layout,
            data_store,
            &self.geometry_layout.series[index],
            f64::from(self.metrics.device_pixel_ratio),
            known,
        )?;
        let series = &layout.series[index];
        let mut sieve = None;
        if series.point_styles.is_empty() {
            let style = native_marker_style(&layout.theme, series, index, self.metrics);
            let group = self.scene.draw_groups.len();
            let mut layer = PointLayer::new(index, group, style);
            let count: usize = query.ranges.iter().map(Range::len).sum();
            let one_view = !self.full_coverage;
            let bits = native_sieve_bits(layout)
                .filter(|bits| count > 1 << bits)
                .or((one_view && count > VIEW_POINTS).then_some(SIEVE_BITS));
            if let Some(bits) = bits {
                let density = f64::from(self.metrics.device_pixel_ratio);
                let [x, y, width, height] = query.rect.map(|value| value * density);
                let [[left, top], [right, bottom]] = [[x, y], [x + width, y + height]]
                    .map(|at| native_pixel_to_clip(at.map(|value| value as f32), self.metrics));
                sieve = PointSieve::new(
                    &style,
                    native_marker_opacity(series, &style),
                    [[left, right], [bottom, top]],
                    self.scene.marker_uniforms.viewport,
                    (native_is_sorted(series), one_view),
                    bits,
                );
            }
            if sieve.is_none() {
                layer
                    .centers
                    .try_reserve_exact(count)
                    .map_err(|_| KvickError::message(MEMORY_FULL))?;
            }
            self.scene.point_layers.push(layer);
        }
        Ok(NativePointsBuild {
            sieve,
            query,
            range_index: 0,
            next: 0,
            marker_start: self.scene.marker_instances.len(),
            order: None,
        })
    }

    /// Adds the next points of the current series. Returns whether these were the last ones.
    fn points_step(
        &mut self,
        layout: &NativePreparedLayout,
        data_store: &DataStore,
        known: usize,
    ) -> KvickResult<bool> {
        let index = self.series_index;
        let mut build = match self.points.take() {
            Some(build) => build,
            None => self.points_of(layout, data_store, known)?,
        };
        let series = &layout.series[index];
        let same = series.point_styles.is_empty();
        let scene = &mut self.scene;
        if let Some(order) = &mut build.order {
            let layer = scene.point_layers.last_mut().expect("a layer");
            let ready = order.step(layer, NATIVE_POINT_ORDER_CHUNK);
            if !ready {
                self.points = Some(build);
            }
            return Ok(ready);
        }
        let source = &self.geometry_layout.series[index];
        let density = f64::from(self.metrics.device_pixel_ratio);
        let mut remaining = NATIVE_SCATTER_BUILD_CHUNK;
        while let Some(range) = build.query.ranges.get(build.range_index) {
            let start = build.next.max(range.start);
            let end = start.saturating_add(remaining).min(range.end);
            if same {
                let centers = &mut scene.point_layers.last_mut().expect("a layer").centers;
                if centers.capacity() - centers.len() < end - start {
                    centers
                        .try_reserve_exact((end - start).max(centers.len() / 2))
                        .map_err(|_| KvickError::message(MEMORY_FULL))?;
                }
                let before = centers.len();
                native_add_point_centers(
                    centers,
                    &self.geometry_layout,
                    source,
                    self.metrics,
                    (!self.full_coverage).then_some(&build.query),
                    start..end,
                );
                if let Some(sieve) = &mut build.sieve {
                    sieve.retain(centers, before);
                }
            } else {
                let mut points = Vec::new();
                native_marker_pixel_points_range(
                    &self.geometry_layout,
                    data_store,
                    source,
                    density,
                    &build.query,
                    start..end,
                    &mut points,
                );
                native_reserve_markers(&mut scene.marker_instances, points.len())?;
                native_add_scatter_markers(
                    &mut scene.marker_instances,
                    self.metrics,
                    &points,
                    &series.point_styles,
                    native_marker_style(&layout.theme, series, index, self.metrics),
                );
            }
            remaining -= end - start;
            build.next = end;
            if end == range.end {
                build.range_index += 1;
                build.next = 0;
            }
            if remaining == 0 {
                break;
            }
        }
        let mut ready = build.range_index == build.query.ranges.len();
        if same {
            let layer = scene.point_layers.last_mut().expect("a layer");
            layer.update_boxes();
            // A single view and a short tail are soon replaced by another scene.
            let short = self.known_rows.is_some() && layer.centers.len() < LONG_POINT_TAIL;
            if ready && self.full_coverage && !short {
                let opacity = native_marker_opacity(series, &layer.style);
                let sorted_x = native_is_sorted(series);
                let viewport = scene.marker_uniforms.viewport;
                let sieve = build.sieve.take();
                build.order = PointOrder::new(layer, opacity, viewport, sorted_x, sieve.as_ref());
                ready = build.order.is_none();
            }
        } else {
            let layer = &mut scene.layer_ranges[index];
            layer.marker = build.marker_start..scene.marker_instances.len();
            layer.marker_monotonic = matches!(series.x_direction, Some(1) | Some(-1));
        }
        if !ready {
            self.points = Some(build);
        }
        Ok(ready)
    }
}

/// Whether the rows of the series lie in the order of x.
fn native_is_sorted(series: &NativePreparedSeries) -> bool {
    matches!(series.x_direction, Some(1) | Some(-1))
}

/// Whether the points of a resident scene show as much in a view as all rows would.
fn native_points_are_complete(
    view: &NativePreparedLayout,
    basis: &[NativePreparedScale],
    layers: &[PointLayer],
    geometry: RenderMetrics,
) -> bool {
    layers.iter().all(|layer| {
        let Some(series) = view.series.get(layer.series) else {
            return true;
        };
        let stretch = native_series_stretch(view, basis, series);
        layer.is_complete(stretch, [geometry.width as f32, geometry.height as f32])
    })
}

/// How much larger a view shows a series than the scales of its scene on both axes.
fn native_series_stretch(
    view: &NativePreparedLayout,
    basis: &[NativePreparedScale],
    series: &NativePreparedSeries,
) -> [f32; 2] {
    [series.x_scale_index, series.y_scale_index].map(|index| {
        let axis = &view.scales[index];
        let none = HashMap::new();
        native_axis_basis_preview(view, basis, &none, &axis.pane_id, &axis.axis_id)
            .map_or(1.0, |(scale, _)| scale as f32)
    })
}

/// The same for the cells of heatmaps.
fn native_cells_are_complete(
    view: &NativePreparedLayout,
    basis: &[NativePreparedScale],
    layers: &[crate::geometry::CellLayer],
    geometry: RenderMetrics,
) -> bool {
    layers.iter().all(|layer| {
        let Some(series) = view.series.get(layer.series) else {
            return true;
        };
        let stretch = native_series_stretch(view, basis, series);
        layer.is_complete(stretch, [geometry.width as f32, geometry.height as f32])
    })
}

/// Whether the cells that a resident scene has are so far apart in a view that little is there.
pub(super) fn native_cells_are_sparse(
    view: &NativePreparedLayout,
    basis: &[NativePreparedScale],
    layers: &[crate::geometry::CellLayer],
) -> bool {
    // At so many times the scale that a layer is good for.
    const SPARSE: f32 = 4.0;
    layers.iter().any(|layer| {
        layer.grid.is_none()
            && view.series.get(layer.series).is_some_and(|series| {
                let stretch = native_series_stretch(view, basis, series);
                let most = stretch[0].abs().max(stretch[1].abs());
                most > layer.limit * SPARSE
            })
    })
}

/// Whether everything in a resident scene shows as much in a view as all rows would.
pub(super) fn native_scene_is_complete(
    view: &NativePreparedLayout,
    basis: &[NativePreparedScale],
    scene: &PreparedScene,
    geometry: RenderMetrics,
) -> bool {
    let lines = view.series.iter().zip(&scene.resident_limits);
    let complete = lines.into_iter().all(|(series, limit)| {
        *limit == f32::INFINITY
            || native_series_stretch(view, basis, series)
                .iter()
                .all(|scale| scale.abs() <= *limit)
    });
    complete
        && native_points_are_complete(view, basis, &scene.point_layers, geometry)
        && native_cells_are_complete(view, basis, &scene.cell_layers, geometry)
}

/// How many rows have to be read for the points of a view: next to each other and all over the
/// columns.
pub(super) fn native_points_in_view(
    view: &NativePreparedLayout,
    data_store: &DataStore,
    metrics: RenderMetrics,
) -> [usize; 2] {
    let density = f64::from(metrics.device_pixel_ratio);
    let mut rows = [0; 2];
    for series in view
        .series
        .iter()
        .filter(|series| native_has_points(series))
    {
        let sorted = native_is_sorted(series);
        let domains = native_marker_domains(view, series, density).map(|(_, domains)| domains);
        rows[usize::from(!sorted)] += if sorted {
            native_marker_query(view, data_store, series, density, 0)
                .map_or(0, |query| query.ranges.iter().map(Range::len).sum())
        } else {
            domains
                .and_then(|domains| data_store.points_within(view, series, domains))
                .unwrap_or(series.length)
        };
    }
    rows
}

/// Whether the series shows its rows as points.
pub(super) fn native_has_points(series: &NativePreparedSeries) -> bool {
    series.mark == MarkKind::Scatter || series.mark == MarkKind::Line && series.show_markers
}

/// What the points of a series look like unless they have a style of their own.
fn native_marker_style(
    theme: &ThemeSpec,
    series: &NativePreparedSeries,
    series_index: usize,
    metrics: RenderMetrics,
) -> MarkerInstance {
    let pixels = |width: f32| (f64::from(width) * f64::from(metrics.device_pixel_ratio)) as f32;
    MarkerInstance {
        center: [0.0; 2],
        radius: pixels(series.marker_radius),
        shape: native_marker_shape_code(series.marker_shape),
        color: native_series_fill_color(theme, series, series_index, 1.0),
        stroke_color: series.marker_stroke_color.unwrap_or([0.0; 4]),
        stroke_width: pixels(series.marker_stroke_width),
        rectangle_half_size: [0.0; 2],
    }
}

/// How much a marker hides of what lies below it.
fn native_marker_opacity(series: &NativePreparedSeries, style: &MarkerInstance) -> f32 {
    let fill = match series.color_override {
        // The color refers to the palette, with a factor for the opacity.
        Some(color) if style.color[0] < 0.0 => color[3] * style.color[1],
        _ => style.color[3],
    };
    if style.stroke_width > 0.0 {
        fill.min(style.stroke_color[3])
    } else {
        fill
    }
}

pub(super) fn native_prepared_scene(
    layout: &NativePreparedLayout,
    data_store: &DataStore,
    metrics: RenderMetrics,
) -> KvickResult<PreparedScene> {
    let mut builder = NativeSceneBuilder::new(layout, metrics);
    while !builder.step(layout, data_store)? {}
    Ok(builder.scene)
}

#[allow(clippy::too_many_arguments)]
fn native_append_series_scene(
    layout: &NativePreparedLayout,
    data_store: &DataStore,
    metrics: RenderMetrics,
    scene: &mut PreparedScene,
    pane: &NativePreparedPane,
    series_index: usize,
    line_draw_start: usize,
    full_coverage: bool,
    known_rows: usize,
    path: Option<PathOutput>,
) -> KvickResult<()> {
    let series = &layout.series[series_index];
    // New rows go on from the last known one.
    let joint = known_rows
        .checked_sub(1)
        .filter(|last| native_series_coordinate(layout, data_store, series, *last).is_some());
    let first_row = known_rows.saturating_sub(1);
    if let Some(strip) = super::native_heatmap::scene(layout, pane, series, metrics) {
        scene.heatmaps.push(strip);
        return Ok(());
    }
    let theme = &layout.theme;
    let device_pixel_ratio = f64::from(metrics.device_pixel_ratio);
    let PreparedScene {
        solid_vertices,
        fills,
        line_segments,
        compact_line_segments,
        line_draws,
        resident_points,
        resident_styles,
        resident_lods,
        resident_boxes,
        resident_limits,
        marker_instances,
        layer_ranges,
        ..
    } = scene;
    let solid_start = solid_vertices.len();
    let fill_start = fills.len();
    let series_line_start = line_segments.len();
    let series_compact_line_start = compact_line_segments.len();
    let mut series_has_line_draw = false;
    let series_marker_start = marker_instances.len();
    if let Some(mark) = native_mark_series(layout, series) {
        render_native_mark(
            layout,
            series,
            mark,
            pane,
            metrics,
            solid_vertices,
            fills,
            line_segments,
            series_index,
        );
        if series.mark == MarkKind::Radar {
            super::native_polar::render_radar_markers(
                layout,
                series,
                mark,
                pane,
                metrics,
                marker_instances,
                series_index,
            );
        }
    } else {
        match series.mark {
            MarkKind::Line => {
                let unordered = full_coverage && native_goes_back_and_forth(series);
                let path = if let Some(path) = path {
                    NativeSeriesLinePath::Built(path)
                } else if full_coverage {
                    // The reduction of the others only bounds their error at each x.
                    let runs = if unordered {
                        native_series_runs
                    } else {
                        native_series_reduced_runs
                    };
                    NativeSeriesLinePath::Reduced(runs(
                        layout,
                        data_store,
                        series,
                        device_pixel_ratio,
                        first_row..series.length,
                        false,
                    ))
                } else {
                    native_series_line_pixel_path(layout, data_store, series, device_pixel_ratio)?
                };
                let width = (f64::from(series.line_width) * device_pixel_ratio) as f32;
                let color = native_series_stroke_color(theme, series, series_index, 1.0);
                let clip_rect = native_device_rect(pane.rect, metrics.device_pixel_ratio);
                let outline = (known_rows == 0)
                    .then(|| native_line_outline(layout, series_index))
                    .flatten()
                    .map(|beside| width + 2.0 * beside * metrics.device_pixel_ratio);
                match path {
                    NativeSeriesLinePath::Built(mut path) => {
                        if !series.show_markers {
                            let dots = path.dots.into_iter();
                            native_add_isolated_dots(marker_instances, metrics, dots, width, color);
                        }
                        let start = resident_points.len();
                        native_append_path_points(resident_points, &mut path.points)?;
                        if resident_points.len() >= start + 4 {
                            resident_styles[series_index * 6..series_index * 6 + 6].fill(
                                crate::geometry::ResidentLineStyle {
                                    color,
                                    width,
                                    antialias: native_line_antialias_for_width(width),
                                    join: [native_line_join_code(series.stroke_join), 2.0],
                                },
                            );
                            native_push_line_draw(
                                line_draws,
                                line_draw_start,
                                LineSceneKind::Resident(series_index),
                                start..resident_points.len() - 3,
                            );
                            let end = resident_points.len();
                            for (scale, mut points) in path.levels {
                                if points.len() < 4 {
                                    continue;
                                }
                                let start = resident_points.len();
                                native_append_path_points(resident_points, &mut points)?;
                                resident_lods[series_index].push(
                                    crate::geometry::ResidentLineLod {
                                        max_scale: [scale; 2],
                                        range: start..resident_points.len() - 3,
                                    },
                                );
                            }
                            native_add_line_boxes(
                                resident_points,
                                start..end - 3,
                                &resident_lods[series_index],
                                &mut resident_boxes[series_index],
                            );
                            resident_limits[series_index] = path.limit;
                            series_has_line_draw = true;
                        }
                    }
                    NativeSeriesLinePath::Exact(points) => {
                        let start = line_segments.len();
                        if !series.show_markers {
                            let at = |index: usize| points.get(index).copied().flatten();
                            native_add_isolated_dots(
                                marker_instances,
                                metrics,
                                (0..points.len()).filter_map(|index| {
                                    let alone = at(index + 1).is_none()
                                        && index.checked_sub(1).and_then(at).is_none();
                                    at(index).filter(|_| alone).map(|point| point.pixel)
                                }),
                                width,
                                color,
                            );
                        }
                        let points = native_apply_line_curve(points, series.curve);
                        if let Some(width) = outline {
                            native_add_clipped_line_path_pixels(
                                line_segments,
                                &points,
                                clip_rect,
                                width,
                                theme.background_color(),
                                LineJoin::Round,
                            );
                        }
                        native_add_styled_clipped_line_path_pixels(
                            line_segments,
                            &points,
                            clip_rect,
                            width,
                            color,
                            series.stroke_dash,
                            series.stroke_join,
                        );
                        if start < line_segments.len() {
                            native_push_line_draw(
                                line_draws,
                                line_draw_start,
                                LineSceneKind::Expanded,
                                start..line_segments.len(),
                            );
                            series_has_line_draw = true;
                        }
                    }
                    NativeSeriesLinePath::Reduced(mut runs) => {
                        if joint.is_some() && runs.first().is_some_and(|run| run.len() == 1) {
                            // Here the line of the known rows ends.
                            runs.remove(0);
                        }
                        if !series.show_markers {
                            native_add_isolated_dots(
                                marker_instances,
                                metrics,
                                runs.iter().filter(|run| run.len() == 1).map(|run| run[0]),
                                width,
                                color,
                            );
                        }
                        // A short piece of the segment before the joint draws its corner.
                        let before_joint = joint
                            .and_then(|last| last.checked_sub(1))
                            .and_then(|before| {
                                native_series_coordinate(layout, data_store, series, before)
                            })
                            .map(|before| {
                                [before.canvas_x, before.canvas_y]
                                    .map(|value| (value * device_pixel_ratio) as f32)
                            })
                            .filter(|before| {
                                runs.first()
                                    .is_some_and(|run| run.len() > 1 && run[0] != *before)
                            });
                        if let Some(before) = before_joint {
                            let run = &mut runs[0];
                            let delta = [0, 1].map(|axis| before[axis] - run[0][axis]);
                            let part = (0.05 / delta[0].hypot(delta[1])).min(1.0);
                            let near = [0, 1].map(|axis| run[0][axis] + delta[axis] * part);
                            run.insert(0, near);
                        }
                        let start = resident_points.len();
                        native_append_resident_runs(resident_points, &runs);
                        if let Some(previous) = before_joint {
                            resident_points[start] = previous;
                        }
                        if resident_points.len() >= start + 4 {
                            resident_styles[series_index * 6..series_index * 6 + 6].fill(
                                crate::geometry::ResidentLineStyle {
                                    color,
                                    width,
                                    antialias: native_line_antialias_for_width(width),
                                    join: [native_line_join_code(series.stroke_join), 2.0],
                                },
                            );
                            if let Some(width) = outline {
                                // A second style for the same points.
                                let index = layout.series.len() + series_index;
                                resident_styles.resize(
                                    layout.series.len() * 12,
                                    crate::geometry::ResidentLineStyle::default(),
                                );
                                resident_styles[index * 6..index * 6 + 6].fill(
                                    crate::geometry::ResidentLineStyle {
                                        color: theme.background_color(),
                                        width,
                                        antialias: native_line_antialias_for_width(width),
                                        join: [native_line_join_code(LineJoin::Round), 2.0],
                                    },
                                );
                                native_push_line_draw(
                                    line_draws,
                                    line_draw_start,
                                    LineSceneKind::Resident(index),
                                    start..resident_points.len() - 3,
                                );
                            }
                            native_push_line_draw(
                                line_draws,
                                line_draw_start,
                                LineSceneKind::Resident(series_index),
                                start..resident_points.len() - 3,
                            );
                            if unordered {
                                native_add_line_boxes(
                                    resident_points,
                                    start..resident_points.len() - 3,
                                    &[],
                                    &mut resident_boxes[series_index],
                                );
                            } else if full_coverage && known_rows == 0 {
                                native_append_resident_lods(
                                    resident_points,
                                    &mut resident_lods[series_index],
                                    &runs,
                                );
                            }
                            series_has_line_draw = true;
                        }
                    }
                }
            }
            // Its points follow in steps of their own.
            MarkKind::Scatter => {}
            MarkKind::Bar => {
                native_add_bars(
                    solid_vertices,
                    fills,
                    metrics,
                    layout,
                    data_store,
                    series,
                    native_device_rect(pane.rect, metrics.device_pixel_ratio),
                    device_pixel_ratio,
                    native_series_fill_color(theme, series, series_index, 1.0),
                    series.stroke_color.map(|color| {
                        (
                            (f64::from(series.line_width) * device_pixel_ratio) as f32,
                            color,
                        )
                    }),
                )?;
            }
            MarkKind::Area => {
                let points = if full_coverage {
                    native_series_stable_area_pixel_path(
                        layout,
                        data_store,
                        series,
                        device_pixel_ratio,
                        first_row..series.length,
                        joint.is_some(),
                    )
                } else {
                    native_series_area_pixel_path(layout, data_store, series, device_pixel_ratio)?
                };
                let clip_rect = native_device_rect(pane.rect, metrics.device_pixel_ratio);
                let fill = native_series_fill_color(theme, series, series_index, 0.28);
                native_add_area_fills(fills, metrics, series, &points, clip_rect, fill);
                type AreaEdge = fn(NativeAreaPixelPoint) -> NativeSeriesPixelPoint;
                let top = |point: NativeAreaPixelPoint| point.top;
                let bottom = |point: NativeAreaPixelPoint| NativeSeriesPixelPoint {
                    source_index: 0,
                    pixel: point.bottom,
                };
                let mut edges: Vec<(AreaEdge, f64, Color)> = Vec::new();
                let visible = match series.stroke_color {
                    Some(color) => color[3] > 0.0,
                    None => series.stroke_opacity != Some(0.0),
                };
                if series.area_line && visible {
                    let color = native_series_stroke_color(theme, series, series_index, 1.0);
                    edges.push((top, f64::from(series.line_width), color));
                } else if native_area_has_thin_peaks(&points) {
                    // A line has a minimum width on the screen, so it shows what the fill misses.
                    let mut color = fill;
                    if let Some([top, _]) = series.area_gradient {
                        color[3] *= top;
                    }
                    edges.push((top, 1.0, color));
                    if series.baseline_field.is_some() {
                        edges.push((bottom, 1.0, color));
                    }
                }
                for stem in native_lone_area_stems(&points, full_coverage) {
                    native_add_styled_clipped_line_path_pixels(
                        line_segments,
                        &stem.map(Some),
                        clip_rect,
                        (2.0 * device_pixel_ratio) as f32,
                        native_series_stroke_color(theme, series, series_index, 1.0),
                        StrokeDash::Solid,
                        series.stroke_join,
                    );
                }
                if !line_segments[series_line_start..].is_empty() {
                    native_push_line_draw(
                        line_draws,
                        line_draw_start,
                        LineSceneKind::Expanded,
                        series_line_start..line_segments.len(),
                    );
                    series_has_line_draw = true;
                }
                let only_edge = edges.len() == 1;
                for (edge, line_width, color) in edges {
                    let stroke_points = native_apply_line_curve(
                        points.iter().map(|point| point.map(edge)).collect(),
                        series.curve,
                    );
                    // Segments that share their points take a tenth of the room.
                    if only_edge
                        && series.stroke_dash == StrokeDash::Solid
                        && let Some(runs) = native_shared_runs(&stroke_points)
                    {
                        let start = resident_points.len();
                        native_append_resident_runs(resident_points, &runs);
                        if resident_points.len() >= start + 4 {
                            let width = (line_width * device_pixel_ratio) as f32;
                            resident_styles[series_index * 6..series_index * 6 + 6].fill(
                                crate::geometry::ResidentLineStyle {
                                    color,
                                    width,
                                    antialias: native_line_antialias_for_width(width),
                                    join: [native_line_join_code(series.stroke_join), 2.0],
                                },
                            );
                            native_push_line_draw(
                                line_draws,
                                line_draw_start,
                                LineSceneKind::Resident(series_index),
                                start..resident_points.len() - 3,
                            );
                            series_has_line_draw = true;
                        }
                        continue;
                    }
                    let first = line_segments.len();
                    native_add_styled_clipped_line_path_pixels(
                        line_segments,
                        &stroke_points,
                        clip_rect,
                        (line_width * device_pixel_ratio) as f32,
                        color,
                        series.stroke_dash,
                        series.stroke_join,
                    );
                    if first < line_segments.len() {
                        native_push_line_draw(
                            line_draws,
                            line_draw_start,
                            LineSceneKind::Expanded,
                            first..line_segments.len(),
                        );
                        series_has_line_draw = true;
                    }
                }
            }
            _ => {}
        }
    }
    if series_line_start < line_segments.len() && !series_has_line_draw {
        native_push_line_draw(
            line_draws,
            line_draw_start,
            LineSceneKind::Expanded,
            series_line_start..line_segments.len(),
        );
        series_has_line_draw = true;
    }
    layer_ranges[series_index] = LayerSceneRange {
        solid: solid_start..solid_vertices.len(),
        fill: fill_start..fills.len(),
        line: series_line_start..line_segments.len(),
        compact_line: series_compact_line_start..compact_line_segments.len(),
        marker: series_marker_start..marker_instances.len(),
        marker_monotonic: matches!(series.x_direction, Some(1) | Some(-1)),
    };
    if !series_has_line_draw {
        debug_assert_eq!(series_line_start, line_segments.len());
        debug_assert_eq!(series_compact_line_start, compact_line_segments.len());
    }
    Ok(())
}

/// Precompute screen-error levels before publishing the scene. A wheel preview
/// selects a resident level synchronously; no later refinement can change its
/// shape at the same domain.
fn native_append_resident_lods(
    output: &mut Vec<[f32; 2]>,
    levels: &mut Vec<crate::geometry::ResidentLineLod>,
    runs: &[Vec<[f32; 2]>],
) {
    let vertices = |runs: &[Vec<[f32; 2]>]| runs.iter().map(|run| run.len() + 1).sum::<usize>();
    // A level is drawn from the preceding level's scale on. Magnification leaves
    // so few of its points in view that wider steps are enough from 2 upwards.
    for max_x_scale in [1.0, 1.25, 1.5, 2.0, 4.0, 8.0, 16.0] {
        let reduced: Vec<_> = native_join_close_runs(runs, max_x_scale)
            .iter()
            .map(|run| crate::line_reduction::simplify_screen_line(run, max_x_scale, 0.375))
            .collect();
        // Larger scales keep still more points. Full detail serves them all
        // once a level saves too little.
        if vertices(&reduced) * 5 >= vertices(runs) * 4 {
            break;
        }
        let start = output.len();
        native_append_resident_runs(output, &reduced);
        if output.len() >= start + 4 {
            levels.push(crate::geometry::ResidentLineLod {
                max_scale: [max_x_scale, f32::INFINITY],
                range: start..output.len() - 3,
            });
        }
    }
}

/// Joins the runs of a line with sorted x where more than `GAPS_PER_COLUMN` gaps share a pixel.
fn native_join_close_runs(runs: &[Vec<[f32; 2]>], x_scale: f32) -> Cow<'_, [Vec<[f32; 2]>]> {
    let close = |index: usize| {
        let start = |index: usize| Some(runs.get(index)?.first()?[0]);
        start(index)
            .zip(start(index + GAPS_PER_COLUMN))
            .is_some_and(|(a, b)| (b - a).abs() * x_scale <= 1.0)
    };
    if !(0..runs.len()).any(close) {
        return Cow::Borrowed(runs);
    }
    let mut joined: Vec<Vec<[f32; 2]>> = Vec::new();
    // Up to this run, each one belongs to the run before.
    let mut last_joined = 0;
    for (index, run) in runs.iter().enumerate() {
        match joined.last_mut() {
            Some(before) if index <= last_joined => before.extend_from_slice(run),
            _ => joined.push(run.clone()),
        }
        if close(index) {
            last_joined = index + GAPS_PER_COLUMN;
        }
    }
    Cow::Owned(joined)
}

/// Moves the points of a line to those of the other ones.
fn native_append_path_points(
    output: &mut Vec<[f32; 2]>,
    points: &mut Vec<[f32; 2]>,
) -> KvickResult<()> {
    if output.is_empty() {
        std::mem::swap(output, points);
        return Ok(());
    }
    output
        .try_reserve(points.len())
        .map_err(|_| KvickError::message(MEMORY_FULL))?;
    output.append(points);
    Ok(())
}

/// Puts a rectangle around every few segments, so that a deep zoom draws only those nearby.
fn native_add_line_boxes(
    points: &[[f32; 2]],
    all: Range<usize>,
    levels: &[crate::geometry::ResidentLineLod],
    boxes: &mut Vec<crate::geometry::ResidentLineBox>,
) {
    const SEGMENTS: usize = 1024;
    let ranges = std::iter::once(all).chain(levels.iter().map(|level| level.range.clone()));
    for range in ranges {
        for first in range.clone().step_by(SEGMENTS) {
            let segments = first..(first + SEGMENTS).min(range.end);
            let (mut min, mut max) = ([f32::INFINITY; 2], [f32::NEG_INFINITY; 2]);
            for point in &points[segments.start + 1..segments.end + 2] {
                if point[1] == f32::MAX {
                    continue;
                }
                for axis in 0..2 {
                    min[axis] = min[axis].min(point[axis]);
                    max[axis] = max[axis].max(point[axis]);
                }
            }
            boxes.push(crate::geometry::ResidentLineBox {
                range: segments,
                min,
                max,
            });
        }
    }
}

/// Pad finite runs so adjacent instances can read their previous/next points
/// from the same buffer. Sentinels prevent connections across missing data.
fn native_append_resident_runs(output: &mut Vec<[f32; 2]>, runs: &[Vec<[f32; 2]>]) {
    for run in runs {
        let [first, .., last] = run.as_slice() else {
            continue;
        };
        output.push(*first);
        output.extend_from_slice(run);
        output.push(*last);
        output.extend([[last[0], f32::MAX]; 3]);
    }
}

/// The unbroken parts of an outline. Nothing if some of it is too far away for f32.
fn native_shared_runs(points: &[Option<NativeSeriesPixelPoint>]) -> Option<Vec<Vec<[f32; 2]>>> {
    let mut runs = vec![Vec::new()];
    for point in points {
        let run = runs.last_mut().expect("a run");
        match point {
            Some(point) => {
                if !native_is_near(&point.pixel.map(f64::from)) {
                    return None;
                }
                if run.last() != Some(&point.pixel) {
                    run.push(point.pixel);
                }
            }
            None if !run.is_empty() => runs.push(Vec::new()),
            None => {}
        }
    }
    Some(runs)
}

/// How many pixels of background go beside a line, so that a crossing shows which one is above. This
/// draws the line twice, so only small charts have it.
pub(super) fn native_line_outline(
    layout: &NativePreparedLayout,
    series_index: usize,
) -> Option<f32> {
    const MOST_ROWS: usize = 4096;
    let beside = layout
        .theme
        .marks
        .line
        .outline
        .filter(|width| *width > 0.0)?;
    let line = &layout.series[series_index];
    let covers = layout.series[..series_index]
        .iter()
        .any(|other| other.mark == MarkKind::Line && other.pane_id == line.pane_id);
    let rows = layout.series.iter().map(|series| series.length);
    (covers && rows.sum::<usize>() <= MOST_ROWS).then_some(beside)
}

fn native_push_line_draw(
    line_draws: &mut Vec<LineSceneRange>,
    pane_draw_start: usize,
    kind: LineSceneKind,
    range: std::ops::Range<usize>,
) {
    let has_pane_draw = line_draws.len() > pane_draw_start;
    if let Some(previous) = line_draws.last_mut()
        && has_pane_draw
        && previous.kind == kind
        && previous.range.end == range.start
    {
        previous.range.end = range.end;
        return;
    }
    line_draws.push(LineSceneRange { kind, range });
}

pub(super) fn native_series_line_pixel_path(
    layout: &NativePreparedLayout,
    data_store: &DataStore,
    series: &NativePreparedSeries,
    device_pixel_ratio: f64,
) -> KvickResult<NativeSeriesLinePath> {
    if series.curve == LineCurve::Linear
        && series.stroke_dash == StrokeDash::Solid
        && let Some(runs) =
            native_series_reduced_pixel_path(layout, data_store, series, device_pixel_ratio)?
    {
        return Ok(NativeSeriesLinePath::Reduced(runs));
    }
    if series.curve == LineCurve::Smooth {
        let points = native_smooth_points(layout, data_store, series, device_pixel_ratio)?;
        let points = points.into_iter().map(|point| point.map(|point| point.top));
        return Ok(NativeSeriesLinePath::Exact(points.collect()));
    }
    let dense = native_dense_samples(
        layout,
        data_store,
        series,
        device_pixel_ratio,
        NATIVE_EXACT_SAMPLES_PER_PIXEL,
        0.0,
    )?;
    let points = if series.curve == LineCurve::Linear {
        let runs = if let Some(samples) = dense
            && let Some(access) = native_series_coordinate_access(layout, data_store, series)
        {
            let mut runs = NativeLineRuns::new(true, samples.len());
            for sample in samples {
                match sample {
                    Some(index) => {
                        native_push_reduced_line_index(
                            &mut runs,
                            &access,
                            index,
                            device_pixel_ratio,
                        );
                    }
                    None => runs.gap(),
                }
            }
            runs.finish()
        } else {
            let (start, end) = native_series_visible_index_window(layout, data_store, series)?
                .unwrap_or((0, series.length));
            native_series_runs(
                layout,
                data_store,
                series,
                device_pixel_ratio,
                start..end,
                true,
            )
        };
        runs.into_iter()
            .flat_map(|run| {
                run.into_iter()
                    .map(|pixel| {
                        Some(NativeSeriesPixelPoint {
                            source_index: 0,
                            pixel,
                        })
                    })
                    .chain([None])
            })
            .collect()
    } else if let Some(samples) = dense {
        native_sample_pixels(layout, data_store, series, device_pixel_ratio, samples)
    } else {
        // Steps only have level and upright parts, which rounding far away does not move.
        native_series_visible_pixel_path(layout, data_store, series, device_pixel_ratio)?
    };
    Ok(NativeSeriesLinePath::Exact(native_reduce_pixel_columns(
        points,
    )))
}

/// A column of pixels keeps all of its samples up to here.
const NATIVE_EXACT_SAMPLES_PER_PIXEL: usize = 16;

/// Where the samples of a series are, in the pixels of the canvas.
fn native_sample_pixels(
    layout: &NativePreparedLayout,
    data_store: &DataStore,
    series: &NativePreparedSeries,
    device_pixel_ratio: f64,
    samples: impl IntoIterator<Item = Option<usize>>,
) -> Vec<Option<NativeSeriesPixelPoint>> {
    let Some(access) = native_series_coordinate_access(layout, data_store, series) else {
        return Vec::new();
    };
    samples
        .into_iter()
        .map(|sample| {
            let point = native_series_coordinate_from_access(&access, sample?)?;
            Some(NativeSeriesPixelPoint {
                source_index: 0,
                pixel: [
                    (point.canvas_x * device_pixel_ratio) as f32,
                    (point.canvas_y * device_pixel_ratio) as f32,
                ],
            })
        })
        .collect()
}

/// Keeps the first, lowest, highest and last of many samples that share a column of pixels.
/// Everything between them is within that column, but would cost a segment or a bar each.
fn native_reduce_pixel_columns(
    points: Vec<Option<NativeSeriesPixelPoint>>,
) -> Vec<Option<NativeSeriesPixelPoint>> {
    const EXACT: usize = NATIVE_EXACT_SAMPLES_PER_PIXEL;
    let column = |point: &NativeSeriesPixelPoint| point.pixel[0].floor();
    let mut output = Vec::new();
    let mut start = 0;
    while start < points.len() {
        let Some(first) = points[start] else {
            output.push(None);
            start += 1;
            continue;
        };
        let mut end = start + 1;
        let (mut top, mut bottom) = (start, start);
        while let Some(point) = points.get(end).copied().flatten()
            && column(&point) == column(&first)
        {
            if point.pixel[1] < points[top].unwrap().pixel[1] {
                top = end;
            }
            if point.pixel[1] > points[bottom].unwrap().pixel[1] {
                bottom = end;
            }
            end += 1;
        }
        if end - start <= EXACT {
            output.extend_from_slice(&points[start..end]);
        } else {
            let mut selected = [start, top, bottom, end - 1];
            selected.sort_unstable();
            for (position, index) in selected.into_iter().enumerate() {
                if position == 0 || selected[position - 1] != index {
                    output.push(points[index]);
                }
            }
        }
        start = end;
    }
    output
}

/// A sample between two gaps has no line to a neighbor. It shows as a dot, twice as wide as the line.
fn native_add_isolated_dots(
    marker_instances: &mut Vec<MarkerInstance>,
    metrics: RenderMetrics,
    dots: impl Iterator<Item = [f32; 2]>,
    width: f32,
    color: Color,
) {
    let mut previous: Option<[f32; 2]> = None;
    for pixel in dots {
        // Many in one pixel look like one.
        if previous.is_some_and(|previous| previous.map(f32::floor) == pixel.map(f32::floor)) {
            continue;
        }
        previous = Some(pixel);
        marker_instances.push(MarkerInstance {
            center: native_pixel_to_clip(pixel, metrics),
            radius: width.max(1.5 * metrics.device_pixel_ratio),
            shape: native_marker_shape_code(MarkerShape::Circle),
            color,
            stroke_color: [0.0; 4],
            stroke_width: 0.0,
            rectangle_half_size: [0.0; 2],
        });
    }
}

/// A sample between two gaps has no area. It shows as an upright line from its top to its bottom.
fn native_lone_area_stems(
    points: &[Option<NativeAreaPixelPoint>],
    full_coverage: bool,
) -> Vec<[NativeSeriesPixelPoint; 2]> {
    let mut stems: Vec<[NativeSeriesPixelPoint; 2]> = Vec::new();
    for (index, point) in points.iter().enumerate() {
        let Some(point) = point else {
            continue;
        };
        if index > 0 && points[index - 1].is_some()
            || matches!(points.get(index + 1), Some(Some(_)))
        {
            continue;
        }
        let x = point.top.pixel[0];
        let [low, high] = [
            point.top.pixel[1].min(point.bottom[1]),
            point.top.pixel[1].max(point.bottom[1]),
        ];
        // Many in one column of a single view look like one.
        if !full_coverage
            && let Some([start, end]) = stems.last_mut()
            && start.pixel[0].floor() == x.floor()
        {
            start.pixel[1] = start.pixel[1].min(low);
            end.pixel[1] = end.pixel[1].max(high);
            continue;
        }
        stems.push([low, high].map(|y| NativeSeriesPixelPoint {
            source_index: 0,
            pixel: [x, y],
        }));
    }
    stems
}

/// Whether a peak of the area is too thin for its triangles to cover the center of a pixel.
fn native_area_has_thin_peaks(points: &[Option<NativeAreaPixelPoint>]) -> bool {
    points.windows(3).any(|window| {
        let [Some(before), Some(peak), Some(after)] = window else {
            return false;
        };
        let stands_out = |before: f32, peak: f32, after: f32| {
            let (left, right) = (peak - before, peak - after);
            left * right > 0.0 && left.abs().min(right.abs()) > 1.0
        };
        (after.top.pixel[0] - before.top.pixel[0]).abs() < 2.0
            && (stands_out(before.top.pixel[1], peak.top.pixel[1], after.top.pixel[1])
                || stands_out(before.bottom[1], peak.bottom[1], after.bottom[1]))
    })
}

pub(super) fn native_apply_line_curve(
    points: Vec<Option<NativeSeriesPixelPoint>>,
    curve: LineCurve,
) -> Vec<Option<NativeSeriesPixelPoint>> {
    if matches!(curve, LineCurve::Linear | LineCurve::Smooth) || points.len() < 2 {
        return points;
    }
    let mut output = Vec::with_capacity(points.len().saturating_mul(2));
    for (index, point) in points.iter().copied().enumerate() {
        if index > 0
            && let (Some(previous), Some(current)) = (points[index - 1], point)
        {
            output.push(Some(NativeSeriesPixelPoint {
                source_index: 0,
                pixel: if curve == LineCurve::StepBefore {
                    [previous.pixel[0], current.pixel[1]]
                } else {
                    [current.pixel[0], previous.pixel[1]]
                },
            }));
        }
        output.push(point);
    }
    output
}

pub(super) fn native_series_reduced_pixel_path(
    layout: &NativePreparedLayout,
    data_store: &DataStore,
    series: &NativePreparedSeries,
    device_pixel_ratio: f64,
) -> KvickResult<Option<NativePixelRuns>> {
    if series.bounds.is_none() {
        return Ok(Some(Vec::new()));
    }
    let increasing = match series.x_direction {
        Some(1) => true,
        Some(-1) => false,
        _ => return Ok(None),
    };
    if !layout
        .panes
        .iter()
        .any(|pane| pane.pane_id == series.pane_id)
    {
        return Err(KvickError::message(format!(
            "Native prepared series {} references missing pane {}",
            series.series_id, series.pane_id
        )));
    }
    let Some(x_scale) = native_scale(layout, &series.pane_id, &series.x_axis_id) else {
        return Err(KvickError::message(format!(
            "Native prepared series {} is missing x scale {}",
            series.series_id, series.x_axis_id
        )));
    };
    let series_length = data_store
        .column_length(&series.y_field_id)
        .map(|length| series.length.min(length))
        .unwrap_or(series.length);
    let (visible_start, visible_end) = data_store.series_x_index_range(
        &series.x_field_id,
        series_length,
        x_scale.domain,
        increasing,
    )?;
    let start = visible_start.saturating_sub(1);
    let end = (visible_end + 1).min(series_length);
    if start >= end {
        return Ok(Some(Vec::new()));
    }
    // Density uses the pixels actually occupied by source samples. Overscan can
    // extend past the dataset; counting that empty space disables reduction.
    let occupied_width = data_store
        .column_value_at(&series.x_field_id, visible_start)
        .zip(data_store.column_value_at(&series.x_field_id, visible_end.saturating_sub(1)))
        .map(|(first, last)| {
            (interpolate_scale_position(last, x_scale) - interpolate_scale_position(first, x_scale))
                .abs()
        })
        .unwrap_or_else(|| (x_scale.range[1] - x_scale.range[0]).abs());
    let x_pixel_span = (occupied_width * device_pixel_ratio).ceil().max(1.0) as usize;

    // Preserve subpixel shape without viewport-aligned buckets for ordinary
    // dashboard densities. Pathological noise may require more vertices than
    // the GPU budget allows; then use the bounded extrema envelope below.
    const DIRECT_PATH_MAX_POINTS_PER_PIXEL: usize = 64;
    if visible_end.saturating_sub(visible_start)
        <= x_pixel_span.saturating_mul(DIRECT_PATH_MAX_POINTS_PER_PIXEL)
    {
        let most = x_pixel_span.saturating_mul(4).saturating_add(2);
        let access = native_series_coordinate_access(layout, data_store, series);
        let runs = access
            .map(|access| native_short_reduced_runs(&access, device_pixel_ratio, start..end, most));
        match runs {
            Some(None) => {}
            None => return Ok(Some(Vec::new())),
            Some(runs) => return Ok(runs),
        }
    }

    let Some(line_envelope) = series.line_envelope.as_ref() else {
        return Ok(Some(native_series_reduced_runs(
            layout,
            data_store,
            series,
            device_pixel_ratio,
            start..end,
            true,
        )));
    };

    let y_values = &series.y_column;
    let mut runs = NativeLineRuns::new(true, x_pixel_span.saturating_mul(4).saturating_add(2));
    let Some(access) = native_series_coordinate_access(layout, data_store, series) else {
        return Ok(Some(Vec::new()));
    };
    if start < visible_start {
        native_push_reduced_line_index(&mut runs, &access, start, device_pixel_ratio);
    }

    if visible_start < visible_end {
        let Some(columns) = layout.pixel_columns(
            series,
            x_scale,
            increasing,
            device_pixel_ratio,
            visible_start..visible_end,
        ) else {
            return Ok(None);
        };
        let mut at = 0;
        while let Some((_, samples)) = columns.get(at) {
            let crossed = native_push_crossed_columns(
                &mut runs,
                &access,
                series,
                line_envelope,
                &columns,
                at,
                device_pixel_ratio,
            );
            at += crossed;
            if crossed > 0 {
                continue;
            }
            native_push_reduced_line_bucket(
                &mut runs,
                &access,
                series,
                line_envelope,
                samples.start..samples.end.min(y_values.length()),
                device_pixel_ratio,
            );
            at += 1;
        }
    }

    if end > visible_end {
        // Nothing connects to a sample behind a gap that ends right at the edge.
        if visible_end > 0
            && !series
                .line_gaps
                .apply(y_values.value_at(visible_end - 1))
                .is_finite()
        {
            runs.gap();
        }
        native_push_reduced_line_index(&mut runs, &access, end - 1, device_pixel_ratio);
    }

    Ok(Some(runs.finish()))
}

/// More gaps in one column of pixels cannot be told apart.
const GAPS_PER_COLUMN: usize = 16;

/// The samples that show what there is to see of a series where many share a column of pixels:
/// the first, the lowest, the highest and the last of each. `None` stands for a gap. Without an
/// index, or where a column has few samples, there is nothing to leave out. `reach` is how far
/// from the outside a sample still shows.
fn native_dense_samples(
    layout: &NativePreparedLayout,
    data_store: &DataStore,
    series: &NativePreparedSeries,
    device_pixel_ratio: f64,
    exact: usize,
    reach: f64,
) -> KvickResult<Option<Vec<Option<usize>>>> {
    let (Some(envelope), Some(x_scale)) = (
        series.line_envelope.as_deref(),
        layout.scales.get(series.x_scale_index),
    ) else {
        return Ok(None);
    };
    let baseline = series.baseline_values.as_deref();
    let baseline_envelope = match baseline {
        Some(baseline) => match baseline.meta.line_envelope.as_deref() {
            Some(envelope) => Some(envelope),
            // Without any value there is no area either.
            None if baseline.meta.bounds.is_none() => return Ok(Some(Vec::new())),
            None => return Ok(None),
        },
        None => None,
    };
    let baseline_column = series
        .baseline_field
        .as_ref()
        .and_then(|field| data_store.columns.get(field));
    let increasing = match series.x_direction {
        Some(1) => true,
        Some(-1) => false,
        _ => return Ok(None),
    };
    let length = series
        .length
        .min(series.y_column.length())
        .min(baseline.map_or(usize::MAX, |baseline| baseline.length));
    let domain = if reach > 0.0 {
        native_domain_with_reach(x_scale, reach)
    } else {
        x_scale.domain
    };
    let (visible_start, visible_end) = series
        .x_column
        .x_index_range(length, domain[0], domain[1], increasing, true);
    if visible_start >= visible_end || x_scale.scale.clamp {
        return Ok(None);
    }
    let width = (x_scale.range[1] - x_scale.range[0]).abs() * device_pixel_ratio;
    if (visible_end - visible_start) as f64 <= width.ceil().max(1.0) * exact as f64 {
        return Ok(None);
    }
    let Some(columns) = layout.pixel_columns(
        series,
        x_scale,
        increasing,
        device_pixel_ratio,
        visible_start..visible_end,
    ) else {
        return Ok(None);
    };
    let runs: Vec<&FiniteRuns> = if series.mark == MarkKind::Bar {
        // Bars stand alone, so a gap does not separate them.
        Vec::new()
    } else {
        [
            series.finite_runs.as_ref(),
            baseline.and_then(|baseline| baseline.meta.finite_runs.as_ref()),
        ]
        .into_iter()
        .flatten()
        .map(Arc::as_ref)
        .collect()
    };
    let y_values = NearbyValues::new(&series.y_column);
    let baseline_values = baseline_column.map(NearbyValues::new);
    let y = |index: usize| series.line_gaps.apply(y_values.at(index));
    let mut samples: Vec<Option<usize>> = Vec::with_capacity(columns.len() * 4 + 2);
    let mut parts: Vec<(Range<usize>, bool)> = Vec::new();
    if visible_start > 0 {
        samples.push(Some(visible_start - 1));
    }
    for (_, column) in columns.iter() {
        parts.clear();
        native_unbroken_parts(column.clone(), &runs, &mut |part, after_gap| {
            parts.push((part, after_gap));
            parts.len() <= GAPS_PER_COLUMN
        });
        if parts.len() > GAPS_PER_COLUMN {
            parts.truncate(1);
            let (first, _) = &mut parts[0];
            first.end = column.end;
        }
        for (part, after_gap) in parts.drain(..) {
            if after_gap && samples.last().is_some_and(Option::is_some) {
                samples.push(None);
            }
            if part.len() <= exact.max(4) {
                samples.extend(part.map(Some));
                continue;
            }
            let mut selected = [part.start; 6];
            selected[1] = part.end - 1;
            if let Some(range) = envelope.query(y, part.start, part.end) {
                selected[2..4].copy_from_slice(&[range.min_index, range.max_index]);
            }
            if let (Some(envelope), Some(values)) = (baseline_envelope, &baseline_values)
                && let Some(range) = envelope.query(|index| values.at(index), part.start, part.end)
            {
                selected[4..].copy_from_slice(&[range.min_index, range.max_index]);
            }
            selected.sort_unstable();
            for (position, index) in selected.into_iter().enumerate() {
                if position == 0 || selected[position - 1] != index {
                    samples.push(Some(index));
                }
            }
        }
    }
    if visible_end < length {
        // Nothing connects to a sample behind a gap that ends right at the edge.
        let last = visible_end - 1;
        if !y(last).is_finite()
            || baseline_values
                .as_ref()
                .is_some_and(|values| !values.at(last).is_finite())
        {
            samples.push(None);
        }
        samples.push(Some(visible_end));
    }
    Ok(Some(samples))
}

/// The domain of a scale with `reach` more pixels on both sides.
fn native_domain_with_reach(scale: &NativePreparedScale, reach: f64) -> [f64; 2] {
    let [low, high] = [
        scale.range[0].min(scale.range[1]) - reach,
        scale.range[0].max(scale.range[1]) + reach,
    ]
    .map(|edge| inverse_interpolate_scale_position(edge, scale));
    [low.min(high), low.max(high)]
}

/// Splits samples where one of the lists of runs has a gap, until `visit` returns false.
/// It also learns whether a gap is right before a part.
fn native_unbroken_parts(
    samples: Range<usize>,
    lists: &[&FiniteRuns],
    visit: &mut dyn FnMut(Range<usize>, bool) -> bool,
) -> bool {
    let Some((runs, others)) = lists.split_first() else {
        return visit(samples, false);
    };
    for run in runs.from(runs.first_after(samples.start)) {
        if run.start >= samples.end {
            break;
        }
        let part = samples.start.max(run.start)..samples.end.min(run.end);
        let start = part.start;
        let after_gap = start == run.start && start > 0;
        if !native_unbroken_parts(part, others, &mut |part, other_gap| {
            let after_gap = other_gap || (after_gap && part.start == start);
            visit(part, after_gap)
        }) {
            return false;
        }
    }
    true
}

fn native_series_reduced_runs(
    layout: &NativePreparedLayout,
    data_store: &DataStore,
    series: &NativePreparedSeries,
    device_pixel_ratio: f64,
    samples: std::ops::Range<usize>,
    only_near: bool,
) -> NativePixelRuns {
    let mut runs = native_series_runs(
        layout,
        data_store,
        series,
        device_pixel_ratio,
        samples,
        only_near,
    );
    for run in &mut runs {
        *run = crate::line_reduction::simplify_monotonic_line(run, 0.125);
    }
    runs
}

/// The samples of a view, reduced as in `native_series_reduced_runs`, unless that leaves more than
/// `most`. A noisy line does so. Finding that out early saves most of the time for its envelope.
fn native_short_reduced_runs(
    access: &NativeSeriesCoordinateAccess<'_>,
    device_pixel_ratio: f64,
    samples: Range<usize>,
    most: usize,
) -> Option<NativePixelRuns> {
    let reduce = |run: &[[f32; 2]]| crate::line_reduction::simplify_monotonic_line(run, 0.125);
    let mut runs = NativeLineRuns::new(true, 0);
    let (mut kept, mut is_noisy) = (0, true);
    let chunks = samples.clone().step_by(NATIVE_PROJECTION_CHUNK);
    for (chunk, start) in chunks.enumerate() {
        let end = samples.end.min(start + NATIVE_PROJECTION_CHUNK);
        let run = runs.runs.len() - 1;
        let point = runs.runs[run].len();
        native_project_runs(access, device_pixel_ratio, start..end, &mut runs);
        // A smooth line does not need to be reduced twice.
        if !is_noisy && chunk % 8 != 0 {
            continue;
        }
        let new = runs.runs[run..].iter().map(Vec::as_slice).enumerate();
        let new = new.map(|(index, run)| if index == 0 { &run[point..] } else { run });
        let count: usize = new.map(|run| reduce(run).len()).sum();
        kept += count;
        is_noisy = count * samples.len() > most * (end - start);
        if kept > most + most / 4 {
            return None;
        }
    }
    let mut runs = runs.finish();
    for run in &mut runs {
        *run = reduce(run);
    }
    (runs.iter().map(Vec::len).sum::<usize>() <= most).then_some(runs)
}

fn native_series_runs(
    layout: &NativePreparedLayout,
    data_store: &DataStore,
    series: &NativePreparedSeries,
    device_pixel_ratio: f64,
    samples: std::ops::Range<usize>,
    only_near: bool,
) -> NativePixelRuns {
    let mut runs = NativeLineRuns::new(only_near, 0);
    if let Some(access) = native_series_coordinate_access(layout, data_store, series) {
        for start in samples.clone().step_by(NATIVE_PROJECTION_CHUNK) {
            let end = samples.end.min(start + NATIVE_PROJECTION_CHUNK);
            native_project_runs(&access, device_pixel_ratio, start..end, &mut runs);
        }
    }
    runs.finish()
}

const NATIVE_PROJECTION_CHUNK: usize = 4096;

/// Projects a chunk per call, out of line: V8 replaces its baseline WASM code
/// between calls, so one call for a whole series would never be optimized.
#[inline(never)]
pub(super) fn native_project_runs(
    access: &NativeSeriesCoordinateAccess<'_>,
    device_pixel_ratio: f64,
    samples: std::ops::Range<usize>,
    runs: &mut NativeLineRuns,
) {
    for index in samples {
        if let Some(point) = native_series_coordinate_from_access(access, index) {
            runs.push([
                point.canvas_x * device_pixel_ratio,
                point.canvas_y * device_pixel_ratio,
            ]);
        } else {
            runs.gap();
        }
    }
}

/// The samples of a column of pixels, without most of those between its lowest and its highest.
fn native_push_reduced_line_bucket(
    runs: &mut NativeLineRuns,
    access: &NativeSeriesCoordinateAccess<'_>,
    series: &NativePreparedSeries,
    line_envelope: &ChunkedMinMaxPyramid,
    samples: Range<usize>,
    device_pixel_ratio: f64,
) {
    let inside = |run: &Range<usize>| run.start < samples.end;
    let mut push = |from: &Range<usize>, to: &Range<usize>| {
        let part = samples.start.max(from.start)..samples.end.min(to.end);
        if part.start == from.start && part.start > 0 {
            runs.gap();
        }
        native_push_reduced_line_part(
            runs,
            access,
            series,
            line_envelope,
            part,
            device_pixel_ratio,
        );
    };
    let Some(finite_runs) = &series.finite_runs else {
        let whole = 0..usize::MAX;
        push(&whole, &whole);
        return;
    };
    let first = finite_runs.first_after(samples.start);
    if finite_runs
        .get(first + GAPS_PER_COLUMN)
        .is_some_and(|run| inside(&run))
    {
        let last = finite_runs.partition(inside) - 1;
        if let (Some(first), Some(last)) = (finite_runs.get(first), finite_runs.get(last)) {
            push(&first, &last);
        }
        return;
    }
    for run in finite_runs.from(first).take_while(inside) {
        push(&run, &run);
    }
}

/// The first, lowest, highest and last of the samples.
fn native_push_reduced_line_part(
    runs: &mut NativeLineRuns,
    access: &NativeSeriesCoordinateAccess<'_>,
    series: &NativePreparedSeries,
    line_envelope: &ChunkedMinMaxPyramid,
    samples: Range<usize>,
    device_pixel_ratio: f64,
) {
    if samples.len() <= 4 {
        for index in samples {
            native_push_reduced_line_index(runs, access, index, device_pixel_ratio);
        }
        return;
    }
    let values = NearbyValues::new(&series.y_column);
    let value = |index| series.line_gaps.apply(values.at(index));
    let Some(min_max) = line_envelope.query(value, samples.start, samples.end) else {
        return;
    };
    let mut selected = [
        samples.start,
        min_max.min_index,
        min_max.max_index,
        samples.end - 1,
    ];
    selected.sort_unstable();
    let mut previous = None;
    for index in selected {
        if previous != Some(index) {
            native_push_reduced_line_index(runs, access, index, device_pixel_ratio);
            previous = Some(index);
        }
    }
}

/// The lowest and the highest of the samples in each of the pixel columns that the line crosses
/// from here on, and how many columns that are. Where it comes from the column beside and goes on
/// into the next, it looks the same without the first and the last of many samples. The place of
/// a sample among the others then tells well enough where it lies in the column.
fn native_push_crossed_columns(
    runs: &mut NativeLineRuns,
    access: &NativeSeriesCoordinateAccess<'_>,
    series: &NativePreparedSeries,
    line_envelope: &ChunkedMinMaxPyramid,
    columns: &PixelColumns,
    first: usize,
    device_pixel_ratio: f64,
) -> usize {
    const MANY: usize = 16;
    let Some((before, _)) = first.checked_sub(1).map(|before| &columns[before]) else {
        return 0;
    };
    let (column, samples) = &columns[first];
    let step = column - before;
    let unbroken = match &series.finite_runs {
        None => Some(0..series.y_column.length()),
        Some(runs) => runs.get(runs.first_after(samples.start)),
    };
    let Some(unbroken) = unbroken.filter(|_| step.abs() == 1) else {
        return 0;
    };
    let values = NearbyValues::new(&series.y_column);
    let value = |index| series.line_gaps.apply(values.at(index));
    let mut extremes = line_envelope.nearby();
    let mut crossed = 0;
    for pair in columns[first..].windows(2) {
        let [(column, samples), (after, _)] = pair else {
            break;
        };
        if after - column != step
            || samples.len() < MANY
            || samples.start <= unbroken.start
            || samples.end >= unbroken.end
        {
            break;
        }
        crossed += 1;
        let few = extremes.query_few(|rows| values.slice(rows), samples.start, samples.end);
        let found = few.or_else(|| extremes.query(value, samples.start, samples.end));
        let Some(found) = found else {
            continue;
        };
        let mut ends = [(found.min_index, found.min), (found.max_index, found.max)];
        if found.max_index < found.min_index {
            ends.swap(0, 1);
        }
        let start = (column + i64::from(step < 0)) as f64;
        let per_sample = step as f64 / samples.len() as f64;
        for (index, y) in ends {
            let x = start + ((index - samples.start) as f64 + 0.5) * per_sample;
            match access.canvas_y(y) {
                Some(y) => runs.push([x, y * device_pixel_ratio]),
                None => runs.gap(),
            }
        }
    }
    crossed
}

fn native_push_reduced_line_index(
    runs: &mut NativeLineRuns,
    access: &NativeSeriesCoordinateAccess<'_>,
    index: usize,
    device_pixel_ratio: f64,
) {
    match native_series_coordinate_from_access(access, index) {
        Some(point) => runs.push([
            point.canvas_x * device_pixel_ratio,
            point.canvas_y * device_pixel_ratio,
        ]),
        None => runs.gap(),
    }
}

pub(super) fn native_device_pixel_column(canvas_x: f64, device_pixel_ratio: f64) -> i64 {
    (canvas_x * device_pixel_ratio).floor() as i64
}

pub(super) fn native_add_pane_grid_overlay(
    layout: &NativePreparedLayout,
    pane: &NativePreparedPane,
    metrics: RenderMetrics,
    theme: &ThemeSpec,
    solid_vertices: &mut Vec<SolidVertex>,
) {
    if layout
        .series
        .iter()
        .any(|series| series.pane_id == pane.pane_id && series.mark.is_polar())
    {
        return;
    }
    let color = theme.grid_color();
    let width = theme.grid_width() * metrics.device_pixel_ratio;
    let rect = native_device_rect(pane.rect, metrics.device_pixel_ratio);
    if let Some(scale) = native_scale_for_dimension(layout, &pane.pane_id, "x")
        .filter(|_| width > f32::EPSILON && color[3] > 0.0 && theme.grid.vertical.unwrap_or(true))
    {
        for value in native_grid_tick_values(scale) {
            let x =
                interpolate_scale_position(value, scale) * f64::from(metrics.device_pixel_ratio);
            let x = native_snap_stroke_center(x as f32, width);
            native_add_solid_line_pixels(
                solid_vertices,
                metrics,
                [x, rect[1]],
                [x, rect[1] + rect[3]],
                width,
                color,
            );
        }
    }
    if let Some(scale) = native_scale_for_dimension(layout, &pane.pane_id, "y")
        .filter(|_| width > f32::EPSILON && color[3] > 0.0 && theme.grid.horizontal.unwrap_or(true))
    {
        for value in native_grid_tick_values(scale) {
            let y =
                interpolate_scale_position(value, scale) * f64::from(metrics.device_pixel_ratio);
            let y = native_snap_stroke_center(y as f32, width);
            native_add_solid_line_pixels(
                solid_vertices,
                metrics,
                [rect[0], y],
                [rect[0] + rect[2], y],
                width,
                color,
            );
        }
    }
    for scale in layout
        .scales
        .iter()
        .filter(|scale| scale.pane_id == pane.pane_id && scale.dimension == "y")
    {
        let Some(zero_line) = scale.zero_line else {
            continue;
        };
        if scale.domain[0].min(scale.domain[1]) > 0.0 || scale.domain[0].max(scale.domain[1]) < 0.0
        {
            continue;
        }
        let zero_width = zero_line.width.unwrap_or(1.5).max(0.0) * metrics.device_pixel_ratio;
        let mut zero_color = zero_line.color.unwrap_or_else(|| theme.axis_line_color());
        zero_color[3] = (zero_color[3] * zero_line.opacity.unwrap_or(1.0)).clamp(0.0, 1.0);
        if zero_width <= f32::EPSILON || zero_color[3] <= 0.0 {
            continue;
        }
        let y = interpolate_scale_position(0.0, scale) * f64::from(metrics.device_pixel_ratio);
        let y = native_snap_stroke_center(y as f32, zero_width);
        native_add_solid_line_pixels(
            solid_vertices,
            metrics,
            [rect[0], y],
            [rect[0] + rect[2], y],
            zero_width,
            zero_color,
        );
    }
}

pub(super) fn native_add_pane_axis_overlay(
    layout: &NativePreparedLayout,
    pane: &NativePreparedPane,
    metrics: RenderMetrics,
    theme: &ThemeSpec,
    solid_vertices: &mut Vec<SolidVertex>,
    axis_ranges: &mut Vec<geometry::AxisSceneRange>,
) {
    if layout
        .series
        .iter()
        .any(|series| series.pane_id == pane.pane_id && series.mark.is_polar())
    {
        return;
    }
    let color = theme.axis_line_color();
    let width = theme.axis_line_width() * metrics.device_pixel_ratio;
    let tick_length = theme.axis_tick_length() * metrics.device_pixel_ratio;
    let axis_inset = theme.axis_inset() * metrics.device_pixel_ratio;
    if width <= f32::EPSILON || color[3] <= 0.0 {
        return;
    }

    for scale in layout
        .scales
        .iter()
        .filter(|scale| scale.pane_id == pane.pane_id)
    {
        let start = solid_vertices.len();
        let rect = native_device_rect(pane.rect, metrics.device_pixel_ratio);
        // The line lies inside of the plot, on whole pixels, and ends where the plot ends.
        let half = width.round().max(1.0) * 0.5;
        // A hidden line still shows where the pointer can drag its axis.
        let shown = if scale.dimension == "x" {
            theme.axis_line.horizontal.unwrap_or(true)
        } else {
            theme.axis_line.vertical.unwrap_or(false)
        };
        let color = if shown { color } else { [0.0; 4] };
        let tick_length = if shown { tick_length } else { 0.0 };
        if scale.dimension == "x" {
            let y = if scale.side == "top" {
                rect[1].round() + half
            } else {
                (rect[1] + rect[3]).round() - half
            };
            native_add_solid_line_pixels(
                solid_vertices,
                metrics,
                [rect[0] + axis_inset, y],
                [rect[0] + rect[2] - axis_inset, y],
                width,
                color,
            );
            if tick_length > f32::EPSILON {
                for value in native_grid_tick_values(scale) {
                    let x = interpolate_scale_position(value, scale)
                        * f64::from(metrics.device_pixel_ratio);
                    let x = native_snap_stroke_center(x as f32, width);
                    let tick_end = if scale.side == "top" {
                        y + tick_length
                    } else {
                        y - tick_length
                    };
                    native_add_solid_line_pixels(
                        solid_vertices,
                        metrics,
                        [x, y],
                        [x, tick_end],
                        width,
                        color,
                    );
                }
            }
        } else {
            let x = if scale.side == "right" {
                (rect[0] + rect[2]).round() - half
            } else {
                rect[0].round() + half
            };
            native_add_solid_line_pixels(
                solid_vertices,
                metrics,
                [x, rect[1] + axis_inset],
                [x, rect[1] + rect[3] - axis_inset],
                width,
                color,
            );
            if tick_length > f32::EPSILON {
                for value in native_grid_tick_values(scale) {
                    let y = interpolate_scale_position(value, scale)
                        * f64::from(metrics.device_pixel_ratio);
                    let y = native_snap_stroke_center(y as f32, width);
                    let tick_end = if scale.side == "right" {
                        x - tick_length
                    } else {
                        x + tick_length
                    };
                    native_add_solid_line_pixels(
                        solid_vertices,
                        metrics,
                        [x, y],
                        [tick_end, y],
                        width,
                        color,
                    );
                }
            }
        }
        axis_ranges.push(geometry::AxisSceneRange {
            pane_id: pane.pane_id.clone(),
            axis_id: scale.axis_id.clone(),
            vertices: start..solid_vertices.len(),
            color,
            hover_color: theme.axis_hover_color(),
            active_color: theme.axis_active_color(),
        });
    }
}

pub(super) fn native_pane_scissor(pane: &NativePreparedPane, metrics: RenderMetrics) -> [u32; 4] {
    native_rect_scissor(pane.rect, metrics)
}

pub(super) fn native_rect_scissor(rect: [f64; 4], metrics: RenderMetrics) -> [u32; 4] {
    let scale = f64::from(metrics.device_pixel_ratio);
    let max_width = metrics.width.max(1);
    let max_height = metrics.height.max(1);
    let max_x = f64::from(max_width);
    let max_y = f64::from(max_height);

    let x0 = (rect[0] * scale)
        .floor()
        .max(0.0)
        .min(f64::from(max_width.saturating_sub(1))) as u32;
    let y0 = (rect[1] * scale)
        .floor()
        .max(0.0)
        .min(f64::from(max_height.saturating_sub(1))) as u32;
    let x1 = ((rect[0] + rect[2]) * scale)
        .ceil()
        .max(f64::from(x0) + 1.0)
        .min(max_x) as u32;
    let y1 = ((rect[1] + rect[3]) * scale)
        .ceil()
        .max(f64::from(y0) + 1.0)
        .min(max_y) as u32;

    [
        x0,
        y0,
        x1.saturating_sub(x0).max(1),
        y1.saturating_sub(y0).max(1),
    ]
}

pub(super) fn native_grid_tick_values(scale: &NativePreparedScale) -> Vec<f64> {
    let tick_count = scale
        .tick_count
        .unwrap_or_else(|| native_default_tick_count(scale));
    native_scale_tick_values(scale, tick_count)
}

pub(super) fn native_add_solid_line_pixels(
    solid_vertices: &mut Vec<SolidVertex>,
    metrics: RenderMetrics,
    a: [f32; 2],
    b: [f32; 2],
    width: f32,
    color: Color,
) {
    let dx = b[0] - a[0];
    let dy = b[1] - a[1];
    let len = (dx * dx + dy * dy).sqrt();
    if len <= f32::EPSILON {
        return;
    }

    let half = width * 0.5;
    let nx = -dy / len * half;
    let ny = dx / len * half;
    let a0 = [a[0] + nx, a[1] + ny];
    let a1 = [a[0] - nx, a[1] - ny];
    let b0 = [b[0] + nx, b[1] + ny];
    let b1 = [b[0] - nx, b[1] - ny];
    native_add_solid_triangle_pixels(solid_vertices, metrics, a0, a1, b0, color);
    native_add_solid_triangle_pixels(solid_vertices, metrics, b0, a1, b1, color);
}

pub(super) fn native_add_solid_triangle_pixels(
    solid_vertices: &mut Vec<SolidVertex>,
    metrics: RenderMetrics,
    a: [f32; 2],
    b: [f32; 2],
    c: [f32; 2],
    color: Color,
) {
    solid_vertices.push(SolidVertex {
        position: native_pixel_to_clip(a, metrics),
        color,
        ..Default::default()
    });
    solid_vertices.push(SolidVertex {
        position: native_pixel_to_clip(b, metrics),
        color,
        ..Default::default()
    });
    solid_vertices.push(SolidVertex {
        position: native_pixel_to_clip(c, metrics),
        color,
        ..Default::default()
    });
}

#[derive(Clone, Copy, Debug)]
pub(super) struct NativeSeriesPixelPoint {
    pub(super) source_index: usize,
    pub(super) pixel: [f32; 2],
}

#[derive(Clone, Copy, Debug)]
pub(super) struct NativeAreaPixelPoint {
    pub(super) top: NativeSeriesPixelPoint,
    pub(super) bottom: [f32; 2],
}

#[derive(Clone, Copy, Debug)]
struct NativeIndexedAreaPixelPoint {
    index: usize,
    point: NativeAreaPixelPoint,
}

#[derive(Clone, Copy, Debug)]
struct NativeAreaPixelBucket {
    column: i64,
    first: NativeIndexedAreaPixelPoint,
    last: NativeIndexedAreaPixelPoint,
    top_min: NativeIndexedAreaPixelPoint,
    top_max: NativeIndexedAreaPixelPoint,
    bottom_min: NativeIndexedAreaPixelPoint,
    bottom_max: NativeIndexedAreaPixelPoint,
}

impl NativeAreaPixelBucket {
    fn new(column: i64, candidate: NativeIndexedAreaPixelPoint) -> Self {
        Self {
            column,
            first: candidate,
            last: candidate,
            top_min: candidate,
            top_max: candidate,
            bottom_min: candidate,
            bottom_max: candidate,
        }
    }

    fn push(&mut self, candidate: NativeIndexedAreaPixelPoint) {
        self.last = candidate;
        if candidate.point.top.pixel[1] < self.top_min.point.top.pixel[1] {
            self.top_min = candidate;
        }
        if candidate.point.top.pixel[1] > self.top_max.point.top.pixel[1] {
            self.top_max = candidate;
        }
        if candidate.point.bottom[1] < self.bottom_min.point.bottom[1] {
            self.bottom_min = candidate;
        }
        if candidate.point.bottom[1] > self.bottom_max.point.bottom[1] {
            self.bottom_max = candidate;
        }
    }

    fn flush(self, output: &mut Vec<Option<NativeAreaPixelPoint>>) {
        let mut selected = [
            self.first,
            self.top_min,
            self.top_max,
            self.bottom_min,
            self.bottom_max,
            self.last,
        ];
        selected.sort_unstable_by_key(|candidate| candidate.index);
        let mut previous_index = None;
        for candidate in selected {
            if previous_index == Some(candidate.index) {
                continue;
            }
            native_push_unique_area_pixel(output, candidate.point);
            previous_index = Some(candidate.index);
        }
    }
}

pub(super) enum NativeSeriesLinePath {
    Built(PathOutput),
    Exact(Vec<Option<NativeSeriesPixelPoint>>),
    Reduced(NativePixelRuns),
}

/// Unbroken stretches of a line. Missing samples separate them.
pub(super) type NativePixelRuns = Vec<Vec<[f32; 2]>>;

/// Pixels up to here fit into f32 with room to spare. No view reaches farther.
pub(super) const NATIVE_FAR_PIXEL: f64 = 131_072.0;
/// The farthest a scene of the whole data may reach before f32 moves its lines.
const NATIVE_FULL_SCENE_PIXELS: f64 = 1_048_576.0;

/// The part of a segment where the coordinates of `axes` are near enough to draw.
fn native_near_segment<const N: usize>(
    start: [f64; N],
    end: [f64; N],
    axes: usize,
) -> Option<[[f64; N]; 2]> {
    let (mut from, mut to) = (0.0_f64, 1.0_f64);
    for axis in 0..axes {
        let delta = end[axis] - start[axis];
        if delta == 0.0 {
            if start[axis].abs() > NATIVE_FAR_PIXEL {
                return None;
            }
            continue;
        }
        let edges = [-NATIVE_FAR_PIXEL, NATIVE_FAR_PIXEL].map(|edge| (edge - start[axis]) / delta);
        from = from.max(edges[0].min(edges[1]));
        to = to.min(edges[0].max(edges[1]));
    }
    let at = |t: f64| std::array::from_fn(|axis| start[axis] + (end[axis] - start[axis]) * t);
    (from < to).then(|| {
        [
            if from == 0.0 { start } else { at(from) },
            if to == 1.0 { end } else { at(to) },
        ]
    })
}

fn native_is_near(pixel: &[f64]) -> bool {
    pixel.iter().all(|value| value.abs() <= NATIVE_FAR_PIXEL)
}

/// Collects a line in pixels. At a deep zoom its samples can be billions of pixels apart, where
/// f32 would move the line. Only the near part of such a segment stays.
pub(super) struct NativeLineRuns {
    pub(super) runs: NativePixelRuns,
    /// The last sample where only the near parts stay.
    previous: Option<[f64; 2]>,
    only_near: bool,
}

impl NativeLineRuns {
    pub(super) fn new(only_near: bool, capacity: usize) -> Self {
        Self {
            runs: vec![Vec::with_capacity(capacity)],
            previous: None,
            only_near,
        }
    }

    #[inline]
    pub(super) fn push(&mut self, pixel: [f64; 2]) {
        if self.only_near {
            let previous = self.previous.replace(pixel);
            if !native_is_near(&pixel)
                || previous.is_some_and(|previous| !native_is_near(&previous))
            {
                return self.push_near_part(previous, pixel);
            }
        }
        self.add(pixel);
    }

    #[inline(never)]
    fn push_near_part(&mut self, previous: Option<[f64; 2]>, pixel: [f64; 2]) {
        let Some(previous) = previous else {
            return;
        };
        let Some([start, end]) = native_near_segment(previous, pixel, 2) else {
            // A sample at the very edge may still start the next segment.
            if native_is_near(&pixel) {
                self.end_run();
                self.add(pixel);
            }
            return;
        };
        if !native_is_near(&previous) {
            self.end_run();
            self.add(start);
        }
        self.add(end);
    }

    #[inline]
    fn add(&mut self, pixel: [f64; 2]) {
        let pixel = pixel.map(|value| value as f32);
        let run = self.runs.last_mut().unwrap();
        if run.last() != Some(&pixel) {
            run.push(pixel);
        }
    }

    fn end_run(&mut self) {
        if self.runs.last().is_some_and(|run| !run.is_empty()) {
            self.runs.push(Vec::new());
        }
    }

    pub(super) fn gap(&mut self) {
        self.previous = None;
        self.end_run();
    }

    pub(super) fn finish(mut self) -> NativePixelRuns {
        self.runs.retain(|run| !run.is_empty());
        self.runs
    }
}

fn native_series_stable_area_pixel_path(
    layout: &NativePreparedLayout,
    data_store: &DataStore,
    series: &NativePreparedSeries,
    device_pixel_ratio: f64,
    samples: Range<usize>,
    from_joint: bool,
) -> Vec<Option<NativeAreaPixelPoint>> {
    let mut output = Vec::new();
    let Some(y_scale) = native_scale(layout, &series.pane_id, &series.y_axis_id) else {
        return output;
    };
    let Some(access) = native_series_coordinate_access(layout, data_store, series) else {
        return output;
    };
    let mut run = Vec::new();
    let finish = |output: &mut Vec<Option<NativeAreaPixelPoint>>, run: &mut Vec<[f32; 3]>| {
        // A collinear sample can still change a step interval's height and
        // ending timestamp. Keep every step endpoint; the linear band's error
        // reducer is valid only for linear interpolation.
        let indices = if series.curve == LineCurve::Linear {
            crate::line_reduction::simplify_monotonic_band(run, 0.125)
        } else {
            (0..run.len()).collect()
        };
        output.extend(indices.into_iter().map(|i| {
            let [x, top, bottom] = run[i];
            Some(NativeAreaPixelPoint {
                top: NativeSeriesPixelPoint {
                    source_index: 0,
                    pixel: [x, top],
                },
                bottom: [x, bottom],
            })
        }));
        run.clear();
    };
    let baseline = NativeBaseline::new(data_store, series, y_scale);
    for index in samples {
        let candidate = native_series_coordinate_from_access(&access, index);
        if let Some((candidate, bottom)) = candidate.zip(baseline.position(index)) {
            run.push(
                [candidate.canvas_x, candidate.canvas_y, bottom]
                    .map(|value| (value * device_pixel_ratio) as f32),
            );
        } else {
            finish(&mut output, &mut run);
            if output.last().is_some_and(Option::is_some) {
                output.push(None);
            }
        }
    }
    finish(&mut output, &mut run);
    while output.last().is_some_and(Option::is_none) {
        output.pop();
    }
    if from_joint && output.get(1).is_none_or(Option::is_none) && !output.is_empty() {
        // Here the area of the known rows ends.
        output.remove(0);
    }
    output
}

/// The visible part of a smooth curve as straight pieces, and that of the other edge of an area.
fn native_smooth_points(
    layout: &NativePreparedLayout,
    data_store: &DataStore,
    series: &NativePreparedSeries,
    device_pixel_ratio: f64,
) -> KvickResult<Vec<Option<NativeAreaPixelPoint>>> {
    // A wide line reaches into the view from outside of it.
    const REACH: f64 = 16.0;
    let Some((start, end)) = native_series_visible_index_window(layout, data_store, series)? else {
        return Ok(Vec::new());
    };
    let Some(access) = native_series_coordinate_access(layout, data_store, series) else {
        return Ok(Vec::new());
    };
    let [x_scale, y_scale] =
        [series.x_scale_index, series.y_scale_index].map(|index| &layout.scales[index]);
    let range = x_scale.range;
    let view = [
        range[0].min(range[1]) * device_pixel_ratio - REACH,
        range[0].max(range[1]) * device_pixel_ratio + REACH,
    ];
    let baseline = NativeBaseline::new(data_store, series, y_scale);
    let mut output = Vec::new();
    let mut run: Vec<[f64; 3]> = Vec::new();
    let mut curve = Vec::new();
    let mut finish = |run: &mut Vec<[f64; 3]>| {
        smooth::append_curve(&mut curve, run, view);
        run.clear();
        output.extend(curve.drain(..).map(|point| {
            let [x, top, bottom] = point.map(|value| value as f32);
            Some(NativeAreaPixelPoint {
                top: NativeSeriesPixelPoint {
                    source_index: 0,
                    pixel: [x, top],
                },
                bottom: [x, bottom],
            })
        }));
        output.push(None);
    };
    // The curve between two points also depends on their neighbors.
    for index in start.saturating_sub(2)..(end + 2).min(series.length) {
        let point = native_series_coordinate_from_access(&access, index);
        let other_edge = if series.mark == MarkKind::Area {
            baseline.position(index)
        } else {
            Some(0.0)
        };
        match point.zip(other_edge) {
            Some((point, bottom)) => {
                run.push([point.canvas_x, point.canvas_y, bottom].map(|v| v * device_pixel_ratio));
            }
            None => finish(&mut run),
        }
    }
    finish(&mut run);
    Ok(output)
}

pub(super) fn native_series_area_pixel_path(
    layout: &NativePreparedLayout,
    data_store: &DataStore,
    series: &NativePreparedSeries,
    device_pixel_ratio: f64,
) -> KvickResult<Vec<Option<NativeAreaPixelPoint>>> {
    let Some(y_scale) = native_scale(layout, &series.pane_id, &series.y_axis_id) else {
        return Err(KvickError::message(format!(
            "Native prepared series {} is missing y scale {}",
            series.series_id, series.y_axis_id
        )));
    };
    if series.curve == LineCurve::Smooth {
        return native_smooth_points(layout, data_store, series, device_pixel_ratio);
    }
    let (start, end) = native_series_visible_index_window(layout, data_store, series)?
        .unwrap_or((0, series.length));
    let Some(x_scale) = native_scale(layout, &series.pane_id, &series.x_axis_id) else {
        return Err(KvickError::message(format!(
            "Native prepared series {} is missing x scale {}",
            series.series_id, series.x_axis_id
        )));
    };
    let x_pixel_span = ((x_scale.range[1] - x_scale.range[0]).abs() * device_pixel_ratio)
        .ceil()
        .max(1.0) as usize;
    let reduce = matches!(series.x_direction, Some(1) | Some(-1))
        && end.saturating_sub(start) > x_pixel_span;
    let Some(access) = native_series_coordinate_access(layout, data_store, series) else {
        return Ok(Vec::new());
    };
    let mut output = Vec::with_capacity(if reduce {
        x_pixel_span.saturating_mul(4).min(end - start)
    } else {
        end - start
    });
    let mut bucket: Option<NativeAreaPixelBucket> = None;
    let mut add = |index: usize, point: Option<[f64; 3]>| {
        let point = point.map(|point| {
            let [x, top, bottom] = point.map(|value| value as f32);
            NativeAreaPixelPoint {
                top: NativeSeriesPixelPoint {
                    source_index: 0,
                    pixel: [x, top],
                },
                bottom: [x, bottom],
            }
        });
        if !reduce {
            output.push(point);
            return;
        }
        let Some(point) = point else {
            if let Some(current) = bucket.take() {
                current.flush(&mut output);
            }
            if output.last().is_some_and(Option::is_some) {
                output.push(None);
            }
            return;
        };
        let candidate = NativeIndexedAreaPixelPoint { index, point };
        // Area points are already expressed in backing-store pixels here.
        let column = point.top.pixel[0].floor() as i64;
        match bucket.as_mut() {
            Some(current) if current.column == column => current.push(candidate),
            Some(_) => {
                bucket.take().unwrap().flush(&mut output);
                bucket = Some(NativeAreaPixelBucket::new(column, candidate));
            }
            None => bucket = Some(NativeAreaPixelBucket::new(column, candidate)),
        }
    };
    // Like a line, an area keeps only the near part between samples that are far apart.
    let only_near = series.curve == LineCurve::Linear;
    let mut previous: Option<[f64; 3]> = None;
    let baseline = NativeBaseline::new(data_store, series, y_scale);
    let mut visit = |sample: Option<usize>| {
        let index = sample.unwrap_or(0);
        let point = sample.and_then(|index| {
            let candidate = native_series_coordinate_from_access(&access, index)?;
            Some(
                [
                    candidate.canvas_x,
                    candidate.canvas_y,
                    baseline.position(index)?,
                ]
                .map(|value| value * device_pixel_ratio),
            )
        });
        let before = std::mem::replace(&mut previous, point);
        let near = |point: &[f64; 3]| !only_near || native_is_near(&point[..1]);
        match (before, point) {
            (Some(before), Some(point)) if !near(&before) || !near(&point) => {
                if let Some([from, to]) = native_near_segment(before, point, 1) {
                    if !near(&before) {
                        add(index, None);
                        add(index, Some(from));
                    }
                    add(index, Some(to));
                } else if near(&point) {
                    add(index, None);
                    add(index, Some(point));
                }
            }
            (None, Some(point)) if !near(&point) => {}
            (_, point) => add(index, point),
        }
    };
    if reduce
        && let Some(samples) =
            native_dense_samples(layout, data_store, series, device_pixel_ratio, 1, 0.0)?
    {
        samples.into_iter().for_each(&mut visit);
    } else {
        (start..end).map(Some).for_each(&mut visit);
    }
    if let Some(current) = bucket {
        current.flush(&mut output);
    }
    while output.last().is_some_and(Option::is_none) {
        output.pop();
    }
    Ok(output)
}

fn native_push_unique_area_pixel(
    output: &mut Vec<Option<NativeAreaPixelPoint>>,
    point: NativeAreaPixelPoint,
) {
    if output
        .last()
        .and_then(|point| *point)
        .is_some_and(|previous| {
            previous.top.pixel == point.top.pixel && previous.bottom == point.bottom
        })
    {
        return;
    }
    output.push(Some(point));
}

/// Source-ordered candidate ranges from the retained native X index. Every
/// candidate is still validated against original paired values and both axes.
/// This culls offscreen data; it neither samples nor changes source ownership.
pub(super) fn native_marker_index_ranges(
    layout: &NativePreparedLayout,
    data_store: &DataStore,
    series: &NativePreparedSeries,
    x_domain: [f64; 2],
    y_domain: [f64; 2],
) -> KvickResult<Vec<Range<usize>>> {
    if !matches!(series.x_direction, Some(1) | Some(-1)) {
        return Ok(native_rows_within(
            layout,
            data_store,
            series,
            [x_domain, y_domain],
        ));
    }
    let all = 0..series.length;
    let shown = if x_domain.iter().all(|value| value.is_finite()) {
        let (start, end) = data_store.series_x_index_range(
            &series.x_field_id,
            series.length,
            x_domain,
            series.x_direction == Some(1),
        )?;
        start..end
    } else {
        all
    };
    Ok(std::iter::once(shown)
        .filter(|rows| !rows.is_empty())
        .collect())
}

// Limit native source work per worker turn, including a cold full-extent reset.
const NATIVE_SCATTER_BUILD_CHUNK: usize = 8192;
/// Points to sort per worker turn, which takes less time than projecting them.
const NATIVE_POINT_ORDER_CHUNK: usize = 16_384;

struct NativeMarkerQuery {
    rect: [f64; 4],
    x_domain: [f64; 2],
    y_domain: [f64; 2],
    ranges: Vec<Range<usize>>,
}

/// The next points of a series to add to a scene.
struct NativePointsBuild {
    /// Leaves out what the GPU has no room for.
    sieve: Option<PointSieve>,
    query: NativeMarkerQuery,
    range_index: usize,
    next: usize,
    /// Where the markers start, if they do not look the same.
    marker_start: usize,
    /// Once all points are there.
    order: Option<PointOrder>,
}

/// Where the center of a marker can lie that shows in its pane: on the canvas, and on both axes.
fn native_marker_domains(
    layout: &NativePreparedLayout,
    series: &NativePreparedSeries,
    device_pixel_ratio: f64,
) -> Option<([f64; 4], [[f64; 2]; 2])> {
    let mut panes = layout.panes.iter();
    let pane = panes.find(|pane| pane.pane_id == series.pane_id)?;
    // Keep the complete footprint of a marker whose center lies just outside
    // the pane, including the shader's one-pixel AA extent and center snap.
    let padding = f64::from(series.marker_radius) + 1.5 / device_pixel_ratio;
    let rect = [
        pane.rect[0] - padding,
        pane.rect[1] - padding,
        pane.rect[2] + 2.0 * padding,
        pane.rect[3] + 2.0 * padding,
    ];
    let x_scale = &layout.scales[series.x_scale_index];
    let y_scale = &layout.scales[series.y_scale_index];
    let x_edges = [rect[0], rect[0] + rect[2]]
        .map(|pixel| inverse_interpolate_scale_position(pixel, x_scale));
    let y_edges = [rect[1], rect[1] + rect[3]]
        .map(|pixel| inverse_interpolate_scale_position(pixel, y_scale));
    // Inverse projection can round an edge by one f64 ULP at the deepest
    // supported views. Keep that neighboring source value for the final exact
    // pixel/footprint check rather than losing it during index rejection.
    let x_domain = [
        x_edges[0].min(x_edges[1]).next_down(),
        x_edges[0].max(x_edges[1]).next_up(),
    ];
    let y_domain = [
        y_edges[0].min(y_edges[1]).next_down(),
        y_edges[0].max(y_edges[1]).next_up(),
    ];
    Some((rect, [x_domain, y_domain]))
}

fn native_marker_query(
    layout: &NativePreparedLayout,
    data_store: &DataStore,
    series: &NativePreparedSeries,
    device_pixel_ratio: f64,
    known_rows: usize,
) -> KvickResult<NativeMarkerQuery> {
    let Some((rect, [x_domain, y_domain])) =
        native_marker_domains(layout, series, device_pixel_ratio)
    else {
        return Err(KvickError::message(format!(
            "Native prepared series {} references missing pane {}",
            series.series_id, series.pane_id
        )));
    };
    let x_scale = &layout.scales[series.x_scale_index];
    let y_scale = &layout.scales[series.y_scale_index];
    let full = series.bounds.is_some_and(|bounds| {
        (x_scale.scale.clamp || (x_domain[0] <= bounds.x_min && x_domain[1] >= bounds.x_max))
            && (y_scale.scale.clamp || (y_domain[0] <= bounds.y_min && y_domain[1] >= bounds.y_max))
    });
    let ranges = if full || x_scale.scale.clamp {
        std::iter::once(0..series.length).collect()
    } else {
        native_marker_index_ranges(layout, data_store, series, x_domain, y_domain)?
    };
    let ranges = ranges
        .into_iter()
        .map(|range| range.start.max(known_rows)..range.end)
        .filter(|range| !range.is_empty())
        .collect();
    Ok(NativeMarkerQuery {
        rect,
        x_domain,
        y_domain,
        ranges,
    })
}

#[cfg(test)]
pub(super) fn native_series_pixel_points(
    layout: &NativePreparedLayout,
    data_store: &DataStore,
    series: &NativePreparedSeries,
    device_pixel_ratio: f64,
    known_rows: usize,
) -> KvickResult<Vec<NativeSeriesPixelPoint>> {
    let query = native_marker_query(layout, data_store, series, device_pixel_ratio, known_rows)?;
    let mut points = Vec::new();
    for range in &query.ranges {
        native_marker_pixel_points_range(
            layout,
            data_store,
            series,
            device_pixel_ratio,
            &query,
            range.clone(),
            &mut points,
        );
    }
    Ok(points)
}

/// Adds the clip coordinates of points. Without a query, all of them lie in the scene.
#[inline(never)]
fn native_add_point_centers(
    centers: &mut Vec<[f32; 2]>,
    layout: &NativePreparedLayout,
    series: &NativePreparedSeries,
    metrics: RenderMetrics,
    query: Option<&NativeMarkerQuery>,
    rows: Range<usize>,
) {
    let [xs, ys] = [series.x_scale_index, series.y_scale_index]
        .map(|index| scale::ScalePositions::new(&layout.scales[index]));
    let clamps =
        [series.x_scale_index, series.y_scale_index].map(|index| layout.scales[index].scale.clamp);
    let [x_values, y_values] = [&series.x_column, &series.y_column].map(NearbyValues::new);
    let density = f64::from(metrics.device_pixel_ratio);
    for index in rows {
        let x = x_values.at(index);
        // Most points lie outside of a narrow view, which their values tell already.
        if query.is_some_and(|query| {
            !clamps[0] && !(query.x_domain[0]..=query.x_domain[1]).contains(&x)
        }) {
            continue;
        }
        let y = y_values.at(index);
        if query.is_some_and(|query| {
            !clamps[1] && !(query.y_domain[0]..=query.y_domain[1]).contains(&y)
        }) {
            continue;
        }
        // Neither a missing nor an infinite value has a position.
        let place = [xs.at(x), ys.at(y)];
        if !place.iter().all(|value| value.is_finite())
            || query.is_some_and(|query| !rect_contains_point(query.rect, place[0], place[1]))
        {
            continue;
        }
        let center = native_pixel_to_clip(place.map(|value| (value * density) as f32), metrics);
        if center.iter().all(|value| value.is_finite()) {
            centers.push(center);
        }
    }
}

#[allow(clippy::too_many_arguments)]
fn native_marker_pixel_points_range(
    layout: &NativePreparedLayout,
    data_store: &DataStore,
    series: &NativePreparedSeries,
    device_pixel_ratio: f64,
    query: &NativeMarkerQuery,
    range: Range<usize>,
    points: &mut Vec<NativeSeriesPixelPoint>,
) {
    let Some(access) = native_series_coordinate_access(layout, data_store, series) else {
        return;
    };
    let x_scale = &layout.scales[series.x_scale_index];
    let y_scale = &layout.scales[series.y_scale_index];
    let NativeMarkerQuery {
        rect,
        x_domain,
        y_domain,
        ..
    } = query;
    for index in range {
        // Reject block candidates before scale interpolation or reading Y.
        // Constant/quantized measurements often have no sample at a narrow
        // zoom anchor even when a coarse block's bounds overlap it.
        let x = series.x_column.value_at(index);
        if !x.is_finite() || (!x_scale.scale.clamp && (x < x_domain[0] || x > x_domain[1])) {
            continue;
        }
        let y = series.y_column.value_at(index);
        if !y.is_finite() || (!y_scale.scale.clamp && (y < y_domain[0] || y > y_domain[1])) {
            continue;
        }
        let Some(candidate) = native_series_coordinate_from_values(&access, x, y) else {
            continue;
        };
        if !rect_contains_point(*rect, candidate.canvas_x, candidate.canvas_y) {
            continue;
        }
        points.push(NativeSeriesPixelPoint {
            source_index: index,
            pixel: [
                (candidate.canvas_x * device_pixel_ratio) as f32,
                (candidate.canvas_y * device_pixel_ratio) as f32,
            ],
        });
    }
}

pub(super) fn native_series_pixel_path(
    layout: &NativePreparedLayout,
    data_store: &DataStore,
    series: &NativePreparedSeries,
    device_pixel_ratio: f64,
) -> KvickResult<Vec<Option<NativeSeriesPixelPoint>>> {
    native_series_pixel_path_range(
        layout,
        data_store,
        series,
        device_pixel_ratio,
        0,
        series.length,
    )
}

pub(super) fn native_series_visible_pixel_path(
    layout: &NativePreparedLayout,
    data_store: &DataStore,
    series: &NativePreparedSeries,
    device_pixel_ratio: f64,
) -> KvickResult<Vec<Option<NativeSeriesPixelPoint>>> {
    let Some((start, end)) = native_series_visible_index_window(layout, data_store, series)? else {
        return native_series_pixel_path(layout, data_store, series, device_pixel_ratio);
    };
    native_series_pixel_path_range(layout, data_store, series, device_pixel_ratio, start, end)
}

pub(super) fn native_series_visible_index_window(
    layout: &NativePreparedLayout,
    data_store: &DataStore,
    series: &NativePreparedSeries,
) -> KvickResult<Option<(usize, usize)>> {
    let increasing = match series.x_direction {
        Some(1) => true,
        Some(-1) => false,
        _ => return Ok(None),
    };
    let Some(x_scale) = native_scale(layout, &series.pane_id, &series.x_axis_id) else {
        return Err(KvickError::message(format!(
            "Native prepared series {} is missing x scale {}",
            series.series_id, series.x_axis_id
        )));
    };
    let series_length = data_store
        .column_length(&series.y_field_id)
        .map(|length| series.length.min(length))
        .unwrap_or(series.length);
    let (visible_start, visible_end) = data_store.series_x_index_range(
        &series.x_field_id,
        series_length,
        x_scale.domain,
        increasing,
    )?;
    let start = visible_start.saturating_sub(1);
    let end = (visible_end + 1).min(series_length);
    Ok(Some((start, end)))
}

pub(super) fn native_series_pixel_path_range(
    layout: &NativePreparedLayout,
    data_store: &DataStore,
    series: &NativePreparedSeries,
    device_pixel_ratio: f64,
    start: usize,
    end: usize,
) -> KvickResult<Vec<Option<NativeSeriesPixelPoint>>> {
    if !layout
        .panes
        .iter()
        .any(|pane| pane.pane_id == series.pane_id)
    {
        return Err(KvickError::message(format!(
            "Native prepared series {} references missing pane {}",
            series.series_id, series.pane_id
        )));
    }

    let start = start.min(series.length);
    let end = end.min(series.length);
    let mut points = Vec::with_capacity(end.saturating_sub(start));
    for index in start..end {
        let Some(candidate) = native_series_coordinate(layout, data_store, series, index) else {
            points.push(None);
            continue;
        };
        points.push(Some(NativeSeriesPixelPoint {
            source_index: 0,
            pixel: [
                (candidate.canvas_x * device_pixel_ratio) as f32,
                (candidate.canvas_y * device_pixel_ratio) as f32,
            ],
        }));
    }
    Ok(points)
}

pub(super) fn native_add_clipped_line_path_pixels(
    line_segments: &mut Vec<LineSegmentInstance>,
    points: &[Option<NativeSeriesPixelPoint>],
    clip_rect: [f32; 4],
    width: f32,
    color: Color,
    join: LineJoin,
) {
    if points.len() < 2 {
        return;
    }

    for index in 0..points.len() - 1 {
        let (Some(start_point), Some(end_point)) = (points[index], points[index + 1]) else {
            continue;
        };
        let Some(clipped) =
            native_clip_line_segment_to_rect(start_point.pixel, end_point.pixel, clip_rect)
        else {
            continue;
        };

        let start = clipped.start;
        let end = clipped.end;
        let previous = if clipped.start_t <= f32::EPSILON {
            points
                .get(index.wrapping_sub(1))
                .copied()
                .flatten()
                .map(|point| point.pixel)
                .unwrap_or(start)
        } else {
            start
        };
        let next = if clipped.end_t >= 1.0 - f32::EPSILON {
            points
                .get(index + 2)
                .copied()
                .flatten()
                .map(|point| point.pixel)
                .unwrap_or(end)
        } else {
            end
        };
        native_add_line_segment_pixels(
            line_segments,
            previous,
            start,
            end,
            next,
            width,
            color,
            [
                if index == 0 || clipped.start_t > f32::EPSILON {
                    1.0
                } else {
                    0.0
                },
                1.0,
            ],
            join,
        );
    }
}

pub(super) fn native_add_styled_clipped_line_path_pixels(
    line_segments: &mut Vec<LineSegmentInstance>,
    points: &[Option<NativeSeriesPixelPoint>],
    clip_rect: [f32; 4],
    width: f32,
    color: Color,
    dash: StrokeDash,
    join: LineJoin,
) {
    if dash == StrokeDash::Solid {
        native_add_clipped_line_path_pixels(line_segments, points, clip_rect, width, color, join);
        return;
    }
    let pattern = native_stroke_dash_pattern(dash, width);
    let mut dash_state = NativeDashState::new(&pattern);
    for pair in points.windows(2) {
        let [Some(start), Some(end)] = pair else {
            dash_state = NativeDashState::new(&pattern);
            continue;
        };
        let dx = end.pixel[0] - start.pixel[0];
        let dy = end.pixel[1] - start.pixel[1];
        let segment_length = (dx * dx + dy * dy).sqrt();
        if segment_length <= f32::EPSILON {
            continue;
        }
        let Some(clipped) = native_clip_line_segment_to_rect(start.pixel, end.pixel, clip_rect)
        else {
            dash_state.advance(segment_length, &pattern);
            continue;
        };
        dash_state.advance(segment_length * clipped.start_t, &pattern);
        native_add_dashed_line_segment_pixels(
            line_segments,
            clipped.start,
            clipped.end,
            width,
            color,
            &pattern,
            &mut dash_state,
        );
        dash_state.advance(segment_length * (1.0 - clipped.end_t), &pattern);
    }
}

fn native_stroke_dash_pattern(dash: StrokeDash, width: f32) -> Vec<f32> {
    let unit = width.max(1.0);
    match dash {
        StrokeDash::Solid => Vec::new(),
        StrokeDash::Dot => vec![unit, unit * 2.0],
        StrokeDash::Dash => vec![unit * 4.0, unit * 3.0],
        StrokeDash::LongDash => vec![unit * 8.0, unit * 4.0],
        StrokeDash::DashDot => vec![unit * 4.0, unit * 2.5, unit, unit * 2.5],
        StrokeDash::LongDashDot => vec![unit * 8.0, unit * 3.0, unit, unit * 3.0],
    }
}

fn native_add_dashed_line_segment_pixels(
    line_segments: &mut Vec<LineSegmentInstance>,
    start: [f32; 2],
    end: [f32; 2],
    width: f32,
    color: Color,
    pattern: &[f32],
    dash_state: &mut NativeDashState,
) {
    let dx = end[0] - start[0];
    let dy = end[1] - start[1];
    let length = (dx * dx + dy * dy).sqrt();
    if !length.is_finite() || length <= f32::EPSILON || pattern.is_empty() {
        return;
    }
    let length = f64::from(length);
    let mut distance = 0.0;
    while distance < length {
        let available = length - distance;
        let completes_dash = dash_state.remaining <= available;
        let next_distance = if completes_dash {
            (distance + dash_state.remaining).min(length)
        } else {
            length
        };
        if dash_state.pattern_index.is_multiple_of(2) && next_distance > distance {
            let from = (distance / length) as f32;
            let to = (next_distance / length) as f32;
            let dash_start = [start[0] + dx * from, start[1] + dy * from];
            let dash_end = [start[0] + dx * to, start[1] + dy * to];
            native_add_line_segment_pixels(
                line_segments,
                dash_start,
                dash_start,
                dash_end,
                dash_end,
                width,
                color,
                [1.0, 1.0],
                LineJoin::Round,
            );
        }
        // Advance the phase explicitly when consuming a dash. Subtracting rounded
        // coordinates can leave a remainder smaller than the cursor's ULP and
        // make the next iteration repeat forever.
        if completes_dash {
            dash_state.pattern_index = (dash_state.pattern_index + 1) % pattern.len();
            dash_state.remaining = f64::from(pattern[dash_state.pattern_index]);
        } else {
            dash_state.remaining -= available;
        }
        distance = next_distance;
    }
}

struct NativeDashState {
    pattern_index: usize,
    remaining: f64,
}

impl NativeDashState {
    fn new(pattern: &[f32]) -> Self {
        Self {
            pattern_index: 0,
            remaining: f64::from(pattern.first().copied().unwrap_or(0.0)),
        }
    }

    fn advance(&mut self, distance: f32, pattern: &[f32]) {
        if !distance.is_finite() || distance <= 0.0 || pattern.is_empty() {
            return;
        }
        // Clipped, off-screen paths may span billions of pixels. Whole cycles
        // preserve phase and must not be consumed one dash at a time.
        let cycle: f64 = pattern.iter().map(|value| f64::from(*value)).sum();
        if !cycle.is_finite() || cycle <= 0.0 {
            return;
        }
        let mut distance = f64::from(distance) % cycle;
        while distance > 0.0 {
            if self.remaining <= distance {
                distance -= self.remaining;
                self.pattern_index = (self.pattern_index + 1) % pattern.len();
                self.remaining = f64::from(pattern[self.pattern_index]);
            } else {
                self.remaining -= distance;
                break;
            }
        }
    }
}

#[expect(dead_code, reason = "Retained compact-line geometry path")]
pub(super) fn native_add_compact_line_path_pixels(
    line_segments: &mut Vec<CompactLineSegmentInstance>,
    points: &[Option<NativeSeriesPixelPoint>],
    clip_rect: [f32; 4],
    width: f32,
    color: Color,
) {
    if points.len() < 2 {
        return;
    }

    for pair in points.windows(2) {
        let [Some(start), Some(end)] = pair else {
            continue;
        };
        let Some(clipped) = native_clip_line_segment_to_rect(start.pixel, end.pixel, clip_rect)
        else {
            continue;
        };
        native_add_compact_line_segment_pixels(
            line_segments,
            clipped.start,
            clipped.end,
            width,
            color,
        );
    }
}

#[derive(Clone, Copy, Debug)]
pub(super) struct NativeClippedLineSegment {
    pub(super) start: [f32; 2],
    pub(super) end: [f32; 2],
    start_t: f32,
    end_t: f32,
}

pub(super) fn native_clip_line_segment_to_rect(
    start: [f32; 2],
    end: [f32; 2],
    rect: [f32; 4],
) -> Option<NativeClippedLineSegment> {
    let [left, top, width, height] = rect;
    if width <= f32::EPSILON || height <= f32::EPSILON {
        return None;
    }
    let right = left + width;
    let bottom = top + height;
    let dx = end[0] - start[0];
    let dy = end[1] - start[1];
    if dx * dx + dy * dy <= f32::EPSILON {
        return None;
    }

    let mut start_t: f32 = 0.0;
    let mut end_t: f32 = 1.0;
    for (p, q) in [
        (-dx, start[0] - left),
        (dx, right - start[0]),
        (-dy, start[1] - top),
        (dy, bottom - start[1]),
    ] {
        if p.abs() <= f32::EPSILON {
            if q < 0.0 {
                return None;
            }
            continue;
        }
        let t = q / p;
        if p < 0.0 {
            if t > end_t {
                return None;
            }
            start_t = start_t.max(t);
        } else {
            if t < start_t {
                return None;
            }
            end_t = end_t.min(t);
        }
    }

    if start_t > end_t {
        return None;
    }
    let clipped_start = [start[0] + dx * start_t, start[1] + dy * start_t];
    let clipped_end = [start[0] + dx * end_t, start[1] + dy * end_t];
    Some(NativeClippedLineSegment {
        start: clipped_start,
        end: clipped_end,
        start_t,
        end_t,
    })
}

// The arguments map directly to the GPU line-segment instance fields.
#[allow(clippy::too_many_arguments)]
pub(super) fn native_add_line_segment_pixels(
    line_segments: &mut Vec<LineSegmentInstance>,
    previous: [f32; 2],
    start: [f32; 2],
    end: [f32; 2],
    next: [f32; 2],
    width: f32,
    color: Color,
    caps: [f32; 2],
    join: LineJoin,
) {
    let dx = end[0] - start[0];
    let dy = end[1] - start[1];
    if dx * dx + dy * dy <= f32::EPSILON {
        return;
    }
    line_segments.push(LineSegmentInstance {
        previous,
        start,
        end,
        next,
        color,
        width,
        antialias: native_line_antialias_for_width(width),
        caps,
        join: [native_line_join_code(join), 2.0],
    });
}

pub(super) fn native_line_join_code(join: LineJoin) -> f32 {
    match join {
        LineJoin::Miter => 0.0,
        LineJoin::Round => 1.0,
        LineJoin::Bevel => 2.0,
    }
}

pub(super) fn native_add_compact_line_segment_pixels(
    line_segments: &mut Vec<CompactLineSegmentInstance>,
    start: [f32; 2],
    end: [f32; 2],
    width: f32,
    color: Color,
) {
    let dx = end[0] - start[0];
    let dy = end[1] - start[1];
    if dx * dx + dy * dy <= f32::EPSILON {
        return;
    }
    line_segments.push(CompactLineSegmentInstance {
        start,
        end,
        color,
        width,
        antialias: native_line_antialias_for_width(width),
    });
}

/// Points may have a color, an opacity and a radius of their own.
fn native_add_scatter_markers(
    marker_instances: &mut Vec<MarkerInstance>,
    metrics: RenderMetrics,
    points: &[NativeSeriesPixelPoint],
    styles: &[NativePointStyle],
    look: MarkerInstance,
) {
    let MarkerInstance {
        radius,
        color,
        stroke_color,
        ..
    } = look;
    for point in points {
        let center = point.pixel;
        let style = styles.get(point.source_index);
        let opacity = style.and_then(|s| s.opacity).unwrap_or(1.0);
        let mut paint = style.and_then(|s| s.color).unwrap_or(color);
        if style.is_some_and(|s| s.color.is_some()) {
            paint[3] *= color[3];
        }
        paint[3] *= opacity;
        let mut outline = stroke_color;
        outline[3] *= opacity;
        // radius is already in device pixels, while explicit styles use logical pixels.
        let radius = style
            .and_then(|s| s.radius)
            .map(|r| r * metrics.device_pixel_ratio)
            .unwrap_or(radius);
        marker_instances.push(MarkerInstance {
            center: native_pixel_to_clip(center, metrics),
            radius,
            color: paint,
            stroke_color: outline,
            ..look
        });
    }
}

pub(super) fn native_marker_shape_code(shape: MarkerShape) -> f32 {
    match shape {
        MarkerShape::Circle => 0.0,
        MarkerShape::Square => 1.0,
        MarkerShape::Diamond => 2.0,
    }
}

// The arguments are the shared inputs for one mark-specific scene-construction pass.
#[allow(clippy::too_many_arguments)]
pub(super) fn native_add_area_fills(
    fills: &mut Vec<FillInstance>,
    metrics: RenderMetrics,
    series: &NativePreparedSeries,
    points: &[Option<NativeAreaPixelPoint>],
    clip_rect: [f32; 4],
    color: Color,
) {
    let fade = series.area_gradient.unwrap_or([1.0; 2]);
    // Two areas of a stack share an edge. If each covered only a part of its pixels, the background
    // would show between them.
    let edge = match series.curve {
        LineCurve::Linear | LineCurve::Smooth if !series.stacked => FillInstance::SOFT,
        _ => 0.0,
    };
    let mut push = |from: [f32; 3], to: [f32; 3]| {
        native_add_fill(fills, metrics, from, to, clip_rect, color, fade, edge);
    };
    for pair in points.windows(2) {
        let [Some(start), Some(end)] = pair else {
            continue;
        };
        let [from, to] =
            [start, end].map(|point| [point.top.pixel[0], point.top.pixel[1], point.bottom[1]]);
        match series.curve {
            LineCurve::StepAfter => push(from, [to[0], from[1], from[2]]),
            LineCurve::StepBefore => push([from[0], to[1], to[2]], to),
            LineCurve::Linear | LineCurve::Smooth => {
                let [before, after] = [from[2] - from[1], to[2] - to[1]];
                if before * after < 0.0 {
                    // Two crossing edges leave a triangle on each side.
                    let at = before / (before - after);
                    let mix = |index: usize| from[index] + (to[index] - from[index]) * at;
                    let crossing = [mix(0), mix(1), mix(1)];
                    push(from, crossing);
                    push(crossing, to);
                } else {
                    push(from, to);
                }
            }
        }
    }
}

/// Fills between two upright sides, each given as its x, its upper and its lower end in pixels.
/// The scissor of the plot cuts off what reaches out of it.
#[inline]
#[allow(clippy::too_many_arguments)]
fn native_add_fill(
    fills: &mut Vec<FillInstance>,
    metrics: RenderMetrics,
    [x0, upper0, lower0]: [f32; 3],
    [x1, upper1, lower1]: [f32; 3],
    clip_rect: [f32; 4],
    color: Color,
    fade: [f32; 2],
    edge: f32,
) {
    let [left, top, width, height] = clip_rect;
    let visible = x0 != x1
        && x0.min(x1) <= left + width
        && x0.max(x1) >= left
        && upper0.min(lower0).min(upper1).min(lower1) <= top + height
        && upper0.max(lower0).max(upper1).max(lower1) >= top;
    if !visible {
        return;
    }
    let x = |pixel: f32| pixel / metrics.width as f32 * 2.0 - 1.0;
    let y = |pixel: f32| 1.0 - pixel / metrics.height as f32 * 2.0;
    fills.push(FillInstance {
        sides: [x(x0), x(x1)],
        ends: [y(upper0), y(lower0), y(upper1), y(lower1)],
        color,
        fade,
        edge,
    });
}

/// Fills a rectangle, as far as it lies within the plot.
pub(super) fn native_add_fill_rect(
    fills: &mut Vec<FillInstance>,
    metrics: RenderMetrics,
    [x0, y0]: [f32; 2],
    [x1, y1]: [f32; 2],
    clip_rect: [f32; 4],
    color: Color,
) {
    let [left, top, width, height] = clip_rect;
    let [x0, x1] = [x0.min(x1).max(left), x0.max(x1).min(left + width)];
    let [y0, y1] = [y0.min(y1).max(top), y0.max(y1).min(top + height)];
    if x1 - x0 > f32::EPSILON && y1 - y0 > f32::EPSILON {
        native_add_fill(
            fills,
            metrics,
            [x0, y0, y1],
            [x1, y0, y1],
            clip_rect,
            color,
            [1.0; 2],
            0.0,
        );
    }
}

/// Fills a rectangle with round corners, or a cell. The radius is in device pixels.
pub(super) fn native_add_shaped_rect(
    fills: &mut Vec<FillInstance>,
    metrics: RenderMetrics,
    [x0, y0]: [f32; 2],
    [x1, y1]: [f32; 2],
    clip_rect: [f32; 4],
    color: Color,
    edge: f32,
) {
    // Corners outside of the plot stay there, wherever between them the rest of it is.
    const BEYOND: f32 = 64.0;
    let [left, top, width, height] = clip_rect;
    let [x0, x1] = [
        x0.min(x1).max(left - BEYOND - edge.max(0.0)),
        x0.max(x1).min(left + width + BEYOND + edge.max(0.0)),
    ];
    let [y0, y1] = [
        y0.min(y1).max(top - BEYOND - edge.max(0.0)),
        y0.max(y1).min(top + height + BEYOND + edge.max(0.0)),
    ];
    if x1 - x0 > f32::EPSILON && y1 - y0 > f32::EPSILON {
        native_add_fill(
            fills,
            metrics,
            [x0, y0, y1],
            [x1, y0, y1],
            clip_rect,
            color,
            [1.0; 2],
            edge,
        );
    }
}

pub(super) fn native_series_baseline_value(
    data_store: &DataStore,
    series: &NativePreparedSeries,
    index: usize,
) -> f64 {
    series
        .baseline_field
        .as_deref()
        .and_then(|field| data_store.column_value_at(field, index))
        .unwrap_or(series.baseline)
}

/// Where the lower edge of an area lies.
struct NativeBaseline<'a> {
    scale: &'a NativePreparedScale,
    /// One value for each sample, or the same position for all of them.
    values: Result<NearbyValues<'a>, f64>,
}

impl<'a> NativeBaseline<'a> {
    fn new(
        data_store: &'a DataStore,
        series: &NativePreparedSeries,
        scale: &'a NativePreparedScale,
    ) -> Self {
        let column = series
            .baseline_field
            .as_ref()
            .and_then(|field| data_store.columns.get(field));
        Self {
            scale,
            values: column
                .map(NearbyValues::new)
                .ok_or_else(|| native_edge_position(series.baseline, scale)),
        }
    }

    #[inline]
    fn position(&self, index: usize) -> Option<f64> {
        let position = match &self.values {
            Ok(values) => {
                let value = values.at(index);
                if !value.is_finite() {
                    return None;
                }
                native_edge_position(value, self.scale)
            }
            Err(position) => *position,
        };
        position.is_finite().then_some(position)
    }
}

// The arguments are the shared inputs for one mark-specific scene-construction pass.
#[allow(clippy::too_many_arguments)]
pub(super) fn native_add_bars(
    solid_vertices: &mut Vec<SolidVertex>,
    fills: &mut Vec<FillInstance>,
    metrics: RenderMetrics,
    layout: &NativePreparedLayout,
    data_store: &DataStore,
    series: &NativePreparedSeries,
    clip_rect: [f32; 4],
    device_pixel_ratio: f64,
    color: Color,
    stroke: Option<(f32, Color)>,
) -> KvickResult<()> {
    let Some(y_scale) = native_scale(layout, &series.pane_id, &series.y_axis_id) else {
        return Err(KvickError::message(format!(
            "Native prepared series {} is missing y scale {}",
            series.series_id, series.y_axis_id
        )));
    };
    let width = match series.bar_width {
        Some(width) => width * device_pixel_ratio as f32,
        None => native_automatic_bar_width(series.x_step.map(|step| {
            let positions = scale::ScalePositions::new(&layout.scales[series.x_scale_index]);
            positions.distance(step) * device_pixel_ratio
        })),
    };
    let half_width = width * 0.5;
    let points = native_bar_pixels(layout, data_store, series, device_pixel_ratio, half_width)?;
    let edge = (native_edge_position(series.baseline, y_scale) * device_pixel_ratio) as f32;
    for point in points.iter().flatten() {
        let baseline = [point.pixel[0], edge];
        let left = point.pixel[0] - half_width;
        let right = point.pixel[0] + half_width;
        let top = point.pixel[1].min(baseline[1]);
        let bottom = point.pixel[1].max(baseline[1]);
        // A baseline-valued observation is an empty bar, including its outline.
        // Do not impose a pixel threshold: small nonzero bars remain visible.
        if top == bottom {
            continue;
        }
        let radius = series.corner_radius * device_pixel_ratio as f32;
        let radii = if point.pixel[1] < baseline[1] {
            [radius, radius, 0.0, 0.0]
        } else {
            [0.0, 0.0, radius, radius]
        };
        native_add_bar(
            solid_vertices,
            fills,
            metrics,
            [left, top, right, bottom],
            radii,
            clip_rect,
            color,
            stroke,
        );
    }
    Ok(())
}

/// The ends of the bars that a view shows, with less of them where many share a pixel.
fn native_bar_pixels(
    layout: &NativePreparedLayout,
    data_store: &DataStore,
    series: &NativePreparedSeries,
    device_pixel_ratio: f64,
    half_width: f32,
) -> KvickResult<Vec<Option<NativeSeriesPixelPoint>>> {
    // Below that, looking for the extremes takes as long as reading all samples.
    const EXACT: usize = 4;
    let pixels = |samples: &mut dyn Iterator<Item = Option<usize>>| {
        native_sample_pixels(layout, data_store, series, device_pixel_ratio, samples)
    };
    // A bar reaches into the view from outside of it.
    let reach = f64::from(half_width) / device_pixel_ratio + 1.0;
    if let Some(samples) =
        native_dense_samples(layout, data_store, series, device_pixel_ratio, EXACT, reach)?
    {
        return Ok(pixels(&mut samples.into_iter()));
    }
    let scale = &layout.scales[series.x_scale_index];
    let samples = match series.x_direction {
        Some(direction @ (1 | -1)) if !scale.scale.clamp => {
            let domain = native_domain_with_reach(scale, reach);
            let (start, end) = series.x_column.x_index_range(
                series.length.min(series.x_column.length()),
                domain[0],
                domain[1],
                direction > 0,
                true,
            );
            start..end
        }
        _ => 0..series.length,
    };
    Ok(native_reduce_pixel_columns(pixels(&mut samples.map(Some))))
}

/// Where the edge of a bar or an area lies. A log axis has no place for zero, so an edge there
/// lies far below the axis, where neither a pan nor a zoom out reaches it before the next frame.
pub(super) fn native_edge_position(value: f64, scale: &NativePreparedScale) -> f64 {
    if scale.scale.kind != NativeScaleType::Log || value > 0.0 || value.is_nan() {
        return interpolate_scale_position(value, scale);
    }
    let [start, end] = scale.domain.map(|v| interpolate_scale_position(v, scale));
    start - (end - start) * 16.0
}

pub(super) fn native_add_solid_rect_pixels(
    solid_vertices: &mut Vec<SolidVertex>,
    metrics: RenderMetrics,
    top_left: [f32; 2],
    bottom_right: [f32; 2],
    color: Color,
) {
    let [x0, y0] = top_left;
    let [x1, y1] = bottom_right;
    native_add_solid_triangle_pixels(solid_vertices, metrics, [x0, y0], [x0, y1], [x1, y0], color);
    native_add_solid_triangle_pixels(solid_vertices, metrics, [x1, y0], [x0, y1], [x1, y1], color);
}

pub(super) fn native_add_clipped_solid_rect_pixels(
    solid_vertices: &mut Vec<SolidVertex>,
    metrics: RenderMetrics,
    top_left: [f32; 2],
    bottom_right: [f32; 2],
    clip_rect: [f32; 4],
    color: Color,
) {
    let [clip_left, clip_top, clip_width, clip_height] = clip_rect;
    let clip_right = clip_left + clip_width;
    let clip_bottom = clip_top + clip_height;
    let left = top_left[0].min(bottom_right[0]).max(clip_left);
    let right = top_left[0].max(bottom_right[0]).min(clip_right);
    let top = top_left[1].min(bottom_right[1]).max(clip_top);
    let bottom = top_left[1].max(bottom_right[1]).min(clip_bottom);
    if right - left <= f32::EPSILON || bottom - top <= f32::EPSILON {
        return;
    }
    native_add_solid_rect_pixels(solid_vertices, metrics, [left, top], [right, bottom], color);
}

/// The part of the step between two bars that a bar without a width takes.
pub(super) const NATIVE_BAR_SHARE: f64 = 0.72;

pub(super) fn native_automatic_bar_width(step: Option<f64>) -> f32 {
    step.map_or(18.0, |step| (step * NATIVE_BAR_SHARE).max(1.0) as f32)
}

pub(super) fn native_smallest_step(xs: impl Iterator<Item = f64>) -> Option<f64> {
    let mut xs: Vec<f64> = xs.collect();
    xs.sort_by(|a, b| a.total_cmp(b));
    xs.windows(2)
        .map(|pair| pair[1] - pair[0])
        .filter(|step| *step > f64::from(f32::EPSILON))
        .reduce(f64::min)
}

pub(super) fn native_series_stroke_color(
    theme: &ThemeSpec,
    series: &NativePreparedSeries,
    series_index: usize,
    fallback_alpha: f32,
) -> Color {
    native_series_channel_color(
        theme,
        series,
        series_index,
        series.stroke_color,
        series.stroke_opacity.unwrap_or(fallback_alpha),
    )
}

pub(super) fn native_series_fill_color(
    theme: &ThemeSpec,
    series: &NativePreparedSeries,
    series_index: usize,
    fallback_alpha: f32,
) -> Color {
    native_series_channel_color(
        theme,
        series,
        series_index,
        series.fill_color,
        series.fill_opacity.unwrap_or(fallback_alpha),
    )
}

pub(super) fn native_series_channel_color(
    theme: &ThemeSpec,
    series: &NativePreparedSeries,
    series_index: usize,
    resolved: Option<Color>,
    fallback_alpha: f32,
) -> Color {
    let color = resolved.unwrap_or_else(|| {
        let mut color = theme.palette_color(series_index);
        color[3] = (color[3] * series.opacity.unwrap_or(1.0) * fallback_alpha).clamp(0.0, 1.0);
        color
    });
    let Some(override_color) = series.color_override else {
        return color;
    };
    if series_index >= PALETTE_CAPACITY {
        return color;
    }
    let alpha_multiplier = if override_color[3] > 0.0 {
        color[3] / override_color[3]
    } else {
        1.0
    };
    [-(series_index as f32) - 1.0, alpha_multiplier, -1.0, 0.0]
}

pub(super) fn native_emphasis_color(mut color: Color, alpha_multiplier: f32) -> Color {
    if color[0] < 0.0 && color[2] < 0.0 {
        color[1] = (color[1] * alpha_multiplier).clamp(0.0, 1.0);
    } else {
        color[3] = (color[3] * alpha_multiplier).clamp(0.0, 1.0);
    }
    color
}

pub(super) fn native_line_antialias_for_width(width: f32) -> f32 {
    (width * 0.25).clamp(0.5, 1.0)
}

pub(super) fn native_scene_plot_area(
    layout: &NativePreparedLayout,
    metrics: RenderMetrics,
) -> [u32; 4] {
    let device_pixel_ratio = f64::from(metrics.device_pixel_ratio);
    let mut left = f64::INFINITY;
    let mut top = f64::INFINITY;
    let mut right = f64::NEG_INFINITY;
    let mut bottom = f64::NEG_INFINITY;
    for pane in &layout.panes {
        let [x, y, width, height] = pane.rect;
        left = left.min(x * device_pixel_ratio);
        top = top.min(y * device_pixel_ratio);
        right = right.max((x + width) * device_pixel_ratio);
        bottom = bottom.max((y + height) * device_pixel_ratio);
    }
    if !left.is_finite() || !top.is_finite() || !right.is_finite() || !bottom.is_finite() {
        return [0, 0, metrics.width.max(1), metrics.height.max(1)];
    }

    let x = left.floor().max(0.0).min(metrics.width as f64) as u32;
    let y = top.floor().max(0.0).min(metrics.height as f64) as u32;
    let right = right.ceil().max(0.0).min(metrics.width as f64) as u32;
    let bottom = bottom.ceil().max(0.0).min(metrics.height as f64) as u32;
    [
        x,
        y,
        right.saturating_sub(x).max(1),
        bottom.saturating_sub(y).max(1),
    ]
}

pub(super) fn native_device_rect(rect: [f64; 4], device_pixel_ratio: f32) -> [f32; 4] {
    let scale = f64::from(device_pixel_ratio);
    [
        (rect[0] * scale) as f32,
        (rect[1] * scale) as f32,
        (rect[2] * scale) as f32,
        (rect[3] * scale) as f32,
    ]
}

pub(super) fn native_pixel_to_clip(pixel: [f32; 2], metrics: RenderMetrics) -> [f32; 2] {
    [
        pixel[0] / metrics.width as f32 * 2.0 - 1.0,
        1.0 - pixel[1] / metrics.height as f32 * 2.0,
    ]
}

pub(super) fn native_snap_stroke_center(value: f32, width: f32) -> f32 {
    let rounded_width = width.round() as i32;
    if rounded_width % 2 == 0 {
        value.round()
    } else {
        value.round() + 0.5
    }
}

/// The grid, the axes and the series that have to be drawn anew for this view of a resident scene.
pub(super) fn native_live_scene(
    layout: &NativePreparedLayout,
    data_store: &DataStore,
    metrics: RenderMetrics,
    emphasis: Option<&SeriesEmphasis>,
) -> KvickResult<PreparedScene> {
    let mut builder = NativeSceneBuilder::for_live_series(layout, metrics);
    while !builder.step(layout, data_store)? {}
    builder.scene.set_emphasis(emphasis);
    Ok(builder.scene)
}

/// Line previews only need fresh grid/axis geometry; the data buffers stay resident.
pub(super) fn native_refresh_preview_overlays(
    layout: &NativePreparedLayout,
    metrics: RenderMetrics,
    emphasis: Option<&SeriesEmphasis>,
    scene: &mut PreparedScene,
) {
    // Like prepared scenes, dim nothing while the highlighted series is not shown.
    let emphasis = emphasis.filter(|emphasis| {
        let mut series = layout.series.iter();
        series.any(|series| series.series_id == emphasis.series_id)
    });
    scene.heatmaps.clear();
    // Match the builder's pane-major order even when input series interleave
    // panes. Atlas lane indices refer to that original prepared order.
    for pane in layout.panes.iter() {
        for series in layout
            .series
            .iter()
            .filter(|series| series.pane_id == pane.pane_id)
        {
            if let Some(mut strip) = super::native_heatmap::scene(layout, pane, series, metrics) {
                strip.dim = emphasis.map_or(1.0, |emphasis| emphasis.factor(&series.series_id));
                scene.heatmaps.push(strip);
            }
        }
    }
    scene.solid_vertices.clear();
    scene.fills.clear();
    scene.axis_ranges.clear();
    for group in &mut scene.draw_groups {
        let Some(pane) = layout
            .panes
            .iter()
            .find(|pane| pane.pane_id == group.pane_id)
        else {
            continue;
        };
        group.scissor = native_pane_scissor(pane, metrics);
        let start = scene.solid_vertices.len();
        if !group.grid_solid.is_empty() {
            native_add_pane_grid_overlay(
                layout,
                pane,
                metrics,
                &layout.theme,
                &mut scene.solid_vertices,
            );
        }
        group.grid_solid = start..scene.solid_vertices.len();
        let start = scene.solid_vertices.len();
        if !group.overlay_solid.is_empty() {
            native_add_pane_axis_overlay(
                layout,
                pane,
                metrics,
                &layout.theme,
                &mut scene.solid_vertices,
                &mut scene.axis_ranges,
            );
        }
        group.overlay_solid = start..scene.solid_vertices.len();
        let end = scene.solid_vertices.len();
        group.data_solid = end..end;
        group.fill = 0..0;
    }
}

// Six vertices regardless of radius. Curved-edge coverage is evaluated by the solid shader.
/// Draws a bar. Only round corners and outlines need more than a filled rectangle.
#[allow(clippy::too_many_arguments)]
pub(super) fn native_add_bar(
    solids: &mut Vec<SolidVertex>,
    fills: &mut Vec<FillInstance>,
    metrics: RenderMetrics,
    rect: [f32; 4],
    radii: [f32; 4],
    clip: [f32; 4],
    color: Color,
    stroke: Option<(f32, Color)>,
) {
    let [left, top, right, bottom] = rect;
    let half = [(right - left) * 0.5, (bottom - top) * 0.5];
    if half[0] <= 0.0 || half[1] <= 0.0 {
        return;
    }
    // An outline in the color of the bar does not show.
    let stroke = stroke.filter(|(width, paint)| *width > 0.0 && *paint != color);
    // Nobody sees a corner that is rounded by less than a pixel.
    let square = half[0].min(half[1]) <= 1.0 || radii.iter().all(|radius| *radius <= 0.0);
    // Where an outline leaves nothing of a bar, the whole bar has its color.
    let fill = match stroke {
        None => Some(color),
        Some((width, paint)) => (width >= half[0].min(half[1])).then_some(paint),
    };
    if square && let Some(fill) = fill {
        native_add_fill_rect(fills, metrics, [left, top], [right, bottom], clip, fill);
        return;
    }
    let start = solids.len();
    native_add_clipped_solid_rect_pixels(
        solids,
        metrics,
        [left, top],
        [right, bottom],
        clip,
        color,
    );
    let (width, paint) = stroke.unwrap_or((0.0, [0.0; 4]));
    for vertex in &mut solids[start..] {
        vertex.rect = [(left + right) * 0.5, (top + bottom) * 0.5, half[0], half[1]];
        vertex.radii = radii.map(|r| r.max(0.0).min(half[0]).min(half[1]));
        vertex.stroke = paint;
        vertex.stroke_width = width.max(0.0);
    }
}

#[cfg(test)]
mod dash_progress_tests {
    use super::*;

    #[test]
    fn fractional_dash_tail_always_advances() {
        let pattern = [4.0, 3.0];
        let mut state = NativeDashState {
            pattern_index: 0,
            remaining: f64::from(0.2_f32),
        };
        let mut segments = Vec::new();
        // The old f32 subtraction stalls at pixel 7.1999998 with a remaining
        // 0.000000238 dash: adding it rounds back to the same cursor position.
        native_add_dashed_line_segment_pixels(
            &mut segments,
            [0.0, 0.0],
            [100.0, 0.0],
            1.0,
            [1.0, 0.0, 0.0, 1.0],
            &pattern,
            &mut state,
        );
        assert_eq!(segments.len(), 15);
        assert_eq!(state.pattern_index, 1);
        assert!((state.remaining - 1.2).abs() < 1e-6);
    }

    #[test]
    fn clipped_dash_distance_skips_whole_cycles_without_losing_phase() {
        let pattern = [4.0, 3.0];
        let mut large = NativeDashState {
            pattern_index: 0,
            remaining: 0.2,
        };
        let mut equivalent = NativeDashState {
            pattern_index: 0,
            remaining: 0.2,
        };
        large.advance(1_000_000_000.0, &pattern);
        equivalent.advance((1_000_000_000_f64 % 7.0) as f32, &pattern);
        assert_eq!(large.pattern_index, equivalent.pattern_index);
        assert!((large.remaining - equivalent.remaining).abs() < 1e-10);
        let previous = large.remaining;
        large.advance(f32::INFINITY, &pattern);
        assert_eq!(large.remaining, previous);
    }
}
