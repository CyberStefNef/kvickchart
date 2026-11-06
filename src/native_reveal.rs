use super::*;

#[derive(Clone, Debug, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct NativeRevealOptions {
    #[serde(default)]
    pub mode: RevealMode,
    #[serde(default)]
    pub axis_id: Option<String>,
    #[serde(default)]
    pub duration: RevealDuration,
    #[serde(default)]
    pub complete: bool,
    #[serde(default)]
    pub easing: Option<RevealEasing>,
    // Stamped by the bridge when input arrives, before scene preparation.
    #[serde(default)]
    pub arrival_time: Option<f64>,
}

#[derive(Clone, Copy, Debug, Default, serde::Deserialize)]
#[serde(rename_all = "kebab-case")]
pub(crate) enum RevealMode {
    Initial,
    #[default]
    Append,
    InitialAndAppend,
}

#[derive(Clone, Copy, Debug, serde::Deserialize)]
#[serde(untagged)]
pub(crate) enum RevealDuration {
    Fixed(f64),
    Adaptive(AdaptiveDuration),
}
impl Default for RevealDuration {
    fn default() -> Self {
        Self::Fixed(220.0)
    }
}
#[derive(Clone, Copy, Debug, serde::Deserialize)]
#[serde(rename_all = "lowercase")]
pub(crate) enum AdaptiveDuration {
    Adaptive,
}

#[derive(Clone, Copy, Debug, serde::Deserialize)]
#[serde(rename_all = "kebab-case")]
pub(crate) enum RevealEasing {
    Linear,
    EaseOut,
    EaseInOut,
}
impl RevealEasing {
    fn apply(self, progress: f64) -> f64 {
        match self {
            Self::Linear => progress,
            Self::EaseOut => 1.0 - (1.0 - progress).powi(3),
            Self::EaseInOut if progress < 0.5 => 4.0 * progress.powi(3),
            Self::EaseInOut => 1.0 - (-2.0 * progress + 2.0).powi(3) * 0.5,
        }
    }
}

#[derive(Clone, Debug, PartialEq)]
struct PaneView {
    id: String,
    axis: String,
    domain: [f64; 2],
    rect: [f64; 4],
    scale: NativeScaleSpec,
}

#[derive(Clone, Debug)]
pub(crate) struct RevealSnapshot {
    panes: Vec<PaneView>,
    ends: Vec<f64>,
    series: Vec<(String, String, String)>,
}

/// Inspect prepared column metadata and one terminal x value per visible series.
/// No iteration over observations, materialization, or duplicated chart data.
pub(crate) fn snapshot(
    layout: &NativePreparedLayout,
    options: Option<&NativeRevealOptions>,
) -> Option<RevealSnapshot> {
    let options = options?;
    let mut panes = Vec::with_capacity(layout.panes.len());
    let mut ends = Vec::with_capacity(layout.panes.len());
    let mut series = Vec::with_capacity(layout.series.len());
    for pane in &layout.panes {
        let scale = layout.scales.iter().find(|s| {
            s.pane_id == pane.pane_id
                && s.dimension == "x"
                && options.axis_id.as_ref().is_none_or(|id| *id == s.axis_id)
        })?;
        if scale.scale.reverse || scale.domain[1] <= scale.domain[0] {
            return None;
        }
        let mut end = f64::INFINITY;
        let mut found = false;
        for s in layout.series.iter().filter(|s| s.pane_id == pane.pane_id) {
            if s.x_axis_id != scale.axis_id
                || matches!(
                    s.mark,
                    MarkKind::Pie | MarkKind::Radar | MarkKind::Radial | MarkKind::PolarBar
                )
            {
                return None;
            }
            if s.length == 0 || s.bounds.is_none() {
                continue;
            }
            if !matches!(options.mode, RevealMode::Initial) && s.x_direction != Some(1) {
                return None;
            }
            let last = s.x_column.value_at(s.length - 1);
            if !last.is_finite() {
                return None;
            }
            end = end.min(native_axis_tick_position(last, scale).x);
            found = true;
            series.push((
                s.series_id.clone(),
                s.x_field_id.clone(),
                s.y_field_id.clone(),
            ));
        }
        if !found {
            return None;
        }
        let [left, _, width, _] = pane.rect;
        ends.push(if matches!(options.mode, RevealMode::Initial) {
            left + width
        } else {
            end.clamp(left, left + width)
        });
        panes.push(PaneView {
            id: pane.pane_id.clone(),
            axis: scale.axis_id.clone(),
            domain: scale.domain,
            rect: pane.rect,
            scale: scale.scale,
        });
    }
    (!panes.is_empty()).then_some(RevealSnapshot {
        panes,
        ends,
        series,
    })
}

struct Tween {
    from: Vec<f64>,
    to: Vec<f64>,
    start: f64,
    duration: f64,
    easing: RevealEasing,
    presented_at: Option<f64>,
    velocity: Option<Vec<f64>>,
}
impl Tween {
    fn progress(&self, now: f64) -> f64 {
        ((now - self.start) / self.duration).clamp(0.0, 1.0)
    }
    fn position(&self, pane: usize, now: f64) -> f64 {
        if let Some(velocity) = &self.velocity {
            let p = self.progress(now);
            let distance = self.to[pane] - self.from[pane];
            return self.from[pane]
                + distance * (3.0 * p * p - 2.0 * p * p * p)
                + velocity[pane] * self.duration * (p * p * p - 2.0 * p * p + p);
        }
        let p = self.easing.apply(self.progress(now));
        self.from[pane] + (self.to[pane] - self.from[pane]) * p
    }
    fn velocity(&self, pane: usize, now: f64) -> f64 {
        let p = self.progress(now);
        let distance = self.to[pane] - self.from[pane];
        if let Some(velocity) = &self.velocity {
            return distance * (6.0 * p - 6.0 * p * p) / self.duration
                + velocity[pane] * (3.0 * p * p - 4.0 * p + 1.0);
        }
        let derivative = match self.easing {
            RevealEasing::Linear => 1.0,
            RevealEasing::EaseOut => 3.0 * (1.0 - p).powi(2),
            RevealEasing::EaseInOut if p < 0.5 => 12.0 * p * p,
            RevealEasing::EaseInOut => 12.0 * (1.0 - p).powi(2),
        };
        if p >= 1.0 {
            0.0
        } else {
            distance * derivative / self.duration
        }
    }
}

#[derive(Default)]
pub(crate) struct RevealMotion {
    previous: Option<RevealSnapshot>,
    pending: Option<(Option<RevealSnapshot>, Option<NativeRevealOptions>)>,
    tween: Option<Tween>,
    last_arrival: Option<f64>,
    cadence: f64,
}
impl RevealMotion {
    pub(crate) fn queue(
        &mut self,
        snapshot: Option<RevealSnapshot>,
        options: Option<NativeRevealOptions>,
    ) {
        self.pending = Some((snapshot, options));
    }
    pub(crate) fn begin(&mut self, now: f64) {
        let Some((snapshot, options)) = self.pending.take() else {
            return;
        };
        let Some(next) = snapshot else {
            self.reset();
            return;
        };
        let Some(options) = options else {
            self.reset();
            return;
        };
        let same_view = self
            .previous
            .as_ref()
            .is_some_and(|old| old.panes == next.panes && old.series == next.series);
        let initial = !same_view
            && matches!(
                options.mode,
                RevealMode::Initial | RevealMode::InitialAndAppend
            );
        let append = same_view
            && !matches!(options.mode, RevealMode::Initial)
            && self
                .previous
                .as_ref()
                .unwrap()
                .ends
                .iter()
                .zip(&next.ends)
                .all(|(a, b)| b >= a)
            && self.previous.as_ref().unwrap().ends != next.ends;
        // An identical submission must not restart or consume a pending reveal.
        if same_view && self.previous.as_ref().unwrap().ends == next.ends && !options.complete {
            return;
        }
        let from = if initial {
            next.panes.iter().map(|pane| pane.rect[0]).collect()
        } else if same_view {
            next.ends
                .iter()
                .enumerate()
                .map(|(pane, _)| {
                    self.tween
                        .as_ref()
                        .map_or(self.previous.as_ref().unwrap().ends[pane], |t| {
                            t.position(pane, t.presented_at.unwrap_or(now))
                        })
                })
                .collect()
        } else {
            next.ends.clone()
        };
        let adaptive = matches!(options.duration, RevealDuration::Adaptive(_));
        let arrival = options
            .arrival_time
            .filter(|t| t.is_finite())
            .unwrap_or(now);
        if !same_view {
            self.cadence = 220.0;
            self.last_arrival = None;
        }
        if adaptive && let Some(last) = self.last_arrival {
            let interval = arrival - last;
            if interval >= 120.0_f64.max(self.cadence * 0.5) {
                self.cadence = interval;
            }
        }
        self.last_arrival = Some(arrival);
        let duration = match options.duration {
            RevealDuration::Adaptive(_) => (self.cadence * 1.1).clamp(220.0, 2000.0),
            RevealDuration::Fixed(ms) if ms.is_finite() => ms.clamp(0.0, 1000.0),
            _ => 0.0,
        };
        self.tween = if !options.complete
            && (initial || append)
            && duration > 0.0
            && from.iter().zip(&next.ends).any(|(a, b)| b - a > 0.5)
        {
            let velocity = (adaptive && options.easing.is_none()).then(|| {
                from.iter()
                    .zip(&next.ends)
                    .enumerate()
                    .map(|(pane, (from, to))| {
                        let previous = if initial {
                            0.0
                        } else {
                            self.tween
                                .as_ref()
                                .map_or(0.0, |t| t.velocity(pane, t.presented_at.unwrap_or(now)))
                        };
                        // Monotone cubic interpolation keeps the visible speed at
                        // retarget and settles at the available edge without overshoot.
                        previous.clamp(0.0, 3.0 * (to - from) / duration)
                    })
                    .collect()
            });
            Some(Tween {
                from,
                to: next.ends.clone(),
                start: now,
                duration,
                easing: options.easing.unwrap_or(if adaptive {
                    RevealEasing::Linear
                } else {
                    RevealEasing::EaseOut
                }),
                presented_at: None,
                velocity,
            })
        } else {
            None
        };
        self.previous = Some(next);
    }
    pub(crate) fn active(&self) -> bool {
        self.tween.is_some()
    }
    pub(crate) fn finish(&mut self) {
        self.tween = None;
    }
    pub(crate) fn interrupt(&mut self) {
        self.finish();
        if let Some((_, Some(options))) = self.pending.as_mut() {
            options.complete = true;
        }
    }
    pub(crate) fn reset(&mut self) {
        *self = Self::default();
    }
    pub(crate) fn progress(&self, now: f64) -> Option<f32> {
        self.tween.as_ref().map(|t| t.progress(now) as f32)
    }
    pub(crate) fn clip(&self, pane: usize, scissor: [u32; 4], dpr: f32, now: f64) -> [u32; 4] {
        let Some(tween) = &self.tween else {
            return scissor;
        };
        if pane >= tween.from.len() || tween.progress(now) >= 1.0 {
            return scissor;
        }
        let end = (tween.position(pane, now) * f64::from(dpr)).ceil();
        let width = (end - f64::from(scissor[0])).clamp(0.0, f64::from(scissor[2])) as u32;
        [scissor[0], scissor[1], width, scissor[3]]
    }
    pub(crate) fn presented(&mut self, now: f64) {
        if let Some(tween) = self.tween.as_mut() {
            tween.presented_at = Some(now);
        }
        if self.tween.as_ref().is_some_and(|t| t.progress(now) >= 1.0) {
            self.finish();
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn snap(end: f64) -> RevealSnapshot {
        RevealSnapshot {
            panes: vec![PaneView {
                id: "main".into(),
                axis: "time".into(),
                domain: [0.0, 100.0],
                rect: [20.0, 10.0, 100.0, 50.0],
                scale: NativeScaleSpec::default(),
            }],
            ends: vec![end],
            series: vec![],
        }
    }
    fn options(adaptive: bool) -> NativeRevealOptions {
        NativeRevealOptions {
            mode: RevealMode::InitialAndAppend,
            axis_id: None,
            complete: false,
            duration: if adaptive {
                RevealDuration::Adaptive(AdaptiveDuration::Adaptive)
            } else {
                RevealDuration::Fixed(200.0)
            },
            easing: Some(RevealEasing::Linear),
            arrival_time: None,
        }
    }
    #[test]
    fn retarget_keeps_the_current_visible_edge_and_one_bounded_tween() {
        let mut motion = RevealMotion::default();
        motion.queue(Some(snap(60.0)), Some(options(false)));
        motion.begin(0.0);
        assert_eq!(
            motion.clip(0, [20, 10, 100, 50], 1.0, 100.0),
            [20, 10, 20, 50]
        );
        motion.queue(Some(snap(100.0)), Some(options(false)));
        motion.begin(100.0);
        assert_eq!(
            motion.clip(0, [20, 10, 100, 50], 1.0, 100.0),
            [20, 10, 20, 50]
        );
        assert_eq!(
            motion.clip(0, [20, 10, 100, 50], 1.0, 200.0),
            [20, 10, 50, 50]
        );
        motion.presented(300.0);
        assert!(!motion.active());
        assert_eq!(
            motion.clip(0, [20, 10, 100, 50], 1.0, 300.0),
            [20, 10, 100, 50]
        );
    }
    #[test]
    fn adaptive_cadence_spans_pauses_ignores_bursts_and_never_exceeds_two_seconds() {
        let mut motion = RevealMotion::default();
        motion.queue(Some(snap(40.0)), Some(options(true)));
        motion.begin(0.0);
        motion.queue(Some(snap(60.0)), Some(options(true)));
        motion.begin(600.0);
        assert_eq!(motion.tween.as_ref().unwrap().duration, 660.0);
        motion.queue(Some(snap(80.0)), Some(options(true)));
        motion.begin(620.0);
        assert_eq!(motion.tween.as_ref().unwrap().duration, 660.0);
        motion.queue(Some(snap(100.0)), Some(options(true)));
        motion.begin(9000.0);
        assert_eq!(motion.tween.as_ref().unwrap().duration, 2000.0);
    }
    #[test]
    fn retarget_after_busy_upload_continues_from_last_presented_position() {
        let mut motion = RevealMotion::default();
        motion.queue(Some(snap(60.0)), Some(options(false)));
        motion.begin(0.0);
        motion.presented(100.0);
        let visible = motion.clip(0, [20, 10, 100, 50], 1.0, 100.0);
        // The GPU may be busy uploading the next batch beyond the old deadline.
        motion.queue(Some(snap(100.0)), Some(options(false)));
        motion.begin(400.0);
        assert_eq!(motion.clip(0, [20, 10, 100, 50], 1.0, 400.0), visible);
        assert_eq!(
            motion.clip(0, [20, 10, 100, 50], 1.0, 500.0),
            [20, 10, 50, 50]
        );
    }
    #[test]
    fn interrupt_also_finishes_a_batch_still_being_prepared() {
        let mut motion = RevealMotion::default();
        motion.queue(Some(snap(60.0)), Some(options(false)));
        motion.begin(0.0);
        motion.queue(Some(snap(100.0)), Some(options(false)));
        motion.interrupt();
        motion.begin(100.0);
        assert!(!motion.active());
        assert_eq!(
            motion.clip(0, [20, 10, 100, 50], 1.0, 100.0),
            [20, 10, 100, 50]
        );
    }
    #[test]
    fn completion_unchanged_input_and_interruption_do_not_replay() {
        let mut motion = RevealMotion::default();
        motion.queue(Some(snap(60.0)), Some(options(false)));
        motion.begin(0.0);
        motion.queue(Some(snap(60.0)), Some(options(false)));
        motion.begin(50.0);
        assert_eq!(motion.tween.as_ref().unwrap().start, 0.0);
        let mut complete = options(false);
        complete.complete = true;
        motion.queue(Some(snap(60.0)), Some(complete));
        motion.begin(70.0);
        assert!(!motion.active());
        motion.queue(Some(snap(100.0)), Some(options(false)));
        motion.begin(80.0);
        assert!(motion.active());
        motion.finish();
        assert!(!motion.active());
    }

    #[test]
    fn cadence_uses_arrival_times_instead_of_preparation_delays() {
        let mut motion = RevealMotion::default();
        let mut first = options(true);
        first.arrival_time = Some(100.0);
        motion.queue(Some(snap(40.0)), Some(first));
        motion.begin(1000.0);
        let mut next = options(true);
        next.arrival_time = Some(700.0);
        motion.queue(Some(snap(80.0)), Some(next));
        motion.begin(3000.0);
        assert_eq!(motion.tween.as_ref().unwrap().duration, 660.0);
    }

    #[test]
    fn adaptive_retarget_preserves_visible_position_and_velocity() {
        let mut motion = RevealMotion::default();
        let mut smooth = options(true);
        smooth.easing = None;
        motion.queue(Some(snap(60.0)), Some(smooth.clone()));
        motion.begin(0.0);
        motion.presented(100.0);
        let old = motion.tween.as_ref().unwrap();
        let position = old.position(0, 100.0);
        let velocity = old.velocity(0, 100.0);
        motion.queue(Some(snap(100.0)), Some(smooth));
        motion.begin(100.0);
        let next = motion.tween.as_ref().unwrap();
        assert!((position - next.position(0, 100.0)).abs() < 1e-9);
        assert!((velocity - next.velocity(0, 100.0)).abs() < 1e-9);
        for offset in 0..=242 {
            let p = next.position(0, 100.0 + f64::from(offset));
            assert!(p >= position && p <= 100.0 + 1e-9);
        }
        assert!(next.velocity(0, 342.0).abs() < 1e-9);
    }
}
