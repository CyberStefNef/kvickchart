//! Typed native geometry -> AnyRender commands. No XML, SVG paths or SVG parser.
use anyrender::{AntiAliasing, PaintScene, Scene};
use kurbo::{Affine, BezPath, Cap, Circle, Join, Rect, Shape, Stroke};
use kvickchart::native::{
    PathElement, Presentation, PresentationJoin, PresentationShape, PresentationStroke,
};
use peniko::{Color, ColorStop, Fill, Gradient};

fn color(c: [f32; 4]) -> Color {
    // Match SVG's sRGB8 conversion so the new path preserves existing palettes.
    let srgb = |v: f32| {
        ((if v <= 0.0031308 {
            v * 12.92
        } else {
            1.055 * v.powf(1.0 / 2.4) - 0.055
        })
        .clamp(0.0, 1.0)
            * 255.0)
            .round() as u8
    };
    Color::from_rgba8(
        srgb(c[0]),
        srgb(c[1]),
        srgb(c[2]),
        (c[3].clamp(0.0, 1.0) * 255.0).round() as u8,
    )
}
fn outline(elements: &[PathElement]) -> BezPath {
    let mut path = BezPath::new();
    for element in elements {
        match *element {
            PathElement::MoveTo(x, y) => path.move_to((x, y)),
            PathElement::LineTo(x, y) => path.line_to((x, y)),
            PathElement::QuadTo(x1, y1, x2, y2) => path.quad_to((x1, y1), (x2, y2)),
            PathElement::Close => path.close_path(),
        }
    }
    path
}
fn paint(
    scene: &mut Scene,
    shape: &impl Shape,
    fill: Option<[f32; 4]>,
    stroke: Option<PresentationStroke>,
) {
    if let Some(fill) = fill.filter(|c| c[3] > 0.0) {
        scene.fill(
            Fill::NonZero,
            Affine::IDENTITY,
            color(fill),
            None,
            shape,
            AntiAliasing::Enabled,
        );
    }
    if let Some(stroke) = stroke.filter(|s| s.width > 0.0 && s.color[3] > 0.0) {
        scene.stroke(
            &Stroke::new(stroke.width)
                .with_caps(Cap::Butt)
                .with_join(match stroke.join {
                    PresentationJoin::Miter => Join::Miter,
                    PresentationJoin::Round => Join::Round,
                }),
            Affine::IDENTITY,
            color(stroke.color),
            None,
            shape,
            AntiAliasing::Enabled,
        );
    }
}
#[cfg(test)]
pub(super) fn scene(presentation: &Presentation) -> Scene {
    scene_scaled(presentation, 1.0)
}
pub(super) fn scene_scaled(presentation: &Presentation, scale: f64) -> Scene {
    let mut scene = Scene::new();
    paint(
        &mut scene,
        &Rect::new(
            0.0,
            0.0,
            presentation.width as f64,
            presentation.height as f64,
        ),
        Some(presentation.background),
        None,
    );
    for pane in &presentation.panes {
        let [x, y, w, h] = pane.clip.map(f64::from);
        scene.push_clip_layer(
            Fill::NonZero,
            Affine::IDENTITY,
            &Rect::new(x, y, x + w, y + h),
        );
        for shape in &pane.shapes {
            match shape {
                PresentationShape::Tile {
                    rect: [x, y, w, h],
                    fill,
                } => {
                    let snap = |v: f64| (v * scale).round() / scale;
                    paint(
                        &mut scene,
                        &Rect::new(snap(*x), snap(*y), snap(x + w), snap(y + h)),
                        Some(*fill),
                        None,
                    );
                }
                PresentationShape::Path(path) => {
                    paint(&mut scene, &outline(&path.elements), path.fill, path.stroke);
                }
                PresentationShape::Fade {
                    elements,
                    fill,
                    stops: [from, to],
                } => {
                    let stop = |offset: f32, share: f64| {
                        let [r, g, b, a] = *fill;
                        ColorStop::from((offset, color([r, g, b, a * share as f32])))
                    };
                    let gradient = Gradient::new_linear((0.0, from[0]), (0.0, to[0]))
                        .with_stops([stop(0.0, from[1]), stop(1.0, to[1])]);
                    scene.fill(
                        Fill::NonZero,
                        Affine::IDENTITY,
                        &gradient,
                        None,
                        &outline(elements),
                        AntiAliasing::Enabled,
                    );
                }
                PresentationShape::Circle {
                    center,
                    radius,
                    fill,
                    stroke,
                } => paint(
                    &mut scene,
                    &Circle::new((center[0], center[1]), *radius),
                    Some(*fill),
                    Some(*stroke),
                ),
                PresentationShape::Rect {
                    rect: [x, y, w, h],
                    fill,
                    stroke,
                } => paint(
                    &mut scene,
                    &Rect::new(*x, *y, x + w, y + h),
                    Some(*fill),
                    *stroke,
                ),
            }
        }
        scene.pop_layer();
    }
    scene
}
