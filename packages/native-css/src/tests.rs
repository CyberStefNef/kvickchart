use super::*;
fn fixture() -> (Value, Vec<u8>) {
    let mut blob = Vec::new();
    for column in [
        [0.0f64, 1.0, 2.0, 3.0],
        [1.0, 3.0, 2.0, 4.0],
        [2.0, 2.5, 2.0, 3.0],
    ] {
        for n in column {
            blob.extend(n.to_le_bytes())
        }
    }
    let metadata = json!({"version":2,"title":"iiiiWWWW · Native CSS","height":440,"layout":{"fontSize":14},"columns":[{"name":"x","kind":"numeric","length":4,"offset":0,"byteLength":32},{"name":"y","kind":"numeric","length":4,"offset":32,"byteLength":32},{"name":"z","kind":"numeric","length":4,"offset":64,"byteLength":32}],"definition":{"axes":[{"id":"x","dimension":"x","label":"Time"},{"id":"y","dimension":"y","label":"Temperature °C"}],"panes":[{"id":"main","xAxes":["x"],"yAxes":["y"]}],"series":[{"id":"actual","label":"Actual","type":"line","x":"x","y":"y","xAxis":"x","yAxis":"y","pane":"main"},{"id":"reference","label":"Reference","type":"line","x":"x","y":"z","xAxis":"x","yAxis":"y","pane":"main"}]}});
    (metadata, blob)
}
fn chart(css: &str) -> CssChart {
    let (m, b) = fixture();
    CssChart::new(&m.to_string(), &b, css, 1000, 600).unwrap()
}
#[test]
fn axes_and_marks_are_both_present() {
    let mut c = chart("");
    let rgba = c.pixels().unwrap();
    assert_eq!(rgba.len(), 1000 * 600 * 4);
    assert!(c.bounds("#labels .tick").unwrap().width > 0.0);
    assert!(c.bounds("#labels .axis-label").unwrap().width > 0.0);
    let colored = rgba
        .as_chunks::<4>()
        .0
        .iter()
        .enumerate()
        .filter(|(i, p)| *i / 1000 > 150 && p[2] > p[0].saturating_add(20))
        .count();
    assert!(colored > 300);
}

#[test]
fn external_css_can_target_application_classes_without_chart_specific_rust() {
    let (mut m, data) = fixture();
    m["layout"]["className"] = json!("customer-theme monthly-report");
    let mut c = CssChart::new(
        &m.to_string(),
        &data,
        ".customer-theme .legend{padding-left:31px}.monthly-report .tick{font-size:18px}",
        1000,
        600,
    )
    .unwrap();
    c.png().unwrap();
    assert_eq!(c.resolved(".legend", "padding-left").unwrap(), "31px");
    assert_eq!(c.resolved(".tick", "font-size").unwrap(), "18px");
    m["layout"]["className"] = json!("\"><script>broken</script>");
    let c = CssChart::new(&m.to_string(), &data, "", 1000, 600).unwrap();
    assert!(!c.html().contains("<script>broken</script>"));
}

#[test]
fn legend_positions_and_trace_glyphs_follow_metadata() {
    let (metadata, data) = fixture();
    for side in ["top", "bottom", "left", "right"] {
        let mut m = metadata.clone();
        m["layout"]["legendPosition"] = json!(side);
        m["definition"]["series"][1]["type"] = json!("scatter");
        let mut c = CssChart::new(&m.to_string(), &data, "", 800, 500).unwrap();
        c.png().unwrap();
        let p = c.bounds("#plot").unwrap();
        let l = c.bounds(".legend").unwrap();
        match side {
            "top" => assert!(l.y + l.height <= p.y),
            "bottom" => assert!(l.y >= p.y + p.height),
            "left" => assert!(l.x + l.width <= p.x),
            _ => assert!(l.x >= p.x + p.width),
        }
        assert_eq!(
            c.resolved("#legend-0 .swatch", "border-top-width").unwrap(),
            "2px"
        );
        assert_eq!(c.resolved("#legend-1 .swatch", "width").unwrap(), "6px");
        let mark = c.native.as_mut().unwrap().presentation().unwrap();
        assert!(
            mark.labels
                .iter()
                .any(|l| l.kind == kvickchart::native::LabelKind::Tick)
        );
    }
}

#[test]
fn the_legend_shows_the_color_of_the_stroke() {
    let (mut m, data) = fixture();
    m["definition"]["series"][0]["type"] = json!("line");
    m["definition"]["series"][0]["stroke"] = json!({"color": [0, 0, 1, 1]});
    let c = CssChart::new(&m.to_string(), &data, "", 800, 500).unwrap();
    let html = c.html();
    let entry = html.split("id=\"legend-0\"").nth(1).unwrap();
    assert!(
        entry
            .split('>')
            .next()
            .unwrap()
            .contains("--series-color:#0000ffff")
    );
}

#[test]
fn zero_reference_line_remains_visible_when_grid_and_axis_borders_are_disabled() {
    let (mut m, data) = fixture();
    m["definition"]["theme"] = json!({"grid":{"width":0},"axisLine":{"width":0}});
    m["definition"]["axes"][1]["zeroLine"] = json!({"color":[0,0,0,1],"width":2});
    m["initialState"] = json!({"axisDomains":{"y":{"source":"fixed","domain":[-1,5]}}});
    let mut c = CssChart::new(&m.to_string(), &data, "", 800, 500).unwrap();
    let pixels = c.pixels().unwrap();
    let longest_black_row = pixels
        .as_chunks::<{ 800 * 4 }>()
        .0
        .iter()
        .map(|row| {
            row.as_chunks::<4>()
                .0
                .iter()
                .filter(|p| p[0] < 5 && p[1] < 5 && p[2] < 5)
                .count()
        })
        .max()
        .unwrap();
    assert!(
        longest_black_row > 600,
        "zero line must paint independently from grid visibility"
    );
}

#[test]
fn shared_margin_panes_keep_equal_data_heights_and_only_one_date_reservation() {
    let (mut m, data) = fixture();
    m["title"] = json!("");
    m["layout"] = json!({"legend":false,"sharedMargins":true,"gap":24,"margin":{"left":60,"right":12,"top":4,"bottom":0},"paneMargins":{"p2":{"bottom":48}}});
    m["definition"]["panes"] = json!([]);
    m["definition"]["axes"] = json!([]);
    m["definition"]["series"] = json!([]);
    for i in 0..3 {
        let (x, y, p) = (format!("x{i}"), format!("y{i}"), format!("p{i}"));
        m["definition"]["axes"].as_array_mut().unwrap().extend([
            json!({"id":x,"dimension":"x","showTickLabels":i==2,"label":if i==2 {"Date"} else {""}}),
            json!({"id":y,"dimension":"y","tickCount":5}),
        ]);
        m["definition"]["panes"]
            .as_array_mut()
            .unwrap()
            .push(json!({"id":p,"xAxes":[x],"yAxes":[y]}));
        m["definition"]["series"].as_array_mut().unwrap().push(json!({"id":format!("s{i}"),"type":"line","x":"x","y":"y","xAxis":x,"yAxis":y,"pane":p}));
    }
    let mut c = CssChart::new(&m.to_string(), &data, "", 1000, 600).unwrap();
    c.png().unwrap();
    let view = c.native.as_mut().unwrap().presentation().unwrap();
    let plots: Vec<_> = (0..3)
        .map(|i| {
            view.labels
                .iter()
                .filter_map(|l| l.axis.as_ref())
                .find(|a| a.pane_id == format!("p{i}"))
                .unwrap()
                .plot
        })
        .collect();
    for p in &plots {
        assert!((p[3] - plots[0][3]).abs() < 0.01);
        assert_eq!(p[0], plots[0][0]);
    }
    for p in plots.windows(2) {
        assert!((p[1][1] - p[0][1] - p[0][3] - 24.0).abs() < 0.01);
    }
    assert!(
        plots[0][3] > 150.0,
        "shared X labels must not consume three full margins"
    );
}

#[test]
fn heatmap_tile_boundaries_do_not_show_white_seams_at_any_export_scale() {
    use kvickchart::native::{Presentation, PresentationPane, PresentationShape};
    for scale in [1.0, 2.0, 3.0] {
        let p = Presentation {
            width: 100,
            height: 80,
            background: [1.0; 4],
            labels: vec![],
            panes: vec![PresentationPane {
                clip: [0, 0, 100, 80],
                shapes: vec![
                    PresentationShape::Tile {
                        rect: [0.0, 0.0, 33.33333, 80.0],
                        fill: [1.0, 0.0, 0.0, 1.0],
                    },
                    PresentationShape::Tile {
                        rect: [33.33334, 0.0, 33.33333, 80.0],
                        fill: [0.0, 1.0, 0.0, 1.0],
                    },
                    PresentationShape::Tile {
                        rect: [66.66667, 0.0, 33.33333, 80.0],
                        fill: [1.0, 0.0, 0.0, 1.0],
                    },
                ],
            }],
        };
        let scene = direct::scene_scaled(&p, scale);
        let mut pixels = Vec::new();
        let mut renderer =
            VelloCpuImageRenderer::new((100.0 * scale) as u32, (80.0 * scale) as u32);
        renderer.render_to_vec(|p| p.append_scene(scene, Affine::scale(scale)), &mut pixels);
        assert!(
            pixels
                .as_chunks::<4>()
                .0
                .iter()
                .all(|p| *p == [255, 0, 0, 255] || *p == [0, 255, 0, 255]),
            "every cell pixel must be opaque, including shared edges"
        );
    }
}

#[test]
fn indexed_heatmap_cells_use_shared_edges_too() {
    let (mut m, _) = fixture();
    let mut data = Vec::new();
    let mut columns = Vec::new();
    let (across, down) = (31, 19);
    let cells = across * down;
    let column = |value: fn(usize, usize) -> usize| -> Vec<f64> {
        (0..cells).map(|i| value(i % 31, i / 31) as f64).collect()
    };
    for (name, values) in [
        ("x", column(|x, _| x)),
        ("y", column(|_, y| y)),
        ("v", column(|x, _| x)),
        ("c", column(|x, y| (x + y) % 2)),
    ] {
        let offset = data.len();
        for v in values {
            data.extend(v.to_le_bytes());
        }
        columns
            .push(json!({"name":name,"kind":"numeric","length":cells,"offset":offset,"byteLength":cells * 8}));
    }
    m["columns"] = json!(columns);
    m["title"] = json!("");
    m["layout"] = json!({"legend":false,"margin":{"left":0,"right":0,"top":0,"bottom":0}});
    let names = |count: usize| (0..count).map(|i| i.to_string()).collect::<Vec<_>>();
    m["definition"]["axes"] = json!([{"id":"x","dimension":"x","type":"category","categories":names(across),"showTickLabels":false},{"id":"y","dimension":"y","type":"category","categories":names(down),"showTickLabels":false}]);
    m["definition"]["theme"] =
        json!({"grid":{"width":0},"axisLine":{"width":0},"marks":{"heatmap":{"gap":0}}});
    m["definition"]["series"] = json!([{"id":"s","type":"heatmap","x":"x","y":"y","value":"v","colorField":"c","colors":[[1,0,0,1],[0,1,0,1]],"cellWidth":1,"cellHeight":1,"xAxis":"x","yAxis":"y","pane":"main"}]);
    for scale in [1.0, 2.0, 3.0] {
        let mut c = CssChart::new(&m.to_string(), &data, ":root{--space:0px}", 301, 181).unwrap();
        let pixels = c.pixels_scaled(scale).unwrap();
        assert!(
            pixels
                .as_chunks::<4>()
                .0
                .iter()
                .all(|p| *p == [255, 0, 0, 255] || *p == [0, 255, 0, 255]),
            "source color-index cells must not acquire seams"
        );
    }
}

#[test]
fn marker_padding_and_tight_lines_share_a_single_axis_budget() {
    let (mut m, mut data) = fixture();
    let offset = data.len();
    for v in [0.5_f64, 1.5, 2.5, 3.5] {
        data.extend(v.to_le_bytes());
    }
    m["columns"]
        .as_array_mut()
        .unwrap()
        .push(json!({"name":"lineX","kind":"numeric","length":4,"offset":offset,"byteLength":32}));
    m["definition"]["series"][1]["x"] = json!("lineX");
    m["title"] = json!("");
    m["layout"] = json!({"legend":false,"margin":{"left":0,"right":0,"top":0,"bottom":0}});
    m["definition"]["axes"][0]["rangePadding"] = json!(0.05);
    m["definition"]["axes"][0]["tickValues"] = json!([0, 3.5]);
    m["definition"]["series"][0]["type"] = json!("scatter");
    m["definition"]["series"][0]["marker"] = json!({"radius":2,"stroke":{"width":0}});
    // A longer tight line owns the right endpoint. Marker whitespace belongs
    // only to the left endpoint, rather than padding the merged extent twice.
    let mut c = NativeChart::from_snapshot(&m.to_string(), &data, 800, 400).unwrap();
    let p = c.presentation().unwrap();
    let ticks: Vec<_> = p
        .labels
        .iter()
        .filter(|l| {
            l.kind == kvickchart::native::LabelKind::Tick
                && l.axis.as_ref().is_some_and(|a| a.axis_id == "x")
        })
        .collect();
    assert_eq!(ticks.len(), 2);
    assert!((ticks[0].x - 43.0).abs() < 1e-7);
    assert!((ticks[1].x - 800.0).abs() < 1e-7);
}

#[test]
fn scatter_and_line_overlaps_follow_source_series_order() {
    let (mut template, data) = fixture();
    template["title"] = json!("");
    template["layout"]["legend"] = json!(false);
    template["definition"]["theme"] = json!({"grid":{"width":0},"axisLine":{"width":0}});
    template["definition"]["series"][0]["type"] = json!("scatter");
    template["definition"]["series"][0]["color"] = json!([0, 0, 1, 1]);
    template["definition"]["series"][0]["marker"] =
        json!({"radius":8,"stroke":{"width":1,"color":[1,1,1,1]}});
    template["definition"]["series"][1]["y"] = json!("y");
    template["definition"]["series"][1]["color"] = json!([1, 0, 0, 1]);
    template["definition"]["series"][1]["stroke"] = json!({"width":4});
    for reverse in [false, true] {
        let mut m = template.clone();
        if reverse {
            m["definition"]["series"].as_array_mut().unwrap().reverse();
        }
        let mut c = CssChart::new(&m.to_string(), &data, "", 800, 500).unwrap();
        let pixels = c.pixels().unwrap();
        let p = c.native.as_mut().unwrap().presentation().unwrap();
        let center = p
            .panes
            .iter()
            .flat_map(|p| &p.shapes)
            .filter_map(|s| match s {
                kvickchart::native::PresentationShape::Circle { center, .. } => Some(*center),
                _ => None,
            })
            .nth(1)
            .unwrap();
        let slot = c.plot.unwrap();
        let x = (slot.x + center[0]).round() as usize;
        let y = (slot.y + center[1]).round() as usize;
        let pixel = &pixels[(y * 800 + x) * 4..(y * 800 + x) * 4 + 4];
        assert_eq!(
            pixel,
            if reverse {
                &[0, 0, 255, 255]
            } else {
                &[255, 0, 0, 255]
            },
            "later series must remain visible at crossings"
        );
    }
}

#[test]
fn all_mark_presentations_paint_directly() {
    let (mut template, mut data) = fixture();
    for (name, values) in [
        ("open", [1.2f64, 2.8, 1.6, 3.5]),
        ("low", [0.0, 1.0, 0.5, 1.0]),
        ("high", [2.0, 4.0, 3.0, 5.0]),
        ("q1", [0.8, 2.0, 1.0, 2.0]),
        ("q3", [1.5, 3.5, 2.5, 4.5]),
    ] {
        let offset = data.len();
        for value in values {
            data.extend(value.to_le_bytes());
        }
        template["columns"]
            .as_array_mut()
            .unwrap()
            .push(json!({"name":name,"kind":"numeric","length":4,"offset":offset,"byteLength":32}));
    }
    for kind in [
        "line",
        "scatter",
        "bar",
        "area",
        "interval",
        "heatmap",
        "pie",
        "radar",
        "radial",
        "polar-bar",
        "candlestick",
        "ohlc",
        "boxplot",
        "errorbar",
    ] {
        let mut meta = template.clone();
        meta["definition"]["series"]
            .as_array_mut()
            .unwrap()
            .truncate(1);
        let s = &mut meta["definition"]["series"][0];
        s["type"] = json!(kind);
        for (key, column) in [
            ("x2", "z"),
            ("value", "y"),
            ("open", "open"),
            ("low", "low"),
            ("high", "high"),
            ("q1", "q1"),
            ("q3", "q3"),
        ] {
            s[key] = json!(column);
        }
        s["cellWidth"] = json!(0.8);
        s["cellHeight"] = json!(0.8);
        if ["radar", "radial"].contains(&kind) {
            meta["definition"]["axes"][0]["type"] = json!("category");
            meta["definition"]["axes"][0]["categories"] = json!(["A", "B", "C", "D"]);
        }
        let mut chart = CssChart::new(&meta.to_string(), &data, "", 1000, 600).unwrap();
        let pixels = chart.pixels().unwrap_or_else(|e| panic!("{kind}: {e}"));
        assert!(
            pixels
                .as_chunks::<4>()
                .0
                .iter()
                .filter(|p| p[0].abs_diff(p[2]) > 20)
                .count()
                > 10,
            "{kind}: missing colored marks"
        );
        // Round charts have no axes.
        let titled = chart.bounds("#labels .axis-label").is_ok();
        assert_eq!(
            titled,
            !["pie", "radar", "radial"].contains(&kind),
            "{kind}"
        );
        let svg = String::from_utf8(chart.svg().unwrap()).unwrap();
        assert!(
            svg.contains("<use "),
            "{kind}: styled vector labels missing"
        );
        assert!(!svg.contains("<image"), "{kind}: chart was rasterized");
        kvickchart::native::Frame {
            svg,
            width: 1000,
            height: 600,
        }
        .png(1.0)
        .unwrap_or_else(|e| panic!("{kind}: invalid SVG: {e}"));
    }
}

#[test]
fn direct_paint_preserves_clip_and_alpha() {
    use kvickchart::native::{Presentation, PresentationPane, PresentationShape};
    let presentation = Presentation {
        width: 100,
        height: 100,
        background: [1.0; 4],
        labels: vec![],
        panes: vec![PresentationPane {
            clip: [25, 25, 50, 50],
            shapes: vec![PresentationShape::Rect {
                rect: [0.0, 0.0, 100.0, 100.0],
                fill: [1.0, 0.0, 0.0, 0.5],
                stroke: None,
            }],
        }],
    };
    let scene = direct::scene(&presentation);
    let mut renderer = VelloCpuImageRenderer::new(100, 100);
    let mut pixels = Vec::new();
    renderer.render_to_vec(|p| p.append_scene(scene, Affine::IDENTITY), &mut pixels);
    let pixel = |x: usize, y: usize| &pixels[(y * 100 + x) * 4..(y * 100 + x) * 4 + 4];
    assert_eq!(pixel(10, 10), &[255, 255, 255, 255]);
    let middle = pixel(50, 50);
    assert_eq!(middle[0], 255);
    assert!((126..=128).contains(&middle[1]));
    assert_eq!(middle[3], 255);
    assert_eq!(pixel(80, 80), &[255, 255, 255, 255]);
}

#[test]
fn direct_line_ends_match_svg_butt_caps() {
    use kvickchart::native::{
        PathElement, Presentation, PresentationJoin, PresentationPane, PresentationPath,
        PresentationShape, PresentationStroke,
    };
    let presentation = Presentation {
        width: 100,
        height: 100,
        background: [1.0; 4],
        labels: vec![],
        panes: vec![PresentationPane {
            clip: [0, 0, 100, 100],
            shapes: vec![PresentationShape::Path(PresentationPath {
                elements: vec![
                    PathElement::MoveTo(30.0, 50.0),
                    PathElement::LineTo(70.0, 50.0),
                ],
                fill: None,
                stroke: Some(PresentationStroke {
                    color: [0.0, 0.0, 1.0, 1.0],
                    width: 10.0,
                    join: PresentationJoin::Round,
                }),
            })],
        }],
    };
    let scene = direct::scene(&presentation);
    let mut renderer = VelloCpuImageRenderer::new(100, 100);
    let mut pixels = Vec::new();
    renderer.render_to_vec(|p| p.append_scene(scene, Affine::IDENTITY), &mut pixels);
    assert_eq!(
        &pixels[(50 * 100 + 27) * 4..(50 * 100 + 27) * 4 + 4],
        &[255, 255, 255, 255]
    );
    assert_eq!(
        &pixels[(50 * 100 + 35) * 4..(50 * 100 + 35) * 4 + 4],
        &[0, 0, 255, 255]
    );
}

#[test]
fn regular_heatmap_grid_paints_with_missing_values_and_reversed_range() {
    let (mut meta, _) = fixture();
    meta["definition"]["series"] = json!([{"id":"actual","type":"heatmap","x":"x","y":"y","value":"v","xAxis":"x","yAxis":"y","pane":"main","cellWidth":0.8,"cellHeight":1.0}]);
    let data: Vec<u8> = [1.0f64, f64::NAN, 3.0, 4.0]
        .into_iter()
        .flat_map(f64::to_le_bytes)
        .collect();
    for (start, step) in [(0.0, 1.0), (3.0, -1.0)] {
        meta["columns"] = json!([{"name":"x","kind":"range","length":4,"start":start,"step":step},{"name":"y","kind":"range","length":4,"start":0.0,"step":0.0},{"name":"v","kind":"numeric","length":4,"offset":0,"byteLength":32}]);
        let mut chart = CssChart::new(&meta.to_string(), &data, "", 1000, 600).unwrap();
        let pixels = chart.pixels().unwrap();
        assert!(
            pixels
                .as_chunks::<4>()
                .0
                .iter()
                .filter(|p| p[2] > p[0].saturating_add(20))
                .count()
                > 1000
        );
        let p = chart.native.as_mut().unwrap().presentation().unwrap();
        assert_eq!(
            p.panes
                .iter()
                .flat_map(|p| &p.shapes)
                .filter(|s| matches!(s, kvickchart::native::PresentationShape::Tile { .. }))
                .count(),
            3,
            "Missing heatmap value must not produce a cell"
        );
    }
}
#[test]
fn css_variables_change_resolved_title_and_palette() {
    let mut c = chart(
        ":root{--brand:rgb(190,20,90);--title-size:32px}h1{color:var(--brand)}:root{--kvick-series-0:var(--brand)}",
    );
    c.pixels().unwrap();
    assert_eq!(c.resolved("#title", "font-size").unwrap(), "32px");
    let color: csscolorparser::Color = c.resolved("#title", "color").unwrap().parse().unwrap();
    assert!((color.r - 190.0 / 255.0).abs() < 0.01);
    let pixels = c.pixels().unwrap();
    let colored = pixels
        .as_chunks::<4>()
        .0
        .iter()
        .enumerate()
        .filter(|(i, p)| *i / 1000 > 150 && p[0] > 150 && p[1] < 70 && p[2] < 140)
        .count();
    assert!(
        colored > 200,
        "CSS series color must reach actual chart marks"
    );
}
#[test]
fn registered_custom_font_changes_real_text_measurement() {
    let mut a = chart("");
    a.pixels().unwrap();
    let mut b = chart("body{font-family:'IBM Plex Mono'}");
    b.pixels().unwrap();
    assert!(
        b.resolved("#title", "font-family")
            .unwrap()
            .contains("IBM Plex Mono")
    );
    assert!((a.bounds("#title").unwrap().width - b.bounds("#title").unwrap().width).abs() > 3.0);
}
#[test]
fn grid_changes_real_plot_and_legend_positions() {
    let mut c = chart(
        ".chart{display:grid;grid-template-columns:1fr 160px;grid-template-rows:auto 1fr;grid-template-areas:'header header' 'plot legend'}.header{grid-area:header}.legend{grid-area:legend;flex-direction:column}.plot{grid-area:plot}",
    );
    c.pixels().unwrap();
    let plot = c.bounds("#plot").unwrap();
    let legend = c.bounds(".legend").unwrap();
    assert!(plot.width < 850.0);
    assert!(legend.x >= plot.x + plot.width - 1.0);
}

#[test]
fn multiple_panes_keep_independent_axes_and_clipped_marks() {
    let (mut meta, data) = fixture();
    meta["definition"]["axes"] = json!([{"id":"x1","dimension":"x"},{"id":"x2","dimension":"x"},{"id":"y1","dimension":"y","label":"Upper"},{"id":"y2","dimension":"y","label":"Lower"}]);
    meta["definition"]["panes"] = json!([{"id":"upper","xAxes":["x1"],"yAxes":["y1"]},{"id":"lower","xAxes":["x2"],"yAxes":["y2"]}]);
    for (i, pane, x, y) in [(0, "upper", "x1", "y1"), (1, "lower", "x2", "y2")] {
        let s = &mut meta["definition"]["series"][i];
        s["pane"] = json!(pane);
        s["xAxis"] = json!(x);
        s["yAxis"] = json!(y);
    }
    let mut c = CssChart::new(&meta.to_string(), &data, "", 1000, 600).unwrap();
    let pixels = c.pixels().unwrap();
    let presentation = c.native.as_mut().unwrap().presentation().unwrap();
    assert_eq!(presentation.panes.len(), 2);
    let top = presentation.panes[0].clip;
    let bottom = presentation.panes[1].clip;
    assert!(bottom[1] >= top[1] + top[3]);
    for pane in &presentation.panes {
        let [x, y, w, h] = pane.clip;
        let colored = (y..y + h)
            .flat_map(|py| (x..x + w).map(move |px| (py * 1000 + px) as usize * 4))
            .filter(|&i| pixels[i].abs_diff(pixels[i + 2]) > 30)
            .count();
        assert!(colored > 100);
    }
    assert!(presentation.labels.iter().any(|l| l.text == "Upper"));
    assert!(presentation.labels.iter().any(|l| l.text == "Lower"));
    let p = c.plot.unwrap();
    c.zoom(p.x + 500.0, p.y + f64::from(top[1] + top[3] / 2), 0.5)
        .unwrap();
    c.pixels().unwrap();
}
#[test]
fn rust_events_change_chart_and_css_state_without_js() {
    let mut c = chart("");
    let before = c.png().unwrap();
    let p = c.plot.unwrap();
    c.zoom(p.x + p.width * 0.5, p.y + p.height * 0.5, 0.5)
        .unwrap();
    assert_ne!(before, c.png().unwrap());
    c.reset();
    assert_eq!(before, c.png().unwrap());
    let r = c.bounds("#legend-0").unwrap();
    assert_eq!(
        c.legend_hit(r.x + r.width * 0.5, r.y + r.height * 0.5),
        Some(0)
    );
    c.toggle(0);
    assert_ne!(before, c.png().unwrap());
    assert_eq!(c.resolved("#legend-0", "opacity").unwrap(), "0.3");
}
/// The middle pixel of a page of 400 by 200, after it went through a PNG file.
fn center_pixel(html: &str) -> [u8; 4] {
    let mut doc = HtmlDocument::from_html(html, config(400, 200));
    doc.resolve_at_time_origin();
    let mut pixels = Vec::new();
    VelloCpuImageRenderer::new(400, 200).render_to_vec(
        |p| blitz_paint::paint_scene(p, &mut doc, 1.0, 400, 200, 0, 0),
        &mut pixels,
    );
    let png = encode(&pixels, 400, 200).unwrap();
    let mut reader = png::Decoder::new(std::io::Cursor::new(png))
        .read_info()
        .unwrap();
    let mut buf = vec![0; reader.output_buffer_size().unwrap()];
    reader.next_frame(&mut buf).unwrap();
    buf.as_chunks().0[100 * 400 + 200]
}
#[test]
fn scripts_are_not_executed() {
    let pixel = center_pixel(
        "<html><style>html,body{margin:0;width:100%;height:100%;background:white}</style><body><script>document.body.style.background='red';throw Error('executed')</script></body></html>",
    );
    assert_eq!(pixel, [255, 255, 255, 255]);
}
#[test]
fn transparent_png_has_straight_alpha() {
    let pixel = center_pixel(
        "<html><style>html,body{margin:0;width:100%;height:100%;background:transparent}div{position:absolute;inset:0;background:rgba(200,0,0,0.5)}</style><body><div></div></body></html>",
    );
    assert!((i32::from(pixel[0]) - 200).abs() <= 2, "{pixel:?}");
    assert!((i32::from(pixel[3]) - 128).abs() <= 1, "{pixel:?}");
}

#[test]
fn scaled_output_keeps_logical_layout_and_paints_native_annotations() {
    let (mut meta, data) = fixture();
    meta["presentation"] = json!({"labels":[{"position":{"x":0.5,"y":0.5},"text":"Cell <&> label","kind":"cell","size":20,"color":[1,0,0,1]}],"lines":[{"start":{"x":0.2,"y":0.2},"end":{"x":0.8,"y":0.8},"color":[0,0,1,1],"width":2}]});
    let mut chart = CssChart::new(
        &meta.to_string(),
        &data,
        ".cell-label{font-family:'IBM Plex Mono'}",
        420,
        240,
    )
    .unwrap();
    let red_pixels = |pixels: &[u8]| {
        pixels
            .as_chunks::<4>()
            .0
            .iter()
            .filter(|p| p[0] > 160 && p[1] < 80 && p[2] < 80)
            .count()
    };
    let red_1 = red_pixels(&chart.pixels_scaled(1.0).unwrap());
    let red_2 = red_pixels(&chart.pixels_scaled(2.0).unwrap());
    assert!(
        red_1 > 10 && red_2 > red_1 * 5 / 2,
        "glyphs must scale with output DPI: {red_1} -> {red_2}"
    );
    let png = chart.png_scaled(2.0).unwrap();
    assert_eq!(&png[16..20], &840u32.to_be_bytes());
    assert_eq!(&png[20..24], &480u32.to_be_bytes());
    assert!(chart.bounds(".cell-label").unwrap().width > 10.0);
    assert_eq!(chart.last_metrics["svg_parses"], 0);
    let old = chart.bounds("#plot").unwrap();
    chart.png_scaled(1.0).unwrap();
    let new = chart.bounds("#plot").unwrap();
    // Device-pixel text hinting can change a logical line box by one pixel.
    for (a, b) in [
        (old.x, new.x),
        (old.y, new.y),
        (old.width, new.width),
        (old.height, new.height),
    ] {
        assert!(
            (a - b).abs() <= 1.1,
            "DPI changed logical layout: {a} -> {b}"
        );
    }
}

#[test]
fn malformed_native_snapshots_return_errors_before_html_composition() {
    let (base, data) = fixture();
    for pointer in [
        "/layout",
        "/definition/theme",
        "/definition/series",
        "/definition/series/0/id",
    ] {
        let mut invalid = base.clone();
        if pointer == "/definition/theme" {
            invalid["definition"]["theme"] = json!(false);
        } else {
            *invalid.pointer_mut(pointer).unwrap() = json!(false);
        }
        assert!(
            CssChart::new(&invalid.to_string(), &data, "", 420, 240).is_err(),
            "{pointer}"
        );
    }
}

#[test]
fn hidden_legend_entries_keep_their_mark_geometry() {
    let (mut meta, data) = fixture();
    meta["definition"]["series"][0]["showLegend"] = json!(false);
    let mut chart = CssChart::new(&meta.to_string(), &data, "", 640, 360).unwrap();
    chart.png().unwrap();
    assert!(chart.bounds("#legend-0").is_err());
    assert!(chart.bounds("#legend-1").is_ok());
    assert_eq!(chart.native.as_ref().unwrap().series().len(), 2);
}

#[test]
fn native_batch_preserves_order_matches_serial_and_reuses_workers() {
    let (metadata, data) = fixture();
    let text = metadata.to_string();
    let mut serial = CssChart::new(&text, &data, "", 420, 240).unwrap();
    let expected = serial.png().unwrap();
    let jobs: Vec<_> = (0..12)
        .map(|_| RenderJob {
            metadata: &text,
            data: &data,
            css: "",
            width: 420,
            height: 240,
            scale: 1.0,
        })
        .collect();
    let mut pool = BatchRenderer::new(3, 128).unwrap();
    let first = pool.render(&jobs);
    assert_eq!(first.images.len(), 12);
    for png in first.images {
        assert_eq!(png.unwrap(), expected);
    }
    assert!(first.metrics["peak_concurrent_jobs"].as_u64().unwrap() > 1);
    assert!(
        first.metrics["peak_estimated_working_bytes"]
            .as_u64()
            .unwrap()
            <= 128 * 1024 * 1024
    );
    // On a busy computer a worker can get no job, so it has nothing to reuse yet.
    let used: Vec<_> = first.metrics["jobs"]
        .as_array()
        .unwrap()
        .iter()
        .map(|m| &m["worker"])
        .collect();
    let next = pool.render(&jobs);
    assert!(
        next.metrics["jobs"]
            .as_array()
            .unwrap()
            .iter()
            .all(|m| m["reused_renderer"] == true || !used.contains(&&m["worker"]))
    );
}

#[test]
fn native_batch_bounds_working_memory_and_keeps_job_errors_separate() {
    let (metadata, data) = fixture();
    let text = metadata.to_string();
    let jobs = [
        RenderJob {
            metadata: &text,
            data: &data,
            css: "",
            width: 1920,
            height: 800,
            scale: 3.,
        },
        RenderJob {
            metadata: &text,
            data: &data,
            css: "",
            width: 420,
            height: 240,
            scale: 1.,
        },
    ];
    let mut pool = BatchRenderer::new(2, 32).unwrap();
    let result = pool.render(&jobs);
    assert!(
        result.images[0]
            .as_ref()
            .err()
            .unwrap()
            .contains("working-memory")
    );
    assert!(result.images[1].is_ok());
    assert!(
        result.metrics["peak_estimated_working_bytes"]
            .as_u64()
            .unwrap()
            <= 32 * 1024 * 1024
    );
    assert!(BatchRenderer::new(0, 512).is_err());
}

#[test]
fn reused_rgba_buffer_does_not_leak_previous_opaque_pixels() {
    let (metadata, data) = fixture();
    let text = metadata.to_string();
    let opaque = RenderJob {
        metadata: &text,
        data: &data,
        css: ":root{--background:#0000ff}",
        width: 420,
        height: 240,
        scale: 1.,
    };
    let mut meta = metadata.clone();
    meta["definition"]["theme"]["background"] = json!([0, 0, 0, 0]);
    let transparent = meta.to_string();
    let css = "html,body,.plot{background:transparent}";
    let mut single = CssChart::new(&transparent, &data, css, 420, 240).unwrap();
    let expected = single.png().unwrap();
    let mut pool = BatchRenderer::new(1, 128).unwrap();
    pool.render(&[opaque]);
    let result = pool.render(&[RenderJob {
        metadata: &transparent,
        data: &data,
        css,
        width: 420,
        height: 240,
        scale: 1.,
    }]);
    assert_eq!(result.images.into_iter().next().unwrap().unwrap(), expected);
    assert_eq!(result.metrics["jobs"][0]["reused_renderer"], true);
}

#[test]
fn physical_dimension_cannot_wrap_the_cpu_canvas() {
    assert_eq!(output_size(8192, 80, 7.), Ok((57344, 560)));
    assert!(output_size(8192, 80, 8.).is_err());
}

#[test]
fn measured_date_axes_fit_rotations_custom_fonts_and_narrow_canvases() {
    use kvickchart::native::LabelKind;
    for (side, angle, width, css) in [
        ("bottom", -45.0, 1920, ""),
        ("bottom", 30.0, 1920, ""),
        ("bottom", -45.0, 420, ""),
        (
            "bottom",
            45.0,
            600,
            ".tick{font-family:'IBM Plex Mono';font-size:20px}",
        ),
        ("top", -45.0, 600, ""),
        ("bottom", 0.0, 420, ""),
    ] {
        let (mut m, data) = fixture();
        let x = &mut m["definition"]["axes"][0];
        x["tickValues"] = json!((0..32).collect::<Vec<_>>());
        x["tickLabels"] = json!(
            (0..32)
                .map(|i| if i == 31 {
                    "2026-11-01".into()
                } else {
                    format!("2026-10-{:02}", i + 1)
                })
                .collect::<Vec<String>>()
        );
        x["side"] = json!(side);
        m["initialState"] = json!({"axisDomains":{"x":{"source":"fixed","domain":[0,31]}}});
        let css =
            format!("{css}.kvick-axis-tick-label[data-axis-id=x]{{--kvick-tick-angle:{angle}deg}}");
        let mut chart = CssChart::new(&m.to_string(), &data, &css, width, 440).unwrap();
        let first = chart.png().unwrap();
        assert_eq!(
            first,
            chart.png().unwrap(),
            "text fitting must be stable across frames"
        );
        let mut presentation = chart.native.as_mut().unwrap().presentation().unwrap();
        for label in &mut presentation.labels {
            if label.kind == LabelKind::Tick
                && label.axis.as_ref().is_some_and(|a| a.axis_id == "x")
            {
                label.angle = angle;
            }
        }
        let font: f64 = chart
            .resolved("#tick-probe", "font-size")
            .unwrap()
            .trim_end_matches("px")
            .parse()
            .unwrap();
        let mut fitted = labels::LabelLayout::new(&presentation.labels, font);
        fitted
            .measure(chart.doc.as_ref().unwrap(), &presentation.labels, 4.0)
            .unwrap();
        let mut ticks = Vec::new();
        let mut title = None;
        for (label, p) in presentation.labels.iter().zip(&fitted.placed) {
            let Some(axis) = &label.axis else {
                continue;
            };
            if p.visible {
                assert!(
                    p.bounds.x0 >= -0.1 && p.bounds.x1 <= width as f64 - 24.0 + 0.1,
                    "text clipped horizontally: {:?}",
                    p.bounds
                );
                assert!(
                    p.bounds.y0 >= -0.1 && p.bounds.y1 <= chart.plot.unwrap().height + 0.1,
                    "text clipped vertically: {:?}",
                    p.bounds
                );
            }
            if axis.axis_id != "x" {
                continue;
            }
            if label.kind == LabelKind::Axis {
                title = Some(p.bounds);
                continue;
            }
            if !p.visible {
                continue;
            }
            let [_, y, _, h] = axis.plot;
            if side == "bottom" {
                assert!(p.bounds.y0 >= y + h + 3.0, "date intrudes into marks");
            } else {
                assert!(p.bounds.y1 <= y - 3.0, "top date intrudes into marks");
            }
            ticks.push((label.text.clone(), p.bounds, p.clone()));
        }
        assert_eq!(ticks.first().unwrap().0, "2026-10-01");
        assert_eq!(ticks.last().unwrap().0, "2026-11-01");
        if width == 1920 && angle == 30.0 {
            assert_eq!(
                ticks.len(),
                32,
                "monthly report must retain daily dates at +30 degrees"
            );
        }
        if width == 420 {
            assert!(ticks.len() < 32 && ticks.len() >= 3);
        }
        for pair in ticks.windows(2) {
            assert!(
                !pair[0].2.overlaps(&pair[1].2, 4.0),
                "rotated date labels overlap"
            );
        }
        let title = title.unwrap();
        if side == "bottom" {
            assert!(title.y0 >= ticks.iter().map(|(_, b, _)| b.y1).fold(0.0, f64::max) + 7.9);
        } else {
            assert!(
                title.y1
                    <= ticks
                        .iter()
                        .map(|(_, b, _)| b.y0)
                        .fold(f64::INFINITY, f64::min)
                        - 7.9
            );
        }
    }
}

#[test]
fn pale_legend_swatches_keep_readable_text_and_their_series_palette() {
    let mut chart = chart(".legend-item{color:#f0f0f0}");
    chart.png().unwrap();
    let text: csscolorparser::Color = chart
        .resolved(".legend-label", "color")
        .unwrap()
        .parse()
        .unwrap();
    let swatch: csscolorparser::Color = chart
        .resolved(".swatch", "border-top-color")
        .unwrap()
        .parse()
        .unwrap();
    assert!(text.r < 0.2 && text.g < 0.2 && text.b < 0.2);
    assert!((swatch.r - 240.0 / 255.0).abs() < 0.01);
    let presentation = chart.native.as_mut().unwrap().presentation().unwrap();
    let own = kvickchart::native::NativeChart::default_series_color(0);
    assert!(
        presentation
            .panes
            .iter()
            .flat_map(|p| &p.shapes)
            .any(|s| match s {
                kvickchart::native::PresentationShape::Path(p) => p.stroke.is_some_and(|s| s
                    .color
                    .iter()
                    .zip(own)
                    .all(|(a, b)| (a - b).abs() < 0.01)),
                _ => false,
            }),
        "legend readability must not recolor the underlying series"
    );
}

#[test]
fn x_axis_density_preserves_every_categorical_row_label() {
    let (mut m, data) = fixture();
    let y = &mut m["definition"]["axes"][1];
    y["type"] = json!("category");
    y["categories"] = json!((0..15).map(|i| format!("T{i:02}")).collect::<Vec<_>>());
    y["tickValues"] = json!((0..15).collect::<Vec<_>>());
    y["tickLabels"] = y["categories"].clone();
    let mut chart = CssChart::new(
        &m.to_string(),
        &data,
        ".kvick-axis-tick-label[data-axis-id=y]{font-size:9px}",
        500,
        360,
    )
    .unwrap();
    chart.png().unwrap();
    let p = chart.native.as_mut().unwrap().presentation().unwrap();
    let mut fitted = labels::LabelLayout::new(&p.labels, 14.0);
    fitted
        .measure(chart.doc.as_ref().unwrap(), &p.labels, 4.0)
        .unwrap();
    let rows: Vec<_> = p
        .labels
        .iter()
        .zip(&fitted.placed)
        .filter(|(label, _)| {
            label.kind == kvickchart::native::LabelKind::Tick
                && label.axis.as_ref().is_some_and(|a| a.axis_id == "y")
        })
        .collect();
    assert_eq!(rows.len(), 15);
    assert!(
        rows.iter().all(|(_, p)| p.visible),
        "Y-axis row identities must remain visible"
    );
}

#[test]
fn default_axes_join_at_each_corner_and_explicit_insets_remain_supported() {
    for (x_side, y_side) in [
        ("bottom", "left"),
        ("bottom", "right"),
        ("top", "left"),
        ("top", "right"),
    ] {
        for inset in [None, Some(4)] {
            let (mut m, data) = fixture();
            m["title"] = json!("");
            m["layout"] = json!({"fontSize":12,"legend":false,"margin":{"left":20,"right":20,"top":20,"bottom":20}});
            m["definition"]["theme"] = json!({"background":[1,1,1,1],"grid":{"width":0},"axisLine":{"width":1,"color":[1,0,0,1],"tickLength":0}});
            if let Some(inset) = inset {
                m["definition"]["theme"]["axisLine"]["inset"] = json!(inset);
            }
            m["definition"]["axes"][0]["side"] = json!(x_side);
            m["definition"]["axes"][1]["side"] = json!(y_side);
            for series in m["definition"]["series"].as_array_mut().unwrap() {
                series["opacity"] = json!(0);
            }
            let mut native = NativeChart::from_snapshot(&m.to_string(), &data, 200, 160).unwrap();
            let p = native.presentation().unwrap();
            let [x, y, w, h] = p.panes[0].clip;
            for scale in [1, 2, 3] {
                let width = 200 * scale;
                let mut renderer = VelloCpuImageRenderer::new(width, 160 * scale);
                let mut rgba = Vec::new();
                renderer.render_to_vec(
                    |s| s.append_scene(direct::scene(&p), Affine::scale(scale as f64)),
                    &mut rgba,
                );
                let x = if y_side == "left" {
                    x * scale
                } else {
                    (x + w) * scale - scale
                };
                let y = if x_side == "top" {
                    y * scale
                } else {
                    (y + h) * scale - scale
                };
                for yy in y..y + scale {
                    for xx in x..x + scale {
                        let i = ((yy * width + xx) * 4) as usize;
                        let red = rgba[i] > 245 && rgba[i + 1] < 10 && rgba[i + 2] < 10;
                        assert_eq!(
                            red,
                            inset.is_none(),
                            "axis corner {x_side}/{y_side}, scale{scale}, inset{inset:?} at{xx},{yy}"
                        );
                    }
                }
            }
        }
    }
}

#[test]
fn shared_css_palette_is_independent_of_legend_and_preserves_explicit_paint() {
    let (metadata, data) = fixture();
    for legend in [true, false] {
        let mut m = metadata.clone();
        m["layout"]["legend"] = json!(legend);
        m["definition"]["series"][0]["showLegend"] = json!(false);
        m["definition"]["series"][1]["color"] = json!([0.0, 1.0, 0.0, 1.0]);
        let mut c = CssChart::new(
            &m.to_string(),
            &data,
            ":root{--kvick-series-0:red;--kvick-series-1:blue}.legend-item{color:black}",
            1000,
            600,
        )
        .unwrap();
        c.pixels().unwrap();
        let presentation = c.native.as_mut().unwrap().presentation().unwrap();
        let colors: Vec<_> = presentation
            .panes
            .iter()
            .flat_map(|p| &p.shapes)
            .filter_map(|s| match s {
                kvickchart::native::PresentationShape::Path(p) => p.stroke.map(|s| s.color),
                _ => None,
            })
            .collect();
        assert!(
            colors.contains(&[1.0, 0.0, 0.0, 1.0]),
            "hidden legend series must use CSS palette"
        );
        assert!(
            colors.contains(&[0.0, 1.0, 0.0, 1.0]),
            "explicit series paint must win"
        );
    }
}

#[test]
fn presentation_css_uses_shared_hooks_and_rotation() {
    let mut c = chart(
        ".kvick-axis-tick-label[data-side=bottom]{font-size:19px;--kvick-tick-angle:30deg}.kvick-axis-label{font-size:23px}",
    );
    c.pixels().unwrap();
    assert_eq!(
        c.resolved(
            "#labels .kvick-axis-tick-label[data-side=bottom]",
            "font-size"
        )
        .unwrap(),
        "19px"
    );
    assert!(
        c.resolved(
            "#labels .kvick-axis-tick-label[data-side=bottom]",
            "transform"
        )
        .unwrap()
        .contains("0.866")
    );
    assert_eq!(
        c.resolved(".kvick-axis-label", "font-size").unwrap(),
        "23px"
    );
}

#[test]
fn css_theme_changes_update_paint_without_resetting_navigation_or_visibility() {
    let mut c = chart(":root{--kvick-series-0:red}");
    c.pixels().unwrap();
    c.toggle(1);
    c.zoom(350.0, 220.0, 1.4).unwrap();
    let before = c
        .native
        .as_mut()
        .unwrap()
        .presentation()
        .unwrap()
        .labels
        .iter()
        .map(|l| l.text.clone())
        .collect::<Vec<_>>();
    c.css = ":root{--kvick-series-0:blue}".into();
    c.pixels().unwrap();
    assert_eq!(
        before,
        c.native
            .as_mut()
            .unwrap()
            .presentation()
            .unwrap()
            .labels
            .iter()
            .map(|l| l.text.clone())
            .collect::<Vec<_>>()
    );
    assert!(!c.native.as_ref().unwrap().series()[1].2);
    let presentation = c.native.as_mut().unwrap().presentation().unwrap();
    assert!(
        presentation
            .panes
            .iter()
            .flat_map(|p| &p.shapes)
            .any(|s| match s {
                kvickchart::native::PresentationShape::Path(p) =>
                    p.stroke.is_some_and(|s| s.color == [0.0, 0.0, 1.0, 1.0]),
                _ => false,
            })
    );
}

#[test]
fn malformed_frame_metadata_returns_errors_before_html_generation() {
    let (metadata, data) = fixture();
    for axes in [
        json!(null),
        json!([]),
        json!([{"id":"x","dimension":"z"}]),
        json!([{"id":"x","dimension":"x"},{"id":"x","dimension":"y"}]),
    ] {
        let mut m = metadata.clone();
        m["definition"]["axes"] = axes;
        assert!(CssChart::new(&m.to_string(), &data, "", 1000, 600).is_err());
    }
}

#[test]
fn frame_measurement_needs_no_source_columns_and_matches_rendered_plot_slot() {
    let (metadata, data) = fixture();
    let text = metadata.to_string();
    let measured = CssChart::new(&text, &[], ".legend{padding:9px}", 1000, 600)
        .unwrap()
        .measure_layout()
        .unwrap();
    let mut rendered = CssChart::new(&text, &data, ".legend{padding:9px}", 1000, 600).unwrap();
    rendered.png().unwrap();
    assert_eq!(measured["plot"], rendered.last_metrics["plot"]);
}

#[test]
fn chart_scoped_background_token_reaches_canvas_and_explicit_paint_still_wins() {
    let mut c = chart(".kvick-chart{--kvick-background:#123456}");
    c.pixels().unwrap();
    let expected: [f32; 4] = serde_json::from_value(linear_css("#123456").unwrap()).unwrap();
    assert_eq!(
        c.native
            .as_mut()
            .unwrap()
            .presentation()
            .unwrap()
            .background,
        expected
    );
    let (mut m, data) = fixture();
    m["definition"]["theme"]["background"] = json!([1, 1, 1, 1]);
    let mut c = CssChart::new(
        &m.to_string(),
        &data,
        ".kvick-chart{--kvick-background:#123456}",
        1000,
        600,
    )
    .unwrap();
    c.pixels().unwrap();
    assert_eq!(
        c.native
            .as_mut()
            .unwrap()
            .presentation()
            .unwrap()
            .background,
        [1.0, 1.0, 1.0, 1.0]
    );
}

#[test]
fn a_transparent_background_keeps_the_text_dark() {
    let (mut m, data) = fixture();
    for (background, foreground) in [([0, 0, 0, 0], "#20252b"), ([0, 0, 0, 1], "#eeeeee")] {
        m["definition"]["theme"]["background"] = json!(background);
        let chart = CssChart::new(&m.to_string(), &data, "", 1000, 600).unwrap();
        assert!(chart.html().contains(&format!("--foreground:{foreground}")));
    }
}

#[test]
fn styled_svg_reuses_png_layout_fonts_and_rotation() {
    let css = ":root{--background:#f5f7fa;--foreground:#123456;--space:9px}\
        body{font-family:'Noto Sans'} .legend{gap:15px;padding:11px}\
        .kvick-axis-tick-label{font-size:19px;color:#b32145}\
        .kvick-axis-tick-label[data-side=bottom]{--kvick-tick-angle:30deg}";
    let mut c = chart(css);
    let png = c.png().unwrap();
    let png_metrics = c.last_metrics.clone();
    let svg = String::from_utf8(c.svg().unwrap()).unwrap();
    assert!(svg.contains("<use "));
    assert!(svg.contains("<clipPath"));
    assert!(svg.contains("#b32145"));
    assert!(
        !svg.contains("<text"),
        "glyphs must not depend on external font resolution"
    );
    assert!(!svg.contains("<foreignObject"));
    assert!(
        !svg.contains("<image"),
        "ordinary charts must remain fully vector"
    );
    assert_eq!(png_metrics["plot"], c.last_metrics["plot"]);
    assert_eq!(png_metrics["data_rects"], c.last_metrics["data_rects"]);
    assert_eq!(png_metrics["label_layout"], c.last_metrics["label_layout"]);
    // Use an independent SVG consumer, not the scene exporter, to validate output.
    let rendered = kvickchart::native::Frame {
        svg,
        width: 1000,
        height: 600,
    }
    .png(1.0)
    .unwrap();
    let decode = |bytes: &[u8]| {
        let mut reader = png::Decoder::new(std::io::Cursor::new(bytes))
            .read_info()
            .unwrap();
        let mut data = vec![0u8; reader.output_buffer_size().unwrap()];
        let info = reader.next_frame(&mut data).unwrap();
        data.truncate(info.buffer_size());
        data
    };
    let (a, b) = (decode(&png), decode(&rendered));
    assert_eq!(a.len(), b.len());
    let mean = a
        .iter()
        .zip(&b)
        .map(|(a, b)| a.abs_diff(*b) as u64)
        .sum::<u64>() as f64
        / a.len() as f64;
    assert!(
        mean < 2.0,
        "SVG and PNG must agree visually: mean channel error {mean}"
    );
}

#[test]
fn styled_svg_closes_nested_opacity_groups_and_deduplicates_glyphs() {
    let mut c = chart(".chart{opacity:0.6} .legend{opacity:0.5}");
    let svg = String::from_utf8(c.svg().unwrap()).unwrap();
    assert!(svg.contains("opacity=\"0.6"));
    assert_eq!(svg.matches("<g ").count(), svg.matches("</g>").count());
    assert!(svg.matches("<use ").count() > svg.matches("<path id=\"glyph").count());
    kvickchart::native::Frame {
        svg,
        width: 1000,
        height: 600,
    }
    .png(1.0)
    .unwrap();
}

#[test]
fn styled_svg_batch_matches_serial_and_preserves_png_export() {
    let (metadata, data) = fixture();
    let text = metadata.to_string();
    let css = "body{font-family:'IBM Plex Mono'} :root{--foreground:purple}";
    let job = RenderJob {
        metadata: &text,
        data: &data,
        css,
        width: 600,
        height: 300,
        scale: 1.0,
    };
    let mut pool = BatchRenderer::new(1, 128).unwrap();
    let svg = pool.render_svg(&[job]);
    let mut c = CssChart::new(&text, &data, css, 600, 300).unwrap();
    assert_eq!(svg.images[0].as_ref().unwrap(), &c.svg().unwrap());
    let png = pool.render(&[RenderJob {
        metadata: &text,
        data: &data,
        css,
        width: 600,
        height: 300,
        scale: 1.0,
    }]);
    assert!(png.images[0].as_ref().unwrap().starts_with(b"\x89PNG"));
}

#[test]
fn styled_svg_preserves_css_gradients_rounded_borders_and_shadows() {
    let css = ".header{background:linear-gradient(90deg,red,blue);border:2px solid green;border-radius:8px;box-shadow:0 2px 3px #0008;padding:8px} .title{color:white;font-weight:700}";
    let mut c = chart(css);
    let svg = String::from_utf8(c.svg().unwrap()).unwrap();
    assert!(svg.contains("<linearGradient"));
    assert!(svg.contains("<feGaussianBlur"));
    assert!(svg.contains("#008000"));
    assert!(!svg.contains("<image"));
    kvickchart::native::Frame {
        svg,
        width: 1000,
        height: 600,
    }
    .png(1.0)
    .unwrap();
}

#[test]
fn png_rows_use_the_filter_that_leaves_most_zeros() {
    let picture = |color: fn(usize, usize) -> u8| -> Vec<u8> {
        (0..64 * 64)
            .flat_map(|i| [color(i % 64, i / 64), 0, 0, 255])
            .collect()
    };
    let columns = picture(|x, _| x as u8 * 3);
    let rows = picture(|_, y| y as u8 * 3);
    assert!(matches!(row_filter(&columns, 64 * 4), png::Filter::Up));
    assert!(matches!(row_filter(&rows, 64 * 4), png::Filter::Sub));
}

#[test]
fn a_legend_names_slices_in_their_colors() {
    let (mut m, data) = fixture();
    m["title"] = json!("");
    m["definition"]["series"]
        .as_array_mut()
        .unwrap()
        .truncate(1);
    m["definition"]["series"][0]["type"] = json!("pie");
    m["definition"]["axes"][0]["type"] = json!("category");
    m["definition"]["axes"][0]["categories"] =
        json!(["A", "B", "C", {"id": "d", "label": "D <d>"}]);
    let fills = |c: &mut CssChart| -> Vec<[f32; 4]> {
        let presentation = c.native.as_mut().unwrap().presentation().unwrap();
        assert!(presentation.labels.is_empty());
        let shapes = presentation.panes.iter().flat_map(|pane| &pane.shapes);
        shapes
            .filter_map(|shape| match shape {
                kvickchart::native::PresentationShape::Path(path) => path.fill,
                _ => None,
            })
            .collect()
    };
    let near = |a: [f32; 4], b: [f32; 4]| a.iter().zip(b).all(|(a, b)| (a - b).abs() < 0.01);
    for (name, css, change) in [
        ("default", "", json!({})),
        (
            "stylesheet",
            ":root{--kvick-series-0:#111;--kvick-series-1:#00f;--kvick-series-3:#f00}",
            json!({}),
        ),
        (
            "a short palette",
            "",
            json!({"theme": {"palette": [[1, 0, 0, 1], [0, 1, 0, 1]]}}),
        ),
        ("dark", "", json!({"theme": {"background": [0, 0, 0, 1]}})),
        ("own", "", json!({"colors": [[1, 0, 1, 1], [0, 1, 1, 1]]})),
    ] {
        let mut m = m.clone();
        if let Some(theme) = change.get("theme") {
            m["definition"]["theme"] = theme.clone();
        }
        if let Some(colors) = change.get("colors") {
            m["definition"]["series"][0]["colors"] = colors.clone();
        }
        let mut c = CssChart::new(&m.to_string(), &data, css, 600, 400).unwrap();
        c.png().unwrap();
        let fills = fills(&mut c);
        for i in 0..4 {
            let swatch = c
                .resolved(&format!("#slice-{i} .swatch"), "background-color")
                .unwrap();
            let swatch = rgba(&linear_css(&swatch).unwrap()).unwrap();
            assert!(
                fills.iter().any(|fill| near(*fill, swatch)),
                "{name}: the name of slice {i} has another color than the slice"
            );
        }
        let text = c.html();
        assert!(text.contains("D &lt;d&gt;") && !text.contains("id=\"legend-0\""));
        assert_eq!(c.legend_hit(300.0, 20.0), None, "slices cannot be hidden");
    }
}

#[test]
fn a_long_legend_leaves_the_chart_most_of_the_picture() {
    let (mut pie, data) = fixture();
    pie["definition"]["series"]
        .as_array_mut()
        .unwrap()
        .truncate(1);
    pie["definition"]["series"][0]["type"] = json!("pie");
    pie["definition"]["axes"][0]["type"] = json!("category");
    pie["definition"]["axes"][0]["categories"] =
        (0..60).map(|i| format!("Country number {i}")).collect();
    let (mut lines, _) = fixture();
    let line = lines["definition"]["series"][0].clone();
    lines["definition"]["series"] = (0..60)
        .map(|i| {
            let mut line = line.clone();
            line["id"] = json!(format!("line {i}"));
            line["label"] = json!(format!("Country number {i}"));
            line
        })
        .collect();
    for (kind, mut meta) in [("pie", pie), ("lines", lines)] {
        for position in ["top", "bottom", "right", "left"] {
            meta["layout"]["legendPosition"] = json!(position);
            let mut c = CssChart::new(&meta.to_string(), &data, "", 620, 380).unwrap();
            c.png().unwrap();
            let plot = c.bounds("#plot").unwrap();
            let legend = c.bounds(".legend").unwrap();
            let beside = ["right", "left"].contains(&position);
            let least = if beside { 290.0 } else { 195.0 };
            assert!(plot.height >= least, "{kind}, {position}: {plot:?}");
            assert!(plot.y + plot.height <= 380.0, "{kind}, {position}");
            assert!(
                legend.y + legend.height <= 380.0,
                "{kind}, {position}: {legend:?}"
            );
            let text = c.doc.as_ref().unwrap();
            let text = text
                .get_node(text.query_selector(".legend").unwrap().unwrap())
                .unwrap()
                .text_content();
            let shown = text.matches("Country number").count();
            assert!((8..40).contains(&shown), "{kind}, {position}: {shown}");
            assert!(
                text.ends_with(&format!("and {} more", 60 - shown)),
                "{kind}, {position}: {text}"
            );
            let measured = CssChart::new(&meta.to_string(), &[], "", 620, 380)
                .and_then(|c| c.measure_layout());
            if let Ok(measured) = measured {
                assert_eq!(measured["plot"]["height"], json!(plot.height));
            }
        }
    }
}
