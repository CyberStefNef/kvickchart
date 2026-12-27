use super::*;

/// The vertices of a scene on the GPU.
pub(super) struct SceneBuffers {
    pub solids: Buffer,
    pub fills: Buffer,
    pub segments: Buffer,
    pub compact_segments: Buffer,
    pub markers: Buffer,
    pub points: Buffer,
    pub styles: Buffer,
    pub cells: Buffer,
    /// The uniforms of each cell layer.
    pub cell_styles: Vec<Buffer>,
    /// The values of the cell layers with a grid.
    pub cell_grids: Vec<Option<Texture>>,
    pub point_layers: Vec<points::PointBuffers>,
}

impl SceneBuffers {
    pub fn new(gl: &Rc<Gl>) -> Self {
        let empty = || gl.vertex_buffer(0);
        Self {
            solids: empty(),
            fills: empty(),
            segments: empty(),
            compact_segments: empty(),
            markers: empty(),
            points: empty(),
            styles: empty(),
            cells: empty(),
            cell_styles: Vec::new(),
            cell_grids: Vec::new(),
            point_layers: Vec::new(),
        }
    }

    /// Uploads a whole scene at once.
    pub fn replace(&mut self, gl: &Rc<Gl>, scene: &PreparedScene) {
        points::resize(&mut self.point_layers, gl, &scene.point_layers);
        for (buffers, layer) in self.point_layers.iter_mut().zip(&scene.point_layers) {
            buffers.replace(layer);
        }
        self.markers.replace(&scene.marker_instances);
        self.solids.replace(&scene.solid_vertices);
        self.fills.replace(&scene.fills);
        self.segments.replace(&scene.line_segments);
        self.compact_segments.replace(&scene.compact_line_segments);
        self.points.replace(&scene.resident_points);
        self.styles.replace(&scene.resident_styles);
        self.cells.replace(&scene.cells);
        self.cell_styles = cells::styles(gl, scene);
        self.cell_grids = cells::grids(gl, scene);
    }

    /// Uploads the colors of one series again.
    pub fn write_layer(&self, scene: &PreparedScene, index: usize) {
        let Some(layer) = scene.layer_ranges.get(index).cloned() else {
            return;
        };
        for (layer, buffers) in scene.point_layers.iter().zip(&self.point_layers) {
            if layer.series == index {
                buffers.write_style(layer);
            }
        }
        write_range(&self.markers, &scene.marker_instances, layer.marker);
        write_range(&self.solids, &scene.solid_vertices, layer.solid);
        write_range(&self.fills, &scene.fills, layer.fill);
        write_range(&self.segments, &scene.line_segments, layer.line);
        write_range(
            &self.compact_segments,
            &scene.compact_line_segments,
            layer.compact_line,
        );
        for (layer, style) in scene.cell_layers.iter().zip(&self.cell_styles) {
            if layer.series == index {
                cells::write_style(style, layer);
            }
        }
        let styles = index * 6..(index * 6 + 6).min(scene.resident_styles.len());
        if !styles.is_empty() {
            write_range(&self.styles, &scene.resident_styles, styles);
        }
    }
}

fn write_range<T: bytemuck::Pod>(buffer: &Buffer, values: &[T], range: std::ops::Range<usize>) {
    buffer.write(
        (range.start * std::mem::size_of::<T>()) as u64,
        &values[range],
    );
}
