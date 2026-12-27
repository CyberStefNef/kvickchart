//! Browser-free library: HTML/CSS presentation, native chart geometry and events, no JavaScript.
use anyrender::{ImageRenderer, PaintScene, RenderContext, Scene};
use anyrender_vello_cpu::VelloCpuImageRenderer;
use blitz_dom::node::{ComputedStyles, Widget};
use blitz_dom::{BoundingRect, DocumentConfig, FontContext, build_single_font_ctx};
use blitz_html::HtmlDocument;
use blitz_traits::shell::{ColorScheme, Viewport};
use kurbo::Affine;
use kvickchart::native::NativeChart;
mod batch;
mod direct;
mod labels;
mod svg;
pub use batch::{BatchOutput, BatchRenderer, RenderJob};
mod window;
use serde_json::{Value, json};
use std::{cell::RefCell, sync::Arc, time::Instant};
pub use window::run_window;

pub type Result<T> = std::result::Result<T, String>;
pub const DEFAULT_CSS: &str = include_str!("default.css");
thread_local! {static FONTS:RefCell<FontContext>=RefCell::new(fonts());}
fn fonts() -> FontContext {
    let mut context = build_single_font_ctx(include_bytes!(
        "../../../src/native/AtkinsonHyperlegible-Regular.ttf"
    ));
    context.collection.register_fonts(
        parley_blob(include_bytes!("../assets/IBMPlexMono-Regular.ttf").to_vec()),
        None,
    );
    context.collection.register_fonts(
        parley_blob(include_bytes!("../assets/NotoSans.ttf").to_vec()),
        None,
    );
    context
}
// Explicit user font files are registered without system-font discovery or network loading.
fn parley_blob(bytes: Vec<u8>) -> parley::fontique::Blob<u8> {
    parley::fontique::Blob::new(Arc::new(bytes))
}
fn config(width: u32, height: u32) -> DocumentConfig {
    config_scaled(width, height, 1.0)
}
fn config_scaled(width: u32, height: u32, scale: f64) -> DocumentConfig {
    DocumentConfig {
        viewport: Some(Viewport::new(
            width,
            height,
            scale as f32,
            ColorScheme::Light,
        )),
        font_ctx: Some(FONTS.with(|f| f.borrow().clone())),
        html_parser_provider: Some(Arc::new(blitz_html::HtmlProvider)),
        ..Default::default()
    }
}
fn escape(value: &str) -> String {
    value
        .replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
}
fn rgba(value: &Value) -> Option<[f32; 4]> {
    serde_json::from_value(value.clone()).ok()
}
fn hex(c: [f32; 4]) -> String {
    let channel = |v: f32| {
        ((if v <= 0.0031308 {
            v * 12.92
        } else {
            1.055 * v.powf(1.0 / 2.4) - 0.055
        })
        .clamp(0.0, 1.0)
            * 255.0)
            .round() as u8
    };
    format!(
        "#{:02x}{:02x}{:02x}{:02x}",
        channel(c[0]),
        channel(c[1]),
        channel(c[2]),
        (c[3].clamp(0.0, 1.0) * 255.0).round() as u8
    )
}
/// The look of `KvickChart` on the web, as packages/core/src/look.ts defines it.
fn look(dark: bool) -> &'static Value {
    static LOOK: std::sync::LazyLock<Value> = std::sync::LazyLock::new(|| {
        serde_json::from_str(include_str!("look.json")).expect("look.json is valid")
    });
    &LOOK[if dark { "dark" } else { "light" }]
}
fn look_color(dark: bool, index: usize) -> [f32; 4] {
    let palette = look(dark)["palette"].as_array().unwrap();
    rgba(&palette[index % palette.len()]).unwrap()
}
/// `share` of the text color in the background, mixed as the stylesheet of `KvickChart` does it.
fn mixed(ink: &Value, background: &Value, share: f32) -> Value {
    let [ink, ground] = [ink, background].map(|color| rgba(color).unwrap_or([1.0; 4]));
    let encoded = |v: f32| v.max(0.0).powf(1.0 / 2.2);
    let channel = |i: usize| {
        let ground = ground[i] * ground[3] + 1.0 - ground[3];
        (encoded(ink[i]) * share + encoded(ground) * (1.0 - share)).powf(2.2)
    };
    json!([channel(0), channel(1), channel(2), 1.0])
}
fn is_dark(color: [f32; 4]) -> bool {
    // What lies behind a color that lets light through is taken as white.
    let light = color[0] * 0.2126 + color[1] * 0.7152 + color[2] * 0.0722;
    light * color[3] + 1.0 - color[3] < 0.2
}
/// Fills in what `own` leaves out.
fn inherit(own: &mut Value, base: &Value) {
    if own.is_null() {
        *own = base.clone();
    } else if let (Some(own), Some(base)) = (own.as_object_mut(), base.as_object()) {
        for (name, value) in base {
            inherit(own.entry(name).or_insert(Value::Null), value);
        }
    }
}
fn linear_css(value: &str) -> Result<Value> {
    let color: csscolorparser::Color = value
        .parse()
        .map_err(|e| format!("CSS color {value}: {e}"))?;
    let linear = |v: f32| {
        if v <= 0.04045 {
            v / 12.92
        } else {
            ((v + 0.055) / 1.055).powf(2.4)
        }
    };
    Ok(json!([
        linear(color.r),
        linear(color.g),
        linear(color.b),
        color.a
    ]))
}
struct SceneWidget {
    scene: Scene,
}
impl Widget for SceneWidget {
    fn paint(
        &mut self,
        _: &mut dyn RenderContext,
        _: &ComputedStyles,
        _: u32,
        _: u32,
        scale: f64,
    ) -> Scene {
        // A fresh document/widget is created for every frame. Move its commands
        // into Blitz's replay rather than cloning every marker and path.
        let scene = std::mem::take(&mut self.scene);
        if scale == 1.0 {
            return scene;
        }
        let mut output = Scene::new();
        output.append_scene(scene, Affine::scale(scale));
        output
    }
}

pub(crate) struct RenderResources {
    renderer: VelloCpuImageRenderer,
    size: (u32, u32),
    rgba: Vec<u8>,
}

pub struct CssChart {
    metadata: Value,
    /// Whether the chart stands on a dark background, which has its own colors.
    dark: bool,
    data: Vec<u8>,
    css: String,
    pub width: u32,
    pub height: u32,
    native: Option<NativeChart>,
    doc: Option<HtmlDocument>,
    plot: Option<BoundingRect>,
    pub last_metrics: Value,
    renderer: VelloCpuImageRenderer,
    renderer_size: (u32, u32),
    rgba: Vec<u8>,
}
impl CssChart {
    pub fn new(metadata: &str, data: &[u8], css: &str, width: u32, height: u32) -> Result<Self> {
        Self::with_resources(metadata, data, css, width, height, None)
    }
    pub(crate) fn with_resources(
        metadata: &str,
        data: &[u8],
        css: &str,
        width: u32,
        height: u32,
        resources: Option<RenderResources>,
    ) -> Result<Self> {
        if !(200..=8192).contains(&width)
            || !(80..=8192).contains(&height)
            || u64::from(width) * u64::from(height) > 64_000_000
        {
            return Err("Invalid CSS export dimensions".into());
        }
        if data.len() > 160_000_000 {
            return Err("Source exceeds 160 MB".into());
        }
        if metadata.len() > 16_777_216 || css.len() > 4_194_304 {
            return Err("Native metadata exceeds 16 MiB or CSS exceeds 4 MiB".into());
        }
        let metadata: Value = serde_json::from_str(metadata).map_err(|e| e.to_string())?;
        if metadata["version"] != 2 {
            return Err("Unsupported native snapshot version".into());
        }
        for value in [&metadata["layout"], &metadata["definition"]["theme"]] {
            if !value.is_null() && !value.is_object() {
                return Err("Native layout and theme must be objects".into());
            }
        }
        let series = metadata["definition"]["series"]
            .as_array()
            .ok_or("Missing native series array")?;
        if series.len() > 256
            || series
                .iter()
                .any(|s| s["id"].as_str().is_none_or(str::is_empty))
        {
            return Err("Native series need IDs and at most 256 entries".into());
        }
        if metadata["definition"]["panes"]
            .as_array()
            .is_none_or(|p| p.is_empty() || p.len() > 16)
        {
            return Err("CSS export requires 1..16 panes per chart".into());
        }
        let axes = metadata["definition"]["axes"]
            .as_array()
            .ok_or("Missing native axes array")?;
        let mut ids = std::collections::HashSet::new();
        if axes.is_empty()
            || axes.len() > 64
            || axes.iter().any(|a| {
                a["id"]
                    .as_str()
                    .is_none_or(|id| id.is_empty() || !ids.insert(id))
                    || !matches!(a["dimension"].as_str(), Some("x" | "y"))
            })
        {
            return Err("Native axes require unique IDs, x/y dimensions and 1..64 entries".into());
        }
        let resources = resources.unwrap_or_else(|| RenderResources {
            renderer: VelloCpuImageRenderer::new(width, height),
            size: (width, height),
            rgba: Vec::new(),
        });
        Ok(Self {
            dark: rgba(&metadata["definition"]["theme"]["background"]).is_some_and(is_dark),
            metadata,
            data: data.to_vec(),
            css: css.into(),
            width,
            height,
            native: None,
            doc: None,
            plot: None,
            last_metrics: Value::Null,
            renderer: resources.renderer,
            renderer_size: resources.size,
            rgba: resources.rgba,
        })
    }
    pub(crate) fn into_resources(self) -> RenderResources {
        RenderResources {
            renderer: self.renderer,
            size: self.renderer_size,
            rgba: self.rgba,
        }
    }
    fn html(&self) -> String {
        let title = self.metadata["title"].as_str().unwrap_or("");
        let mut legend = String::new();
        // Resolve palette tokens independently of optional legend DOM.
        let mut probes = String::new();
        let palette = self.metadata["definition"]["theme"]["palette"].as_array();
        for (i, series) in self.metadata["definition"]["series"]
            .as_array()
            .unwrap()
            .iter()
            .enumerate()
        {
            let explicit =
                rgba(&series["color"]).or_else(|| palette.and_then(|p| p.get(i)).and_then(rgba));
            let fallback = hex(explicit.unwrap_or_else(|| look_color(self.dark, i)));
            let paint = if explicit.is_some() || palette.is_some() {
                fallback
            } else {
                format!("var(--kvick-series-{i},{fallback})")
            };
            probes +=
                &format!("<span id=\"paint-{i}\" style=\"display:none;color:{paint}\"></span>");
        }
        for (name, token) in [
            ("grid", "--kvick-grid-color"),
            ("axis", "--kvick-axis-color"),
            ("background", "--kvick-background"),
        ] {
            probes += &format!(
                "<span id=\"paint-{name}\" style=\"display:none;color:var({token},black)\"></span>"
            );
        }
        for (i, axis) in self.metadata["definition"]["axes"]
            .as_array()
            .unwrap()
            .iter()
            .enumerate()
        {
            let side = axis["side"]
                .as_str()
                .unwrap_or(if axis["dimension"] == "x" {
                    "bottom"
                } else {
                    "left"
                });
            probes += &format!(
                "<span id=\"tick-style-{i}\" class=\"kvick-axis-tick-label\" data-axis-id=\"{}\" data-side=\"{}\" style=\"display:none\"></span>",
                escape(axis["id"].as_str().unwrap()),
                escape(side)
            );
        }
        let series = self.metadata["definition"]["series"].as_array().unwrap();
        let visible = self.native.as_ref().map(NativeChart::series);
        {
            let mut entries: Vec<_> = series.iter().enumerate().collect();
            if self.metadata["layout"]["legendOrder"] == "reversed" {
                entries.reverse();
            }
            for (i, s) in entries {
                if s["showLegend"] == false {
                    continue;
                }
                let id = s["id"].as_str().unwrap();
                let label = s["label"].as_str().unwrap_or(id);
                let explicit =
                    rgba(&s["color"]).or_else(|| palette.and_then(|p| p.get(i)).and_then(rgba));
                let fallback = hex(explicit.unwrap_or_else(|| look_color(self.dark, i)));
                let paint = if explicit.is_some() || palette.is_some() {
                    fallback
                } else {
                    format!("var(--kvick-series-{i},{fallback})")
                };
                let hidden = visible
                    .as_ref()
                    .and_then(|v| v.get(i))
                    .is_some_and(|v| !v.2);
                let kind = match s["type"].as_str() {
                    Some("line") => "line",
                    Some("scatter") => "scatter",
                    _ => "block",
                };
                let dash = match s["stroke"]["dash"].as_str().unwrap_or("solid") {
                    "dot" => " dotted",
                    "solid" => "",
                    _ => " dashed",
                };
                let stroke_width = s["stroke"]["width"].as_f64().unwrap_or(2.0);
                legend += &format!(
                    "<button id=\"legend-{i}\" class=\"legend-item kvick-legend-item{}\" data-series=\"{}\" style=\"--series-color:{};--swatch-width:{stroke_width}px\"><span class=\"swatch {kind}{dash}\"></span><span class=\"legend-label kvick-legend-label\">{}</span></button>",
                    if hidden { " hidden" } else { "" },
                    escape(id),
                    paint,
                    escape(label)
                );
            }
        }
        let background = rgba(&self.metadata["definition"]["theme"]["background"])
            .map(hex)
            .unwrap_or("#ffffff".into());
        let foreground = rgba(&self.metadata["definition"]["theme"]["background"])
            .map(|c| {
                if c[0] * 0.2126 + c[1] * 0.7152 + c[2] * 0.0722 < 0.4 {
                    "#eeeeee"
                } else {
                    "#20252b"
                }
            })
            .unwrap_or("#20252b");
        let title_html = if title.is_empty() {
            String::new()
        } else {
            format!("<h1 id=\"title\">{}</h1>", escape(title))
        };
        let legend_style = if self
            .metadata
            .pointer("/layout/legend")
            .and_then(Value::as_bool)
            .unwrap_or(series.len() > 1)
        {
            ""
        } else {
            "display:none"
        };
        let position = match self.metadata["layout"]["legendPosition"].as_str() {
            Some(p @ ("right" | "left" | "bottom"))
                if legend_style.is_empty() && !legend.is_empty() =>
            {
                p
            }
            _ => "top",
        };
        let title_class = if title.is_empty() { "" } else { " has-title" };
        let class_name = escape(self.metadata["layout"]["className"].as_str().unwrap_or(""));
        format!(
            "<!doctype html><html><head><style>{DEFAULT_CSS}\n:root{{--tick-size:{}px;--background:{background};--foreground:{foreground}}}\n{}</style></head><body><div class=\"chart kvick-chart legend-{position}{title_class} {class_name}\">{probes}<header class=\"header kvick-header\">{title_html}</header><nav class=\"legend kvick-legend\" style=\"{legend_style}\">{legend}</nav><div id=\"plot\" class=\"plot kvick-plot\"><span class=\"label tick\" id=\"tick-probe\">0123456789</span><object class=\"marks\" id=\"marks\"></object><div id=\"labels\"></div></div></div></body></html>",
            self.metadata
                .pointer("/layout/fontSize")
                .and_then(Value::as_f64)
                .unwrap_or(14.0),
            self.css
        )
    }
    /// Measure frame slots independently of chart geometry or source data.
    /// Applications can use this for custom surrounding layout before export.
    pub fn measure_layout(&self) -> Result<Value> {
        let mut doc = HtmlDocument::from_html(&self.html(), config(self.width, self.height));
        doc.resolve_at_time_origin();
        let mut result = serde_json::Map::new();
        for (name, selector) in [
            ("plot", "#marks"),
            ("legend", ".legend"),
            ("header", ".header"),
        ] {
            if let Some(id) = doc.query_selector(selector).map_err(|e| format!("{e:?}"))?
                && let Some(r) = doc.get_client_bounding_rect(id)
            {
                result.insert(
                    name.into(),
                    json!({"x":r.x,"y":r.y,"width":r.width,"height":r.height}),
                );
            }
        }
        Ok(Value::Object(result))
    }

    fn document(&mut self, scale: f64) -> Result<(HtmlDocument, Scene, Value)> {
        let begin = Instant::now();
        let (width, height) = self.output_size(scale)?;
        let mut doc = HtmlDocument::from_html(&self.html(), config_scaled(width, height, scale));
        doc.resolve_at_time_origin();
        let plot_id = doc
            .query_selector("#plot")
            .map_err(|e| format!("{e:?}"))?
            .ok_or("Missing plot slot")?;
        let marks_id = doc.query_selector("#marks").unwrap().unwrap();
        let plot = doc
            .get_client_bounding_rect(marks_id)
            .ok_or("CSS did not lay out plot")?;
        let probe = doc.query_selector("#tick-probe").unwrap().unwrap();
        let font_css = doc.resolved_style_value(probe, "font-size");
        let font: f64 = font_css
            .trim_end_matches("px")
            .parse()
            .map_err(|_| format!("Unexpected CSS font-size {font_css}"))?;
        let mut meta = self.metadata.clone();
        meta["title"] = json!("");
        meta["layout"]["legend"] = json!(false);
        meta["layout"]["fontSize"] = json!(font);
        if meta["layout"].is_null() {
            return Err("Invalid layout".into());
        }
        // The element's real CSS color also styles the native chart background.
        if meta["definition"]["theme"]["background"].is_null() {
            if !doc
                .resolved_style_value(plot_id, "--kvick-background")
                .trim()
                .is_empty()
            {
                let node = doc.query_selector("#paint-background").unwrap().unwrap();
                meta["definition"]["theme"]["background"] =
                    linear_css(&doc.resolved_style_value(node, "color"))?;
            } else {
                meta["definition"]["theme"]["background"] =
                    linear_css(&doc.resolved_style_value(plot_id, "background-color"))
                        .or_else(|_| linear_css("transparent"))?;
                let body = doc.query_selector("body").unwrap().unwrap();
                let body_bg = doc.resolved_style_value(body, "background-color");
                if let Some(bg) = rgba(&meta["definition"]["theme"]["background"])
                    && bg[3] == 0.0
                {
                    meta["definition"]["theme"]["background"] = linear_css(&body_bg)?;
                }
            }
        }
        let ink = linear_css(&doc.resolved_style_value(plot_id, "color"))?;
        for (token, section, probe, share) in [
            ("--kvick-grid-color", "grid", "grid", 0.1),
            ("--kvick-axis-color", "axisLine", "axis", 0.22),
        ] {
            if !meta["definition"]["theme"][section]["color"].is_null() {
                continue;
            }
            if doc.resolved_style_value(plot_id, token).trim().is_empty() {
                let background = &meta["definition"]["theme"]["background"];
                meta["definition"]["theme"][section]["color"] = mixed(&ink, background, share);
            } else {
                let node = doc
                    .query_selector(&format!("#paint-{probe}"))
                    .unwrap()
                    .unwrap();
                meta["definition"]["theme"][section]["color"] =
                    linear_css(&doc.resolved_style_value(node, "color"))?;
            }
        }
        let dark = rgba(&meta["definition"]["theme"]["background"]).is_some_and(is_dark);
        if dark != self.dark {
            // The colors in the document are those of the other background.
            self.dark = dark;
            return self.document(scale);
        }
        let own_palette = !meta["definition"]["theme"]["palette"].is_null();
        let count = meta["definition"]["series"].as_array().unwrap().len();
        let mut palette = meta["definition"]["theme"]["palette"]
            .as_array()
            .cloned()
            .unwrap_or_default();
        for i in palette.len()..count {
            let node = doc.query_selector(&format!("#paint-{i}")).unwrap().unwrap();
            palette.push(linear_css(&doc.resolved_style_value(node, "color"))?);
        }
        if !own_palette {
            // Slices and sectors take more of them than there are series.
            for i in count..look(dark)["palette"].as_array().unwrap().len() {
                palette.push(json!(look_color(dark, i)));
            }
        }
        meta["definition"]["theme"]["palette"] = json!(palette);
        inherit(&mut meta["definition"]["theme"], look(dark));
        if self.native.is_none() {
            self.native = Some(NativeChart::from_snapshot(
                &meta.to_string(),
                &self.data,
                plot.width.round() as u32,
                plot.height.round() as u32,
            )?);
        }
        let layout_time = begin.elapsed().as_secs_f64();
        let native = self.native.as_mut().unwrap();
        native.width = plot.width.round() as u32;
        native.height = plot.height.round() as u32;
        native.set_presentation_paint(&meta["definition"]);
        native.set_presentation_layout(&meta["layout"]);
        native.set_minimum_axis_margins(&[])?;
        let gap = doc.resolved_style_value(plot_id, "--tick-gap");
        let gap = if gap.trim().is_empty() {
            4.0
        } else {
            gap.trim()
                .trim_end_matches("px")
                .parse::<f64>()
                .map_err(|_| "Invalid --tick-gap")?
        };
        if !gap.is_finite() || !(0.0..=100.0).contains(&gap) {
            return Err("Invalid --tick-gap".into());
        }
        let label_node = doc.query_selector("#labels").unwrap().unwrap();
        let mut geometry_time = 0.0;
        let mut passes = 0;
        let (presentation, label_metrics) = loop {
            passes += 1;
            let geometry_start = Instant::now();
            let mut presentation = native.presentation()?;
            geometry_time += geometry_start.elapsed().as_secs_f64();
            // Read presentation styles from zero-size axis probes in the initial
            // document; this does not add another per-label layout pass.
            for label in &mut presentation.labels {
                if label.kind == kvickchart::native::LabelKind::Tick
                    && let Some(axis) = &label.axis
                {
                    let i = meta["definition"]["axes"]
                        .as_array()
                        .unwrap()
                        .iter()
                        .position(|a| a["id"] == axis.axis_id)
                        .unwrap();
                    let node = doc
                        .query_selector(&format!("#tick-style-{i}"))
                        .unwrap()
                        .unwrap();
                    let angle = doc.resolved_style_value(node, "--kvick-tick-angle");
                    if !angle.trim().is_empty() {
                        let value = angle
                            .trim()
                            .strip_suffix("deg")
                            .ok_or("--kvick-tick-angle requires degrees")?
                            .trim()
                            .parse::<f64>()
                            .map_err(|_| "Invalid --kvick-tick-angle")?;
                        if !value.is_finite() {
                            return Err("Invalid --kvick-tick-angle".into());
                        }
                        label.angle = value;
                    }
                }
            }
            let mut placed = labels::LabelLayout::new(&presentation.labels, font);
            doc.mutate()
                .set_inner_html(label_node, &placed.html(&presentation.labels));
            doc.resolve_at_time_origin();
            placed.measure(&doc, &presentation.labels, gap)?;
            if let Some(margins) = placed.margins(&presentation.labels) {
                if passes >= 6 {
                    return Err("Axis text cannot fit within this chart; increase its dimensions or reduce the font size".into());
                }
                native.set_minimum_axis_margins(&margins)?;
                continue;
            }
            doc.mutate()
                .set_inner_html(label_node, &placed.html(&presentation.labels));
            doc.resolve_at_time_origin();
            let metrics = placed.metrics(&presentation.labels);
            break (presentation, metrics);
        };
        let scene = direct::scene_scaled(&presentation, scale);
        let data_rects: std::collections::BTreeMap<_, _> = presentation
            .labels
            .iter()
            .filter_map(|l| l.axis.as_ref().map(|a| (&a.pane_id, a.plot)))
            .collect();
        let legend_bounds = doc
            .query_selector(".legend")
            .ok()
            .flatten()
            .and_then(|id| doc.get_client_bounding_rect(id))
            .map(|r| json!({"x":r.x,"y":r.y,"width":r.width,"height":r.height}));
        let marks_id = doc.query_selector("#marks").unwrap().unwrap();
        // Store the widget after layout; it paints under the CSS-owned labels.
        self.plot = Some(plot);
        let info = json!({"html_layout":layout_time,"native_geometry":geometry_time,"svg_parses":0,"label_layout":label_metrics,"label_layout_passes":passes,"composition":begin.elapsed().as_secs_f64()-layout_time-geometry_time,"plot":{"x":plot.x,"y":plot.y,"width":plot.width,"height":plot.height},"font":font_css,"family":doc.resolved_style_value(probe,"font-family"),"marks_id":marks_id.as_u64()});
        let mut info = info;
        info["data_rects"] = json!(data_rects);
        info["legend"] = json!(legend_bounds);
        Ok((doc, scene, info))
    }
    pub fn pixels(&mut self) -> Result<Vec<u8>> {
        self.pixels_scaled(1.0)
    }
    fn output_size(&self, scale: f64) -> Result<(u32, u32)> {
        if !scale.is_finite() || scale <= 0.0 || scale > 8.0 {
            return Err("Invalid CSS output scale".into());
        }
        let w = (self.width as f64 * scale).round();
        let h = (self.height as f64 * scale).round();
        if w < 1.0 || h < 1.0 || w * h > 64_000_000.0 || w > 65535.0 || h > 65535.0 {
            return Err("CSS output exceeds pixel budget".into());
        }
        Ok((w as u32, h as u32))
    }
    fn pixels_scaled(&mut self, scale: f64) -> Result<Vec<u8>> {
        let (width, height) = self.output_size(scale)?;
        let start = Instant::now();
        let (mut doc, scene, mut metrics) = self.document(scale)?;
        let id = doc.query_selector("#marks").unwrap().unwrap();
        doc.set_custom_widget(id, Box::new(SceneWidget { scene }));
        if self.renderer_size != (width, height) {
            self.renderer.resize(width, height);
            self.renderer_size = (width, height);
        }
        self.renderer.reset();
        let mut rgba = std::mem::take(&mut self.rgba);
        let prepared = start.elapsed().as_secs_f64();
        self.renderer.render_to_vec(
            |p| blitz_paint::paint_scene(p, &mut doc, 1.0, width, height, 0, 0),
            &mut rgba,
        );
        metrics["paint"] = json!(start.elapsed().as_secs_f64() - prepared);
        metrics["total_before_encode"] = json!(start.elapsed().as_secs_f64());
        self.last_metrics = metrics;
        self.doc = Some(doc);
        Ok(rgba)
    }
    pub fn png(&mut self) -> Result<Vec<u8>> {
        self.png_scaled(1.0)
    }
    /// Export the exact CSS/Parley/geometry drawing scene as portable SVG.
    /// Glyph outlines are shared through definitions, so export needs no fonts
    /// on the receiving machine and does not reshape or reposition any text.
    pub fn svg(&mut self) -> Result<Vec<u8>> {
        let start = Instant::now();
        let (mut doc, scene, mut metrics) = self.document(1.0)?;
        let id = doc.query_selector("#marks").unwrap().unwrap();
        doc.set_custom_widget(id, Box::new(SceneWidget { scene }));
        let mut recording = Scene::new();
        let paint = Instant::now();
        blitz_paint::paint_scene(&mut recording, &mut doc, 1.0, self.width, self.height, 0, 0);
        metrics["paint"] = json!(paint.elapsed().as_secs_f64());
        metrics["total_before_encode"] = json!(start.elapsed().as_secs_f64());
        let title = self.metadata["title"].as_str().unwrap_or("");
        let body = doc.query_selector("body").unwrap().unwrap();
        let description = doc.get_node(body).unwrap().text_content();
        let encode = Instant::now();
        let svg = svg::export(&recording, self.width, self.height, title, &description)?;
        metrics["encode"] = json!(encode.elapsed().as_secs_f64());
        metrics["format"] = json!("svg");
        self.last_metrics = metrics;
        self.doc = Some(doc);
        Ok(svg.into_bytes())
    }
    /// Lay out at logical size, then paint vectors and glyphs at the requested DPI.
    pub fn png_scaled(&mut self, scale: f64) -> Result<Vec<u8>> {
        let (width, height) = self.output_size(scale)?;
        let rgba = self.pixels_scaled(scale)?;
        let start = Instant::now();
        let png = encode(&rgba, width, height);
        self.rgba = rgba;
        self.last_metrics["encode"] = json!(start.elapsed().as_secs_f64());
        png
    }
    pub fn zoom(&mut self, x: f64, y: f64, factor: f64) -> Result<()> {
        let p = self.plot.ok_or("Render before input")?;
        self.native.as_mut().unwrap().zoom(x - p.x, y - p.y, factor)
    }
    pub fn pan(&mut self, x: f64, y: f64, dx: f64, dy: f64) {
        if let (Some(p), Some(n)) = (self.plot, self.native.as_mut()) {
            n.pan_at(x - p.x, y - p.y, dx, dy)
        }
    }
    pub fn toggle(&mut self, index: usize) {
        if let Some(n) = self.native.as_mut()
            && let Some((id, _, _)) = n.series().get(index)
        {
            n.toggle(id)
        }
    }
    pub fn legend_hit(&self, x: f64, y: f64) -> Option<usize> {
        let doc = self.doc.as_ref()?;
        for i in 0..self.metadata["definition"]["series"].as_array()?.len() {
            if let Some(id) = doc.query_selector(&format!("#legend-{i}")).ok().flatten() {
                let r = doc.get_client_bounding_rect(id)?;
                if x >= r.x && x <= r.x + r.width && y >= r.y && y <= r.y + r.height {
                    return Some(i);
                }
            }
        }
        None
    }
    pub fn reset(&mut self) {
        if let Some(n) = self.native.as_mut() {
            n.reset()
        }
    }
    pub fn bounds(&self, selector: &str) -> Result<BoundingRect> {
        let doc = self.doc.as_ref().ok_or("Render first")?;
        let id = doc
            .query_selector(selector)
            .map_err(|e| format!("{e:?}"))?
            .ok_or("No matching element")?;
        doc.get_client_bounding_rect(id)
            .ok_or_else(|| "Element has no layout".to_owned())
    }
    pub fn resolved(&self, selector: &str, property: &str) -> Result<String> {
        let doc = self.doc.as_ref().ok_or("Render first")?;
        let id = doc
            .query_selector(selector)
            .map_err(|e| format!("{e:?}"))?
            .ok_or("No matching element")?;
        Ok(doc.resolved_style_value(id, property))
    }
}
/// The PNG row filter that leaves the most zeros, judged by every 16th row.
/// Trying every filter on every row takes longer than drawing the chart.
fn row_filter(pixels: &[u8], stride: usize) -> png::Filter {
    let (mut left, mut above) = (0, 0);
    for pair in pixels.chunks_exact(stride * 2).step_by(8) {
        let (previous, row) = pair.split_at(stride);
        above += row.iter().zip(previous).filter(|(a, b)| a == b).count();
        left += row.iter().zip(&row[4..]).filter(|(a, b)| a == b).count();
    }
    if above > left {
        png::Filter::Up
    } else {
        png::Filter::Sub
    }
}
fn encode(pixels: &[u8], width: u32, height: u32) -> Result<Vec<u8>> {
    // Vello returns premultiplied RGBA; PNG requires straight-alpha samples.
    let mut straight = Vec::new();
    let pixels = if pixels
        .as_chunks::<4>()
        .0
        .iter()
        .any(|p| p[3] > 0 && p[3] < 255)
    {
        straight.extend_from_slice(pixels);
        for p in straight.as_chunks_mut::<4>().0 {
            let a = u32::from(p[3]);
            if a > 0 && a < 255 {
                for v in &mut p[..3] {
                    *v = ((u32::from(*v) * 255 + a / 2) / a).min(255) as u8;
                }
            }
        }
        straight.as_slice()
    } else {
        pixels
    };
    let mut png = Vec::new();
    {
        let mut e = png::Encoder::new(&mut png, width, height);
        e.set_color(png::ColorType::Rgba);
        e.set_depth(png::BitDepth::Eight);
        e.set_compression(png::Compression::Fast);
        e.set_filter(row_filter(pixels, width as usize * 4));
        let mut w = e.write_header().map_err(|e| e.to_string())?;
        w.write_image_data(pixels).map_err(|e| e.to_string())?;
    }
    Ok(png)
}
pub fn render_html(html: &str, width: u32, height: u32) -> Result<(Vec<u8>, String)> {
    let start = Instant::now();
    let mut doc = HtmlDocument::from_html(html, config(width, height));
    doc.resolve_at_time_origin();
    let mut renderer = VelloCpuImageRenderer::new(width, height);
    let mut pixels = Vec::new();
    renderer.render_to_vec(
        |p| blitz_paint::paint_scene(p, &mut doc, 1.0, width, height, 0, 0),
        &mut pixels,
    );
    Ok((
        encode(&pixels, width, height)?,
        json!({"total":start.elapsed().as_secs_f64()}).to_string(),
    ))
}
#[cfg(test)]
mod tests;
