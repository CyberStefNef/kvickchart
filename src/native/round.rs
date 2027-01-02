//! Pies, radars and rings have no axes. A legend names their slices and rings, and the names of a
//! radar stand at its corners. `KvickChart` in packages/react does the same on a page.
use super::presentation::{LabelKind, PresentationLabel, TextAnchor};
use super::*;
use std::f64::consts::{FRAC_PI_2, TAU};

/// Nobody reads more names than that.
const MOST_NAMES: usize = 40;

/// The names in the legend of a chart that colors its categories instead of its series.
pub struct CategoryLegend {
    /// Each with its color, unless the definition leaves that to the default palette.
    pub entries: Vec<(String, Option<[f32; 4]>)>,
    /// How many names the legend leaves out.
    pub more: usize,
}

fn category_name(category: &Value) -> &str {
    category["label"]
        .as_str()
        .or_else(|| category["id"].as_str())
        .or_else(|| category.as_str())
        .unwrap_or("")
}

fn categories<'a>(definition: &'a Value, series: &Value) -> Option<&'a Vec<Value>> {
    definition["axes"]
        .as_array()?
        .iter()
        .find(|axis| axis["id"] == series["xAxis"])?["categories"]
        .as_array()
        .filter(|categories| !categories.is_empty())
}

/// The series that makes a pane round. Such marks share their pane only with their own kind.
pub(super) fn round_series<'a>(definition: &'a Value, pane: &str) -> Option<&'a Value> {
    definition["series"].as_array()?.iter().find(|series| {
        series["pane"] == pane
            && matches!(series["type"].as_str(), Some("pie" | "radar" | "radial"))
    })
}

/// Room on all sides of a round plot: the names of a radar take more than an edge.
pub(super) fn round_margin(series: &Value) -> f64 {
    if series["type"] == "radar" {
        48.0
    } else {
        12.0
    }
}

impl NativeChart {
    /// The slices or rings of `definition`, if they are all it has.
    pub fn category_legend(definition: &Value) -> Option<CategoryLegend> {
        let [series] = definition["series"].as_array()?.as_slice() else {
            return None;
        };
        if !matches!(series["type"].as_str(), Some("pie" | "radial"))
            || series["showLegend"] == false
        {
            return None;
        }
        let categories = categories(definition, series)?;
        let paint = |color: &Value| serde_json::from_value::<[f32; 4]>(color.clone()).ok();
        let own = series["colors"].as_array().filter(|own| !own.is_empty());
        let palette = definition["theme"]["palette"].as_array();
        // As the engine picks it: after the last color of a palette comes the default one.
        let color = |index: usize| match (own, palette) {
            (Some(own), _) => paint(&own[index % own.len()]),
            (None, Some(palette)) => Some(
                palette
                    .get(index)
                    .and_then(paint)
                    .unwrap_or_else(|| Self::default_series_color(index)),
            ),
            _ => None,
        };
        Some(CategoryLegend {
            entries: categories
                .iter()
                .take(MOST_NAMES)
                .enumerate()
                .map(|(index, category)| (category_name(category).to_owned(), color(index)))
                .collect(),
            more: categories.len().saturating_sub(MOST_NAMES),
        })
    }

    /// Whether a snapshot shows a legend: as it says, or if there is more than one thing to name.
    pub fn shows_legend(metadata: &Value) -> bool {
        let definition = &metadata["definition"];
        metadata
            .pointer("/layout/legend")
            .and_then(Value::as_bool)
            .unwrap_or_else(|| {
                definition["series"].as_array().is_some_and(|s| s.len() > 1)
                    || Self::category_legend(definition).is_some()
            })
    }
}

/// The names of the categories around a radar. An axis with an empty list of ticks has none.
pub(super) fn radar_names(
    definition: &Value,
    series: &Value,
    [x, y, width, height]: [f64; 4],
    canvas_width: f64,
    font: f64,
    color: [f32; 4],
) -> Vec<PresentationLabel> {
    let axis = definition["axes"]
        .as_array()
        .and_then(|axes| axes.iter().find(|axis| axis["id"] == series["xAxis"]));
    let silent = axis.is_none_or(|axis| {
        axis["showTickLabels"] == false || axis["tickValues"].as_array().is_some_and(Vec::is_empty)
    });
    let Some(categories) = categories(definition, series).filter(|_| !silent) else {
        return Vec::new();
    };
    let outer = series["outerRadius"].as_f64().unwrap_or(0.8);
    let start = series["startAngle"].as_f64().unwrap_or(-FRAC_PI_2);
    let radius = (width.min(height) * 0.5 - 2.0).max(0.0) * outer + 12.0;
    // Names that lie on top of each other help nobody.
    let room = TAU * radius / categories.len() as f64;
    let every = if room < 24.0 {
        (48.0 / room).ceil() as usize
    } else {
        1
    };
    let shown = categories.len() / every;
    (0..shown)
        .map(|place| {
            let index = place * every;
            let (sin, cos) = (start + TAU * index as f64 / categories.len() as f64).sin_cos();
            let at = x + width * 0.5 + radius * cos;
            let (anchor, free) = if cos.abs() < 0.01 {
                (TextAnchor::Middle, 2.0 * at.min(canvas_width - at))
            } else if cos > 0.0 {
                (TextAnchor::Start, canvas_width - at)
            } else {
                (TextAnchor::End, at)
            };
            PresentationLabel {
                x: at,
                y: y + height * 0.5 + radius * sin + font * 0.35,
                text: shortened(category_name(&categories[index]), free / (font * 0.6)),
                size: font,
                anchor,
                angle: 0.0,
                color,
                kind: LabelKind::Tick,
                // It belongs to a corner, not to the lane of an axis.
                axis: None,
            }
        })
        .collect()
}

/// A name that ends before the picture does.
fn shortened(name: &str, most: f64) -> String {
    let most = (most as usize).max(2);
    if name.chars().count() <= most {
        return name.to_owned();
    }
    let start: String = name.chars().take(most - 1).collect();
    format!("{}…", start.trim_end())
}
