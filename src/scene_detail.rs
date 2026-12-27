//! A resident scene of very many points only has those that show up to a certain zoom. A closer
//! view gets a scene of its own: at once if only a few rows lie in it, otherwise as soon as the
//! view rests. The resident scene waits aside for the next view that it is good for.
use super::*;

/// So many rows of a view can be read within a frame, if they lie next to each other or not.
const SORTED_ROWS: usize = 1 << 20;
const SCATTERED_ROWS: usize = 1 << 17;
/// A view that did not move for so long gets all of its detail.
const REST_MS: f64 = 150.0;
/// The time that a step towards that may take.
const STEP_MS: f64 = 8.0;

/// What the chart knows about a resident scene that waits aside.
pub(super) struct ParkedScene {
    layout: NativePreparedLayout,
    basis: Option<Vec<NativePreparedScale>>,
    rows: Vec<usize>,
    tail: resident_scene::ResidentTail,
}

/// Whether a resident scene shows as much in a view as all rows would.
#[derive(Clone, Copy, Debug, PartialEq)]
pub(super) enum SceneDetail {
    Enough,
    /// Not without a scene of its own for this view.
    Missing,
    /// That scene would take longer than a frame.
    MissingForNow,
}

/// What the present view needs beside the resident scene.
#[derive(Default)]
pub(super) struct ViewDetail {
    parked: Option<ParkedScene>,
    /// The layout of the shown scene, if it is one for a single view of many points.
    shown: Option<NativePreparedLayout>,
    /// The layout of such a scene on its way to the GPU.
    pub(super) staged: Option<NativePreparedLayout>,
    /// When the view that shows too little gets its own scene.
    due_ms: Option<f64>,
    pub(super) refining: bool,
}

impl ViewDetail {
    pub(super) fn drop_scenes(&mut self) {
        self.parked = None;
        self.shown = None;
        self.staged = None;
        self.due_ms = None;
        self.refining = false;
    }

    pub(super) fn parked_layout(&self) -> Option<&NativePreparedLayout> {
        self.parked.as_ref().map(|parked| &parked.layout)
    }

    pub(super) fn has_parked_scene(&self) -> bool {
        self.parked.is_some()
    }

    /// Later than now, if at all.
    pub(super) fn postpone(&mut self, detail: SceneDetail) {
        self.refining = false;
        self.due_ms = (detail == SceneDetail::MissingForNow).then(|| now_ms() + REST_MS);
    }

    /// The view has all of its detail now.
    pub(super) fn refined(&mut self) {
        self.refining = false;
        self.due_ms = None;
    }
}

impl KvickChart {
    /// How well a resident scene of these scales shows a view.
    pub(super) fn detail_of(
        &self,
        view: &NativePreparedLayout,
        basis: &[NativePreparedScale],
        parked: bool,
    ) -> SceneDetail {
        let Some((scene, geometry)) = self.renderer.resident_scene(parked) else {
            return SceneDetail::Missing;
        };
        let metrics = self.renderer.scene_metrics();
        // The places in a grid do not get rounded.
        let only_grids = scene.cell_layers.len() == view.series.len()
            && scene.cell_layers.iter().all(|layer| layer.grid.is_some());
        let precise = only_grids
            || native_axis_preview_precision_reusable(
                view,
                basis,
                &HashMap::new(),
                metrics,
                geometry,
            );
        if precise && native_scene_is_complete(view, basis, scene, geometry) {
            return SceneDetail::Enough;
        }
        if native_waits_for_rest(view) && self.reads_many_rows(view) {
            SceneDetail::MissingForNow
        } else {
            SceneDetail::Missing
        }
    }

    /// Whether a scene of just this view of points, cells or tangles would take longer than a frame.
    pub(super) fn reads_many_rows(&self, view: &NativePreparedLayout) -> bool {
        let metrics = self.renderer.scene_metrics();
        let [sorted, scattered] = native_points_in_view(view, &self.data_store, metrics);
        sorted > SORTED_ROWS
            || scattered > SCATTERED_ROWS
            || view
                .series
                .iter()
                .any(|series| native_is_tangle(series) || native_has_long_cells(view, series))
    }

    /// How well the shown resident scene, if there is one, shows the present view.
    pub(super) fn shown_detail(&self) -> Option<SceneDetail> {
        let (resident, live) = (
            self.native_full_scene_layout.as_ref()?,
            self.native_layout.as_ref()?,
        );
        let view =
            native_layout_with_preview_domains(live, self.native_axis_domain_preview.as_ref());
        Some(self.detail_of(&view, &resident.scales, false))
    }

    /// A new resident scene may show too little of the view that it starts with.
    pub(super) fn refine_shown_scene(&mut self) {
        let detail = self.shown_detail();
        if detail.is_some_and(|detail| detail != SceneDetail::Enough) {
            self.detail.postpone(SceneDetail::MissingForNow);
        }
    }

    /// While the chart shows a scene of one view, that stays until rows that take long are ready.
    pub(super) fn wait_beside_view(&mut self) {
        let (Some(shown), Some(live)) = (self.known_layout(), &self.native_layout) else {
            return;
        };
        let view =
            native_layout_with_preview_domains(live, self.native_axis_domain_preview.as_ref());
        if self.moves_cells(&view) {
            return;
        }
        if self.native_full_scene_layout.is_some()
            || native_full_scene_source_unchanged(shown, live)
            || !native_only_rows_added(shown, live)
        {
            return;
        }
        let takes_them_in = self.detail.parked.as_ref().is_some_and(|parked| {
            native_full_scene_extended(&parked.layout, live)
                && !parked.tail.is_too_long(&parked.rows, live)
        });
        if !takes_them_in {
            self.wait_for_scene();
        }
    }

    /// Whether the chart still shows a scene that was made for just this view.
    pub(super) fn shows_scene_of(&self, view: &NativePreparedLayout) -> bool {
        let shown = self.detail.shown.as_ref();
        shown.is_some_and(|shown| native_scene_layout_unchanged(shown, view))
    }

    /// Whether a scene of cells for the view before shows more of this one than the resident scene.
    pub(super) fn moves_cells(&self, view: &NativePreparedLayout) -> bool {
        let is_sparse = || {
            let Some(parked) = &self.detail.parked else {
                return true;
            };
            let basis = parked.basis.as_ref().unwrap_or(&parked.layout.scales);
            let scene = self.renderer.resident_scene(true);
            scene.is_some_and(|(scene, _)| native_cells_are_sparse(view, basis, &scene.cell_layers))
        };
        self.native_full_scene_layout.is_none()
            && self.moving.is_slow()
            && native_all_are_places(view)
            && self.moving.serves(view)
            && is_sparse()
    }

    /// The layout of such a scene, if the chart shows it for another view than its own.
    pub(super) fn moved_cells(
        &self,
        domains: &HashMap<String, [f64; 2]>,
    ) -> Option<&NativePreparedLayout> {
        let view = native_layout_with_preview_domains(self.native_layout.as_ref()?, Some(domains));
        let shown = self.moving.shown_layout()?;
        let moved = self.moves_cells(&view) && !native_scene_layout_unchanged(shown, &view);
        moved.then_some(shown)
    }

    /// Brings the resident scene back, if it is good for the present view or can take in new rows.
    pub(super) fn unpark_scene(&mut self) {
        let (Some(parked), Some(live)) = (&self.detail.parked, &self.native_layout) else {
            return;
        };
        let view =
            native_layout_with_preview_domains(live, self.native_axis_domain_preview.as_ref());
        if self.shows_scene_of(&view) || self.moves_cells(&view) {
            return;
        }
        let basis = parked.basis.as_ref().unwrap_or(&parked.layout.scales);
        let unchanged = native_full_scene_source_unchanged(&parked.layout, &view);
        if unchanged && self.detail_of(&view, basis, true) == SceneDetail::Missing {
            return;
        }
        let of_use = unchanged || native_only_rows_added(&parked.layout, live);
        let parked = self.detail.parked.take().expect("a parked scene");
        self.detail.shown = None;
        if of_use && self.renderer.unpark_scene(self.late.is_uploading()) {
            self.resident_rows = parked.rows;
            self.tail = parked.tail;
            self.native_scene_basis = parked.basis;
            self.native_full_scene_layout = Some(parked.layout);
            self.native_scene_builder = None;
            self.native_scene_upload_basis = None;
            self.native_full_scene_upload_layout = None;
            self.renderer.set_emphasis(self.emphasis.as_ref());
        } else {
            self.renderer.drop_parked_scene();
        }
    }

    /// Keeps what belongs to the resident scene, if the renderer has just put that aside.
    pub(super) fn park_layout(&mut self, resident: bool) {
        self.detail.shown = self.detail.staged.take().filter(|_| !resident);
        if resident {
            self.detail.parked = None;
            self.renderer.drop_parked_scene();
        } else if let Some(layout) = self.native_full_scene_layout.take()
            && self.renderer.has_parked_scene()
        {
            self.detail.parked = Some(ParkedScene {
                layout,
                basis: self.native_scene_basis.take(),
                rows: std::mem::take(&mut self.resident_rows),
                tail: std::mem::take(&mut self.tail),
            });
        }
    }

    /// Gives a view of many points that rests all of its detail. Returns the milliseconds to wait
    /// for the next step, or nothing if there is no such view.
    pub(super) fn refine_step(&mut self) -> Result<Option<f64>, JsValue> {
        let Some(due) = self.detail.due_ms else {
            return Ok(None);
        };
        let wait = due - now_ms();
        if wait > 0.0 {
            return Ok(Some(wait));
        }
        if !self.detail.refining {
            self.detail.refining = true;
            self.native_scene_builder = None;
            self.bump_native_scene_revision();
        }
        let start = now_ms();
        loop {
            match self.scene_step(None)? {
                0 => break,
                2 => return Ok(Some(1.0)),
                _ if elapsed_ms(start) > STEP_MS => return Ok(Some(0.0)),
                _ => {}
            }
        }
        self.detail.refined();
        self.render()?;
        Ok(Some(0.0))
    }
}
