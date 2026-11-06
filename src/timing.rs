#[cfg(target_arch = "wasm32")]
#[wasm_bindgen::prelude::wasm_bindgen]
extern "C" {
    #[wasm_bindgen(js_namespace = performance, js_name = now)]
    fn performance_now() -> f64;
}

#[cfg(target_arch = "wasm32")]
pub(crate) fn now_ms() -> f64 {
    performance_now()
}

#[cfg(not(target_arch = "wasm32"))]
pub(crate) fn now_ms() -> f64 {
    static START: std::sync::OnceLock<std::time::Instant> = std::sync::OnceLock::new();
    START
        .get_or_init(std::time::Instant::now)
        .elapsed()
        .as_secs_f64()
        * 1000.0
}

pub(crate) fn elapsed_ms(start_ms: f64) -> f64 {
    now_ms() - start_ms
}

#[cfg(target_arch = "wasm32")]
#[wasm_bindgen::prelude::wasm_bindgen]
extern "C" {
    #[wasm_bindgen(js_namespace = performance, js_name = mark)]
    fn performance_mark(name: &str);
    #[wasm_bindgen(js_namespace = performance, js_name = clearMarks)]
    fn performance_clear_marks(name: &str);
}

pub(crate) fn mark_frame(name: &str) {
    #[cfg(target_arch = "wasm32")]
    {
        performance_mark(name);
        // Chrome traces retain the event; the page's timeline does not grow.
        performance_clear_marks(name);
    }
    #[cfg(not(target_arch = "wasm32"))]
    let _ = name;
}
