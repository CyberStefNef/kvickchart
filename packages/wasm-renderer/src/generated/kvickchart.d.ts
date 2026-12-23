/* tslint:disable */
/* eslint-disable */

export class KvickChart {
    private constructor();
    free(): void;
    [Symbol.dispose](): void;
    append_nullable_chunk(field_id: string, length: number, presence: number, bitmap: Uint8Array, values: Float64Array): void;
    append_numeric_column(field_id: string, values: Float64Array): any;
    append_range_column(field_id: string, appended_length: number): any;
    apply_series_transforms(requests: any): any;
    backend(): string;
    /**
     * Drop source snapshots before replacing columns so old and new datasets
     * do not coexist in the WASM address space. The completed GPU frame remains.
     */
    begin_source_replacement(): void;
    bind_stream_column(field_id: string, source: WasmStreamSource, index: number, length?: number | null): void;
    last_frame_stats(): any;
    /**
     * One cached GPU presentation tick. Never prepares or uploads series geometry.
     */
    native_animate_reveal(): boolean;
    native_axis_domain_proposal(request: any): any;
    native_axis_ticks(pane_id: string, axis_id: string, tick_count?: number | null): any;
    /**
     * Commit an accepted interaction without reinstalling unchanged data and series.
     */
    native_commit_axis_domains(previews: any): void;
    native_finish_reveal(): void;
    native_navigate_pick(request: any): any;
    native_pick(canvas_x: number, canvas_y: number, options: any): any;
    native_preview_axis_domains(previews: any): void;
    native_resolved_axis_domains(): any;
    /**
     * Call when the browser has restored a lost WebGL context, then render again.
     */
    native_restore_context(): void;
    native_set_axis_navigation(navigation: any): boolean;
    native_warm_pan_cache(): boolean;
    /**
     * Prepare without replacing the visible scene mid-refinement.
     * Returns 0 when complete, 1 to continue, or 2 while waiting for the GPU.
     */
    prepare_native_scene_step(preview_only?: boolean | null): number;
    register_numeric_column(field_id: string, values: Float64Array): any;
    register_range_column(field_id: string, start: number, step: number, length: number): any;
    remove_column(field_id: string): boolean;
    render(): void;
    replace_numeric_column(field_id: string, values: Float64Array): any;
    replace_range_column(field_id: string, start: number, step: number, length: number): any;
    reset_nullable_column(field_id: string): void;
    resize_with_device_pixel_ratio(width: number, height: number, device_pixel_ratio: number): void;
    set_render_input(input: any): any;
    set_series_emphasis(series_id?: string | null, dim_opacity?: number | null): void;
    set_series_styles(updates: any): any;
}

export class WasmStreamSource {
    free(): void;
    [Symbol.dispose](): void;
    finish(): any;
    max_pending_bytes(): number;
    constructor(lengths: Uint32Array);
    received_length(): number;
    /**
     * Metadata only. Values stay in immutable packed chunks, including while rendering.
     */
    snapshot(): any;
    take_metadata(): string | undefined;
    write(bytes: Uint8Array): number;
}

export function create_chart(canvas: HTMLCanvasElement): KvickChart;

export function create_chart_offscreen(canvas: OffscreenCanvas, width: number, height: number, device_pixel_ratio: number): KvickChart;

/** Settles when the module can be used. */
export const ready: Promise<void>;
