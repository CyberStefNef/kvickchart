use wasm_bindgen::prelude::*;
use web_sys::{HtmlCanvasElement, OffscreenCanvas};

use js_sys::{Float64Array, Uint8Array};
use std::borrow::Cow;
use std::collections::{HashMap, HashSet};
use std::ops::Range;
use std::sync::Arc;

mod native_mark_rows;
mod native_marks;
mod native_polar;
mod path_scene;
mod pixel_columns;
use native_marks::*;
mod axis_ticks;
mod cell_scene;
mod chart;
mod coordinates;
mod drawing_memory;
mod error;
mod finite_runs;
mod geometry;
mod gl;
mod gpu;
mod late_rows;
mod line_envelope;
mod line_reduction;
mod moving_view;
#[cfg(feature = "native")]
pub mod native;
mod numeric_values;
mod point_index;
mod renderer;
mod resident_scene;
mod round_detail;
mod scale;
mod scene_detail;
mod shown_bars;
mod time_zone;
mod timing;

use cell_scene::native_has_long_cells;
use chart::{
    FillStyle, LineCurve, LineJoin, MarkKind, MarkerShape, MarkerStyle, StrokeDash, StrokeStyle,
    ThemeSpec,
};
use coordinates::{Color, DataBounds};
use drawing_memory::memory_has_room_to_draw;
use error::{KvickError, KvickResult};
use finite_runs::FiniteRuns;
use geometry::{
    CompactLineSegmentInstance, FillInstance, LayerSceneRange, LineSceneKind, LineSceneRange,
    LineSegmentInstance, LineUniforms, MarkerInstance, MarkerUniforms, PALETTE_CAPACITY,
    PaletteUniforms, PointLayer, PreparedScene, RenderMetrics, SceneDrawGroup, SolidVertex,
};
use line_envelope::{ChunkedMinMaxBuilder, ChunkedMinMaxPyramid, MinMax};
use numeric_values::{
    AppendError, BLOCK, BlockValue, Blocks, MEMORY_FULL, NumericValues, copy_slice,
};
use path_scene::native_is_tangle;
use renderer::{AxisToPixelsPreview, ChartRenderer, RendererFrameStats, emphasis::SeriesEmphasis};
use resident_scene::{IDLE_MS, ResidentTail, SceneRenewal};
use scale::{
    interpolate_position as interpolate_scale_position, inverse_interpolate_axis_position,
    inverse_interpolate_position as inverse_interpolate_scale_position,
    tick_values as native_scale_tick_values, transform as native_scale_transform,
    untransform as native_scale_untransform,
};
use scene_detail::SceneDetail;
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
    /// Values were appended after the last layout.
    columns_appended: bool,
    /// Of the last input, if the memory was too small for all of them.
    rows_that_fit: usize,
    /// Values were appended after the last scene with full coverage.
    growing: bool,
    /// The scene on its way to the GPU lacks detail for close views, which comes in idle time.
    scene_is_unfinished: bool,
    grown_at_ms: f64,
    growth_interval_ms: f64,
    /// The scene has only what one view of growing, long or deeply zoomed series needs, so another
    /// view needs a new one.
    scene_is_partial: bool,
    partial_at_ms: f64,
    /// The scene with full coverage that replaces a partial one, prepared while nothing happens.
    idle_scene: Option<(NativePreparedLayout, NativeSceneBuilder)>,
    /// The rows of each series that the resident scene itself has. Its tails have the later ones.
    resident_rows: Vec<usize>,
    tail: ResidentTail,
    scene_renewal: Option<resident_scene::SceneRenewal>,
    late: late_rows::Waiting,
    detail: scene_detail::ViewDetail,
    moving: moving_view::MovingView,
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

impl NativeRenderInput {
    /// Gives the marks what they leave to the theme.
    fn with_theme(mut self) -> Self {
        let marks = &self.theme.marks;
        for series in &mut self.series {
            let Some(options) = &mut series.options else {
                continue;
            };
            match series.mark {
                MarkKind::Heatmap => {
                    options.cell_gap = marks.heatmap.gap;
                    let scale = options.color_scale.get_or_insert_default();
                    if scale.colors.is_empty() {
                        scale.colors.clone_from(&marks.heatmap.colors);
                    }
                }
                MarkKind::Candlestick | MarkKind::Ohlc => {
                    let theme = &marks.candlestick;
                    options.rising_color = options.rising_color.or(theme.rising_color);
                    options.falling_color = options.falling_color.or(theme.falling_color);
                }
                _ => {}
            }
        }
        self
    }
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
    /// More rows follow at once, so what serves only the picture can wait for them.
    #[serde(default)]
    arriving: bool,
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
    #[cfg_attr(
        not(feature = "native"),
        expect(dead_code, reason = "only native output draws axis titles")
    )]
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
    /// Whether an area stands on others. Its y value is then the sum of them.
    #[serde(default)]
    stacked: bool,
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
    last_pixel_columns: pixel_columns::LastPixelColumns,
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
    /// The revisions of x, y and the other edge from which on rows were only added.
    extended_since: [u64; 3],
    bounds: Option<DataBounds>,
    data_bounds: Option<DataBounds>,
    x_direction: Option<i8>,
    x_pick_index: Option<Arc<NativeXPickIndex>>,
    line_envelope: Option<Arc<ChunkedMinMaxPyramid>>,
    finite_runs: Option<Arc<FiniteRuns>>,
    line_gaps: LineGaps,
    /// The other edge of an area between two fields.
    baseline_values: Option<Arc<NativeBaselineValues>>,
    /// The smallest distance between two bars without a width, on the scale before pixels.
    x_step: Option<f64>,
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
    stacked: bool,
    curve: LineCurve,
    stroke_dash: StrokeDash,
    stroke_join: LineJoin,
    fill_color: Option<Color>,
    stroke_color: Option<Color>,
    /// For a series that takes its color from the palette.
    fill_opacity: Option<f32>,
    stroke_opacity: Option<f32>,
    /// Whether an area has a line on its upper edge.
    area_line: bool,
    provenance: Option<Arc<NativeProvenance>>,
}

#[derive(Debug)]
struct NativeBaselineValues {
    revision: u64,
    length: usize,
    meta: NativeSeriesDataMeta,
}

#[derive(Clone, Debug)]
struct NativeSeriesDataMeta {
    bounds: Option<DataBounds>,
    x_direction: Option<i8>,
    x_pick_index: Option<Arc<NativeXPickIndex>>,
    line_envelope: Option<Arc<ChunkedMinMaxPyramid>>,
    finite_runs: Option<Arc<FiniteRuns>>,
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
    /// For a series that takes its color from the palette.
    fill_opacity: Option<f32>,
    stroke_opacity: Option<f32>,
    /// Whether an area has a line on its upper edge.
    area_line: bool,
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
    // The lower edge of an area in a stack is the line of the one below it.
    let band = series.baseline_field.is_some() && !series.stacked;
    let plain = StrokeStyle::default();
    NativeResolvedSeriesStyle {
        fill_opacity: explicit_fill.opacity.or(theme_fill.opacity),
        stroke_opacity: explicit_stroke.opacity.or(theme_stroke.opacity),
        // A band has two edges that matter as much, so it only gets a line on request.
        area_line: !band
            || explicit_stroke != plain
            || StrokeStyle {
                join: None,
                ..theme_stroke
            } != plain,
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
            .unwrap_or(0.0)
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

/// Between which x values the points of each block of rows lie. Without a point it is not a number.
#[derive(Clone, Debug, Default)]
struct NativeXPickIndex {
    blocks: Blocks<[f64; 2]>,
    /// The same for the rows after the last whole block.
    rest: Option<[f64; 2]>,
    length: usize,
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
    /// Values without the envelopes that the next layout builds.
    unprepared_values: usize,
    point_indexes: std::cell::RefCell<Vec<point_index::PointIndex>>,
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
        values: Arc<NumericValues>,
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
        columns_appended: false,
        growing: false,
        scene_is_unfinished: false,
        rows_that_fit: 0,
        grown_at_ms: 0.0,
        growth_interval_ms: 0.0,
        scene_is_partial: false,
        partial_at_ms: 0.0,
        idle_scene: None,
        resident_rows: Vec::new(),
        tail: ResidentTail::default(),
        scene_renewal: None,
        late: Default::default(),
        detail: Default::default(),
        moving: Default::default(),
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
        columns_appended: false,
        growing: false,
        scene_is_unfinished: false,
        rows_that_fit: 0,
        grown_at_ms: 0.0,
        growth_interval_ms: 0.0,
        scene_is_partial: false,
        partial_at_ms: 0.0,
        idle_scene: None,
        resident_rows: Vec::new(),
        tail: ResidentTail::default(),
        scene_renewal: None,
        late: Default::default(),
        detail: Default::default(),
        moving: Default::default(),
        pending_resize: None,
        last_frame_stats: None,
        transformed_fields: HashSet::new(),
        emphasis: None,
    })
}

/// Reads parts of an array straight into a column, without a copy of all of it in between.
fn copy_from(source: &Float64Array) -> impl FnMut(usize, &mut [f64]) + '_ {
    |offset, part| {
        source
            .subarray(offset as u32, (offset + part.len()) as u32)
            .copy_to(part);
    }
}

#[wasm_bindgen]
impl KvickChart {
    /// Drop source snapshots before replacing columns so old and new datasets
    /// do not coexist in the WASM address space. The completed GPU frame remains.
    pub fn begin_source_replacement(&mut self) {
        self.native_layout = None;
        self.drop_scene_layouts();
        // The drag basis contains only scale metadata, not source snapshots.
        // Keep it for the held gesture: its displacement is still measured
        // from pointer-down even when incoming readings replace the source.
        self.bump_native_scene_revision();
    }

    /// About how many rows of the last input fit into the memory, after it did not.
    pub fn native_rows_that_fit(&self) -> usize {
        self.rows_that_fit
    }

    /// How many rows are prepared already, if the columns still begin with them.
    pub fn native_prepared_rows(&self) -> usize {
        let Some(layout) = self.newest_layout() else {
            return 0;
        };
        // Transformed series have other rows.
        if !self.transformed_fields.is_empty() {
            return 0;
        }
        let store = &self.data_store;
        let kept = |series: &NativePreparedSeries| {
            store.keeps_values_of(&series.x_field_id, series.x_revision, series.length)
                && store.keeps_values_of(&series.y_field_id, series.y_revision, series.length)
        };
        if !layout.series.iter().all(kept) {
            return 0;
        }
        let rows = layout.series.iter().map(|series| series.length);
        rows.max().unwrap_or(0)
    }

    /// Drops the last values of a column, to make room for drawing the others.
    pub fn native_keep_values(&mut self, field_id: &str, length: usize) {
        self.data_store.keep_values(field_id, length);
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
        let handle =
            self.data_store
                .write_numeric(&field_id, values.length() as usize, copy_from(&values));
        self.bump_native_scene_revision();
        column_handle_value(handle?)
    }

    pub fn replace_numeric_column(
        &mut self,
        field_id: String,
        values: Float64Array,
    ) -> Result<JsValue, JsValue> {
        self.register_numeric_column(field_id, values)
    }

    pub fn append_numeric_column(
        &mut self,
        field_id: String,
        values: Float64Array,
    ) -> Result<JsValue, JsValue> {
        self.columns_appended = true;
        let handle =
            self.data_store
                .extend_numeric(&field_id, values.length() as usize, copy_from(&values));
        self.bump_native_scene_revision();
        column_handle_value(handle?)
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
        self.columns_appended = true;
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
                .write_numeric(&x_field_id, pair.x.len(), copy_slice(&pair.x))?;
            self.data_store
                .write_numeric(&y_field_id, pair.y.len(), copy_slice(&pair.y))?;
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
        let input = input.with_theme();
        let previous = self.newest_layout();
        if !drawing_memory::input_fits(&input, &self.data_store, previous) {
            self.rows_that_fit =
                drawing_memory::rows_that_fit(&input, &self.data_store, input.data.row_count);
            return Err(JsValue::from_str(MEMORY_FULL));
        }
        let (summary, layout) = validate_and_prepare_native_render_input(
            &input,
            &self.data_store,
            self.newest_layout(),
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
        if std::mem::take(&mut self.columns_appended) {
            let now = now_ms();
            self.growth_interval_ms = if self.grown_at_ms > 0.0 {
                now - self.grown_at_ms
            } else {
                0.0
            };
            self.grown_at_ms = now;
            self.growing = true;
            self.late.failed = false;
        }
        self.keep_waiting();
        if !unchanged || self.native_scene_needs_transform() {
            self.idle_scene = None;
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
        self.idle_scene = None;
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
        if requires_scene_rebuild || self.scene_is_partial {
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
        // Right after millions of points came, the search for one is not ready. A pointer that
        // moves on meanwhile must not have to wait for that.
        const PATIENCE_MS: f64 = 12.0;
        let start = now_ms();
        let mut ready = true;
        while ready && self.index_points() {
            ready = elapsed_ms(start) < PATIENCE_MS;
        }
        let result = self
            .native_layout
            .as_ref()
            .filter(|layout| ready || native_finds_recent_points(layout))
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
        self.detail.refining = false;
        self.scene_step(preview_only)
    }
}

impl KvickChart {
    fn scene_step(&mut self, preview_only: Option<bool>) -> Result<u8, JsValue> {
        self.renderer.check_context()?;
        self.apply_pending_resize()?;
        if self.late_frame_step() {
            return Ok(1);
        }
        let Some(layout) = self.native_layout.as_ref() else {
            return Ok(0);
        };
        // Resident line/area previews keep their established immediate GPU
        // path; a deep zoom into places must prepare its indexed view first.
        if preview_only == Some(true)
            && !native_waits_for_rest(layout)
            && (self.renderer.has_native_scene(self.native_scene_revision)
                || self
                    .native_full_scene_layout
                    .as_ref()
                    .is_some_and(|previous| native_full_scene_source_unchanged(previous, layout)))
        {
            return Ok(0);
        }
        if self.renderer.has_native_scene(self.native_scene_revision) {
            return Ok(if self.renderer.frame_ready() { 0 } else { 2 });
        }
        if !self.detail.refining {
            self.wait_beside_view();
            self.unpark_scene();
        }
        self.extend_resident_scene()?;
        if self.late.is_in_time() {
            return Ok(1);
        }
        let Some(layout) = self.native_layout.as_ref() else {
            return Ok(0);
        };
        let visible_layout =
            native_layout_with_preview_domains(layout, self.native_axis_domain_preview.as_ref());
        let layout = visible_layout.as_ref();
        if self.shows_scene_of(layout)
            && self
                .renderer
                .reuse_native_scene(self.native_scene_revision, self.late.is_uploading())
        {
            self.native_scene_builder = None;
            self.native_scene_upload_basis = None;
            return Ok(if self.renderer.frame_ready() { 0 } else { 2 });
        }
        let moves = self.scene_is_partial && self.moving.is_slow() || self.moves_cells(layout);
        if self.detail.refining || !moves {
            self.drop_next_view();
        } else {
            let view = layout.clone();
            if let Some(step) = self.move_shown_scene(&view)? {
                return Ok(step);
            }
        }
        let Some(layout) = self.native_layout.as_ref() else {
            return Ok(0);
        };
        let visible_layout =
            native_layout_with_preview_domains(layout, self.native_axis_domain_preview.as_ref());
        let layout = visible_layout.as_ref();
        // Nothing if there is no resident scene for this view.
        let resident = self.native_full_scene_layout.as_ref();
        let detail = resident
            .filter(|resident| native_full_scene_reusable(resident, layout))
            .map(|resident| self.detail_of(layout, &resident.scales, false));
        let good_enough = match detail {
            Some(SceneDetail::Enough) => true,
            Some(SceneDetail::MissingForNow) => !self.detail.refining,
            // A scene for this view would push the one with the new rows aside.
            Some(SceneDetail::Missing) => self.late.is_uploading(),
            None => false,
        };
        let is_coming = self.scene_renewal.is_some() || self.late.is_uploading();
        if good_enough
            && self
                .renderer
                .reuse_native_scene(self.native_scene_revision, is_coming)
        {
            self.detail.postpone(detail.expect("a resident scene"));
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
        if self.late.is_uploading() {
            // No other scene can be on its way before this one is there.
            return Ok(2);
        }
        let metrics = self.renderer.scene_metrics();
        if let Some(complete) = self
            .renderer
            .upload_native_scene_step(self.native_scene_revision)
        {
            if complete == 0 {
                let basis = self.native_scene_upload_basis.take();
                let resident = self.native_full_scene_upload_layout.take();
                self.publish_scene(basis, resident);
                self.refine_shown_scene();
                if std::mem::take(&mut self.scene_is_unfinished) {
                    let resident = self.native_full_scene_layout.as_ref();
                    let revision = self.native_scene_revision;
                    self.scene_renewal =
                        resident.and_then(|layout| SceneRenewal::new(layout, metrics, revision));
                }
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
            let one_view = native_waits_for_rest(&layout)
                && (detail.is_some() || self.detail.has_parked_scene());
            // Reducing the whole history again for each new row or for each step of a deep zoom
            // would block the worker while someone waits for the view.
            self.scene_is_partial = (self.growing
                || self.scene_is_partial
                || native_has_long_series(&layout)
                || self.renderer.has_resident_scene())
                && native_view_is_cheaper(&layout);
            if self.scene_is_partial {
                self.partial_at_ms = now_ms();
            }
            let mut builder = if one_view || self.scene_is_partial {
                NativeSceneBuilder::for_viewport(&layout, metrics)
            } else {
                NativeSceneBuilder::quick(&layout, metrics)
            };
            let (line_capacity, compact_capacity) = self.renderer.native_scene_capacities();
            builder.scene.line_segments.reserve(line_capacity);
            builder
                .scene
                .compact_line_segments
                .reserve(compact_capacity);
            self.native_scene_builder = Some((self.native_scene_revision, layout, builder));
            self.moving.building_ms = 0.0;
        }
        let (_, layout, builder) = self.native_scene_builder.as_mut().unwrap();
        let start = now_ms();
        let step = builder.step(layout, &self.data_store);
        self.moving.building_ms += elapsed_ms(start);
        match step {
            Ok(false) => return Ok(1),
            Ok(true) => {}
            Err(error) => {
                self.native_scene_builder = None;
                return Err(js_error(error));
            }
        }
        let (revision, layout, builder) = self.native_scene_builder.take().unwrap();
        self.stage_built_scene(revision, layout, builder)?;
        Ok(1)
    }

    fn stage_built_scene(
        &mut self,
        revision: u64,
        layout: NativePreparedLayout,
        mut builder: NativeSceneBuilder,
    ) -> Result<(), JsValue> {
        builder.scene.set_emphasis(self.emphasis.as_ref());
        if builder.full_coverage {
            self.growing = false;
        }
        self.scene_is_unfinished = builder.unfinished && builder.full_coverage;
        self.native_full_scene_upload_layout = builder.full_coverage.then(|| layout.clone());
        // The resident scene of so many points would take long to make again.
        let park = !builder.full_coverage
            && self
                .native_full_scene_layout
                .as_ref()
                .is_some_and(|resident| {
                    native_waits_for_rest(resident)
                        && native_full_scene_source_unchanged(resident, &layout)
                });
        if !park {
            self.scene_renewal = None;
        }
        let ms = self.moving.building_ms;
        self.moving.stage(
            (!builder.full_coverage)
                .then(|| moving_view::ViewScene::new(layout.clone(), builder.metrics, ms)),
        );
        let one_view = !builder.full_coverage && native_waits_for_rest(&layout);
        self.detail.staged = one_view.then(|| layout.clone());
        self.native_scene_upload_basis = Some(layout.scales);
        self.renderer
            .stage_native_scene(revision, builder.metrics, builder.scene, park)
            .map_err(js_error)
    }
}

#[wasm_bindgen]
impl KvickChart {
    /// Prepares a later interaction while nothing else happens. Returns the milliseconds to wait
    /// before the next step, or a negative number if there is none: -2 if the chart needs a frame.
    pub fn native_idle_step(&mut self) -> f64 {
        match self.idle_scene_step() {
            Ok(Some(wait)) => wait,
            Ok(None) if self.index_points() || !self.renderer.warm_pan_cache() => 0.0,
            // New rows are missing on the screen, so someone has to ask for a frame.
            Err(_) if std::mem::take(&mut self.late.arrived) => -2.0,
            // The next ordinary render reports what is wrong.
            Ok(None) | Err(_) => -1.0,
        }
    }

    /// Gets the first search for a point near the pointer ready.
    fn index_points(&self) -> bool {
        let layout = self.native_layout.as_ref();
        layout.is_some_and(|layout| self.data_store.index_points_step(layout))
    }

    /// Replaces the scene of one view by one for all views, so that a zoom or pan starts at once.
    fn idle_scene_step(&mut self) -> Result<Option<f64>, JsValue> {
        if let Some(wait) = self.late_idle_step()? {
            return Ok(Some(wait));
        }
        if let Some(wait) = self.refine_step()? {
            return Ok(Some(wait));
        }
        if self.scene_renewal.is_some()
            && let Some(live) = self.native_layout.clone()
            && self.renew_resident_scene(&live, IDLE_MS)?
        {
            return Ok(Some(1.0));
        }
        if !self.scene_is_partial {
            // The scene that the last step staged still has to reach the GPU.
            let staged = self.native_scene_upload_basis.is_some();
            return Ok((staged && self.prepare_native_scene_step(None)? != 0).then_some(1.0));
        }
        let Some(layout) = self.native_layout.as_ref() else {
            return Ok(None);
        };
        if native_has_long_series(layout) {
            return Ok(None);
        }
        // A steady feed would replace the scene again before anyone uses it.
        let pause = (self.growth_interval_ms * 2.0).clamp(300.0, 10_000.0);
        // The next step of a zoom would do the same.
        let wait = (self.grown_at_ms + pause).max(self.partial_at_ms + 300.0) - now_ms();
        if wait > 0.0 {
            return Ok(Some(wait));
        }
        let metrics = self.renderer.scene_metrics();
        if self
            .idle_scene
            .as_ref()
            .is_none_or(|(_, builder)| builder.metrics != metrics)
        {
            let builder = NativeSceneBuilder::new(layout, metrics);
            // Too deep a zoom for a scene of all samples.
            if !builder.full_coverage {
                return Ok(None);
            }
            self.idle_scene = Some((layout.clone(), builder));
        }
        let (layout, builder) = self.idle_scene.as_mut().unwrap();
        if builder.step(layout, &self.data_store).map_err(js_error)? {
            let (layout, builder) = self.idle_scene.take().unwrap();
            self.scene_is_partial = false;
            self.native_scene_builder = None;
            self.bump_native_scene_revision();
            self.stage_built_scene(self.native_scene_revision, layout, builder)?;
        }
        Ok(Some(0.0))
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
        self.stop_waiting();
        self.native_scene_basis = None;
        self.drop_scene_layouts();
        self.bump_native_scene_revision();
        Ok(())
    }

    pub fn render(&mut self) -> Result<(), JsValue> {
        let state_apply_start = now_ms();
        let applied_resize = self.apply_pending_resize()?;
        let state_apply_ms = elapsed_ms(state_apply_start);
        self.late.arrived = false;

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
                let prepared = prepared
                    .filter(|_| self.renderer.has_resident_scene())
                    .or_else(|| self.moved_cells(domains));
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
                        let layout = layout.as_ref();
                        if layout.series.iter().any(|s| native_is_live(layout, s)) {
                            *overlays = native_live_scene(layout, data_store, metrics, emphasis)
                                .map_err(js_error)?;
                        } else {
                            native_refresh_preview_overlays(layout, metrics, emphasis, overlays);
                        }
                        Ok(())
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
                    self.native_full_scene_layout = None;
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
                    self.native_full_scene_layout = None;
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
        self.stop_waiting();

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
        series.fill_opacity = resolved_style.fill_opacity;
        series.stroke_opacity = resolved_style.stroke_opacity;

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

    /// The layouts among these hold the columns that they were prepared from.
    fn drop_scene_layouts(&mut self) {
        self.native_full_scene_layout = None;
        self.native_full_scene_upload_layout = None;
        self.native_scene_upload_basis = None;
        self.native_scene_builder = None;
        self.idle_scene = None;
        self.scene_renewal = None;
        self.late = Default::default();
        self.detail.drop_scenes();
        self.moving = Default::default();
        self.renderer.drop_parked_scene();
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
        let independent = native_axes_are_independent(layout, &pane.pane_id);
        let mut common = None;
        for series in series {
            let live = native_is_live(layout, series) && !native_has_points(series);
            if !live
                && !matches!(
                    series.mark,
                    MarkKind::Line | MarkKind::Area | MarkKind::Scatter | MarkKind::Heatmap
                )
            {
                return None;
            }
            // Nothing on such an axis moves with the scene.
            let still = live.then_some((1.0, 0.0));
            let axis = |id: &str| {
                native_axis_basis_preview(layout, basis, domains, &pane.pane_id, id).or(still)
            };
            let [x, y] = [axis(&series.x_axis_id)?, axis(&series.y_axis_id)?];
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
mod smooth;

use native_data::*;
use native_layout::*;
use native_picking::*;
use native_scene::*;
use pixel_columns::{PixelColumns, native_pixel_columns};

#[cfg(test)]
mod data_store_tests;

#[cfg(test)]
mod native_mark_rows_tests;
#[cfg(test)]
mod native_picking_bench;
#[cfg(test)]
mod native_scene_bench;
#[cfg(test)]
mod resident_scene_tests;
#[cfg(test)]
mod test_numbers;
