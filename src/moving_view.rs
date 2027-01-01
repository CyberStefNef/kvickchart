//! A scene of one view that takes long to make is good enough for the views beside it for a
//! moment. While a zoom or pan goes on, the next one gets ready little by little. A view that
//! rests gets a scene of its own.
use super::*;

/// Quicker scenes are made anew for each frame.
const SLOW_SCENE_MS: f64 = 6.0;
/// The least and the most time that the next scene may take of a frame.
const STEP_MS: [f64; 2] = [4.0, 10.0];
/// About how many frames show the same scene.
const FRAMES: f64 = 4.0;
/// So much can the columns of pixels of a scene become wider or narrower. Only a very quick zoom
/// gets so far before the next scene is ready.
const MOST_STRETCH: f64 = 3.0;
/// The next scene can wait while so much of a view is still left on both sides.
const NEAR_EDGE: f64 = 0.2;

/// A scene for one view, which can reach farther than that.
pub(super) struct ViewScene {
    layout: NativePreparedLayout,
    /// From where to where it reaches on each scale.
    reach: Vec<[f64; 2]>,
    /// How long it took to make.
    ms: f64,
}

struct NextScene {
    layout: NativePreparedLayout,
    /// Nothing once the scene is on its way to the GPU.
    builder: Option<Box<NativeSceneBuilder>>,
    revision: u64,
    ms: f64,
}

#[derive(Default)]
pub(super) struct MovingView {
    shown: Option<ViewScene>,
    staged: Option<ViewScene>,
    next: Option<NextScene>,
    /// How long the scene that the view waits for has taken so far.
    pub(super) building_ms: f64,
}

impl MovingView {
    /// The scene on its way to the GPU, if it is one for a single view.
    pub(super) fn stage(&mut self, view: Option<ViewScene>) {
        self.staged = view;
    }

    /// That scene is there now.
    pub(super) fn publish(&mut self) {
        self.shown = self.staged.take();
    }

    /// The layout of the shown scene, if it is one for a single view.
    pub(super) fn shown_layout(&self) -> Option<&NativePreparedLayout> {
        self.shown.as_ref().map(|shown| &shown.layout)
    }

    /// Whether that scene can show this view for a moment.
    pub(super) fn serves(&self, view: &NativePreparedLayout) -> bool {
        let shown = self.shown.as_ref();
        shown.is_some_and(|shown| shown.stretch_for(view).is_some())
    }

    /// Whether the shown scene should serve for more than one view.
    pub(super) fn is_slow(&self) -> bool {
        self.shown
            .as_ref()
            .is_some_and(|shown| shown.ms > SLOW_SCENE_MS)
    }
}

/// Whether a scene of a view can go on for another one. A few cells may still be missing in it.
fn goes_on(shown: &NativePreparedLayout, view: &NativePreparedLayout) -> bool {
    native_full_scene_source_unchanged(shown, view)
        || native_all_are_places(view) && native_only_rows_added(shown, view)
}

impl ViewScene {
    pub(super) fn new(layout: NativePreparedLayout, metrics: RenderMetrics, ms: f64) -> Self {
        let geometry = native_geometry_layout(&layout, metrics);
        let ends = |(index, scale): (usize, &NativePreparedScale)| {
            let [start, end] = scale.domain;
            // There is nothing more to show beyond the first and the last sample.
            let samples = layout.series.iter().filter(|s| s.x_scale_index == index);
            let [first, last] = samples
                .filter(|series| series.length > 0)
                .flat_map(|series| [0, series.length - 1].map(|at| series.x_column.value_at(at)))
                .fold([f64::INFINITY, f64::NEG_INFINITY], |[first, last], x| {
                    [first.min(x), last.max(x)]
                });
            [
                if start <= first {
                    f64::NEG_INFINITY
                } else {
                    start
                },
                if end >= last { f64::INFINITY } else { end },
            ]
        };
        let reach = geometry.scales.iter().enumerate().map(ends).collect();
        Self { layout, reach, ms }
    }

    /// How much wider the scene has to become for a view, if it can show that for a moment.
    pub(super) fn stretch_for(&self, view: &NativePreparedLayout) -> Option<f64> {
        if !goes_on(&self.layout, view) {
            return None;
        }
        // Cells have nothing around their view, but the chart can go on without that for a moment.
        let has_edges = !native_all_are_places(view);
        let mut most: f64 = 1.0;
        let scales = self.layout.scales.iter().zip(&view.scales).zip(&self.reach);
        for ((made_for, seen), reach) in scales {
            let density = |scale: &NativePreparedScale| {
                let [start, end] = scale
                    .domain
                    .map(|value| native_scale_transform(scale.scale, value));
                (scale.range[1] - scale.range[0]) / (end - start)
            };
            let stretch = (density(seen) / density(made_for)).abs();
            most = most.max(stretch).max(stretch.recip());
            let is_inside = seen.domain[0] >= reach[0] && seen.domain[1] <= reach[1];
            if has_edges && made_for.dimension == "x" && !is_inside {
                return None;
            }
        }
        (most <= MOST_STRETCH).then_some(most)
    }

    /// Whether a view that moves on could soon need another scene.
    pub(super) fn is_near_edge(&self, view: &NativePreparedLayout) -> bool {
        view.scales.iter().zip(&self.reach).any(|(scale, reach)| {
            let margin = (scale.domain[1] - scale.domain[0]) * NEAR_EDGE;
            scale.dimension == "x"
                && (scale.domain[0] - margin < reach[0] || scale.domain[1] + margin > reach[1])
        })
    }
}

impl KvickChart {
    /// Shows a view that moves with the scene of the one before, if that will do for a moment.
    /// Returns what the preparation of a scene does.
    pub(super) fn move_shown_scene(
        &mut self,
        view: &NativePreparedLayout,
    ) -> Result<Option<u8>, JsValue> {
        self.prepare_next_view(view)?;
        let metrics = self.renderer.scene_metrics();
        let precise = |scene: &ViewScene| {
            let none = HashMap::new();
            native_axis_preview_precision_reusable(
                view,
                &scene.layout.scales,
                &none,
                metrics,
                self.renderer.native_scene_geometry_metrics(),
            )
        };
        let shown = self.moving.shown.as_ref();
        let serves = shown.is_some_and(|shown| shown.stretch_for(view).is_some() && precise(shown));
        let revision = self.native_scene_revision;
        let coming = self.moving.next.is_some() || self.late.is_uploading();
        if !serves || !self.renderer.reuse_native_scene(revision, coming) {
            self.drop_next_view();
            return Ok(None);
        }
        let exact = shown.is_some_and(|shown| native_scene_layout_unchanged(&shown.layout, view));
        self.detail.postpone(if exact {
            SceneDetail::Enough
        } else {
            SceneDetail::MissingForNow
        });
        self.native_scene_builder = None;
        self.native_scene_upload_basis = None;
        self.native_axis_domain_preview.get_or_insert_with(|| {
            view.scales
                .iter()
                .map(|scale| (scale.axis_id.clone(), scale.domain))
                .collect()
        });
        Ok(Some(if self.renderer.frame_ready() { 0 } else { 2 }))
    }

    pub(super) fn drop_next_view(&mut self) {
        if self.moving.next.take().is_some() {
            self.renderer.drop_scene_upload();
        }
    }

    /// Gets the scene for a view that moves on a bit closer, and shows it once it is ready.
    fn prepare_next_view(&mut self, view: &NativePreparedLayout) -> Result<(), JsValue> {
        if self.late.is_uploading() {
            return Ok(());
        }
        let metrics = self.renderer.scene_metrics();
        if self.moving.next.as_ref().is_some_and(|next| {
            !goes_on(&next.layout, view)
                || next
                    .builder
                    .as_ref()
                    .is_some_and(|builder| builder.metrics != metrics)
        }) {
            self.drop_next_view();
        }
        let Some(shown) = &self.moving.shown else {
            return Ok(());
        };
        let ms = (shown.ms / FRAMES).clamp(STEP_MS[0], STEP_MS[1]);
        if self.moving.next.is_none() {
            // If the shown scene cannot serve, the view waits for its own. A pan shows the same
            // columns of pixels, except for a part of a pixel.
            let has_all_rows = native_full_scene_source_unchanged(&shown.layout, view);
            if shown.stretch_for(view).is_none_or(|stretch| {
                has_all_rows && stretch < 1.0 + 1e-9 && !shown.is_near_edge(view)
            }) {
                return Ok(());
            }
            self.moving.next = Some(NextScene {
                layout: view.clone(),
                builder: Some(Box::new(NativeSceneBuilder::for_viewport(view, metrics))),
                revision: self.native_scene_revision,
                ms: 0.0,
            });
        }
        let Some(next) = self.moving.next.as_mut() else {
            return Ok(());
        };
        let start = now_ms();
        if let Some(builder) = next.builder.as_mut() {
            loop {
                let done = builder
                    .step(&next.layout, &self.data_store)
                    .map_err(js_error)?;
                if done {
                    break;
                }
                if elapsed_ms(start) > ms {
                    next.ms += elapsed_ms(start);
                    return Ok(());
                }
            }
            next.ms += elapsed_ms(start);
            let mut builder = next.builder.take().expect("a builder");
            builder.scene.set_emphasis(self.emphasis.as_ref());
            self.renderer
                .stage_native_scene(next.revision, builder.metrics, builder.scene, false)
                .map_err(js_error)?;
        }
        let revision = next.revision;
        loop {
            match self.renderer.upload_native_scene_step(revision) {
                Some(0) => {
                    let NextScene { layout, ms, .. } = self.moving.next.take().expect("a scene");
                    let basis = Some(layout.scales.clone());
                    self.detail.staged = native_waits_for_rest(&layout).then(|| layout.clone());
                    self.moving.stage(Some(ViewScene::new(layout, metrics, ms)));
                    self.publish_scene(basis, None);
                    return Ok(());
                }
                Some(1) if elapsed_ms(start) <= ms => {}
                Some(_) => return Ok(()),
                None => {
                    self.moving.next = None;
                    return Ok(());
                }
            }
        }
    }
}
