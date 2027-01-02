use super::*;
const MARKS: [&str; 13] = [
    "line",
    "scatter",
    "bar",
    "area",
    "interval",
    "heatmap",
    "pie",
    "radar",
    "radial",
    "candlestick",
    "ohlc",
    "boxplot",
    "errorbar",
];
fn fixture(kind: &str) -> (String, Vec<u8>) {
    let columns = vec![
        ("x", vec![0.0, 1.0, 2.0, 3.0]),
        ("y", vec![1.0, 2.0, 1.5, 3.0]),
        ("x2", vec![0.5, 1.5, 2.5, 3.5]),
        ("value", vec![1.0, 3.0, 2.0, 4.0]),
        ("open", vec![1.2, 1.8, 1.6, 2.9]),
        ("low", vec![0.5, 1.0, 0.7, 1.0]),
        ("high", vec![2.0, 3.0, 2.5, 4.0]),
        ("q1", vec![0.8, 1.5, 1.0, 2.0]),
        ("q3", vec![1.5, 2.5, 2.0, 3.5]),
    ];
    let mut bytes = Vec::new();
    let mut descriptors = Vec::new();
    for (name, values) in columns {
        let offset = bytes.len();
        for v in values {
            bytes.extend_from_slice(&f64::to_le_bytes(v))
        }
        descriptors
            .push(json!({"name":name,"kind":"numeric","length":4,"offset":offset,"byteLength":32}));
    }
    let mut definition = json!({"axes":[{"id":"x","dimension":"x","label":"Time & <x>"},{"id":"y","dimension":"y","label":"Value"}],"panes":[{"id":"main","xAxes":["x"],"yAxes":["y"]}],"series":[{"id":"s","type":kind,"x":"x","y":"y","xAxis":"x","yAxis":"y","pane":"main","x2":"x2","value":"value","open":"open","low":"low","high":"high","q1":"q1","q3":"q3","cellWidth":0.8,"cellHeight":0.8}]});
    if ["radar", "radial"].contains(&kind) {
        definition["axes"][0]["type"] = json!("category");
        definition["axes"][0]["categories"] = json!(["A", "B", "C", "D"]);
    }
    (json!({"version":2,"definition":definition,"columns":descriptors,"title":"Native <chart>","layout":{"legend":true,"fontSize":14}}).to_string(),bytes)
}
#[test]
fn all_thirteen_marks_produce_complete_native_images() {
    for kind in MARKS {
        let (metadata, bytes) = fixture(kind);
        let mut chart = NativeChart::from_snapshot(&metadata, &bytes, 800, 440).unwrap();
        let frame = chart.frame().unwrap_or_else(|e| panic!("{kind}: {e}"));
        assert!(frame.svg.contains("Native &lt;chart&gt;"));
        let round = ["pie", "radar", "radial"].contains(&kind);
        assert_eq!(!round, frame.svg.contains("Time &amp; &lt;x&gt;"), "{kind}");
        let raster = frame.rasterize(1.0).unwrap();
        let colored = raster
            .pixels()
            .iter()
            .filter(|p| p.red() != p.green() && p.alpha() > 0)
            .count();
        // Filled marks cover much more than their outlines would.
        let least = match kind {
            "area" | "bar" | "interval" | "heatmap" | "pie" | "radar" | "radial" => 2000,
            _ => 10,
        };
        assert!(
            colored > least,
            "{kind} must contain colored mark geometry, not only labels/grid: {colored}"
        );
        let png = frame.png(1.0).unwrap();
        assert_eq!(&png[..8], b"\x89PNG\r\n\x1a\n");
    }
}

#[test]
fn areas_bars_and_cells_keep_their_shape_in_exports() {
    let shapes = |kind: &str, change: &dyn Fn(&mut serde_json::Value)| {
        let (metadata, bytes) = fixture(kind);
        let mut metadata: serde_json::Value = serde_json::from_str(&metadata).unwrap();
        change(&mut metadata["definition"]);
        let mut chart =
            NativeChart::from_snapshot(&metadata.to_string(), &bytes, 800, 440).unwrap();
        let svg = chart.frame().unwrap().svg;
        let view = chart.presentation().unwrap();
        let shapes: Vec<_> = view
            .panes
            .into_iter()
            .flat_map(|pane| pane.shapes)
            .collect();
        (shapes, svg)
    };
    // All of an area that fades is one outline, which has no seams.
    let (area, svg) = shapes("area", &|chart| {
        chart["series"][0]["fill"] = json!({"opacity": 0.2, "gradient": [1, 0.2]});
    });
    let fades: Vec<_> = area
        .iter()
        .filter_map(|shape| match shape {
            PresentationShape::Fade { stops, .. } => Some(stops),
            _ => None,
        })
        .collect();
    assert_eq!(fades.len(), 1);
    assert_eq!(
        [fades[0][0][1], (fades[0][1][1] * 10.0).round()],
        [1.0, 2.0]
    );
    assert!(svg.contains("<linearGradient"));
    let (_, svg) = shapes("area", &|_| {});
    assert!(!svg.contains("<linearGradient"));
    let curved = |shapes: &[PresentationShape]| {
        shapes.iter().any(|shape| match shape {
            PresentationShape::Path(path) => path
                .elements
                .iter()
                .any(|element| matches!(element, PathElement::QuadTo(..))),
            _ => false,
        })
    };
    for kind in ["interval", "bar"] {
        assert!(!curved(&shapes(kind, &|_| {}).0), "{kind} is plain");
        let round = shapes(kind, &|chart| {
            chart["theme"]["marks"]["bar"]["cornerRadius"] = json!(4);
        });
        assert!(curved(&round.0), "{kind} is round");
    }
}

#[test]
fn typed_presentation_keeps_labels_marks_and_navigation() {
    for kind in MARKS {
        let (metadata, bytes) = fixture(kind);
        let mut chart = NativeChart::from_snapshot(&metadata, &bytes, 800, 440).unwrap();
        let view = chart
            .presentation()
            .unwrap_or_else(|e| panic!("{kind}: {e}"));
        assert_eq!((view.width, view.height), (800, 440));
        assert!(
            view.panes.iter().any(|pane| !pane.shapes.is_empty()),
            "{kind}"
        );
        let round = ["pie", "radar", "radial"].contains(&kind);
        for (text, angle) in [("Time & <x>", 0.0), ("Value", -90.0)] {
            let titled = view.labels.iter().any(|label| {
                label.text == text && label.angle == angle && label.kind == LabelKind::Axis
            });
            assert_eq!(!round, titled, "{kind}: {text}");
        }
        // SVG and direct backends must agree on escaped labels and coordinates.
        let svg = chart.frame().unwrap().svg;
        for label in &view.labels {
            assert!(
                svg.contains(&format!("x=\"{:.2}\" y=\"{:.2}\"", label.x, label.y)),
                "{kind}"
            );
            assert!(
                svg.contains(&format!(">{}</text>", super::svg::escape(&label.text))),
                "{kind}"
            );
        }
    }
    let (metadata, bytes) = fixture("line");
    let mut chart = NativeChart::from_snapshot(&metadata, &bytes, 800, 440).unwrap();
    let labels = |p: Presentation| p.labels.into_iter().map(|l| l.text).collect::<Vec<_>>();
    let original = labels(chart.presentation().unwrap());
    chart.zoom(400.0, 220.0, 0.5).unwrap();
    assert_ne!(original, labels(chart.presentation().unwrap()));
    chart.reset();
    assert_eq!(original, labels(chart.presentation().unwrap()));
}
#[test]
fn scale_and_pixel_limits_are_enforced() {
    let (m, b) = fixture("line");
    let frame = NativeChart::from_snapshot(&m, &b, 800, 440)
        .unwrap()
        .frame()
        .unwrap();
    let pixels = frame.rasterize(2.0).unwrap();
    assert_eq!((pixels.width(), pixels.height()), (1600, 880));
    assert!(frame.rasterize(f32::NAN).is_err());
    assert!(frame.rasterize(100.0).is_err());
}
#[test]
fn zoom_pan_reset_and_visibility_share_presentation() {
    let (m, b) = fixture("line");
    let mut chart = NativeChart::from_snapshot(&m, &b, 800, 440).unwrap();
    let original = chart.frame().unwrap().svg;
    chart.zoom(400.0, 220.0, 0.5).unwrap();
    let zoom = chart.frame().unwrap().svg;
    assert_ne!(original, zoom);
    chart.pan(40.0, 10.0);
    assert_ne!(chart.frame().unwrap().svg, zoom);
    chart.reset();
    assert_eq!(chart.frame().unwrap().svg, original);
    chart.toggle("s");
    assert_ne!(chart.frame().unwrap().svg, original);
    chart.toggle("s");
    assert_eq!(chart.frame().unwrap().svg, original);
}
#[test]
fn invalid_snapshots_are_errors_not_wasm_panics() {
    let (m, b) = fixture("line");
    assert!(NativeChart::from_snapshot(&m, &b[..5], 800, 440).is_err());
    let error = |change: &dyn Fn(&mut Value)| {
        let mut metadata: Value = serde_json::from_str(&m).unwrap();
        change(&mut metadata["definition"]);
        NativeChart::from_snapshot(&metadata.to_string(), &b, 800, 440)
            .and_then(|mut chart| chart.frame())
            .err()
            .unwrap()
    };
    let repeat = |list: &mut Value| {
        let first = list[0].clone();
        list.as_array_mut().unwrap().push(first);
    };
    assert_eq!(
        error(&|chart| chart["series"][0]["x"] = json!("missing")),
        "Missing x column"
    );
    assert_eq!(
        error(&|chart| chart["axes"][0]["format"] = json!({"timeZone":"Not/AZone"})),
        "Unknown IANA time zone Not/AZone"
    );
    // With a second series the legend asks for the names of both.
    assert_eq!(
        error(&|chart| {
            repeat(&mut chart["series"]);
            chart["series"][1]["id"] = Value::Null;
        }),
        "Missing string id"
    );
    assert!(error(&|chart| repeat(&mut chart["series"])).contains("duplicate series s"));
    assert!(error(&|chart| repeat(&mut chart["axes"])).contains("duplicate axis x"));
}
#[test]
fn native_timezone_has_dst() {
    let winter = 1767225600000.0;
    let summer = 1782864000000.0;
    assert_eq!(
        crate::time_zone::utc_offset_ms(Some("Europe/Stockholm"), winter),
        3_600_000.0
    );
    assert_eq!(
        crate::time_zone::utc_offset_ms(Some("Europe/Stockholm"), summer),
        7_200_000.0
    );
}
#[test]
fn transforms_are_not_silently_lost() {
    let (m, b) = fixture("line");
    let mut v: Value = serde_json::from_str(&m).unwrap();
    v["definition"]["series"][0]["transforms"] = json!([{"type":"filter"}]);
    assert!(NativeChart::from_snapshot(&v.to_string(), &b, 800, 440).is_err());
}

#[test]
fn dark_theme_keeps_native_title_readable() {
    let (m, b) = fixture("line");
    let mut metadata: Value = serde_json::from_str(&m).unwrap();
    metadata["definition"]["theme"] = json!({"background":[0.01,0.01,0.01,1.0]});
    let mut chart = NativeChart::from_snapshot(&metadata.to_string(), &b, 800, 440).unwrap();
    let pixels = chart.frame().unwrap().rasterize(1.0).unwrap();
    // The title area contains no chart geometry: bright pixels here must be text.
    let bright = pixels.pixels()[..800 * 25]
        .iter()
        .filter(|p| p.red() > 200 && p.green() > 200 && p.blue() > 200)
        .count();
    assert!(bright > 40, "Title must contrast with the dark background");
}

#[test]
fn point_styles_keep_original_indices_through_gaps_and_zoom() {
    let (metadata, mut bytes) = fixture("scatter");
    let mut meta: Value = serde_json::from_str(&metadata).unwrap();
    // A missing second observation must not shift styles onto the following row.
    bytes[40..48].copy_from_slice(&f64::NAN.to_le_bytes());
    meta["definition"]["series"][0]["pointStyles"] = json!([
        {"color":[1,0,0,1],"radius":2},
        {"color":[0,1,0,1],"radius":4},
        {"color":[0,0,1,1],"radius":6,"opacity":0.25},
        {"color":[1,1,0,1],"radius":8}
    ]);
    let mut c = NativeChart::from_snapshot(&meta.to_string(), &bytes, 800, 440).unwrap();
    let (_, _, scene) = c.prepare_scene().unwrap();
    assert_eq!(scene.marker_instances.len(), 3);
    assert_eq!(
        scene
            .marker_instances
            .iter()
            .map(|m| m.radius)
            .collect::<Vec<_>>(),
        vec![2.0, 6.0, 8.0]
    );
    assert_eq!(scene.marker_instances[1].color, [0.0, 0.0, 1.0, 0.25]);
    c.domains.insert("x".into(), [1.5, 3.5]);
    let (_, _, scene) = c.prepare_scene().unwrap();
    assert_eq!(
        scene
            .marker_instances
            .iter()
            .map(|m| m.radius)
            .collect::<Vec<_>>(),
        vec![6.0, 8.0]
    );
    assert!(scene.point_layers.is_empty());
    meta["definition"]["series"][0]["pointStyles"] = json!([{"radius":2}]);
    assert!(
        NativeChart::from_snapshot(&meta.to_string(), &bytes, 800, 440)
            .unwrap()
            .presentation()
            .err()
            .unwrap()
            .contains("source row count")
    );
}

#[test]
fn floating_bars_use_per_row_bases_and_palette_for_geometry_and_picking() {
    let (metadata, bytes) = fixture("bar");
    let mut meta: Value = serde_json::from_str(&metadata).unwrap();
    let s = &mut meta["definition"]["series"][0];
    s["baselineField"] = json!("value");
    s["bandWidth"] = json!(0.64);
    s["colorField"] = json!("x");
    s["colors"] = json!([[1, 0, 0, 1], [0, 1, 0, 1], [0, 0, 1, 1], [1, 1, 0, 1]]);
    let mut c = NativeChart::from_snapshot(&meta.to_string(), &bytes, 800, 440).unwrap();
    let (_, layout, _) = c.prepare_scene().unwrap();
    let mark = native_marks::native_mark_series(&layout, &layout.series[0]).unwrap();
    let row = &mark.row(1).unwrap();
    assert_eq!(row.rect[1], 3.0);
    assert_eq!(row.rect[3], 5.0);
    assert_eq!(row.values[4], 1.0);
    assert!((row.rect[2] - row.rect[0] - 0.64).abs() < 1e-10);
    let svg = c.frame().unwrap().svg;
    assert!(svg.contains("#00ff00"));
    assert!(svg.contains("#0000ff"));
}

#[test]
fn explicit_ticks_annotations_and_connectors_share_native_projection() {
    let (metadata, bytes) = fixture("line");
    let mut meta: Value = serde_json::from_str(&metadata).unwrap();
    meta["definition"]["axes"][0]["tickValues"] = json!([0, 2]);
    meta["definition"]["axes"][0]["tickLabels"] = json!(["Start", "End"]);
    meta["presentation"] = json!({"labels":[{"position":{"x":2,"y":2,"xRef":"x","yRef":"y"},"text":"A < B & C","color":[1,0,0,1],"size":18}],"lines":[{"start":{"x":0,"y":1,"xRef":"x","yRef":"y"},"end":{"x":2,"y":2,"xRef":"x","yRef":"y"}}]});
    let mut c = NativeChart::from_snapshot(&meta.to_string(), &bytes, 800, 440).unwrap();
    let p = c.presentation().unwrap();
    assert!(p.labels.iter().any(|l| l.text == "End" && l.angle == 0.0));
    let a = p.labels.iter().find(|l| l.text == "A < B & C").unwrap();
    assert_eq!(a.color, [1.0, 0.0, 0.0, 1.0]);
    assert!(p.panes.last().unwrap().shapes.len() == 1);
    let svg = c.frame().unwrap().svg;
    assert!(svg.contains("A &lt; B &amp; C"));
    meta["presentation"]["labels"][0]["position"]["xRef"] = json!("missing");
    assert!(
        NativeChart::from_snapshot(&meta.to_string(), &bytes, 800, 440)
            .unwrap()
            .presentation()
            .err()
            .unwrap()
            .contains("Unknown presentation axis")
    );
}

#[test]
fn legend_visibility_and_hover_survive_native_presentation() {
    let (metadata, bytes) = fixture("scatter");
    let mut meta: Value = serde_json::from_str(&metadata).unwrap();
    meta["definition"]["series"][0]["showLegend"] = json!(false);
    let mut chart = NativeChart::from_snapshot(&meta.to_string(), &bytes, 800, 440).unwrap();
    let (_, layout, scene) = chart.prepare_scene().unwrap();
    let center = scene.markers(0).next().unwrap().center;
    chart.layout = Some(layout);
    assert!(chart.legend_entries().is_empty());
    let values = chart.hover(
        (center[0] as f64 + 1.0) * 400.0,
        (1.0 - center[1] as f64) * 220.0,
    );
    assert_eq!(values[0], ("s".into(), 0.0, 1.0));
}

#[test]
fn compact_point_style_palette_matches_explicit_styles() {
    let (metadata, bytes) = fixture("scatter");
    let mut meta: Value = serde_json::from_str(&metadata).unwrap();
    let styles = json!([{"color":[1,0,0,1],"radius":2},{"color":[0,1,0,1],"radius":4},{"color":[0,0,1,1],"radius":6,"opacity":0.3},{"color":[1,1,0,1],"radius":8}]);
    meta["definition"]["series"][0]["pointStyles"] = styles.clone();
    let mut explicit = NativeChart::from_snapshot(&meta.to_string(), &bytes, 800, 440).unwrap();
    let expected = explicit.frame().unwrap().svg;
    meta["definition"]["series"][0]
        .as_object_mut()
        .unwrap()
        .remove("pointStyles");
    meta["definition"]["series"][0]["pointStyleField"] = json!("x");
    meta["definition"]["series"][0]["pointStylePalette"] = styles;
    let mut compact = NativeChart::from_snapshot(&meta.to_string(), &bytes, 800, 440).unwrap();
    assert_eq!(compact.frame().unwrap().svg, expected);
    meta["definition"]["series"][0]["pointStylePalette"] = json!([{"radius":2}]);
    assert!(
        NativeChart::from_snapshot(&meta.to_string(), &bytes, 800, 440)
            .unwrap()
            .presentation()
            .err()
            .unwrap()
            .contains("palette index")
    );
}

#[test]
fn numeric_format_options_validate_and_fixed_si_prefixes_cover_small_units() {
    let (metadata, data) = fixture("line");
    let mut m: Value = serde_json::from_str(&metadata).unwrap();
    m["definition"]["axes"][1]["format"] =
        json!({"notation":"si","siPrefix":"m","maximumFractionDigits":1});
    let mut chart = NativeChart::from_snapshot(&m.to_string(), &data, 640, 360).unwrap();
    let labels = chart.presentation().unwrap().labels;
    assert!(labels.iter().any(|l| l.text.ends_with('m')));
    for format in [
        json!({"notation":"unknown"}),
        json!({"maximumFractionDigits":21}),
        json!({"maximumFractionDigits":-1}),
        json!({"locale":"depot"}),
        json!({"siPrefix":"k"}),
    ] {
        m["definition"]["axes"][1]["format"] = format;
        let mut chart = NativeChart::from_snapshot(&m.to_string(), &data, 640, 360).unwrap();
        assert!(chart.presentation().is_err());
    }
}

#[test]
fn chart_axes_reject_presentation_styles_instead_of_creating_another_style_api() {
    let (metadata, data) = fixture("line");
    for key in ["tickSize", "titleSize", "tickAngle"] {
        let mut m: Value = serde_json::from_str(&metadata).unwrap();
        m["definition"]["axes"][0][key] = json!(12);
        assert!(NativeChart::from_snapshot(&m.to_string(), &data, 640, 360).is_err());
    }
}

#[test]
fn polar_bars_export_native_paths_polar_ticks_and_sector_annotations() {
    let (metadata, bytes) = fixture("polar-bar");
    let mut m: Value = serde_json::from_str(&metadata).unwrap();
    m["definition"]["series"][0]["angularWidth"] = json!(30);
    m["definition"]["series"][0]["color"] = json!([0, 1, 0, 1]);
    m["definition"]["series"][0]["showLegend"] = json!(false);
    m["definition"]["series"][0]["sectors"] = json!([
        {"startAngle":350,"endAngle":10,"outerRadius":4,"fill":{"color":[0,0,1,1],"opacity":0.2}},
        {"startAngle":0,"endAngle":0,"outerRadius":4,"stroke":{"color":[1,0,0,1],"width":3,"dash":"dash"}}
    ]);
    m["initialState"] = json!({"axisDomains":{"y":{"source":"fixed","domain":[0,4]}}});
    let mut chart = NativeChart::from_snapshot(&m.to_string(), &bytes, 640, 420).unwrap();
    let p = chart.presentation().unwrap();
    assert!(
        p.labels
            .iter()
            .filter(|l| l.kind == presentation::LabelKind::Tick)
            .all(|l| l.axis.as_ref().is_some_and(|a| a.polar))
    );
    let svg = chart.frame().unwrap().svg;
    for (mark, color) in [
        ("bars", "#00ff00"),
        ("filled sector", "#0000ff"),
        ("dashed sector", "#ff0000"),
    ] {
        assert!(svg.contains(color), "{mark} missing");
    }
    m["definition"]["series"][0]["sectors"][0]["outerRadius"] = json!(-1);
    assert!(
        NativeChart::from_snapshot(&m.to_string(), &bytes, 640, 420)
            .unwrap()
            .frame()
            .is_err()
    );
}

#[test]
fn dashed_native_reference_annotations_share_the_series_stroke_pattern() {
    let (metadata, data) = fixture("line");
    let mut m: Value = serde_json::from_str(&metadata).unwrap();
    m["presentation"] = json!({"lines":[{"start":{"x":0.5,"y":0,"xRef":"paper","yRef":"paper"},"end":{"x":0.5,"y":1,"xRef":"paper","yRef":"paper"},"dash":"dash","width":2,"color":[1,0,0,1]}]});
    let mut chart = NativeChart::from_snapshot(&m.to_string(), &data, 640, 360).unwrap();
    let p = chart.presentation().unwrap();
    let PresentationShape::Path(path) = &p.panes.last().unwrap().shapes[0] else {
        panic!("reference path missing")
    };
    assert!(
        path.elements.len() > 4,
        "dash gaps must be real native path geometry"
    );
    let svg = chart.frame().unwrap().svg;
    let dashes = svg
        .split("<path ")
        .find(|path| path.contains("stroke=\"#ff0000\""));
    assert!(dashes.unwrap().matches('M').count() > 4);
}

#[test]
fn a_legend_keeps_the_colors_of_the_series_that_it_shows() {
    let (metadata, bytes) = fixture("line");
    let mut m: Value = serde_json::from_str(&metadata).unwrap();
    let series = &mut m["definition"]["series"];
    let mut second = series[0].clone();
    second["id"] = json!("second");
    second["color"] = json!([0, 0, 1, 1]);
    series[0]["color"] = json!([1, 0, 0, 1]);
    series[0]["showLegend"] = json!(false);
    series.as_array_mut().unwrap().push(second);
    let mut chart = NativeChart::from_snapshot(&m.to_string(), &bytes, 800, 440).unwrap();
    let svg = chart.frame().unwrap().svg;
    let swatch = svg
        .split("width=\"12\" height=\"8\" fill=\"")
        .nth(1)
        .unwrap();
    assert!(swatch.starts_with("#0000ff"));
}

#[test]
fn a_legend_shows_the_color_of_the_marks_wherever_it_is_set() {
    let blue = json!([0, 0, 1, 1]);
    for (kind, series, theme) in [
        ("line", json!({"stroke": {"color": blue}}), json!({})),
        (
            "scatter",
            json!({"marker": {"fill": {"color": blue}}}),
            json!({}),
        ),
        ("area", json!({"fill": {"color": blue}}), json!({})),
        ("bar", json!({"fill": {"color": blue}}), json!({})),
        (
            "line",
            json!({}),
            json!({"marks": {"line": {"stroke": {"color": blue}}}}),
        ),
    ] {
        let (metadata, bytes) = fixture(kind);
        let mut m: Value = serde_json::from_str(&metadata).unwrap();
        let own = &mut m["definition"]["series"][0];
        // The color of the part goes before that of the series.
        if series != json!({}) {
            own["color"] = json!([1, 0, 0, 1]);
        }
        for (name, value) in series.as_object().unwrap() {
            own[name] = value.clone();
        }
        m["definition"]["theme"] = theme;
        let mut chart = NativeChart::from_snapshot(&m.to_string(), &bytes, 800, 440).unwrap();
        let svg = chart.frame().unwrap().svg;
        let (_, marks) = svg.split_once("<g clip-path").unwrap();
        assert!(marks.contains("#0000ff"), "marks of a {kind}");
        let swatch = svg.split("height=\"8\" fill=\"").nth(1).unwrap();
        assert!(swatch.starts_with("#0000ff"), "legend of a {kind}");
    }
}

#[test]
fn a_line_over_points_stays_above_them_in_every_export() {
    let (metadata, bytes) = fixture("scatter");
    let mut m: Value = serde_json::from_str(&metadata).unwrap();
    let series = &mut m["definition"]["series"];
    let mut line = series[0].clone();
    line["id"] = json!("fit");
    line["type"] = json!("line");
    line["color"] = json!([0, 0, 1, 1]);
    series[0]["color"] = json!([1, 0, 0, 1]);
    series.as_array_mut().unwrap().push(line);
    let mut chart = NativeChart::from_snapshot(&m.to_string(), &bytes, 800, 440).unwrap();
    let svg = chart.frame().unwrap().svg;
    let marks = &svg[svg.find("<g clip-path").unwrap()..];
    let points = marks.rfind("<circle").unwrap();
    let line = marks.find("fill=\"none\" stroke=\"#0000ff\"").unwrap();
    assert!(points < line);
}

#[test]
fn a_lane_of_a_heatmap_has_its_own_axis_gaps_and_a_color_for_equal_values() {
    let mut bytes = Vec::new();
    for value in [2.0, 2.0, 2.0, 2.0, 7.0, 7.0, 7.0, 7.0] {
        bytes.extend_from_slice(&f64::to_le_bytes(value));
    }
    let lane = |id: &str, y_axis: &str| {
        json!({"id":id,"type":"heatmap","x":"x","y":"lane","value":"value","xAxis":"x",
            "yAxis":y_axis,"pane":"main","cellWidth":1,"cellHeight":1,
            "colorScale":{"colors":[[1,0,0,1],[0,0,1,1]]}})
    };
    let metadata = json!({"version":2,"columns":[
        {"name":"x","kind":"range","length":4,"start":0,"step":1},
        {"name":"lane","kind":"numeric","length":4,"offset":0,"byteLength":32},
        {"name":"value","kind":"numeric","length":4,"offset":32,"byteLength":32}],
        "definition":{"axes":[{"id":"x","dimension":"x"},{"id":"y","dimension":"y"},
            {"id":"y2","dimension":"y","side":"right"}],
            "panes":[{"id":"main","xAxes":["x"],"yAxes":["y","y2"]}],
            "series":[lane("a", "y"), lane("b", "y2")],
            "theme":{"marks":{"heatmap":{"gap":4}}}},
        "initialState":{"axisDomains":{"y":{"source":"fixed","domain":[0,4]},
            "y2":{"source":"fixed","domain":[1,9]}}}});
    let mut chart = NativeChart::from_snapshot(&metadata.to_string(), &bytes, 800, 440).unwrap();
    let (_, _, scene) = chart.prepare_scene().unwrap();
    assert_eq!(scene.heatmaps.len(), 2, "both lanes are regular");
    let plot = scene.draw_groups[0].scissor.map(f64::from);
    let shapes = chart.presentation().unwrap().panes.remove(0).shapes;
    let tiles: Vec<_> = shapes
        .iter()
        .filter_map(|shape| match shape {
            PresentationShape::Tile { rect, fill } => Some((*rect, *fill)),
            _ => None,
        })
        .collect();
    assert_eq!(tiles.len(), 8);
    // One unit is a quarter of the first axis and an eighth of the second one.
    for (tiles, height) in [(&tiles[..4], plot[3] / 4.0), (&tiles[4..], plot[3] / 8.0)] {
        for (rect, fill) in tiles {
            assert!((rect[3] - (height - 4.0)).abs() < 0.5, "{rect:?}");
            assert_eq!(*fill, [0.5, 0.0, 0.5, 1.0]);
        }
        assert!((tiles[1].0[0] - tiles[0].0[0] - tiles[0].0[2] - 4.0).abs() < 0.01);
    }
    assert!(!chart.frame().unwrap().svg.contains("NaN"));
}

#[test]
fn time_ticks_say_as_much_as_it_takes_to_tell_them_apart() {
    let (metadata, bytes) = fixture("line");
    let mut m: Value = serde_json::from_str(&metadata).unwrap();
    m["definition"]["axes"][0]["type"] = json!("time");
    let start = 1_767_225_600_000.0_f64;
    for (hours, example) in [
        (1e-3, "00:00:01"),
        (10.0 / 3600.0, "00:00:02"),
        (1.0, "00:10"),
        (48.0, "01 Jan 12:00"),
        (24.0 * 200.0, "Feb 2026"),
        (24.0 * 730.0, "2027"),
    ] {
        let end = start + hours * 3.6e6;
        m["initialState"] = json!({"axisDomains":{"x":{"source":"fixed","domain":[start, end]}}});
        let mut chart = NativeChart::from_snapshot(&m.to_string(), &bytes, 800, 440).unwrap();
        let labels = chart.presentation().unwrap().labels;
        let ticks: Vec<_> = labels
            .into_iter()
            .filter(|label| {
                label.kind == LabelKind::Tick && label.axis.as_ref().unwrap().axis_id == "x"
            })
            .map(|label| label.text)
            .collect();
        let different: std::collections::HashSet<_> = ticks.iter().collect();
        assert!(
            ticks.len() > 2 && different.len() == ticks.len(),
            "{ticks:?}"
        );
        let found = ticks.iter().any(|tick| tick.contains(example));
        assert!(found, "{example} in {ticks:?}");
    }
}

#[test]
fn number_ticks_say_as_much_as_it_takes_to_tell_them_apart() {
    let (metadata, bytes) = fixture("line");
    let mut m: Value = serde_json::from_str(&metadata).unwrap();
    for (domain, format, example) in [
        ([100.0, 100.001], json!({}), "100.001"),
        ([0.0, 0.00002], json!({}), "0.00002"),
        ([0.5, 0.500002], json!({"notation": "percent"}), "50.0002%"),
        ([1e6, 1e6 + 2.0], json!({"notation": "si"}), "1.000002M"),
        ([0.0, 0.8], json!({}), "0.8"),
    ] {
        m["definition"]["axes"][1]["format"] = format;
        m["initialState"] = json!({"axisDomains":{"y":{"source":"fixed","domain":domain}}});
        let mut chart = NativeChart::from_snapshot(&m.to_string(), &bytes, 800, 440).unwrap();
        let labels = chart.presentation().unwrap().labels;
        let ticks: Vec<_> = labels
            .into_iter()
            .filter(|label| {
                label.kind == LabelKind::Tick && label.axis.as_ref().unwrap().axis_id == "y"
            })
            .map(|label| label.text)
            .collect();
        let different: std::collections::HashSet<_> = ticks.iter().collect();
        assert!(
            ticks.len() > 2 && different.len() == ticks.len(),
            "{ticks:?}"
        );
        assert!(ticks.iter().any(|tick| tick == example), "{ticks:?}");
    }
}

#[test]
fn text_on_a_transparent_background_is_dark() {
    let (metadata, bytes) = fixture("line");
    let mut m: Value = serde_json::from_str(&metadata).unwrap();
    for (background, dark) in [([0, 0, 0, 0], true), ([0, 0, 0, 1], false)] {
        m["definition"]["theme"]["background"] = json!(background);
        let mut chart = NativeChart::from_snapshot(&m.to_string(), &bytes, 800, 440).unwrap();
        let labels = chart.presentation().unwrap().labels;
        assert_eq!(labels[0].color[0] < 0.5, dark);
        let svg = chart.frame().unwrap().svg;
        assert_eq!(svg.contains("fill=\"#20252b\">"), dark);
    }
}

#[test]
fn text_has_the_font_of_the_library_and_a_second_one_for_what_it_lacks() {
    let (metadata, bytes) = fixture("line");
    let mut m: Value = serde_json::from_str(&metadata).unwrap();
    let mut picture = |title: &str| {
        m["title"] = json!(title);
        let mut chart = NativeChart::from_snapshot(&m.to_string(), &bytes, 800, 440).unwrap();
        let frame = chart.frame().unwrap();
        assert!(
            frame
                .svg
                .contains("font-family=\"Familjen Grotesk, sans-serif\"")
        );
        frame.rasterize(1.0).unwrap().data().to_vec()
    };
    // The Greek letter is only in the second font.
    assert_ne!(picture("Δ"), picture("\u{a0}"));
}

/// A round chart with these names, from the fixture.
fn round_chart(kind: &str, names: Value, change: &dyn Fn(&mut Value)) -> NativeChart {
    let (metadata, bytes) = fixture(kind);
    let mut metadata: Value = serde_json::from_str(&metadata).unwrap();
    metadata["definition"]["axes"][0]["type"] = json!("category");
    metadata["definition"]["axes"][0]["categories"] = names;
    metadata["layout"] = json!({});
    change(&mut metadata);
    NativeChart::from_snapshot(&metadata.to_string(), &bytes, 600, 360).unwrap()
}

#[test]
fn a_legend_names_slices_and_rings_instead_of_axes() {
    let names = json!(["Direct", {"id": "b", "label": "Search & ads"}, {"id": "Mail"}, "Social"]);
    for kind in ["pie", "radial"] {
        let mut chart = round_chart(kind, names.clone(), &|_| {});
        assert!(chart.presentation().unwrap().labels.is_empty(), "{kind}");
        let svg = chart.frame().unwrap().svg;
        for name in ["Direct", "Search &amp; ads", "Mail", "Social"] {
            assert!(svg.contains(&format!(">{name}</text>")), "{kind}: {name}");
        }
        // Each name has the color of its slice.
        for index in 0..4 {
            let paint = svg::color(NativeChart::default_series_color(index));
            assert!(svg.matches(&paint).count() > 1, "{kind}: {index}");
        }
        let mut own = round_chart(kind, names.clone(), &|chart| {
            chart["definition"]["series"][0]["colors"] = json!([[1, 0, 0, 1], [0, 0, 1, 1]]);
        });
        let svg = own.frame().unwrap().svg;
        assert!(svg.matches("#ff0000").count() > 2, "{kind}");
        let mut silent = round_chart(kind, names.clone(), &|chart| {
            chart["layout"]["legend"] = json!(false);
        });
        assert!(!silent.frame().unwrap().svg.contains("Direct"), "{kind}");
    }
    let many: Vec<_> = (0..1200).map(|i| format!("Part {i}")).collect();
    let svg = round_chart("pie", json!(many), &|_| {})
        .frame()
        .unwrap()
        .svg;
    assert!(svg.contains(">Part 12</text>") && !svg.contains(">Part 40</text>"));
    let shown = svg.matches(">Part ").count();
    assert!(svg.contains(&format!(">and {} more</text>", 1200 - shown)));
    let mut chart = round_chart("pie", json!(many), &|_| {});
    let last = chart.legend_entries().pop().unwrap();
    assert!(last.y <= 120.0 && last.x + last.width <= 584.0);
    assert!(chart.presentation().unwrap().panes[0].clip[3] >= 200);
}

#[test]
fn the_names_of_a_radar_stand_at_its_corners() {
    let names = json!(["North", "East", "South", "West"]);
    let labels = round_chart("radar", names.clone(), &|_| {})
        .presentation()
        .unwrap()
        .labels;
    let label = |text: &str| labels.iter().find(|label| label.text == text).unwrap();
    let [north, east, south, west] = ["North", "East", "South", "West"].map(label);
    assert_eq!(labels.len(), 4);
    assert!((north.x - south.x).abs() < 1e-9 && north.y < east.y && east.y < south.y);
    assert!(west.x < north.x && north.x < east.x && (west.y - east.y).abs() < 1e-9);
    assert_eq!(north.anchor, TextAnchor::Middle);
    assert_eq!(east.anchor, TextAnchor::Start);
    assert_eq!(west.anchor, TextAnchor::End);

    // No name leaves the picture, and too many of them do not pile up.
    let long = "A very long name that no picture of this width has the room for";
    let labels = round_chart("radar", json!([long, long, long, long]), &|_| {})
        .presentation()
        .unwrap()
        .labels;
    assert!(labels.iter().skip(1).any(|label| label.text.ends_with('…')));
    let many: Vec<_> = (0..500).map(|i| format!("Score {i}")).collect();
    let labels = round_chart("radar", json!(many), &|_| {})
        .presentation()
        .unwrap()
        .labels;
    assert!((8..40).contains(&labels.len()), "{}", labels.len());

    // An axis can choose among its names.
    let some = |chart: &mut Value| chart["definition"]["axes"][0]["tickValues"] = json!([0, 2]);
    let mut chart = round_chart("radar", names.clone(), &some);
    let labels = chart.presentation().unwrap().labels;
    let texts: Vec<_> = labels.iter().map(|label| label.text.as_str()).collect();
    assert_eq!(texts, ["North", "South"]);

    // Whoever draws the names elsewhere can turn them off.
    let silent = |chart: &mut Value| chart["definition"]["axes"][0]["tickValues"] = json!([]);
    let mut chart = round_chart("radar", names, &silent);
    assert!(chart.presentation().unwrap().labels.is_empty());
}

#[test]
fn no_thin_lines_run_through_the_ends_of_slices_and_rings() {
    // A renderer leaves one between two triangles that do not go the same way round.
    for kind in ["pie", "radial"] {
        let names = json!(["Direct", "Search", "Mail", "Social"]);
        let mut chart = round_chart(kind, names, &|chart| {
            chart["definition"]["series"][0]["innerRadius"] = json!(0.6);
            chart["definition"]["series"][0]["cornerRadius"] = json!(4);
        });
        let presentation = chart.presentation().unwrap();
        let mut triangles = 0;
        for shape in presentation.panes.iter().flat_map(|pane| &pane.shapes) {
            let PresentationShape::Path(path) = shape else {
                continue;
            };
            for triangle in path.elements.chunks(4) {
                let [
                    PathElement::MoveTo(ax, ay),
                    PathElement::LineTo(bx, by),
                    PathElement::LineTo(cx, cy),
                    PathElement::Close,
                ] = *triangle
                else {
                    continue;
                };
                triangles += 1;
                let turn = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
                assert!(turn >= 0.0, "{kind}: {turn}");
            }
        }
        assert!(triangles > 100, "{kind}: {triangles}");
    }
}

#[test]
fn a_legend_lists_the_same_names_as_on_a_page() {
    // packages/core/tests/legend.test.ts reads the same file.
    let cases: Value = serde_json::from_str(include_str!(
        "../../packages/core/tests/category-legend.json"
    ))
    .unwrap();
    for case in cases.as_array().unwrap() {
        let parts = match case["categories"].as_u64() {
            Some(count) => json!((0..count).map(|i| format!("Part {i}")).collect::<Vec<_>>()),
            None => case["categories"].clone(),
        };
        let legend = NativeChart::category_legend(
            &json!({"axes":[{"id":"x","categories":parts}],"series":case["series"]}),
        );
        let names = legend.as_ref().map(|legend| {
            let names = legend.entries.iter().map(|(name, _)| name.as_str());
            names.collect::<Vec<_>>()
        });
        match case["names"].as_u64() {
            Some(count) => assert_eq!(names.unwrap().len() as u64, count, "{}", case["name"]),
            None => assert_eq!(json!(names), case["names"], "{}", case["name"]),
        }
        let more = legend.map(|legend| legend.more);
        assert_eq!(json!(more), case["more"], "{}", case["name"]);
    }
}

#[test]
fn an_axis_without_ticks_still_answers_with_a_list() {
    for (kind, ticks) in [("pie", 0), ("radial", 0), ("radar", 4)] {
        let mut chart = round_chart(kind, json!(["A", "B", "C", "D"]), &|_| {});
        chart.presentation().unwrap();
        let layout = chart.layout.as_ref().unwrap();
        for (axis, count) in [("x", ticks), ("y", 0)] {
            let answer = native_layout::native_axis_ticks(layout, "main", axis, None);
            let answer = serde_json::to_value(answer).unwrap();
            assert_eq!(answer["active"], true, "{kind} {axis}");
            let listed = answer["ticks"].as_array().expect(kind);
            assert_eq!(listed.len(), count, "{kind} {axis}");
        }
    }
}
