//! Very many new rows at once take longer to draw than a frame lasts. Until they are ready, the
//! chart goes on without them: `native_layout` keeps the rows that it had, with the scales of now,
//! so that a zoom or a pan stays smooth and a pointer finds what is there to see.
use super::*;

/// So long the chart waits with its next frame, which then has all rows.
const PATIENCE_MS: f64 = 32.0;
/// How much of a frame the new rows may take, and the least pause until they get more.
const STEP_MS: f64 = 6.0;
const PAUSE_MS: f64 = 8.0;
/// The same while nothing else happens.
const IDLE_MS: f64 = 12.0;
/// So long a deep zoom that goes on can keep a scene waiting that shows less of it.
const MOST_WAIT_MS: f64 = 5000.0;

/// New rows on their way.
pub(super) struct LateRows {
    /// The layout with all rows that are there.
    newest: NativePreparedLayout,
    /// The one with the rows that are being worked in.
    layout: NativePreparedLayout,
    /// Nothing once the scene is on its way to the GPU.
    builder: Option<NativeSceneBuilder>,
    /// The rows before them, if they become a tail of the resident scene and not a new one.
    tail_of: Option<Vec<usize>>,
    revision: u64,
    /// Whether detail for close views is still missing.
    unfinished: bool,
    /// Whether the scene is made for the view of all rows, as the present one is too deep a zoom.
    of_all: bool,
    since_ms: f64,
    began_ms: f64,
    paused_ms: f64,
    /// How long all of it took so far.
    ms: f64,
}

/// A finished tail that the resident scene has yet to get.
pub(super) struct ReadyTail {
    pub(super) layout: NativePreparedLayout,
    pub(super) scene: PreparedScene,
    pub(super) tail_of: Vec<usize>,
    pub(super) ms: f64,
}

#[derive(Default)]
pub(super) struct Waiting {
    rows: Option<LateRows>,
    pub(super) tail: Option<ReadyTail>,
    /// Whether the layout has these rows again, but no frame has shown them yet.
    pub(super) arrived: bool,
    /// Whether the rows could not be worked in beside the shown scene.
    pub(super) failed: bool,
}

impl Waiting {
    pub(super) fn is_uploading(&self) -> bool {
        let rows = self.rows.as_ref();
        rows.is_some_and(|rows| rows.builder.is_none())
    }

    /// Whether the next frame waits for these rows.
    pub(super) fn is_in_time(&self) -> bool {
        let rows = self.rows.as_ref();
        rows.is_some_and(|rows| elapsed_ms(rows.since_ms) < PATIENCE_MS)
    }
}

/// The rows of one layout with the view of another.
pub(super) fn older_rows(
    older: &NativePreparedLayout,
    view: &NativePreparedLayout,
) -> NativePreparedLayout {
    NativePreparedLayout {
        source_columns: Arc::clone(&older.source_columns),
        mark_data: older.mark_data.clone(),
        series: Arc::clone(&older.series),
        ..view.clone()
    }
}

impl KvickChart {
    /// The layout with all rows, whether the chart shows them yet or not.
    pub(super) fn newest_layout(&self) -> Option<&NativePreparedLayout> {
        let late = self.late.rows.as_ref().map(|late| &late.newest);
        late.or(self.native_layout.as_ref())
    }

    /// The layout of the scene that has the rows from before: the resident one, or one of a view.
    pub(super) fn known_layout(&self) -> Option<&NativePreparedLayout> {
        let shown = self.native_full_scene_layout.as_ref();
        shown
            .or_else(|| self.detail.parked_layout())
            .or_else(|| self.moving.shown_layout())
    }

    fn wait_for(
        &mut self,
        layout: NativePreparedLayout,
        builder: NativeSceneBuilder,
        tail_of: Option<Vec<usize>>,
        ms: f64,
    ) {
        let (Some(newest), Some(known)) = (&self.native_layout, self.known_layout()) else {
            return;
        };
        let shown = older_rows(known, newest);
        let newest = self.native_layout.replace(shown).expect("a layout");
        // No other scene has this number.
        let revision = self.native_scene_revision;
        self.bump_native_scene_revision();
        let now = now_ms();
        self.late.rows = Some(LateRows {
            newest,
            layout,
            builder: Some(builder),
            tail_of,
            revision,
            unfinished: false,
            of_all: false,
            // Someone who has just waited does not have to do so again.
            since_ms: if self.late.arrived { 0.0 } else { now - ms },
            began_ms: now,
            paused_ms: now,
            ms,
        });
    }

    /// Shows the present scene until there is one with all rows. Returns whether that is possible.
    pub(super) fn wait_for_scene(&mut self) -> bool {
        let Some(live) = self.native_layout.as_ref().filter(|_| !self.late.failed) else {
            return false;
        };
        let view =
            native_layout_with_preview_domains(live, self.native_axis_domain_preview.as_ref())
                .into_owned();
        // A scene for one view is there soon.
        if native_view_is_cheaper(&view) {
            return false;
        }
        let metrics = self.renderer.scene_metrics();
        let builder = NativeSceneBuilder::quick(&view, metrics);
        if builder.full_coverage {
            self.wait_for(view, builder, None, 0.0);
            return true;
        }
        let Some(all) = native_view_of_all(&view).filter(|_| self.reads_many_rows(&view)) else {
            return false;
        };
        let builder = NativeSceneBuilder::quick(&all, metrics);
        if !builder.full_coverage {
            return false;
        }
        self.wait_for(all, builder, None, 0.0);
        if let Some(late) = &mut self.late.rows {
            late.of_all = true;
        }
        true
    }

    /// The same for a tail that has taken `ms` so far.
    pub(super) fn wait_for_tail(
        &mut self,
        layout: NativePreparedLayout,
        builder: NativeSceneBuilder,
        ms: f64,
    ) {
        let tail_of = self.tail.rows_before().to_vec();
        self.wait_for(layout, builder, Some(tail_of), ms);
    }

    /// Something changed while rows are on their way. They stay so if it was only more rows.
    pub(super) fn keep_waiting(&mut self) {
        let Some(mut late) = self.late.rows.take() else {
            return;
        };
        let (Some(live), Some(known)) = (&self.native_layout, self.known_layout()) else {
            return;
        };
        // A tail is of no use to a scene that could not take it in.
        let goes_on = if late.tail_of.is_some() {
            native_full_scene_extended
        } else {
            native_only_rows_added
        };
        if goes_on(known, live) && goes_on(&late.layout, live) {
            let shown = older_rows(known, live);
            late.newest = self.native_layout.replace(shown).expect("a layout");
            self.late.rows = Some(late);
        } else if late.builder.is_none() {
            self.renderer.drop_scene_upload();
        }
    }

    /// Goes back to all rows in the present view, whether a scene has them or not.
    pub(super) fn stop_waiting(&mut self) {
        let Some(late) = self.late.rows.take() else {
            return;
        };
        if late.builder.is_none() {
            self.renderer.drop_scene_upload();
        }
        self.show_newest(late.newest);
    }

    fn show_newest(&mut self, newest: NativePreparedLayout) {
        // Without a layout, the source is being replaced.
        if let Some(shown) = self.native_layout.take() {
            self.native_layout = Some(NativePreparedLayout {
                panes: shown.panes,
                scales: shown.scales,
                resolved_axis_domains: shown.resolved_axis_domains,
                ..newest
            });
        }
        self.late.arrived = true;
        self.bump_native_scene_revision();
    }

    /// The part of a frame that new rows get. Returns whether the chart waits with that frame.
    pub(super) fn late_frame_step(&mut self) -> bool {
        let Some(late) = &self.late.rows else {
            return false;
        };
        if self.late.is_in_time() || elapsed_ms(late.paused_ms) >= PAUSE_MS {
            self.late_step(STEP_MS, false);
        }
        self.late.is_in_time()
    }

    /// Goes on while nothing else happens, and shows the rows once they are ready. Returns the
    /// milliseconds to wait for the next step, or nothing if there are no such rows.
    pub(super) fn late_idle_step(&mut self) -> Result<Option<f64>, JsValue> {
        if !self.late.arrived {
            if self.late.rows.is_none() {
                return Ok(None);
            }
            self.late_step(IDLE_MS, true);
            if !self.late.arrived {
                return Ok(Some(0.0));
            }
        }
        let start = now_ms();
        loop {
            match self.scene_step(None)? {
                0 => break,
                2 => return Ok(Some(1.0)),
                _ if elapsed_ms(start) > IDLE_MS => return Ok(Some(0.0)),
                _ => {}
            }
        }
        if self.detail.refining {
            self.detail.refined();
        }
        self.render()?;
        Ok(Some(0.0))
    }

    /// Whether the shown scene has more of a view that moves than the new one would.
    fn would_lose_detail(&self, late: &LateRows, builder: &NativeSceneBuilder) -> bool {
        let Some(live) = self.native_layout.as_ref() else {
            return false;
        };
        let view =
            native_layout_with_preview_domains(live, self.native_axis_domain_preview.as_ref());
        let shows_all = match self.shown_detail() {
            Some(detail) => detail == SceneDetail::Enough,
            None => self.shows_scene_of(&view),
        };
        let NativeSceneBuilder { scene, metrics, .. } = builder;
        shows_all && !native_scene_is_complete(&view, &late.layout.scales, scene, *metrics)
    }

    /// Gets the new rows closer. Once they are ready, the layout has them again. `rests` tells
    /// whether nobody waits for a frame.
    fn late_step(&mut self, most_ms: f64, rests: bool) {
        if self.build_late_rows(most_ms, rests).is_err() {
            // The next frame tries it without the shown scene, or reports what is wrong.
            self.late.failed = true;
            self.stop_waiting();
        }
    }

    fn build_late_rows(&mut self, most_ms: f64, rests: bool) -> Result<(), JsValue> {
        let Some(late) = self.late.rows.as_mut() else {
            return Ok(());
        };
        let start = now_ms();
        if let Some(builder) = late.builder.as_mut() {
            let metrics = if late.tail_of.is_some() {
                self.renderer.native_scene_geometry_metrics()
            } else {
                self.renderer.scene_metrics()
            };
            if builder.metrics != metrics {
                self.stop_waiting();
                return Ok(());
            }
            while !builder
                .step(&late.layout, &self.data_store)
                .map_err(js_error)?
            {
                if elapsed_ms(start) > most_ms {
                    late.paused_ms = now_ms();
                    late.ms += elapsed_ms(start);
                    return Ok(());
                }
            }
            late.ms += elapsed_ms(start);
            if late.tail_of.is_some() {
                let late = self.late.rows.take().expect("rows");
                self.late.tail = Some(ReadyTail {
                    layout: late.layout,
                    scene: late.builder.expect("a builder").scene,
                    tail_of: late.tail_of.expect("a tail"),
                    ms: late.ms,
                });
                self.show_newest(late.newest);
                return Ok(());
            }
            if !builder.full_coverage {
                self.late.failed = true;
                self.stop_waiting();
                return Ok(());
            }
            late.paused_ms = now_ms();
            // Once the view rests, it gets a scene of its own right after this one.
            if late.of_all
                && !rests
                && elapsed_ms(late.began_ms) < MOST_WAIT_MS
                && let Some(late) = &self.late.rows
                && let Some(builder) = &late.builder
                && self.would_lose_detail(late, builder)
            {
                return Ok(());
            }
            self.drop_next_view();
            let late = self.late.rows.as_mut().expect("rows");
            let mut builder = late.builder.take().expect("a builder");
            late.unfinished = builder.unfinished;
            builder.scene.set_emphasis(self.emphasis.as_ref());
            self.renderer
                .stage_native_scene(late.revision, builder.metrics, builder.scene, false)
                .map_err(js_error)?;
        }
        let revision = self.late.rows.as_ref().expect("rows").revision;
        loop {
            match self.renderer.upload_native_scene_step(revision) {
                Some(0) => break,
                Some(1) if elapsed_ms(start) <= most_ms => {}
                Some(_) => return Ok(()),
                None => {
                    self.stop_waiting();
                    return Ok(());
                }
            }
        }
        let late = self.late.rows.take().expect("rows");
        let metrics = self.renderer.scene_metrics();
        self.scene_renewal = late
            .unfinished
            .then(|| SceneRenewal::new(&late.layout, metrics, revision))
            .flatten();
        self.growing = false;
        self.scene_is_partial = false;
        self.publish_scene(Some(late.layout.scales.clone()), Some(late.layout));
        self.show_newest(late.newest);
        self.detail.refining = rests && self.shown_detail() == Some(SceneDetail::MissingForNow);
        Ok(())
    }
}
