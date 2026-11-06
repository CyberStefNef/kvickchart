import {rangeField, type ChartDefinitionInput, type KvickChartState, type ChartData, type NumericColumnInput} from "@kvickchart/core";

type Column = {name: string; kind: "numeric" | "text" | "range"; length: number; offset?: number; byteLength?: number; start?: number; step?: number};
export type Layout = {direction?: "vertical" | "horizontal"; gap?: number; paneWeights?: Record<string, number>; legend?: boolean; margin?: Partial<Record<"left" | "right" | "top" | "bottom", number>>};
export type Interaction = {wheelZoom?: boolean | "focused"; wheelZoomMode?: "x" | "y" | "xy"; dragPan?: boolean; dragPanMode?: "x" | "y" | "xy"; hoverMode?: "auto" | "nearest" | "x" | "x-interpolate"; tooltip?: boolean};
export type Payload = {version: 2; definition: ChartDefinitionInput; columns: Column[]; data: string; title: string; height: number; layout?: Layout; initialState?: Partial<KvickChartState>; interaction?: Interaction};

export function decode(payload: Payload): ChartData<Record<string, unknown>> {
  const bytes = Uint8Array.from(atob(payload.data), c => c.charCodeAt(0));
  const data: Record<string, NumericColumnInput | (string | null)[] | ReturnType<typeof rangeField>> = Object.create(null);
  let offset = 0;
  for (const column of payload.columns) {
    if (!column.name || Object.hasOwn(data, column.name) || ["__proto__", "constructor", "prototype"].includes(column.name)) throw new Error("Invalid or duplicate column name");
    if (!Number.isInteger(column.length) || column.length < 0 || column.length > 20_000_000) throw new Error("Invalid column length");
    if (column.kind === "range") {
      data[column.name] = rangeField({start: column.start!, step: column.step!, length: column.length});
      continue;
    }
    if (column.offset !== offset || !Number.isInteger(column.byteLength) || column.byteLength! < 0 || offset + column.byteLength! > bytes.length) throw new Error("Invalid column bytes");
    const part = bytes.subarray(offset, offset + column.byteLength!);
    if (column.kind === "numeric") {
      if (part.length !== column.length * 8) throw new Error("Invalid numeric byte count");
      // A preceding UTF-8 text column need not end on an eight-byte boundary.
      const values = new Float64Array(part.slice().buffer);
      if (new Uint8Array(new Uint16Array([1]).buffer)[0] !== 1) {
        const view = new DataView(part.buffer, part.byteOffset, part.byteLength);
        for (let i = 0; i < values.length; i++) values[i] = view.getFloat64(i * 8, true);
      }
      data[column.name] = values;
    } else if (column.kind === "text") {
      const values: unknown = JSON.parse(new TextDecoder().decode(part));
      if (!Array.isArray(values) || values.length !== column.length || values.some(v => v !== null && typeof v !== "string")) throw new Error("Invalid categorical column");
      data[column.name] = values;
    } else throw new Error("Unsupported column encoding");
    offset += column.byteLength!;
  }
  if (offset !== bytes.length) throw new Error("Unexpected trailing column data");
  return data;
}

