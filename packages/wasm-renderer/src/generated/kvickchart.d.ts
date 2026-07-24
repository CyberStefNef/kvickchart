/* tslint:disable */
/* eslint-disable */

export class KvickChart {
    private constructor();
    free(): void;
    [Symbol.dispose](): void;
    append_numeric_column(field_id: string, values: Float64Array): any;
    append_range_column(field_id: string, appended_length: number): any;
    apply_series_transforms(requests: any): any;
    backend(): string;
    last_frame_stats(): any;
    native_axis_domain_proposal(request: any): any;
    native_axis_ticks(pane_id: string, axis_id: string, tick_count?: number | null): any;
    native_navigate_pick(request: any): any;
    native_pick(canvas_x: number, canvas_y: number, options: any): any;
    native_preview_axis_domains(previews: any): void;
    native_preview_pan_to_pixels(pane_id: string, dx_pixels: number, dy_pixels: number): void;
    native_resolved_axis_domains(): any;
    register_numeric_column(field_id: string, values: Float64Array): any;
    register_range_column(field_id: string, start: number, step: number, length: number): any;
    remove_column(field_id: string): boolean;
    render(): void;
    replace_numeric_column(field_id: string, values: Float64Array): any;
    replace_range_column(field_id: string, start: number, step: number, length: number): any;
    resize_with_device_pixel_ratio(width: number, height: number, device_pixel_ratio: number): void;
    set_render_input(input: any): any;
    set_series_emphasis(series_id?: string | null, dim_opacity?: number | null): void;
    set_series_styles(updates: any): any;
}

export function create_chart(canvas: HTMLCanvasElement): Promise<KvickChart>;

export function create_chart_offscreen(canvas: OffscreenCanvas, width: number, height: number, device_pixel_ratio: number): Promise<KvickChart>;
