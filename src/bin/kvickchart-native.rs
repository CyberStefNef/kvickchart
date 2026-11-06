use kvickchart::native::{NativeChart, run_window};
fn main() {
    if let Err(error) = run() {
        eprintln!("KvickChart: {error}");
        std::process::exit(1)
    }
}
fn run() -> Result<(), String> {
    let args: Vec<_> = std::env::args().collect();
    if args.len() < 3 {
        return Err("Usage: kvickchart-native METADATA.json DATA.bin [--smoke]".into());
    }
    let metadata = std::fs::read_to_string(&args[1]).map_err(|e| e.to_string())?;
    let data = std::fs::read(&args[2]).map_err(|e| e.to_string())?;
    let chart = NativeChart::from_snapshot(&metadata, &data, 1000, 600)?;
    run_window(chart, args.iter().any(|a| a == "--smoke").then_some(3))
}
