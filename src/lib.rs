use wasm_bindgen::prelude::*;
use web_sys::{HtmlCanvasElement, OffscreenCanvas};

use js_sys::{Float64Array, Uint8Array};
use std::borrow::Cow;
use std::collections::{HashMap, HashSet};
use std::ops::Range;
use std::sync::Arc;

mod native_marks;
mod native_polar;
use native_marks::*;
mod axis_ticks;
mod chart;
mod coordinates;
mod error;
mod geometry;
mod gl;
mod gpu;
mod line_envelope;
mod line_reduction;
#[cfg(feature = "native")]
pub mod native;
mod renderer;
mod scale;
mod time_zone;
mod timing;

use chart::{
    FillStyle, LineCurve, LineJoin, MarkKind, MarkerShape, MarkerStyle, StrokeDash, StrokeStyle,
    ThemeSpec,
};
use coordinates::{
    Color, DataBounds, lower_bound_ascending, lower_bound_descending, upper_bound_ascending,
    upper_bound_descending,
};
use error::{KvickError, KvickResult};
use geometry::{
    CompactLineSegmentInstance, LayerSceneRange, LineSceneKind, LineSceneRange,
    LineSegmentInstance, LineUniforms, MarkerInstance, MarkerUniforms, PALETTE_CAPACITY,
    PaletteUniforms, PreparedScene, RenderMetrics, SceneDrawGroup, SolidVertex,
};
use line_envelope::{ChunkedMinMaxBuilder, ChunkedMinMaxPyramid, MinMax};
use renderer::{AxisToPixelsPreview, ChartRenderer, RendererFrameStats, emphasis::SeriesEmphasis};
use scale::{
    interpolate_position as interpolate_scale_position, inverse_interpolate_axis_position,
    inverse_interpolate_position as inverse_interpolate_scale_position,
    tick_values as native_scale_tick_values, transform as native_scale_transform,
    untransform as native_scale_untransform,
};
use timing::{elapsed_ms, now_ms};

#[wasm_bindgen]
pub struct KvickChart {
    renderer: ChartRenderer,
    data_store: DataStore,
    native_input: Option<NativeRenderInput>,
    native_layout: Option<NativePreparedLayout>,
    native_axis_domain_preview: Option<HashMap<String, [f64; 2]>>,
    /// Scale domains the renderer's cached scene was built from, so a preview
    /// can transform that geometry after a commit has moved the layout on.
    native_scene_basis: Option<Vec<NativePreparedScale>>,
    native_scene_upload_basis: Option<Vec<NativePreparedScale>>,
    native_full_scene_layout: Option<NativePreparedLayout>,
    native_full_scene_upload_layout: Option<NativePreparedLayout>,
    native_pan_proposal_cache: Option<NativePanProposalBasis>,
    native_scene_revision: u64,
    native_scene_builder: Option<(u64, NativePreparedLayout, NativeSceneBuilder)>,
    pending_resize: Option<PendingResize>,
    last_frame_stats: Option<KvickFrameStats>,
    transformed_fields: HashSet<String>,
    emphasis: Option<SeriesEmphasis>,
}

#[derive(Clone, Copy)]
struct PendingResize {
    width: u32,
    height: u32,
    device_pixel_ratio: f32,
}

#[derive(Clone, Debug, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
struct NativeRenderInput {
    #[serde(default)]
    reveal: Option<native_reveal::NativeRevealOptions>,
    #[serde(default)]
    surface: Option<NativeRenderSurface>,
    data: NativeRenderData,
    #[serde(default)]
    axes: Vec<NativeRenderAxis>,
    #[serde(default)]
    panes: Vec<NativeRenderPane>,
    #[serde(default)]
    series: Vec<NativeRenderSeries>,
    #[serde(default)]
    plot_rects: Vec<NativeRenderPlotRect>,
    #[serde(default)]
    axis_domains: HashMap<String, NativeResolvedAxisDomain>,
    #[serde(default)]
    series_visibility: HashMap<String, bool>,
    #[serde(default)]
    theme: ThemeSpec,
}

#[derive(Clone, Debug, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
struct NativeRenderSurface {
    width: f64,
    height: f64,
    device_pixel_ratio: f64,
}

#[derive(Clone, Debug, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
struct NativeRenderData {
    row_count: usize,
    #[serde(default)]
    fields: Vec<NativeRenderDataField>,
}

#[derive(Clone, Debug, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
struct NativeRenderDataField {
    field_id: String,
    kind: String,
    length: usize,
    #[serde(default)]
    start: Option<f64>,
    #[serde(default)]
    step: Option<f64>,
}

#[derive(Clone, Debug, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
struct NativeRenderAxis {
    #[serde(default)]
    constrain_to_data: bool,
    #[serde(default)]
    reset_domain: Option<[f64; 2]>,
    #[serde(default)]
    category_count: Option<usize>,
    id: String,
    dimension: String,
    #[serde(rename = "type")]
    kind: crate::axis_ticks::AxisKind,
    side: String,
    #[serde(default)]
    label: Option<String>,
    #[serde(default)]
    tick_count: Option<usize>,
    #[serde(default)]
    tick_values: Option<Vec<f64>>,
    #[serde(default)]
    range_padding: Option<f64>,
    #[serde(default)]
    zero_line: Option<StrokeStyle>,
    #[serde(default)]
    scale: NativeScaleSpec,
    /// IANA zone whose civil calendar aligns time ticks; UTC when absent.
    #[serde(default)]
    time_zone: Option<String>,
}

#[derive(Clone, Copy, Debug, serde::Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
struct NativeScaleSpec {
    #[serde(default = "default_native_scale_type", rename = "type")]
    kind: NativeScaleType,
    #[serde(default)]
    clamp: bool,
    #[serde(default)]
    reverse: bool,
    #[serde(default = "default_log_base")]
    base: f64,
    #[serde(default = "default_symlog_constant")]
    constant: f64,
}

#[derive(Clone, Copy, Debug, Default, serde::Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
enum NativeScaleType {
    #[default]
    Linear,
    Log,
    Symlog,
    Time,
}

impl Default for NativeScaleSpec {
    fn default() -> Self {
        Self {
            kind: NativeScaleType::Linear,
            clamp: false,
            reverse: false,
            base: default_log_base(),
            constant: default_symlog_constant(),
        }
    }
}

#[derive(Clone, Debug, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
struct NativeRenderPane {
    id: String,
    #[serde(default)]
    x_axes: Vec<String>,
    #[serde(default)]
    y_axes: Vec<String>,
}

/// Optional source-row marker styles; indices survive culling and invalid observations.
#[derive(Clone, Debug, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
struct NativePointStyle {
    color: Option<Color>,
    radius: Option<f32>,
    opacity: Option<f32>,
}

#[derive(Clone, Debug, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
struct NativeRenderSeries {
    #[serde(default)]
    point_styles: Vec<NativePointStyle>,
    #[serde(default)]
    options: Option<NativeMarkOptions>,
    id: String,
    #[serde(rename = "type")]
    mark: MarkKind,
    pane: String,
    x: String,
    x_axis: String,
    y: String,
    y_axis: String,
    visible: bool,
    length: usize,
    #[serde(default)]
    color: Option<Color>,
    #[serde(default)]
    color_override: Option<Color>,
    #[serde(default)]
    opacity: Option<f32>,
    #[serde(default)]
    stroke: StrokeStyle,
    #[serde(default)]
    fill: FillStyle,
    #[serde(default)]
    marker: MarkerStyle,
    #[serde(default)]
    show_markers: bool,
    #[serde(default)]
    width: Option<f32>,
    #[serde(default)]
    baseline: Option<f64>,
    #[serde(default)]
    baseline_field: Option<String>,
    #[serde(default)]
    curve: LineCurve,
}

#[derive(Clone, Debug, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
struct NativeSeriesStyleUpdate {
    series_id: String,
    #[serde(default)]
    color: Option<Color>,
}

#[derive(Clone, Copy, Debug, serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct NativeSeriesStyleUpdateSummary {
    applied: usize,
}

#[derive(Clone, Debug, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
struct NativeRenderPlotRect {
    pane_id: String,
    x: f64,
    y: f64,
    width: f64,
    height: f64,
}

#[derive(Clone, Debug, serde::Deserialize, serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct NativeResolvedAxisDomain {
    source: String,
    domain: [f64; 2],
    #[serde(default)]
    source_detail: Option<String>,
    #[serde(default)]
    contributors: Vec<String>,
    /// Domain the axis would resolve to when following data, reported even
    /// for fixed intents so fitting matches the rendered data extent.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    data_domain: Option<[f64; 2]>,
}

#[derive(Clone, Debug, serde::Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
struct NativeRenderInputSummary {
    pane_count: usize,
    measured_pane_count: usize,
    axis_count: usize,
    scale_count: usize,
    series_count: usize,
    prepared_series_count: usize,
    visible_series_count: usize,
    bounded_series_count: usize,
    data_extent_axis_count: usize,
    registered_field_count: usize,
    row_count: usize,
}

#[derive(Clone, Debug)]
#[allow(dead_code)]
struct NativePreparedLayout {
    source_columns: Arc<Vec<(String, StoredColumn)>>,
    mark_data: Option<Arc<NativeMarkData>>,
    panes: Vec<NativePreparedPane>,
    scales: Vec<NativePreparedScale>,
    series: Arc<Vec<NativePreparedSeries>>,
    axis_extents: Arc<Vec<NativeAxisExtent>>,
    resolved_axis_domains: Arc<HashMap<String, NativeResolvedAxisDomain>>,
    theme: ThemeSpec,
}

#[derive(Clone, Debug, PartialEq)]
#[allow(dead_code)]
struct NativePreparedPane {
    pane_id: String,
    rect: [f64; 4],
}

#[derive(Clone, Debug, PartialEq)]
#[allow(dead_code)]
struct NativePreparedScale {
    constrain_to_data: bool,
    reset_domain: Option<[f64; 2]>,
    category_count: Option<usize>,
    pane_id: String,
    axis_id: String,
    dimension: String,
    kind: crate::axis_ticks::AxisKind,
    side: String,
    tick_count: Option<usize>,
    tick_values: Option<Vec<f64>>,
    zero_line: Option<StrokeStyle>,
    scale: NativeScaleSpec,
    time_zone: Option<std::sync::Arc<str>>,
    domain: [f64; 2],
    range: [f64; 2],
    orthogonal_range: [f64; 2],
}

#[derive(Clone, Debug)]
#[allow(dead_code)]
struct NativePreparedSeries {
    point_styles: Arc<Vec<NativePointStyle>>,
    series_id: String,
    pane_id: String,
    x_axis_id: String,
    y_axis_id: String,
    x_field_id: String,
    y_field_id: String,
    x_scale_index: usize,
    y_scale_index: usize,
    x_column: StoredColumn,
    y_column: StoredColumn,
    mark: MarkKind,
    length: usize,
    x_revision: u64,
    y_revision: u64,
    bounds: Option<DataBounds>,
    data_bounds: Option<DataBounds>,
    x_direction: Option<i8>,
    x_pick_index: Option<Arc<NativeXPickIndex>>,
    line_envelope: Option<Arc<ChunkedMinMaxPyramid>>,
    finite_runs: Option<Arc<Vec<Range<usize>>>>,
    color: Option<Color>,
    color_override: Option<Color>,
    opacity: Option<f32>,
    line_width: f32,
    marker_radius: f32,
    marker_shape: MarkerShape,
    marker_stroke_width: f32,
    marker_stroke_color: Option<Color>,
    show_markers: bool,
    bar_width: Option<f32>,
    bar_band: Option<[f64; 2]>,
    corner_radius: f32,
    area_gradient: Option<[f32; 2]>,
    baseline: f64,
    baseline_field: Option<String>,
    curve: LineCurve,
    stroke_dash: StrokeDash,
    stroke_join: LineJoin,
    fill_color: Option<Color>,
    stroke_color: Option<Color>,
    provenance: Option<Arc<NativeProvenance>>,
}

#[derive(Debug)]
struct NativeSeriesDataMeta {
    bounds: Option<DataBounds>,
    x_direction: Option<i8>,
    x_pick_index: Option<Arc<NativeXPickIndex>>,
    line_envelope: Option<Arc<ChunkedMinMaxPyramid>>,
    finite_runs: Option<Arc<Vec<Range<usize>>>>,
}

#[derive(Clone, Copy, Debug)]
struct NativeResolvedSeriesStyle {
    line_width: f32,
    marker_radius: f32,
    marker_shape: MarkerShape,
    marker_stroke_width: f32,
    marker_stroke_color: Option<Color>,
    bar_width: Option<f32>,
    corner_radius: f32,
    area_gradient: Option<[f32; 2]>,
    baseline: f64,
    stroke_dash: StrokeDash,
    stroke_join: LineJoin,
    fill_color: Option<Color>,
    stroke_color: Option<Color>,
}

fn native_resolve_series_style(
    theme: &ThemeSpec,
    series: &NativeRenderSeries,
) -> NativeResolvedSeriesStyle {
    let (
        explicit_stroke,
        explicit_fill,
        theme_stroke,
        theme_fill,
        theme_marker,
        theme_width,
        theme_baseline,
    ) = match series.mark {
        MarkKind::Line => (
            series.stroke,
            series.marker.fill,
            theme.marks.line.stroke,
            theme.marks.line.markers.unwrap_or_default().fill,
            theme.marks.line.markers.unwrap_or_default(),
            None,
            None,
        ),
        MarkKind::Scatter => (
            series.marker.stroke,
            series.marker.fill,
            theme.marks.scatter.marker.stroke,
            theme.marks.scatter.marker.fill,
            theme.marks.scatter.marker,
            None,
            None,
        ),
        MarkKind::Bar
        | MarkKind::Interval
        | MarkKind::Heatmap
        | MarkKind::Pie
        | MarkKind::Radial
        | MarkKind::PolarBar
        | MarkKind::Candlestick
        | MarkKind::Ohlc
        | MarkKind::Boxplot
        | MarkKind::Errorbar => (
            series.stroke,
            series.fill,
            theme.marks.bar.stroke,
            theme.marks.bar.fill,
            MarkerStyle::default(),
            theme.marks.bar.width,
            theme.marks.bar.baseline,
        ),
        MarkKind::Radar => (
            StrokeStyle {
                width: Some(series.stroke.width.unwrap_or(1.5)),
                ..series.stroke
            },
            FillStyle {
                opacity: Some(series.fill.opacity.unwrap_or(0.2)),
                ..series.fill
            },
            StrokeStyle::default(),
            FillStyle::default(),
            MarkerStyle::default(),
            None,
            None,
        ),
        MarkKind::Area => (
            series.stroke,
            series.fill,
            theme.marks.area.stroke,
            theme.marks.area.fill,
            MarkerStyle::default(),
            None,
            theme.marks.area.baseline,
        ),
    };
    let stroke_color = series
        .color_override
        .or(explicit_stroke.color)
        .or(series.color)
        .or(theme_stroke.color)
        .map(|color| {
            native_color_with_opacity(
                color,
                series.opacity,
                explicit_stroke
                    .opacity
                    .or(theme_stroke.opacity)
                    .unwrap_or(1.0),
            )
        });
    let fill_color = series
        .color_override
        .or(explicit_fill.color)
        .or(series.color)
        .or(theme_fill.color)
        .map(|color| {
            native_color_with_opacity(
                color,
                series.opacity,
                explicit_fill.opacity.or(theme_fill.opacity).unwrap_or(1.0),
            )
        });
    NativeResolvedSeriesStyle {
        line_width: series
            .stroke
            .width
            .or(theme_stroke.width)
            .unwrap_or(2.0)
            .max(0.0),
        marker_radius: series
            .marker
            .radius
            .or(theme_marker.radius)
            .unwrap_or(4.0)
            .max(0.0),
        marker_shape: series
            .marker
            .shape
            .or(theme_marker.shape)
            .unwrap_or_default(),
        marker_stroke_width: series
            .marker
            .stroke
            .width
            .or(theme_marker.stroke.width)
            .unwrap_or(0.0)
            .max(0.0),
        marker_stroke_color: series
            .marker
            .stroke
            .color
            .or(theme_marker.stroke.color)
            .map(|color| {
                native_color_with_opacity(
                    color,
                    series.opacity,
                    series
                        .marker
                        .stroke
                        .opacity
                        .or(theme_marker.stroke.opacity)
                        .unwrap_or(1.0),
                )
            }),
        bar_width: series.width.or(theme_width).filter(|width| *width > 0.0),
        area_gradient: series.fill.gradient.or(theme.marks.area.fill.gradient),
        corner_radius: series
            .options
            .as_ref()
            .and_then(|o| o.corner_radius)
            .or(theme.marks.bar.corner_radius)
            .unwrap_or(4.0)
            .max(0.0),
        baseline: series.baseline.or(theme_baseline).unwrap_or(0.0),
        stroke_dash: series.stroke.dash.or(theme_stroke.dash).unwrap_or_default(),
        stroke_join: series.stroke.join.or(theme_stroke.join).unwrap_or_default(),
        fill_color,
        stroke_color,
    }
}

fn native_color_with_opacity(
    mut color: Color,
    global_opacity: Option<f32>,
    channel_opacity: f32,
) -> Color {
    color[3] = (global_opacity.unwrap_or(color[3]) * channel_opacity).clamp(0.0, 1.0);
    color
}

#[derive(Clone, Debug)]
struct NativeXPickIndex {
    blocks: Vec<NativeXPickIndexBlock>,
}

#[derive(Clone, Debug)]
struct NativeXPickIndexBlock {
    start: usize,
    end: usize,
    min: f64,
    max: f64,
}

#[derive(Debug)]
struct NativeXPickIndexBuilder {
    blocks: Vec<NativeXPickIndexBlock>,
    current: Option<NativeXPickIndexBlock>,
}

#[derive(Clone, Debug)]
#[allow(dead_code)]
struct NativeAxisExtent {
    axis_id: String,
    dimension: String,
    domain: [f64; 2],
    contributors: Vec<String>,
}

#[derive(Clone, Debug, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
struct NativeAxisDomainPreview {
    axis_id: String,
    domain: [f64; 2],
}

#[derive(Clone, Debug, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
struct NativeSeriesTransformRequest {
    series_id: String,
    x_field_id: String,
    y_field_id: String,
    #[serde(default)]
    transforms: Vec<NativeDataTransform>,
    /// Keep the resident output of an unchanged pipeline instead of recomputing it.
    #[serde(default)]
    retain: bool,
}

#[derive(Clone, Debug, serde::Deserialize)]
#[serde(tag = "type", rename_all = "camelCase")]
enum NativeDataTransform {
    Filter {
        field: String,
        operator: String,
        value: f64,
        #[serde(default)]
        max: Option<f64>,
    },
    Calculate {
        field: String,
        operation: String,
        #[serde(default)]
        value: Option<f64>,
    },
    Bin {
        field: String,
        #[serde(default)]
        step: Option<f64>,
        #[serde(default, rename = "maxBins")]
        max_bins: Option<usize>,
    },
    Aggregate {
        #[serde(rename = "groupBy")]
        group_by: String,
        operation: String,
    },
    Window {
        field: String,
        operation: String,
        size: usize,
    },
    Histogram {
        field: String,
        #[serde(default)]
        bins: Option<usize>,
    },
}

#[derive(Clone, Debug, serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct NativeSeriesTransformResult {
    series_id: String,
    x_field_id: String,
    y_field_id: String,
    length: usize,
}

#[derive(Clone, Debug)]
struct NativeTransformedPair {
    x: Vec<f64>,
    y: Vec<f64>,
    provenance: NativeProvenance,
}

#[derive(Clone, Debug, serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct NativeAxisTicksResult {
    active: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pane_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    axis_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    dimension: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    side: Option<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    ticks: Vec<NativeAxisTick>,
}

#[derive(Clone, Debug, serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct NativeAxisTick {
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    polar: bool,
    value: f64,
    position: f64,
    x: f64,
    y: f64,
}

#[derive(Clone, Debug, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
struct NativePickOptions {
    #[serde(default = "default_native_pick_mode")]
    mode: String,
    #[serde(default = "default_native_pick_scope")]
    scope: String,
    #[serde(default)]
    tolerance_px: Option<f64>,
}

#[derive(Clone, Debug, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
struct NativeNavigatePickRequest {
    #[serde(default)]
    pane_id: Option<String>,
    #[serde(default)]
    current: Option<NativeNavigatePickCurrent>,
    direction: String,
    #[serde(default = "default_native_navigate_step")]
    step: usize,
}

#[derive(Clone, Debug, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
struct NativeNavigatePickCurrent {
    series_id: String,
    index: usize,
}

#[derive(Clone, Debug, serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct NativePickResult {
    active: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pane_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    x_axis_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    x: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    canvas_x: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    canvas_y: Option<f64>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    items: Vec<NativePickItem>,
}

#[derive(Clone, Debug, serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct NativePickItem {
    #[serde(skip_serializing_if = "Option::is_none")]
    color: Option<Color>,
    #[serde(skip_serializing_if = "Option::is_none")]
    canvas_x: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    canvas_y: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    values: Option<Box<NativeMarkValues>>,
    pane_id: String,
    series_id: String,
    x_axis_id: String,
    y_axis_id: String,
    index: usize,
    x: f64,
    y: f64,
    distance_px: f64,
    mark: MarkKind,
    provenance: NativePickProvenance,
    geometry: NativePickGeometry,
}

#[derive(Clone, Debug, serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct NativePickProvenance {
    source_indices: Vec<usize>,
}

#[derive(Clone, Debug, serde::Serialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
enum NativePickGeometry {
    Cell {
        bounds: [f64; 4],
    },
    #[serde(rename_all = "camelCase")]
    Arc {
        start_angle: f64,
        end_angle: f64,
        inner_radius: f64,
    },
    Interval {
        low: f64,
        high: f64,
    },
    Point,
    Segment {
        start_index: usize,
        end_index: usize,
        t: f64,
    },
    Bar {
        baseline: f64,
        #[serde(skip_serializing_if = "Option::is_none")]
        width: Option<f32>,
    },
    Area {
        baseline: f64,
    },
}

#[derive(Clone, Debug, serde::Deserialize)]
#[serde(tag = "type", rename_all = "camelCase")]
enum NativeAxisDomainProposalRequest {
    #[serde(rename_all = "camelCase")]
    Wheel {
        basis: HashMap<String, [f64; 2]>,
        x: f64,
        y: f64,
        delta_y: f64,
        #[serde(default)]
        delta_mode: Option<f64>,
        #[serde(default)]
        mode: Option<String>,
        #[serde(default)]
        target: Option<NativeAxisNavigationTarget>,
    },
    #[serde(rename_all = "camelCase")]
    Pan {
        #[serde(default)]
        interaction_id: Option<NativeInteractionId>,
        start_x: f64,
        start_y: f64,
        x: f64,
        y: f64,
        #[serde(default)]
        mode: Option<String>,
        #[serde(default)]
        target: Option<NativeAxisNavigationTarget>,
    },
    #[serde(rename_all = "camelCase")]
    Pinch {
        interaction_id: NativeInteractionId,
        start_x: f64,
        start_y: f64,
        x: f64,
        y: f64,
        scale: f64,
        #[serde(default)]
        mode: Option<String>,
        #[serde(default)]
        target: Option<NativeAxisNavigationTarget>,
    },
    #[serde(rename_all = "camelCase")]
    Select {
        start_x: f64,
        start_y: f64,
        x: f64,
        y: f64,
        #[serde(default)]
        mode: Option<String>,
        #[serde(default)]
        target: Option<NativeAxisNavigationTarget>,
    },
    #[serde(rename_all = "camelCase")]
    Reset {
        x: f64,
        y: f64,
        #[serde(default)]
        mode: Option<String>,
        #[serde(default)]
        target: Option<NativeAxisNavigationTarget>,
    },
}

#[derive(Clone, Debug, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
struct NativeAxisNavigationTarget {
    pane_id: String,
    axis_id: String,
}

impl NativeAxisDomainProposalRequest {
    fn target(&self) -> Option<&NativeAxisNavigationTarget> {
        match self {
            Self::Wheel { target, .. }
            | Self::Pan { target, .. }
            | Self::Pinch { target, .. }
            | Self::Select { target, .. }
            | Self::Reset { target, .. } => target.as_ref(),
        }
    }
}

#[derive(Clone, Debug, serde::Deserialize)]
#[serde(untagged)]
enum NativeInteractionId {
    String(String),
    Number(f64),
}

impl NativeInteractionId {
    fn cache_key(&self) -> String {
        match self {
            Self::String(value) => value.clone(),
            Self::Number(value) => value.to_string(),
        }
    }
}

#[derive(Clone, Debug, serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct NativeAxisDomainProposalResult {
    active: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pane_id: Option<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    axes: Vec<NativeAxisDomainProposalAxis>,
}

#[derive(Clone, Debug, serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct NativeAxisDomainProposalAxis {
    axis_id: String,
    dimension: String,
    next: NativeAxisDomainProposalNext,
}

#[derive(Clone, Debug, serde::Serialize)]
#[serde(tag = "source", rename_all = "camelCase")]
enum NativeAxisDomainProposalNext {
    Fixed { domain: [f64; 2] },
    Data,
}

#[derive(Clone, Debug)]
struct NativePanProposalBasis {
    key: String,
    axes: Vec<NativeAxisDomainProposalTarget>,
}

#[derive(Clone, Debug)]
struct NativeAxisDomainProposalTarget {
    axis_id: String,
    dimension: String,
    domain: [f64; 2],
    range: [f64; 2],
    scale: NativeScaleSpec,
}

impl NativeAxisTicksResult {
    fn inactive() -> Self {
        Self {
            active: false,
            pane_id: None,
            axis_id: None,
            dimension: None,
            side: None,
            ticks: Vec::new(),
        }
    }
}

impl NativePickResult {
    fn inactive() -> Self {
        Self {
            active: false,
            pane_id: None,
            x_axis_id: None,
            x: None,
            canvas_x: None,
            canvas_y: None,
            items: Vec::new(),
        }
    }
}

impl NativeAxisDomainProposalResult {
    fn inactive() -> Self {
        Self {
            active: false,
            pane_id: None,
            axes: Vec::new(),
        }
    }
}

impl Default for NativePickOptions {
    fn default() -> Self {
        Self {
            mode: default_native_pick_mode(),
            scope: default_native_pick_scope(),
            tolerance_px: None,
        }
    }
}

#[derive(Default)]
struct DataStore {
    columns: HashMap<String, StoredColumn>,
    changes: HashMap<String, StoredColumnChange>,
    provenance: HashMap<String, Arc<NativeProvenance>>,
}

#[derive(Clone, Copy, Debug)]
enum StoredColumnChange {
    Replace,
    Append {
        base_revision: u64,
        base_length: usize,
    },
    Clean,
}

#[derive(Clone, Debug)]
enum StoredColumn {
    Packed {
        values: Arc<PackedColumn>,
        revision: u64,
    },
    Numeric {
        values: Arc<Vec<f64>>,
        revision: u64,
    },
    Range {
        start: f64,
        step: f64,
        length: usize,
        revision: u64,
    },
}

#[derive(Clone, Debug, serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct DataColumnHandle {
    field_id: String,
    kind: &'static str,
    length: usize,
    revision: u64,
    #[serde(skip_serializing_if = "Option::is_none")]
    start: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    step: Option<f64>,
}

const NATIVE_X_PICK_INDEX_BLOCK: usize = 64;
/// How many segment tests one line-envelope pixel column costs.
///
/// The nearest-line search picks between an exact segment scan over the
/// pointer bracket and an envelope query per pixel column. Measured on the
/// 629-trace fixture, one column costs roughly this many segment tests, so
/// comparing the bracket length against the scaled column span picks the
/// cheaper search without either path being able to run away.
const HOVER_ENVELOPE_COLUMN_SEGMENT_COST: usize = 4;

#[derive(Clone, Debug, Default, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct KvickFrameStats {
    pending_palette_count: usize,
    applied_palette_count: usize,
    applied_resize: bool,
    state_apply_ms: f64,
    palette_apply_ms: f64,
    render_ms: f64,
    renderer: Option<RendererFrameStats>,
}

#[wasm_bindgen]
pub fn create_chart(canvas: HtmlCanvasElement) -> Result<KvickChart, JsValue> {
    set_panic_hook();

    let renderer = ChartRenderer::new(canvas)?;
    Ok(KvickChart {
        renderer,
        data_store: DataStore::default(),
        native_input: None,
        native_layout: None,
        native_axis_domain_preview: None,
        native_scene_basis: None,
        native_scene_upload_basis: None,
        native_full_scene_layout: None,
        native_full_scene_upload_layout: None,
        native_pan_proposal_cache: None,
        native_scene_revision: 0,
        native_scene_builder: None,
        pending_resize: None,
        last_frame_stats: None,
        transformed_fields: HashSet::new(),
        emphasis: None,
    })
}

#[wasm_bindgen]
pub fn create_chart_offscreen(
    canvas: OffscreenCanvas,
    width: u32,
    height: u32,
    device_pixel_ratio: f32,
) -> Result<KvickChart, JsValue> {
    set_panic_hook();

    let renderer = ChartRenderer::new_offscreen(canvas, width, height, device_pixel_ratio)?;
    Ok(KvickChart {
        renderer,
        data_store: DataStore::default(),
        native_input: None,
        native_layout: None,
        native_axis_domain_preview: None,
        native_scene_basis: None,
        native_scene_upload_basis: None,
        native_full_scene_layout: None,
        native_full_scene_upload_layout: None,
        native_pan_proposal_cache: None,
        native_scene_revision: 0,
        native_scene_builder: None,
        pending_resize: None,
        last_frame_stats: None,
        transformed_fields: HashSet::new(),
        emphasis: None,
    })
}

#[wasm_bindgen]
impl KvickChart {
    /// Drop source snapshots before replacing columns so old and new datasets
    /// do not coexist in the WASM address space. The completed GPU frame remains.
    pub fn begin_source_replacement(&mut self) {
        self.native_layout = None;
        self.native_full_scene_layout = None;
        self.native_full_scene_upload_layout = None;
        self.native_scene_builder = None;
        self.native_scene_upload_basis = None;
        // The drag basis contains only scale metadata, not source snapshots.
        // Keep it for the held gesture: its displacement is still measured
        // from pointer-down even when incoming readings replace the source.
        self.bump_native_scene_revision();
    }

    pub fn reset_nullable_column(&mut self, field_id: String) -> Result<(), JsValue> {
        self.data_store.reset_nullable(field_id)?;
        self.bump_native_scene_revision();
        Ok(())
    }

    pub fn append_nullable_chunk(
        &mut self,
        field_id: String,
        length: usize,
        presence: u8,
        bitmap: Uint8Array,
        values: Float64Array,
    ) -> Result<(), JsValue> {
        self.data_store
            .append_nullable(
                &field_id,
                length,
                presence,
                &bitmap.to_vec(),
                values.to_vec(),
            )
            .map_err(|e| JsValue::from_str(&e))?;
        self.bump_native_scene_revision();
        Ok(())
    }

    pub fn register_numeric_column(
        &mut self,
        field_id: String,
        values: Float64Array,
    ) -> Result<JsValue, JsValue> {
        let handle = self
            .data_store
            .register_numeric(field_id, values.to_vec())?;
        self.bump_native_scene_revision();
        column_handle_value(handle)
    }

    pub fn replace_numeric_column(
        &mut self,
        field_id: String,
        values: Float64Array,
    ) -> Result<JsValue, JsValue> {
        let handle = self.data_store.replace_numeric(field_id, values.to_vec())?;
        self.bump_native_scene_revision();
        column_handle_value(handle)
    }

    pub fn append_numeric_column(
        &mut self,
        field_id: String,
        values: Float64Array,
    ) -> Result<JsValue, JsValue> {
        let handle = self.data_store.append_numeric(field_id, values.to_vec())?;
        self.bump_native_scene_revision();
        column_handle_value(handle)
    }

    pub fn register_range_column(
        &mut self,
        field_id: String,
        start: f64,
        step: f64,
        length: usize,
    ) -> Result<JsValue, JsValue> {
        let handle = self
            .data_store
            .register_range(field_id, start, step, length)?;
        self.bump_native_scene_revision();
        column_handle_value(handle)
    }

    pub fn replace_range_column(
        &mut self,
        field_id: String,
        start: f64,
        step: f64,
        length: usize,
    ) -> Result<JsValue, JsValue> {
        let handle = self
            .data_store
            .replace_range(field_id, start, step, length)?;
        self.bump_native_scene_revision();
        column_handle_value(handle)
    }

    pub fn append_range_column(
        &mut self,
        field_id: String,
        appended_length: usize,
    ) -> Result<JsValue, JsValue> {
        let handle = self.data_store.append_range(field_id, appended_length)?;
        self.bump_native_scene_revision();
        column_handle_value(handle)
    }

    pub fn remove_column(&mut self, field_id: String) -> Result<bool, JsValue> {
        validate_field_id(&field_id)?;
        let removed = self.data_store.remove(&field_id);
        if removed {
            self.bump_native_scene_revision();
        }
        Ok(removed)
    }

    pub fn apply_series_transforms(&mut self, requests: JsValue) -> Result<JsValue, JsValue> {
        let requests: Vec<NativeSeriesTransformRequest> =
            serde_wasm_bindgen::from_value(requests).map_err(js_error)?;
        let mut prepared = Vec::with_capacity(requests.len());
        let mut next_fields = HashSet::new();
        for request in requests {
            if request.series_id.is_empty() || (!request.retain && request.transforms.is_empty()) {
                return Err(JsValue::from_str(
                    "Transformed series requires a non-empty ID and transform pipeline",
                ));
            }
            let x_field_id = format!("__kvickchart_transform_{}_x", request.series_id);
            let y_field_id = format!("__kvickchart_transform_{}_y", request.series_id);
            if !next_fields.insert(x_field_id.clone()) || !next_fields.insert(y_field_id.clone()) {
                return Err(JsValue::from_str(&format!(
                    "Duplicate transformed series ID {}",
                    request.series_id
                )));
            }
            if request.retain {
                if !self.transformed_fields.contains(&x_field_id)
                    || !self.transformed_fields.contains(&y_field_id)
                {
                    return Err(JsValue::from_str(&format!(
                        "Cannot retain transformed series {} before it has been computed",
                        request.series_id
                    )));
                }
                continue;
            }
            let pair = self
                .data_store
                .transform_pair(
                    &request.x_field_id,
                    &request.y_field_id,
                    &request.transforms,
                )
                .map_err(js_error)?;
            prepared.push((request.series_id, x_field_id, y_field_id, pair));
        }

        let stale_fields: Vec<String> = self
            .transformed_fields
            .difference(&next_fields)
            .cloned()
            .collect();
        let transforms_changed = !stale_fields.is_empty() || !prepared.is_empty();
        for field_id in stale_fields {
            self.data_store.remove(&field_id);
        }

        let mut results = Vec::with_capacity(prepared.len());
        for (series_id, x_field_id, y_field_id, pair) in prepared {
            let length = pair.x.len().min(pair.y.len());
            self.data_store
                .replace_numeric(x_field_id.clone(), pair.x)?;
            self.data_store
                .replace_numeric(y_field_id.clone(), pair.y)?;
            let provenance = Arc::new(pair.provenance);
            self.data_store
                .provenance
                .insert(x_field_id.clone(), provenance.clone());
            self.data_store
                .provenance
                .insert(y_field_id.clone(), provenance);
            results.push(NativeSeriesTransformResult {
                series_id,
                x_field_id,
                y_field_id,
                length,
            });
        }
        self.transformed_fields = next_fields;
        if transforms_changed {
            self.bump_native_scene_revision();
        }
        serde_wasm_bindgen::to_value(&results).map_err(js_error)
    }

    pub fn set_render_input(&mut self, input: JsValue) -> Result<JsValue, JsValue> {
        self.apply_pending_resize()?;
        let input: NativeRenderInput = serde_wasm_bindgen::from_value(input).map_err(js_error)?;
        let (summary, layout) = validate_and_prepare_native_render_input(
            &input,
            &self.data_store,
            self.native_layout.as_ref(),
        )
        .map_err(js_error)?;
        self.renderer.queue_reveal(
            native_reveal::snapshot(&layout, input.reveal.as_ref()),
            input.reveal.clone(),
        );
        let unchanged = self
            .native_layout
            .as_ref()
            .is_some_and(|previous| native_scene_layout_unchanged(previous, &layout));
        self.native_axis_domain_preview = None;
        self.native_input = Some(input);
        self.native_layout = Some(layout);
        self.data_store.mark_prepared();
        if !unchanged || self.native_scene_needs_transform() {
            self.bump_native_scene_revision();
        }
        serde_wasm_bindgen::to_value(&summary).map_err(js_error)
    }

    /// Commit an accepted interaction without reinstalling unchanged data and series.
    pub fn native_commit_axis_domains(&mut self, previews: JsValue) -> Result<(), JsValue> {
        self.renderer.cancel_reveal_for_view();
        let previews: Vec<NativeAxisDomainPreview> =
            serde_wasm_bindgen::from_value(previews).map_err(js_error)?;
        let input = self
            .native_input
            .as_mut()
            .ok_or_else(|| JsValue::from_str("Native input is not installed"))?;
        let layout = self
            .native_layout
            .as_mut()
            .ok_or_else(|| JsValue::from_str("Native layout is not prepared"))?;
        commit_native_axis_domains(input, layout, &previews).map_err(js_error)?;
        self.bump_native_scene_revision();
        Ok(())
    }

    pub fn set_series_styles(&mut self, updates: JsValue) -> Result<JsValue, JsValue> {
        let updates: Vec<NativeSeriesStyleUpdate> =
            serde_wasm_bindgen::from_value(updates).map_err(js_error)?;
        let mut applied = 0usize;
        for update in updates {
            self.set_native_series_style(update).map_err(js_error)?;
            applied += 1;
        }
        serde_wasm_bindgen::to_value(&NativeSeriesStyleUpdateSummary { applied }).map_err(js_error)
    }

    pub fn native_set_axis_navigation(&mut self, navigation: JsValue) -> Result<bool, JsValue> {
        let navigation: Option<geometry::AxisNavigation> =
            serde_wasm_bindgen::from_value(navigation).map_err(js_error)?;
        if let (Some(state), Some(layout)) = (navigation.as_ref(), self.native_layout.as_ref())
            && !layout
                .scales
                .iter()
                .any(|scale| scale.pane_id == state.pane_id && scale.axis_id == state.axis_id)
        {
            return Err(JsValue::from_str(
                "Axis navigation target is not in the pane",
            ));
        }
        Ok(self.renderer.set_axis_navigation(navigation))
    }

    pub fn set_series_emphasis(
        &mut self,
        series_id: Option<String>,
        dim_opacity: Option<f32>,
    ) -> Result<(), JsValue> {
        let dim_opacity = dim_opacity.unwrap_or(0.18);
        if !dim_opacity.is_finite() || !(0.0..=1.0).contains(&dim_opacity) {
            return Err(js_error(KvickError::message(
                "Series emphasis dim opacity must be finite and between 0 and 1",
            )));
        }
        let known = |id: &String| {
            let input = self.native_input.as_ref();
            input.is_none_or(|input| input.series.iter().any(|series| &series.id == id))
        };
        if let Some(series_id) = series_id.as_ref().filter(|id| !known(id)) {
            return Err(js_error(KvickError::message(format!(
                "Unknown native series {series_id}"
            ))));
        }
        self.emphasis = series_id.map(|series_id| SeriesEmphasis {
            series_id,
            dim_opacity,
        });
        self.renderer.set_emphasis(self.emphasis.as_ref());
        Ok(())
    }

    pub fn native_axis_ticks(
        &self,
        pane_id: String,
        axis_id: String,
        tick_count: Option<usize>,
    ) -> Result<JsValue, JsValue> {
        let result = self
            .native_layout
            .as_ref()
            .map(|layout| {
                let layout = native_layout_with_preview_domains(
                    layout,
                    self.native_axis_domain_preview.as_ref(),
                );
                native_axis_ticks(layout.as_ref(), &pane_id, &axis_id, tick_count)
            })
            .unwrap_or_else(NativeAxisTicksResult::inactive);
        serde_wasm_bindgen::to_value(&result).map_err(js_error)
    }

    pub fn native_resolved_axis_domains(&self) -> Result<JsValue, JsValue> {
        let domains = self
            .native_layout
            .as_ref()
            .map(|layout| &layout.resolved_axis_domains)
            .cloned()
            .unwrap_or_default();
        serde_wasm_bindgen::to_value(domains.as_ref()).map_err(js_error)
    }

    pub fn native_axis_domain_proposal(&mut self, request: JsValue) -> Result<JsValue, JsValue> {
        let request: NativeAxisDomainProposalRequest =
            serde_wasm_bindgen::from_value(request).map_err(js_error)?;
        self.renderer.pan_raster_build =
            matches!(request, NativeAxisDomainProposalRequest::Pan { .. });
        let result = match self.native_layout.as_ref() {
            Some(layout) => native_axis_domain_proposal(
                native_layout_with_preview_domains(
                    layout,
                    self.native_axis_domain_preview.as_ref(),
                )
                .as_ref(),
                &mut self.native_pan_proposal_cache,
                &request,
            ),
            None => NativeAxisDomainProposalResult::inactive(),
        };
        serde_wasm_bindgen::to_value(&result).map_err(js_error)
    }

    pub fn native_preview_axis_domains(&mut self, previews: JsValue) -> Result<(), JsValue> {
        let previews: Vec<NativeAxisDomainPreview> =
            serde_wasm_bindgen::from_value(previews).map_err(js_error)?;
        let Some(layout) = self.native_layout.as_ref() else {
            self.native_axis_domain_preview = None;
            self.bump_native_scene_revision();
            return Ok(());
        };
        if previews.is_empty() {
            self.clear_native_axis_domain_preview();
            return Ok(());
        }

        let mut preview_domains = HashMap::new();
        for preview in previews {
            if preview.axis_id.is_empty() {
                return Err(JsValue::from_str(
                    "Native axis-domain preview axis ID must not be empty",
                ));
            }
            if !layout
                .scales
                .iter()
                .any(|scale| scale.axis_id == preview.axis_id)
            {
                return Err(JsValue::from_str(&format!(
                    "Native axis-domain preview references unknown axis {}",
                    preview.axis_id
                )));
            }
            let [min, max] = preview.domain;
            if !min.is_finite() || !max.is_finite() || min >= max {
                return Err(JsValue::from_str(&format!(
                    "Native axis-domain preview for axis {} must be finite and ascending",
                    preview.axis_id
                )));
            }
            preview_domains.insert(preview.axis_id, preview.domain);
        }
        let requires_scene_rebuild = native_line_axis_preview(layout, &preview_domains).is_none();
        self.native_axis_domain_preview = Some(preview_domains);
        if requires_scene_rebuild {
            self.bump_native_scene_revision();
        }
        Ok(())
    }

    pub fn native_pick(
        &self,
        canvas_x: f64,
        canvas_y: f64,
        options: JsValue,
    ) -> Result<JsValue, JsValue> {
        let options = if options.is_null() || options.is_undefined() {
            NativePickOptions::default()
        } else {
            serde_wasm_bindgen::from_value(options).map_err(js_error)?
        };
        let result = self
            .native_layout
            .as_ref()
            .map(|layout| {
                native_pick(
                    native_layout_with_preview_domains(
                        layout,
                        self.native_axis_domain_preview.as_ref(),
                    )
                    .as_ref(),
                    &self.data_store,
                    canvas_x,
                    canvas_y,
                    options,
                )
            })
            .unwrap_or_else(NativePickResult::inactive);
        serde_wasm_bindgen::to_value(&result).map_err(js_error)
    }

    pub fn native_navigate_pick(&self, request: JsValue) -> Result<JsValue, JsValue> {
        let request: NativeNavigatePickRequest =
            serde_wasm_bindgen::from_value(request).map_err(js_error)?;
        let result = self
            .native_layout
            .as_ref()
            .map(|layout| {
                native_navigate_pick(
                    native_layout_with_preview_domains(
                        layout,
                        self.native_axis_domain_preview.as_ref(),
                    )
                    .as_ref(),
                    &self.data_store,
                    &request,
                )
            })
            .unwrap_or_else(NativePickResult::inactive);
        serde_wasm_bindgen::to_value(&result).map_err(js_error)
    }

    /// Prepare without replacing the visible scene mid-refinement.
    /// Returns 0 when complete, 1 to continue, or 2 while waiting for the GPU.
    pub fn prepare_native_scene_step(&mut self, preview_only: Option<bool>) -> Result<u8, JsValue> {
        self.renderer.check_context()?;
        self.apply_pending_resize()?;
        let Some(layout) = self.native_layout.as_ref() else {
            return Ok(0);
        };
        // Resident line/area previews keep their established immediate GPU
        // path; scatter precision rebases must prepare their indexed view first.
        if preview_only == Some(true)
            && layout
                .series
                .iter()
                .any(|series| series.mark != MarkKind::Scatter)
            && (self.renderer.has_native_scene(self.native_scene_revision)
                || self
                    .native_full_scene_layout
                    .as_ref()
                    .is_some_and(|previous| native_full_scene_source_unchanged(previous, layout)))
        {
            return Ok(0);
        }
        let visible_layout =
            native_layout_with_preview_domains(layout, self.native_axis_domain_preview.as_ref());
        let layout = visible_layout.as_ref();
        if self.renderer.has_native_scene(self.native_scene_revision) {
            return Ok(if self.renderer.frame_ready() { 0 } else { 2 });
        }
        if self
            .native_full_scene_layout
            .as_ref()
            .is_some_and(|previous| {
                native_full_scene_reusable(previous, layout)
                    && native_axis_preview_precision_reusable(
                        layout,
                        &previous.scales,
                        &HashMap::new(),
                        self.renderer.scene_metrics(),
                        self.renderer.native_scene_geometry_metrics(),
                    )
            })
            && self.renderer.reuse_native_scene(self.native_scene_revision)
        {
            self.native_scene_builder = None;
            self.native_scene_upload_basis = None;
            self.native_full_scene_upload_layout = None;
            self.native_axis_domain_preview.get_or_insert_with(|| {
                layout
                    .scales
                    .iter()
                    .map(|s| (s.axis_id.clone(), s.domain))
                    .collect()
            });
            return Ok(if self.renderer.frame_ready() { 0 } else { 2 });
        }
        let metrics = self.renderer.scene_metrics();
        if let Some(complete) = self
            .renderer
            .upload_native_scene_step(self.native_scene_revision)
        {
            if complete == 0 {
                self.native_scene_basis = self.native_scene_upload_basis.take();
                self.native_full_scene_layout = self.native_full_scene_upload_layout.take();
                // The highlight may have moved since this scene was staged.
                self.renderer.set_emphasis(self.emphasis.as_ref());
            }
            return Ok(complete);
        }
        self.native_scene_upload_basis = None;
        if !self
            .native_scene_builder
            .as_ref()
            .is_some_and(|(revision, _, builder)| {
                *revision == self.native_scene_revision && builder.metrics == metrics
            })
        {
            let layout = layout.clone();
            let scatter_rebase = layout
                .series
                .iter()
                .all(|series| series.mark == MarkKind::Scatter)
                && self
                    .native_full_scene_layout
                    .as_ref()
                    .is_some_and(|previous| {
                        native_full_scene_source_unchanged(previous, &layout)
                            && !native_axis_preview_precision_reusable(
                                &layout,
                                self.native_scene_basis
                                    .as_deref()
                                    .unwrap_or(&previous.scales),
                                &HashMap::new(),
                                metrics,
                                self.renderer.native_scene_geometry_metrics(),
                            )
                    });
            let mut builder = if scatter_rebase {
                NativeSceneBuilder::for_viewport(&layout, metrics)
            } else {
                NativeSceneBuilder::new(&layout, metrics)
            };
            let (line_capacity, compact_capacity) = self.renderer.native_scene_capacities();
            builder.scene.line_segments.reserve(line_capacity);
            builder
                .scene
                .compact_line_segments
                .reserve(compact_capacity);
            self.native_scene_builder = Some((self.native_scene_revision, layout, builder));
        }
        let (_, layout, builder) = self.native_scene_builder.as_mut().unwrap();
        match builder.step(layout, &self.data_store) {
            Ok(false) => return Ok(1),
            Ok(true) => {}
            Err(error) => {
                self.native_scene_builder = None;
                return Err(js_error(error));
            }
        }
        let (revision, layout, mut builder) = self.native_scene_builder.take().unwrap();
        builder.scene.set_emphasis(self.emphasis.as_ref());
        self.native_full_scene_upload_layout = builder.full_coverage.then(|| layout.clone());
        self.native_scene_upload_basis = Some(layout.scales);
        self.renderer
            .stage_native_scene(revision, metrics, builder.scene)
            .map_err(js_error)?;
        Ok(1)
    }

    pub fn native_warm_pan_cache(&mut self) -> bool {
        self.renderer.warm_pan_cache()
    }

    /// One cached GPU presentation tick. Never prepares or uploads series geometry.
    pub fn native_animate_reveal(&mut self) -> Result<bool, JsValue> {
        let (active, stats) = self.renderer.animate_reveal()?;
        if stats.is_some() {
            self.renderer.check_context()?;
        }
        if let Some(stats) = stats {
            self.last_frame_stats = Some(KvickFrameStats {
                render_ms: stats.total_ms,
                renderer: Some(stats),
                ..Default::default()
            });
        }
        Ok(active)
    }

    pub fn native_finish_reveal(&mut self) {
        self.renderer.finish_reveal();
    }

    /// Call when the browser has restored a lost WebGL context, then render again.
    pub fn native_restore_context(&mut self) -> Result<(), JsValue> {
        self.renderer.restore_context()?;
        self.native_scene_builder = None;
        self.native_scene_basis = None;
        self.native_scene_upload_basis = None;
        self.native_full_scene_layout = None;
        self.native_full_scene_upload_layout = None;
        self.bump_native_scene_revision();
        Ok(())
    }

    pub fn render(&mut self) -> Result<(), JsValue> {
        let state_apply_start = now_ms();
        let applied_resize = self.apply_pending_resize()?;
        let state_apply_ms = elapsed_ms(state_apply_start);

        let render_start = now_ms();
        let renderer_stats = if let Some(native_layout) = self.native_layout.as_ref() {
            let data_store = &self.data_store;
            let emphasis = self.emphasis.as_ref();
            let build_scene = |layout: &NativePreparedLayout, metrics| {
                let mut scene =
                    native_prepared_scene(layout, data_store, metrics).map_err(js_error)?;
                scene.set_emphasis(emphasis);
                Ok(scene)
            };
            // A frame can be due before the resized or committed view has been
            // prepared. Show the resident scene under the live layout: an axis
            // without a preview domain resolves to its committed one.
            let committed_view = HashMap::new();
            let native_axis_domain_preview =
                self.native_axis_domain_preview.as_ref().or_else(|| {
                    (!self.renderer.has_native_scene(self.native_scene_revision)
                        && self.renderer.has_resident_scene()
                        && self
                            .native_full_scene_layout
                            .as_ref()
                            .is_some_and(|previous| {
                                native_full_scene_source_unchanged(previous, native_layout)
                            }))
                    .then_some(&committed_view)
                });
            let scene_basis = self.native_scene_basis.as_deref();
            if let Some(previews) = native_axis_domain_preview.and_then(|domains| {
                // Preserve the existing dense single-pane GPU line cache.
                if native_line_axis_preview_from_basis(
                    native_layout,
                    scene_basis.unwrap_or(&native_layout.scales),
                    domains,
                )
                .is_some()
                {
                    return None;
                }
                let prepared = self.native_full_scene_layout.as_ref();
                let prepared = prepared.filter(|_| self.renderer.has_resident_scene());
                prepared.and_then(|prepared| {
                    native_full_scene_source_unchanged(prepared, native_layout)
                        .then(|| {
                            native_pane_axis_previews(
                                native_layout,
                                scene_basis.unwrap_or(&native_layout.scales),
                                domains,
                            )
                        })
                        .flatten()
                })
            }) {
                self.renderer.render_generated_scene_pane_axis_preview(
                    (native_axis_preview_geometry_reusable(
                        native_layout,
                        scene_basis.unwrap_or(&native_layout.scales),
                        native_axis_domain_preview.unwrap(),
                    ) && native_axis_preview_precision_reusable(
                        native_layout,
                        scene_basis.unwrap_or(&native_layout.scales),
                        native_axis_domain_preview.unwrap(),
                        self.renderer.scene_metrics(),
                        self.renderer.native_scene_geometry_metrics(),
                    ))
                    .then_some(self.native_scene_revision),
                    &previews,
                    |metrics, overlays| {
                        let layout = native_layout_with_preview_domains(
                            native_layout,
                            native_axis_domain_preview,
                        );
                        native_refresh_preview_overlays(
                            layout.as_ref(),
                            metrics,
                            emphasis,
                            overlays,
                        );
                    },
                )?
            } else if let Some(preview) = native_axis_domain_preview.and_then(|domains| {
                native_line_axis_preview_from_basis(
                    native_layout,
                    scene_basis.unwrap_or(&native_layout.scales),
                    domains,
                )
            }) {
                let built_scales = std::cell::RefCell::new(None);
                let stats = self.renderer.render_generated_scene_axis_preview(
                    "native-scene",
                    "native-scene-cached",
                    self.native_scene_revision,
                    preview,
                    |metrics, scene| {
                        let layout = native_layout_with_preview_domains(
                            native_layout,
                            native_axis_domain_preview,
                        );
                        native_refresh_preview_overlays(layout.as_ref(), metrics, emphasis, scene);
                    },
                    |metrics| {
                        *built_scales.borrow_mut() = Some(native_layout.scales.clone());
                        build_scene(native_layout, metrics)
                    },
                )?;
                if let Some(scales) = built_scales.into_inner() {
                    self.native_scene_basis = Some(scales);
                }
                stats
            } else {
                let built_scales = std::cell::RefCell::new(None);
                let stats = self.renderer.render_generated_scene(
                    "native-scene",
                    "native-scene-cached",
                    self.native_scene_revision,
                    |metrics| {
                        let layout = native_layout_with_preview_domains(
                            native_layout,
                            native_axis_domain_preview,
                        );
                        *built_scales.borrow_mut() = Some(layout.scales.clone());
                        build_scene(layout.as_ref(), metrics)
                    },
                )?;
                if let Some(scales) = built_scales.into_inner() {
                    self.native_scene_basis = Some(scales);
                }
                stats
            }
        } else if self.native_input.is_some() {
            // The replacement source was rejected or has not arrived. Keep the last frame.
            self.renderer.keep_frame()
        } else {
            self.renderer.render_generated_scene(
                "native-empty",
                "native-empty-cached",
                self.native_scene_revision,
                |metrics| Ok(native_empty_prepared_scene(metrics)),
            )?
        };
        let render_ms = elapsed_ms(render_start);

        self.last_frame_stats = Some(KvickFrameStats {
            pending_palette_count: 0,
            applied_palette_count: 0,
            applied_resize,
            state_apply_ms,
            palette_apply_ms: 0.0,
            render_ms,
            renderer: Some(renderer_stats),
        });

        // GPU calls do not fail on their own, so a blank canvas would look like a drawn frame.
        self.renderer.check_context()
    }

    pub fn last_frame_stats(&self) -> Result<JsValue, JsValue> {
        serde_wasm_bindgen::to_value(&self.last_frame_stats).map_err(js_error)
    }

    pub fn backend(&self) -> String {
        "webgl".to_string()
    }

    pub fn resize_with_device_pixel_ratio(
        &mut self,
        width: u32,
        height: u32,
        device_pixel_ratio: f32,
    ) -> Result<(), JsValue> {
        self.clear_native_axis_domain_preview();
        self.pending_resize = Some(PendingResize {
            width,
            height,
            device_pixel_ratio,
        });
        Ok(())
    }
}

impl KvickChart {
    fn set_native_series_style(&mut self, update: NativeSeriesStyleUpdate) -> KvickResult<()> {
        let native_series = {
            let input = self
                .native_input
                .as_mut()
                .ok_or_else(|| KvickError::message("Native render input is not initialized"))?;
            let series = input
                .series
                .iter_mut()
                .find(|series| series.id == update.series_id)
                .ok_or_else(|| {
                    KvickError::message(format!("Unknown native series {}", update.series_id))
                })?;
            series.color_override = update.color;
            series.clone()
        };

        let Some(layout) = self.native_layout.as_mut() else {
            return Ok(());
        };
        let Some(series_index) = layout
            .series
            .iter()
            .position(|series| series.series_id == update.series_id)
        else {
            return Ok(());
        };
        let resolved_style = native_resolve_series_style(&layout.theme, &native_series);
        let colors = |series: &NativePreparedSeries| {
            let fill_alpha = match series.mark {
                MarkKind::Bar => 0.82,
                MarkKind::Area => 0.28,
                _ => 1.0,
            };
            [
                native_series_fill_color(&layout.theme, series, series_index, fill_alpha),
                native_series_stroke_color(&layout.theme, series, series_index, 1.0),
            ]
        };
        let series = &mut Arc::make_mut(&mut layout.series)[series_index];
        let [old_fill, old_stroke] = colors(series);
        series.color = native_series.color;
        series.color_override = native_series.color_override;
        series.opacity = native_series.opacity;
        series.fill_color = resolved_style.fill_color;
        series.stroke_color = resolved_style.stroke_color;

        let [fill, stroke] = colors(series);
        let shown = self.renderer.set_series_colors(
            &update.series_id,
            series.color_override,
            [old_fill, fill],
            [old_stroke, stroke],
        );
        // Candles, color fields and slices derive their colors while building.
        if !shown || self.native_scene_builder.is_some() {
            self.bump_native_scene_revision();
        }
        Ok(())
    }

    fn clear_native_axis_domain_preview(&mut self) {
        let requires_scene_rebuild =
            self.native_axis_domain_preview
                .as_ref()
                .is_some_and(|domains| {
                    self.native_layout
                        .as_ref()
                        .and_then(|layout| native_line_axis_preview(layout, domains))
                        .is_none()
                });
        self.native_axis_domain_preview = None;
        if requires_scene_rebuild || self.native_scene_needs_transform() {
            self.bump_native_scene_revision();
        }
    }

    /// Whether the scene marked current shows the live layout only through a
    /// transform. Clearing the preview would then draw it at its old position,
    /// so the revision must move on and preparation install the view again.
    fn native_scene_needs_transform(&self) -> bool {
        self.renderer.has_native_scene(self.native_scene_revision)
            && (self.renderer.native_scene_geometry_metrics() != self.renderer.scene_metrics()
                || self
                    .native_scene_basis
                    .as_ref()
                    .zip(self.native_layout.as_ref())
                    .is_some_and(|(basis, layout)| *basis != layout.scales))
    }

    fn bump_native_scene_revision(&mut self) {
        self.native_scene_revision = self.native_scene_revision.wrapping_add(1);
    }

    fn apply_pending_resize(&mut self) -> Result<bool, JsValue> {
        let Some(resize) = self.pending_resize.take() else {
            return Ok(false);
        };

        let previous = self.renderer.scene_metrics();
        self.renderer.resize_with_device_pixel_ratio(
            resize.width,
            resize.height,
            resize.device_pixel_ratio,
        )?;
        if self.renderer.scene_metrics() != previous {
            self.bump_native_scene_revision();
        }
        if !self.renderer.has_scene() {
            // No resident geometry is left to transform onto the new surface.
            self.native_scene_basis = None;
            self.native_full_scene_layout = None;
        }
        Ok(true)
    }
}

/// Every series in a pane must agree on its affine transform. Panes can share a
/// time axis while their independent value axes move or zoom by different amounts.
fn native_pane_axis_previews(
    layout: &NativePreparedLayout,
    basis: &[NativePreparedScale],
    domains: &HashMap<String, [f64; 2]>,
) -> Option<Vec<renderer::pane_axes::PaneAxisPreview>> {
    let mut previews = Vec::new();
    for pane in &layout.panes {
        let series: Vec<_> = layout
            .series
            .iter()
            .filter(|s| s.pane_id == pane.pane_id)
            .collect();
        let independent = series
            .iter()
            .all(|s| matches!(s.mark, MarkKind::Line | MarkKind::Area | MarkKind::Scatter));
        let mut common = None;
        for series in series {
            if !matches!(
                series.mark,
                MarkKind::Line
                    | MarkKind::Area
                    | MarkKind::Scatter
                    | MarkKind::Heatmap
                    | MarkKind::Interval
            ) {
                return None;
            }
            let x = native_axis_basis_preview(
                layout,
                basis,
                domains,
                &pane.pane_id,
                &series.x_axis_id,
            )?;
            let y = native_axis_basis_preview(
                layout,
                basis,
                domains,
                &pane.pane_id,
                &series.y_axis_id,
            )?;
            let transform = ([x.0 as f32, y.0 as f32], [x.1 as f32, y.1 as f32]);
            if !independent && common.is_some_and(|old| old != transform) {
                return None;
            }
            common = Some(transform);
            let axes = independent.then(|| (series.x_axis_id.clone(), series.y_axis_id.clone()));
            if !previews
                .iter()
                .any(|p: &renderer::pane_axes::PaneAxisPreview| {
                    p.pane_id == pane.pane_id && p.axes == axes
                })
            {
                previews.push(renderer::pane_axes::PaneAxisPreview {
                    pane_id: pane.pane_id.clone(),
                    axes,
                    scale: transform.0,
                    translate_pixels: transform.1,
                });
            }
        }
        if common.is_none() {
            previews.push(renderer::pane_axes::PaneAxisPreview {
                pane_id: pane.pane_id.clone(),
                axes: None,
                scale: [1.0; 2],
                translate_pixels: [0.0; 2],
            });
        }
    }
    Some(previews)
}

fn native_line_axis_preview(
    layout: &NativePreparedLayout,
    preview_domains: &HashMap<String, [f64; 2]>,
) -> Option<AxisToPixelsPreview> {
    native_line_axis_preview_from_basis(layout, &layout.scales, preview_domains)
}

/// Maps the geometry the renderer currently holds onto the domains being shown.
///
/// The cached scene was built against some set of scale domains, and a preview
/// displays it transformed. Deriving the transform from the live layout is only
/// correct while the two agree; once a commit moves the layout on, the cached
/// geometry still belongs to the domains it was built from, so the basis has to
/// travel with the scene rather than being read off the layout.
///
/// An axis without a preview domain still resolves a target: the committed
/// domain. That is what lets a scene built before a commit be displayed under
/// the domains the commit produced, instead of being rebuilt.
fn native_line_axis_preview_from_basis(
    layout: &NativePreparedLayout,
    basis: &[NativePreparedScale],
    preview_domains: &HashMap<String, [f64; 2]>,
) -> Option<AxisToPixelsPreview> {
    let first = layout.series.first()?;
    if layout.series.iter().any(|series| {
        series.mark != MarkKind::Line
            || series.show_markers
            || series.pane_id != first.pane_id
            || series.x_axis_id != first.x_axis_id
            || series.y_axis_id != first.y_axis_id
    }) {
        return None;
    }

    let x = native_axis_basis_preview(
        layout,
        basis,
        preview_domains,
        &first.pane_id,
        &first.x_axis_id,
    )?;
    let y = native_axis_basis_preview(
        layout,
        basis,
        preview_domains,
        &first.pane_id,
        &first.y_axis_id,
    )?;

    Some(AxisToPixelsPreview {
        scale: [x.0 as f32, y.0 as f32],
        translate_pixels: [x.1 as f32, y.1 as f32],
    })
}

fn native_axis_basis_preview(
    layout: &NativePreparedLayout,
    basis: &[NativePreparedScale],
    preview_domains: &HashMap<String, [f64; 2]>,
    pane_id: &str,
    axis_id: &str,
) -> Option<(f64, f64)> {
    let live = layout
        .scales
        .iter()
        .find(|scale| scale.pane_id == pane_id && scale.axis_id == axis_id)?;
    let basis_scale = basis
        .iter()
        .find(|scale| scale.pane_id == pane_id && scale.axis_id == axis_id)?;
    // No affine map connects two scale types; such a scene must be rebuilt.
    if basis_scale.scale != live.scale {
        return None;
    }
    let target = preview_domains.get(axis_id).copied().unwrap_or(live.domain);
    native_axis_view_transform(basis_scale, target, live.range)
}

/// Pixel scale and translation taking geometry built for `scale` to another
/// domain shown in another pixel range, such as a resized or shifted plot.
fn native_axis_view_transform(
    scale: &NativePreparedScale,
    preview_domain: [f64; 2],
    preview_range: [f64; 2],
) -> Option<(f64, f64)> {
    let old_domain = [
        native_scale_transform(scale.scale, scale.domain[0]),
        native_scale_transform(scale.scale, scale.domain[1]),
    ];
    let new_domain = [
        native_scale_transform(scale.scale, preview_domain[0]),
        native_scale_transform(scale.scale, preview_domain[1]),
    ];
    let old_span = old_domain[1] - old_domain[0];
    let new_span = new_domain[1] - new_domain[0];
    if !old_span.is_finite()
        || !new_span.is_finite()
        || old_span.abs() <= f64::EPSILON
        || new_span.abs() <= f64::EPSILON
    {
        return None;
    }

    let [old_range, range] = [scale.range, preview_range].map(|[start, end]| {
        if scale.scale.reverse {
            [end, start]
        } else {
            [start, end]
        }
    });
    let range_span = range[1] - range[0];
    let preview_scale = old_span / new_span * (range_span / (old_range[1] - old_range[0]));
    let translate = range[0] - preview_scale * old_range[0]
        + (old_domain[0] - new_domain[0]) * range_span / new_span;
    (preview_scale.is_finite() && translate.is_finite()).then_some((preview_scale, translate))
}

mod native_data;
mod native_packed;
mod native_stream;
use native_packed::PackedColumn;
mod native_heatmap;
mod native_layout;
mod native_picking;
mod native_reveal;
mod native_scene;

use native_data::*;
use native_layout::*;
use native_picking::*;
use native_scene::*;

#[cfg(test)]
mod data_store_tests;

#[cfg(test)]
mod native_picking_bench;
