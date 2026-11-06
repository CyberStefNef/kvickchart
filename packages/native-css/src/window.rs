use super::*;
/// Run native layout, paint and interaction handling without a JavaScript runtime.
pub fn run_window(mut chart: CssChart, smoke: bool) -> Result<()> {
    use minifb::{Key, KeyRepeat, MouseButton, MouseMode, Window, WindowOptions};
    let base = chart.metadata["title"]
        .as_str()
        .filter(|s| !s.is_empty())
        .unwrap_or("Kvickchart")
        .to_owned();
    let help =
        "Wheel: zoom | Drag: pan | Home/R: reset | 1–9: toggle series | S: save PNG | Esc: close";
    let mut window = Window::new(
        &format!("{base} — {help}"),
        chart.width as usize,
        chart.height as usize,
        WindowOptions {
            resize: true,
            ..Default::default()
        },
    )
    .map_err(|e| e.to_string())?;
    window.set_target_fps(60);
    let mut pixels = Vec::new();
    let mut dirty = true;
    let mut down = false;
    let mut previous = None;
    let mut frames = 0;
    while window.is_open() && !window.is_key_down(Key::Escape) {
        let (w, h) = window.get_size();
        if w as u32 != chart.width || h as u32 != chart.height {
            chart.width = w as u32;
            chart.height = h as u32;
            dirty = true
        }
        if window.is_key_pressed(Key::Home, KeyRepeat::No)
            || window.is_key_pressed(Key::R, KeyRepeat::No)
        {
            chart.reset();
            dirty = true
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
                chart.toggle(i);
                dirty = true;
            }
        }
        if let Some((x, y)) = window.get_mouse_pos(MouseMode::Clamp) {
            if let Some((_, dy)) = window.get_scroll_wheel() {
                chart.zoom(x as f64, y as f64, (-dy as f64 * 0.15).exp())?;
                dirty = true
            }
            let now = window.get_mouse_down(MouseButton::Left);
            if now && !down {
                if let Some(index) = chart.legend_hit(x as f64, y as f64) {
                    chart.toggle(index);
                    dirty = true
                } else {
                    previous = Some((x, y));
                }
            } else if now {
                if let Some((px, py)) = previous {
                    chart.pan(x as f64, y as f64, (x - px) as f64, (y - py) as f64);
                    previous = Some((x, y));
                    dirty = true
                }
            } else {
                previous = None
            }
            down = now;
            if !dirty {
                if let (Some(plot), Some(native)) = (chart.plot, chart.native.as_ref()) {
                    let values = native.hover(x as f64 - plot.x, y as f64 - plot.y);
                    let status = values
                        .iter()
                        .map(|(id, x, y)| format!("{id}: x={x:.3}, y={y:.3}"))
                        .collect::<Vec<_>>()
                        .join(" | ");
                    window.set_title(&format!(
                        "{base} — {}",
                        if status.is_empty() { help } else { &status }
                    ));
                }
            }
        }
        if window.is_key_pressed(Key::S, KeyRepeat::No) {
            std::fs::write("kvickchart.png", chart.png()?).map_err(|e| e.to_string())?;
        }
        if dirty {
            let rgba = chart.pixels()?;
            pixels = rgba
                .chunks_exact(4)
                .map(|p| (p[0] as u32) << 16 | (p[1] as u32) << 8 | p[2] as u32)
                .collect();
            dirty = false
        }
        window
            .update_with_buffer(&pixels, w, h)
            .map_err(|e| e.to_string())?;
        frames += 1;
        if smoke && frames >= 3 {
            break;
        }
    }
    Ok(())
}
