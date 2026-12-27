//! The segments of a line that goes back and forth. They are read in small steps, and those that
//! only cover what others cover already are left out, so that very many rows fit on the GPU.
use super::shown_bars::covering_layers;
use super::*;
use crate::geometry::CoverSieve;
use crate::line_reduction::simplify_screen_line;

/// From so many rows on, the line is too dense for dashes and corners of its own to show, and a
/// close view gets its own scene only once it rests.
const TANGLE_ROWS: usize = 1 << 20;
/// Up to so many rows, a scene has all segments.
const EXACT_ROWS: usize = 1 << 21;
/// The points that a scene has for its closest view, at most.
const MOST_POINTS: usize = 1 << 22;
/// So many rows are read in a row. V8 replaces its baseline WASM code between calls only.
const CHUNK: usize = 4096;
/// So many of them are read in a step of the scene.
const STEP_CHUNKS: usize = 2;
/// The largest scale that has a level of its own.
const LARGEST_SCALE: f32 = 16.0;
/// Leaving out segments is worth the time where so many of them lie on each other.
const OVERDRAW: f64 = 4.0;
/// So many cells are looked at for all segments of a level together.
const TESTS: usize = 1 << 24;

/// Whether so many rows of a line go back and forth that no view can read all of them.
pub(super) fn native_is_tangle(series: &NativePreparedSeries) -> bool {
    series.length > TANGLE_ROWS && native_goes_back_and_forth(series)
}

/// Whether so many rows of a line take a while.
pub(super) fn native_is_long_path(rows: usize) -> bool {
    rows > 1 << 16
}

/// The views that the segments are for.
#[derive(Clone, Copy, PartialEq)]
pub(super) enum PathReach {
    AllViews,
    /// Views that show as much as the present one or more.
    FarViews,
    /// Only the present view.
    View,
}

/// The bytes that the segments of a line take on the GPU, at most.
pub(super) fn native_path_bytes(series: &NativePreparedSeries) -> usize {
    let rows = if series.length > EXACT_ROWS {
        // The smaller scales take less and less.
        2 * MOST_POINTS
    } else {
        series.length
    };
    rows * std::mem::size_of::<[f32; 2]>()
}

/// Between runs, and around all of them. The GPU draws nothing from or to it.
const APART: [f32; 2] = [0.0, f32::MAX];

/// Points in the order that the GPU reads.
#[derive(Default)]
pub(super) struct PathPoints {
    points: Vec<[f32; 2]>,
    open: bool,
}

impl PathPoints {
    fn reserve(&mut self, more: usize) -> KvickResult<()> {
        self.points
            .try_reserve(more)
            .map_err(|_| KvickError::message(MEMORY_FULL))
    }

    /// Adds a run, or the rest of one from its last point on.
    fn extend(&mut self, run: &[[f32; 2]], goes_on: bool) {
        if goes_on && self.open {
            return self.points.extend_from_slice(&run[1..]);
        }
        self.end();
        if run.len() > 1 {
            if self.points.is_empty() {
                self.points.push(APART);
            }
            self.points.extend_from_slice(run);
            self.open = true;
        }
    }

    fn line(&mut self, from: [f32; 2], to: [f32; 2]) {
        let goes_on = self.points.last() == Some(&from);
        self.extend(&[from, to], goes_on);
    }

    fn end(&mut self) {
        if std::mem::take(&mut self.open) {
            self.points.push(APART);
        }
    }
}

/// Reads runs again from the points of a scene, a few points at a time.
#[derive(Default)]
struct RunReader {
    next: usize,
    end: usize,
    goes_on: bool,
}

impl RunReader {
    fn piece<'a>(&mut self, points: &'a [[f32; 2]]) -> Option<(&'a [[f32; 2]], bool)> {
        if self.next >= self.end {
            let start = self.end + 1;
            let length = points.get(start..)?.iter().position(|at| *at == APART)?;
            (self.next, self.end) = (start, start + length);
            self.goes_on = false;
        }
        let end = (self.next + CHUNK).min(self.end);
        let piece = &points[self.next..end];
        let goes_on = std::mem::replace(&mut self.goes_on, true);
        self.next = if end < self.end { end - 1 } else { end };
        Some((piece, goes_on))
    }
}

/// The segments that views up to a certain scale need.
struct PathLevel {
    scale: f32,
    tolerance: f32,
    points: PathPoints,
    sieve: Option<CoverSieve>,
    magnified: Vec<[f32; 2]>,
}

impl PathLevel {
    fn new(scale: f32, tolerance: f32, sieve: Option<CoverSieve>) -> Self {
        Self {
            scale,
            tolerance,
            points: PathPoints::default(),
            sieve,
            magnified: Vec::new(),
        }
    }

    /// Powers of two as the scale keep every bit of a coordinate.
    #[inline(never)]
    fn add(&mut self, run: &[[f32; 2]], goes_on: bool) -> KvickResult<()> {
        self.magnified.clear();
        let magnified = run.iter().map(|point| point.map(|v| v * self.scale));
        self.magnified.extend(magnified);
        let mut kept = simplify_screen_line(&self.magnified, 1.0, self.tolerance);
        for point in &mut kept {
            *point = point.map(|value| value / self.scale);
        }
        let Some(sieve) = &mut self.sieve else {
            self.points.reserve(kept.len() + 2)?;
            self.points.extend(&kept, goes_on);
            return Ok(());
        };
        if !goes_on {
            self.points.end();
        }
        for pair in kept.windows(2) {
            if sieve.adds(pair[0], pair[1]) {
                self.points.reserve(4)?;
                self.points.line(pair[0], pair[1]);
            }
        }
        Ok(())
    }
}

/// How the line covers what it crosses.
#[derive(Clone, Copy)]
struct Cover {
    extent: [[f32; 2]; 2],
    layers: usize,
}

impl Cover {
    fn sieve(&self, scale: f32, segments: usize) -> Option<CoverSieve> {
        let cells = if scale > 2.0 { 1.0 } else { 2.0 };
        let tests = (TESTS / segments.max(1)).clamp(4, 1024);
        CoverSieve::new(self.extent, scale * cells, self.layers, tests)
    }
}

/// What a scene shows of the line.
pub(super) struct PathOutput {
    /// All segments, or those for the largest scale.
    pub(super) points: Vec<[f32; 2]>,
    /// The scales that need fewer ones, from the smallest on.
    pub(super) levels: Vec<(f32, Vec<[f32; 2]>)>,
    /// Up to which scale nothing is missing.
    pub(super) limit: f32,
    /// Rows without a neighbor.
    pub(super) dots: Vec<[f32; 2]>,
}

pub(super) struct PathBuild {
    whole: bool,
    largest_scale: f32,
    cover: Cover,
    width: f64,
    density: f64,
    /// For a scene of one view: what lies near it.
    near: [[f64; 2]; 2],
    next_row: usize,
    previous: Option<[f64; 2]>,
    runs: NativeLineRuns,
    /// Whether the first of these runs goes on from earlier rows.
    goes_on: bool,
    /// All segments, if these are few enough.
    exact: Option<PathPoints>,
    /// Its length in pixels.
    length: f64,
    finest: Option<PathLevel>,
    /// The next level and what it has read.
    next_level: Option<(PathLevel, RunReader)>,
    next_scale: f32,
    /// From the largest scale on, or from the smallest one if there are all segments.
    levels: Vec<PathLevel>,
    dots: Vec<[f32; 2]>,
}

impl PathBuild {
    /// For all views of the scales of `layout`, or for the one that `view` shows.
    pub(super) fn new(
        layout: &NativePreparedLayout,
        view: &NativePreparedLayout,
        data_store: &DataStore,
        series_index: usize,
        density: f32,
        reach: PathReach,
        known: usize,
    ) -> KvickResult<Self> {
        let whole = reach != PathReach::View;
        let series = &layout.series[series_index];
        let density = f64::from(density);
        let color = native_series_stroke_color(&layout.theme, series, series_index, 1.0);
        let width = f64::from(series.line_width) * density;
        let padding = width * 0.5 + 2.0;
        let near = if whole {
            path_extent(layout, series, density)
        } else {
            let pane = view.panes.iter().find(|p| p.pane_id == series.pane_id);
            pane.map_or([[0.0; 2]; 2], |pane| {
                let [x, y, width, height] = pane.rect;
                [[x, y], [x + width, y + height]].map(|corner| corner.map(|value| value * density))
            })
        };
        let near = [
            near[0].map(|value| value - padding),
            near[1].map(|value| value + padding),
        ];
        let cover = Cover {
            extent: near.map(|corner| corner.map(|value| value as f32)),
            layers: covering_layers(color[3]),
        };
        let first_row = known.saturating_sub(1);
        let rows = series.length - first_row;
        let exact = whole && rows <= EXACT_ROWS;
        let mut build = Self {
            whole,
            largest_scale: if reach == PathReach::AllViews {
                LARGEST_SCALE
            } else {
                1.0
            },
            cover,
            width,
            density,
            near,
            next_row: first_row,
            previous: None,
            runs: NativeLineRuns::new(!whole, 0),
            // The line of the known rows ends at the first one.
            goes_on: known > 0
                && native_series_coordinate(layout, data_store, series, first_row).is_some(),
            exact: exact.then(PathPoints::default),
            length: 0.0,
            finest: None,
            next_level: None,
            next_scale: 1.0,
            levels: Vec::new(),
            dots: Vec::new(),
        };
        if let Some(exact) = &mut build.exact {
            exact.reserve(rows + 2)?;
        } else {
            let scale = build.largest_scale;
            build.finest = Some(build.level_up_to(scale, rows)?);
        }
        Ok(build)
    }

    /// The level for the largest scale up to this one that has room for its cells.
    fn level_up_to(&self, mut scale: f32, segments: usize) -> KvickResult<PathLevel> {
        let tolerance = if self.whole { 0.25 } else { 0.375 };
        while scale > f32::MIN_POSITIVE {
            if let Some(sieve) = self.cover.sieve(scale, segments) {
                return Ok(PathLevel::new(scale, tolerance, Some(sieve)));
            }
            scale *= 0.5;
        }
        Err(KvickError::message(MEMORY_FULL))
    }

    /// Reads the next rows. Returns whether everything is there.
    pub(super) fn step(
        &mut self,
        layout: &NativePreparedLayout,
        data_store: &DataStore,
        series: &NativePreparedSeries,
    ) -> KvickResult<bool> {
        if self.next_row < series.length {
            let Some(access) = native_series_coordinate_access(layout, data_store, series) else {
                self.next_row = series.length;
                return Ok(false);
            };
            for _ in 0..STEP_CHUNKS {
                let end = (self.next_row + CHUNK).min(series.length);
                if self.whole && series.curve == LineCurve::Linear {
                    let rows = self.next_row..end;
                    native_project_runs(&access, self.density, rows, &mut self.runs);
                } else {
                    self.project(&access, series.curve, self.next_row..end);
                }
                self.next_row = end;
                self.take_runs(series.length)?;
                if end == series.length {
                    self.end_rows()?;
                    break;
                }
            }
            return Ok(false);
        }
        self.level_step()
    }

    /// Leaves out what does not come near the view, and adds the corners of steps.
    #[inline(never)]
    fn project(
        &mut self,
        access: &NativeSeriesCoordinateAccess<'_>,
        curve: LineCurve,
        rows: Range<usize>,
    ) {
        let [start, end] = self.near;
        let mut added = self.goes_on;
        for index in rows {
            let point = native_series_coordinate_from_access(access, index)
                .map(|point| [point.canvas_x, point.canvas_y].map(|value| value * self.density));
            let Some(point) = point else {
                self.previous = None;
                self.runs.gap();
                added = false;
                continue;
            };
            let previous = self.previous.replace(point).unwrap_or(point);
            let apart = !self.whole
                && (0..2).any(|axis| {
                    previous[axis].max(point[axis]) < start[axis]
                        || previous[axis].min(point[axis]) > end[axis]
                });
            if apart {
                self.runs.gap();
                added = false;
                continue;
            }
            if !added {
                self.runs.push(previous);
                added = true;
            }
            match curve {
                LineCurve::Linear | LineCurve::Smooth => {}
                LineCurve::StepAfter => self.runs.push([point[0], previous[1]]),
                LineCurve::StepBefore => self.runs.push([previous[0], point[1]]),
            }
            self.runs.push(point);
        }
    }

    /// Hands on what was read, except for the last point, from which the line goes on.
    fn take_runs(&mut self, rows: usize) -> KvickResult<()> {
        let mut runs = std::mem::take(&mut self.runs.runs);
        let last = runs.pop().unwrap_or_default();
        for run in &runs {
            self.take_run(run, rows)?;
            if run.len() == 1 && !self.goes_on {
                self.dots.push(run[0]);
            }
            self.goes_on = false;
        }
        let mut rest = Vec::with_capacity(CHUNK + 1);
        rest.extend(last.last());
        if last.len() > 1 {
            self.take_run(&last, rows)?;
            self.goes_on = true;
        } else if last.is_empty() {
            self.goes_on = false;
        }
        self.runs.runs.push(rest);
        Ok(())
    }

    fn take_run(&mut self, run: &[[f32; 2]], rows: usize) -> KvickResult<()> {
        if run.len() < 2 {
            return Ok(());
        }
        if let Some(exact) = &mut self.exact {
            exact.reserve(run.len() + 2)?;
            exact.extend(run, self.goes_on);
            self.length += path_length(run);
            return Ok(());
        }
        let finest = self.finest.as_mut().expect("a level");
        finest.add(run, self.goes_on)?;
        if finest.points.points.len() > MOST_POINTS {
            // Half the scale has room for a quarter as many segments of the same length.
            let mut fuller = self.finest.take().expect("a level");
            fuller.points.end();
            fuller.sieve = None;
            let mut coarser = self.level_up_to(fuller.scale * 0.5, rows)?;
            let mut reader = RunReader::default();
            while let Some((run, goes_on)) = reader.piece(&fuller.points.points) {
                coarser.add(run, goes_on)?;
            }
            coarser.points.end();
            self.finest = Some(coarser);
            self.goes_on = false;
        }
        Ok(())
    }

    fn end_rows(&mut self) -> KvickResult<()> {
        let last = std::mem::take(&mut self.runs.runs);
        if !self.goes_on {
            self.dots.extend(last.iter().filter_map(|run| run.first()));
        }
        if let Some(exact) = &mut self.exact {
            exact.end();
        }
        if let Some(mut finest) = self.finest.take() {
            finest.points.end();
            finest.sieve = None;
            self.next_scale = finest.scale * 0.5;
            self.levels.push(finest);
        }
        self.start_level()
    }

    /// The segments that the next level is made from.
    fn source(&self) -> &PathPoints {
        match (&self.exact, self.levels.last()) {
            (Some(exact), _) => exact,
            (None, Some(level)) => &level.points,
            (None, None) => unreachable!("rows without a level"),
        }
    }

    fn start_level(&mut self) -> KvickResult<()> {
        self.next_level = None;
        let scale = self.next_scale;
        let last = !(1.0..=self.largest_scale).contains(&scale);
        if !self.whole || last || self.source().points.is_empty() {
            return Ok(());
        }
        let segments = self.source().points.len();
        let level = if self.exact.is_some() {
            self.next_scale *= 2.0;
            // Views from half this scale on use the level.
            let [start, end] = self.cover.extent;
            let area = f64::from(end[0] - start[0]) * f64::from(end[1] - start[1]);
            let overdraw = self.length * self.width / (area * f64::from((scale * 0.5).max(1.0)));
            let sieve = (overdraw > OVERDRAW)
                .then(|| self.cover.sieve(scale, segments))
                .flatten();
            PathLevel::new(scale, 0.375, sieve)
        } else {
            self.next_scale *= 0.5;
            self.level_up_to(scale, segments)?
        };
        self.next_level = Some((level, RunReader::default()));
        Ok(())
    }

    fn level_step(&mut self) -> KvickResult<bool> {
        let Some((mut level, mut reader)) = self.next_level.take() else {
            return Ok(true);
        };
        let most = self.source().points.len() / 5 * 4;
        for _ in 0..STEP_CHUNKS {
            // A view is hardly faster with this level. Larger scales need still more segments.
            let useless = level.points.points.len() > most;
            if useless && self.exact.is_some() {
                return Ok(true);
            }
            let Some((run, goes_on)) = reader.piece(&self.source().points) else {
                level.points.end();
                level.sieve = None;
                if !useless {
                    self.levels.push(level);
                }
                self.start_level()?;
                return Ok(self.next_level.is_none());
            };
            level.add(run, goes_on)?;
        }
        self.next_level = Some((level, reader));
        Ok(false)
    }

    pub(super) fn finish(mut self) -> PathOutput {
        let (points, limit) = match self.exact.take() {
            Some(exact) => (exact.points, f32::INFINITY),
            None => {
                let finest = self.levels.remove(0);
                let limit = if self.whole {
                    finest.scale
                } else {
                    f32::INFINITY
                };
                (finest.points.points, limit)
            }
        };
        self.levels
            .sort_by(|first, second| first.scale.total_cmp(&second.scale));
        let levels = self.levels.into_iter();
        PathOutput {
            points,
            levels: levels
                .map(|level| (level.scale, level.points.points))
                .collect(),
            limit,
            dots: self.dots,
        }
    }
}

/// How long a line is, in pixels.
#[inline(never)]
fn path_length(run: &[[f32; 2]]) -> f64 {
    run.windows(2)
        .map(|pair| f64::from((pair[1][0] - pair[0][0]).hypot(pair[1][1] - pair[0][1])))
        .sum()
}

/// The surface that all rows lie on, in pixels.
fn path_extent(
    layout: &NativePreparedLayout,
    series: &NativePreparedSeries,
    density: f64,
) -> [[f64; 2]; 2] {
    let ranges = [series.x_scale_index, series.y_scale_index]
        .map(|scale| layout.scales[scale].range.map(|edge| edge * density));
    [f64::min, f64::max].map(|pick| ranges.map(|[start, end]| pick(start, end)))
}
