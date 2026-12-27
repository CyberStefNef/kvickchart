//! Texture-backed regular heatmaps. Interaction work scales with lanes and
//! displayed pixels, not the number of retained source observations.
use super::*;
use crate::geometry::{GRID_COLORS, HeatmapScene, HeatmapView};
use crate::native_heatmap::HeatmapGrid;

const TILE_SAMPLES: usize = 1024 * 1024;

#[repr(C)]
#[derive(Clone, Copy, Debug, PartialEq, bytemuck::Pod, bytemuck::Zeroable)]
pub(super) struct CellView {
    rect: [f32; 4],
    fraction: f32,
    per_pixel: f32,
    half_width: f32,
    opacity: f32,
    base: i32,
    count: u32,
    texture_offset: u32,
    texture_width: u32,
}

#[repr(C)]
#[derive(Clone, Copy, bytemuck::Pod, bytemuck::Zeroable)]
struct StyleUniform {
    colors: [[f32; 4]; GRID_COLORS],
    count: u32,
    padding: [u32; 3],
}

#[derive(Clone)]
struct Lane {
    grid: Arc<HeatmapGrid>,
    scene_index: usize,
    first: usize,
    count: usize,
    offset: usize,
    /// Texture offset and cell count of each coarser level, whose cells stand for 2, 4, 8, … samples.
    levels: Vec<(usize, usize)>,
}

/// Halves a lane until one cell is left. Each cell keeps the sample that differs most from `typical`,
/// so that a single unusual one stays visible in any view.
fn coarser_levels(samples: &[f32], typical: f32, output: &mut Vec<f32>) -> Vec<(usize, usize)> {
    let mut levels = Vec::new();
    let mut previous = samples.to_vec();
    while previous.len() > 1 {
        let next: Vec<f32> = previous
            .chunks(2)
            .map(|pair| {
                let distance = |value: f32| {
                    if value < 0.0 {
                        -1.0
                    } else {
                        (value - typical).abs()
                    }
                };
                match *pair {
                    [a, b] if distance(b) > distance(a) => b,
                    [a, ..] => a,
                    [] => -1.0,
                }
            })
            .collect();
        levels.push((output.len(), next.len()));
        output.extend_from_slice(&next);
        previous = next;
    }
    levels
}

#[derive(Clone)]
pub(super) struct Tile {
    lanes: Vec<Lane>,
    width: u32,
    texture: Rc<Texture>,
    instance_buffer: Rc<Buffer>,
    style: Rc<Buffer>,
    instances: Vec<CellView>,
    bytes: u64,
}

impl Tile {
    fn new(
        renderer: &ChartRenderer,
        scenes: &[HeatmapScene],
        series: &mut usize,
        source_offset: &mut usize,
    ) -> Self {
        let gl = &renderer.gpu.gl;
        let width_limit = gl.max_texture_size().min(1024) as usize;
        let capacity = TILE_SAMPLES.min(width_limit * width_limit);
        let colors = &scenes[*series].grid.colors;
        let mut fractions = vec![-1.0_f32; capacity];
        let mut used = 0;
        let mut lanes = Vec::new();
        while let Some(scene) = scenes
            .get(*series)
            .filter(|scene| &scene.grid.colors == colors)
        {
            let first = *source_offset;
            let count = (scene.grid.length - first).min(capacity - used);
            let span = scene.grid.domain[1] - scene.grid.domain[0];
            scene
                .grid
                .values
                .visit_present(first..first + count, |index, value| {
                    if value.is_finite() {
                        fractions[used + index - first] = if span > 0.0 {
                            ((value - scene.grid.domain[0]) / span).clamp(0.0, 1.0) as f32
                        } else {
                            0.5
                        };
                    }
                });
            lanes.push(Lane {
                grid: scene.grid.clone(),
                scene_index: *series,
                first,
                count,
                offset: used,
                levels: Vec::new(),
            });
            used += count;
            *source_offset += count;
            if *source_offset >= scene.grid.length {
                *series += 1;
                *source_offset = 0;
            }
            if used >= capacity {
                break;
            }
        }
        // The coarser levels of all lanes together have fewer cells than the lanes.
        fractions.truncate(used);
        for lane in &mut lanes {
            let samples = fractions[lane.offset..lane.offset + lane.count].to_vec();
            let span = lane.grid.domain[1] - lane.grid.domain[0];
            let typical = if span > 0.0 {
                ((lane.grid.typical - lane.grid.domain[0]) / span).clamp(0.0, 1.0) as f32
            } else {
                0.5
            };
            lane.levels = coarser_levels(&samples, typical, &mut fractions);
        }
        let width = fractions.len().min(width_limit).next_power_of_two() as u32;
        let height = fractions.len().div_ceil(width as usize) as u32;
        fractions.resize(width as usize * height as usize, -1.0);
        let mut style = StyleUniform {
            colors: [[0.0; 4]; GRID_COLORS],
            count: colors.len() as u32,
            padding: [0; 3],
        };
        style.colors[..colors.len()].copy_from_slice(colors);
        Self {
            lanes,
            width,
            texture: Rc::new(gl.float_texture([width, height], &fractions)),
            instance_buffer: Rc::new(gl.vertex_buffer(0)),
            style: Rc::new(gl.uniform_block(&style)),
            instances: Vec::new(),
            bytes: u64::from(width) * u64::from(height) * 4,
        }
    }

    fn update(&mut self, scenes: &[HeatmapScene], metrics: RenderMetrics) {
        let mut instances = Vec::with_capacity(self.lanes.len());
        for lane in &self.lanes {
            let view = scenes.get(lane.scene_index).and_then(|scene| {
                let view = tile_view(scene.view, lane, self.width, metrics)?;
                Some((view, scene.opacity * scene.dim))
            });
            if let Some((mut view, opacity)) = view {
                view.opacity = opacity;
                instances.push(view);
            } else {
                // Keep stable lane slots for per-pane draws; an empty rectangle
                // produces no fragments and never invents a source sample.
                instances.push(CellView {
                    rect: [0.0; 4],
                    fraction: 0.0,
                    per_pixel: 0.0,
                    half_width: 0.0,
                    opacity: 0.0,
                    base: 0,
                    count: 0,
                    texture_offset: 0,
                    texture_width: self.width,
                });
            }
        }
        if self.instances != instances {
            self.instance_buffer.replace(&instances);
            self.instances = instances;
        }
    }
}

fn tile_view(
    view: HeatmapView,
    lane: &Lane,
    width: u32,
    metrics: RenderMetrics,
) -> Option<CellView> {
    let Lane {
        ref grid,
        first,
        count,
        ..
    } = *lane;
    let half = grid.width / grid.step.abs() * 0.5;
    let ends = [first as f64 - half, (first + count - 1) as f64 + half]
        .map(|index| view.rect[0] + (index - view.index_at_left) / view.index_per_pixel);
    let left = ends[0].min(ends[1]).max(view.rect[0]);
    let right = ends[0].max(ends[1]).min(view.rect[0] + view.rect[2]);
    let top = view.y[0].min(view.y[1]).max(view.rect[1]);
    let bottom = view.y[0].max(view.y[1]).min(view.rect[1] + view.rect[3]);
    if ![left, right, top, bottom, view.index_per_pixel]
        .iter()
        .all(|v| v.is_finite())
        || left >= right
        || top >= bottom
    {
        return None;
    }
    let at = view.index_at_left + (left - view.rect[0]) * view.index_per_pixel - first as f64;
    let density = f64::from(metrics.device_pixel_ratio);
    // The first level that has no more cells than pixels, so that every cell covers a pixel center.
    let per_pixel = view.index_per_pixel / density;
    let level = (per_pixel.abs().log2().ceil().max(0.0) as usize).min(lane.levels.len());
    let cells = (1_u64 << level) as f64;
    let at = (at + 0.5) / cells - 0.5;
    let base = at.floor();
    let (texture_offset, count, half) = match level {
        0 => (lane.offset, count, half),
        _ => (lane.levels[level - 1].0, lane.levels[level - 1].1, 0.5),
    };
    Some(CellView {
        rect: [left, top, right, bottom].map(|v| (v * density) as f32),
        opacity: 1.0,
        fraction: (at - base) as f32,
        per_pixel: (per_pixel / cells) as f32,
        base: base as i32,
        count: count as u32,
        texture_width: width,
        half_width: half as f32,
        texture_offset: texture_offset as u32,
    })
}

#[derive(Default)]
pub(super) struct Upload {
    pub(super) tiles: Vec<Tile>,
    series: usize,
    offset: usize,
    initialized: bool,
}

impl ChartRenderer {
    /// At most four MiB of original values per worker turn. The preceding
    /// complete texture set stays visible until this scene is published.
    pub(super) fn upload_heatmap_step(
        &mut self,
        scenes: &[HeatmapScene],
        upload: &mut Upload,
    ) -> bool {
        if !upload.initialized {
            upload.initialized = true;
            let same = scenes.len() == self.heatmap_sources.len()
                && scenes
                    .iter()
                    .zip(&self.heatmap_sources)
                    .all(|(scene, source)| Arc::ptr_eq(&scene.grid, source));
            if same {
                upload.tiles = self.heatmap_tiles.clone();
                return true;
            }
        } else if upload.series >= scenes.len() {
            return true;
        }
        if upload.series >= scenes.len() {
            return true;
        }
        self.programs.heatmap();
        let tile = Tile::new(self, scenes, &mut upload.series, &mut upload.offset);
        self.heatmap_texture_uploads += 1;
        upload.tiles.push(tile);
        false
    }

    /// The displayed textures now belong to these strips, also when there are none.
    pub(super) fn install_heatmaps(&mut self, scenes: &[HeatmapScene], tiles: Vec<Tile>) {
        self.heatmap_tiles = tiles;
        self.heatmap_sources = scenes.iter().map(|strip| strip.grid.clone()).collect();
    }

    pub(super) fn update_heatmap_views(&mut self, scenes: &[HeatmapScene], metrics: RenderMetrics) {
        for tile in &mut self.heatmap_tiles {
            tile.update(scenes, metrics);
        }
    }

    pub(super) fn draw_heatmaps<'a>(
        &'a self,
        pass: &mut Pass<'a>,
        group: &crate::geometry::SceneDrawGroup,
        scene: &PreparedScene,
    ) {
        if self.heatmap_tiles.is_empty() {
            return;
        }
        let size = pass.size().map(|size| size as f32);
        // From the theme, so all of them have the same.
        let gap = scene.heatmaps.first().map_or(0.0, |strip| strip.gap);
        pass.program(
            self.programs.heatmap(),
            [size[0], size[1], gap, 0.0, 0.0, 0.0, 0.0, 0.0],
            true,
        );
        for tile in &self.heatmap_tiles {
            pass.block(&tile.style);
            pass.texture(&tile.texture);
            pass.vertices(0, &tile.instance_buffer, 0);
            let mut start = None;
            for (index, lane) in tile.lanes.iter().enumerate() {
                let belongs = scene
                    .heatmaps
                    .get(lane.scene_index)
                    .is_some_and(|strip| strip.pane_id == group.pane_id);
                if belongs && start.is_none() {
                    start = Some(index);
                }
                if !belongs && let Some(first) = start.take() {
                    pass.draw_instances(4, first..index);
                }
            }
            if let Some(first) = start {
                pass.draw_instances(4, first..tile.lanes.len());
            }
        }
    }

    pub(super) fn heatmap_texture_bytes(&self) -> u64 {
        self.heatmap_tiles.iter().map(|tile| tile.bytes).sum()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn one_unusual_sample_reaches_a_pixel_in_every_view() {
        for (usual, unusual) in [(0.0_f32, 1.0_f32), (1.0, 0.0)] {
            let mut texture = vec![usual; 100_003];
            texture[54_321] = unusual;
            texture[7] = -1.0;
            let samples = texture.clone();
            let levels = coarser_levels(&samples, usual, &mut texture);
            assert!(texture.len() < samples.len() * 2 + levels.len());
            let lane = Lane {
                grid: Arc::new(HeatmapGrid {
                    values: crate::StoredColumn::Range {
                        start: 0.0,
                        step: 0.0,
                        length: samples.len(),
                        revision: 1,
                    },
                    length: samples.len(),
                    start: 0.0,
                    step: 1.0,
                    y: 0.0,
                    width: 1.0,
                    height: 1.0,
                    domain: [0.0, 1.0],
                    colors: vec![[1.0; 4]],
                    valid_count: samples.len(),
                    typical: f64::from(usual),
                }),
                scene_index: 0,
                first: 0,
                count: samples.len(),
                offset: 0,
                levels,
            };
            for per_pixel in [0.5, 1.0, 1.5, 7.0, 199.9, -199.9, 5000.0] {
                let view = HeatmapView {
                    rect: [0.0, 0.0, 500.0, 20.0],
                    index_at_left: 54_321.0 - 250.0 * per_pixel,
                    index_per_pixel: per_pixel,
                    y: [0.0, 20.0],
                };
                let view = tile_view(view, &lane, 1024, RenderMetrics::new(500, 20, 1.0)).unwrap();
                // What the fragment shader does.
                let shown = (view.rect[0].ceil() as usize..view.rect[2].floor() as usize)
                    .filter(|pixel| {
                        let coordinate =
                            view.fraction + (*pixel as f32 + 0.5 - view.rect[0]) * view.per_pixel;
                        let nearest = (coordinate + 0.5).floor();
                        let index = view.base + nearest as i32;
                        index >= 0
                            && (index as u32) < view.count
                            && (coordinate - nearest).abs() <= view.half_width
                            && texture[view.texture_offset as usize + index as usize] == unusual
                    })
                    .count();
                assert!(shown >= 1, "{per_pixel}");
            }
        }
    }

    #[test]
    fn local_index_origin_remains_exact_near_three_hundred_million_samples() {
        let grid = Arc::new(HeatmapGrid {
            values: crate::StoredColumn::Range {
                start: 20.0,
                step: 0.0,
                length: 300_000_000,
                revision: 1,
            },
            length: 300_000_000,
            start: 0.0,
            step: 1.0,
            y: 0.0,
            width: 0.8,
            height: 1.0,
            domain: [10.0, 30.0],
            colors: vec![[1.0; 4]],
            valid_count: 300_000_000,
            typical: 20.0,
        });
        let lane = Lane {
            grid,
            scene_index: 0,
            first: 299_000_000,
            count: 1_000_000,
            offset: 0,
            levels: Vec::new(),
        };
        for density in [1.0, 2.0, 3.0] {
            for per_pixel in [0.001, -0.001] {
                let view = HeatmapView {
                    rect: [80.0, 20.0, 600.0, 300.0],
                    index_at_left: 299_999_998.17,
                    index_per_pixel: per_pixel,
                    y: [20.0, 320.0],
                };
                let metrics = RenderMetrics::new(
                    (800.0 * density) as u32,
                    (400.0 * density) as u32,
                    density as f32,
                );
                let uniform = tile_view(view, &lane, 1024, metrics).unwrap();
                for x in [0.5, 20.5, 100.5, 300.5, 599.5] {
                    let pixel = ((view.rect[0] + x) * density) as f32;
                    let coordinate =
                        uniform.fraction + (pixel - uniform.rect[0]) * uniform.per_pixel;
                    let selected = i64::from(uniform.base) + (coordinate + 0.5).floor() as i64;
                    let expected =
                        (view.index_at_left + x * per_pixel + 0.5).floor() as i64 - 299_000_000;
                    assert_eq!(selected, expected);
                }
            }
        }
    }
}
