//! Native presentation decorations, projected through the same scales as chart marks.
use super::*;

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Position {
    x: f64,
    y: f64,
    #[serde(default = "paper")]
    x_ref: String,
    #[serde(default = "paper")]
    y_ref: String,
    pane: Option<String>,
}
fn paper() -> String {
    "paper".into()
}
#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Label {
    position: Position,
    text: String,
    size: Option<f64>,
    color: Option<Color>,
    anchor: Option<String>,
    angle: Option<f64>,
    #[serde(default)]
    dx: f64,
    #[serde(default)]
    dy: f64,
    #[serde(default)]
    clip: bool,
    kind: Option<String>,
}
#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Line {
    start: Position,
    end: Position,
    color: Option<Color>,
    width: Option<f64>,
    dash: Option<StrokeDash>,
    #[serde(default = "yes")]
    clip: bool,
}
fn yes() -> bool {
    true
}
#[derive(Default, serde::Deserialize)]
#[serde(deny_unknown_fields)]
struct Decorations {
    #[serde(default)]
    labels: Vec<Label>,
    #[serde(default)]
    lines: Vec<Line>,
}
fn paint(color: Color) -> Result<Color> {
    if color
        .iter()
        .any(|v| !v.is_finite() || !(0.0..=1.0).contains(v))
    {
        Err("Presentation colors must be linear RGBA in [0, 1]".into())
    } else {
        Ok(color)
    }
}
fn project(
    p: &Position,
    chart: &NativeChart,
    layout: &NativePreparedLayout,
) -> Result<([f64; 2], [f64; 4])> {
    let pane = layout
        .panes
        .iter()
        .find(|pane| p.pane.as_ref().is_none_or(|id| *id == pane.pane_id))
        .ok_or("Unknown presentation pane")?;
    let rect = pane.rect;
    let coordinate = |value: f64, reference: &str, dimension: &str| -> Result<f64> {
        if !value.is_finite() {
            return Err("Presentation coordinates must be finite".into());
        }
        let result = match (reference, dimension) {
            ("canvas", "x") => value * f64::from(chart.width),
            ("canvas", _) => (1.0 - value) * f64::from(chart.height),
            ("paper", "x") => rect[0] + value * rect[2],
            ("paper", _) => rect[1] + (1.0 - value) * rect[3],
            _ => {
                let scale = layout
                    .scales
                    .iter()
                    .find(|s| {
                        s.pane_id == pane.pane_id
                            && s.axis_id == reference
                            && s.dimension == dimension
                    })
                    .ok_or("Unknown presentation axis")?;
                interpolate_scale_position(value, scale)
            }
        };
        if !result.is_finite() {
            return Err("Invalid presentation projection".into());
        }
        Ok(result)
    };
    Ok((
        [
            coordinate(p.x, &p.x_ref, "x")?,
            coordinate(p.y, &p.y_ref, "y")?,
        ],
        rect,
    ))
}
fn scissor(rect: [f64; 4]) -> [u32; 4] {
    rect.map(|v| v.max(0.0).round() as u32)
}
pub(super) fn extras(
    chart: &NativeChart,
    layout: &NativePreparedLayout,
) -> Result<(Vec<PresentationPane>, Vec<PresentationLabel>)> {
    let raw = chart
        .metadata
        .get("presentation")
        .cloned()
        .unwrap_or(json!({}));
    let decorations: Decorations = decode(raw)?;
    if decorations.labels.len() > 100_000 || decorations.lines.len() > 100_000 {
        return Err("Native presentation exceeds 100,000 labels or lines".into());
    }
    let mut labels = Vec::new();
    for label in decorations.labels {
        let ([x, y], rect) = project(&label.position, chart, layout)?;
        let size = label.size.unwrap_or(chart.font_size()?);
        let angle = label.angle.unwrap_or(0.0);
        if !size.is_finite()
            || !(1.0..=512.0).contains(&size)
            || !angle.is_finite()
            || !label.dx.is_finite()
            || !label.dy.is_finite()
            || label.text.len() > 10_000
        {
            return Err("Invalid native presentation label".into());
        }
        if label.clip
            && (x < rect[0] || x > rect[0] + rect[2] || y < rect[1] || y > rect[1] + rect[3])
        {
            continue;
        }
        labels.push(PresentationLabel {
            x: x + label.dx,
            y: y + label.dy,
            text: label.text,
            size,
            color: paint(label.color.unwrap_or([0.0, 0.0, 0.0, 1.0]))?,
            angle,
            rotate: angle == -90.0,
            anchor: match label.anchor.as_deref().unwrap_or("middle") {
                "start" => TextAnchor::Start,
                "middle" => TextAnchor::Middle,
                "end" => TextAnchor::End,
                _ => return Err("Invalid native text anchor".into()),
            },
            kind: if label.kind.as_deref() == Some("cell") {
                LabelKind::Cell
            } else {
                LabelKind::Annotation
            },
            axis: None,
        });
    }
    let mut panes: Vec<PresentationPane> = Vec::new();
    for line in decorations.lines {
        let (a, rect) = project(&line.start, chart, layout)?;
        let (b, _) = project(&line.end, chart, layout)?;
        let width = line.width.unwrap_or(1.0);
        if !width.is_finite() || !(0.0..=512.0).contains(&width) {
            return Err("Invalid native line width".into());
        }
        let clip = if line.clip {
            scissor(rect)
        } else {
            [0, 0, chart.width, chart.height]
        };
        if panes.last().is_none_or(|p| p.clip != clip) {
            panes.push(PresentationPane {
                clip,
                shapes: Vec::new(),
            });
        }
        let color = paint(line.color.unwrap_or([0.0, 0.0, 0.0, 1.0]))?;
        let mut elements = vec![
            PathElement::MoveTo(a[0], a[1]),
            PathElement::LineTo(b[0], b[1]),
        ];
        if line.dash.unwrap_or_default() != StrokeDash::Solid {
            let points = [a, b].map(|p| {
                Some(NativeSeriesPixelPoint {
                    source_index: 0,
                    pixel: [p[0] as f32, p[1] as f32],
                })
            });
            let mut segments = Vec::new();
            native_add_styled_clipped_line_path_pixels(
                &mut segments,
                &points,
                [
                    clip[0] as f32,
                    clip[1] as f32,
                    (clip[0] + clip[2]) as f32,
                    (clip[1] + clip[3]) as f32,
                ],
                width as f32,
                color,
                line.dash.unwrap_or_default(),
                LineJoin::Miter,
            );
            elements = segments
                .iter()
                .flat_map(|s| {
                    [
                        PathElement::MoveTo(s.start[0] as f64, s.start[1] as f64),
                        PathElement::LineTo(s.end[0] as f64, s.end[1] as f64),
                    ]
                })
                .collect();
        }
        panes
            .last_mut()
            .unwrap()
            .shapes
            .push(PresentationShape::Path(PresentationPath {
                elements,
                fill: None,
                stroke: Some(PresentationStroke {
                    color,
                    width,
                    join: PresentationJoin::Miter,
                }),
            }));
    }
    Ok((panes, labels))
}
