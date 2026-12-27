//! The points of a scatter series, or the markers of a line. They all look the same, so most of
//! many millions can be left out where others already cover their pixels.
use super::{MarkerInstance, MarkerUniforms, ResidentLineBox};
use std::ops::Range;

/// So many points are skipped at once where a view does not show them.
const BOX_POINTS: usize = 1024;
/// Fewer points keep the order of their rows, and every view draws all of them.
const ORDERED_POINTS: usize = 131_072;
/// So many points per call. V8 replaces its baseline WASM code between calls only.
const CHUNK: usize = 4096;
/// The part of a pixel that may stay uncovered where points are left out.
const UNCOVERED: f64 = 0.02;
/// More points of one place are never needed, however transparent they are.
const MOST_AT_A_PLACE: usize = 256;
/// As many cells, and so about as many points, as a scene takes in at most.
pub(crate) const SIEVE_BITS: u32 = 24;

#[derive(Clone, Debug)]
pub(crate) struct PointLayer {
    pub(crate) series: usize,
    /// The draw group.
    pub(crate) group: usize,
    /// What the points look like. Its own center means nothing.
    pub(crate) style: MarkerInstance,
    /// In clip coordinates. Empty again once the GPU has them.
    pub(crate) centers: Vec<[f32; 2]>,
    boxes: Vec<ResidentLineBox>,
    detail: Option<PointDetail>,
}

/// Which points a view needs. They are in order of the detail that they add.
#[derive(Clone, Debug)]
struct PointDetail {
    grid: PointGrid,
    /// By the bits of a cell: how many points show what lies in cells of this size.
    shown: [u32; LEVELS],
    /// The bits up to which no point is missing.
    complete: u32,
}

impl PointLayer {
    pub(crate) fn new(series: usize, group: usize, style: MarkerInstance) -> Self {
        Self {
            series,
            group,
            style,
            centers: Vec::new(),
            boxes: Vec::new(),
            detail: None,
        }
    }

    pub(crate) fn len(&self) -> usize {
        self.boxes.last().map_or(0, |last| last.range.end)
    }

    /// From the first to the last center on both axes.
    fn extent(&self) -> [[f32; 2]; 2] {
        [0, 1].map(|axis| {
            let start = self.boxes.iter().map(|points| points.min[axis]);
            let end = self.boxes.iter().map(|points| points.max[axis]);
            [
                start.fold(f32::INFINITY, f32::min),
                end.fold(f32::NEG_INFINITY, f32::max),
            ]
        })
    }

    /// Whether views leave out points that others cover. This depends on the opacity.
    pub(crate) fn has_detail(&self) -> bool {
        self.detail.is_some()
    }

    /// Whether a view at this scale shows as much as all rows would.
    pub(crate) fn is_complete(&self, scale: [f32; 2], viewport: [f32; 2]) -> bool {
        let Some(detail) = &self.detail else {
            return true;
        };
        detail.complete > detail.grid.bits()
            || detail
                .level(self.style.radius, scale, viewport)
                .is_some_and(|level| level <= detail.complete)
    }

    /// Takes in the centers that were added since the last call.
    pub(crate) fn update_boxes(&mut self) {
        let mut start = self.len();
        while start < self.centers.len() {
            let full = |last: &ResidentLineBox| last.range.len() == BOX_POINTS;
            if self.boxes.last().is_none_or(full) {
                self.boxes.push(ResidentLineBox {
                    range: start..start,
                    min: [f32::INFINITY; 2],
                    max: [f32::NEG_INFINITY; 2],
                });
            }
            let points = self.boxes.last_mut().expect("a box");
            let end = (points.range.start + BOX_POINTS).min(self.centers.len());
            for [x, y] in &self.centers[start..end] {
                points.min = [points.min[0].min(*x), points.min[1].min(*y)];
                points.max = [points.max[0].max(*x), points.max[1].max(*y)];
            }
            points.range.end = end;
            start = end;
        }
    }

    /// The points that this view needs.
    pub(crate) fn visible(
        &self,
        uniforms: &MarkerUniforms,
        scissor: [u32; 4],
    ) -> Vec<Range<usize>> {
        // The antialiased edge of a marker, and that it snaps to a whole pixel.
        let padding = self.style.radius + 1.5;
        let half = uniforms.viewport.map(|size| size * 0.5);
        let view = [
            [scissor[0], scissor[0] + scissor[2]],
            [scissor[1], scissor[1] + scissor[3]],
        ]
        .map(|[start, end]| [start as f32 - padding, end as f32 + padding]);
        let shown = self.shown(uniforms);
        let mut visible: Vec<Range<usize>> = Vec::new();
        for points in &self.boxes {
            if points.range.start >= shown {
                break;
            }
            let inside = (0..2).all(|axis| {
                let [a, b] = [points.min[axis], points.max[axis]].map(|center| {
                    let clip = center * uniforms.scale[axis] + uniforms.translate[axis];
                    // Pixels count from the top.
                    let sign = if axis == 0 { 1.0 } else { -1.0 };
                    (sign * clip + 1.0) * half[axis]
                });
                a.max(b) >= view[axis][0] && a.min(b) <= view[axis][1]
            });
            if !inside {
                continue;
            }
            let end = points.range.end.min(shown);
            match visible.last_mut() {
                // A few points beyond the view cost less than another draw call.
                Some(last) if points.range.start - last.end <= BOX_POINTS => last.end = end,
                _ => visible.push(points.range.start..end),
            }
        }
        visible
    }

    /// How many points show, from the first one on, what all of them would.
    fn shown(&self, uniforms: &MarkerUniforms) -> usize {
        let Some(detail) = &self.detail else {
            return self.len();
        };
        let level = detail.level(self.style.radius, uniforms.scale, uniforms.viewport);
        level.map_or(self.len(), |level| detail.shown[level as usize] as usize)
    }
}

impl PointDetail {
    /// The bits of the largest cells in which markers may stand for each other at this scale.
    fn level(&self, radius: f32, scale: [f32; 2], viewport: [f32; 2]) -> Option<u32> {
        let grid = &self.grid;
        let pixels = [0, 1].map(|axis| {
            let stretch = scale[axis].abs() * viewport[axis];
            f64::from(grid.side * stretch / grid.viewport[axis])
        });
        grid.level(pixels, radius)
    }
}

/// The longest side and the largest area in pixels of a cell in which markers may stand for each
/// other. Larger ones overlap so far that it can be larger, too.
fn cell_limits(radius: f32) -> [f64; 2] {
    let radius = f64::from(radius);
    if radius < 1.5 {
        // A point must light up its own pixel.
        return [0.5, 0.25];
    }
    let side = (radius / 3.0).min((radius / 4.0).max(1.0));
    [side * 1.5, side * side]
}

/// Enough to tell apart what the precision of a coordinate can.
const MOST_BITS: u32 = 44;
/// Of no bit to all of them, and the points that only a closer view than that tells apart.
const LEVELS: usize = MOST_BITS as usize + 2;
const TRIPLES: u32 = 6;

/// Divides the pixels of all points into square cells, each into two halves again and again.
#[derive(Clone, Copy, Debug)]
struct PointGrid {
    start: [f32; 2],
    per_unit: [f32; 2],
    /// The size in pixels for which the scene was built, and that of the first cell.
    viewport: [f32; 2],
    side: f32,
    /// How often x and y take turns.
    pairs: u32,
    /// How often two halves of x and one of y follow after that. Views of ordered points stretch
    /// x further than y.
    triples: u32,
}

impl PointGrid {
    /// `extent` is where the first and the last points lie on both axes.
    fn new([x, y]: [[f32; 2]; 2], viewport: [f32; 2], sorted_x: bool) -> Self {
        let pixels = viewport.map(|size| size * 0.5);
        let side = ((x[1] - x[0]) * pixels[0]).max((y[1] - y[0]) * pixels[1]);
        let [pairs, triples] = if sorted_x {
            // From here on, the cells of the whole view are not larger than a pixel.
            let pairs = side.max(1.0).log2().ceil() as u32;
            [pairs.min((MOST_BITS - 3 * TRIPLES) / 2), TRIPLES]
        } else {
            [MOST_BITS / 2, 0]
        };
        let mut grid = Self {
            start: [x[0], y[0]],
            per_unit: [0.0; 2],
            viewport,
            side,
            pairs,
            triples,
        };
        if side > 0.0 {
            let bits = grid.axis_bits(grid.bits());
            grid.per_unit = [0, 1].map(|axis| pixels[axis] / side * (1_u32 << bits[axis]) as f32);
        }
        grid
    }

    /// The bits of a whole cell number.
    fn bits(&self) -> u32 {
        2 * self.pairs + 3 * self.triples
    }

    /// The bits of the largest cells in which markers may stand for each other, if the first cell
    /// takes so many pixels.
    fn level(&self, pixels: [f64; 2], radius: f32) -> Option<u32> {
        let [side, area] = cell_limits(radius);
        (0..=self.bits()).find(|bits| {
            let bits = self.axis_bits(*bits);
            let [width, height] = [0, 1].map(|axis| pixels[axis] / f64::from(1_u32 << bits[axis]));
            width.max(height) <= side && width * height <= area
        })
    }

    /// How many of the first bits divide each axis.
    fn axis_bits(&self, count: u32) -> [u32; 2] {
        let paired = count.min(2 * self.pairs);
        let further = count - paired;
        let y = further / 3;
        [paired.div_ceil(2) + further - y, paired / 2 + y]
    }

    /// The cell of a point. The first bit tells its half, and each one after that a half of the
    /// half before.
    #[inline(always)]
    fn cell(&self, center: [f32; 2]) -> u64 {
        let [x_low, y_low] = [2 * self.triples, self.triples];
        let [x, y] = [0, 1].map(|axis| {
            let last = (1 << (self.pairs + [x_low, y_low][axis])) - 1;
            let place = (center[axis] - self.start[axis]) * self.per_unit[axis];
            (place as u32).min(last)
        });
        let paired = pair_bits(x >> x_low, y >> y_low);
        if self.triples == 0 {
            return paired;
        }
        let [x_high, x_low] = [x >> 6 & 63, x & 63].map(|part| THIRDS[0][part as usize]);
        let further = x_high << 9 | x_low | THIRDS[1][(y & 63) as usize];
        paired << (3 * TRIPLES) | u64::from(further)
    }
}

/// Six bits of x, two in each group of three, and six of y, one in each group of three.
static THIRDS: [[u32; 64]; 2] = {
    let mut parts = [[0; 64]; 2];
    let mut bits = 0;
    while bits < 64 {
        let mut group = 0;
        while group < 6 {
            if group < 3 {
                parts[0][bits] |= ((bits as u32 >> (2 * group)) & 3) << (3 * group + 1);
            }
            parts[1][bits] |= ((bits as u32 >> group) & 1) << (3 * group);
            group += 1;
        }
        bits += 1;
    }
    parts
};

/// The bits of both numbers by turns, those of x first.
#[inline(always)]
fn pair_bits(x: u32, y: u32) -> u64 {
    let spread = |value: u32| {
        let mut value = u64::from(value);
        for (shift, mask) in [
            (16, 0x0000_ffff_0000_ffff),
            (8, 0x00ff_00ff_00ff_00ff),
            (4, 0x0f0f_0f0f_0f0f_0f0f),
            (2, 0x3333_3333_3333_3333),
            (1, 0x5555_5555_5555_5555_u64),
        ] {
            value = (value | value << shift) & mask;
        }
        value
    };
    spread(x) << 1 | spread(y)
}

/// How many points cover a place so far that further ones there no longer matter.
#[derive(Clone, Copy, Debug, PartialEq)]
struct Enough {
    /// For the smallest cells, which the markers around them cover as well.
    near: usize,
    /// For cells about as large as a marker. It may be the only place with points around.
    wide: usize,
    /// How many bits fewer such a cell has.
    coarser: usize,
}

impl Enough {
    fn new(style: &MarkerInstance, opacity: f32) -> Self {
        let left = 1.0 - f64::from(opacity).clamp(0.0, 1.0);
        let wide = if left <= UNCOVERED {
            1
        } else {
            let count = (UNCOVERED.ln() / left.ln()).ceil();
            count.clamp(1.0, MOST_AT_A_PLACE as f64) as usize
        };
        let radius = f64::from(style.radius);
        let [_, area] = cell_limits(style.radius);
        let markers = (std::f64::consts::PI * radius * radius / area).max(1.0);
        let marker_cells = (4.0 * radius * radius / area).max(1.0);
        Self {
            near: (wide as f64 / markers).ceil() as usize,
            wide,
            coarser: marker_cells.log2() as usize,
        }
    }
}

/// Leaves out points while they are read, where there are more than the GPU can hold. A point
/// stays as long as it adds something at a certain size of the cells.
pub(crate) struct PointSieve {
    grid: PointGrid,
    enough: Enough,
    bits: u32,
    /// How many points each cell has, or one bit for each if a single point is enough.
    near: Vec<u8>,
    /// The same for cells of about the size of a marker.
    wide: Vec<u8>,
    /// The cells of the points that are looked at together.
    cells: Vec<u32>,
}

impl PointSieve {
    /// Nothing without the memory for it. For `one_view`, only what this scale shows is kept.
    pub(crate) fn new(
        style: &MarkerInstance,
        opacity: f32,
        extent: [[f32; 2]; 2],
        viewport: [f32; 2],
        (sorted_x, one_view): (bool, bool),
        bits: u32,
    ) -> Option<Self> {
        let grid = PointGrid::new(extent, viewport, sorted_x);
        let mut enough = Enough::new(style, opacity);
        enough.near = enough.near.min(usize::from(u8::MAX));
        enough.wide = enough.wide.min(usize::from(u8::MAX));
        let mut bits = (bits - enough.near.next_power_of_two().ilog2()).min(grid.bits());
        if one_view {
            let level = grid.level([f64::from(grid.side); 2], style.radius);
            bits = bits.min(level.unwrap_or(bits));
        }
        let bytes = if enough.near == 1 {
            bits.saturating_sub(3)
        } else {
            bits
        };
        let counts = |bits: u32| {
            let mut counts = Vec::new();
            counts.try_reserve_exact(1 << bits).ok()?;
            counts.resize(1 << bits, 0);
            Some(counts)
        };
        Some(Self {
            near: counts(bytes)?,
            wide: counts(bits.saturating_sub(enough.coarser as u32))?,
            cells: Vec::new(),
            grid,
            enough,
            bits,
        })
    }

    /// Removes the points from `first` on that add nothing.
    #[inline(never)]
    pub(crate) fn retain(&mut self, centers: &mut Vec<[f32; 2]>, first: usize) {
        let unused = self.grid.bits() - self.bits;
        self.cells.clear();
        let added = centers[first..].iter();
        self.cells
            .extend(added.map(|center| (self.grid.cell(*center) >> unused) as u32));
        let one = self.enough.near == 1;
        let place = |cell: u32| if one { cell >> 3 } else { cell } as usize;
        // Reading all places first lets the processor fetch many of them at once.
        let touched = self.cells.iter().map(|cell| self.near[place(*cell)]);
        std::hint::black_box(touched.fold(0, |sum, count| sum ^ count));
        let mut kept = first;
        for (index, cell) in (first..).zip(&self.cells) {
            let near = &mut self.near[place(*cell)];
            let wide = &mut self.wide[*cell as usize >> self.enough.coarser];
            let bit = 1 << (cell % 8);
            let covered = if one {
                *near & bit != 0
            } else {
                usize::from(*near) >= self.enough.near
            };
            if covered && usize::from(*wide) >= self.enough.wide {
                continue;
            }
            *near = if one {
                *near | bit
            } else {
                near.saturating_add(1)
            };
            *wide = wide.saturating_add(1);
            centers[kept] = centers[index];
            kept += 1;
        }
        centers.truncate(kept);
    }
}

const DIGIT_BITS: u32 = 11;
const DIGITS: usize = MOST_BITS.div_ceil(DIGIT_BITS) as usize;

/// Sorts the points of a layer so that the first ones show a coarse picture of all, and each
/// further part twice the detail. This happens step by step, because it takes a while.
pub(crate) struct PointOrder {
    grid: PointGrid,
    enough: Enough,
    stage: Stage,
    /// The points in the order of the stage before.
    other: Vec<[f32; 2]>,
    /// How many points each digit of a cell has, or where the next one with that digit goes.
    places: Vec<[u32; 1 << DIGIT_BITS]>,
    levels: Vec<u8>,
    /// The cells of the last points, by their row.
    recent: [u64; MOST_AT_A_PLACE],
    shown: [u32; LEVELS],
    complete: u32,
}

/// Each with the next point to look at.
#[derive(Clone, Copy, Debug)]
enum Stage {
    Count(usize),
    Sort(usize, usize),
    Level(usize),
    Place(usize),
    Boxes,
}

impl PointOrder {
    /// Nothing for a few points, or without the memory for this.
    pub(crate) fn new(
        layer: &PointLayer,
        opacity: f32,
        viewport: [f32; 2],
        sorted_x: bool,
        sieve: Option<&PointSieve>,
    ) -> Option<Self> {
        let count = layer.centers.len();
        if count < ORDERED_POINTS || u32::try_from(count).is_err() {
            return None;
        }
        let (mut other, mut levels, mut places) = (Vec::new(), Vec::new(), Vec::new());
        other.try_reserve_exact(count).ok()?;
        levels.try_reserve_exact(count).ok()?;
        places.try_reserve_exact(DIGITS).ok()?;
        places.resize(DIGITS, [0; 1 << DIGIT_BITS]);
        let grid = match sieve {
            Some(sieve) => sieve.grid,
            None => PointGrid::new(layer.extent(), viewport, sorted_x),
        };
        Some(Self {
            complete: sieve.map_or(u32::MAX, |sieve| sieve.bits),
            grid,
            enough: Enough::new(&layer.style, opacity),
            stage: Stage::Count(0),
            other,
            places,
            levels,
            recent: [0; MOST_AT_A_PLACE],
            shown: [0; LEVELS],
        })
    }

    /// Looks at up to so many points. Returns whether the layer is ready.
    pub(crate) fn step(&mut self, layer: &mut PointLayer, points: usize) -> bool {
        let count = layer.centers.len();
        let mut left = points;
        while left > 0 {
            let rows = |first: usize| first..(first + CHUNK.min(left)).min(count);
            match self.stage {
                Stage::Count(first) if first < count => {
                    let rows = rows(first);
                    self.stage = Stage::Count(rows.end);
                    left -= rows.len();
                    self.other.resize(rows.end, [0.0; 2]);
                    count_digits(&self.grid, &mut self.places, &layer.centers[rows]);
                }
                Stage::Count(_) => {
                    for digit in &mut self.places {
                        first_places(digit);
                    }
                    self.stage = Stage::Sort(0, 0);
                }
                Stage::Sort(DIGITS, _) => {
                    self.stage = Stage::Level(0);
                }
                Stage::Sort(digit, first) if first < count => {
                    let rows = rows(first);
                    self.stage = Stage::Sort(digit, rows.end);
                    left -= rows.len();
                    let places = &mut self.places[digit];
                    let centers = &layer.centers[rows];
                    sort_digit(&self.grid, digit, places, centers, &mut self.other);
                }
                Stage::Sort(digit, _) => {
                    std::mem::swap(&mut layer.centers, &mut self.other);
                    self.stage = Stage::Sort(digit + 1, 0);
                }
                Stage::Level(first) if first < count => {
                    let rows = rows(first);
                    self.stage = Stage::Level(rows.end);
                    left -= rows.len();
                    self.add_levels(first, &layer.centers[rows]);
                }
                Stage::Level(_) => {
                    let mut next = self.shown;
                    first_places(&mut next);
                    self.places[0][..LEVELS].copy_from_slice(&next);
                    self.stage = Stage::Place(0);
                }
                Stage::Place(first) if first < count => {
                    let rows = rows(first);
                    self.stage = Stage::Place(rows.end);
                    left -= rows.len();
                    let centers = &layer.centers[rows.clone()];
                    let levels = &self.levels[rows];
                    sort_levels(levels, &mut self.places[0], centers, &mut self.other);
                }
                Stage::Place(_) => {
                    std::mem::swap(&mut layer.centers, &mut self.other);
                    self.other = Vec::new();
                    self.levels = Vec::new();
                    let mut total = 0;
                    for shown in &mut self.shown {
                        total += *shown;
                        *shown = total;
                    }
                    layer.detail = Some(PointDetail {
                        grid: self.grid,
                        shown: self.shown,
                        complete: self.complete,
                    });
                    self.stage = Stage::Boxes;
                    return false;
                }
                Stage::Boxes => {
                    layer.boxes.clear();
                    layer.update_boxes();
                    return true;
                }
            }
        }
        false
    }

    /// A point adds detail as soon as too few of those before it share its cell.
    #[inline(never)]
    fn add_levels(&mut self, first: usize, centers: &[[f32; 2]]) {
        let last = self.grid.bits() as usize + 1;
        let unused = u64::BITS - self.grid.bits();
        let Enough {
            near,
            wide,
            coarser,
        } = self.enough;
        for (index, center) in (first..).zip(centers) {
            let cell = self.grid.cell(*center);
            let shared = |before: usize| {
                let other = self.recent[(index - before) % MOST_AT_A_PLACE];
                ((cell ^ other).leading_zeros() - unused) as usize
            };
            let level = if index < wide {
                0
            } else {
                (shared(near) + 1).min(shared(wide) + 1 + coarser).min(last)
            };
            self.recent[index % MOST_AT_A_PLACE] = cell;
            self.levels.push(level as u8);
            self.shown[level] += 1;
        }
    }
}

#[inline(always)]
fn digit_of(cell: u64, digit: usize) -> usize {
    (cell >> (digit as u32 * DIGIT_BITS)) as usize & ((1 << DIGIT_BITS) - 1)
}

/// Turns the number of points in each part into the place of the first one.
fn first_places(counts: &mut [u32]) {
    let mut total = 0;
    for count in counts {
        total += std::mem::replace(count, total);
    }
}

#[inline(never)]
fn count_digits(grid: &PointGrid, counts: &mut [[u32; 1 << DIGIT_BITS]], centers: &[[f32; 2]]) {
    for center in centers {
        let cell = grid.cell(*center);
        for (digit, counts) in counts.iter_mut().enumerate() {
            counts[digit_of(cell, digit)] += 1;
        }
    }
}

#[inline(never)]
fn sort_digit(
    grid: &PointGrid,
    digit: usize,
    places: &mut [u32; 1 << DIGIT_BITS],
    centers: &[[f32; 2]],
    sorted: &mut [[f32; 2]],
) {
    for center in centers {
        let place = &mut places[digit_of(grid.cell(*center), digit)];
        sorted[*place as usize] = *center;
        *place += 1;
    }
}

#[inline(never)]
fn sort_levels(levels: &[u8], places: &mut [u32], centers: &[[f32; 2]], sorted: &mut [[f32; 2]]) {
    for (center, level) in centers.iter().zip(levels) {
        let place = &mut places[usize::from(*level)];
        sorted[*place as usize] = *center;
        *place += 1;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const VIEWPORT: [f32; 2] = [1000.0, 500.0];
    const EVERYTHING: [u32; 4] = [0, 0, 1000, 500];

    fn style(radius: f32) -> MarkerInstance {
        MarkerInstance {
            center: [0.0; 2],
            radius,
            shape: 0.0,
            color: [0.5, 0.5, 0.5, 1.0],
            stroke_color: [0.0; 4],
            stroke_width: 0.0,
            rectangle_half_size: [0.0; 2],
        }
    }

    fn uniforms(scale: [f32; 2], translate: [f32; 2]) -> MarkerUniforms {
        MarkerUniforms {
            viewport: VIEWPORT,
            translate,
            scale,
            _padding: [0.0; 2],
        }
    }

    fn noise(index: usize) -> f32 {
        let mut value = (index as u32).wrapping_mul(0x9e37_79b9);
        value = (value ^ value >> 16).wrapping_mul(0x85eb_ca6b);
        value = (value ^ value >> 13).wrapping_mul(0xc2b2_ae35);
        ((value ^ value >> 16) >> 8) as f32 / 16_777_216.0
    }

    /// The same points in their first order and in the order of their detail.
    fn layers(
        centers: Vec<[f32; 2]>,
        radius: f32,
        opacity: f32,
        sorted_x: bool,
    ) -> [PointLayer; 2] {
        let mut layer = PointLayer::new(0, 0, style(radius));
        layer.centers = centers;
        layer.update_boxes();
        let plain = layer.clone();
        let mut order =
            PointOrder::new(&layer, opacity, VIEWPORT, sorted_x, None).expect("many points");
        while !order.step(&mut layer, 10_000) {}
        [plain, layer]
    }

    fn pixel(center: [f32; 2], uniforms: &MarkerUniforms) -> [f32; 2] {
        let [x, y] =
            [0, 1].map(|axis| center[axis] * uniforms.scale[axis] + uniforms.translate[axis]);
        [(x + 1.0) * 500.0, (1.0 - y) * 250.0]
    }

    /// What is left of the background in each pixel.
    fn picture(layer: &PointLayer, uniforms: &MarkerUniforms, opacity: f32) -> (Vec<f32>, usize) {
        let mut left = vec![1.0_f32; (VIEWPORT[0] * VIEWPORT[1]) as usize];
        let mut drawn = 0;
        let reach = layer.style.radius.ceil() as i32;
        let around = (-reach..=reach).flat_map(|dx| (-reach..=reach).map(move |dy| [dx, dy]));
        let marker: Vec<_> = around
            .filter_map(|[dx, dy]| {
                let distance = ((dx * dx + dy * dy) as f32).sqrt();
                let coverage = (0.5 - (distance - layer.style.radius)).clamp(0.0, 1.0);
                (coverage > 0.0).then_some((dx, dy, 1.0 - coverage * opacity))
            })
            .collect();
        for range in layer.visible(uniforms, EVERYTHING) {
            drawn += range.len();
            for center in &layer.centers[range] {
                // As in the shader, markers snap to whole pixels.
                let [x, y] = pixel(*center, uniforms).map(|place| place.floor() as i32);
                for (dx, dy, through) in &marker {
                    let (x, y) = (x + dx, y + dy);
                    if (0..1000).contains(&x) && (0..500).contains(&y) {
                        left[(y * 1000 + x) as usize] *= through;
                    }
                }
            }
        }
        (left, drawn)
    }

    fn sorted(centers: &[[f32; 2]]) -> Vec<[u32; 2]> {
        let mut bits: Vec<_> = centers
            .iter()
            .map(|center| center.map(f32::to_bits))
            .collect();
        bits.sort_unstable();
        bits
    }

    /// A cloud that gets thinner outwards, a few places with very many points, and single points.
    fn cloud(count: usize) -> Vec<[f32; 2]> {
        (0..count)
            .map(|index| {
                let [a, b, c] = [0, 1, 2].map(|part| noise(index * 3 + part));
                match index % 100 {
                    0..60 => {
                        let distance = (-2.0 * (a + 1e-6).ln()).sqrt() * 0.15;
                        let angle = b * std::f32::consts::TAU;
                        [distance * angle.cos() - 0.3, distance * angle.sin()]
                    }
                    60..98 => [0.7, (c * 5.0).floor() * 0.3 - 0.6],
                    98 => [0.0, c * 1.8 - 0.9],
                    _ if index % 10_000 == 99 => [a * 1.9 - 0.95, b * 1.9 - 0.95],
                    _ => [a * 0.01 - 0.9, b * 0.01 - 0.9],
                }
            })
            .collect()
    }

    #[test]
    fn points_that_others_cover_are_left_out_unnoticed() {
        std::thread::scope(|threads| {
            for (radius, opacity) in [(0.8, 1.0), (2.0, 1.0), (4.0, 1.0), (4.0, 0.5), (3.0, 0.1)] {
                threads.spawn(move || compare_pictures(radius, opacity));
            }
        });
    }

    fn compare_pictures(radius: f32, opacity: f32) {
        const POINTS: usize = 240_000;
        let [plain, detailed] = layers(cloud(POINTS), radius, opacity, false);
        assert_eq!(sorted(&plain.centers), sorted(&detailed.centers));
        for (scale, translate) in [
            ([1.0, 1.0], [0.0, 0.0]),
            ([0.4, 0.4], [0.1, 0.0]),
            ([20.0, 1.0], [6.0, 0.0]),
            ([-2.0, 2.0], [-0.6, 0.0]),
        ] {
            let view = uniforms(scale, translate);
            let [(all, _), (some, drawn)] =
                [&plain, &detailed].map(|layer| picture(layer, &view, opacity));
            let name = format!("radius {radius}, opacity {opacity}, scale {scale:?}");
            if scale[0].abs() < 1.0 {
                assert!(drawn < POINTS / 2, "{name}: {drawn}");
            }
            // An edge may move by the pixel to which markers snap.
            let (mut far, mut marked) = (0, 0);
            for y in 1..499 {
                for x in 1..999 {
                    let at = y * 1000 + x;
                    let (mut low, mut high) = (1.0_f32, 0.0_f32);
                    for row in [at - 1000, at, at + 1000] {
                        for value in &all[row - 1..=row + 1] {
                            low = low.min(*value);
                            high = high.max(*value);
                        }
                    }
                    marked += usize::from(all[at] < 0.99);
                    far += usize::from(some[at] < low - 0.03 || some[at] > high + 0.03);
                }
            }
            assert!(marked > 500, "{name}: {marked}");
            // Single pixels of a cloud of the smallest points go unnoticed.
            let most = if radius < 1.5 { 50 } else { 500 };
            assert!(
                far * most <= marked,
                "{name}: {far} of {marked} pixels are off"
            );
        }
    }

    #[test]
    fn single_points_always_show() {
        // Each has its own pixel, so none stands for another.
        let centers: Vec<_> = (0..200_000)
            .map(|index| {
                let place = [(index % 500) as f32, (index / 500) as f32];
                [place[0] / 250.0 - 0.999, place[1] / 200.0 - 0.999]
            })
            .collect();
        let [_, layer] = layers(centers, 0.5, 1.0, false);
        let shown: usize = layer
            .visible(&uniforms([1.0; 2], [0.0; 2]), EVERYTHING)
            .iter()
            .map(Range::len)
            .sum();
        let half = uniforms([0.25; 2], [0.0; 2]);
        let fewer: usize = layer
            .visible(&half, EVERYTHING)
            .iter()
            .map(Range::len)
            .sum();
        assert_eq!(shown, 200_000);
        assert!(fewer < 200_000);
    }

    #[test]
    fn a_sieve_only_leaves_out_what_a_close_view_would_show() {
        let extent = [[-0.95, 0.95], [-0.5, 0.5]];
        for (radius, opacity, sorted_x) in [
            (0.5, 1.0, false),
            (3.0, 1.0, true),
            (3.0, 0.3, false),
            (6.0, 1.0, true),
        ] {
            let all: Vec<_> = (0..1_500_000)
                .map(|index| [index as f32 / 1.5e6 * 1.9 - 0.95, noise(index) - 0.5])
                .collect();
            let look = style(radius);
            let bits = 22;
            let sort = (sorted_x, false);
            let mut sieve = PointSieve::new(&look, opacity, extent, VIEWPORT, sort, bits).unwrap();
            let mut plain = PointLayer::new(0, 0, look);
            let mut layer = plain.clone();
            for part in all.chunks(5_000) {
                let known = layer.centers.len();
                layer.centers.extend_from_slice(part);
                sieve.retain(&mut layer.centers, known);
            }
            plain.centers = all;
            plain.update_boxes();
            layer.update_boxes();
            assert!(layer.len() < plain.len() * 3 / 4, "{} points", layer.len());
            let mut order =
                PointOrder::new(&layer, opacity, VIEWPORT, sorted_x, Some(&sieve)).unwrap();
            while !order.step(&mut layer, 100_000) {}
            let complete = |scale| layer.is_complete(scale, VIEWPORT);
            assert!(complete([1.0; 2]) && !complete([500.0; 2]));
            let deepest = (1..=40)
                .map(|step| [step as f32 * 0.25; 2])
                .rfind(|scale| complete(*scale));
            let view = uniforms(deepest.unwrap(), [0.0; 2]);
            let [(shown, _), (expected, _)] =
                [&layer, &plain].map(|layer| picture(layer, &view, opacity));
            let away = |(a, b): (&f32, &f32)| f64::from((a - b).abs());
            let differ = shown.iter().zip(&expected).map(away).sum::<f64>();
            let differ = differ / shown.len() as f64;
            assert!(differ < 0.01, "{radius} {opacity}: {differ}");

            // For one view, even fewer are enough.
            let sort = (sorted_x, true);
            let mut sieve = PointSieve::new(&look, opacity, extent, VIEWPORT, sort, bits).unwrap();
            sieve.retain(&mut plain.centers, 0);
            assert!(plain.centers.len() <= layer.len());
        }
    }

    #[test]
    fn many_million_points_cost_what_their_pixels_do() {
        let ordered = |count: usize| {
            let centers = (0..count)
                .map(|index| [index as f32 / count as f32 * 1.9 - 0.95, noise(index) - 0.5])
                .collect();
            let [_, layer] = layers(centers, 4.0, 1.0, true);
            layer
        };
        let [few, many] = [500_000, 2_000_000].map(ordered);
        for scale in [[1.0, 1.0], [2.0, 1.0], [4.0, 1.0], [16.0, 1.0], [64.0, 4.0]] {
            let drawn = |layer: &PointLayer| {
                let visible = layer.visible(&uniforms(scale, [0.0; 2]), EVERYTHING);
                assert!(
                    visible.len() < 200,
                    "{scale:?}: {} draw calls",
                    visible.len()
                );
                visible.iter().map(Range::len).sum::<usize>()
            };
            let [few, many] = [&few, &many].map(drawn);
            // The points cover half of the height.
            assert!(
                few <= 600_000 && many <= 600_000,
                "{scale:?}: {few}, {many}"
            );
        }
    }

    #[test]
    fn each_bit_halves_the_cells() {
        assert_eq!(pair_bits(0b10, 0b11), 0b1101);
        // The points take 1000 by 125 pixels.
        let extent = [[-1.0, 1.0], [0.0, 0.5]];
        for (sorted_x, most) in [(false, [22, 22]), (true, [22, 16])] {
            let grid = PointGrid::new(extent, VIEWPORT, sorted_x);
            assert_eq!(grid.axis_bits(grid.bits()), most);
            for count in 0..=grid.bits() {
                let bits = grid.axis_bits(count);
                assert_eq!(bits[0] + bits[1], count);
                let same = |other: [f32; 2]| {
                    let differ = grid.cell([-1.0, 0.0]) ^ grid.cell(other);
                    differ >> (grid.bits() - count) == 0
                };
                // From pixels to clip coordinates.
                let [width, height] =
                    [0, 1].map(|axis| 2000.0 / (1_u32 << bits[axis]) as f32 / VIEWPORT[axis]);
                assert!(same([-1.0 + width * 0.4, height * 0.4]));
                if bits[0] > 0 && bits[0] < most[0] {
                    assert!(!same([-1.0 + width * 1.1, 0.0]), "{count}");
                }
                if bits[1] > 3 && bits[1] < most[1] {
                    assert!(!same([-1.0, height * 1.1]), "{count}");
                }
            }
        }
    }
}
