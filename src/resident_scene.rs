//! A growing chart keeps its scene on the GPU and adds only the rows that came since, as a tail.
//! A new scene that includes a longer tail gets ready little by little meanwhile. If the tail takes
//! too long to add in each frame, it stays as it is, and later rows get another one.
use super::*;

/// Rows of a tail from which on the scene is renewed, at least.
const LONG_TAIL: usize = 2048;
/// A line with sorted x is reduced in one go, so a longer one would keep the worker from its next frame.
pub(super) const RENEWABLE_SAMPLES: usize = 200_000;
/// The time that a frame may spend on the next scene, unless the tail takes even longer.
const RENEWAL_MS: f64 = 2.0;
/// The same if it has to draw several tails.
const LATE_RENEWAL_MS: f64 = 6.0;
/// The most if the last tail takes long in each frame.
const MOST_RENEWAL_MS: f64 = 24.0;
/// Adding the same rows again in each frame should not take longer.
const SLOW_TAIL_MS: f64 = 4.0;
/// A tail that takes longer gets ready while the chart goes on without its rows.
const MOST_TAIL_MS: f64 = 8.0;
/// The same while nothing else happens.
pub(super) const IDLE_MS: f64 = 8.0;

/// Each of them is drawn on its own.
const MOST_TAILS: usize = 8;

/// The rows after the resident scene.
#[derive(Clone, Debug, Default)]
pub(super) struct ResidentTail {
    /// The rows of each series that lie before the last tail.
    start: Vec<usize>,
    /// How many tails stay as they are.
    settled: usize,
    /// How long it took to add the last one.
    ms: f64,
}

impl ResidentTail {
    pub(super) fn after(rows: &[usize]) -> Self {
        Self {
            start: rows.to_vec(),
            ..Self::default()
        }
    }

    pub(super) fn rows_before(&self) -> &[usize] {
        &self.start
    }

    /// Whether the scene should get its rows.
    fn is_slow(&self) -> bool {
        self.settled > 0 || self.ms > SLOW_TAIL_MS
    }

    /// Whether there are too many new rows for a tail of a scene with `resident` rows, or they
    /// change what it ends with.
    pub(super) fn is_too_long(&self, resident: &[usize], live: &NativePreparedLayout) -> bool {
        let before: usize = resident.iter().sum();
        let known: usize = self.start.iter().sum();
        let goes_on = |(series, rows): (&NativePreparedSeries, &usize)| {
            series.length > *rows && ends_with_dot(live, series, *rows)
        };
        native_rows(live) - known > (before / 4).max(4 * LONG_TAIL)
            || live.series.iter().zip(&self.start).any(goes_on)
    }
}

/// The next resident scene of a growing chart.
pub(super) struct SceneRenewal {
    layout: NativePreparedLayout,
    /// Empty once the scene is on its way to the GPU.
    builder: Option<Box<NativeSceneBuilder>>,
    revision: u64,
    /// Whether it follows one that came too late.
    again: bool,
}

impl SceneRenewal {
    pub(super) fn new(
        layout: &NativePreparedLayout,
        metrics: RenderMetrics,
        revision: u64,
    ) -> Option<Self> {
        let builder = NativeSceneBuilder::new(layout, metrics);
        builder.full_coverage.then(|| Self {
            layout: layout.clone(),
            builder: Some(Box::new(builder)),
            revision,
            again: false,
        })
    }

    /// Whether more than one of so many rows came since it began.
    fn misses(&self, live: &NativePreparedLayout, share: usize) -> bool {
        let rows = native_rows(&self.layout);
        native_rows(live) > rows + (rows / share).max(LONG_TAIL)
    }
}

impl KvickChart {
    /// Adds the rows that came since to the resident scene, if this shows the live layout.
    pub(super) fn extend_resident_scene(&mut self) -> Result<(), JsValue> {
        if !self.renderer.has_resident_scene() || self.scene_is_partial {
            return Ok(());
        }
        self.add_ready_tail()?;
        let (Some(resident), Some(live)) = (&self.native_full_scene_layout, &self.native_layout)
        else {
            return Ok(());
        };
        if native_full_scene_source_unchanged(resident, live) {
            return Ok(());
        }
        if !native_full_scene_extended(resident, live) {
            // It cannot take in these rows, but it can go on without them.
            let waits = native_only_rows_added(resident, live);
            self.scene_renewal = None;
            if waits {
                self.wait_for_scene();
            }
            return Ok(());
        }
        let live = live.clone();
        if self.tail.is_too_long(&self.resident_rows, &live) {
            self.wait_for_scene();
            return Ok(());
        }
        // Then a long tail is soon part of the scene.
        let least = if self.tail.settled > 0 {
            LATE_RENEWAL_MS
        } else {
            RENEWAL_MS
        };
        self.renew_resident_scene(&live, least.max(self.tail.ms.min(MOST_RENEWAL_MS)))?;

        let Some(resident) = &self.native_full_scene_layout else {
            return Ok(());
        };
        // The new rows at the scale of the scene.
        let start = now_ms();
        let extended = NativePreparedLayout {
            scales: resident.scales.clone(),
            panes: resident.panes.clone(),
            ..live.clone()
        };
        let metrics = self.renderer.native_scene_geometry_metrics();
        let Some(mut builder) =
            NativeSceneBuilder::for_new_rows(&extended, metrics, self.tail.start.clone())
        else {
            return Ok(());
        };
        while !builder
            .step(&extended, &self.data_store)
            .map_err(js_error)?
        {
            if elapsed_ms(start) > MOST_TAIL_MS && !self.late.failed {
                self.wait_for_tail(extended, builder, elapsed_ms(start));
                return Ok(());
            }
        }
        self.add_tail(extended, builder.scene, elapsed_ms(start))
    }

    /// Adds the rows that took longer than a frame, if they still follow those of the scene.
    fn add_ready_tail(&mut self) -> Result<(), JsValue> {
        let Some(tail) = self.late.tail.take() else {
            return Ok(());
        };
        let follows = |before: &Option<NativePreparedLayout>, after: &Option<_>| {
            let [Some(before), Some(after)] = [before, after] else {
                return false;
            };
            native_full_scene_extended(before, &tail.layout)
                && native_full_scene_extended(&tail.layout, after)
        };
        if tail.tail_of != self.tail.start
            || !follows(&self.native_full_scene_layout, &self.native_layout)
        {
            return Ok(());
        }
        self.add_tail(tail.layout, tail.scene, tail.ms)
    }

    /// Draws a scene of new rows after the resident one, which it took so long to make.
    fn add_tail(
        &mut self,
        extended: NativePreparedLayout,
        mut scene: PreparedScene,
        ms: f64,
    ) -> Result<(), JsValue> {
        scene.set_emphasis(self.emphasis.as_ref());
        self.renderer.set_tail(scene, self.tail.settled);
        let ends = |layout: &NativePreparedLayout| {
            let mut series = layout.series.iter();
            series.any(|series| ends_with_dot(layout, series, series.length))
        };
        let settles = self.tail.settled + 1 < MOST_TAILS && !ends(&extended);
        let rows: Vec<_> = extended.series.iter().map(|series| series.length).collect();
        self.native_full_scene_layout = Some(extended);
        self.tail.ms = ms;
        if ms > SLOW_TAIL_MS {
            if self.scene_renewal.is_none()
                && let Some(live) = self.native_layout.clone()
            {
                self.renew_resident_scene(&live, 0.0)?;
            }
            if settles {
                self.tail = ResidentTail {
                    settled: self.tail.settled + 1,
                    ..ResidentTail::after(&rows)
                };
            }
        }
        Ok(())
    }

    /// Gets the next resident scene a bit closer, and replaces the shown one once it is ready.
    /// Returns whether it can go on.
    pub(super) fn renew_resident_scene(
        &mut self,
        live: &NativePreparedLayout,
        most_ms: f64,
    ) -> Result<bool, JsValue> {
        let metrics = self.renderer.scene_metrics();
        if self.scene_renewal.as_ref().is_some_and(|renewal| {
            !native_full_scene_extended(&renewal.layout, live)
                // Its tail would be too long.
                || renewal.misses(live, 4)
                || renewal
                    .builder
                    .as_ref()
                    .is_some_and(|builder| builder.metrics != metrics)
        }) {
            self.scene_renewal = None;
        }
        if self.scene_renewal.is_none() {
            let before: usize = self.resident_rows.iter().sum();
            let too_long = |series: &NativePreparedSeries| {
                // These are read in small steps.
                !matches!(series.mark, MarkKind::Scatter | MarkKind::Heatmap)
                    && !native_goes_back_and_forth(series)
                    && series.length > RENEWABLE_SAMPLES
                    && !native_is_live(live, series)
            };
            let short = native_rows(live) - before <= (before / 32).max(LONG_TAIL);
            if short && !self.tail.is_slow() || live.series.iter().any(too_long) {
                return Ok(false);
            }
            self.scene_renewal = SceneRenewal::new(live, metrics, self.native_scene_revision);
        }
        let Some(renewal) = self.scene_renewal.as_mut() else {
            return Ok(false);
        };
        let late = !renewal.again && renewal.misses(live, 16);
        if let Some(builder) = renewal.builder.as_mut() {
            let start = now_ms();
            while !builder
                .step(&renewal.layout, &self.data_store)
                .map_err(js_error)?
            {
                if elapsed_ms(start) > most_ms {
                    return Ok(true);
                }
            }
            // Many rows at once can make a second one worthwhile. A steady feed would do so forever.
            if late {
                let next = SceneRenewal::new(live, metrics, renewal.revision);
                self.scene_renewal = next.map(|next| SceneRenewal {
                    again: true,
                    ..next
                });
                return Ok(self.scene_renewal.is_some());
            }
            // A scene of just this view shows more than this one would.
            let view =
                native_layout_with_preview_domains(live, self.native_axis_domain_preview.as_ref());
            if self.detail.has_parked_scene()
                && !native_scene_is_complete(
                    &view,
                    &renewal.layout.scales,
                    &builder.scene,
                    builder.metrics,
                )
            {
                return Ok(false);
            }
            let mut builder = renewal.builder.take().expect("a builder");
            if !builder.full_coverage {
                self.scene_renewal = None;
                return Ok(false);
            }
            builder.scene.set_emphasis(self.emphasis.as_ref());
            self.renderer
                .stage_native_scene(renewal.revision, builder.metrics, builder.scene, false)
                .map_err(js_error)?;
        }
        match self.renderer.upload_native_scene_step(renewal.revision) {
            Some(0) => {
                let layout = self.scene_renewal.take().expect("a renewal").layout;
                self.publish_scene(Some(layout.scales.clone()), Some(layout));
            }
            Some(_) => {}
            None => self.scene_renewal = None,
        }
        Ok(self.scene_renewal.is_some())
    }

    /// The renderer shows another scene from now on.
    pub(super) fn publish_scene(
        &mut self,
        basis: Option<Vec<NativePreparedScale>>,
        resident: Option<NativePreparedLayout>,
    ) {
        self.park_layout(resident.is_some());
        self.moving.publish();
        self.resident_rows = resident
            .iter()
            .flat_map(|layout| layout.series.iter().map(|series| series.length))
            .collect();
        self.tail = ResidentTail::after(&self.resident_rows);
        self.native_scene_basis = basis;
        self.native_full_scene_layout = resident;
        // The highlight may have moved since this scene was staged.
        self.renderer.set_emphasis(self.emphasis.as_ref());
    }
}

/// Whether a series ends with a dot at these rows. The next row makes it part of a line.
fn ends_with_dot(live: &NativePreparedLayout, series: &NativePreparedSeries, rows: usize) -> bool {
    !native_is_live(live, series) && native_ends_with_dot(series, rows)
}

fn native_rows(layout: &NativePreparedLayout) -> usize {
    layout.series.iter().map(|series| series.length).sum()
}
