use super::*;

pub(super) fn escape(value: &str) -> String {
    value
        .replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
        .replace('\'', "&apos;")
}
fn color(c: Color) -> String {
    fn channel(v: f32) -> u8 {
        let v = v.clamp(0.0, 1.0);
        ((if v <= 0.0031308 {
            v * 12.92
        } else {
            1.055 * v.powf(1.0 / 2.4) - 0.055
        }) * 255.0)
            .round() as u8
    }
    format!(
        "#{:02x}{:02x}{:02x}",
        channel(c[0]),
        channel(c[1]),
        channel(c[2])
    )
}
fn point(p: [f32; 2], w: u32, h: u32) -> [f32; 2] {
    [(p[0] + 1.0) * 0.5 * w as f32, (1.0 - p[1]) * 0.5 * h as f32]
}
fn text(out: &mut String, x: f64, y: f64, label: &str, size: f64, anchor: &str, rotate: bool) {
    let _ = write!(
        out,
        "<text x=\"{x:.2}\" y=\"{y:.2}\" font-size=\"{size:.2}\" text-anchor=\"{anchor}\"{}>{}</text>",
        if rotate {
            format!(" transform=\"rotate(-90 {x:.2} {y:.2})\"")
        } else {
            String::new()
        },
        escape(label)
    );
}
fn solids(out: &mut String, scene: &PreparedScene, range: Range<usize>, w: u32, h: u32) {
    let vertices = &scene.solid_vertices[range];
    let mut i = 0;
    while i + 2 < vertices.len() {
        let v = &vertices[i];
        if v.rect[2] > 0.0 && v.rect[3] > 0.0 && i + 5 < vertices.len() {
            // Rounded bar geometry carries a pixel-space SDF rectangle on six vertices.
            let [x, y, hw, hh] = v.rect;
            let [tl, tr, br, bl] = v.radii;
            let (left, top, right, bottom) = (x - hw, y - hh, x + hw, y + hh);
            let path = format!(
                "M{:.2},{top:.2}L{:.2},{top:.2}Q{right:.2},{top:.2} {right:.2},{:.2}L{right:.2},{:.2}Q{right:.2},{bottom:.2} {:.2},{bottom:.2}L{:.2},{bottom:.2}Q{left:.2},{bottom:.2} {left:.2},{:.2}L{left:.2},{:.2}Q{left:.2},{top:.2} {:.2},{top:.2}Z",
                left + tl,
                right - tr,
                top + tr,
                bottom - br,
                right - br,
                left + bl,
                bottom - bl,
                top + tl,
                left + tl
            );
            let _ = write!(
                out,
                "<path d=\"{path}\" fill=\"{}\" fill-opacity=\"{:.4}\" stroke=\"{}\" stroke-opacity=\"{:.4}\" stroke-width=\"{:.2}\"/>",
                color(v.color),
                v.color[3],
                color(v.stroke),
                v.stroke[3],
                v.stroke_width
            );
            i += 6;
            continue;
        }
        let paint = v.color;
        let mut path = String::new();
        while i + 2 < vertices.len() && vertices[i].color == paint && vertices[i].rect[2] == 0.0 {
            for (j, v) in vertices[i..i + 3].iter().enumerate() {
                let p = point(v.position, w, h);
                let _ = write!(
                    path,
                    "{}{:.2},{:.2}",
                    if j == 0 { 'M' } else { 'L' },
                    p[0],
                    p[1]
                );
            }
            path.push('Z');
            i += 3;
        }
        if path.is_empty() {
            i += 3;
            continue;
        }
        let _ = write!(
            out,
            "<path d=\"{path}\" fill=\"{}\" fill-opacity=\"{:.4}\"/>",
            color(paint),
            paint[3]
        );
    }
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
fn fills(
    out: &mut String,
    scene: &PreparedScene,
    range: Range<usize>,
    plot: [u32; 4],
    size: [u32; 2],
) {
    let start = range.start;
    let mut shapes = Vec::new();
    presentation::fills(&mut shapes, scene, range, plot, size);
    for (index, shape) in shapes.iter().enumerate() {
        let _ = match shape {
            PresentationShape::Rect { rect, fill, .. } | PresentationShape::Tile { rect, fill } => {
                write!(
                    out,
                    "<rect x=\"{:.2}\" y=\"{:.2}\" width=\"{:.2}\" height=\"{:.2}\" fill=\"{}\" fill-opacity=\"{:.4}\"/>",
                    rect[0],
                    rect[1],
                    rect[2],
                    rect[3],
                    color(*fill),
                    fill[3]
                )
            }
            PresentationShape::Path(path) => {
                let fill = path.fill.unwrap_or_default();
                write!(
                    out,
                    "<path d=\"{}\" fill=\"{}\" fill-opacity=\"{:.4}\"/>",
                    outline(&path.elements),
                    color(fill),
                    fill[3]
                )
            }
            PresentationShape::Fade {
                elements,
                fill,
                stops: [from, to],
            } => {
                let paint = color(*fill);
                let [first, last] = [from, to].map(|stop| stop[1] * f64::from(fill[3]));
                write!(
                    out,
                    "<defs><linearGradient id=\"fade{}\" gradientUnits=\"userSpaceOnUse\" x1=\"0\" x2=\"0\" y1=\"{:.2}\" y2=\"{:.2}\"><stop stop-color=\"{paint}\" stop-opacity=\"{first:.4}\"/><stop offset=\"1\" stop-color=\"{paint}\" stop-opacity=\"{last:.4}\"/></linearGradient></defs><path d=\"{}\" fill=\"url(#fade{0})\"/>",
                    start + index,
                    from[0],
                    to[0],
                    outline(elements)
                )
            }
            PresentationShape::Circle { .. } => Ok(()),
        };
    }
}
fn stroke(out: &mut String, path: &str, paint: Color, width: f32) {
    if path.is_empty() {
        return;
    }
    let _ = write!(
        out,
        "<path d=\"{path}\" fill=\"none\" stroke=\"{}\" stroke-opacity=\"{:.4}\" stroke-width=\"{width:.2}\" stroke-linejoin=\"round\" stroke-linecap=\"butt\"/>",
        color(paint),
        paint[3]
    );
}
fn markers(out: &mut String, scene: &PreparedScene, series: usize, w: u32, h: u32) {
    for mark in scene.markers(series) {
        let [x, y] = point(mark.center, w, h);
        let r = mark.radius;
        let style = format!(
            "fill=\"{}\" fill-opacity=\"{:.4}\" stroke=\"{}\" stroke-opacity=\"{:.4}\" stroke-width=\"{:.2}\"",
            color(mark.color),
            mark.color[3],
            color(mark.stroke_color),
            mark.stroke_color[3],
            mark.stroke_width
        );
        if mark.shape == 0.0 {
            let _ = write!(
                out,
                "<circle cx=\"{x:.2}\" cy=\"{y:.2}\" r=\"{r:.2}\" {style}/>"
            );
        } else if mark.shape == 1.0 || mark.shape == 3.0 {
            let half = if mark.shape == 3.0 {
                mark.rectangle_half_size
            } else {
                [r; 2]
            };
            let _ = write!(
                out,
                "<rect x=\"{:.2}\" y=\"{:.2}\" width=\"{:.2}\" height=\"{:.2}\" {style}/>",
                x - half[0],
                y - half[1],
                half[0] * 2.0,
                half[1] * 2.0
            );
        } else {
            let _ = write!(
                out,
                "<path d=\"M{x:.2},{:.2}L{:.2},{y:.2}L{x:.2},{:.2}L{:.2},{y:.2}Z\" {style}/>",
                y - r,
                x + r,
                y + r,
                x - r
            );
        }
    }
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
    let bg = input.theme.background_color();
    let foreground = if bg[0] * 0.2126 + bg[1] * 0.7152 + bg[2] * 0.0722 > 0.4 {
        "#20252b"
    } else {
        "#eeeeee"
    };
    let _ = write!(
        out,
        "<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"{w}\" height=\"{h}\" viewBox=\"0 0 {w} {h}\"><rect width=\"100%\" height=\"100%\" fill=\"{}\" fill-opacity=\"{:.4}\"/><g font-family=\"Atkinson Hyperlegible\" fill=\"{foreground}\">",
        color(bg),
        bg[3]
    );
    if !chart.title.is_empty() {
        text(
            &mut out,
            16.0,
            font * 1.3,
            &chart.title,
            font * 1.15,
            "start",
            false,
        );
    }
    for (i, (_, label, visible, x, y, _)) in chart.legend_entries().iter().enumerate() {
        let paint = input.series[i]
            .color
            .unwrap_or_else(|| input.theme.palette_color(i));
        let _ = write!(
            out,
            "<g opacity=\"{}\"><rect x=\"{x:.2}\" y=\"{:.2}\" width=\"12\" height=\"8\" fill=\"{}\"/>",
            if *visible { "1" } else { "0.35" },
            y - font * 0.65,
            color(paint)
        );
        text(&mut out, x + 18.0, *y, label, font, "start", false);
        out.push_str("</g>");
    }
    for (i, group) in scene.draw_groups.iter().enumerate() {
        let [x, y, width, height] = group.scissor;
        let _ = write!(
            out,
            "<defs><clipPath id=\"pane{i}\"><rect x=\"{x}\" y=\"{y}\" width=\"{width}\" height=\"{height}\"/></clipPath></defs><g clip-path=\"url(#pane{i})\">"
        );
        solids(&mut out, scene, group.grid_solid.clone(), w, h);
        for heatmap in scene.heatmaps.iter().filter(|s| s.pane_id == group.pane_id) {
            let Some(series) = layout
                .series
                .iter()
                .find(|s| s.pane_id == group.pane_id && s.mark == MarkKind::Heatmap)
            else {
                continue;
            };
            let xs = &layout.scales[series.x_scale_index];
            let ys = &layout.scales[series.y_scale_index];
            let grid = &heatmap.grid;
            grid.values.visit_present(0..grid.length,|i,value|{if !value.is_finite(){return}let x=grid.start+grid.step*i as f64;let x0=interpolate_scale_position(x-grid.width*0.5,xs);let x1=interpolate_scale_position(x+grid.width*0.5,xs);let y0=interpolate_scale_position(grid.y-grid.height*0.5,ys);let y1=interpolate_scale_position(grid.y+grid.height*0.5,ys);let t=((value-grid.domain[0])/(grid.domain[1]-grid.domain[0])).clamp(0.0,1.0);let pos=t*(grid.colors.len().saturating_sub(1)) as f64;let a=pos.floor() as usize;let b=(a+1).min(grid.colors.len()-1);let paint=std::array::from_fn(|c|grid.colors[a][c]+(grid.colors[b][c]-grid.colors[a][c])*(pos-a as f64) as f32);let _=write!(out,"<rect x=\"{:.2}\" y=\"{:.2}\" width=\"{:.2}\" height=\"{:.2}\" fill=\"{}\" fill-opacity=\"{:.4}\"/>",x0.min(x1),y0.min(y1),(x1-x0).abs(),(y1-y0).abs(),color(paint),paint[3]*heatmap.opacity);});
        }
        solids(&mut out, scene, group.data_solid.clone(), w, h);
        fills(&mut out, scene, group.fill.clone(), group.scissor, [w, h]);
        for draw in &scene.line_draws[group.line_draws.clone()] {
            match draw.kind {
                LineSceneKind::Resident(index) => {
                    let style = scene.resident_styles[index * 6];
                    let mut path = String::new();
                    let mut previous = None;
                    for i in draw.range.clone() {
                        let a = scene.resident_points[i + 1];
                        let b = scene.resident_points[i + 2];
                        if a[1].abs() > 1e20 || b[1].abs() > 1e20 {
                            previous = None;
                            continue;
                        }
                        if previous != Some(a) {
                            let _ = write!(path, "M{:.2},{:.2}", a[0], a[1]);
                        }
                        let _ = write!(path, "L{:.2},{:.2}", b[0], b[1]);
                        previous = Some(b);
                    }
                    stroke(&mut out, &path, style.color, style.width);
                }
                LineSceneKind::Expanded => {
                    let segments = &scene.line_segments[draw.range.clone()];
                    let mut j = 0;
                    while j < segments.len() {
                        let first = segments[j];
                        let mut path = String::new();
                        let mut previous = None;
                        while j < segments.len()
                            && segments[j].color == first.color
                            && segments[j].width == first.width
                        {
                            let s = segments[j];
                            if previous != Some(s.start) {
                                let _ = write!(path, "M{:.2},{:.2}", s.start[0], s.start[1]);
                            }
                            let _ = write!(path, "L{:.2},{:.2}", s.end[0], s.end[1]);
                            previous = Some(s.end);
                            j += 1;
                        }
                        stroke(&mut out, &path, first.color, first.width);
                    }
                }
                LineSceneKind::Compact => {
                    for s in &scene.compact_line_segments[draw.range.clone()] {
                        stroke(
                            &mut out,
                            &format!(
                                "M{:.2},{:.2}L{:.2},{:.2}",
                                s.start[0], s.start[1], s.end[0], s.end[1]
                            ),
                            s.color,
                            s.width,
                        );
                    }
                }
            }
        }
        for series in scene.series_with_markers(i) {
            markers(&mut out, scene, series, w, h);
        }
        solids(&mut out, scene, group.overlay_solid.clone(), w, h);
        out.push_str("</g>");
    }
    let (panes, mut labels) = super::annotations::extras(chart, layout)?;
    for (i, pane) in panes.iter().enumerate() {
        let [x, y, w, h] = pane.clip;
        let _ = write!(
            out,
            "<defs><clipPath id=\"extra-{i}\"><rect x=\"{x}\" y=\"{y}\" width=\"{w}\" height=\"{h}\"/></clipPath></defs><g clip-path=\"url(#extra-{i})\">"
        );
        for shape in &pane.shapes {
            if let PresentationShape::Path(path) = shape
                && let ([PathElement::MoveTo(x0, y0), PathElement::LineTo(x1, y1)], Some(paint)) =
                    (path.elements.as_slice(), path.stroke)
            {
                stroke(
                    &mut out,
                    &format!("M{x0:.2},{y0:.2}L{x1:.2},{y1:.2}"),
                    paint.color,
                    paint.width as f32,
                );
            }
        }
        out.push_str("</g>");
    }
    labels.splice(0..0, presentation::axis_labels(chart, input, layout)?);
    for label in labels {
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
