use wasm_bindgen::prelude::*;
use web_sys::{HtmlCanvasElement, OffscreenCanvas};

use js_sys::Float64Array;
use std::borrow::Cow;
use std::collections::{HashMap, HashSet};
use std::sync::Arc;

mod axis_ticks;
mod chart;
mod coordinates;
mod error;
mod geometry;
mod gpu;
mod line_envelope;
mod line_reduction;
mod renderer;
mod scale;
mod timing;

use chart::{FillStyle, MarkKind, MarkerShape, MarkerStyle, StrokeStyle, ThemeSpec};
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
use line_reduction::PixelColumnReducer;
use renderer::{ChartRenderer, PanToPixelsPreview, RendererFrameStats};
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
    native_pan_proposal_cache: Option<NativePanProposalBasis>,
    native_scene_revision: u64,
    pending_resize: Option<PendingResize>,
    last_frame_stats: Option<KvickFrameStats>,
    transformed_fields: HashSet<String>,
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
    scale: NativeScaleSpec,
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

#[derive(Clone, Debug, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
struct NativeRenderSeries {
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
    panes: Vec<NativePreparedPane>,
    scales: Vec<NativePreparedScale>,
    series: Vec<NativePreparedSeries>,
    axis_extents: Vec<NativeAxisExtent>,
    resolved_axis_domains: HashMap<String, NativeResolvedAxisDomain>,
    theme: ThemeSpec,
}

#[derive(Clone, Debug)]
#[allow(dead_code)]
struct NativePreparedPane {
    pane_id: String,
    rect: [f64; 4],
}

#[derive(Clone, Debug)]
#[allow(dead_code)]
struct NativePreparedScale {
    pane_id: String,
    axis_id: String,
    dimension: String,
    kind: crate::axis_ticks::AxisKind,
    side: String,
    tick_count: Option<usize>,
    scale: NativeScaleSpec,
    domain: [f64; 2],
    range: [f64; 2],
    orthogonal_range: [f64; 2],
}

#[derive(Clone, Debug)]
#[allow(dead_code)]
struct NativePreparedSeries {
    series_id: String,
    pane_id: String,
    x_axis_id: String,
    y_axis_id: String,
    x_field_id: String,
    y_field_id: String,
    mark: MarkKind,
    length: usize,
    x_revision: u64,
    y_revision: u64,
    bounds: Option<DataBounds>,
    x_direction: Option<i8>,
    x_pick_index: Option<Arc<NativeXPickIndex>>,
    line_envelope: Option<Arc<ChunkedMinMaxPyramid>>,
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
    baseline: f64,
    fill_color: Option<Color>,
    stroke_color: Option<Color>,
    provenance: Option<Arc<Vec<Vec<usize>>>>,
}

#[derive(Debug)]
struct NativeSeriesDataMeta {
    bounds: Option<DataBounds>,
    x_direction: Option<i8>,
    x_pick_index: Option<Arc<NativeXPickIndex>>,
    line_envelope: Option<Arc<ChunkedMinMaxPyramid>>,
}

#[derive(Clone, Copy, Debug)]
struct NativeResolvedSeriesStyle {
    line_width: f32,
    marker_radius: f32,
    marker_shape: MarkerShape,
    marker_stroke_width: f32,
    marker_stroke_color: Option<Color>,
    bar_width: Option<f32>,
    baseline: f64,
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
        MarkKind::Bar => (
            series.stroke,
            series.fill,
            theme.marks.bar.stroke,
            theme.marks.bar.fill,
            MarkerStyle::default(),
            theme.marks.bar.width,
            theme.marks.bar.baseline,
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
        baseline: series.baseline.or(theme_baseline).unwrap_or(0.0),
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
    provenance: Vec<Vec<usize>>,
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
    #[serde(default = "default_native_pick_tolerance_px")]
    tolerance_px: f64,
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
        x: f64,
        y: f64,
        delta_y: f64,
        #[serde(default)]
        delta_mode: Option<f64>,
        #[serde(default)]
        mode: Option<String>,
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
    },
    #[serde(rename_all = "camelCase")]
    Select {
        start_x: f64,
        start_y: f64,
        x: f64,
        y: f64,
        #[serde(default)]
        mode: Option<String>,
    },
    #[serde(rename_all = "camelCase")]
    Reset {
        x: f64,
        y: f64,
        #[serde(default)]
        mode: Option<String>,
    },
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
            tolerance_px: default_native_pick_tolerance_px(),
        }
    }
}

#[derive(Default)]
struct DataStore {
    columns: HashMap<String, StoredColumn>,
    changes: HashMap<String, StoredColumnChange>,
    provenance: HashMap<String, Arc<Vec<Vec<usize>>>>,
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
    Numeric {
        values: Vec<f64>,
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
const HOVER_LINE_SEGMENT_SCAN_BUDGET: usize = 8_192;

#[derive(Clone, Debug, Default, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct KvickFrameStats {
    pending_palette_count: usize,
    applied_palette_count: usize,
    applied_resize: bool,
    applied_pan_to_pixels: bool,
    state_apply_ms: f64,
    palette_apply_ms: f64,
    render_ms: f64,
    renderer: Option<RendererFrameStats>,
}

#[wasm_bindgen]
pub async fn create_chart(canvas: HtmlCanvasElement) -> Result<KvickChart, JsValue> {
    set_panic_hook();

    let renderer = ChartRenderer::new(canvas).await?;
    Ok(KvickChart {
        renderer,
        data_store: DataStore::default(),
        native_input: None,
        native_layout: None,
        native_axis_domain_preview: None,
        native_pan_proposal_cache: None,
        native_scene_revision: 0,
        pending_resize: None,
        last_frame_stats: None,
        transformed_fields: HashSet::new(),
    })
}

#[wasm_bindgen]
pub async fn create_chart_offscreen(
    canvas: OffscreenCanvas,
    width: u32,
    height: u32,
    device_pixel_ratio: f32,
) -> Result<KvickChart, JsValue> {
    set_panic_hook();

    let renderer = ChartRenderer::new_offscreen(canvas, width, height, device_pixel_ratio).await?;
    Ok(KvickChart {
        renderer,
        data_store: DataStore::default(),
        native_input: None,
        native_layout: None,
        native_axis_domain_preview: None,
        native_pan_proposal_cache: None,
        native_scene_revision: 0,
        pending_resize: None,
        last_frame_stats: None,
        transformed_fields: HashSet::new(),
    })
}

#[wasm_bindgen]
impl KvickChart {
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
            if request.series_id.is_empty() || request.transforms.is_empty() {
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
        let input: NativeRenderInput = serde_wasm_bindgen::from_value(input).map_err(js_error)?;
        let (summary, layout) = validate_and_prepare_native_render_input(
            &input,
            &self.data_store,
            self.native_layout.as_ref(),
        )
        .map_err(js_error)?;
        self.native_axis_domain_preview = None;
        self.native_input = Some(input);
        self.native_layout = Some(layout);
        self.data_store.mark_prepared();
        self.bump_native_scene_revision();
        serde_wasm_bindgen::to_value(&summary).map_err(js_error)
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
        let Some(layout) = self.native_layout.as_ref() else {
            return Ok(());
        };
        if let Some(series_id) = series_id.as_ref()
            && !layout
                .series
                .iter()
                .any(|series| &series.series_id == series_id)
        {
            return Err(js_error(KvickError::message(format!(
                "Unknown native series {series_id}"
            ))));
        }

        let updates: Vec<_> = layout
            .series
            .iter()
            .enumerate()
            .map(|(series_index, series)| {
                let alpha_multiplier = if series_id
                    .as_ref()
                    .is_some_and(|series_id| series_id != &series.series_id)
                {
                    dim_opacity
                } else {
                    1.0
                };
                let stroke_color = native_emphasis_color(
                    native_series_stroke_color(&layout.theme, series, series_index, 1.0),
                    alpha_multiplier,
                );
                let fill_alpha = match series.mark {
                    MarkKind::Bar => 0.82,
                    MarkKind::Area => 0.28,
                    MarkKind::Line | MarkKind::Scatter => 1.0,
                };
                let fill_color = native_emphasis_color(
                    native_series_fill_color(&layout.theme, series, series_index, fill_alpha),
                    alpha_multiplier,
                );
                (
                    series_index,
                    series.color_override,
                    stroke_color,
                    fill_color,
                )
            })
            .collect();
        for (series_index, color_override, stroke_color, fill_color) in updates {
            self.renderer
                .set_series_colors(series_index, color_override, stroke_color, fill_color);
        }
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
            .map(|layout| native_axis_ticks(layout, &pane_id, &axis_id, tick_count))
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
        serde_wasm_bindgen::to_value(&domains).map_err(js_error)
    }

    pub fn native_axis_domain_proposal(&mut self, request: JsValue) -> Result<JsValue, JsValue> {
        let request: NativeAxisDomainProposalRequest =
            serde_wasm_bindgen::from_value(request).map_err(js_error)?;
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
            self.native_axis_domain_preview = None;
            self.bump_native_scene_revision();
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
        self.native_axis_domain_preview = Some(preview_domains);
        self.bump_native_scene_revision();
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
            .map(|layout| native_pick(layout, &self.data_store, canvas_x, canvas_y, options))
            .unwrap_or_else(NativePickResult::inactive);
        serde_wasm_bindgen::to_value(&result).map_err(js_error)
    }

    pub fn native_navigate_pick(&self, request: JsValue) -> Result<JsValue, JsValue> {
        let request: NativeNavigatePickRequest =
            serde_wasm_bindgen::from_value(request).map_err(js_error)?;
        let result = self
            .native_layout
            .as_ref()
            .map(|layout| native_navigate_pick(layout, &self.data_store, &request))
            .unwrap_or_else(NativePickResult::inactive);
        serde_wasm_bindgen::to_value(&result).map_err(js_error)
    }

    pub fn native_preview_pan_to_pixels(
        &mut self,
        pane_id: String,
        dx_pixels: f32,
        dy_pixels: f32,
    ) -> Result<(), JsValue> {
        let state_apply_start = now_ms();
        let applied_resize = self.apply_pending_resize()?;
        let state_apply_ms = elapsed_ms(state_apply_start);

        let render_start = now_ms();
        let renderer_stats = if let Some(native_layout) = self.native_layout.as_ref() {
            let data_store = &self.data_store;
            let native_axis_domain_preview = self.native_axis_domain_preview.as_ref();
            self.renderer.render_generated_scene_pan_preview(
                "native-scene",
                "native-scene-cached",
                self.native_scene_revision,
                PanToPixelsPreview {
                    pane_id,
                    dx_pixels,
                    dy_pixels,
                },
                |metrics| {
                    let layout = native_layout_with_preview_domains(
                        native_layout,
                        native_axis_domain_preview,
                    );
                    native_prepared_scene(layout.as_ref(), data_store, metrics).map_err(js_error)
                },
            )?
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
            applied_pan_to_pixels: true,
            state_apply_ms,
            palette_apply_ms: 0.0,
            render_ms,
            renderer: Some(renderer_stats),
        });

        Ok(())
    }

    pub fn render(&mut self) -> Result<(), JsValue> {
        let state_apply_start = now_ms();
        let applied_resize = self.apply_pending_resize()?;
        let state_apply_ms = elapsed_ms(state_apply_start);

        let render_start = now_ms();
        let renderer_stats = if let Some(native_layout) = self.native_layout.as_ref() {
            let data_store = &self.data_store;
            let native_axis_domain_preview = self.native_axis_domain_preview.as_ref();
            self.renderer.render_generated_scene(
                "native-scene",
                "native-scene-cached",
                self.native_scene_revision,
                |metrics| {
                    let layout = native_layout_with_preview_domains(
                        native_layout,
                        native_axis_domain_preview,
                    );
                    native_prepared_scene(layout.as_ref(), data_store, metrics).map_err(js_error)
                },
            )?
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
            applied_pan_to_pixels: false,
            state_apply_ms,
            palette_apply_ms: 0.0,
            render_ms,
            renderer: Some(renderer_stats),
        });

        Ok(())
    }

    pub fn last_frame_stats(&self) -> Result<JsValue, JsValue> {
        serde_wasm_bindgen::to_value(&self.last_frame_stats).map_err(js_error)
    }

    pub fn backend(&self) -> String {
        match self.renderer.backend() {
            wgpu::Backend::BrowserWebGpu => "webgpu",
            wgpu::Backend::Gl => "webgl",
            wgpu::Backend::Vulkan => "vulkan",
            wgpu::Backend::Metal => "metal",
            wgpu::Backend::Dx12 => "dx12",
            wgpu::Backend::Noop => "noop",
        }
        .to_string()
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
        let series = &mut layout.series[series_index];
        series.color = native_series.color;
        series.color_override = native_series.color_override;
        series.opacity = native_series.opacity;
        series.fill_color = resolved_style.fill_color;
        series.stroke_color = resolved_style.stroke_color;

        let stroke_color = native_series_stroke_color(&layout.theme, series, series_index, 1.0);
        let fill_alpha = match series.mark {
            MarkKind::Bar => 0.82,
            MarkKind::Area => 0.28,
            MarkKind::Line | MarkKind::Scatter => 1.0,
        };
        let fill_color = native_series_fill_color(&layout.theme, series, series_index, fill_alpha);
        self.renderer.set_series_colors(
            series_index,
            series.color_override,
            stroke_color,
            fill_color,
        );
        Ok(())
    }

    fn clear_native_axis_domain_preview(&mut self) {
        if self.native_axis_domain_preview.take().is_some() {
            self.bump_native_scene_revision();
        }
    }

    fn bump_native_scene_revision(&mut self) {
        self.native_scene_revision = self.native_scene_revision.wrapping_add(1);
    }

    fn apply_pending_resize(&mut self) -> Result<bool, JsValue> {
        let Some(resize) = self.pending_resize.take() else {
            return Ok(false);
        };

        self.renderer.resize_with_device_pixel_ratio(
            resize.width,
            resize.height,
            resize.device_pixel_ratio,
        )?;
        Ok(true)
    }
}

mod native_data;
mod native_layout;
mod native_picking;
mod native_scene;

use native_data::*;
use native_layout::*;
use native_picking::*;
use native_scene::*;

#[cfg(test)]
mod data_store_tests;
