//! Backend-independent paths and axis text, with no SVG serialization.
use super::*;

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum PathElement {
    MoveTo(f64, f64),
    LineTo(f64, f64),
    QuadTo(f64, f64, f64, f64),
    Close,
}
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum PresentationJoin {
    Miter,
    Round,
}
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct PresentationStroke {
    pub color: [f32; 4],
    pub width: f64,
    pub join: PresentationJoin,
}
#[derive(Clone, Debug)]
pub struct PresentationPath {
    pub elements: Vec<PathElement>,
    pub fill: Option<[f32; 4]>,
    pub stroke: Option<PresentationStroke>,
}
#[derive(Clone, Debug)]
pub enum PresentationShape {
    /// Adjacent heatmap cells share pixel boundaries at the output DPI. Unlike
    /// ordinary bars, antialiasing each cell independently creates pale seams.
    Tile {
        rect: [f64; 4],
        fill: [f32; 4],
    },
    Path(PresentationPath),
    /// An area whose opacity changes evenly from one height to another.
    Fade {
        elements: Vec<PathElement>,
        fill: [f32; 4],
        /// Two heights, each with its share of the opacity.
        stops: [[f64; 2]; 2],
    },
    Circle {
        center: [f64; 2],
        radius: f64,
        fill: [f32; 4],
        stroke: PresentationStroke,
    },
    Rect {
        rect: [f64; 4],
        fill: [f32; 4],
        stroke: Option<PresentationStroke>,
    },
}
#[derive(Clone, Debug)]
pub struct PresentationPane {
    pub clip: [u32; 4],
    pub shapes: Vec<PresentationShape>,
}
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum TextAnchor {
    Start,
    Middle,
    End,
}
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum LabelKind {
    Tick,
    Axis,
    Cell,
    Annotation,
}
#[derive(Clone, Debug)]
pub struct AxisLabelContext {
    pub polar: bool,
    pub pane_id: String,
    pub axis_id: String,
    pub side: String,
    pub plot: [f64; 4],
    pub margins: [f64; 4],
}
#[derive(Clone, Debug)]
pub struct PresentationLabel {
    pub x: f64,
    pub y: f64,
    pub text: String,
    pub size: f64,
    pub anchor: TextAnchor,
    pub angle: f64,
    pub color: Color,
    pub kind: LabelKind,
    /// Axis ownership lets presentation backends measure, anchor and space text.
    pub axis: Option<AxisLabelContext>,
}
/// Native chart geometry and axis labels. Title and legend remain presentation-owned.
pub struct Presentation {
    pub width: u32,
    pub height: u32,
    /// Linear RGBA, like the source chart theme and mark colors.
    pub background: [f32; 4],
    pub panes: Vec<PresentationPane>,
    pub labels: Vec<PresentationLabel>,
}

fn point(p: [f32; 2], w: u32, h: u32) -> [f64; 2] {
    // As the shared geometry converts pixels.
    [
        ((p[0] + 1.0) * 0.5 * w as f32) as f64,
        ((1.0 - p[1]) * 0.5 * h as f32) as f64,
    ]
}
fn path(
    elements: Vec<PathElement>,
    fill: Option<Color>,
    stroke: Option<PresentationStroke>,
) -> PresentationShape {
    PresentationShape::Path(PresentationPath {
        elements,
        fill,
        stroke,
    })
}
fn solids(
    out: &mut Vec<PresentationShape>,
    scene: &PreparedScene,
    range: Range<usize>,
    w: u32,
    h: u32,
) {
    use PathElement::*;
    let vertices = &scene.solid_vertices[range];
    let mut i = 0;
    while i + 2 < vertices.len() {
        let v = vertices[i];
        if v.rect[2] > 0.0 && v.rect[3] > 0.0 && i + 5 < vertices.len() {
            let [x, y, hw, hh] = v.rect.map(f64::from);
            let (l, t, r, b) = (x - hw, y - hh, x + hw, y + hh);
            let stroke = Some(PresentationStroke {
                color: v.stroke,
                width: v.stroke_width as f64,
                join: PresentationJoin::Miter,
            });
            // Square bars and intervals need no degenerate corner curves.
            if v.radii == [0.0; 4] {
                out.push(PresentationShape::Rect {
                    rect: [l, t, r - l, b - t],
                    fill: v.color,
                    stroke,
                });
                i += 6;
                continue;
            }
            out.push(path(
                rounded([l, t, r, b], v.radii.map(f64::from)),
                Some(v.color),
                stroke,
            ));
            i += 6;
            continue;
        }
        let paint = v.color;
        let mut elements = Vec::new();
        while i + 2 < vertices.len() && vertices[i].color == paint && vertices[i].rect[2] == 0.0 {
            let [a, mut b, mut c] = [0, 1, 2].map(|j| point(vertices[i + j].position, w, h));
            // All the same way round, or a renderer leaves a thin line between two neighbors.
            if (b[0] - a[0]) * (c[1] - a[1]) < (b[1] - a[1]) * (c[0] - a[0]) {
                std::mem::swap(&mut b, &mut c);
            }
            elements.extend([
                MoveTo(a[0], a[1]),
                LineTo(b[0], b[1]),
                LineTo(c[0], c[1]),
                Close,
            ]);
            i += 3;
        }
        if elements.is_empty() {
            i += 3;
        } else {
            out.push(path(elements, Some(paint), None));
        }
    }
}
/// The closed outline of a rectangle with round corners, from the top left one clockwise.
fn rounded([l, t, r, b]: [f64; 4], [tl, tr, br, bl]: [f64; 4]) -> Vec<PathElement> {
    use PathElement::*;
    vec![
        MoveTo(l + tl, t),
        LineTo(r - tr, t),
        QuadTo(r, t, r, t + tr),
        LineTo(r, b - br),
        QuadTo(r, b, r - br, b),
        LineTo(l + bl, b),
        QuadTo(l, b, l, b - bl),
        LineTo(l, t + tl),
        QuadTo(l, t, l + tl, t),
        Close,
    ]
}

/// A cell between its neighbors. Small ones have no gap, as `cell_shape.glsl` says.
fn tile([left, top, right, bottom]: [f64; 4], gap: f64, fill: Color) -> PresentationShape {
    let [width, height] = [right - left, bottom - top];
    let gap = if width.min(height) < 6.0 * gap {
        0.0
    } else {
        gap
    };
    PresentationShape::Tile {
        rect: [left + gap * 0.5, top + gap * 0.5, width - gap, height - gap],
        fill,
    }
}

/// Areas, bars, intervals and cells. The corners and gaps follow `fill.vert` and `cell_shape.glsl`.
fn fills(
    out: &mut Vec<PresentationShape>,
    scene: &PreparedScene,
    range: Range<usize>,
    plot: [u32; 4],
    [w, h]: [u32; 2],
) {
    use PathElement::*;
    let fills = &scene.fills[range];
    let mut i = 0;
    while i < fills.len() {
        let first = &fills[i];
        let mut joined = 1;
        while let Some(next) = fills.get(i + joined)
            && let last = &fills[i + joined - 1]
            && last.sides[1] == next.sides[0]
            && last.ends[2..] == next.ends[..2]
            && (last.color, last.fade, last.edge) == (next.color, next.fade, next.edge)
        {
            joined += 1;
        }
        let run = &fills[i..i + joined];
        i += joined;
        let [x0, y0] = point([first.sides[0], first.ends[0]], w, h);
        let [x1, y1] = point([first.sides[1], first.ends[1]], w, h);
        let [left, top, right, bottom] = [x0.min(x1), y0.min(y1), x0.max(x1), y0.max(y1)];
        let smallest = (right - left).min(bottom - top);
        if first.edge <= -2.0 {
            let gap = f64::from(-2.0 - first.edge);
            out.push(tile([left, top, right, bottom], gap, first.color));
            continue;
        }
        let level = first.ends[..2] == first.ends[2..];
        if joined == 1 && level && first.fade == [1.0; 2] {
            let radius = f64::from(first.edge).min((smallest - 4.0) * 0.5);
            out.push(if radius > 0.0 {
                path(
                    rounded([left, top, right, bottom], [radius; 4]),
                    Some(first.color),
                    None,
                )
            } else {
                PresentationShape::Rect {
                    rect: [left, top, right - left, bottom - top],
                    fill: first.color,
                    stroke: None,
                }
            });
            continue;
        }
        // One outline for all parts of an area, so that no seam shows between them.
        let corner = |x: f32, y: f32| {
            let [x, y] = point([x, y], w, h);
            LineTo(x, y)
        };
        let last = &run[run.len() - 1];
        let start = point([first.sides[0], first.ends[0]], w, h);
        let mut elements = vec![MoveTo(start[0], start[1])];
        elements.extend(run.iter().map(|part| corner(part.sides[1], part.ends[2])));
        elements.push(corner(last.sides[1], last.ends[3]));
        elements.extend(
            run.iter()
                .rev()
                .map(|part| corner(part.sides[0], part.ends[1])),
        );
        elements.push(Close);
        if first.fade[0] == first.fade[1] {
            let mut fill = first.color;
            fill[3] *= first.fade[0];
            out.push(path(elements, Some(fill), None));
            continue;
        }
        let stops = [
            [f64::from(plot[1]), f64::from(first.fade[0])],
            [f64::from(plot[1] + plot[3]), f64::from(first.fade[1])],
        ];
        out.push(PresentationShape::Fade {
            elements,
            fill: first.color,
            stops,
        });
    }
}
fn lines(
    out: &mut Vec<PresentationShape>,
    scene: &PreparedScene,
    draws: impl Iterator<Item = geometry::LineSceneRange>,
) {
    use PathElement::*;
    let stroke = |color, width| {
        Some(PresentationStroke {
            color,
            width: width as f64,
            join: PresentationJoin::Round,
        })
    };
    for draw in draws {
        match draw.kind {
            LineSceneKind::Resident(index) => {
                let style = scene.resident_styles[index * geometry::STYLE_VERTICES];
                let mut elements = Vec::with_capacity(draw.range.len() + 1);
                let mut previous = None;
                for i in draw.range.clone() {
                    let a = scene.resident_points[i + 1];
                    let b = scene.resident_points[i + 2];
                    if a[1].abs() > 1e20 || b[1].abs() > 1e20 {
                        previous = None;
                        continue;
                    }
                    if previous != Some(a) {
                        elements.push(MoveTo(a[0] as f64, a[1] as f64));
                    }
                    elements.push(LineTo(b[0] as f64, b[1] as f64));
                    previous = Some(b);
                }
                if !elements.is_empty() {
                    out.push(path(elements, None, stroke(style.color, style.width)));
                }
            }
            LineSceneKind::Expanded => {
                let segments = &scene.line_segments[draw.range.clone()];
                let mut j = 0;
                while j < segments.len() {
                    let first = segments[j];
                    let mut elements = Vec::new();
                    let mut previous = None;
                    while j < segments.len()
                        && segments[j].color == first.color
                        && segments[j].width == first.width
                    {
                        let s = segments[j];
                        if previous != Some(s.start) {
                            elements.push(MoveTo(s.start[0] as f64, s.start[1] as f64));
                        }
                        elements.push(LineTo(s.end[0] as f64, s.end[1] as f64));
                        previous = Some(s.end);
                        j += 1;
                    }
                    out.push(path(elements, None, stroke(first.color, first.width)));
                }
            }
        }
    }
}
fn markers(out: &mut Vec<PresentationShape>, scene: &PreparedScene, series: usize, w: u32, h: u32) {
    use PathElement::*;
    for mark in scene.markers(series) {
        let [x, y] = point(mark.center, w, h);
        let r = mark.radius as f64;
        let stroke = PresentationStroke {
            color: mark.stroke_color,
            width: mark.stroke_width as f64,
            join: PresentationJoin::Miter,
        };
        if mark.shape == 0.0 {
            out.push(PresentationShape::Circle {
                center: [x, y],
                radius: r,
                fill: mark.color,
                stroke,
            });
        } else if mark.shape == 1.0 {
            out.push(PresentationShape::Rect {
                rect: [x - r, y - r, r * 2.0, r * 2.0],
                fill: mark.color,
                stroke: Some(stroke),
            });
        } else {
            out.push(path(
                vec![
                    MoveTo(x, y - r),
                    LineTo(x + r, y),
                    LineTo(x, y + r),
                    LineTo(x - r, y),
                    Close,
                ],
                Some(mark.color),
                Some(stroke),
            ));
        }
    }
}
pub(super) fn present(
    chart: &NativeChart,
    input: &NativeRenderInput,
    layout: &NativePreparedLayout,
    scene: &PreparedScene,
) -> Result<Presentation> {
    let (w, h) = (chart.width, chart.height);
    let mut panes = Vec::with_capacity(scene.draw_groups.len());
    for group in &scene.draw_groups {
        let mut shapes = Vec::new();
        solids(&mut shapes, scene, group.grid_solid.clone(), w, h);
        for heatmap in scene.heatmaps.iter().filter(|s| s.pane_id == group.pane_id) {
            let mut series = layout.series.iter();
            let Some(series) = series.find(|s| s.series_id == heatmap.series_id) else {
                continue;
            };
            let xs = &layout.scales[series.x_scale_index];
            let ys = &layout.scales[series.y_scale_index];
            let grid = &heatmap.grid;
            grid.values.visit_present(0..grid.length, |i, value| {
                if !value.is_finite() {
                    return;
                }
                let x = grid.start + grid.step * i as f64;
                let x0 = interpolate_scale_position(x - grid.width * 0.5, xs);
                let x1 = interpolate_scale_position(x + grid.width * 0.5, xs);
                let y0 = interpolate_scale_position(grid.y - grid.height * 0.5, ys);
                let y1 = interpolate_scale_position(grid.y + grid.height * 0.5, ys);
                let span = grid.domain[1] - grid.domain[0];
                let share = if span > 0.0 {
                    (value - grid.domain[0]) / span
                } else {
                    0.5
                };
                let mut fill = native_marks::color_at(&grid.colors, share);
                fill[3] *= heatmap.opacity;
                let rect = [x0.min(x1), y0.min(y1), x0.max(x1), y0.max(y1)];
                shapes.push(tile(rect, f64::from(heatmap.gap), fill));
            });
        }
        // Preserve source stacking across mark kinds. Drawing every line before
        // every marker hides fitted curves beneath outlined scatter clouds.
        for (index, series) in layout
            .series
            .iter()
            .enumerate()
            .filter(|(_, s)| s.pane_id == group.pane_id)
        {
            let layer = &scene.layer_ranges[index];
            let data_start = shapes.len();
            solids(&mut shapes, scene, layer.solid.clone(), w, h);
            fills(
                &mut shapes,
                scene,
                layer.fill.clone(),
                group.scissor,
                [w, h],
            );
            let draws = scene.line_draws[group.line_draws.clone()]
                .iter()
                .filter_map(|draw| {
                    let allowed = match draw.kind {
                        // The outline of a line has a style of its own behind those of all series.
                        LineSceneKind::Resident(owner) if owner % layout.series.len() == index => {
                            draw.range.clone()
                        }
                        LineSceneKind::Resident(_) => return None,
                        LineSceneKind::Expanded => layer.line.clone(),
                    };
                    let range =
                        draw.range.start.max(allowed.start)..draw.range.end.min(allowed.end);
                    (range.start < range.end).then_some(geometry::LineSceneRange {
                        kind: draw.kind,
                        range,
                    })
                });
            lines(&mut shapes, scene, draws);
            markers(&mut shapes, scene, index, w, h);
            if series.mark == MarkKind::Heatmap {
                for shape in &mut shapes[data_start..] {
                    if let PresentationShape::Rect { rect, fill, stroke } = shape
                        && stroke.is_none_or(|s| s.width <= 0.0 || s.color[3] == 0.0)
                    {
                        *shape = PresentationShape::Tile {
                            rect: *rect,
                            fill: *fill,
                        };
                    }
                }
            }
        }
        solids(&mut shapes, scene, group.overlay_solid.clone(), w, h);
        panes.push(PresentationPane {
            clip: group.scissor,
            shapes,
        });
    }
    let (extra_panes, extra_labels) = super::annotations::extras(chart, layout)?;
    panes.extend(extra_panes);
    let mut labels = axis_labels(chart, input, layout)?;
    labels.extend(extra_labels);
    Ok(Presentation {
        width: w,
        height: h,
        background: input.theme.background_color(),
        panes,
        labels,
    })
}

fn axis_labels(
    chart: &NativeChart,
    input: &NativeRenderInput,
    layout: &NativePreparedLayout,
) -> Result<Vec<PresentationLabel>> {
    let font = chart.font_size()?;
    let foreground = if needs_light_text(input.theme.background_color()) {
        [0.9, 0.9, 0.9, 1.0]
    } else {
        [0.1, 0.12, 0.14, 1.0]
    };
    let mut labels = Vec::new();
    let definition = &chart.metadata["definition"];
    for pane in &input.panes {
        let round = round::round_series(definition, &pane.id).is_some();
        for id in pane.x_axes.iter().chain(&pane.y_axes) {
            let axis = input.axes.iter().find(|a| &a.id == id).unwrap();
            let raw = chart.metadata["definition"]["axes"]
                .as_array()
                .unwrap()
                .iter()
                .find(|a| a["id"] == *id)
                .unwrap();
            let mut ticks = native_layout::native_axis_ticks(layout, &pane.id, id, None);
            if let Some(values) = raw["tickValues"]
                .as_array()
                .filter(|_| !round && !ticks.ticks.iter().any(|t| t.polar))
            {
                let scale = native_scale(layout, &pane.id, id).ok_or("Unknown tick axis")?;
                let values = values
                    .iter()
                    .map(|v| {
                        v.as_f64()
                            .filter(|v| v.is_finite())
                            .ok_or("Invalid explicit tick value")
                    })
                    .collect::<std::result::Result<Vec<_>, _>>()?;
                if raw["tickLabels"]
                    .as_array()
                    .is_some_and(|labels| labels.len() != values.len())
                {
                    return Err("Explicit tick labels must match tick values".into());
                }
                ticks.ticks = values
                    .into_iter()
                    .filter(|v| {
                        *v >= scale.domain[0].min(scale.domain[1])
                            && *v <= scale.domain[0].max(scale.domain[1])
                    })
                    .map(|v| native_layout::native_axis_tick_position(v, scale))
                    .collect();
            }
            let horizontal = axis.dimension == "x";
            let context = AxisLabelContext {
                polar: false,
                pane_id: pane.id.clone(),
                axis_id: id.clone(),
                side: axis.side.clone(),
                plot: layout
                    .panes
                    .iter()
                    .find(|p| p.pane_id == pane.id)
                    .unwrap()
                    .rect,
                margins: chart.pane_margins(pane, &input.axes, font)?,
            };
            let negative = axis.side == "left" || axis.side == "top";
            let lane = pane
                .x_axes
                .iter()
                .chain(&pane.y_axes)
                .filter(|other| {
                    input
                        .axes
                        .iter()
                        .find(|a| &a.id == *other)
                        .is_some_and(|a| a.side == axis.side)
                })
                .position(|other| other == id)
                .unwrap_or(0) as f64;
            let offset = lane * font * if horizontal { 3.0 } else { 4.5 };
            let step = super::format::tick_step(&ticks.ticks);
            for tick in ticks.ticks {
                if raw["showTickLabels"] == false {
                    continue;
                }
                let text = super::format::format_tick(raw, tick.value, step, layout)?;
                if round {
                    let canvas = f64::from(chart.width);
                    let (anchor, room) = round::corner(tick.x, context.plot, canvas);
                    labels.push(PresentationLabel {
                        x: tick.x,
                        y: tick.y + font * 0.35,
                        text: round::shortened(&text, room / (font * 0.6)),
                        size: font,
                        anchor,
                        angle: 0.0,
                        color: foreground,
                        kind: LabelKind::Tick,
                        // It belongs to a corner, not to the lane of an axis.
                        axis: None,
                    });
                    continue;
                }
                let (dx, dy, anchor) = match (tick.polar, horizontal, negative) {
                    (true, _, _) => (0.0, 0.0, TextAnchor::Middle),
                    (_, true, true) => (0.0, -font * 0.5 - offset, TextAnchor::Middle),
                    (_, true, false) => (0.0, font * 1.2 + offset, TextAnchor::Middle),
                    (_, false, true) => (-font * 0.5 - offset, font * 0.35, TextAnchor::End),
                    (_, false, false) => (font * 0.5 + offset, font * 0.35, TextAnchor::Start),
                };
                labels.push(PresentationLabel {
                    x: tick.x + dx,
                    y: tick.y + dy,
                    text,
                    size: font,
                    anchor,
                    angle: 0.0,
                    color: foreground,
                    kind: LabelKind::Tick,
                    axis: Some(AxisLabelContext {
                        polar: tick.polar,
                        ..context.clone()
                    }),
                });
            }
            if let Some(label) = axis
                .label
                .as_ref()
                .filter(|label| !round && !label.is_empty())
            {
                let rect = context.plot;
                let x = if horizontal {
                    rect[0] + rect[2] * 0.5
                } else if negative {
                    rect[0] - font * 3.4 - offset
                } else {
                    rect[0] + rect[2] + font * 3.4 + offset
                };
                let y = if horizontal {
                    if negative {
                        rect[1] - font * 2.0 - offset
                    } else {
                        rect[1] + rect[3] + font * 2.7 + offset
                    }
                } else {
                    rect[1] + rect[3] * 0.5
                };
                labels.push(PresentationLabel {
                    x,
                    y,
                    text: label.clone(),
                    size: font * 1.1,
                    anchor: TextAnchor::Middle,
                    angle: if horizontal { 0.0 } else { -90.0 },
                    color: foreground,
                    kind: LabelKind::Axis,
                    axis: Some(context),
                });
            }
        }
    }
    Ok(labels)
}
