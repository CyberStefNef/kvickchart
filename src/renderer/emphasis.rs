//! Dims series layers in a prepared scene. Every item keeps its own color, and
//! undimming puts the exact original values back.
use super::*;
use crate::coordinates::Color;
use crate::native_emphasis_color;

/// Transient highlight of one series, which outlives scene rebuilds.
#[derive(Clone, Debug, PartialEq)]
pub(crate) struct SeriesEmphasis {
    pub series_id: String,
    pub dim_opacity: f32,
}

impl SeriesEmphasis {
    pub(crate) fn factor(&self, series_id: &str) -> f32 {
        if self.series_id == series_id {
            1.0
        } else {
            self.dim_opacity
        }
    }
}

/// Original colors of a dimmed layer, as runs of equal values per color channel.
#[derive(Clone, Debug)]
pub(crate) struct DimmedLayer {
    factor: f32,
    channels: Vec<Vec<(Color, usize)>>,
}

#[derive(Clone, Copy)]
pub(crate) enum Paint {
    Fill,
    Stroke,
}

trait ColorVisitor {
    fn visit<'a>(&mut self, paint: Paint, colors: impl Iterator<Item = &'a mut Color>);
}

struct Dim(DimmedLayer);

impl ColorVisitor for Dim {
    fn visit<'a>(&mut self, _: Paint, colors: impl Iterator<Item = &'a mut Color>) {
        let mut runs: Vec<(Color, usize)> = Vec::new();
        for color in colors {
            match runs.last_mut() {
                Some((last, count)) if last == color => *count += 1,
                _ => runs.push((*color, 1)),
            }
            *color = native_emphasis_color(*color, self.0.factor);
        }
        self.0.channels.push(runs);
    }
}

struct Restore(std::vec::IntoIter<Vec<(Color, usize)>>);

impl ColorVisitor for Restore {
    fn visit<'a>(&mut self, _: Paint, colors: impl Iterator<Item = &'a mut Color>) {
        let runs = self.0.next().unwrap_or_default();
        let saved = runs
            .into_iter()
            .flat_map(|(color, count)| std::iter::repeat_n(color, count));
        for (color, saved) in colors.zip(saved) {
            *color = saved;
        }
    }
}

struct Recolor {
    fill: [Color; 2],
    stroke: [Color; 2],
    complete: bool,
}

impl ColorVisitor for Recolor {
    fn visit<'a>(&mut self, paint: Paint, colors: impl Iterator<Item = &'a mut Color>) {
        let [old, new] = match paint {
            Paint::Fill => self.fill,
            Paint::Stroke => self.stroke,
        };
        for color in colors {
            if *color == old {
                *color = new;
            } else {
                self.complete = false;
            }
        }
    }
}

impl PreparedScene {
    fn visit_layer_colors(&mut self, index: usize, visitor: &mut impl ColorVisitor) {
        let Some(layer) = self.layer_ranges.get(index).cloned() else {
            return;
        };
        let mut marker = layer.marker;
        if scatter::eligible(self) {
            // The first marker holds the style that the whole layer shares.
            marker.end = marker.end.min(marker.start + 1);
        }
        let solids = &mut self.solid_vertices[layer.solid];
        visitor.visit(Paint::Fill, solids.iter_mut().map(|v| &mut v.color));
        visitor.visit(
            Paint::Stroke,
            solids
                .iter_mut()
                .filter(|v| v.stroke_width > 0.0)
                .map(|v| &mut v.stroke),
        );
        visitor.visit(
            Paint::Stroke,
            self.line_segments[layer.line]
                .iter_mut()
                .map(|v| &mut v.color),
        );
        visitor.visit(
            Paint::Stroke,
            self.compact_line_segments[layer.compact_line]
                .iter_mut()
                .map(|v| &mut v.color),
        );
        visitor.visit(
            Paint::Fill,
            self.marker_instances[marker]
                .iter_mut()
                .map(|v| &mut v.color),
        );
        if self
            .line_draws
            .iter()
            .any(|draw| draw.kind == crate::geometry::LineSceneKind::Resident(index))
        {
            let styles = &mut self.resident_styles[index * 6..index * 6 + 6];
            visitor.visit(Paint::Stroke, styles.iter_mut().map(|v| &mut v.color));
        }
    }

    fn set_layer_dim(&mut self, index: usize, factor: f32) {
        self.dimmed_layers
            .resize_with(self.layer_ranges.len(), || None);
        if let Some(dimmed) = self.dimmed_layers[index].take() {
            self.visit_layer_colors(index, &mut Restore(dimmed.channels.into_iter()));
        }
        if factor != 1.0 {
            let mut dim = Dim(DimmedLayer {
                factor,
                channels: Vec::new(),
            });
            self.visit_layer_colors(index, &mut dim);
            self.dimmed_layers[index] = Some(dim.0);
        }
        // Heatmap textures hold values, so their strips dim as a whole.
        if let Some(id) = self.layer_ids.get(index) {
            for strip in self.heatmaps.iter_mut().filter(|s| &s.series_id == id) {
                strip.dim = factor;
            }
        }
    }

    fn layer_dim(&self, index: usize) -> f32 {
        let dimmed = self.dimmed_layers.get(index).and_then(Option::as_ref);
        dimmed.map_or(1.0, |layer| layer.factor)
    }

    /// Returns the layers whose colors changed. A highlighted series that this
    /// scene does not show dims nothing.
    pub(crate) fn set_emphasis(&mut self, emphasis: Option<&SeriesEmphasis>) -> Vec<usize> {
        let emphasis = emphasis.filter(|emphasis| self.layer_ids.contains(&emphasis.series_id));
        let factors: Vec<_> = self
            .layer_ids
            .iter()
            .map(|id| emphasis.map_or(1.0, |emphasis| emphasis.factor(id)))
            .collect();
        let mut changed = Vec::new();
        for (index, factor) in factors.into_iter().enumerate() {
            if self.layer_dim(index) != factor {
                self.set_layer_dim(index, factor);
                changed.push(index);
            }
        }
        changed
    }

    /// Replace the plain series colors, given as old and new. Returns false when
    /// the layer has other colors as well, which only a rebuild can derive.
    pub(crate) fn recolor_layer(
        &mut self,
        index: usize,
        fill: [Color; 2],
        stroke: [Color; 2],
    ) -> bool {
        let factor = self.layer_dim(index);
        self.set_layer_dim(index, 1.0);
        let mut recolor = Recolor {
            fill,
            stroke,
            complete: true,
        };
        self.visit_layer_colors(index, &mut recolor);
        self.set_layer_dim(index, factor);
        recolor.complete
    }
}

impl ChartRenderer {
    pub(crate) fn set_emphasis(&mut self, emphasis: Option<&SeriesEmphasis>) {
        let Some(mut cache) = self.generated_scene_cache.take() else {
            return;
        };
        let changed = cache.scene.set_emphasis(emphasis);
        if !changed.is_empty() {
            self.invalidate_colors();
        }
        if cache.buffers_current {
            for index in changed {
                self.write_layer_colors(&cache.scene, index);
            }
        }
        self.generated_scene_cache = Some(cache);
    }

    /// Returns false when the new style needs a rebuilt scene.
    pub(crate) fn set_series_colors(
        &mut self,
        series_id: &str,
        color_override: Option<Color>,
        fill: [Color; 2],
        stroke: [Color; 2],
    ) -> bool {
        // An upload in progress was built with the old colors.
        let mut complete = self.native_scene_upload.is_none();
        let Some(mut cache) = self.generated_scene_cache.take() else {
            return complete;
        };
        if let Some(index) = cache.scene.layer_ids.iter().position(|id| id == series_id) {
            self.invalidate_colors();
            if let Some(slot) = cache.scene.palette.colors.get_mut(index) {
                *slot = color_override.unwrap_or([0.0; 4]);
                self.palette
                    .write((index * std::mem::size_of::<Color>()) as u64, &[*slot]);
            }
            // With an override, vertices often name a palette slot that stays the same.
            if fill[0] != fill[1] || stroke[0] != stroke[1] {
                complete &= cache.scene.recolor_layer(index, fill, stroke);
                if cache.buffers_current {
                    self.write_layer_colors(&cache.scene, index);
                }
            }
        }
        self.generated_scene_cache = Some(cache);
        complete
    }

    fn invalidate_colors(&mut self) {
        self.presented_frame = None;
        self.pane_axes_frame = None;
        if let Some(raster) = self.reveal_raster.as_mut() {
            raster.dirty = true;
        }
        if let Some(raster) = self.pan_raster.as_mut() {
            raster.invalidate(false);
        }
    }

    fn write_layer_colors(&mut self, scene: &PreparedScene, index: usize) {
        let Some(layer) = scene.layer_ranges.get(index).cloned() else {
            return;
        };
        if let Some(compact) = self.compact_markers.as_mut() {
            if let Some(marker) = scene.marker_instances[layer.marker].first() {
                compact.set_color(index, marker.color);
            }
        } else {
            write_buffer_range(
                &self.marker_instance_buffer,
                &scene.marker_instances,
                layer.marker,
            );
        }
        write_buffer_range(
            &self.solid_vertex_buffer,
            &scene.solid_vertices,
            layer.solid,
        );
        write_buffer_range(&self.line_segment_buffer, &scene.line_segments, layer.line);
        write_buffer_range(
            &self.reduced_segment_buffer,
            &scene.compact_line_segments,
            layer.compact_line,
        );
        let styles = index * 6..(index * 6 + 6).min(scene.resident_styles.len());
        if !styles.is_empty() {
            write_buffer_range(&self.resident_style_buffer, &scene.resident_styles, styles);
        }
    }
}
