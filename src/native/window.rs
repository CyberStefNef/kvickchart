//! Native OS window. No browser, webview or JavaScript runtime.
use super::*;
use minifb::{Key, KeyRepeat, MouseButton, MouseMode, Window, WindowOptions};

pub fn run_window(mut chart: NativeChart, smoke_frames: Option<usize>) -> Result<()> {
    let base = if chart.title.is_empty() {
        "KvickChart".to_owned()
    } else {
        chart.title.clone()
    };
    let help =
        "Wheel: zoom | Drag: pan | Home: reset | 1–9: toggle series | S: save PNG | Esc: close";
    let mut window = Window::new(
        &format!("{base} — {help}"),
        chart.width as usize,
        chart.height as usize,
        WindowOptions {
            resize: true,
            ..WindowOptions::default()
        },
    )
    .map_err(|e| e.to_string())?;
    window.set_target_fps(60);
    let mut buffer = Vec::new();
    let mut dirty = true;
    let mut previous = None;
    let mut frames = 0;
    let mut mouse_was_down = false;
    let mut legend_click = false;
    while window.is_open() && !window.is_key_down(Key::Escape) {
        let (width, height) = window.get_size();
        if width as u32 != chart.width || height as u32 != chart.height {
            chart.width = width as u32;
            chart.height = height as u32;
            dirty = true;
        }
        if window.is_key_pressed(Key::Home, KeyRepeat::No)
            || window.is_key_pressed(Key::R, KeyRepeat::No)
        {
            chart.reset();
            dirty = true;
        }
        for (i, key) in [
            Key::Key1,
            Key::Key2,
            Key::Key3,
            Key::Key4,
            Key::Key5,
            Key::Key6,
            Key::Key7,
            Key::Key8,
            Key::Key9,
        ]
        .iter()
        .enumerate()
        {
            if window.is_key_pressed(*key, KeyRepeat::No) {
                if let Some((id, _, _)) = chart.series().get(i) {
                    chart.toggle(id);
                    dirty = true;
                }
            }
        }
        if let Some((x, y)) = window.get_mouse_pos(MouseMode::Clamp) {
            if let Some((_, wheel)) = window.get_scroll_wheel() {
                chart.zoom(x as f64, y as f64, (-f64::from(wheel) * 0.15).exp())?;
                dirty = true;
            }
            let mouse_down = window.get_mouse_down(MouseButton::Left);
            if mouse_down && !mouse_was_down {
                legend_click = false;
                if let Some(id) = chart.legend_hit(x as f64, y as f64) {
                    chart.toggle(&id);
                    dirty = true;
                    legend_click = true;
                }
            }
            mouse_was_down = mouse_down;
            if mouse_down && !legend_click {
                if let Some((px, py)) = previous {
                    chart.pan_at(
                        f64::from(x),
                        f64::from(y),
                        f64::from(x - px),
                        f64::from(y - py),
                    );
                    dirty = true;
                }
                previous = Some((x, y));
            } else {
                previous = None;
            }
            if !dirty {
                if let Some(layout) = &chart.layout {
                    let pick = crate::native_picking::native_pick(
                        layout,
                        &chart.store,
                        x as f64,
                        y as f64,
                        NativePickOptions {
                            mode: "auto".into(),
                            scope: crate::native_picking::default_native_pick_scope(),
                            tolerance_px: Some(12.0),
                        },
                    );
                    if pick.active {
                        let labels: Vec<_> = pick
                            .items
                            .iter()
                            .take(6)
                            .map(|p| format!("{}: x={:.3}, y={:.3}", p.series_id, p.x, p.y))
                            .collect();
                        window.set_title(&format!("{base} — {}", labels.join(" | ")));
                    } else {
                        window.set_title(&format!("{base} — {help}"));
                    }
                }
            }
        }
        if window.is_key_pressed(Key::S, KeyRepeat::No) {
            let frame = chart.frame()?;
            std::fs::write("kvickchart.png", frame.png(1.0)?).map_err(|e| e.to_string())?;
        }
        if dirty {
            // One authoritative presentation for window pixels, PNG and SVG.
            match chart.frame().and_then(|frame| frame.rasterize(1.0)) {
                Ok(pixels) => {
                    buffer = pixels
                        .pixels()
                        .iter()
                        .map(|p| {
                            let c = p.demultiply();
                            u32::from(c.red()) << 16
                                | u32::from(c.green()) << 8
                                | u32::from(c.blue())
                        })
                        .collect();
                    dirty = false;
                }
                Err(error) => {
                    window.set_title(&format!("{base} — {error}"));
                    buffer.resize(width * height, 0xffffff);
                }
            }
        }
        window
            .update_with_buffer(&buffer, width, height)
            .map_err(|e| e.to_string())?;
        frames += 1;
        if smoke_frames.is_some_and(|n| frames >= n) {
            break;
        }
    }
    Ok(())
}
