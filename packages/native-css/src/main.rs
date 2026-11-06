use kvickchart_native_css::{CssChart, render_html};
fn main() {
    if let Err(e) = run() {
        eprintln!("CSS experiment: {e}");
        std::process::exit(1)
    }
}
fn run() -> Result<(), String> {
    let args: Vec<_> = std::env::args().collect();
    if args
        .get(1)
        .is_none_or(|s| s != "--chart" && s != "--window")
    {
        let html = std::fs::read_to_string(
            args.get(1)
                .ok_or("Usage: [--chart|--window] METADATA DATA OUTPUT CSS")?,
        )
        .map_err(|e| e.to_string())?;
        let (png, metrics) = render_html(&html, 1000, 600)?;
        std::fs::write(&args[2], png).map_err(|e| e.to_string())?;
        println!("{metrics}");
        return Ok(());
    }
    let meta = std::fs::read_to_string(&args[2]).map_err(|e| e.to_string())?;
    let data = std::fs::read(&args[3]).map_err(|e| e.to_string())?;
    let css = std::fs::read_to_string(&args[5]).map_err(|e| e.to_string())?;
    let mut chart = CssChart::new(&meta, &data, &css, 1000, 600)?;
    if args[1] == "--chart" {
        std::fs::write(&args[4], chart.png()?).map_err(|e| e.to_string())?;
        println!("{}", chart.last_metrics);
        return Ok(());
    }
    kvickchart_native_css::run_window(chart, args.iter().any(|s| s == "--smoke"))
}
