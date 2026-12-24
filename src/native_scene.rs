//! GPU-ready scene construction, mark geometry, and clipping.

use super::*;

pub(super) fn native_empty_prepared_scene(metrics: RenderMetrics) -> PreparedScene {
    PreparedScene {
        heatmaps: Vec::new(),
        palette: PaletteUniforms {
            colors: [[0.0; 4]; PALETTE_CAPACITY],
        },
        solid_vertices: Vec::new(),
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
        raw_points: 0,
        line_uniforms: LineUniforms {
            viewport: [metrics.width as f32, metrics.height as f32],
            scale: [1.0, 1.0],
            translate: [0.0, 0.0],
            _padding: [0.0, 0.0],
        },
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
        .map_err(|_| {
            KvickError::message(format!(
                "Not enough memory to draw more than {} scatter points",
                markers.len()
            ))
        })
}

/// Scene refinement advances by one series or a bounded scatter chunk so the
/// worker can service input between steps. The visible GPU scene remains resident until completion.
pub(super) struct NativeSceneBuilder {
    pub(super) scene: PreparedScene,
    pub(super) metrics: RenderMetrics,
    pane_index: usize,
    series_index: usize,
    group: Option<SceneDrawGroup>,
    scatter: Option<NativeScatterBuild>,
    geometry_layout: NativePreparedLayout,
    pub(super) full_coverage: bool,
}

/// Keep half a viewport of real geometry on either side of line charts. Mapping
/// stays identical; the draw group's original scissor still clips the display.
/// This lets zoom-out and pan previews reveal data while refinement catches up.
fn native_geometry_layout(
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

/// Retain the complete data extent. Vertical-error reduction makes these
/// vertices valid at every time-axis zoom; the original pane scissor clips them.
fn native_full_geometry_layout(layout: &NativePreparedLayout) -> Option<NativePreparedLayout> {
    if layout.series.iter().any(|s| {
        !matches!(
            s.mark,
            MarkKind::Line
                | MarkKind::Area
                | MarkKind::Scatter
                | MarkKind::Heatmap
                | MarkKind::Interval
        ) || (s.mark == MarkKind::Heatmap
            && native_mark_series(layout, s).is_none_or(|data| data.grid.is_none()))
            || (s.mark == MarkKind::Area && s.area_gradient.is_some())
            || (matches!(s.mark, MarkKind::Line | MarkKind::Area)
                && !matches!(s.x_direction, Some(1) | Some(-1)))
            || (s.curve != LineCurve::Linear && s.mark != MarkKind::Area)
            || s.stroke_dash != StrokeDash::Solid
    }) {
        return None;
    }
    // Indexed interval panes refresh their small rectangle sets per view. Keep
    // mixed paint ordering on the conservative path within an individual pane.
    if layout.series.iter().any(|s| {
        s.mark == MarkKind::Interval
            && layout
                .series
                .iter()
                .any(|other| other.pane_id == s.pane_id && other.mark != MarkKind::Interval)
    }) {
        return None;
    }
    let mut geometry = layout.clone();
    for scale in &mut geometry.scales {
        if scale.scale.clamp
            || !matches!(
                scale.scale.kind,
                NativeScaleType::Linear | NativeScaleType::Time | NativeScaleType::Symlog
            )
        {
            return None;
        }
        let mut domain = scale.domain;
        for series in layout.series.iter().filter(|s| {
            s.pane_id == scale.pane_id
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
                domain[0] = domain[0].min(lo);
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
    layout
        .scales
        .iter()
        .filter(|axis| axis.dimension == "y")
        .all(|axis| {
            !layout.series.iter().any(|series| {
                series.pane_id == axis.pane_id
                    && series.y_axis_id == axis.axis_id
                    && matches!(series.mark, MarkKind::Line | MarkKind::Area)
            }) || native_axis_basis_preview(layout, basis, domains, &axis.pane_id, &axis.axis_id)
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
    fn half_ulp(value: f64) -> f64 {
        let value = value.abs() as f32;
        f64::from(value.next_up() - value) * 0.5
    }
    layout.scales.iter().all(|axis| {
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
        pixel_error.is_finite() && clip_error.is_finite() && pixel_error.max(clip_error) <= 0.125
    })
}

const RESIDENT_GEOMETRY_BUDGET_BYTES: usize = 240 * 1024 * 1024;

/// Bound full-source primitives before allocating them. Full area bounds include
/// every top/baseline point, so each interval emits at most one six-vertex quad.
fn native_full_series_geometry_bytes(series: &NativePreparedSeries) -> usize {
    let intervals = series.length.saturating_sub(1);
    let markers = if series.mark == MarkKind::Scatter || series.show_markers {
        series
            .length
            .saturating_mul(std::mem::size_of::<MarkerInstance>())
    } else {
        0
    };
    let geometry = match series.mark {
        MarkKind::Area => intervals
            .saturating_mul(6 * std::mem::size_of::<SolidVertex>())
            .saturating_add(if series.stroke_color.is_some() {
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
        MarkKind::Line => series.length.saturating_mul(8),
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
            a.series_id == b.series_id
                && a.pane_id == b.pane_id
                && a.mark == b.mark
                && a.x_axis_id == b.x_axis_id
                && a.y_axis_id == b.y_axis_id
                && a.x_field_id == b.x_field_id
                && a.y_field_id == b.y_field_id
                && a.length == b.length
                && a.x_revision == b.x_revision
                && a.y_revision == b.y_revision
                && native_scene_column_unchanged(&a.x_column, &b.x_column)
                && native_scene_column_unchanged(&a.y_column, &b.y_column)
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
        })
}

/// The resident geometry may belong to older domains and an older plot
/// rectangle: both are one affine map away from the new view. Source identity,
/// style and scale types must still match.
pub(super) fn native_full_scene_source_unchanged(
    previous: &NativePreparedLayout,
    next: &NativePreparedLayout,
) -> bool {
    if previous.scales.len() != next.scales.len()
        || previous.series.iter().any(|s| {
            !matches!(
                s.mark,
                MarkKind::Line
                    | MarkKind::Area
                    | MarkKind::Scatter
                    | MarkKind::Heatmap
                    | MarkKind::Interval
            ) || (s.mark == MarkKind::Heatmap
                && native_mark_series(previous, s).is_none_or(|data| data.grid.is_none()))
                || (s.curve != LineCurve::Linear && s.mark != MarkKind::Area)
                || s.stroke_dash != StrokeDash::Solid
                || (s.mark == MarkKind::Area && s.area_gradient.is_some())
        })
    {
        return false;
    }
    let mut transformed = previous.clone();
    for (before, after) in transformed.panes.iter_mut().zip(&next.panes) {
        before.rect = after.rect;
    }
    for (before, after) in transformed.scales.iter_mut().zip(&next.scales) {
        if before.scale.clamp
            || !matches!(
                before.scale.kind,
                NativeScaleType::Linear | NativeScaleType::Time | NativeScaleType::Symlog
            )
            || !before
                .domain
                .iter()
                .chain(&after.domain)
                .all(|v| v.is_finite())
            || before.domain[0] >= before.domain[1]
            || after.domain[0] >= after.domain[1]
        {
            return false;
        }
        before.domain = after.domain;
        before.range = after.range;
        before.orthogonal_range = after.orthogonal_range;
    }
    native_scene_layout_unchanged(&transformed, next)
}

impl NativeSceneBuilder {
    pub(super) fn new(layout: &NativePreparedLayout, metrics: RenderMetrics) -> Self {
        Self::with_full_coverage(layout, metrics, true)
    }

    pub(super) fn for_viewport(layout: &NativePreparedLayout, metrics: RenderMetrics) -> Self {
        Self::with_full_coverage(layout, metrics, false)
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
            let bytes = native_full_series_geometry_bytes(series);
            if series.mark == MarkKind::Area {
                largest_area_bytes = largest_area_bytes.max(bytes);
            } else {
                non_area_bytes = non_area_bytes.saturating_add(bytes);
            }
        }
        let source_geometry_bytes = non_area_bytes.max(largest_area_bytes);
        let full_geometry = if full && source_geometry_bytes <= RESIDENT_GEOMETRY_BUDGET_BYTES {
            native_full_geometry_layout(layout).filter(|geometry| {
                // Once a scatter view exceeds the original extent's f32 error
                // budget, keep native f64 sources and project indexed visible
                // pairs. Rebuilding every offscreen marker at each rebase would
                // turn deep zoom into repeated full-history scans and uploads.
                if !layout
                    .series
                    .iter()
                    .all(|series| series.mark == MarkKind::Scatter)
                {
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
        scene.layer_ranges = vec![
            LayerSceneRange {
                solid: 0..0,
                line: 0..0,
                compact_line: 0..0,
                marker: 0..0,
                marker_monotonic: false,
                marker_uniform: false,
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
            scatter: None,
            geometry_layout: full_geometry
                .unwrap_or_else(|| native_geometry_layout(layout, metrics)),
            full_coverage,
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
                let grid_start = scene.solid_vertices.len();
                native_add_pane_grid_overlay(
                    layout,
                    pane,
                    self.metrics,
                    &layout.theme,
                    &mut scene.solid_vertices,
                );
                let grid_solid = grid_start..scene.solid_vertices.len();
                let overlay_start = scene.solid_vertices.len();
                native_add_pane_axis_overlay(
                    layout,
                    pane,
                    self.metrics,
                    &layout.theme,
                    &mut scene.solid_vertices,
                    &mut scene.axis_ranges,
                );
                self.group = Some(SceneDrawGroup {
                    axes: None,
                    dynamic_data: layout
                        .series
                        .iter()
                        .any(|s| s.pane_id == pane.pane_id && s.mark == MarkKind::Interval),
                    multisample: layout
                        .series
                        .iter()
                        .any(|s| s.pane_id == pane.pane_id && s.mark.is_polar()),
                    pane_id: pane.pane_id.clone(),
                    scissor: native_pane_scissor(pane, self.metrics),
                    grid_solid,
                    overlay_solid: overlay_start..scene.solid_vertices.len(),
                    data_solid: scene.solid_vertices.len()..scene.solid_vertices.len(),
                    line: scene.line_segments.len()..scene.line_segments.len(),
                    compact_line: scene.compact_line_segments.len()
                        ..scene.compact_line_segments.len(),
                    line_draws: scene.line_draws.len()..scene.line_draws.len(),
                    marker: scene.marker_instances.len()..scene.marker_instances.len(),
                });
            }
            let independent_axes = layout
                .series
                .iter()
                .filter(|s| s.pane_id == pane.pane_id)
                .all(|s| matches!(s.mark, MarkKind::Line | MarkKind::Area | MarkKind::Scatter));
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
                        previous.line.end = scene.line_segments.len();
                        previous.compact_line.end = scene.compact_line_segments.len();
                        previous.line_draws.end = scene.line_draws.len();
                        previous.marker.end = scene.marker_instances.len();
                        let mut next = previous.clone();
                        next.grid_solid = 0..0;
                        next.data_solid = scene.solid_vertices.len()..scene.solid_vertices.len();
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
                    .saturating_add(native_full_series_geometry_bytes(series));
                if self.full_coverage && maximum_bytes > RESIDENT_GEOMETRY_BUDGET_BYTES {
                    *self = Self::with_full_coverage(layout, self.metrics, false);
                    return Ok(false);
                }
                if series.mark == MarkKind::Scatter && native_mark_series(layout, series).is_none()
                {
                    if self.scatter.is_none() {
                        let query = native_marker_query(
                            &self.geometry_layout,
                            data_store,
                            &self.geometry_layout.series[series_index],
                            f64::from(self.metrics.device_pixel_ratio),
                        )?;
                        self.scatter = Some(NativeScatterBuild {
                            query,
                            range_index: 0,
                            next: 0,
                            marker_start: scene.marker_instances.len(),
                        });
                    }
                    let scatter = self.scatter.as_mut().unwrap();
                    let mut remaining = NATIVE_SCATTER_BUILD_CHUNK;
                    let mut points = Vec::new();
                    while let Some(range) = scatter.query.ranges.get(scatter.range_index) {
                        let start = scatter.next.max(range.start);
                        let end = start.saturating_add(remaining).min(range.end);
                        native_marker_pixel_points_range(
                            &self.geometry_layout,
                            data_store,
                            &self.geometry_layout.series[series_index],
                            f64::from(self.metrics.device_pixel_ratio),
                            &scatter.query,
                            start..end,
                            &mut points,
                        );
                        remaining -= end - start;
                        scatter.next = end;
                        if end == range.end {
                            scatter.range_index += 1;
                            scatter.next = 0;
                        }
                        if remaining == 0 {
                            break;
                        }
                    }
                    native_reserve_markers(&mut scene.marker_instances, points.len())?;
                    native_add_scatter_markers(
                        &mut scene.marker_instances,
                        self.metrics,
                        &points,
                        &series.point_styles,
                        series.marker_radius * self.metrics.device_pixel_ratio,
                        native_marker_shape_code(series.marker_shape),
                        native_series_fill_color(&layout.theme, series, series_index, 1.0),
                        series.marker_stroke_color.unwrap_or([0.0; 4]),
                        series.marker_stroke_width * self.metrics.device_pixel_ratio,
                    );
                    if scatter.range_index == scatter.query.ranges.len() {
                        scene.layer_ranges[series_index] = LayerSceneRange {
                            solid: scene.solid_vertices.len()..scene.solid_vertices.len(),
                            line: scene.line_segments.len()..scene.line_segments.len(),
                            compact_line: scene.compact_line_segments.len()
                                ..scene.compact_line_segments.len(),
                            marker: scatter.marker_start..scene.marker_instances.len(),
                            marker_monotonic: matches!(series.x_direction, Some(1) | Some(-1)),
                            marker_uniform: series.point_styles.is_empty(),
                        };
                        self.scatter = None;
                        self.series_index += 1;
                    }
                    return Ok(false);
                }
                self.series_index += 1;
                if let Some(grid) =
                    native_mark_series(layout, series).and_then(|data| data.grid.as_ref())
                {
                    scene.heatmaps.push(super::native_heatmap::scene(
                        layout,
                        pane,
                        series,
                        grid.clone(),
                    ));
                } else {
                    // Interval screen widths and clipping belong to the live
                    // view, rather than the full-source affine line basis.
                    let draw_layout = if series.mark == MarkKind::Interval {
                        layout
                    } else {
                        &self.geometry_layout
                    };
                    native_append_series_scene(
                        draw_layout,
                        data_store,
                        self.metrics,
                        scene,
                        &draw_layout.panes[self.pane_index],
                        series_index,
                        self.group.as_ref().unwrap().line_draws.start,
                        self.full_coverage,
                    )?;
                }
                let geometry_bytes = native_scene_geometry_bytes(scene);
                if self.full_coverage && geometry_bytes > RESIDENT_GEOMETRY_BUDGET_BYTES {
                    // Abort before any GPU allocation; retry once with the
                    // conservative envelope-sized coverage budget.
                    *self = Self::with_full_coverage(layout, self.metrics, false);
                }
                return Ok(false);
            }
            let mut group = self.group.take().unwrap();
            group.data_solid.end = scene.solid_vertices.len();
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
) -> KvickResult<()> {
    let series = &layout.series[series_index];
    if let Some(grid) = native_mark_series(layout, series).and_then(|data| data.grid.as_ref()) {
        scene.heatmaps.push(super::native_heatmap::scene(
            layout,
            pane,
            series,
            grid.clone(),
        ));
        return Ok(());
    }
    let theme = &layout.theme;
    let device_pixel_ratio = f64::from(metrics.device_pixel_ratio);
    let PreparedScene {
        solid_vertices,
        line_segments,
        compact_line_segments,
        line_draws,
        resident_points,
        resident_styles,
        resident_lods,
        marker_instances,
        layer_ranges,
        ..
    } = scene;
    let solid_start = solid_vertices.len();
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
            line_segments,
            marker_instances,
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
                let path = if full_coverage {
                    NativeSeriesLinePath::Reduced(native_series_reduced_runs(
                        layout,
                        data_store,
                        series,
                        device_pixel_ratio,
                        0..series.length,
                    ))
                } else {
                    native_series_line_pixel_path(layout, data_store, series, device_pixel_ratio)?
                };
                let width = (f64::from(series.line_width) * device_pixel_ratio) as f32;
                let color = native_series_stroke_color(theme, series, series_index, 1.0);
                let clip_rect = native_device_rect(pane.rect, metrics.device_pixel_ratio);
                match path {
                    NativeSeriesLinePath::Exact(points) => {
                        let start = line_segments.len();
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
                    NativeSeriesLinePath::Reduced(runs) => {
                        let start = resident_points.len();
                        native_append_resident_runs(resident_points, &runs);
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
                            if full_coverage {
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
                if series.show_markers {
                    let points =
                        native_series_pixel_points(layout, data_store, series, device_pixel_ratio)?;
                    native_add_scatter_markers(
                        marker_instances,
                        metrics,
                        &points,
                        &series.point_styles,
                        (f64::from(series.marker_radius) * device_pixel_ratio) as f32,
                        native_marker_shape_code(series.marker_shape),
                        native_series_fill_color(theme, series, series_index, 1.0),
                        series.marker_stroke_color.unwrap_or([0.0, 0.0, 0.0, 0.0]),
                        (f64::from(series.marker_stroke_width) * device_pixel_ratio) as f32,
                    );
                }
            }
            MarkKind::Scatter => {
                let points =
                    native_series_pixel_points(layout, data_store, series, device_pixel_ratio)?;
                native_add_scatter_markers(
                    marker_instances,
                    metrics,
                    &points,
                    &series.point_styles,
                    (f64::from(series.marker_radius) * device_pixel_ratio) as f32,
                    native_marker_shape_code(series.marker_shape),
                    native_series_fill_color(theme, series, series_index, 1.0),
                    series.marker_stroke_color.unwrap_or([0.0, 0.0, 0.0, 0.0]),
                    (f64::from(series.marker_stroke_width) * device_pixel_ratio) as f32,
                );
            }
            MarkKind::Bar => {
                let points =
                    native_series_pixel_path(layout, data_store, series, device_pixel_ratio)?;
                native_add_bar_solids(
                    solid_vertices,
                    line_segments,
                    metrics,
                    layout,
                    series,
                    &points,
                    native_device_rect(pane.rect, metrics.device_pixel_ratio),
                    device_pixel_ratio,
                    native_series_fill_color(theme, series, series_index, 0.82),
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
                    )
                } else {
                    native_series_area_pixel_path(layout, data_store, series, device_pixel_ratio)?
                };
                let clip_rect = native_device_rect(pane.rect, metrics.device_pixel_ratio);
                native_add_area_solids(
                    solid_vertices,
                    metrics,
                    series,
                    &points,
                    clip_rect,
                    native_series_fill_color(theme, series, series_index, 0.28),
                );
                if let Some(color) = series.stroke_color {
                    let stroke_points = native_apply_line_curve(
                        points
                            .iter()
                            .map(|point| point.map(|point| point.top))
                            .collect(),
                        series.curve,
                    );
                    native_add_styled_clipped_line_path_pixels(
                        line_segments,
                        &stroke_points,
                        clip_rect,
                        (f64::from(series.line_width) * device_pixel_ratio) as f32,
                        color,
                        series.stroke_dash,
                        series.stroke_join,
                    );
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
        line: series_line_start..line_segments.len(),
        compact_line: series_compact_line_start..compact_line_segments.len(),
        marker: series_marker_start..marker_instances.len(),
        marker_monotonic: matches!(series.x_direction, Some(1) | Some(-1)),
        marker_uniform: series.point_styles.is_empty()
            && matches!(series.mark, MarkKind::Scatter | MarkKind::Line),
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
        let reduced: Vec<_> = runs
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
                max_x_scale,
                range: start..output.len() - 3,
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
    native_series_visible_pixel_path(layout, data_store, series, device_pixel_ratio)
        .map(|points| NativeSeriesLinePath::Exact(native_apply_line_curve(points, series.curve)))
}

pub(super) fn native_apply_line_curve(
    points: Vec<Option<NativeSeriesPixelPoint>>,
    curve: LineCurve,
) -> Vec<Option<NativeSeriesPixelPoint>> {
    if curve == LineCurve::Linear || points.len() < 2 {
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
        let runs =
            native_series_reduced_runs(layout, data_store, series, device_pixel_ratio, start..end);
        if runs.iter().map(Vec::len).sum::<usize>()
            <= x_pixel_span.saturating_mul(4).saturating_add(2)
        {
            return Ok(Some(runs));
        }
    }

    let Some(line_envelope) = series.line_envelope.as_ref() else {
        return Ok(Some(native_series_reduced_runs(
            layout,
            data_store,
            series,
            device_pixel_ratio,
            start..end,
        )));
    };

    let y_values = &series.y_column;
    let mut runs = vec![Vec::with_capacity(
        x_pixel_span.saturating_mul(4).saturating_add(2),
    )];
    if start < visible_start {
        native_push_reduced_line_index(
            &mut runs,
            layout,
            data_store,
            series,
            start,
            device_pixel_ratio,
        );
    }

    if visible_start < visible_end {
        let Some(first) = native_series_coordinate(layout, data_store, series, visible_start)
        else {
            return Ok(None);
        };
        let Some(last) = native_series_coordinate(layout, data_store, series, visible_end - 1)
        else {
            return Ok(None);
        };
        let mut column = native_device_pixel_column(first.canvas_x, device_pixel_ratio);
        let last_column = native_device_pixel_column(last.canvas_x, device_pixel_ratio);
        let step = if last_column >= column { 1 } else { -1 };

        loop {
            let left_canvas_x = column as f64 / device_pixel_ratio;
            let right_canvas_x = (column + 1) as f64 / device_pixel_ratio;
            let left_x = inverse_interpolate_scale_position(left_canvas_x, x_scale);
            let right_x = inverse_interpolate_scale_position(right_canvas_x, x_scale);
            let include_right_edge = column == last_column;
            let (bucket_start, bucket_end) = data_store.series_x_index_range_with_right_edge(
                &series.x_field_id,
                series_length,
                left_x.min(right_x),
                left_x.max(right_x),
                increasing,
                include_right_edge,
            )?;
            let bucket_start = bucket_start.max(visible_start);
            let bucket_end = bucket_end.min(visible_end).min(y_values.length());
            native_push_reduced_line_bucket(
                &mut runs,
                layout,
                data_store,
                series,
                line_envelope,
                y_values,
                bucket_start,
                bucket_end,
                device_pixel_ratio,
            );

            if column == last_column {
                break;
            }
            column += step;
        }
    }

    if end > visible_end {
        native_push_reduced_line_index(
            &mut runs,
            layout,
            data_store,
            series,
            end - 1,
            device_pixel_ratio,
        );
    }

    runs.retain(|run| !run.is_empty());
    Ok(Some(runs))
}

fn native_series_reduced_runs(
    layout: &NativePreparedLayout,
    data_store: &DataStore,
    series: &NativePreparedSeries,
    device_pixel_ratio: f64,
    samples: std::ops::Range<usize>,
) -> NativePixelRuns {
    let mut runs = vec![Vec::new()];
    if let Some(access) = native_series_coordinate_access(layout, data_store, series) {
        for start in samples.clone().step_by(NATIVE_PROJECTION_CHUNK) {
            let end = samples.end.min(start + NATIVE_PROJECTION_CHUNK);
            native_project_runs(&access, device_pixel_ratio, start..end, &mut runs);
        }
    }
    runs.retain(|run| !run.is_empty());
    for run in &mut runs {
        *run = crate::line_reduction::simplify_monotonic_line(run, 0.125);
    }
    runs
}

const NATIVE_PROJECTION_CHUNK: usize = 4096;

/// Projects a chunk per call, out of line: V8 replaces its baseline WASM code
/// between calls, so one call for a whole series would never be optimized.
#[inline(never)]
fn native_project_runs(
    access: &NativeSeriesCoordinateAccess<'_>,
    device_pixel_ratio: f64,
    samples: std::ops::Range<usize>,
    runs: &mut NativePixelRuns,
) {
    for index in samples {
        if let Some(point) = native_series_coordinate_from_access(access, index) {
            runs.last_mut().unwrap().push([
                (point.canvas_x * device_pixel_ratio) as f32,
                (point.canvas_y * device_pixel_ratio) as f32,
            ]);
        } else {
            native_push_reduced_line_gap(runs);
        }
    }
}

// The arguments keep bucket reduction on borrowed render state without allocating a context.
#[allow(clippy::too_many_arguments)]
pub(super) fn native_push_reduced_line_bucket(
    runs: &mut NativePixelRuns,
    layout: &NativePreparedLayout,
    data_store: &DataStore,
    series: &NativePreparedSeries,
    line_envelope: &ChunkedMinMaxPyramid,
    y_values: &StoredColumn,
    start: usize,
    end: usize,
    device_pixel_ratio: f64,
) {
    if start >= end {
        return;
    }
    let Some(finite_runs) = series.finite_runs.as_deref() else {
        native_push_reduced_line_contiguous_bucket(
            runs,
            layout,
            data_store,
            series,
            line_envelope,
            y_values,
            start,
            end,
            device_pixel_ratio,
        );
        return;
    };

    let mut run_index = finite_runs.partition_point(|run| run.end <= start);
    while let Some(run) = finite_runs.get(run_index) {
        if run.start >= end {
            break;
        }
        let run_start = start.max(run.start);
        let run_end = end.min(run.end);
        if run_start < run_end {
            if run_start == run.start && run.start > 0 {
                native_push_reduced_line_gap(runs);
            }
            native_push_reduced_line_contiguous_bucket(
                runs,
                layout,
                data_store,
                series,
                line_envelope,
                y_values,
                run_start,
                run_end,
                device_pixel_ratio,
            );
        }
        run_index += 1;
    }
}

#[allow(clippy::too_many_arguments)]
fn native_push_reduced_line_contiguous_bucket(
    runs: &mut NativePixelRuns,
    layout: &NativePreparedLayout,
    data_store: &DataStore,
    series: &NativePreparedSeries,
    line_envelope: &ChunkedMinMaxPyramid,
    y_values: &StoredColumn,
    start: usize,
    end: usize,
    device_pixel_ratio: f64,
) {
    if end - start <= 4 {
        for index in start..end {
            native_push_reduced_line_index(
                runs,
                layout,
                data_store,
                series,
                index,
                device_pixel_ratio,
            );
        }
        return;
    }

    let Some(min_max) = line_envelope.query(|index| y_values.value_at(index), start, end) else {
        return;
    };
    let mut selected = [start, min_max.min_index, min_max.max_index, end - 1];
    selected.sort_unstable();
    let mut previous = None;
    for index in selected {
        if previous == Some(index) {
            continue;
        }
        native_push_reduced_line_index(runs, layout, data_store, series, index, device_pixel_ratio);
        previous = Some(index);
    }
}

pub(super) fn native_push_reduced_line_index(
    runs: &mut NativePixelRuns,
    layout: &NativePreparedLayout,
    data_store: &DataStore,
    series: &NativePreparedSeries,
    index: usize,
    device_pixel_ratio: f64,
) {
    let Some(candidate) = native_series_coordinate(layout, data_store, series, index) else {
        native_push_reduced_line_gap(runs);
        return;
    };
    let pixel = [
        (candidate.canvas_x * device_pixel_ratio) as f32,
        (candidate.canvas_y * device_pixel_ratio) as f32,
    ];
    let run = runs.last_mut().unwrap();
    if run.last() != Some(&pixel) {
        run.push(pixel);
    }
}

fn native_push_reduced_line_gap(runs: &mut NativePixelRuns) {
    if runs.last().is_some_and(|run| !run.is_empty()) {
        runs.push(Vec::new());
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
        if scale.dimension == "x" {
            let y = if scale.side == "top" {
                rect[1]
            } else {
                rect[1] + rect[3] - width
            };
            let y = native_snap_stroke_center(y, width);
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
                rect[0] + rect[2] - width
            } else {
                rect[0]
            };
            let x = native_snap_stroke_center(x, width);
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
    Exact(Vec<Option<NativeSeriesPixelPoint>>),
    Reduced(NativePixelRuns),
}

/// Unbroken stretches of a reduced line. Missing samples separate them.
pub(super) type NativePixelRuns = Vec<Vec<[f32; 2]>>;

fn native_series_stable_area_pixel_path(
    layout: &NativePreparedLayout,
    data_store: &DataStore,
    series: &NativePreparedSeries,
    device_pixel_ratio: f64,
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
    for index in 0..series.length {
        let candidate = native_series_coordinate_from_access(&access, index);
        let baseline = native_series_baseline_value(data_store, series, index);
        if let Some(candidate) = candidate.filter(|_| baseline.is_finite()) {
            let x = (candidate.canvas_x * device_pixel_ratio) as f32;
            let top = (candidate.canvas_y * device_pixel_ratio) as f32;
            let bottom = native_baseline_pixel(x, y_scale, device_pixel_ratio, baseline)[1];
            run.push([x, top, bottom]);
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
    output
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
    let reduce = series.curve == LineCurve::Linear
        && matches!(series.x_direction, Some(1) | Some(-1))
        && end.saturating_sub(start) > x_pixel_span;
    if !reduce {
        return Ok((start..end)
            .map(|index| {
                native_area_pixel_point_at(
                    layout,
                    data_store,
                    series,
                    y_scale,
                    index,
                    device_pixel_ratio,
                )
            })
            .collect());
    }

    let mut output = Vec::with_capacity(x_pixel_span.saturating_mul(4).min(end - start));
    let mut bucket: Option<NativeAreaPixelBucket> = None;
    for index in start..end {
        let Some(point) = native_area_pixel_point_at(
            layout,
            data_store,
            series,
            y_scale,
            index,
            device_pixel_ratio,
        ) else {
            if let Some(current) = bucket.take() {
                current.flush(&mut output);
            }
            if output.last().is_some_and(Option::is_some) {
                output.push(None);
            }
            continue;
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
    }
    if let Some(current) = bucket {
        current.flush(&mut output);
    }
    while output.last().is_some_and(Option::is_none) {
        output.pop();
    }
    Ok(output)
}

fn native_area_pixel_point_at(
    layout: &NativePreparedLayout,
    data_store: &DataStore,
    series: &NativePreparedSeries,
    y_scale: &NativePreparedScale,
    index: usize,
    device_pixel_ratio: f64,
) -> Option<NativeAreaPixelPoint> {
    let candidate = native_series_coordinate(layout, data_store, series, index)?;
    let top = NativeSeriesPixelPoint {
        source_index: 0,
        pixel: [
            (candidate.canvas_x * device_pixel_ratio) as f32,
            (candidate.canvas_y * device_pixel_ratio) as f32,
        ],
    };
    let baseline = native_series_baseline_value(data_store, series, index);
    baseline.is_finite().then(|| NativeAreaPixelPoint {
        top,
        bottom: native_baseline_pixel(top.pixel[0], y_scale, device_pixel_ratio, baseline),
    })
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
    data_store: &DataStore,
    series: &NativePreparedSeries,
    domain: [f64; 2],
) -> KvickResult<Vec<Range<usize>>> {
    if !domain.iter().all(|value| value.is_finite()) {
        return Ok(std::iter::once(0..series.length).collect());
    }
    if matches!(series.x_direction, Some(1) | Some(-1)) {
        let (start, end) = data_store.series_x_index_range(
            &series.x_field_id,
            series.length,
            domain,
            series.x_direction == Some(1),
        )?;
        return Ok(if start < end {
            std::iter::once(start..end).collect()
        } else {
            Vec::new()
        });
    }
    let Some(index) = &series.x_pick_index else {
        return Ok(std::iter::once(0..series.length).collect());
    };
    let mut ranges = Vec::new();
    index.visit_overlapping_blocks(domain, series.length, |range| ranges.push(range));
    // The current index visits in original source order. Sort so that a future
    // spatial index cannot reorder alpha compositing or duplicate source points.
    ranges.sort_unstable_by_key(|range| range.start);
    let mut merged: Vec<Range<usize>> = Vec::with_capacity(ranges.len());
    for range in ranges {
        if let Some(last) = merged.last_mut().filter(|last| last.end >= range.start) {
            last.end = last.end.max(range.end);
        } else {
            merged.push(range);
        }
    }
    Ok(merged)
}

// Limit native source work per worker turn, including a cold full-extent reset.
const NATIVE_SCATTER_BUILD_CHUNK: usize = 8192;

struct NativeMarkerQuery {
    rect: [f64; 4],
    x_domain: [f64; 2],
    y_domain: [f64; 2],
    ranges: Vec<Range<usize>>,
}

struct NativeScatterBuild {
    query: NativeMarkerQuery,
    range_index: usize,
    next: usize,
    marker_start: usize,
}

fn native_marker_query(
    layout: &NativePreparedLayout,
    data_store: &DataStore,
    series: &NativePreparedSeries,
    device_pixel_ratio: f64,
) -> KvickResult<NativeMarkerQuery> {
    let Some(pane) = layout
        .panes
        .iter()
        .find(|pane| pane.pane_id == series.pane_id)
    else {
        return Err(KvickError::message(format!(
            "Native prepared series {} references missing pane {}",
            series.series_id, series.pane_id
        )));
    };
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
    let full = series.bounds.is_some_and(|bounds| {
        (x_scale.scale.clamp || (x_domain[0] <= bounds.x_min && x_domain[1] >= bounds.x_max))
            && (y_scale.scale.clamp || (y_domain[0] <= bounds.y_min && y_domain[1] >= bounds.y_max))
    });
    let ranges = if full || x_scale.scale.clamp {
        std::iter::once(0..series.length).collect()
    } else {
        native_marker_index_ranges(data_store, series, x_domain)?
    };
    Ok(NativeMarkerQuery {
        rect,
        x_domain,
        y_domain,
        ranges,
    })
}

pub(super) fn native_series_pixel_points(
    layout: &NativePreparedLayout,
    data_store: &DataStore,
    series: &NativePreparedSeries,
    device_pixel_ratio: f64,
) -> KvickResult<Vec<NativeSeriesPixelPoint>> {
    let query = native_marker_query(layout, data_store, series, device_pixel_ratio)?;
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

// The arguments describe one marker batch and keep scene construction allocation-free.
#[allow(clippy::too_many_arguments)]
pub(super) fn native_add_scatter_markers(
    marker_instances: &mut Vec<MarkerInstance>,
    metrics: RenderMetrics,
    points: &[NativeSeriesPixelPoint],
    styles: &[NativePointStyle],
    radius: f32,
    shape: f32,
    color: Color,
    stroke_color: Color,
    stroke_width: f32,
) {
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
            shape,
            color: paint,
            stroke_color: outline,
            stroke_width,
            rectangle_half_size: [0.0; 2],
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
pub(super) fn native_add_area_solids(
    solid_vertices: &mut Vec<SolidVertex>,
    metrics: RenderMetrics,
    series: &NativePreparedSeries,
    points: &[Option<NativeAreaPixelPoint>],
    clip_rect: [f32; 4],
    color: Color,
) {
    let first_vertex = solid_vertices.len();
    for pair in points.windows(2) {
        let [Some(start), Some(end)] = pair else {
            continue;
        };
        let (top_start, top_end, bottom_end, bottom_start) = match series.curve {
            LineCurve::StepAfter => (
                start.top.pixel,
                [end.top.pixel[0], start.top.pixel[1]],
                [end.bottom[0], start.bottom[1]],
                start.bottom,
            ),
            LineCurve::StepBefore => (
                [start.top.pixel[0], end.top.pixel[1]],
                end.top.pixel,
                end.bottom,
                [start.bottom[0], end.bottom[1]],
            ),
            LineCurve::Linear => (start.top.pixel, end.top.pixel, end.bottom, start.bottom),
        };
        native_add_clipped_solid_polygon_pixels(
            solid_vertices,
            metrics,
            &[top_start, top_end, bottom_end, bottom_start],
            clip_rect,
            color,
        );
    }
    if let Some([top, bottom]) = series.area_gradient {
        for vertex in &mut solid_vertices[first_vertex..] {
            let y = (1.0 - vertex.position[1]) * metrics.height as f32 * 0.5;
            let t = ((y - clip_rect[1]) / clip_rect[3]).clamp(0.0, 1.0);
            let alpha = top + (bottom - top) * t;
            // Keep the multiplier separate so palette/style updates preserve the fade.
            vertex.radii = [alpha, 1.0, 0.0, 0.0];
        }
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

// The arguments are the shared inputs for one mark-specific scene-construction pass.
#[allow(clippy::too_many_arguments)]
pub(super) fn native_add_bar_solids(
    solid_vertices: &mut Vec<SolidVertex>,
    _line_segments: &mut Vec<LineSegmentInstance>,
    metrics: RenderMetrics,
    layout: &NativePreparedLayout,
    series: &NativePreparedSeries,
    points: &[Option<NativeSeriesPixelPoint>],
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
    let finite_points: Vec<NativeSeriesPixelPoint> = points.iter().copied().flatten().collect();
    let width = series
        .bar_width
        .map(|width| width * device_pixel_ratio as f32)
        .unwrap_or_else(|| native_infer_bar_width_pixels(&finite_points));
    let half_width = width * 0.5;
    for point in points {
        let Some(point) = point else {
            continue;
        };
        let baseline =
            native_baseline_pixel(point.pixel[0], y_scale, device_pixel_ratio, series.baseline);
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
        native_add_rounded_bar(
            solid_vertices,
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

pub(super) fn native_baseline_pixel(
    pixel_x: f32,
    y_scale: &NativePreparedScale,
    device_pixel_ratio: f64,
    baseline: f64,
) -> [f32; 2] {
    [
        pixel_x,
        (interpolate_scale_position(baseline, y_scale) * device_pixel_ratio) as f32,
    ]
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

pub(super) fn native_add_clipped_solid_polygon_pixels(
    solid_vertices: &mut Vec<SolidVertex>,
    metrics: RenderMetrics,
    points: &[[f32; 2]],
    clip_rect: [f32; 4],
    color: Color,
) {
    let clipped = native_clip_polygon_to_rect(points, clip_rect);
    if clipped.len() < 3 {
        return;
    }

    let origin = clipped[0];
    for index in 1..clipped.len() - 1 {
        native_add_solid_triangle_pixels(
            solid_vertices,
            metrics,
            origin,
            clipped[index],
            clipped[index + 1],
            color,
        );
    }
}

pub(super) fn native_clip_polygon_to_rect(points: &[[f32; 2]], rect: [f32; 4]) -> Vec<[f32; 2]> {
    let [left, top, width, height] = rect;
    if width <= f32::EPSILON || height <= f32::EPSILON || points.len() < 3 {
        return Vec::new();
    }
    let right = left + width;
    let bottom = top + height;

    let mut clipped = points.to_vec();
    clipped = native_clip_polygon_edge(
        &clipped,
        |point| point[0] >= left,
        |a, b| native_intersect_vertical(a, b, left),
    );
    clipped = native_clip_polygon_edge(
        &clipped,
        |point| point[0] <= right,
        |a, b| native_intersect_vertical(a, b, right),
    );
    clipped = native_clip_polygon_edge(
        &clipped,
        |point| point[1] >= top,
        |a, b| native_intersect_horizontal(a, b, top),
    );
    native_clip_polygon_edge(
        &clipped,
        |point| point[1] <= bottom,
        |a, b| native_intersect_horizontal(a, b, bottom),
    )
}

pub(super) fn native_clip_polygon_edge(
    points: &[[f32; 2]],
    inside: impl Fn([f32; 2]) -> bool,
    intersection: impl Fn([f32; 2], [f32; 2]) -> [f32; 2],
) -> Vec<[f32; 2]> {
    if points.is_empty() {
        return Vec::new();
    }

    let mut clipped = Vec::new();
    let mut previous = *points.last().expect("points should not be empty");
    let mut previous_inside = inside(previous);
    for &current in points {
        let current_inside = inside(current);
        match (previous_inside, current_inside) {
            (true, true) => clipped.push(current),
            (true, false) => clipped.push(intersection(previous, current)),
            (false, true) => {
                clipped.push(intersection(previous, current));
                clipped.push(current);
            }
            (false, false) => {}
        }
        previous = current;
        previous_inside = current_inside;
    }
    clipped
}

pub(super) fn native_intersect_vertical(a: [f32; 2], b: [f32; 2], x: f32) -> [f32; 2] {
    let dx = b[0] - a[0];
    if dx.abs() <= f32::EPSILON {
        return [x, a[1]];
    }
    let t = (x - a[0]) / dx;
    [x, a[1] + (b[1] - a[1]) * t]
}

pub(super) fn native_intersect_horizontal(a: [f32; 2], b: [f32; 2], y: f32) -> [f32; 2] {
    let dy = b[1] - a[1];
    if dy.abs() <= f32::EPSILON {
        return [a[0], y];
    }
    let t = (y - a[1]) / dy;
    [a[0] + (b[0] - a[0]) * t, y]
}

pub(super) fn native_infer_bar_width_pixels(points: &[NativeSeriesPixelPoint]) -> f32 {
    if points.len() < 2 {
        return 18.0;
    }
    let mut xs: Vec<f32> = points.iter().map(|point| point.pixel[0]).collect();
    xs.sort_by(|a, b| a.total_cmp(b));
    let min_delta = xs
        .windows(2)
        .filter_map(|pair| {
            let delta = pair[1] - pair[0];
            (delta > f32::EPSILON).then_some(delta)
        })
        .fold(f32::INFINITY, f32::min);

    if min_delta.is_finite() {
        (min_delta * 0.72).max(1.0)
    } else {
        18.0
    }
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
        fallback_alpha,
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
        fallback_alpha,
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
            if let Some(grid) =
                native_mark_series(layout, series).and_then(|data| data.grid.as_ref())
            {
                let mut strip = super::native_heatmap::scene(layout, pane, series, grid.clone());
                strip.dim = emphasis.map_or(1.0, |emphasis| emphasis.factor(&series.series_id));
                scene.heatmaps.push(strip);
            }
        }
    }
    scene.solid_vertices.clear();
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
        let start = scene.solid_vertices.len();
        if group.dynamic_data {
            for (index, series) in layout
                .series
                .iter()
                .enumerate()
                .filter(|(_, s)| s.pane_id == pane.pane_id && s.mark == MarkKind::Interval)
            {
                if let Some(data) = native_mark_series(layout, series) {
                    let first = scene.solid_vertices.len();
                    render_native_mark(
                        layout,
                        series,
                        data,
                        pane,
                        metrics,
                        &mut scene.solid_vertices,
                        &mut Vec::new(),
                        &mut Vec::new(),
                        index,
                    );
                    let factor = emphasis.map_or(1.0, |e| e.factor(&series.series_id));
                    if factor != 1.0 {
                        for vertex in &mut scene.solid_vertices[first..] {
                            vertex.color = native_emphasis_color(vertex.color, factor);
                            vertex.stroke = native_emphasis_color(vertex.stroke, factor);
                        }
                    }
                }
            }
        }
        group.data_solid = start..scene.solid_vertices.len();
    }
}

// Six vertices regardless of radius. Curved-edge coverage is evaluated by the solid shader.
#[allow(clippy::too_many_arguments)]
pub(super) fn native_add_rounded_bar(
    solids: &mut Vec<SolidVertex>,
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
