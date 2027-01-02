//! Browser-free presentation shared by Python export and the native window.
//! Uses the same domain resolution, tick generation, reduction and mark geometry as WASM.
use super::*;
use resvg::{tiny_skia, usvg};
use serde_json::{Value, json};
use std::fmt::Write as _;
use std::sync::LazyLock;
mod annotations;
mod format;
mod presentation;
mod round;
mod svg;
pub use presentation::{
    AxisLabelContext, LabelKind, PathElement, Presentation, PresentationJoin, PresentationLabel,
    PresentationPane, PresentationPath, PresentationShape, PresentationStroke, TextAnchor,
};
pub use round::CategoryLegend;
#[cfg(feature = "native-window")]
mod window;
#[cfg(feature = "native-window")]
pub use window::run_window;

pub type Result<T> = std::result::Result<T, String>;
const MAX_PIXELS: u64 = 64_000_000;
pub const MAX_SOURCE_BYTES: usize = 160_000_000;

/// Rust-owned chart. All data, layout, interaction and rendering stay in this process.
pub struct NativeChart {
    metadata: Value,
    store: DataStore,
    fields: Vec<NativeRenderDataField>,
    pub title: String,
    pub width: u32,
    pub height: u32,
    domains: HashMap<String, [f64; 2]>,
    hidden: HashSet<String>,
    text_margins: HashMap<String, [f64; 4]>,
    layout: Option<NativePreparedLayout>,
}

/// What a name in the legend stands for.
enum LegendMark {
    /// Its place among all series, also those that the legend leaves out.
    Series(usize),
    /// A slice or a ring, by its color.
    Category([f32; 4]),
    /// The number of names that are left out.
    More,
}
/// A name in the legend.
#[cfg_attr(not(feature = "native-window"), allow(dead_code))]
struct LegendEntry {
    mark: LegendMark,
    /// Of the series.
    id: String,
    label: String,
    visible: bool,
    x: f64,
    /// Of the baseline.
    y: f64,
    width: f64,
}

/// Complete presentation, including typography, not just a marks canvas.
pub struct Frame {
    pub svg: String,
    pub width: u32,
    pub height: u32,
}

impl Frame {
    pub fn rasterize(&self, scale: f32) -> Result<tiny_skia::Pixmap> {
        check_size(self.width, self.height, scale.into())?;
        let tree = usvg::Tree::from_str(
            &self.svg,
            &usvg::Options {
                font_family: "Familjen Grotesk".into(),
                ..Default::default()
            },
            &usvg::Resolvers {
                font: fonts(),
                ..Default::default()
            },
        )
        .map_err(|e| e.to_string())?;
        let width = (self.width as f32 * scale).round() as u32;
        let height = (self.height as f32 * scale).round() as u32;
        let mut pixels =
            tiny_skia::Pixmap::new(width, height).ok_or("Cannot allocate export image")?;
        resvg::render(
            &tree,
            tiny_skia::Transform::from_scale(scale, scale),
            &mut pixels.as_mut(),
        );
        Ok(pixels)
    }
    pub fn png(&self, scale: f32) -> Result<Vec<u8>> {
        self.rasterize(scale)?
            .encode_png()
            .map_err(|e| e.to_string())
    }
}

/// The limits of every native export, in logical pixels.
pub fn check_size(width: u32, height: u32, scale: f64) -> Result<()> {
    if width < 200
        || height < 80
        || width > 8192
        || height > 8192
        || !scale.is_finite()
        || scale <= 0.0
        || scale > 8.0
        || f64::from(width) * f64::from(height) * scale.powi(2) > MAX_PIXELS as f64
    {
        return Err("Export requires width 200..8192, height 80..8192, scale (0,8], and at most 64 million pixels".into());
    }
    Ok(())
}
/// The limits of a chart, before any of its data is read.
pub fn check_snapshot(metadata: &Value, data_length: usize) -> Result<()> {
    if data_length > MAX_SOURCE_BYTES {
        return Err("Source exceeds 160 MB".into());
    }
    if metadata["version"] != 2 {
        return Err("Unsupported native snapshot version".into());
    }
    let definition = &metadata["definition"];
    if array(definition, "axes")?.len() > 64
        || array(definition, "panes")?.len() > 16
        || array(definition, "series")?.len() > 256
    {
        return Err("Chart definition exceeds native limits".into());
    }
    for series in array(definition, "series")? {
        string(series, "id")?;
    }
    Ok(())
}
/// A linear color as the sRGB bytes that every export writes.
pub fn srgb8([red, green, blue, alpha]: Color) -> [u8; 4] {
    let byte = |v: f32| (v.clamp(0.0, 1.0) * 255.0).round() as u8;
    let encoded = |v: f32| {
        byte(if v <= 0.0031308 {
            v * 12.92
        } else {
            1.055 * v.powf(1.0 / 2.4) - 0.055
        })
    };
    [encoded(red), encoded(green), encoded(blue), byte(alpha)]
}
/// How light a linear color is on white, which shows through where it is transparent.
pub fn lightness([red, green, blue, alpha]: Color) -> f32 {
    (red * 0.2126 + green * 0.7152 + blue * 0.0722) * alpha + 1.0 - alpha
}
/// Whether dark text would be hard to read on a background.
pub fn needs_light_text(background: Color) -> bool {
    lightness(background) < 0.4
}
/// Only the fonts that come along, so that a chart looks the same on every computer. The second
/// has characters that the first lacks.
fn fonts() -> &'static usvg::FontdbResolver {
    static FONTS: LazyLock<usvg::FontdbResolver> = LazyLock::new(|| {
        usvg::FontdbResolver::new(|| {
            let mut fonts = usvg::fontdb::Database::new();
            fonts.load_font_data(include_bytes!("native/FamiljenGrotesk.ttf").to_vec());
            fonts
                .load_font_data(include_bytes!("native/AtkinsonHyperlegible-Regular.ttf").to_vec());
            fonts.set_sans_serif_family("Familjen Grotesk");
            fonts
        })
    });
    &FONTS
}
fn array<'a>(v: &'a Value, key: &str) -> Result<&'a Vec<Value>> {
    v.get(key)
        .and_then(Value::as_array)
        .ok_or_else(|| format!("Missing array {key}"))
}
fn string(v: &Value, key: &str) -> Result<String> {
    v.get(key)
        .and_then(Value::as_str)
        .filter(|s| !s.is_empty())
        .map(str::to_owned)
        .ok_or_else(|| format!("Missing string {key}"))
}
fn number(v: &Value, key: &str, fallback: f64) -> f64 {
    v.get(key).and_then(Value::as_f64).unwrap_or(fallback)
}
fn decode<T: serde::de::DeserializeOwned>(value: Value) -> Result<T> {
    serde_json::from_value(value).map_err(|e| e.to_string())
}

impl NativeChart {
    /// Accept the versioned Python snapshot directly: metadata JSON and packed LE column bytes.
    /// No JS, JSON numeric arrays, base64, subprocess or browser is involved.
    pub fn from_snapshot(metadata: &str, bytes: &[u8], width: u32, height: u32) -> Result<Self> {
        check_size(width, height, 1.0)?;
        let mut metadata: Value = serde_json::from_str(metadata).map_err(|e| e.to_string())?;
        check_snapshot(&metadata, bytes.len())?;
        let definition = &metadata["definition"];
        for axis in array(definition, "axes")? {
            if ["tickSize", "titleSize", "tickAngle"]
                .iter()
                .any(|key| axis.get(*key).is_some())
            {
                return Err("Axis text styling belongs in CSS; tickSize/titleSize/tickAngle are unsupported chart fields".into());
            }
        }
        let mut store = DataStore::default();
        let mut fields = Vec::new();
        let mut offset = 0;
        let mut count = 0;
        for col in array(&metadata, "columns")? {
            let name = string(col, "name")?;
            if store.columns.contains_key(&name) {
                return Err("Duplicate source column".into());
            }
            let len = col["length"].as_u64().ok_or("Invalid column length")? as usize;
            if len > 20_000_000 {
                return Err("Column exceeds 20 million values".into());
            }
            let kind = string(col, "kind")?;
            let (column, kind, start, step) = if kind == "range" {
                let start = number(col, "start", f64::NAN);
                let step = number(col, "step", f64::NAN);
                if !start.is_finite()
                    || !step.is_finite()
                    || !(start + step * len.saturating_sub(1) as f64).is_finite()
                {
                    return Err("Invalid range".into());
                }
                (
                    StoredColumn::Range {
                        start,
                        step,
                        length: len,
                        revision: 1,
                    },
                    "range",
                    Some(start),
                    Some(step),
                )
            } else {
                count += len;
                if count > 20_000_000 {
                    return Err("Chart exceeds 20 million stored values".into());
                }
                let at = col["offset"].as_u64().ok_or("Invalid column offset")? as usize;
                let length = col["byteLength"].as_u64().ok_or("Invalid byte length")? as usize;
                if at != offset {
                    return Err("Noncontiguous source columns".into());
                }
                let end = at.checked_add(length).ok_or("Column length overflow")?;
                let data = bytes.get(at..end).ok_or("Truncated column data")?;
                offset = end;
                let values = if kind == "numeric" {
                    if length != len.checked_mul(8).ok_or("Column length overflow")? {
                        return Err("Invalid numeric byte length".into());
                    }
                    let values: Vec<f64> = data
                        .as_chunks()
                        .0
                        .iter()
                        .map(|bytes| f64::from_le_bytes(*bytes))
                        .collect();
                    if values.iter().any(|v| v.is_infinite()) {
                        return Err("Infinite source values are not supported".into());
                    }
                    values
                } else if kind == "text" {
                    let labels: Vec<Option<String>> =
                        serde_json::from_slice(data).map_err(|e| e.to_string())?;
                    if labels.len() != len {
                        return Err("Invalid categorical byte count".into());
                    }
                    let mut dictionary = Vec::new();
                    let mut index = HashMap::new();
                    // Preserve the explicit axis dictionary rather than sorting observations.
                    if let Some(axis) = array(definition, "axes")?.iter().find(|axis| {
                        axis["type"] == "category"
                            && array(definition, "series").unwrap().iter().any(|s| {
                                (s["x"] == name && s["xAxis"] == axis["id"])
                                    || (s["y"] == name && s["yAxis"] == axis["id"])
                            })
                    }) {
                        for category in array(axis, "categories")? {
                            let label = category
                                .as_str()
                                .or_else(|| category["id"].as_str())
                                .ok_or("Invalid category identity")?
                                .to_owned();
                            index.insert(label.clone(), dictionary.len());
                            dictionary.push(label)
                        }
                    }
                    let mut values = Vec::with_capacity(len);
                    for label in labels {
                        values.push(match label {
                            None => f64::NAN,
                            Some(label) => {
                                let next = index.len();
                                let i = *index.entry(label.clone()).or_insert_with(|| {
                                    dictionary.push(label);
                                    next
                                });
                                i as f64
                            }
                        })
                    }
                    values
                } else {
                    return Err(format!("Unsupported column kind {kind}"));
                };
                (
                    StoredColumn::Numeric {
                        values: Arc::new(
                            NumericValues::try_from(values.as_slice()).map_err(|_| MEMORY_FULL)?,
                        ),
                        revision: 1,
                    },
                    "numeric",
                    None,
                    None,
                )
            };
            fields.push(NativeRenderDataField {
                field_id: name.clone(),
                kind: kind.into(),
                length: len,
                start,
                step,
            });
            store.columns.insert(name, column);
        }
        if offset != bytes.len() {
            return Err("Unexpected trailing source bytes".into());
        }
        for series in metadata["definition"]["series"].as_array_mut().unwrap() {
            let transforms: Vec<NativeDataTransform> =
                decode(series.get("transforms").cloned().unwrap_or(json!([])))?;
            if transforms.is_empty() {
                continue;
            }
            if !["line", "scatter", "bar", "area"].contains(&series["type"].as_str().unwrap_or(""))
                || series.get("baselineField").is_some()
                || series.get("colorField").is_some()
                || series.get("pointStyleField").is_some()
                || series["pointStyles"]
                    .as_array()
                    .is_some_and(|styles| !styles.is_empty())
            {
                return Err(
                    "Transforms on auxiliary mark channels require materialized source columns"
                        .into(),
                );
            }
            let pair = store
                .transform_pair(&string(series, "x")?, &string(series, "y")?, &transforms)
                .map_err(|e| e.to_string())?;
            count += pair.x.len() + pair.y.len();
            if count > 20_000_000 {
                return Err("Transformed chart exceeds 20 million stored values".into());
            }
            let provenance = Arc::new(pair.provenance);
            for (channel, values) in [("x", pair.x), ("y", pair.y)] {
                let mut name = format!("__native_{}_{}", string(series, "id")?, channel);
                while store.columns.contains_key(&name) {
                    name.push('_');
                }
                fields.push(NativeRenderDataField {
                    field_id: name.clone(),
                    kind: "numeric".into(),
                    length: values.len(),
                    start: None,
                    step: None,
                });
                store.columns.insert(
                    name.clone(),
                    StoredColumn::Numeric {
                        values: Arc::new(
                            NumericValues::try_from(values.as_slice()).map_err(|_| MEMORY_FULL)?,
                        ),
                        revision: 1,
                    },
                );
                store.provenance.insert(name.clone(), provenance.clone());
                series[channel] = json!(name);
            }
        }
        let title = metadata["title"].as_str().unwrap_or("").to_owned();
        let mut domains = HashMap::new();
        let mut hidden = HashSet::new();
        if let Some(states) = metadata
            .pointer("/initialState/axisDomains")
            .and_then(Value::as_object)
        {
            for (id, state) in states {
                if state["source"] == "fixed" {
                    domains.insert(id.clone(), decode(state["domain"].clone())?);
                }
            }
        }
        if let Some(states) = metadata
            .pointer("/initialState/seriesVisibility")
            .and_then(Value::as_object)
        {
            for (id, state) in states {
                if state == false {
                    hidden.insert(id.clone());
                }
            }
        }
        Ok(Self {
            metadata,
            store,
            fields,
            title,
            width,
            height,
            domains,
            hidden,
            text_margins: HashMap::new(),
            layout: None,
        })
    }

    /// Build from ordinary Rust numeric columns and the shared chart definition.
    pub fn from_columns(
        definition: &str,
        columns: Vec<(String, Vec<f64>)>,
        title: &str,
        width: u32,
        height: u32,
    ) -> Result<Self> {
        let definition: Value = serde_json::from_str(definition).map_err(|e| e.to_string())?;
        let mut bytes = Vec::new();
        let mut descriptors = Vec::new();
        for (name, values) in columns {
            let offset = bytes.len();
            let length = values.len();
            if length > 20_000_000
                || bytes.len().saturating_add(length.saturating_mul(8)) > MAX_SOURCE_BYTES
            {
                return Err("Native source exceeds size limits".into());
            }
            for value in values {
                bytes.extend_from_slice(&value.to_le_bytes());
            }
            descriptors.push(json!({"name":name,"kind":"numeric","length":length,"offset":offset,"byteLength":length*8}));
        }
        Self::from_snapshot(
            &json!({"version":2,"definition":definition,"columns":descriptors,"title":title})
                .to_string(),
            &bytes,
            width,
            height,
        )
    }

    pub fn reset(&mut self) {
        self.domains.clear();
        if let Some(axes) = self.metadata["definition"]["axes"].as_array() {
            for axis in axes {
                if let (Some(id), Ok(domain)) = (
                    axis["id"].as_str(),
                    decode::<[f64; 2]>(axis["resetDomain"].clone()),
                ) {
                    self.domains.insert(id.to_owned(), domain);
                }
            }
        }
    }
    pub fn series(&self) -> Vec<(String, String, bool)> {
        self.metadata["definition"]["series"]
            .as_array()
            .unwrap()
            .iter()
            .map(|s| {
                let id = s["id"].as_str().unwrap().to_owned();
                (
                    id.clone(),
                    s["label"].as_str().unwrap_or(&id).to_owned(),
                    !self.hidden.contains(&id),
                )
            })
            .collect()
    }
    pub fn toggle(&mut self, id: &str) {
        if !self.hidden.remove(id) {
            self.hidden.insert(id.into());
        }
    }

    fn pane_margins(
        &self,
        pane: &NativeRenderPane,
        axes: &[NativeRenderAxis],
        font: f64,
    ) -> Result<[f64; 4]> {
        let layout = &self.metadata["layout"];
        let ids: HashSet<_> = pane.x_axes.iter().chain(pane.y_axes.iter()).collect();
        let margin = |side: &str, fallback: f64| -> Result<f64> {
            let v = layout["paneMargins"][&pane.id][side]
                .as_f64()
                .or_else(|| layout["margin"][side].as_f64())
                .unwrap_or(fallback);
            if !v.is_finite() || !(0.0..=500.0).contains(&v) {
                Err("Invalid pane margin".into())
            } else {
                Ok(v)
            }
        };
        let lane = |side: &str| {
            axes.iter()
                .filter(|a| ids.contains(&a.id) && a.side == side)
                .count() as f64
        };
        let minimum = self.text_margins.get(&pane.id).copied().unwrap_or([0.0; 4]);
        let round =
            round::round_series(&self.metadata["definition"], &pane.id).map(round::round_margin);
        let room = |edge: f64, lanes: f64| round.unwrap_or(edge + lanes);
        let left = margin("left", room(10.0, lane("left") * font * 4.5))?.max(minimum[0]);
        let right = margin("right", room(12.0, lane("right") * font * 4.5))?.max(minimum[1]);
        let top = margin("top", room(12.0, lane("top") * font * 3.0))?.max(minimum[2]);
        let bottom = margin("bottom", room(10.0, lane("bottom") * font * 3.0))?.max(minimum[3]);
        Ok([left, right, top, bottom])
    }

    fn input(&self) -> Result<NativeRenderInput> {
        let definition = &self.metadata["definition"];
        let mut axes = Vec::new();
        let mut domains = HashMap::new();
        for raw in array(definition, "axes")? {
            let id = string(raw, "id")?;
            let dimension = string(raw, "dimension")?;
            let kind = raw["type"].as_str().unwrap_or("number");
            let category_count = raw["categories"].as_array().map(Vec::len);
            let zone = raw.pointer("/format/timeZone").and_then(Value::as_str);
            if let Some(zone) = zone
                && zone.parse::<chrono_tz::Tz>().is_err()
            {
                return Err(format!("Unknown IANA time zone {zone}"));
            }
            let scale = raw
                .get("scale")
                .cloned()
                .unwrap_or_else(|| json!({"type":if kind=="time" {"time"}else{"linear"}}));
            let axis: NativeRenderAxis = decode(
                json!({"id":id,"dimension":dimension,"type":kind,"side":raw["side"].as_str().unwrap_or(if dimension=="x" {"bottom"}else{"left"}),"label":raw["label"],"tickCount":raw["tickCount"],"tickValues":raw["tickValues"],"rangePadding":raw["rangePadding"],"categoryCount":category_count,"scale":scale,"timeZone":zone,"zeroLine":if raw["zeroLine"]==false {Value::Null}else{raw["zeroLine"].clone()},"constrainToData":raw["constrainToData"].as_bool().unwrap_or(false),"resetDomain":raw["resetDomain"]}),
            )?;
            let fixed = self.domains.get(&id).copied();
            domains.insert(
                id,
                NativeResolvedAxisDomain {
                    source: if fixed.is_some() { "fixed" } else { "data" }.into(),
                    domain: fixed.unwrap_or_else(|| {
                        if kind == "category" {
                            [-0.5, category_count.unwrap_or(1).max(1) as f64 - 0.5]
                        } else {
                            [0.0, 1.0]
                        }
                    }),
                    source_detail: None,
                    contributors: Vec::new(),
                    data_domain: None,
                },
            );
            axes.push(axis);
        }
        let panes: Vec<NativeRenderPane> = array(definition, "panes")?
            .iter()
            .map(|p| decode(p.clone()))
            .collect::<Result<_>>()?;
        if panes.is_empty() {
            return Err("Native presentation requires at least one pane".into());
        }
        let layout = &self.metadata["layout"];
        let horizontal = layout["direction"] == "horizontal";
        let gap = number(layout, "gap", 20.0);
        if !gap.is_finite() || !(0.0..=200.0).contains(&gap) {
            return Err("Invalid pane gap".into());
        }
        let weights: Vec<f64> = panes
            .iter()
            .map(|p| layout["paneWeights"][&p.id].as_f64().unwrap_or(1.0))
            .collect();
        if weights.iter().any(|w| !w.is_finite() || *w <= 0.0) {
            return Err("Invalid pane weight".into());
        }
        let font = self.font_size()?;
        let header = self
            .legend_entries()
            .last()
            .map(|entry| entry.y + font * 0.7)
            .unwrap_or_else(|| {
                if self.title.is_empty() {
                    0.0
                } else {
                    font * 1.8
                }
            });
        let total: f64 = weights.iter().sum();
        let margins = panes
            .iter()
            .map(|pane| self.pane_margins(pane, &axes, font))
            .collect::<Result<Vec<_>>>()?;
        let shared = layout["sharedMargins"] == true;
        let mut shared_edges = [0.0_f64; 4];
        let gaps: Vec<f64> = if shared {
            for m in &margins {
                shared_edges[0] = shared_edges[0].max(m[0]);
                shared_edges[1] = shared_edges[1].max(m[1]);
            }
            shared_edges[2] = margins[0][2];
            shared_edges[3] = margins.last().unwrap()[3];
            margins
                .windows(2)
                .map(|m| gap.max(m[0][3] + m[1][2]))
                .collect()
        } else {
            vec![gap; panes.len() - 1]
        };
        let shared_available = f64::from(self.height)
            - header
            - shared_edges[2]
            - shared_edges[3]
            - gaps.iter().sum::<f64>();
        let mut consumed = 0.0;
        let mut gap_offset = 0.0;
        let mut rects = Vec::new();
        for (index, pane) in panes.iter().enumerate() {
            let [left, right, top, bottom] = margins[index];
            let available = if horizontal {
                f64::from(self.width)
            } else {
                f64::from(self.height) - header
            } - gap * (panes.len() - 1) as f64;
            let position = available * consumed / total + gap * index as f64;
            let extent = available * weights[index] / total;
            consumed += weights[index];
            let rect = if shared && !horizontal {
                NativeRenderPlotRect {
                    pane_id: pane.id.clone(),
                    x: shared_edges[0],
                    y: header
                        + shared_edges[2]
                        + shared_available * (consumed - weights[index]) / total
                        + gap_offset,
                    width: f64::from(self.width) - shared_edges[0] - shared_edges[1],
                    height: shared_available * weights[index] / total,
                }
            } else {
                NativeRenderPlotRect {
                    pane_id: pane.id.clone(),
                    x: left + if horizontal { position } else { 0.0 },
                    y: header + top + if horizontal { 0.0 } else { position },
                    width: if horizontal {
                        extent
                    } else {
                        f64::from(self.width)
                    } - left
                        - right,
                    height: if horizontal {
                        f64::from(self.height) - header
                    } else {
                        extent
                    } - top
                        - bottom,
                }
            };
            gap_offset += gaps.get(index).copied().unwrap_or(0.0);
            if rect.width < 10.0 || rect.height < 10.0 {
                return Err("Chart is too small for its panes, margins and font size".into());
            }
            rects.push(rect);
        }
        let mut series = Vec::new();
        for s in array(definition, "series")? {
            let id = string(s, "id")?;
            let x = string(s, "x")?;
            let y = string(s, "y")?;
            let length = self
                .store
                .columns
                .get(&x)
                .ok_or("Missing x column")?
                .length();
            if self
                .store
                .columns
                .get(&y)
                .ok_or("Missing y column")?
                .length()
                != length
            {
                return Err("Series columns have different lengths".into());
            }
            let mut value = json!({"id":id,"type":s["type"],"pane":s["pane"],"x":x,"y":y,"xAxis":s["xAxis"],"yAxis":s["yAxis"],"length":length,"visible":!self.hidden.contains(&id),"color":s["color"],"opacity":s["opacity"],"stroke":s.get("stroke").cloned().unwrap_or(json!({})),"fill":s.get("fill").cloned().unwrap_or(json!({})),"marker":if s["type"]=="line" {s.get("markers").filter(|m|m.is_object()).cloned().unwrap_or(json!({}))}else{s.get("marker").cloned().unwrap_or(json!({}))},"showMarkers":s["type"]=="line" && s["markers"].is_object(),"width":s["width"],"baseline":s["baseline"],"baselineField":s["baselineField"],"curve":s["curve"].as_str().unwrap_or("linear"),"options":if ["line","scatter","area"].contains(&s["type"].as_str().unwrap_or("")){Value::Null}else{s.clone()}});
            value["pointStyles"] = s.get("pointStyles").cloned().unwrap_or(json!([]));
            let mut decoded: NativeRenderSeries = decode(value)?;
            if let Some(field) = s["pointStyleField"].as_str() {
                if !decoded.point_styles.is_empty() {
                    return Err("Use pointStyles or pointStyleField, not both".into());
                }
                let codes = self
                    .store
                    .columns
                    .get(field)
                    .ok_or("Missing point-style index column")?;
                if codes.length() != length {
                    return Err("Point-style indices must match source rows".into());
                }
                let palette: Vec<NativePointStyle> = decode(s["pointStylePalette"].clone())?;
                decoded.point_styles = (0..length)
                    .map(|i| {
                        let code = codes.value_at(i);
                        if !code.is_finite()
                            || code < 0.0
                            || code.fract() != 0.0
                            || code >= palette.len() as f64
                        {
                            return Err("Invalid point-style palette index".to_owned());
                        }
                        Ok(palette[code as usize].clone())
                    })
                    .collect::<Result<_>>()?;
            }
            series.push(decoded);
        }
        Ok(NativeRenderInput {
            reveal: None,
            surface: Some(NativeRenderSurface {
                width: self.width as f64,
                height: self.height as f64,
                device_pixel_ratio: 1.0,
            }),
            data: NativeRenderData {
                row_count: self.fields.iter().map(|f| f.length).max().unwrap_or(0),
                arriving: false,
                fields: self.fields.clone(),
            },
            axes,
            panes,
            series_visibility: series.iter().map(|s| (s.id.clone(), s.visible)).collect(),
            series,
            plot_rects: rects,
            axis_domains: domains,
            theme: decode(definition.get("theme").cloned().unwrap_or(json!({})))?,
        }
        .with_theme())
    }
    fn legend_entries(&self) -> Vec<LegendEntry> {
        if !self.legend() {
            return Vec::new();
        }
        let font = self.font_size().unwrap_or(14.0);
        let mut x = 16.0;
        let mut y = if self.title.is_empty() {
            font * 1.2
        } else {
            font * 3.0
        };
        let definition = &self.metadata["definition"];
        let mut more = 0;
        let names: Vec<(LegendMark, String, String, bool)> =
            if let Some(legend) = Self::category_legend(definition) {
                more = legend.more;
                legend
                    .entries
                    .into_iter()
                    .enumerate()
                    .map(|(index, (name, color))| {
                        let color = color.unwrap_or_else(|| Self::default_series_color(index));
                        (LegendMark::Category(color), String::new(), name, true)
                    })
                    .collect()
            } else {
                self.series()
                    .into_iter()
                    .enumerate()
                    .filter(|(_, (id, ..))| {
                        !definition["series"].as_array().is_some_and(|series| {
                            series
                                .iter()
                                .any(|s| s["id"] == *id && s["showLegend"] == false)
                        })
                    })
                    .map(|(index, (id, label, visible))| {
                        (LegendMark::Series(index), id, label, visible)
                    })
                    .collect()
            };
        let right = f64::from(self.width) - 16.0;
        let room = |label: &str| font * (label.chars().count() as f64 * 0.6 + 3.0);
        let mut result: Vec<LegendEntry> = Vec::new();
        let mut names = names.into_iter();
        while let Some((mark, id, label, visible)) = names.next() {
            let width = room(&label);
            if x + width > right && x > 16.0 {
                if y + font * 2.1 > f64::from(self.height) / 3.0 {
                    // The marks need the rest of the picture.
                    more += names.len() + 1;
                    break;
                }
                x = 16.0;
                y += font * 1.4;
            }
            result.push(LegendEntry {
                mark,
                id,
                label,
                visible,
                x,
                y,
                width,
            });
            x += width;
        }
        if more > 0 {
            let text = |more: usize| format!("and {more} more");
            // It takes the place of names that leave it no room in the last row.
            while x + room(&text(more)) > right
                && let Some(last) = result.pop_if(|last| last.x > 16.0)
            {
                more += 1;
                x = last.x;
            }
            let label = text(more);
            result.push(LegendEntry {
                mark: LegendMark::More,
                id: String::new(),
                width: room(&label),
                label,
                visible: true,
                x,
                y,
            });
        }
        result
    }
    #[cfg(feature = "native-window")]
    fn legend_hit(&self, x: f64, y: f64) -> Option<String> {
        self.legend_entries()
            .into_iter()
            .filter(|entry| matches!(entry.mark, LegendMark::Series(_)))
            .find(|entry| {
                x >= entry.x
                    && x <= entry.x + entry.width
                    && y >= entry.y - self.font_size().unwrap_or(14.0)
                    && y <= entry.y + 4.0
            })
            .map(|entry| entry.id)
    }
    fn legend(&self) -> bool {
        Self::shows_legend(&self.metadata)
    }
    fn font_size(&self) -> Result<f64> {
        let size = number(&self.metadata["layout"], "fontSize", 14.0);
        if !(8.0..=64.0).contains(&size) {
            return Err("fontSize must be 8..64".into());
        }
        Ok(size)
    }

    fn prepare_scene(
        &mut self,
    ) -> Result<(NativeRenderInput, NativePreparedLayout, PreparedScene)> {
        check_size(self.width, self.height, 1.0)?;
        let input = self.input()?;
        let (_, layout) = native_layout::validate_and_prepare_native_render_input(
            &input,
            &self.store,
            self.layout.as_ref(),
        )
        .map_err(|e| e.to_string())?;
        let metrics = RenderMetrics::new(self.width, self.height, 1.0);
        let mut builder = NativeSceneBuilder::for_viewport(&layout, metrics);
        while !builder
            .step(&layout, &self.store)
            .map_err(|e| e.to_string())?
        {}
        Ok((input, layout, builder.scene))
    }

    /// Minimum measured text margins per pane, in logical pixels, ordered
    /// left/right/top/bottom. These augment configured margins without changing
    /// data domains or navigation state. An empty list clears the measurements.
    pub fn set_minimum_axis_margins(&mut self, margins: &[(String, [f64; 4])]) -> Result<()> {
        if margins.iter().any(|(_, sides)| {
            sides
                .iter()
                .any(|v| !v.is_finite() || !(0.0..=500.0).contains(v))
        }) {
            return Err("Axis text requires invalid or excessive margins".into());
        }
        self.text_margins = margins.iter().cloned().collect();
        Ok(())
    }

    /// The color that a definition gives the marks of a series, for its legend. It follows
    /// `primarySeriesColor` in packages/core/src/state.ts.
    pub fn explicit_series_color(series: &Value, theme: &Value) -> Option<[f32; 4]> {
        let theme = &theme["marks"];
        let (own, base) = match series["type"].as_str() {
            Some("line") => ("/stroke/color", "/line/stroke/color"),
            Some("radar") => ("/stroke/color", ""),
            Some("scatter") => ("/marker/fill/color", "/scatter/marker/fill/color"),
            Some("bar" | "interval" | "polar-bar") => ("/fill/color", "/bar/fill/color"),
            Some("boxplot" | "errorbar") => ("/color", "/bar/fill/color"),
            Some("area") => ("/fill/color", "/area/fill/color"),
            _ => ("/color", ""),
        };
        let last = if series["type"] == "radar" {
            series.pointer("/fill/color")
        } else {
            theme.pointer(base)
        };
        [series.pointer(own), series.get("color"), last]
            .into_iter()
            .flatten()
            .find_map(|color| serde_json::from_value(color.clone()).ok())
    }

    /// The color of a series that neither it nor the theme gives one.
    pub fn default_series_color(index: usize) -> [f32; 4] {
        crate::chart::ThemeSpec::default().palette_color(index)
    }

    /// Update resolved paint without decoding data or resetting navigation/visibility.
    pub fn set_presentation_paint(&mut self, definition: &Value) {
        self.metadata["definition"]["theme"] = definition["theme"].clone();
    }

    /// Update presentation-owned layout after CSS reflow, preserving the data,
    /// visibility and navigation state (e.g. when a bottom legend wraps).
    pub fn set_presentation_layout(&mut self, layout: &Value) {
        self.metadata["layout"] = layout.clone();
    }

    /// Typed geometry and axis labels for native presentation backends, without SVG.
    pub fn presentation(&mut self) -> Result<Presentation> {
        let (input, layout, scene) = self.prepare_scene()?;
        let output = presentation::present(self, &input, &layout, &scene)?;
        self.layout = Some(layout);
        Ok(output)
    }

    pub fn frame(&mut self) -> Result<Frame> {
        let (input, layout, scene) = self.prepare_scene()?;
        let output = svg::present(self, &input, &layout, &scene)?;
        self.layout = Some(layout);
        Ok(Frame {
            svg: output,
            width: self.width,
            height: self.height,
        })
    }

    fn navigate(&mut self, request: NativeAxisDomainProposalRequest) {
        let Some(layout) = &self.layout else { return };
        let result = native_layout::native_axis_domain_proposal(layout, &mut None, &request);
        for axis in result.axes {
            match axis.next {
                NativeAxisDomainProposalNext::Fixed { domain } => {
                    self.domains.insert(axis.axis_id, domain);
                }
                NativeAxisDomainProposalNext::Data => {
                    self.domains.remove(&axis.axis_id);
                }
            }
        }
    }
    /// Same cursor anchoring, scale transforms and constraints as the browser renderer.
    pub fn zoom(&mut self, x: f64, y: f64, factor: f64) -> Result<()> {
        if !factor.is_finite() || factor <= 0.0 {
            return Err("Invalid zoom factor".into());
        }
        let basis = self
            .layout
            .as_ref()
            .map(|l| {
                l.scales
                    .iter()
                    .map(|a| (a.axis_id.clone(), a.domain))
                    .collect()
            })
            .unwrap_or_default();
        let mode = self
            .metadata
            .pointer("/interaction/wheelZoomMode")
            .and_then(Value::as_str)
            .unwrap_or("xy")
            .to_owned();
        self.navigate(NativeAxisDomainProposalRequest::Wheel {
            basis,
            x,
            y,
            delta_y: factor.ln() * 1000.0,
            delta_mode: Some(0.0),
            mode: Some(mode),
            target: None,
        });
        Ok(())
    }
    pub fn pan_at(&mut self, x: f64, y: f64, dx: f64, dy: f64) {
        let mode = self
            .metadata
            .pointer("/interaction/dragPanMode")
            .and_then(Value::as_str)
            .unwrap_or("xy")
            .to_owned();
        self.navigate(NativeAxisDomainProposalRequest::Pan {
            interaction_id: None,
            start_x: x - dx,
            start_y: y - dy,
            x,
            y,
            mode: Some(mode),
            target: None,
        });
    }
    pub fn pan(&mut self, dx: f64, dy: f64) {
        if let Some(pane) = self.layout.as_ref().and_then(|l| l.panes.first()) {
            let x = pane.rect[0] + pane.rect[2] * 0.5;
            let y = pane.rect[1] + pane.rect[3] * 0.5;
            self.pan_at(x, y, dx, dy);
        }
    }
    /// Indexed source observations under a native pointer; render before querying.
    pub fn hover(&self, x: f64, y: f64) -> Vec<(String, f64, f64)> {
        let Some(layout) = &self.layout else {
            return Vec::new();
        };
        crate::native_picking::native_pick(
            layout,
            &self.store,
            x,
            y,
            NativePickOptions {
                mode: "auto".into(),
                scope: crate::native_picking::default_native_pick_scope(),
                tolerance_px: Some(12.0),
            },
        )
        .items
        .into_iter()
        .take(6)
        .map(|item| (item.series_id, item.x, item.y))
        .collect()
    }

    pub fn select(&mut self, start: [f64; 2], end: [f64; 2]) {
        self.navigate(NativeAxisDomainProposalRequest::Select {
            start_x: start[0],
            start_y: start[1],
            x: end[0],
            y: end[1],
            mode: Some("xy".into()),
            target: None,
        });
    }
}

#[cfg(test)]
mod tests;
