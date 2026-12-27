//! The cells of a heatmap that stay on the GPU. Regular columns and rows only need their values.
//! Of cells at any place, those that others hide are left out.
use super::native_heatmap::{cell_colors, cells};
use super::native_mark_rows::{MarkColumns, MarkReader};
use super::shown_bars::covering_layers;
use super::*;
use crate::geometry::{
    Added, CellGrid, CellInstance, CellLayer, CellLevel, CellPlaces, CoverSieve, Lattice,
    ResidentLineBox,
};

/// So many cells are read in a step of the scene, or fewer if each needs more time.
const STEP: usize = 65_536;
const SLOW_STEP: usize = 8_192;
/// V8 replaces its baseline WASM code between calls only.
const CHUNK: usize = 4_096;
/// So many cells are skipped at once where a view does not show them.
const BOX_CELLS: usize = 1024;
/// Up to so many rows, a scene has all cells at any place.
const EXACT_ROWS: usize = 1 << 20;
/// Leaving out hidden cells is worth the time where so many of them lie on each other.
const OVERDRAW: f32 = 16.0;
/// The cells that a scene has for its closest view, at most.
const MOST_CELLS: usize = 1 << 21;
const LARGEST_SCALE: f32 = 16.0;

/// Whether a view of these cells gets a scene of its own only once it rests.
pub(super) fn native_has_long_cells(
    layout: &NativePreparedLayout,
    series: &NativePreparedSeries,
) -> bool {
    series.length > EXACT_ROWS && cells(layout, series).is_some()
}

/// The bytes that the cells take on the GPU, at most.
pub(super) fn native_cell_bytes(rows: usize) -> usize {
    rows.min(2 * MOST_CELLS) * 2 * std::mem::size_of::<CellInstance>()
}

pub(super) enum CellBuild {
    /// Puts the values from this row on into the grid.
    Grid(usize),
    /// Puts those of the columns from this one on into the grid of a view.
    GridOfView(usize),
    /// Adds the cells from this row on.
    Rows(usize),
    Levels(Box<LevelBuild>),
}

/// What all steps need.
#[derive(Clone, Copy)]
pub(super) struct CellPlan<'a> {
    pub(super) layout: &'a NativePreparedLayout,
    pub(super) series_index: usize,
    pub(super) metrics: RenderMetrics,
    /// Whether the scene is for all views.
    pub(super) whole: bool,
    /// Whether levels for close views can follow later.
    pub(super) quick: bool,
}

impl CellBuild {
    /// Starts with the rows from `known` on.
    pub(super) fn new(scene: &mut PreparedScene, plan: &CellPlan<'_>, known: usize) -> Self {
        let layout = plan.layout;
        let series = &layout.series[plan.series_index];
        let (data, columns) = cells(layout, series).expect("cells");
        let scales = plan.scales();
        let size = columns.cell_size();
        let to_clip = plan.to_clip();
        let half_size = [0, 1].map(|axis| {
            let pixels = scale::ScalePositions::new(scales[axis]).distance(size[axis]);
            (pixels * to_clip[axis] * 0.5) as f32
        });
        let colors = cell_colors(data).to_vec();
        let domain = if data.options.color_field.is_some() {
            [0.0, (colors.len() - 1) as f64]
        } else {
            data.color_domain
        };
        let grid = (known == 0).then(|| plan.grid(columns)).flatten();
        let build = match &grid {
            None => plan.free_cells(known),
            Some(_) if plan.whole => Self::Grid(0),
            Some(grid) => Self::GridOfView(grid.covered(0).start),
        };
        let start = scene.cells.len();
        scene.cell_layers.push(CellLayer {
            series: plan.series_index,
            group: scene.draw_groups.len(),
            cells: start..start,
            grid,
            half_size,
            gap: data.options.cell_gap.unwrap_or(0.0) * plan.metrics.device_pixel_ratio,
            colors,
            opacity: series.opacity.unwrap_or(1.0),
            dim: 1.0,
            basis: domain,
            domain,
            boxes: Vec::new(),
            levels: Vec::new(),
            limit: f32::INFINITY,
        });
        build
    }

    /// Adds the next cells. Returns whether these were the last ones.
    pub(super) fn step(
        &mut self,
        scene: &mut PreparedScene,
        plan: &CellPlan<'_>,
    ) -> KvickResult<bool> {
        let series = &plan.layout.series[plan.series_index];
        let (_, columns) = cells(plan.layout, series).expect("cells");
        let layer = scene.cell_layers.last_mut().expect("a layer");
        let regular = match self {
            Self::Grid(next) => {
                let end = (*next + STEP).min(series.length);
                let regular = add_rows_to_grid(layer, columns, *next..end);
                *next = end;
                if regular && end < series.length {
                    return Ok(false);
                }
                regular
            }
            Self::GridOfView(next) => {
                let grid = layer.grid.as_ref().expect("a grid");
                let [across, upright] = [0, 1].map(|axis| grid.covered(axis));
                let end = (*next + (STEP / upright.len().max(1)).max(1)).min(across.end);
                let regular = add_columns_to_grid(layer, columns, *next..end, upright);
                *next = end;
                if regular && end < across.end {
                    return Ok(false);
                }
                regular
            }
            Self::Rows(next) => {
                let end = (*next + STEP).min(series.length);
                add_rows(&mut scene.cells, layer, columns, plan, *next..end)?;
                *next = end;
                if end < series.length {
                    return Ok(false);
                }
                let [start, end] = plan.extent(columns);
                let reach = [0, 1].map(|axis| layer.half_size[axis] * plan.surface()[axis]);
                let painted = layer.cells.len() as f32 * reach[0] * reach[1];
                let few = painted <= OVERDRAW * (end[0] - start[0]) * (end[1] - start[1]);
                // A tail is soon part of another scene.
                if few || layer.cells.len() < series.length / 2 {
                    return Ok(true);
                }
                *self = Self::Levels(Box::new(LevelBuild::of_known(plan, layer)));
                return Ok(false);
            }
            Self::Levels(build) => return build.step(&mut scene.cells, layer, columns, plan),
        };
        if !regular {
            // One of the cells lies beside the others, so each needs its own place.
            layer.grid = None;
            *self = plan.free_cells(0);
            return Ok(false);
        }
        let [xs, ys] = plan.scales().map(scale::ScalePositions::new);
        let to_clip = plan.to_clip();
        let grid = layer.grid.as_mut().expect("a grid");
        grid.project(|[x, y]| [xs.at(x) * to_clip[0] - 1.0, 1.0 - ys.at(y) * to_clip[1]]);
        Ok(true)
    }
}

impl<'a> CellPlan<'a> {
    fn scales(&self) -> [&'a NativePreparedScale; 2] {
        let series = &self.layout.series[self.series_index];
        [series.x_scale_index, series.y_scale_index].map(|index| &self.layout.scales[index])
    }

    /// The clip units per CSS pixel.
    fn to_clip(self) -> [f64; 2] {
        let density = f64::from(self.metrics.device_pixel_ratio);
        self.surface().map(|size| density * 2.0 / f64::from(size))
    }

    fn surface(&self) -> [f32; 2] {
        [self.metrics.width, self.metrics.height].map(|size| size as f32)
    }

    /// The part of the axes that a view shows.
    fn shown(&self) -> [[f64; 2]; 2] {
        self.scales().map(|scale| {
            let [a, b] = scale.domain;
            [a.min(b), a.max(b)]
        })
    }

    fn free_cells(&self, known: usize) -> CellBuild {
        let rows = self.layout.series[self.series_index].length;
        if known > 0 || self.whole && rows <= EXACT_ROWS {
            CellBuild::Rows(known)
        } else {
            CellBuild::Levels(Box::new(LevelBuild::new(self)))
        }
    }

    /// The regular columns and rows of the cells, if they seem to have any.
    fn grid(&self, columns: &MarkColumns) -> Option<CellGrid> {
        let lattice = find_lattice(columns)?;
        if self.scales().iter().any(|scale| scale.scale.clamp) {
            return None;
        }
        let shown = self.shown();
        let part = [0, 1].map(|axis| {
            if self.whole {
                0..lattice.size[axis]
            } else {
                lattice.near(axis, shown[axis])
            }
        });
        CellGrid::new(lattice, part)
    }

    /// From the first to the last pixel that cells can be on.
    fn extent(&self, columns: &MarkColumns) -> [[f32; 2]; 2] {
        let series = &self.layout.series[self.series_index];
        let density = f64::from(self.metrics.device_pixel_ratio);
        if !self.whole {
            let mut panes = self.layout.panes.iter();
            let pane = panes.find(|pane| pane.pane_id == series.pane_id);
            let [x, y, width, height] = pane.map_or([0.0; 4], |pane| pane.rect);
            return [[x, y], [x + width, y + height]]
                .map(|corner| corner.map(|at| (at * density) as f32));
        }
        let Some(bounds) = columns.bounds() else {
            return [[0.0; 2]; 2];
        };
        let [xs, ys] = self.scales().map(scale::ScalePositions::new);
        let corners = [
            [xs.at(bounds.x_min), ys.at(bounds.y_min)],
            [xs.at(bounds.x_max), ys.at(bounds.y_max)],
        ];
        [f64::min, f64::max].map(|pick| {
            [0, 1].map(|axis| (pick(corners[0][axis], corners[1][axis]) * density) as f32)
        })
    }
}

pub(super) fn find_lattice(columns: &MarkColumns) -> Option<Lattice> {
    let bounds = columns.bounds()?;
    let reader = MarkReader::new(columns);
    Lattice::find(&CellPlaces {
        length: columns.length,
        cell_size: columns.cell_size(),
        edges: [[bounds.x_min, bounds.x_max], [bounds.y_min, bounds.y_max]],
        place: &|row| reader.cell(row).map(|[x, y, _]| [x, y]),
    })
}

/// The place of a value between the first and the last color.
#[inline(always)]
fn color_place(value: f64, basis: [f64; 2]) -> f32 {
    let span = basis[1] - basis[0];
    if span > 0.0 {
        ((value - basis[0]) / span) as f32
    } else {
        0.0
    }
}

/// Returns false for a cell that is not in the grid.
fn add_rows_to_grid(layer: &mut CellLayer, columns: &MarkColumns, rows: Range<usize>) -> bool {
    let reader = MarkReader::new(columns);
    let basis = layer.basis;
    let Some(grid) = &mut layer.grid else {
        return false;
    };
    rows.clone()
        .step_by(CHUNK)
        .all(|start| add_to_grid(grid, &reader, basis, start..(start + CHUNK).min(rows.end)))
}

#[inline(never)]
fn add_to_grid(
    grid: &mut CellGrid,
    reader: &MarkReader<'_>,
    basis: [f64; 2],
    mut rows: Range<usize>,
) -> bool {
    rows.all(|row| {
        reader.cell(row).is_none_or(|[x, y, value]| {
            grid.add([x, y], color_place(value, basis)) == Added::Inside
        })
    })
}

/// The same for the cells of these columns, as far as they are in these rows of the grid.
fn add_columns_to_grid(
    layer: &mut CellLayer,
    columns: &MarkColumns,
    across: Range<usize>,
    upright: Range<usize>,
) -> bool {
    let reader = MarkReader::new(columns);
    let basis = layer.basis;
    let Some(grid) = &mut layer.grid else {
        return false;
    };
    let ends = [across, upright];
    let [xs, ys] =
        [0, 1].map(|axis| [ends[axis].start, ends[axis].end].map(|at| grid.middle(axis, at)));
    reader.cells(xs, ys).all(|row| {
        reader.cell(row).is_none_or(|[x, y, value]| {
            grid.add([x, y], color_place(value, basis)) != Added::Beside
        })
    })
}

/// Puts a cell into the box of those before, or a new one.
fn add_to_boxes(
    boxes: &mut Vec<ResidentLineBox>,
    half_size: [f32; 2],
    position: usize,
    center: [f32; 2],
) {
    let min = [0, 1].map(|axis| center[axis] - half_size[axis]);
    let max = [0, 1].map(|axis| center[axis] + half_size[axis]);
    match boxes.last_mut() {
        Some(last) if last.range.len() < BOX_CELLS => {
            last.range.end = position + 1;
            last.min = [last.min[0].min(min[0]), last.min[1].min(min[1])];
            last.max = [last.max[0].max(max[0]), last.max[1].max(max[1])];
        }
        _ => boxes.push(ResidentLineBox {
            range: position..position + 1,
            min,
            max,
        }),
    }
}

/// Where cells lie on the canvas.
struct Projector<'a> {
    reader: MarkReader<'a>,
    places: [scale::ScalePositions; 2],
    to_clip: [f64; 2],
    basis: [f64; 2],
}

impl<'a> Projector<'a> {
    fn new(columns: &'a MarkColumns, plan: &CellPlan<'_>, layer: &CellLayer) -> Self {
        Self {
            reader: MarkReader::new(columns),
            places: plan.scales().map(scale::ScalePositions::new),
            to_clip: plan.to_clip(),
            basis: layer.basis,
        }
    }

    #[inline(always)]
    fn cell(&self, row: usize) -> Option<CellInstance> {
        let [x, y, value] = self.reader.cell(row)?;
        Some(CellInstance {
            center: [
                (self.places[0].at(x) * self.to_clip[0] - 1.0) as f32,
                (1.0 - self.places[1].at(y) * self.to_clip[1]) as f32,
            ],
            value: color_place(value, self.basis),
        })
    }
}

fn reserve(cells: &mut Vec<CellInstance>, more: usize) -> KvickResult<()> {
    cells
        .try_reserve(more)
        .map_err(|_| KvickError::message(MEMORY_FULL))
}

fn add_rows(
    cells: &mut Vec<CellInstance>,
    layer: &mut CellLayer,
    columns: &MarkColumns,
    plan: &CellPlan<'_>,
    rows: Range<usize>,
) -> KvickResult<()> {
    if cells.capacity() - cells.len() < rows.len() {
        reserve(cells, columns.length - rows.start)?;
    }
    let projector = Projector::new(columns, plan, layer);
    for start in rows.clone().step_by(CHUNK) {
        project_rows(
            cells,
            layer,
            &projector,
            start..(start + CHUNK).min(rows.end),
        );
    }
    layer.cells.end = cells.len();
    Ok(())
}

#[inline(never)]
fn project_rows(
    cells: &mut Vec<CellInstance>,
    layer: &mut CellLayer,
    projector: &Projector<'_>,
    rows: Range<usize>,
) {
    for cell in rows.filter_map(|row| projector.cell(row)) {
        add_to_boxes(&mut layer.boxes, layer.half_size, cells.len(), cell.center);
        cells.push(cell);
    }
}

/// Reads cells from the last to the first, and leaves out those that later ones hide.
pub(super) struct LevelBuild {
    /// The rows of a view, in their order. Nothing if all rows have to be read.
    rows: Option<Vec<u32>>,
    /// Where the cells of a view have their middle.
    within: Option<[[f64; 2]; 2]>,
    /// So many rows or known cells have still to be read.
    left: usize,
    /// Whether the scene has all cells already.
    exact: bool,
    scale: f32,
    sieve: Option<CoverSieve>,
    /// The cells that show, from the last to the first.
    shown: Vec<CellInstance>,
}

impl LevelBuild {
    fn new(plan: &CellPlan<'_>) -> Self {
        Self {
            rows: None,
            within: None,
            left: plan.layout.series[plan.series_index].length,
            exact: false,
            scale: if plan.whole && !plan.quick {
                LARGEST_SCALE
            } else {
                1.0
            },
            sieve: None,
            shown: Vec::new(),
        }
    }

    /// The levels of cells that the scene has already.
    fn of_known(plan: &CellPlan<'_>, layer: &CellLayer) -> Self {
        Self {
            left: layer.cells.len(),
            exact: true,
            scale: 1.0,
            ..Self::new(plan)
        }
    }

    /// The rows of a view, if there are only a few. It takes less time to read many in the order in
    /// which they are stored, together with the others.
    fn find_rows(&mut self, columns: &MarkColumns, shown: [[f64; 2]; 2]) {
        const FEW: usize = 1 << 16;
        let size = columns.cell_size();
        self.within = Some([0, 1].map(|axis| {
            let [start, end] = shown[axis];
            [start - size[axis] * 0.5, end + size[axis] * 0.5]
        }));
        let reader = MarkReader::new(columns);
        let found = reader.cells(shown[0], shown[1]).take(FEW + 1);
        let mut rows: Vec<u32> = found.map(|row| row as u32).collect();
        if rows.len() <= FEW {
            rows.sort_unstable();
            self.left = rows.len();
            self.rows = Some(rows);
        }
    }

    /// For the largest scale up to the present one that has room for its parts of pixels.
    fn start_sieve(&mut self, layer: &CellLayer, extent: [[f32; 2]; 2]) -> KvickResult<()> {
        let colors = layer.colors.iter().map(|color| color[3]);
        let opacity = layer.opacity * colors.fold(1.0, f32::min);
        let layers = covering_layers(opacity);
        while self.scale > f32::MIN_POSITIVE {
            let parts = if self.scale > 2.0 { 1.0 } else { 2.0 };
            self.sieve = CoverSieve::new(extent, self.scale * parts, layers, 1);
            if self.sieve.is_some() {
                return Ok(());
            }
            self.scale *= 0.5;
        }
        Err(KvickError::message(MEMORY_FULL))
    }

    fn step(
        &mut self,
        cells: &mut Vec<CellInstance>,
        layer: &mut CellLayer,
        columns: &MarkColumns,
        plan: &CellPlan<'_>,
    ) -> KvickResult<bool> {
        let first = !self.exact && layer.levels.is_empty() && layer.cells.is_empty();
        if self.sieve.is_none() {
            if !plan.whole && self.within.is_none() {
                self.find_rows(columns, plan.shown());
            }
            let wanted = self.scale;
            self.start_sieve(layer, plan.extent(columns))?;
            if self.exact && self.scale < wanted {
                // The surface is too large for finer levels than those that are there.
                self.sieve = None;
                return Ok(true);
            }
        }
        let surface = plan.surface();
        // Known cells: all of them, or those of the level before.
        let source = match layer.levels.last() {
            Some(level) if !self.exact => level.cells.clone(),
            _ => layer.cells.clone(),
        };
        let most = if self.exact {
            layer.cells.len() / 5 * 4
        } else {
            usize::MAX
        };
        let projector = Projector::new(columns, plan, layer);
        for _ in 0..SLOW_STEP / CHUNK {
            if self.left == 0 || self.shown.len() > most {
                break;
            }
            let part = self.left.saturating_sub(CHUNK)..self.left;
            self.left = part.start;
            reserve(&mut self.shown, CHUNK)?;
            let sieve = self.sieve.as_mut().expect("a sieve");
            let shown = &mut self.shown;
            if !first {
                let known = cells[source.clone()][part].iter().rev().copied();
                keep_shown(shown, sieve, surface, layer.half_size, known);
            } else if let Some(rows) = &self.rows {
                let rows = rows[part].iter().rev();
                let found = rows.filter_map(|row| projector.cell(*row as usize));
                keep_shown(shown, sieve, surface, layer.half_size, found);
            } else {
                let reader = &projector.reader;
                let within = |row: &usize| {
                    self.within
                        .is_none_or(|within| reader.has_cell_in(*row, within))
                };
                let found = part.rev().filter(within);
                let found = found.filter_map(|row| projector.cell(row));
                keep_shown(shown, sieve, surface, layer.half_size, found);
            }
            if first && self.shown.len() > MOST_CELLS {
                // Half the scale has room for a quarter as many.
                self.scale *= 0.5;
                self.start_sieve(layer, plan.extent(columns))?;
                let fuller = std::mem::take(&mut self.shown);
                let sieve = self.sieve.as_mut().expect("a sieve");
                keep_shown(
                    &mut self.shown,
                    sieve,
                    surface,
                    layer.half_size,
                    fuller.into_iter(),
                );
            }
        }
        if self.shown.len() > most {
            // A view is hardly faster with this level. Larger scales need still more cells.
            return Ok(true);
        }
        if self.left > 0 {
            return Ok(false);
        }

        self.sieve = None;
        let start = cells.len();
        reserve(cells, self.shown.len())?;
        cells.extend(std::mem::take(&mut self.shown).into_iter().rev());
        let mut boxes = Vec::new();
        for (position, cell) in (start..).zip(&cells[start..]) {
            add_to_boxes(&mut boxes, layer.half_size, position, cell.center);
        }
        let range = start..cells.len();
        if first {
            layer.cells = range;
            layer.boxes = boxes;
            layer.limit = if plan.whole {
                self.scale
            } else {
                f32::INFINITY
            };
        } else {
            layer.levels.push(CellLevel {
                scale: self.scale,
                cells: range.clone(),
                boxes,
            });
        }
        let another = if self.exact {
            self.scale *= 2.0;
            self.scale <= if plan.quick { 1.0 } else { LARGEST_SCALE }
        } else {
            self.scale *= 0.5;
            plan.whole && self.scale >= 1.0
        };
        if !another {
            layer.levels.sort_by(|a, b| a.scale.total_cmp(&b.scale));
            return Ok(true);
        }
        self.left = if self.exact {
            layer.cells.len()
        } else {
            cells.len() - start
        };
        Ok(false)
    }
}

#[inline(never)]
fn keep_shown(
    shown: &mut Vec<CellInstance>,
    sieve: &mut CoverSieve,
    surface: [f32; 2],
    half_size: [f32; 2],
    cells: impl Iterator<Item = CellInstance>,
) {
    let half = surface.map(|size| size * 0.5);
    let reach = [half_size[0] * half[0], half_size[1] * half[1]];
    for cell in cells {
        let x = (cell.center[0] + 1.0) * half[0];
        let y = (1.0 - cell.center[1]) * half[1];
        if sieve.adds_rectangle([x - reach[0], y - reach[1]], [x + reach[0], y + reach[1]]) {
            shown.push(cell);
        }
    }
}
