//! Measured HTML text placement. Keep axis labels outside the plot, account for
//! rotated bounds, and cull colliding tick labels without changing data or ticks.
use super::{Result, escape, hex};
use blitz_html::HtmlDocument;
use kvickchart::native::{LabelKind, PresentationLabel, TextAnchor};
use serde_json::{Value, json};
use std::collections::BTreeMap;

#[derive(Clone, Copy, Debug, Default)]
pub(crate) struct Bounds {
    pub x0: f64,
    pub y0: f64,
    pub x1: f64,
    pub y1: f64,
}
#[derive(Clone, Debug)]
pub(crate) struct Placed {
    pub x: f64,
    pub y: f64,
    anchor: f64,
    vertical: f64,
    width: f64,
    height: f64,
    rotation: (f64, f64),
    pub visible: bool,
    pub bounds: Bounds,
}
impl Placed {
    fn update_bounds(&mut self, angle: f64) {
        let (sin, cos) = angle.to_radians().sin_cos();
        self.rotation = (sin, cos);
        let mut b = Bounds {
            x0: f64::INFINITY,
            y0: f64::INFINITY,
            x1: f64::NEG_INFINITY,
            y1: f64::NEG_INFINITY,
        };
        for x in [0.0, self.width] {
            for y in [0.0, self.height] {
                let (x, y) = (
                    x - self.width * self.anchor,
                    y - self.height * self.vertical,
                );
                let (x, y) = (self.x + x * cos - y * sin, self.y + x * sin + y * cos);
                b.x0 = b.x0.min(x);
                b.x1 = b.x1.max(x);
                b.y0 = b.y0.min(y);
                b.y1 = b.y1.max(y);
            }
        }
        self.bounds = b;
    }
    /// Separating-axis test on the actual rotated line boxes. Axis-aligned
    /// bounds are useful for clipping but incorrectly reject angled neighbors.
    pub(crate) fn overlaps(&self, other: &Self, gap: f64) -> bool {
        if self.width == 0.0 || self.height == 0.0 || other.width == 0.0 || other.height == 0.0 {
            return false;
        }
        if self.bounds.x1 + gap <= other.bounds.x0
            || other.bounds.x1 + gap <= self.bounds.x0
            || self.bounds.y1 + gap <= other.bounds.y0
            || other.bounds.y1 + gap <= self.bounds.y0
        {
            return false;
        }
        let axes = |p: &Self| {
            let (s, c) = p.rotation;
            [[c, s], [-s, c]]
        };
        let center = |p: &Self| {
            let (s, c) = p.rotation;
            let x = p.width * (0.5 - p.anchor);
            let y = p.height * (0.5 - p.vertical);
            [p.x + x * c - y * s, p.y + x * s + y * c]
        };
        let a = center(self);
        let b = center(other);
        let u = axes(self);
        let v = axes(other);
        let dot = |a: [f64; 2], b: [f64; 2]| a[0] * b[0] + a[1] * b[1];
        for axis in u.into_iter().chain(v) {
            let distance = dot([b[0] - a[0], b[1] - a[1]], axis).abs();
            let radius = self.width * 0.5 * dot(u[0], axis).abs()
                + self.height * 0.5 * dot(u[1], axis).abs()
                + other.width * 0.5 * dot(v[0], axis).abs()
                + other.height * 0.5 * dot(v[1], axis).abs();
            if distance + 1e-6 >= radius + gap {
                return false;
            }
        }
        true
    }
}
pub(crate) struct LabelLayout {
    pub placed: Vec<Placed>,
}
impl LabelLayout {
    pub fn new(labels: &[PresentationLabel], font: f64) -> Self {
        let placed = labels
            .iter()
            .map(|label| {
                let mut p = Placed {
                    x: label.x,
                    y: label.y,
                    anchor: match label.anchor {
                        TextAnchor::Start => 0.0,
                        TextAnchor::Middle => 0.5,
                        TextAnchor::End => 1.0,
                    },
                    vertical: 0.8,
                    width: 0.0,
                    height: 0.0,
                    rotation: (0.0, 1.0),
                    visible: true,
                    bounds: Bounds::default(),
                };
                if let Some(axis) = label.axis.as_ref().filter(|a| !a.polar) {
                    if label.kind == LabelKind::Tick {
                        match axis.side.as_str() {
                            "bottom" | "top" => {
                                let (sin, cos) = label.angle.to_radians().sin_cos();
                                let bottom = axis.side == "bottom";
                                p.anchor = if sin.abs() < 1e-6 {
                                    0.5
                                } else if (sin < 0.0) == bottom {
                                    1.0
                                } else {
                                    0.0
                                };
                                p.vertical = if (cos >= 0.0) == bottom { 0.0 } else { 1.0 };
                                if bottom {
                                    p.y -= font * 0.8;
                                }
                            }
                            _ => {
                                p.y -= font * 0.35;
                                p.vertical = 0.5;
                            }
                        }
                    } else {
                        p.vertical = 0.5;
                    }
                }
                p
            })
            .collect();
        Self { placed }
    }
    pub fn html(&self, labels: &[PresentationLabel]) -> String {
        let mut html = String::new();
        for (i, (label, p)) in labels.iter().zip(&self.placed).enumerate() {
            let kind = match label.kind {
                LabelKind::Axis => "axis-label kvick-axis-label",
                LabelKind::Tick => "tick kvick-axis-tick-label",
                LabelKind::Cell => "cell-label kvick-cell-label",
                LabelKind::Annotation => "annotation kvick-annotation",
            };
            let paint = if matches!(label.kind, LabelKind::Cell | LabelKind::Annotation) {
                format!("--label-color:{};", hex(label.color))
            } else {
                String::new()
            };
            let axis = label
                .axis
                .as_ref()
                .map(|a| {
                    format!(
                        " data-axis-id=\"{}\" data-pane-id=\"{}\" data-side=\"{}\"",
                        escape(&a.axis_id),
                        escape(&a.pane_id),
                        escape(&a.side)
                    )
                })
                .unwrap_or_default();
            html += &format!(
                "<span id=\"chart-label-{i}\" class=\"label {kind}\"{axis} style=\"left:{:.3}px;top:{:.3}px;--label-size:{:.3}px;{paint}{}transform-origin:{:.1}% {:.1}%;transform:translate({:.1}%,{:.1}%) rotate({:.3}deg)\">{}</span>",
                p.x,
                p.y,
                label.size,
                if p.visible { "" } else { "visibility:hidden;" },
                p.anchor * 100.0,
                p.vertical * 100.0,
                -p.anchor * 100.0,
                -p.vertical * 100.0,
                label.angle,
                escape(&label.text)
            );
        }
        html
    }
    pub fn measure(
        &mut self,
        doc: &HtmlDocument,
        labels: &[PresentationLabel],
        gap: f64,
    ) -> Result<()> {
        let mut groups: BTreeMap<(&str, &str), Vec<usize>> = BTreeMap::new();
        for (i, (label, p)) in labels.iter().zip(&mut self.placed).enumerate() {
            let id = doc
                .query_selector(&format!("#chart-label-{i}"))
                .map_err(|e| format!("{e:?}"))?
                .ok_or("Missing label node")?;
            let bounds = doc
                .get_client_bounding_rect(id)
                .ok_or("Label has no layout box")?;
            p.width = bounds.width;
            p.height = bounds.height;
            p.update_bounds(label.angle);
            if let Some(a) = label.axis.as_ref().filter(|a| !a.polar) {
                groups.entry((&a.pane_id, &a.axis_id)).or_default().push(i);
            }
        }
        for indices in groups.values() {
            let axis = labels[indices[0]].axis.as_ref().unwrap();
            let horizontal = matches!(axis.side.as_str(), "top" | "bottom");
            let mut ticks: Vec<_> = indices
                .iter()
                .copied()
                .filter(|i| labels[*i].kind == LabelKind::Tick)
                .collect();
            ticks.sort_by(|a, b| {
                let a = &self.placed[*a];
                let b = &self.placed[*b];
                (if horizontal { a.x } else { a.y }).total_cmp(&if horizontal { b.x } else { b.y })
            });
            // X-axis spacing must not remove the row identities of heatmaps
            // and timelines. Their Y labels are placed and measured separately.
            if horizontal && let (Some(&first), Some(&last)) = (ticks.first(), ticks.last()) {
                let mut shown = vec![first];
                let keep_last =
                    ticks.len() > 1 && !self.placed[first].overlaps(&self.placed[last], gap);
                for &i in ticks.iter().skip(1) {
                    let clear = shown
                        .iter()
                        .all(|j| !self.placed[i].overlaps(&self.placed[*j], gap));
                    let show = clear
                        && if i == last {
                            keep_last
                        } else {
                            !keep_last || !self.placed[i].overlaps(&self.placed[last], gap)
                        };
                    self.placed[i].visible = show;
                    if show {
                        shown.push(i);
                    }
                }
            }
            let ticks: Vec<_> = ticks
                .into_iter()
                .filter(|i| self.placed[*i].visible)
                .collect();
            for &i in indices
                .iter()
                .filter(|i| labels[**i].kind == LabelKind::Axis)
            {
                if ticks.is_empty() {
                    continue;
                }
                let p = &self.placed[i];
                let delta = match axis.side.as_str() {
                    "bottom" => {
                        ticks
                            .iter()
                            .map(|i| self.placed[*i].bounds.y1)
                            .fold(f64::NEG_INFINITY, f64::max)
                            + gap
                            + 4.0
                            - p.bounds.y0
                    }
                    "top" => {
                        ticks
                            .iter()
                            .map(|i| self.placed[*i].bounds.y0)
                            .fold(f64::INFINITY, f64::min)
                            - gap
                            - 4.0
                            - p.bounds.y1
                    }
                    "left" => {
                        ticks
                            .iter()
                            .map(|i| self.placed[*i].bounds.x0)
                            .fold(f64::INFINITY, f64::min)
                            - gap
                            - 4.0
                            - p.bounds.x1
                    }
                    _ => {
                        ticks
                            .iter()
                            .map(|i| self.placed[*i].bounds.x1)
                            .fold(f64::NEG_INFINITY, f64::max)
                            + gap
                            + 4.0
                            - p.bounds.x0
                    }
                };
                let p = &mut self.placed[i];
                if horizontal {
                    p.y += delta;
                } else {
                    p.x += delta;
                }
                p.update_bounds(labels[i].angle);
            }
        }
        Ok(())
    }
    /// Grow only margins that are too small; CSS font measurements include the
    /// complete transformed box, including the first/last tick and axis title.
    pub fn margins(&self, labels: &[PresentationLabel]) -> Option<Vec<(String, [f64; 4])>> {
        let mut panes: BTreeMap<String, ([f64; 4], [f64; 4])> = BTreeMap::new();
        for (label, p) in labels.iter().zip(&self.placed) {
            if !p.visible {
                continue;
            }
            let Some(axis) = &label.axis else {
                continue;
            };
            let (original, needed) = panes
                .entry(axis.pane_id.clone())
                .or_insert((axis.margins, axis.margins));
            let [x, y, w, h] = axis.plot;
            let bounds = [
                x - p.bounds.x0 + 4.0,
                p.bounds.x1 - x - w + 4.0,
                y - p.bounds.y0 + 4.0,
                p.bounds.y1 - y - h + 4.0,
            ];
            for i in 0..4 {
                // A centered title moves by half the added margin as the plot
                // shrinks. Compensate for that movement when fitting its ends.
                let centered = label.kind == LabelKind::Axis
                    && (i < 2) == matches!(axis.side.as_str(), "top" | "bottom");
                let required = if centered {
                    original[i] + 2.0 * (bounds[i] - original[i])
                } else {
                    bounds[i]
                };
                needed[i] = needed[i].max((required - 1e-4).ceil());
            }
        }
        if panes
            .values()
            .any(|(old, new)| (0..4).any(|i| new[i] > old[i] + 0.5))
        {
            Some(panes.into_iter().map(|(id, (_, new))| (id, new)).collect())
        } else {
            None
        }
    }
    pub fn metrics(&self, labels: &[PresentationLabel]) -> Value {
        let visible = labels
            .iter()
            .zip(&self.placed)
            .filter(|(l, p)| l.axis.is_some() && p.visible)
            .count();
        let hidden = labels
            .iter()
            .zip(&self.placed)
            .filter(|(l, p)| l.axis.is_some() && !p.visible)
            .count();
        json!({"visible":visible,"hidden_ticks":hidden})
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn rotated_rectangles_can_fit_despite_overlapping_axis_aligned_bounds() {
        let mut a = Placed {
            x: 0.0,
            y: 0.0,
            anchor: 0.0,
            vertical: 0.0,
            width: 80.0,
            height: 14.0,
            rotation: (0.0, 1.0),
            visible: true,
            bounds: Bounds::default(),
        };
        a.update_bounds(30.0);
        let mut b = a.clone();
        b.x = 40.0;
        b.update_bounds(30.0);
        assert!(a.bounds.x1 > b.bounds.x0);
        assert!(
            !a.overlaps(&b, 4.0),
            "parallel dates have 20px perpendicular spacing and a 14px line box"
        );
        b.x = 20.0;
        b.update_bounds(30.0);
        assert!(
            a.overlaps(&b, 4.0),
            "10px perpendicular spacing cannot fit a 14px line box"
        );
        a.update_bounds(0.0);
        b.x = 83.0;
        b.update_bounds(0.0);
        assert!(a.overlaps(&b, 4.0));
        b.x = 84.0;
        b.update_bounds(0.0);
        assert!(!a.overlaps(&b, 4.0));
    }
}
