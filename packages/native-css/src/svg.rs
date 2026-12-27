//! SVG serialization of the same post-layout drawing commands used by PNG.
//! No DOM reconstruction, text reshaping, SVG parsing or system font lookup.
use super::{Result, escape};
use anyrender::{
    BoxShadowGeometry, Paint, Scene,
    recording::{BoxShadowCommand, RenderCommand},
};
use base64::{Engine, engine::general_purpose::STANDARD};
use kurbo::{Affine, BezPath, Diagonal2, Join, PathEl, Shape, StrokeOpts};
use peniko::{Color, Extend, Fill, GradientKind, ImageAlphaType, ImageFormat, Style};
use skrifa::{
    FontRef, GlyphId, MetadataProvider,
    instance::{LocationRef, NormalizedCoord, Size},
    outline::{DrawSettings, OutlinePen},
};
use std::{collections::HashMap, fmt::Write};

fn matrix(transform: Affine) -> String {
    let [a, b, c, d, e, f] = transform.as_coeffs();
    format!("matrix({a:.6} {b:.6} {c:.6} {d:.6} {e:.6} {f:.6})")
}
fn color(c: Color) -> String {
    let c = c.to_rgba8();
    format!("#{:02x}{:02x}{:02x}", c.r, c.g, c.b)
}
fn alpha(c: Color) -> f32 {
    c.components[3]
}
fn path(p: &BezPath) -> String {
    let mut out = String::new();
    for e in p.elements() {
        match e {
            PathEl::MoveTo(p) => {
                let _ = write!(out, "M{:.3},{:.3}", p.x, p.y);
            }
            PathEl::LineTo(p) => {
                let _ = write!(out, "L{:.3},{:.3}", p.x, p.y);
            }
            PathEl::QuadTo(a, b) => {
                let _ = write!(out, "Q{:.3},{:.3} {:.3},{:.3}", a.x, a.y, b.x, b.y);
            }
            PathEl::CurveTo(a, b, c) => {
                let _ = write!(
                    out,
                    "C{:.3},{:.3} {:.3},{:.3} {:.3},{:.3}",
                    a.x, a.y, b.x, b.y, c.x, c.y
                );
            }
            PathEl::ClosePath => out.push('Z'),
        }
    }
    out
}
fn rule(fill: Fill) -> &'static str {
    match fill {
        Fill::NonZero => "nonzero",
        Fill::EvenOdd => "evenodd",
    }
}
#[derive(Default)]
struct Pen(BezPath);
impl OutlinePen for Pen {
    fn move_to(&mut self, x: f32, y: f32) {
        self.0.move_to((x as f64, y as f64));
    }
    fn line_to(&mut self, x: f32, y: f32) {
        self.0.line_to((x as f64, y as f64));
    }
    fn quad_to(&mut self, x: f32, y: f32, u: f32, v: f32) {
        self.0.quad_to((x as f64, y as f64), (u as f64, v as f64));
    }
    fn curve_to(&mut self, x: f32, y: f32, u: f32, v: f32, a: f32, b: f32) {
        self.0.curve_to(
            (x as f64, y as f64),
            (u as f64, v as f64),
            (a as f64, b as f64),
        );
    }
    fn close(&mut self) {
        self.0.close_path();
    }
}
#[derive(Hash, PartialEq, Eq)]
struct GlyphKey {
    font: u64,
    index: u32,
    size: u32,
    coords: Vec<i16>,
    id: u32,
    embolden: [u64; 2],
}
#[derive(Default)]
struct Writer {
    defs: String,
    body: String,
    ids: usize,
    layers: Vec<usize>,
    glyphs: HashMap<GlyphKey, String>,
}
impl Writer {
    fn id(&mut self, prefix: &str) -> String {
        let id = format!("{prefix}{}", self.ids);
        self.ids += 1;
        id
    }
    fn brush(&mut self, paint: &Paint, transform: Option<Affine>) -> Result<String> {
        match paint {
            Paint::Solid(c) => Ok(format!(
                "fill=\"{}\" fill-opacity=\"{:.6}\"",
                color(*c),
                alpha(*c)
            )),
            Paint::Gradient(g) => {
                let id = self.id("gradient");
                let transform = matrix(transform.unwrap_or(Affine::IDENTITY));
                let spread = match g.extend {
                    Extend::Pad => "pad",
                    Extend::Repeat => "repeat",
                    Extend::Reflect => "reflect",
                };
                let (kind, attrs) = match g.kind {
                    GradientKind::Linear(p) => (
                        "linearGradient",
                        format!(
                            "x1=\"{}\" y1=\"{}\" x2=\"{}\" y2=\"{}\"",
                            p.start.x, p.start.y, p.end.x, p.end.y
                        ),
                    ),
                    GradientKind::Radial(p) => (
                        "radialGradient",
                        format!(
                            "fx=\"{}\" fy=\"{}\" fr=\"{}\" cx=\"{}\" cy=\"{}\" r=\"{}\"",
                            p.start_center.x,
                            p.start_center.y,
                            p.start_radius,
                            p.end_center.x,
                            p.end_center.y,
                            p.end_radius
                        ),
                    ),
                    GradientKind::Sweep(_) => {
                        return Err(
                            "Native SVG does not support conic/sweep gradients; use PNG".into()
                        );
                    }
                };
                let _ = write!(
                    self.defs,
                    "<{kind} id=\"{id}\" gradientUnits=\"userSpaceOnUse\" gradientTransform=\"{transform}\" spreadMethod=\"{spread}\" {attrs}>"
                );
                // Sample the shared color interpolator, including non-sRGB
                // spaces and alpha modes, instead of changing CSS gradients to
                // SVG's default interpolation space.
                for (i, stop) in g.stops.0.iter().enumerate() {
                    let next = g.stops.0.get(i + 1);
                    let samples = if next.is_some() { 32 } else { 1 };
                    for step in 0..samples {
                        let t = step as f32 / 32.0;
                        let (offset, c) = if let Some(next) = next {
                            let c = match g.interpolation_alpha_space {
                                peniko::InterpolationAlphaSpace::Premultiplied => stop
                                    .color
                                    .interpolate(next.color, g.interpolation_cs, g.hue_direction)
                                    .eval(t),
                                peniko::InterpolationAlphaSpace::Unpremultiplied => stop
                                    .color
                                    .interpolate_unpremultiplied(
                                        next.color,
                                        g.interpolation_cs,
                                        g.hue_direction,
                                    )
                                    .eval(t),
                            };
                            (stop.offset + (next.offset - stop.offset) * t, c)
                        } else {
                            (stop.offset, stop.color)
                        };
                        let c = c.to_alpha_color::<peniko::color::Srgb>();
                        let _ = write!(
                            self.defs,
                            "<stop offset=\"{offset:.6}\" stop-color=\"{}\" stop-opacity=\"{:.6}\"/>",
                            color(c),
                            alpha(c)
                        );
                    }
                }
                let _ = write!(self.defs, "</{kind}>");
                Ok(format!("fill=\"url(#{id})\""))
            }
            Paint::Image(image) => {
                if image.sampler.x_extend != Extend::Repeat
                    || image.sampler.y_extend != Extend::Repeat
                {
                    return Err("Native SVG image brushes currently require repeat extension; use PNG for padded or mirrored textures".into());
                }
                let p = &image.image;
                let mut rgba = p.data.data().to_vec();
                if p.format == ImageFormat::Bgra8 {
                    for px in rgba.as_chunks_mut::<4>().0 {
                        px.swap(0, 2);
                    }
                }
                if p.alpha_type == ImageAlphaType::AlphaPremultiplied {
                    for px in rgba.as_chunks_mut::<4>().0 {
                        let a = px[3] as u32;
                        for c in &mut px[..3] {
                            let straight = (*c as u32 * 255 + a / 2).checked_div(a);
                            *c = straight.unwrap_or(0).min(255) as u8;
                        }
                    }
                }
                let mut png = Vec::new();
                {
                    let mut encoder = png::Encoder::new(&mut png, p.width, p.height);
                    encoder.set_color(png::ColorType::Rgba);
                    encoder.set_depth(png::BitDepth::Eight);
                    encoder
                        .write_header()
                        .map_err(|e| e.to_string())?
                        .write_image_data(&rgba)
                        .map_err(|e| e.to_string())?;
                }
                let id = self.id("image");
                let _ = write!(
                    self.defs,
                    "<pattern id=\"{id}\" patternUnits=\"userSpaceOnUse\" width=\"{}\" height=\"{}\" patternTransform=\"{}\"><image width=\"{}\" height=\"{}\" opacity=\"{}\" xlink:href=\"data:image/png;base64,{}\"/></pattern>",
                    p.width,
                    p.height,
                    matrix(transform.unwrap_or(Affine::IDENTITY)),
                    p.width,
                    p.height,
                    image.sampler.alpha,
                    STANDARD.encode(png)
                );
                Ok(format!("fill=\"url(#{id})\""))
            }
            _ => Err("Native SVG cannot export renderer-specific resource paint".into()),
        }
    }
    fn clip(&mut self, clip: &BezPath, fill: Fill, transform: Affine) {
        let id = self.id("clip");
        let _ = write!(
            self.defs,
            "<clipPath id=\"{id}\" clipPathUnits=\"userSpaceOnUse\"><path d=\"{}\" transform=\"{}\" clip-rule=\"{}\"/></clipPath>",
            path(clip),
            matrix(transform),
            rule(fill)
        );
        let _ = write!(self.body, "<g clip-path=\"url(#{id})\">");
        self.layers.push(1);
    }
    fn fill(
        &mut self,
        p: &BezPath,
        fill: Fill,
        transform: Affine,
        paint: &Paint,
        brush_transform: Option<Affine>,
    ) -> Result<()> {
        let brush = self.brush(paint, brush_transform)?;
        let _ = write!(
            self.body,
            "<path d=\"{}\" transform=\"{}\" fill-rule=\"{}\" {brush}/>",
            path(p),
            matrix(transform),
            rule(fill)
        );
        Ok(())
    }
    fn glyphs(&mut self, run: &anyrender::recording::GlyphRunCommand) -> Result<()> {
        let font = FontRef::from_index(run.font_data.data.data(), run.font_data.index)
            .map_err(|e| e.to_string())?;
        let coords: Vec<_> = run
            .normalized_coords
            .iter()
            .map(|c| NormalizedCoord::from_bits(*c))
            .collect();
        let outlines = font.outline_glyphs();
        let brush = self.brush(&run.brush, None)?;
        let _ = write!(
            self.body,
            "<g {brush} opacity=\"{:.6}\" data-font-size=\"{:.3}\">",
            run.brush_alpha, run.font_size
        );
        for g in &run.glyphs {
            let key = GlyphKey {
                font: run.font_data.data.id(),
                index: run.font_data.index,
                size: run.font_size.to_bits(),
                coords: run.normalized_coords.clone(),
                id: g.id,
                embolden: [run.embolden.x.to_bits(), run.embolden.y.to_bits()],
            };
            let id = if let Some(id) = self.glyphs.get(&key) {
                id.clone()
            } else {
                let glyph = outlines
                    .get(GlyphId::new(g.id))
                    .ok_or("Native SVG requires outline glyphs")?;
                let mut pen = Pen::default();
                glyph
                    .draw(
                        DrawSettings::unhinted(Size::new(run.font_size), LocationRef::new(&coords)),
                        &mut pen,
                    )
                    .map_err(|e| e.to_string())?;
                if run.embolden != kurbo::Vec2::ZERO {
                    pen.0 = kurbo::expand_path(
                        &pen.0,
                        Diagonal2::new(run.embolden.x, run.embolden.y),
                        Join::Miter,
                        4.0,
                        0.1,
                    );
                }
                let id = self.id("glyph");
                let _ = write!(self.defs, "<path id=\"{id}\" d=\"{}\"/>", path(&pen.0));
                self.glyphs.insert(key, id.clone());
                id
            };
            let t = run.transform
                * Affine::translate((g.x as f64, g.y as f64))
                * run.glyph_transform.unwrap_or(Affine::IDENTITY)
                * Affine::scale_non_uniform(1.0, -1.0);
            let _ = write!(
                self.body,
                "<use xlink:href=\"#{id}\" transform=\"{}\"/>",
                matrix(t)
            );
        }
        self.body.push_str("</g>");
        Ok(())
    }
    fn shadow(&mut self, c: &BoxShadowCommand) {
        let g = BoxShadowGeometry::new(&c.box_shape, c.offset, c.spread, c.std_dev, c.kind);
        let clipped = g.needs_clip();
        if clipped {
            self.clip(&g.area, Fill::NonZero, c.transform);
        }
        let blur = 3.0 * g.std_dev;
        let (shape, filter) = if blur > 0.0 {
            let mut bounds = g.shadow.rect.inflate(blur, blur);
            let shape = if g.is_inset() {
                // The solid part has to reach past the box, or its outer edge would blur too.
                bounds = bounds.union(g.box_shape.rect.inflate(blur, blur));
                let mut frame = bounds.to_path(0.1);
                frame.extend(g.shadow.to_path(0.1).reverse_subpaths());
                frame
            } else {
                g.shadow.to_path(0.1)
            };
            let id = self.id("shadow");
            let _ = write!(
                self.defs,
                "<filter id=\"{id}\" filterUnits=\"userSpaceOnUse\" x=\"{}\" y=\"{}\" width=\"{}\" height=\"{}\" color-interpolation-filters=\"sRGB\"><feGaussianBlur stdDeviation=\"{}\"/></filter>",
                bounds.x0,
                bounds.y0,
                bounds.width(),
                bounds.height(),
                g.std_dev
            );
            (shape, format!(" filter=\"url(#{id})\""))
        } else {
            (g.unblurred_path(), String::new())
        };
        let _ = write!(
            self.body,
            "<g transform=\"{}\"><path d=\"{}\" fill=\"{}\" fill-opacity=\"{}\"{filter}/></g>",
            matrix(c.transform),
            path(&shape),
            color(c.color),
            alpha(c.color)
        );
        if clipped {
            self.layers.pop();
            self.body.push_str("</g>");
        }
    }
    fn commands(&mut self, scene: &Scene) -> Result<()> {
        for cmd in &scene.commands {
            match cmd {
                RenderCommand::PushClipLayer(c) => self.clip(&c.clip, c.fill, c.transform),
                RenderCommand::PushLayer(c) => {
                    if c.filter.is_some()
                        || c.backdrop_filter.is_some()
                        || c.blend != peniko::BlendMode::default()
                    {
                        return Err("Native SVG does not yet support filtered or non-normal compositing layers; use PNG".into());
                    }
                    self.clip(&c.clip, c.fill, c.transform);
                    let _ = write!(self.body, "<g opacity=\"{}\">", c.alpha);
                    // One logical layer closes both the clipping and opacity group.
                    *self.layers.last_mut().unwrap() = 2;
                }
                RenderCommand::PopLayer => {
                    let count = self.layers.pop().ok_or("Unbalanced native SVG layers")?;
                    for _ in 0..count {
                        self.body.push_str("</g>");
                    }
                }
                RenderCommand::Fill(c) => {
                    self.fill(&c.shape, c.fill, c.transform, &c.brush, c.brush_transform)?
                }
                RenderCommand::Stroke(c) => {
                    if c.style.start_cap != c.style.end_cap {
                        let outline = kurbo::stroke(
                            c.shape.elements().iter().copied(),
                            &c.style,
                            &StrokeOpts::default(),
                            0.01,
                        );
                        self.fill(
                            &outline,
                            Fill::NonZero,
                            c.transform,
                            &c.brush,
                            c.brush_transform,
                        )?;
                    } else {
                        let brush = self
                            .brush(&c.brush, c.brush_transform)?
                            .replace("fill=", "stroke=")
                            .replace("fill-opacity=", "stroke-opacity=");
                        let cap = match c.style.start_cap {
                            kurbo::Cap::Butt => "butt",
                            kurbo::Cap::Square => "square",
                            kurbo::Cap::Round => "round",
                        };
                        let join = match c.style.join {
                            Join::Miter => "miter",
                            Join::Bevel => "bevel",
                            Join::Round => "round",
                        };
                        let dash = c
                            .style
                            .dash_pattern
                            .iter()
                            .map(|v| v.to_string())
                            .collect::<Vec<_>>()
                            .join(" ");
                        let _ = write!(
                            self.body,
                            "<path d=\"{}\" transform=\"{}\" fill=\"none\" {brush} stroke-width=\"{}\" stroke-linecap=\"{cap}\" stroke-linejoin=\"{join}\" stroke-miterlimit=\"{}\" stroke-dasharray=\"{dash}\" stroke-dashoffset=\"{}\"/>",
                            path(&c.shape),
                            matrix(c.transform),
                            c.style.width,
                            c.style.miter_limit,
                            c.style.dash_offset
                        );
                    }
                }
                RenderCommand::GlyphRun(c) => {
                    if !matches!(c.style, Style::Fill(_)) {
                        return Err("Native SVG does not yet support stroked glyphs".into());
                    }
                    self.glyphs(c)?;
                }
                RenderCommand::BoxShadow(c) => self.shadow(c),
                RenderCommand::PushMaskLayer(_) => {
                    return Err("Native SVG does not support CSS masks; use PNG".into());
                }
            }
        }
        if !self.layers.is_empty() {
            return Err("Unbalanced native SVG layers".into());
        }
        Ok(())
    }
}

pub(super) fn export(
    scene: &Scene,
    width: u32,
    height: u32,
    title: &str,
    description: &str,
) -> Result<String> {
    let mut w = Writer::default();
    w.commands(scene)?;
    Ok(format!(
        "<svg xmlns=\"http://www.w3.org/2000/svg\" xmlns:xlink=\"http://www.w3.org/1999/xlink\" width=\"{width}\" height=\"{height}\" viewBox=\"0 0 {width} {height}\" role=\"img\"><title>{}</title><desc>{}</desc><defs>{}</defs>{}</svg>",
        escape(&xml_text(title)),
        escape(&xml_text(description)),
        w.defs,
        w.body
    ))
}

fn xml_text(value: &str) -> String {
    value.chars().filter(|c| matches!(*c, '\t' | '\n' | '\r' | '\u{20}'..='\u{d7ff}' | '\u{e000}'..='\u{fffd}' | '\u{10000}'..='\u{10ffff}')).collect()
}
