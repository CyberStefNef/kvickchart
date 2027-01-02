use super::*;

pub(super) fn escape(value: &str) -> String {
    value
        .replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
        .replace('\'', "&apos;")
}
pub(super) fn color(c: Color) -> String {
    let [r, g, b, _] = srgb8(c);
    format!("#{r:02x}{g:02x}{b:02x}")
}
fn text(out: &mut String, x: f64, y: f64, label: &str, size: f64) {
    let _ = write!(
        out,
        "<text x=\"{x:.2}\" y=\"{y:.2}\" font-size=\"{size:.2}\" text-anchor=\"start\">{}</text>",
        escape(label)
    );
}
fn outline(elements: &[PathElement]) -> String {
    let mut path = String::new();
    for element in elements {
        let _ = match *element {
            PathElement::MoveTo(x, y) => write!(path, "M{x:.2},{y:.2}"),
            PathElement::LineTo(x, y) => write!(path, "L{x:.2},{y:.2}"),
            PathElement::QuadTo(x0, y0, x1, y1) => {
                write!(path, "Q{x0:.2},{y0:.2} {x1:.2},{y1:.2}")
            }
            PathElement::Close => write!(path, "Z"),
        };
    }
    path
}
/// The attributes that fill and stroke a shape.
fn paint(fill: Option<Color>, stroke: Option<PresentationStroke>) -> String {
    let mut out = match fill {
        Some(fill) => format!("fill=\"{}\" fill-opacity=\"{:.4}\"", color(fill), fill[3]),
        None => "fill=\"none\"".to_owned(),
    };
    if let Some(stroke) = stroke.filter(|stroke| stroke.width > 0.0) {
        let _ = write!(
            out,
            " stroke=\"{}\" stroke-opacity=\"{:.4}\" stroke-width=\"{:.2}\"",
            color(stroke.color),
            stroke.color[3],
            stroke.width
        );
        if stroke.join == PresentationJoin::Round {
            out.push_str(" stroke-linejoin=\"round\"");
        }
    }
    out
}
/// `fades` counts the gradients of a picture, as each needs a name of its own.
fn draw(out: &mut String, shape: &PresentationShape, fades: &mut usize) {
    let _ = match shape {
        PresentationShape::Tile { rect, fill } => rectangle(out, rect, &paint(Some(*fill), None)),
        PresentationShape::Rect { rect, fill, stroke } => {
            rectangle(out, rect, &paint(Some(*fill), *stroke))
        }
        PresentationShape::Circle {
            center: [x, y],
            radius,
            fill,
            stroke,
        } => write!(
            out,
            "<circle cx=\"{x:.2}\" cy=\"{y:.2}\" r=\"{radius:.2}\" {}/>",
            paint(Some(*fill), Some(*stroke))
        ),
        PresentationShape::Path(path) if path.elements.is_empty() => Ok(()),
        PresentationShape::Path(path) => write!(
            out,
            "<path d=\"{}\" {}/>",
            outline(&path.elements),
            paint(path.fill, path.stroke)
        ),
        PresentationShape::Fade {
            elements,
            fill,
            stops: [from, to],
        } => {
            let paint = color(*fill);
            let [first, last] = [from, to].map(|stop| stop[1] * f64::from(fill[3]));
            let id = *fades;
            *fades += 1;
            write!(
                out,
                "<defs><linearGradient id=\"fade{id}\" gradientUnits=\"userSpaceOnUse\" x1=\"0\" x2=\"0\" y1=\"{:.2}\" y2=\"{:.2}\"><stop stop-color=\"{paint}\" stop-opacity=\"{first:.4}\"/><stop offset=\"1\" stop-color=\"{paint}\" stop-opacity=\"{last:.4}\"/></linearGradient></defs><path d=\"{}\" fill=\"url(#fade{id})\"/>",
                from[0],
                to[0],
                outline(elements)
            )
        }
    };
}
fn rectangle(out: &mut String, [x, y, width, height]: &[f64; 4], paint: &str) -> std::fmt::Result {
    write!(
        out,
        "<rect x=\"{x:.2}\" y=\"{y:.2}\" width=\"{width:.2}\" height=\"{height:.2}\" {paint}/>"
    )
}

pub(super) fn present(
    chart: &NativeChart,
    input: &NativeRenderInput,
    layout: &NativePreparedLayout,
    scene: &PreparedScene,
) -> Result<String> {
    let (w, h) = (chart.width, chart.height);
    let font = chart.font_size()?;
    let mut out = String::with_capacity(scene.raw_points.min(1_000_000) * 16);
    let picture = presentation::present(chart, input, layout, scene)?;
    let bg = picture.background;
    let foreground = if needs_light_text(bg) {
        "#eeeeee"
    } else {
        "#20252b"
    };
    let _ = write!(
        out,
        "<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"{w}\" height=\"{h}\" viewBox=\"0 0 {w} {h}\"><rect width=\"100%\" height=\"100%\" fill=\"{}\" fill-opacity=\"{:.4}\"/><g font-family=\"Familjen Grotesk, sans-serif\" fill=\"{foreground}\">",
        color(bg),
        bg[3]
    );
    if !chart.title.is_empty() {
        text(&mut out, 16.0, font * 1.3, &chart.title, font * 1.15);
    }
    for entry in chart.legend_entries() {
        let LegendEntry { x, y, .. } = entry;
        let definition = &chart.metadata["definition"];
        let paint = match entry.mark {
            LegendMark::Series(index) => NativeChart::explicit_series_color(
                &definition["series"][index],
                &definition["theme"],
            )
            .unwrap_or_else(|| input.theme.palette_color(index)),
            LegendMark::Category(color) => color,
            LegendMark::More => {
                text(&mut out, x, y, &entry.label, font);
                continue;
            }
        };
        let _ = write!(
            out,
            "<g opacity=\"{}\"><rect x=\"{x:.2}\" y=\"{:.2}\" width=\"12\" height=\"8\" fill=\"{}\"/>",
            if entry.visible { "1" } else { "0.35" },
            y - font * 0.65,
            color(paint)
        );
        text(&mut out, x + 18.0, y, &entry.label, font);
        out.push_str("</g>");
    }
    let mut fades = 0;
    for (i, pane) in picture.panes.iter().enumerate() {
        let [x, y, width, height] = pane.clip;
        let _ = write!(
            out,
            "<defs><clipPath id=\"pane{i}\"><rect x=\"{x}\" y=\"{y}\" width=\"{width}\" height=\"{height}\"/></clipPath></defs><g clip-path=\"url(#pane{i})\">"
        );
        for shape in &pane.shapes {
            draw(&mut out, shape, &mut fades);
        }
        out.push_str("</g>");
    }
    for label in picture.labels {
        let anchor = match label.anchor {
            TextAnchor::Start => "start",
            TextAnchor::Middle => "middle",
            TextAnchor::End => "end",
        };
        let _ = write!(
            out,
            "<text x=\"{:.2}\" y=\"{:.2}\" font-size=\"{:.2}\" text-anchor=\"{anchor}\" fill=\"{}\" fill-opacity=\"{:.4}\" transform=\"rotate({:.2} {:.2} {:.2})\">{}</text>",
            label.x,
            label.y,
            label.size,
            color(label.color),
            label.color[3],
            label.angle,
            label.x,
            label.y,
            escape(&label.text)
        );
    }
    out.push_str("</g></svg>");
    Ok(out)
}
