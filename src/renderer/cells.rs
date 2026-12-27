//! Heatmap cells at any place. Each is a position and a value, so that a view only needs another
//! transform and new colors only need another uniform. Many in regular columns and rows are only
//! values, in a texture.
use super::*;
use crate::geometry::{CellGrid, CellLayer, ResidentLineBox};

#[repr(C)]
#[derive(Clone, Copy, bytemuck::Pod, bytemuck::Zeroable)]
struct CellStyle {
    colors: [[f32; 4]; crate::geometry::CELL_COLORS],
    /// In a grid, how many steps a cell reaches from its middle.
    half_size: [f32; 2],
    value_scale: f32,
    value_shift: f32,
    opacity: f32,
    count: f32,
    /// How many pixels a cell reaches over its neighbors, and nothing. In a grid, its columns and
    /// rows.
    overlap_or_size: [f32; 2],
    /// The pixels between two cells, and nothing.
    gap: [f32; 4],
}

impl CellStyle {
    fn new(layer: &CellLayer) -> Self {
        let mut colors = [[0.0; 4]; crate::geometry::CELL_COLORS];
        colors[..layer.colors.len()].copy_from_slice(&layer.colors);
        let [value_scale, value_shift] = layer.value_map();
        let opacity = layer.opacity * layer.dim;
        // Rounding must not leave a gap between two cells. Translucent ones would show the overlap.
        let opaque = opacity >= 1.0 && layer.colors.iter().all(|color| color[3] >= 1.0);
        let (half_size, overlap_or_size) = match &layer.grid {
            Some(grid) => (
                grid.reach(layer.half_size),
                grid.size.map(|cells| cells as f32),
            ),
            None => {
                let overlap = if opaque { 1.0 / 32.0 } else { 0.0 };
                (layer.half_size, [overlap, 0.0])
            }
        };
        Self {
            colors,
            half_size,
            value_scale,
            value_shift,
            opacity,
            count: layer.colors.len() as f32,
            overlap_or_size,
            gap: [layer.gap, 0.0, 0.0, 0.0],
        }
    }
}

pub(super) fn styles(gl: &Rc<Gl>, scene: &PreparedScene) -> Vec<Buffer> {
    let layers = scene.cell_layers.iter();
    layers
        .map(|layer| gl.uniform_block(&CellStyle::new(layer)))
        .collect()
}

pub(super) fn write_style(buffer: &Buffer, layer: &CellLayer) {
    buffer.replace(&[CellStyle::new(layer)]);
}

fn grid_texture(gl: &Rc<Gl>, grid: &CellGrid) -> Texture {
    let size = grid.texture_size(gl.max_texture_size() as usize);
    gl.empty_float_texture(size.map(|texels| texels as u32))
}

/// The textures of the layers of a scene that have a grid.
pub(super) fn grids(gl: &Rc<Gl>, scene: &PreparedScene) -> Vec<Option<Texture>> {
    let layers = scene.cell_layers.iter();
    layers
        .map(|layer| {
            let grid = layer.grid.as_ref()?;
            let texture = grid_texture(gl, grid);
            gl.write_floats(&texture, 0, &grid.values);
            Some(texture)
        })
        .collect()
}

/// Sends the grids of a scene to the GPU little by little.
#[derive(Default)]
pub(super) struct GridUpload {
    pub textures: Vec<Option<Texture>>,
    layer: usize,
    row: usize,
}

impl GridUpload {
    /// Returns whether the GPU has all values. Nothing needs those in the memory any more then.
    pub fn step(&mut self, gl: &Rc<Gl>, scene: &mut PreparedScene) -> bool {
        while let Some(layer) = scene.cell_layers.get_mut(self.layer) {
            if self.textures.len() == self.layer {
                let texture = layer.grid.as_ref().map(|grid| grid_texture(gl, grid));
                self.textures.push(texture);
            }
            if let (Some(grid), Some(texture)) = (&mut layer.grid, &self.textures[self.layer]) {
                let width = texture.size[0] as usize;
                let values = grid.texture_rows(width, self.row, SCENE_UPLOAD_CHUNK_BYTES / 4);
                if !values.is_empty() {
                    gl.write_floats(texture, self.row, &grid.values[values.clone()]);
                    self.row += values.len().div_ceil(width);
                    return false;
                }
                grid.values = Vec::new();
            }
            self.layer += 1;
            self.row = 0;
        }
        true
    }
}

impl ChartRenderer {
    pub(super) fn draw_cells<'a>(
        &'a self,
        pass: &mut Pass<'a>,
        buffers: &'a SceneBuffers,
        scene: &PreparedScene,
        [group, series]: [usize; 2],
        uniforms: Option<SolidUniforms>,
    ) {
        let styles = buffers.cell_styles.iter().zip(&buffers.cell_grids);
        for (layer, (style, texture)) in scene.cell_layers.iter().zip(styles) {
            if layer.series != series || layer.group != group {
                continue;
            }
            let viewport = pass.size().map(|size| size as f32);
            let uniforms = uniforms.unwrap_or_else(|| SolidUniforms::identity(viewport));
            if let (Some(grid), Some(texture)) = (&layer.grid, texture) {
                let [rest, per_pixel, whole] = {
                    let SolidUniforms {
                        viewport,
                        translate,
                        scale,
                        ..
                    } = uniforms;
                    grid.view(viewport, translate, scale)
                };
                let transform = [
                    rest[0],
                    rest[1],
                    per_pixel[0],
                    per_pixel[1],
                    whole[0],
                    whole[1],
                    0.0,
                    0.0,
                ];
                pass.program(self.programs.cell_grid(), transform, true);
                pass.block(style);
                pass.texture(texture);
                pass.draw(0..4);
                continue;
            }
            let scissor = scene.draw_groups[group].scissor;
            let (cells, boxes) = layer.level(uniforms.scale);
            let visible = visible_cells(boxes, cells, &uniforms, scissor);
            if visible.is_empty() {
                continue;
            }
            pass.program(self.programs.cells(), bytemuck::cast(uniforms), true);
            pass.block(style);
            pass.vertices(0, &buffers.cells, 0);
            for range in visible {
                pass.draw_instances(4, range);
            }
        }
    }
}

fn visible_cells(
    boxes: &[ResidentLineBox],
    cells: &std::ops::Range<usize>,
    uniforms: &SolidUniforms,
    scissor: [u32; 4],
) -> Vec<std::ops::Range<usize>> {
    // From clip coordinates to pixels, counted from the top.
    let [half_width, half_height] = uniforms.viewport.map(|size| size * 0.5);
    let pixels = LineUniforms {
        viewport: uniforms.viewport,
        scale: [
            uniforms.scale[0] * half_width,
            -uniforms.scale[1] * half_height,
        ],
        translate: [
            (uniforms.translate[0] + 1.0) * half_width,
            (1.0 - uniforms.translate[1]) * half_height,
        ],
        _padding: [0.0; 2],
    };
    resident_visible_boxes(boxes, cells, &pixels, scissor, 1.0)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_boxes_in_the_view_are_drawn() {
        let boxes: Vec<_> = [[-1.0, -1.0], [-1.0, 0.5], [0.5, 0.5]]
            .into_iter()
            .enumerate()
            .map(|(index, [x, y])| ResidentLineBox {
                range: index * 10..index * 10 + 10,
                min: [x, y],
                max: [x + 0.5, y + 0.5],
            })
            .collect();
        let whole = SolidUniforms::identity([200.0, 100.0]);
        let visible = |uniforms, scissor| visible_cells(&boxes, &(0..30), &uniforms, scissor);
        assert_eq!(visible(whole, [0, 0, 200, 100]), vec![0..30]);
        // The lower left and the upper right quarter of the canvas.
        assert_eq!(visible(whole, [0, 60, 100, 40]), vec![0..10]);
        assert_eq!(visible(whole, [120, 0, 80, 40]), vec![20..30]);
        let moved = SolidUniforms {
            translate: [1.2, 0.0],
            ..whole
        };
        assert_eq!(visible(moved, [0, 0, 200, 40]), vec![10..20]);
    }
}
