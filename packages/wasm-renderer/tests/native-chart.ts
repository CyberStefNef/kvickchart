import type { WasmKvickChart } from "../src/index.ts";

/** A chart with every method that the bridge asks for. */
export function nativeChart(overrides: Partial<WasmKvickChart> = {}): WasmKvickChart {
  return {
    prepare_native_scene_step: () => 0,
    set_render_input: () => undefined,
    native_animate_reveal: () => false,
    native_finish_reveal: () => {},
    native_set_axis_navigation: () => false,
    native_idle_step: () => -1,
    native_commit_axis_domains: () => undefined,
    set_series_emphasis: () => undefined,
    set_series_styles: () => undefined,
    native_axis_ticks: () => ({ active: false }),
    native_resolved_axis_domains: () => ({}),
    native_axis_domain_proposal: () => ({ active: false }),
    native_preview_axis_domains: () => undefined,
    native_pick: () => ({ active: false }),
    native_navigate_pick: () => ({ active: false }),
    bind_stream_column: () => undefined,
    begin_source_replacement: () => undefined,
    native_rows_that_fit: () => 0,
    native_prepared_rows: () => 0,
    native_keep_values: () => undefined,
    reset_nullable_column: () => undefined,
    append_nullable_chunk: () => undefined,
    register_numeric_column: () => undefined,
    replace_numeric_column: () => undefined,
    append_numeric_column: () => undefined,
    register_range_column: () => undefined,
    replace_range_column: () => undefined,
    append_range_column: () => undefined,
    remove_column: () => undefined,
    apply_series_transforms: () => [],
    render: () => undefined,
    ...overrides,
  };
}
