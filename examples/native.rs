//! `cargo run --features native-window --example native -- --smoke`
//! Entire chart, export and OS window are Rust; no Python or browser required.
use kvickchart::native::{NativeChart, run_window};
fn main() -> Result<(), String> {
    let definition = r#"{"axes":[{"id":"time","dimension":"x","label":"Time"},{"id":"signal","dimension":"y","label":"Signal"}],"panes":[{"id":"main","xAxes":["time"],"yAxes":["signal"]}],"series":[{"id":"signal","label":"Measured","type":"line","x":"x","y":"y","xAxis":"time","yAxis":"signal","pane":"main"}]}"#;
    let x: Vec<_> = (0..10_000).map(|i| i as f64 * 0.01).collect();
    let y = x.iter().map(|t| t.sin() + 0.1 * (t * 13.0).sin()).collect();
    let mut chart = NativeChart::from_columns(
        definition,
        vec![("x".into(), x), ("y".into(), y)],
        "KvickChart — Rust native",
        1000,
        600,
    )?;
    let args: Vec<_> = std::env::args().collect();
    if args.iter().any(|a| a == "--export") {
        std::fs::write("kvickchart-native.png", chart.frame()?.png(1.0)?)
            .map_err(|e| e.to_string())?;
        return Ok(());
    }
    run_window(chart, args.iter().any(|a| a == "--smoke").then_some(3))
}
