//! GPU-ready scene construction, mark geometry, and clipping.

use super::*;

pub(super) fn native_empty_prepared_scene(metrics: RenderMetrics) -> PreparedScene {
    PreparedScene {
        palette: PaletteUniforms {
            colors: [[0.0; 4]; PALETTE_CAPACITY],
        },
        solid_vertices: Vec::new(),
        grid_solid_len: 0,
        overlay_solid_len: 0,
        layer_ranges: Vec::new(),
        draw_groups: Vec::new(),
        line_segments: Vec::new(),
        compact_line_segments: Vec::new(),
        line_draws: Vec::new(),
        raw_points: 0,
        line_uniforms: LineUniforms {
            viewport: [metrics.width as f32, metrics.height as f32],
            scale: [1.0, 1.0],
            translate: [0.0, 0.0],
            _padding: [0.0, 0.0],
        },
        marker_instances: Vec::new(),
        marker_uniforms: MarkerUniforms {
            viewport: [metrics.width as f32, metrics.height as f32],
            translate: [0.0, 0.0],
        },
        clear_color: wgpu::Color {
            r: 1.0,
            g: 1.0,
            b: 1.0,
            a: 1.0,
        },
        plot_area: [0, 0, metrics.width.max(1), metrics.height.max(1)],
    }
}

pub(super) fn native_prepared_scene(
    layout: &NativePreparedLayout,
    data_store: &DataStore,
    metrics: RenderMetrics,
) -> KvickResult<PreparedScene> {
    let theme = &layout.theme;
    let mut palette = PaletteUniforms {
        colors: [[0.0; 4]; PALETTE_CAPACITY],
    };
    for (series_index, series) in layout.series.iter().enumerate().take(PALETTE_CAPACITY) {
        if let Some(color) = series.color_override {
            palette.colors[series_index] = color;
        }
    }
    let mut solid_vertices = Vec::new();
    let mut line_segments = Vec::new();
    let mut compact_line_segments = Vec::new();
    let mut line_draws = Vec::new();
    let mut marker_instances = Vec::new();
    let raw_points = layout.series.iter().map(|series| series.length).sum();
    let mut layer_ranges = vec![
        LayerSceneRange {
            solid: 0..0,
            line: 0..0,
            compact_line: 0..0,
            marker: 0..0,
        };
        layout.series.len()
    ];
    let mut draw_groups = Vec::with_capacity(layout.panes.len());
    let device_pixel_ratio = f64::from(metrics.device_pixel_ratio);

    for pane in &layout.panes {
        let grid_start = solid_vertices.len();
        native_add_pane_grid_overlay(layout, pane, metrics, theme, &mut solid_vertices);
        let grid_solid = grid_start..solid_vertices.len();

        let overlay_start = solid_vertices.len();
        native_add_pane_axis_overlay(layout, pane, metrics, theme, &mut solid_vertices);
        let overlay_solid = overlay_start..solid_vertices.len();

        let data_solid_start = solid_vertices.len();
        let line_start = line_segments.len();
        let compact_line_start = compact_line_segments.len();
        let line_draw_start = line_draws.len();
        let marker_start = marker_instances.len();

        for (series_index, series) in layout
            .series
            .iter()
            .enumerate()
            .filter(|(_, series)| series.pane_id == pane.pane_id)
        {
            let solid_start = solid_vertices.len();
            let series_line_start = line_segments.len();
            let series_compact_line_start = compact_line_segments.len();
            let series_line_draw_start = line_draws.len();
            let series_marker_start = marker_instances.len();
            match series.mark {
                MarkKind::Line => {
                    let path = native_series_line_pixel_path(
                        layout,
                        data_store,
                        series,
                        device_pixel_ratio,
                    )?;
                    let width = (f64::from(series.line_width) * device_pixel_ratio) as f32;
                    let color = native_series_stroke_color(theme, series, series_index, 1.0);
                    let clip_rect = native_device_rect(pane.rect, metrics.device_pixel_ratio);
                    match path {
                        NativeSeriesLinePath::Exact(points) => {
                            let start = line_segments.len();
                            native_add_clipped_line_path_pixels(
                                &mut line_segments,
                                &points,
                                clip_rect,
                                width,
                                color,
                            );
                            if start < line_segments.len() {
                                line_draws.push(LineSceneRange {
                                    kind: LineSceneKind::Expanded,
                                    range: start..line_segments.len(),
                                });
                            }
                        }
                        NativeSeriesLinePath::Reduced(points) => {
                            let start = compact_line_segments.len();
                            native_add_compact_line_path_pixels(
                                &mut compact_line_segments,
                                &points,
                                clip_rect,
                                width,
                                color,
                            );
                            if start < compact_line_segments.len() {
                                line_draws.push(LineSceneRange {
                                    kind: LineSceneKind::Compact,
                                    range: start..compact_line_segments.len(),
                                });
                            }
                        }
                    }
                    if series.show_markers {
                        let points = native_series_pixel_points(
                            layout,
                            data_store,
                            series,
                            device_pixel_ratio,
                        )?;
                        native_add_scatter_markers(
                            &mut marker_instances,
                            metrics,
                            &points,
                            (f64::from(series.marker_radius) * device_pixel_ratio) as f32,
                            native_marker_shape_code(series.marker_shape),
                            native_series_fill_color(theme, series, series_index, 1.0),
                            series.marker_stroke_color.unwrap_or([0.0, 0.0, 0.0, 0.0]),
                            (f64::from(series.marker_stroke_width) * device_pixel_ratio) as f32,
                        );
                    }
                }
                MarkKind::Scatter => {
                    let points =
                        native_series_pixel_points(layout, data_store, series, device_pixel_ratio)?;
                    native_add_scatter_markers(
                        &mut marker_instances,
                        metrics,
                        &points,
                        (f64::from(series.marker_radius) * device_pixel_ratio) as f32,
                        native_marker_shape_code(series.marker_shape),
                        native_series_fill_color(theme, series, series_index, 1.0),
                        series.marker_stroke_color.unwrap_or([0.0, 0.0, 0.0, 0.0]),
                        (f64::from(series.marker_stroke_width) * device_pixel_ratio) as f32,
                    );
                }
                MarkKind::Bar => {
                    let points =
                        native_series_pixel_path(layout, data_store, series, device_pixel_ratio)?;
                    native_add_bar_solids(
                        &mut solid_vertices,
                        &mut line_segments,
                        metrics,
                        layout,
                        series,
                        &points,
                        native_device_rect(pane.rect, metrics.device_pixel_ratio),
                        device_pixel_ratio,
                        native_series_fill_color(theme, series, series_index, 0.82),
                        series.stroke_color.map(|color| {
                            (
                                (f64::from(series.line_width) * device_pixel_ratio) as f32,
                                color,
                            )
                        }),
                    )?;
                }
                MarkKind::Area => {
                    let points =
                        native_series_pixel_path(layout, data_store, series, device_pixel_ratio)?;
                    let clip_rect = native_device_rect(pane.rect, metrics.device_pixel_ratio);
                    native_add_area_solids(
                        &mut solid_vertices,
                        metrics,
                        layout,
                        series,
                        &points,
                        native_device_rect(pane.rect, metrics.device_pixel_ratio),
                        device_pixel_ratio,
                        native_series_fill_color(theme, series, series_index, 0.28),
                    )?;
                    if let Some(color) = series.stroke_color {
                        native_add_clipped_line_path_pixels(
                            &mut line_segments,
                            &points,
                            clip_rect,
                            (f64::from(series.line_width) * device_pixel_ratio) as f32,
                            color,
                        );
                    }
                }
            }
            if series_line_start < line_segments.len() && series_line_draw_start == line_draws.len()
            {
                line_draws.push(LineSceneRange {
                    kind: LineSceneKind::Expanded,
                    range: series_line_start..line_segments.len(),
                });
            }
            layer_ranges[series_index] = LayerSceneRange {
                solid: solid_start..solid_vertices.len(),
                line: series_line_start..line_segments.len(),
                compact_line: series_compact_line_start..compact_line_segments.len(),
                marker: series_marker_start..marker_instances.len(),
            };
            if series_line_draw_start == line_draws.len() {
                debug_assert_eq!(series_line_start, line_segments.len());
                debug_assert_eq!(series_compact_line_start, compact_line_segments.len());
            }
        }

        draw_groups.push(SceneDrawGroup {
            pane_id: pane.pane_id.clone(),
            scissor: native_pane_scissor(pane, metrics),
            grid_solid,
            data_solid: data_solid_start..solid_vertices.len(),
            line: line_start..line_segments.len(),
            compact_line: compact_line_start..compact_line_segments.len(),
            line_draws: line_draw_start..line_draws.len(),
            marker: marker_start..marker_instances.len(),
            overlay_solid,
        });
    }

    Ok(PreparedScene {
        palette,
        solid_vertices,
        grid_solid_len: 0,
        overlay_solid_len: 0,
        layer_ranges,
        draw_groups,
        line_segments,
        compact_line_segments,
        line_draws,
        raw_points,
        line_uniforms: LineUniforms {
            viewport: [metrics.width as f32, metrics.height as f32],
            scale: [1.0, 1.0],
            translate: [0.0, 0.0],
            _padding: [0.0, 0.0],
        },
        marker_instances,
        marker_uniforms: MarkerUniforms {
            viewport: [metrics.width as f32, metrics.height as f32],
            translate: [0.0, 0.0],
        },
        clear_color: wgpu::Color {
            r: 1.0,
            g: 1.0,
            b: 1.0,
            a: 1.0,
        },
        plot_area: native_scene_plot_area(layout, metrics),
    })
}

pub(super) fn native_series_line_pixel_path(
    layout: &NativePreparedLayout,
    data_store: &DataStore,
    series: &NativePreparedSeries,
    device_pixel_ratio: f64,
) -> KvickResult<NativeSeriesLinePath> {
    if let Some(points) =
        native_series_reduced_pixel_path(layout, data_store, series, device_pixel_ratio)?
    {
        return Ok(NativeSeriesLinePath::Reduced(points));
    }
    native_series_visible_pixel_path(layout, data_store, series, device_pixel_ratio)
        .map(NativeSeriesLinePath::Exact)
}

pub(super) fn native_series_reduced_pixel_path(
    layout: &NativePreparedLayout,
    data_store: &DataStore,
    series: &NativePreparedSeries,
    device_pixel_ratio: f64,
) -> KvickResult<Option<Vec<NativeSeriesPixelPoint>>> {
    let increasing = match series.x_direction {
        Some(1) => true,
        Some(-1) => false,
        _ => return Ok(None),
    };
    if series.line_envelope.is_none() {
        return Ok(None);
    }
    let Some(line_envelope) = series.line_envelope.as_ref() else {
        return Ok(None);
    };
    if !layout
        .panes
        .iter()
        .any(|pane| pane.pane_id == series.pane_id)
    {
        return Err(KvickError::message(format!(
            "Native prepared series {} references missing pane {}",
            series.series_id, series.pane_id
        )));
    }
    let Some(x_scale) = native_scale(layout, &series.pane_id, &series.x_axis_id) else {
        return Err(KvickError::message(format!(
            "Native prepared series {} is missing x scale {}",
            series.series_id, series.x_axis_id
        )));
    };
    let series_length = data_store
        .column_length(&series.y_field_id)
        .map(|length| series.length.min(length))
        .unwrap_or(series.length);
    let (visible_start, visible_end) = data_store.series_x_index_range(
        &series.x_field_id,
        series_length,
        x_scale.domain,
        increasing,
    )?;
    let start = visible_start.saturating_sub(1);
    let end = (visible_end + 1).min(series_length);
    if start >= end {
        return Ok(Some(Vec::new()));
    }
    let x_pixel_span = ((x_scale.range[1] - x_scale.range[0]).abs() * device_pixel_ratio)
        .ceil()
        .max(1.0) as usize;
    if visible_end.saturating_sub(visible_start) <= x_pixel_span {
        return Ok(None);
    }

    let Some(y_values) = data_store.numeric_values(&series.y_field_id) else {
        return native_series_scan_reduced_pixel_path(
            layout,
            data_store,
            series,
            device_pixel_ratio,
            start,
            end,
        );
    };
    let y_values = &y_values[..series_length.min(y_values.len())];
    let mut points = Vec::new();
    if start < visible_start {
        native_push_reduced_line_index(
            &mut points,
            layout,
            data_store,
            series,
            start,
            device_pixel_ratio,
        );
    }

    if visible_start < visible_end {
        let Some(first) = native_series_point(layout, data_store, series, visible_start) else {
            return Ok(None);
        };
        let Some(last) = native_series_point(layout, data_store, series, visible_end - 1) else {
            return Ok(None);
        };
        let mut column = native_device_pixel_column(first.canvas_x, device_pixel_ratio);
        let last_column = native_device_pixel_column(last.canvas_x, device_pixel_ratio);
        let step = if last_column >= column { 1 } else { -1 };

        loop {
            let left_canvas_x = column as f64 / device_pixel_ratio;
            let right_canvas_x = (column + 1) as f64 / device_pixel_ratio;
            let left_x = inverse_interpolate_scale_position(left_canvas_x, x_scale);
            let right_x = inverse_interpolate_scale_position(right_canvas_x, x_scale);
            let include_right_edge = column == last_column;
            let (bucket_start, bucket_end) = data_store.series_x_index_range_with_right_edge(
                &series.x_field_id,
                series_length,
                left_x.min(right_x),
                left_x.max(right_x),
                increasing,
                include_right_edge,
            )?;
            let bucket_start = bucket_start.max(visible_start);
            let bucket_end = bucket_end.min(visible_end).min(y_values.len());
            native_push_reduced_line_bucket(
                &mut points,
                layout,
                data_store,
                series,
                line_envelope,
                y_values,
                bucket_start,
                bucket_end,
                device_pixel_ratio,
            );

            if column == last_column {
                break;
            }
            column += step;
        }
    }

    if end > visible_end {
        native_push_reduced_line_index(
            &mut points,
            layout,
            data_store,
            series,
            end - 1,
            device_pixel_ratio,
        );
    }

    Ok(Some(points))
}

pub(super) fn native_series_scan_reduced_pixel_path(
    layout: &NativePreparedLayout,
    data_store: &DataStore,
    series: &NativePreparedSeries,
    device_pixel_ratio: f64,
    start: usize,
    end: usize,
) -> KvickResult<Option<Vec<NativeSeriesPixelPoint>>> {
    let mut reducer = PixelColumnReducer::new();
    for index in start..end {
        let Some(candidate) = native_series_point(layout, data_store, series, index) else {
            continue;
        };
        reducer.push([
            (candidate.canvas_x * device_pixel_ratio) as f32,
            (candidate.canvas_y * device_pixel_ratio) as f32,
        ]);
    }
    Ok(Some(
        reducer
            .finish()
            .into_iter()
            .map(|pixel| NativeSeriesPixelPoint { pixel })
            .collect(),
    ))
}

// The arguments keep bucket reduction on borrowed render state without allocating a context.
#[allow(clippy::too_many_arguments)]
pub(super) fn native_push_reduced_line_bucket(
    points: &mut Vec<NativeSeriesPixelPoint>,
    layout: &NativePreparedLayout,
    data_store: &DataStore,
    series: &NativePreparedSeries,
    line_envelope: &ChunkedMinMaxPyramid,
    y_values: &[f64],
    start: usize,
    end: usize,
    device_pixel_ratio: f64,
) {
    if start >= end {
        return;
    }
    if end - start <= 4 {
        for index in start..end {
            native_push_reduced_line_index(
                points,
                layout,
                data_store,
                series,
                index,
                device_pixel_ratio,
            );
        }
        return;
    }

    let Some(min_max) = line_envelope.query(y_values, start, end) else {
        return;
    };
    let mut selected = [start, min_max.min_index, min_max.max_index, end - 1];
    selected.sort_unstable();
    let mut previous = None;
    for index in selected {
        if previous == Some(index) {
            continue;
        }
        native_push_reduced_line_index(
            points,
            layout,
            data_store,
            series,
            index,
            device_pixel_ratio,
        );
        previous = Some(index);
    }
}

pub(super) fn native_push_reduced_line_index(
    points: &mut Vec<NativeSeriesPixelPoint>,
    layout: &NativePreparedLayout,
    data_store: &DataStore,
    series: &NativePreparedSeries,
    index: usize,
    device_pixel_ratio: f64,
) {
    let Some(candidate) = native_series_point(layout, data_store, series, index) else {
        return;
    };
    native_push_unique_series_pixel(
        points,
        NativeSeriesPixelPoint {
            pixel: [
                (candidate.canvas_x * device_pixel_ratio) as f32,
                (candidate.canvas_y * device_pixel_ratio) as f32,
            ],
        },
    );
}

pub(super) fn native_device_pixel_column(canvas_x: f64, device_pixel_ratio: f64) -> i64 {
    (canvas_x * device_pixel_ratio).floor() as i64
}

pub(super) fn native_add_pane_grid_overlay(
    layout: &NativePreparedLayout,
    pane: &NativePreparedPane,
    metrics: RenderMetrics,
    theme: &ThemeSpec,
    solid_vertices: &mut Vec<SolidVertex>,
) {
    let color = theme.grid_color();
    let width = theme.grid_width() * metrics.device_pixel_ratio;
    if width <= f32::EPSILON || color[3] <= 0.0 {
        return;
    }
    let rect = native_device_rect(pane.rect, metrics.device_pixel_ratio);
    if let Some(scale) = native_scale_for_dimension(layout, &pane.pane_id, "x") {
        for value in native_grid_tick_values(scale) {
            let x =
                interpolate_scale_position(value, scale) * f64::from(metrics.device_pixel_ratio);
            let x = native_snap_stroke_center(x as f32, width);
            native_add_solid_line_pixels(
                solid_vertices,
                metrics,
                [x, rect[1]],
                [x, rect[1] + rect[3]],
                width,
                color,
            );
        }
    }
    if let Some(scale) = native_scale_for_dimension(layout, &pane.pane_id, "y") {
        for value in native_grid_tick_values(scale) {
            let y =
                interpolate_scale_position(value, scale) * f64::from(metrics.device_pixel_ratio);
            let y = native_snap_stroke_center(y as f32, width);
            native_add_solid_line_pixels(
                solid_vertices,
                metrics,
                [rect[0], y],
                [rect[0] + rect[2], y],
                width,
                color,
            );
        }
    }
}

pub(super) fn native_add_pane_axis_overlay(
    layout: &NativePreparedLayout,
    pane: &NativePreparedPane,
    metrics: RenderMetrics,
    theme: &ThemeSpec,
    solid_vertices: &mut Vec<SolidVertex>,
) {
    let color = theme.axis_line_color();
    let width = theme.axis_line_width() * metrics.device_pixel_ratio;
    let tick_length = theme.axis_tick_length() * metrics.device_pixel_ratio;
    let axis_inset = theme.axis_inset() * metrics.device_pixel_ratio;
    if width <= f32::EPSILON || color[3] <= 0.0 {
        return;
    }

    for scale in layout
        .scales
        .iter()
        .filter(|scale| scale.pane_id == pane.pane_id)
    {
        let rect = native_device_rect(pane.rect, metrics.device_pixel_ratio);
        if scale.dimension == "x" {
            let y = if scale.side == "top" {
                rect[1]
            } else {
                rect[1] + rect[3]
            };
            let y = native_snap_stroke_center(y, width);
            native_add_solid_line_pixels(
                solid_vertices,
                metrics,
                [rect[0] + axis_inset, y],
                [rect[0] + rect[2] - axis_inset, y],
                width,
                color,
            );
            if tick_length > f32::EPSILON {
                for value in native_grid_tick_values(scale) {
                    let x = interpolate_scale_position(value, scale)
                        * f64::from(metrics.device_pixel_ratio);
                    let x = native_snap_stroke_center(x as f32, width);
                    let tick_end = if scale.side == "top" {
                        y + tick_length
                    } else {
                        y - tick_length
                    };
                    native_add_solid_line_pixels(
                        solid_vertices,
                        metrics,
                        [x, y],
                        [x, tick_end],
                        width,
                        color,
                    );
                }
            }
        } else {
            let x = if scale.side == "right" {
                rect[0] + rect[2]
            } else {
                rect[0]
            };
            let x = native_snap_stroke_center(x, width);
            native_add_solid_line_pixels(
                solid_vertices,
                metrics,
                [x, rect[1] + axis_inset],
                [x, rect[1] + rect[3] - axis_inset],
                width,
                color,
            );
            if tick_length > f32::EPSILON {
                for value in native_grid_tick_values(scale) {
                    let y = interpolate_scale_position(value, scale)
                        * f64::from(metrics.device_pixel_ratio);
                    let y = native_snap_stroke_center(y as f32, width);
                    let tick_end = if scale.side == "right" {
                        x - tick_length
                    } else {
                        x + tick_length
                    };
                    native_add_solid_line_pixels(
                        solid_vertices,
                        metrics,
                        [x, y],
                        [tick_end, y],
                        width,
                        color,
                    );
                }
            }
        }
    }
}

pub(super) fn native_pane_scissor(pane: &NativePreparedPane, metrics: RenderMetrics) -> [u32; 4] {
    native_rect_scissor(pane.rect, metrics)
}

pub(super) fn native_rect_scissor(rect: [f64; 4], metrics: RenderMetrics) -> [u32; 4] {
    let scale = f64::from(metrics.device_pixel_ratio);
    let max_width = metrics.width.max(1);
    let max_height = metrics.height.max(1);
    let max_x = f64::from(max_width);
    let max_y = f64::from(max_height);

    let x0 = (rect[0] * scale)
        .floor()
        .max(0.0)
        .min(f64::from(max_width.saturating_sub(1))) as u32;
    let y0 = (rect[1] * scale)
        .floor()
        .max(0.0)
        .min(f64::from(max_height.saturating_sub(1))) as u32;
    let x1 = ((rect[0] + rect[2]) * scale)
        .ceil()
        .max(f64::from(x0) + 1.0)
        .min(max_x) as u32;
    let y1 = ((rect[1] + rect[3]) * scale)
        .ceil()
        .max(f64::from(y0) + 1.0)
        .min(max_y) as u32;

    [
        x0,
        y0,
        x1.saturating_sub(x0).max(1),
        y1.saturating_sub(y0).max(1),
    ]
}

pub(super) fn native_grid_tick_values(scale: &NativePreparedScale) -> Vec<f64> {
    let tick_count = scale
        .tick_count
        .unwrap_or_else(|| native_default_tick_count(scale));
    native_scale_tick_values(scale, tick_count)
}

pub(super) fn native_add_solid_line_pixels(
    solid_vertices: &mut Vec<SolidVertex>,
    metrics: RenderMetrics,
    a: [f32; 2],
    b: [f32; 2],
    width: f32,
    color: Color,
) {
    let dx = b[0] - a[0];
    let dy = b[1] - a[1];
    let len = (dx * dx + dy * dy).sqrt();
    if len <= f32::EPSILON {
        return;
    }

    let half = width * 0.5;
    let nx = -dy / len * half;
    let ny = dx / len * half;
    let a0 = [a[0] + nx, a[1] + ny];
    let a1 = [a[0] - nx, a[1] - ny];
    let b0 = [b[0] + nx, b[1] + ny];
    let b1 = [b[0] - nx, b[1] - ny];
    native_add_solid_triangle_pixels(solid_vertices, metrics, a0, a1, b0, color);
    native_add_solid_triangle_pixels(solid_vertices, metrics, b0, a1, b1, color);
}

pub(super) fn native_add_solid_triangle_pixels(
    solid_vertices: &mut Vec<SolidVertex>,
    metrics: RenderMetrics,
    a: [f32; 2],
    b: [f32; 2],
    c: [f32; 2],
    color: Color,
) {
    solid_vertices.push(SolidVertex {
        position: native_pixel_to_clip(a, metrics),
        color,
    });
    solid_vertices.push(SolidVertex {
        position: native_pixel_to_clip(b, metrics),
        color,
    });
    solid_vertices.push(SolidVertex {
        position: native_pixel_to_clip(c, metrics),
        color,
    });
}

#[derive(Clone, Copy, Debug)]
pub(super) struct NativeSeriesPixelPoint {
    pixel: [f32; 2],
}

pub(super) enum NativeSeriesLinePath {
    Exact(Vec<Option<NativeSeriesPixelPoint>>),
    Reduced(Vec<NativeSeriesPixelPoint>),
}

pub(super) fn native_series_pixel_points(
    layout: &NativePreparedLayout,
    data_store: &DataStore,
    series: &NativePreparedSeries,
    device_pixel_ratio: f64,
) -> KvickResult<Vec<NativeSeriesPixelPoint>> {
    let Some(pane) = layout
        .panes
        .iter()
        .find(|pane| pane.pane_id == series.pane_id)
    else {
        return Err(KvickError::message(format!(
            "Native prepared series {} references missing pane {}",
            series.series_id, series.pane_id
        )));
    };
    let mut points = Vec::new();
    for index in 0..series.length {
        let Some(candidate) = native_series_point(layout, data_store, series, index) else {
            continue;
        };
        if !rect_contains_point(pane.rect, candidate.canvas_x, candidate.canvas_y) {
            continue;
        }
        let pixel = [
            (candidate.canvas_x * device_pixel_ratio) as f32,
            (candidate.canvas_y * device_pixel_ratio) as f32,
        ];
        native_push_unique_series_pixel(&mut points, NativeSeriesPixelPoint { pixel });
    }
    Ok(points)
}

pub(super) fn native_series_pixel_path(
    layout: &NativePreparedLayout,
    data_store: &DataStore,
    series: &NativePreparedSeries,
    device_pixel_ratio: f64,
) -> KvickResult<Vec<Option<NativeSeriesPixelPoint>>> {
    native_series_pixel_path_range(
        layout,
        data_store,
        series,
        device_pixel_ratio,
        0,
        series.length,
    )
}

pub(super) fn native_series_visible_pixel_path(
    layout: &NativePreparedLayout,
    data_store: &DataStore,
    series: &NativePreparedSeries,
    device_pixel_ratio: f64,
) -> KvickResult<Vec<Option<NativeSeriesPixelPoint>>> {
    let Some((start, end)) = native_series_visible_index_window(layout, data_store, series)? else {
        return native_series_pixel_path(layout, data_store, series, device_pixel_ratio);
    };
    native_series_pixel_path_range(layout, data_store, series, device_pixel_ratio, start, end)
}

pub(super) fn native_series_visible_index_window(
    layout: &NativePreparedLayout,
    data_store: &DataStore,
    series: &NativePreparedSeries,
) -> KvickResult<Option<(usize, usize)>> {
    let increasing = match series.x_direction {
        Some(1) => true,
        Some(-1) => false,
        _ => return Ok(None),
    };
    let Some(x_scale) = native_scale(layout, &series.pane_id, &series.x_axis_id) else {
        return Err(KvickError::message(format!(
            "Native prepared series {} is missing x scale {}",
            series.series_id, series.x_axis_id
        )));
    };
    let series_length = data_store
        .column_length(&series.y_field_id)
        .map(|length| series.length.min(length))
        .unwrap_or(series.length);
    let (visible_start, visible_end) = data_store.series_x_index_range(
        &series.x_field_id,
        series_length,
        x_scale.domain,
        increasing,
    )?;
    let start = visible_start.saturating_sub(1);
    let end = (visible_end + 1).min(series_length);
    Ok(Some((start, end)))
}

pub(super) fn native_series_pixel_path_range(
    layout: &NativePreparedLayout,
    data_store: &DataStore,
    series: &NativePreparedSeries,
    device_pixel_ratio: f64,
    start: usize,
    end: usize,
) -> KvickResult<Vec<Option<NativeSeriesPixelPoint>>> {
    if !layout
        .panes
        .iter()
        .any(|pane| pane.pane_id == series.pane_id)
    {
        return Err(KvickError::message(format!(
            "Native prepared series {} references missing pane {}",
            series.series_id, series.pane_id
        )));
    }

    let start = start.min(series.length);
    let end = end.min(series.length);
    let mut points = Vec::with_capacity(end.saturating_sub(start));
    for index in start..end {
        let Some(candidate) = native_series_point(layout, data_store, series, index) else {
            points.push(None);
            continue;
        };
        points.push(Some(NativeSeriesPixelPoint {
            pixel: [
                (candidate.canvas_x * device_pixel_ratio) as f32,
                (candidate.canvas_y * device_pixel_ratio) as f32,
            ],
        }));
    }
    Ok(points)
}

pub(super) fn native_add_clipped_line_path_pixels(
    line_segments: &mut Vec<LineSegmentInstance>,
    points: &[Option<NativeSeriesPixelPoint>],
    clip_rect: [f32; 4],
    width: f32,
    color: Color,
) {
    if points.len() < 2 {
        return;
    }

    for index in 0..points.len() - 1 {
        let (Some(start_point), Some(end_point)) = (points[index], points[index + 1]) else {
            continue;
        };
        let Some(clipped) =
            native_clip_line_segment_to_rect(start_point.pixel, end_point.pixel, clip_rect)
        else {
            continue;
        };

        let start = clipped.start;
        let end = clipped.end;
        let previous = if clipped.start_t <= f32::EPSILON {
            points
                .get(index.wrapping_sub(1))
                .copied()
                .flatten()
                .map(|point| point.pixel)
                .unwrap_or(start)
        } else {
            start
        };
        let next = if clipped.end_t >= 1.0 - f32::EPSILON {
            points
                .get(index + 2)
                .copied()
                .flatten()
                .map(|point| point.pixel)
                .unwrap_or(end)
        } else {
            end
        };
        native_add_line_segment_pixels(
            line_segments,
            previous,
            start,
            end,
            next,
            width,
            color,
            [
                if index == 0 || clipped.start_t > f32::EPSILON {
                    1.0
                } else {
                    0.0
                },
                1.0,
            ],
        );
    }
}

pub(super) fn native_add_compact_line_path_pixels(
    line_segments: &mut Vec<CompactLineSegmentInstance>,
    points: &[NativeSeriesPixelPoint],
    clip_rect: [f32; 4],
    width: f32,
    color: Color,
) {
    if points.len() < 2 {
        return;
    }

    for pair in points.windows(2) {
        let Some(clipped) =
            native_clip_line_segment_to_rect(pair[0].pixel, pair[1].pixel, clip_rect)
        else {
            continue;
        };
        native_add_compact_line_segment_pixels(
            line_segments,
            clipped.start,
            clipped.end,
            width,
            color,
        );
    }
}

#[derive(Clone, Copy, Debug)]
pub(super) struct NativeClippedLineSegment {
    start: [f32; 2],
    end: [f32; 2],
    start_t: f32,
    end_t: f32,
}

pub(super) fn native_clip_line_segment_to_rect(
    start: [f32; 2],
    end: [f32; 2],
    rect: [f32; 4],
) -> Option<NativeClippedLineSegment> {
    let [left, top, width, height] = rect;
    if width <= f32::EPSILON || height <= f32::EPSILON {
        return None;
    }
    let right = left + width;
    let bottom = top + height;
    let dx = end[0] - start[0];
    let dy = end[1] - start[1];
    if dx * dx + dy * dy <= f32::EPSILON {
        return None;
    }

    let mut start_t: f32 = 0.0;
    let mut end_t: f32 = 1.0;
    for (p, q) in [
        (-dx, start[0] - left),
        (dx, right - start[0]),
        (-dy, start[1] - top),
        (dy, bottom - start[1]),
    ] {
        if p.abs() <= f32::EPSILON {
            if q < 0.0 {
                return None;
            }
            continue;
        }
        let t = q / p;
        if p < 0.0 {
            if t > end_t {
                return None;
            }
            start_t = start_t.max(t);
        } else {
            if t < start_t {
                return None;
            }
            end_t = end_t.min(t);
        }
    }

    if start_t > end_t {
        return None;
    }
    let clipped_start = [start[0] + dx * start_t, start[1] + dy * start_t];
    let clipped_end = [start[0] + dx * end_t, start[1] + dy * end_t];
    Some(NativeClippedLineSegment {
        start: clipped_start,
        end: clipped_end,
        start_t,
        end_t,
    })
}

// The arguments map directly to the GPU line-segment instance fields.
#[allow(clippy::too_many_arguments)]
pub(super) fn native_add_line_segment_pixels(
    line_segments: &mut Vec<LineSegmentInstance>,
    previous: [f32; 2],
    start: [f32; 2],
    end: [f32; 2],
    next: [f32; 2],
    width: f32,
    color: Color,
    caps: [f32; 2],
) {
    let dx = end[0] - start[0];
    let dy = end[1] - start[1];
    if dx * dx + dy * dy <= f32::EPSILON {
        return;
    }
    line_segments.push(LineSegmentInstance {
        previous,
        start,
        end,
        next,
        color,
        width,
        antialias: native_line_antialias_for_width(width),
        caps,
    });
}

pub(super) fn native_add_compact_line_segment_pixels(
    line_segments: &mut Vec<CompactLineSegmentInstance>,
    start: [f32; 2],
    end: [f32; 2],
    width: f32,
    color: Color,
) {
    let dx = end[0] - start[0];
    let dy = end[1] - start[1];
    if dx * dx + dy * dy <= f32::EPSILON {
        return;
    }
    line_segments.push(CompactLineSegmentInstance {
        start,
        end,
        color,
        width,
        antialias: native_line_antialias_for_width(width),
    });
}

// The arguments describe one marker batch and keep scene construction allocation-free.
#[allow(clippy::too_many_arguments)]
pub(super) fn native_add_scatter_markers(
    marker_instances: &mut Vec<MarkerInstance>,
    metrics: RenderMetrics,
    points: &[NativeSeriesPixelPoint],
    radius: f32,
    shape: f32,
    color: Color,
    stroke_color: Color,
    stroke_width: f32,
) {
    for point in points {
        let center = native_snap_marker_center(point.pixel);
        marker_instances.push(MarkerInstance {
            center: native_pixel_to_clip(center, metrics),
            radius,
            shape,
            color,
            stroke_color,
            stroke_width,
        });
    }
}

pub(super) fn native_marker_shape_code(shape: MarkerShape) -> f32 {
    match shape {
        MarkerShape::Circle => 0.0,
        MarkerShape::Square => 1.0,
        MarkerShape::Diamond => 2.0,
    }
}

// The arguments are the shared inputs for one mark-specific scene-construction pass.
#[allow(clippy::too_many_arguments)]
pub(super) fn native_add_area_solids(
    solid_vertices: &mut Vec<SolidVertex>,
    metrics: RenderMetrics,
    layout: &NativePreparedLayout,
    series: &NativePreparedSeries,
    points: &[Option<NativeSeriesPixelPoint>],
    clip_rect: [f32; 4],
    device_pixel_ratio: f64,
    color: Color,
) -> KvickResult<()> {
    let Some(y_scale) = native_scale(layout, &series.pane_id, &series.y_axis_id) else {
        return Err(KvickError::message(format!(
            "Native prepared series {} is missing y scale {}",
            series.series_id, series.y_axis_id
        )));
    };
    for pair in points.windows(2) {
        let [Some(start), Some(end)] = pair else {
            continue;
        };
        let b0 =
            native_baseline_pixel(start.pixel[0], y_scale, device_pixel_ratio, series.baseline);
        let b1 = native_baseline_pixel(end.pixel[0], y_scale, device_pixel_ratio, series.baseline);
        native_add_clipped_solid_polygon_pixels(
            solid_vertices,
            metrics,
            &[start.pixel, end.pixel, b1, b0],
            clip_rect,
            color,
        );
    }
    Ok(())
}

// The arguments are the shared inputs for one mark-specific scene-construction pass.
#[allow(clippy::too_many_arguments)]
pub(super) fn native_add_bar_solids(
    solid_vertices: &mut Vec<SolidVertex>,
    line_segments: &mut Vec<LineSegmentInstance>,
    metrics: RenderMetrics,
    layout: &NativePreparedLayout,
    series: &NativePreparedSeries,
    points: &[Option<NativeSeriesPixelPoint>],
    clip_rect: [f32; 4],
    device_pixel_ratio: f64,
    color: Color,
    stroke: Option<(f32, Color)>,
) -> KvickResult<()> {
    let Some(y_scale) = native_scale(layout, &series.pane_id, &series.y_axis_id) else {
        return Err(KvickError::message(format!(
            "Native prepared series {} is missing y scale {}",
            series.series_id, series.y_axis_id
        )));
    };
    let finite_points: Vec<NativeSeriesPixelPoint> = points.iter().copied().flatten().collect();
    let width = series
        .bar_width
        .map(|width| width * device_pixel_ratio as f32)
        .unwrap_or_else(|| native_infer_bar_width_pixels(&finite_points));
    let half_width = width * 0.5;
    for point in points {
        let Some(point) = point else {
            continue;
        };
        let baseline =
            native_baseline_pixel(point.pixel[0], y_scale, device_pixel_ratio, series.baseline);
        let left = point.pixel[0] - half_width;
        let right = point.pixel[0] + half_width;
        let top = point.pixel[1].min(baseline[1]);
        let bottom = point.pixel[1].max(baseline[1]);
        native_add_clipped_solid_rect_pixels(
            solid_vertices,
            metrics,
            [left, top],
            [right, bottom],
            clip_rect,
            color,
        );
        if let Some((stroke_width, stroke_color)) = stroke {
            let outline = [
                Some(NativeSeriesPixelPoint { pixel: [left, top] }),
                Some(NativeSeriesPixelPoint {
                    pixel: [right, top],
                }),
                Some(NativeSeriesPixelPoint {
                    pixel: [right, bottom],
                }),
                Some(NativeSeriesPixelPoint {
                    pixel: [left, bottom],
                }),
                Some(NativeSeriesPixelPoint { pixel: [left, top] }),
            ];
            native_add_clipped_line_path_pixels(
                line_segments,
                &outline,
                clip_rect,
                stroke_width,
                stroke_color,
            );
        }
    }
    Ok(())
}

pub(super) fn native_baseline_pixel(
    pixel_x: f32,
    y_scale: &NativePreparedScale,
    device_pixel_ratio: f64,
    baseline: f64,
) -> [f32; 2] {
    [
        pixel_x,
        (interpolate_scale_position(baseline, y_scale) * device_pixel_ratio) as f32,
    ]
}

pub(super) fn native_add_solid_rect_pixels(
    solid_vertices: &mut Vec<SolidVertex>,
    metrics: RenderMetrics,
    top_left: [f32; 2],
    bottom_right: [f32; 2],
    color: Color,
) {
    let [x0, y0] = top_left;
    let [x1, y1] = bottom_right;
    native_add_solid_triangle_pixels(solid_vertices, metrics, [x0, y0], [x0, y1], [x1, y0], color);
    native_add_solid_triangle_pixels(solid_vertices, metrics, [x1, y0], [x0, y1], [x1, y1], color);
}

pub(super) fn native_add_clipped_solid_rect_pixels(
    solid_vertices: &mut Vec<SolidVertex>,
    metrics: RenderMetrics,
    top_left: [f32; 2],
    bottom_right: [f32; 2],
    clip_rect: [f32; 4],
    color: Color,
) {
    let [clip_left, clip_top, clip_width, clip_height] = clip_rect;
    let clip_right = clip_left + clip_width;
    let clip_bottom = clip_top + clip_height;
    let left = top_left[0].min(bottom_right[0]).max(clip_left);
    let right = top_left[0].max(bottom_right[0]).min(clip_right);
    let top = top_left[1].min(bottom_right[1]).max(clip_top);
    let bottom = top_left[1].max(bottom_right[1]).min(clip_bottom);
    if right - left <= f32::EPSILON || bottom - top <= f32::EPSILON {
        return;
    }
    native_add_solid_rect_pixels(solid_vertices, metrics, [left, top], [right, bottom], color);
}

pub(super) fn native_add_clipped_solid_polygon_pixels(
    solid_vertices: &mut Vec<SolidVertex>,
    metrics: RenderMetrics,
    points: &[[f32; 2]],
    clip_rect: [f32; 4],
    color: Color,
) {
    let clipped = native_clip_polygon_to_rect(points, clip_rect);
    if clipped.len() < 3 {
        return;
    }

    let origin = clipped[0];
    for index in 1..clipped.len() - 1 {
        native_add_solid_triangle_pixels(
            solid_vertices,
            metrics,
            origin,
            clipped[index],
            clipped[index + 1],
            color,
        );
    }
}

pub(super) fn native_clip_polygon_to_rect(points: &[[f32; 2]], rect: [f32; 4]) -> Vec<[f32; 2]> {
    let [left, top, width, height] = rect;
    if width <= f32::EPSILON || height <= f32::EPSILON || points.len() < 3 {
        return Vec::new();
    }
    let right = left + width;
    let bottom = top + height;

    let mut clipped = points.to_vec();
    clipped = native_clip_polygon_edge(
        &clipped,
        |point| point[0] >= left,
        |a, b| native_intersect_vertical(a, b, left),
    );
    clipped = native_clip_polygon_edge(
        &clipped,
        |point| point[0] <= right,
        |a, b| native_intersect_vertical(a, b, right),
    );
    clipped = native_clip_polygon_edge(
        &clipped,
        |point| point[1] >= top,
        |a, b| native_intersect_horizontal(a, b, top),
    );
    native_clip_polygon_edge(
        &clipped,
        |point| point[1] <= bottom,
        |a, b| native_intersect_horizontal(a, b, bottom),
    )
}

pub(super) fn native_clip_polygon_edge(
    points: &[[f32; 2]],
    inside: impl Fn([f32; 2]) -> bool,
    intersection: impl Fn([f32; 2], [f32; 2]) -> [f32; 2],
) -> Vec<[f32; 2]> {
    if points.is_empty() {
        return Vec::new();
    }

    let mut clipped = Vec::new();
    let mut previous = *points.last().expect("points should not be empty");
    let mut previous_inside = inside(previous);
    for &current in points {
        let current_inside = inside(current);
        match (previous_inside, current_inside) {
            (true, true) => clipped.push(current),
            (true, false) => clipped.push(intersection(previous, current)),
            (false, true) => {
                clipped.push(intersection(previous, current));
                clipped.push(current);
            }
            (false, false) => {}
        }
        previous = current;
        previous_inside = current_inside;
    }
    clipped
}

pub(super) fn native_intersect_vertical(a: [f32; 2], b: [f32; 2], x: f32) -> [f32; 2] {
    let dx = b[0] - a[0];
    if dx.abs() <= f32::EPSILON {
        return [x, a[1]];
    }
    let t = (x - a[0]) / dx;
    [x, a[1] + (b[1] - a[1]) * t]
}

pub(super) fn native_intersect_horizontal(a: [f32; 2], b: [f32; 2], y: f32) -> [f32; 2] {
    let dy = b[1] - a[1];
    if dy.abs() <= f32::EPSILON {
        return [a[0], y];
    }
    let t = (y - a[1]) / dy;
    [a[0] + (b[0] - a[0]) * t, y]
}

pub(super) fn native_infer_bar_width_pixels(points: &[NativeSeriesPixelPoint]) -> f32 {
    if points.len() < 2 {
        return 18.0;
    }
    let mut xs: Vec<f32> = points.iter().map(|point| point.pixel[0]).collect();
    xs.sort_by(|a, b| a.total_cmp(b));
    let min_delta = xs
        .windows(2)
        .filter_map(|pair| {
            let delta = pair[1] - pair[0];
            (delta > f32::EPSILON).then_some(delta)
        })
        .fold(f32::INFINITY, f32::min);

    if min_delta.is_finite() {
        (min_delta * 0.72).max(1.0)
    } else {
        18.0
    }
}

pub(super) fn native_push_unique_series_pixel(
    points: &mut Vec<NativeSeriesPixelPoint>,
    point: NativeSeriesPixelPoint,
) {
    if points
        .last()
        .map(|last| last.pixel[0] == point.pixel[0] && last.pixel[1] == point.pixel[1])
        .unwrap_or(false)
    {
        return;
    }
    points.push(point);
}

pub(super) fn native_series_stroke_color(
    theme: &ThemeSpec,
    series: &NativePreparedSeries,
    series_index: usize,
    fallback_alpha: f32,
) -> Color {
    native_series_channel_color(
        theme,
        series,
        series_index,
        series.stroke_color,
        fallback_alpha,
    )
}

pub(super) fn native_series_fill_color(
    theme: &ThemeSpec,
    series: &NativePreparedSeries,
    series_index: usize,
    fallback_alpha: f32,
) -> Color {
    native_series_channel_color(
        theme,
        series,
        series_index,
        series.fill_color,
        fallback_alpha,
    )
}

pub(super) fn native_series_channel_color(
    theme: &ThemeSpec,
    series: &NativePreparedSeries,
    series_index: usize,
    resolved: Option<Color>,
    fallback_alpha: f32,
) -> Color {
    let color = resolved.unwrap_or_else(|| {
        let mut color = theme.palette_color(series_index);
        color[3] = (color[3] * series.opacity.unwrap_or(1.0) * fallback_alpha).clamp(0.0, 1.0);
        color
    });
    let Some(override_color) = series.color_override else {
        return color;
    };
    if series_index >= PALETTE_CAPACITY {
        return color;
    }
    let alpha_multiplier = if override_color[3] > 0.0 {
        color[3] / override_color[3]
    } else {
        1.0
    };
    [-(series_index as f32) - 1.0, alpha_multiplier, -1.0, 0.0]
}

pub(super) fn native_emphasis_color(mut color: Color, alpha_multiplier: f32) -> Color {
    if color[0] < 0.0 && color[2] < 0.0 {
        color[1] = (color[1] * alpha_multiplier).clamp(0.0, 1.0);
    } else {
        color[3] = (color[3] * alpha_multiplier).clamp(0.0, 1.0);
    }
    color
}

pub(super) fn native_line_antialias_for_width(width: f32) -> f32 {
    (width * 0.25).clamp(0.5, 1.0)
}

pub(super) fn native_scene_plot_area(
    layout: &NativePreparedLayout,
    metrics: RenderMetrics,
) -> [u32; 4] {
    let device_pixel_ratio = f64::from(metrics.device_pixel_ratio);
    let mut left = f64::INFINITY;
    let mut top = f64::INFINITY;
    let mut right = f64::NEG_INFINITY;
    let mut bottom = f64::NEG_INFINITY;
    for pane in &layout.panes {
        let [x, y, width, height] = pane.rect;
        left = left.min(x * device_pixel_ratio);
        top = top.min(y * device_pixel_ratio);
        right = right.max((x + width) * device_pixel_ratio);
        bottom = bottom.max((y + height) * device_pixel_ratio);
    }
    if !left.is_finite() || !top.is_finite() || !right.is_finite() || !bottom.is_finite() {
        return [0, 0, metrics.width.max(1), metrics.height.max(1)];
    }

    let x = left.floor().max(0.0).min(metrics.width as f64) as u32;
    let y = top.floor().max(0.0).min(metrics.height as f64) as u32;
    let right = right.ceil().max(0.0).min(metrics.width as f64) as u32;
    let bottom = bottom.ceil().max(0.0).min(metrics.height as f64) as u32;
    [
        x,
        y,
        right.saturating_sub(x).max(1),
        bottom.saturating_sub(y).max(1),
    ]
}

pub(super) fn native_device_rect(rect: [f64; 4], device_pixel_ratio: f32) -> [f32; 4] {
    let scale = f64::from(device_pixel_ratio);
    [
        (rect[0] * scale) as f32,
        (rect[1] * scale) as f32,
        (rect[2] * scale) as f32,
        (rect[3] * scale) as f32,
    ]
}

pub(super) fn native_pixel_to_clip(pixel: [f32; 2], metrics: RenderMetrics) -> [f32; 2] {
    [
        pixel[0] / metrics.width as f32 * 2.0 - 1.0,
        1.0 - pixel[1] / metrics.height as f32 * 2.0,
    ]
}

pub(super) fn native_snap_stroke_center(value: f32, width: f32) -> f32 {
    let rounded_width = width.round() as i32;
    if rounded_width % 2 == 0 {
        value.round()
    } else {
        value.round() + 0.5
    }
}

pub(super) fn native_snap_marker_center(pixel: [f32; 2]) -> [f32; 2] {
    [
        (pixel[0] - 0.5).round() + 0.5,
        (pixel[1] - 0.5).round() + 0.5,
    ]
}
