import { expect, test } from "vite-plus/test";
import { columnsResponse } from "../src/server.ts";

const bytes = async (response: Response) => new Uint8Array(await response.arrayBuffer());

test("sends the documented bytes", async () => {
  const response = columnsResponse(
    { time: [new Date(5), new Date(6), new Date(8)], value: [1.5, null, NaN] },
    { metadata: { unit: "V" }, batchSize: 2 },
  );
  expect(response.headers.get("content-type")).toBe("application/octet-stream");
  expect(response.headers.get("x-accel-buffering")).toBe("no");
  const json = '{"columns":[{"name":"time","length":3},{"name":"value","length":3}],"metadata":{"unit":"V"}}';
  const u32 = (...values: number[]) => values.flatMap((value) => [...new Uint8Array(Uint32Array.of(value).buffer)]);
  const f64 = (...values: number[]) => [...new Uint8Array(Float64Array.from(values).buffer)];
  expect([...await bytes(response)]).toEqual([
    ...new TextEncoder().encode("KVICK001"), ...u32(json.length), ...new TextEncoder().encode(json),
    ...u32(0, 2, 2), ...f64(5, 6), ...u32(1, 2, 1), 0b01, ...f64(1.5),
    ...u32(0, 1, 1), ...f64(8), ...u32(1, 1, 0),
    ...u32(0xffffffff, 0, 0, 4, 0),
  ]);
});

test("describes even steps instead of sending them", async () => {
  const text = new TextDecoder().decode(await bytes(columnsResponse({ time: [1000, 1500, 2000], value: [3, 1, 2] })));
  expect(text).toContain('{"columns":[{"name":"time","length":3,"start":1000,"step":500},{"name":"value","length":3}]');
  // The rounding of 0.1 steps is not the same as adding them up, and a gap or a constant is not a step.
  for (const column of [[0, 0.1, 0.1 + 0.2], [1, 2, null], [4, 4, 4], [7]]) {
    expect(new TextDecoder().decode(await bytes(columnsResponse({ column })))).not.toContain('"step"');
  }
});

test("keeps the caller's status and headers", () => {
  const response = columnsResponse({ value: [] }, { status: 203, headers: { "Cache-Control": "max-age=60" } });
  expect(response.status).toBe(203);
  expect(response.headers.get("cache-control")).toBe("max-age=60");
});

test("names the columns whose lengths differ", () => {
  expect(() => columnsResponse({ time: [1, 2], value: [1] })).toThrow('"time" has 2 values, "value" has 1');
  expect(() => columnsResponse({})).toThrow("at least one column");
});

test("refuses text instead of sending gaps", () => {
  const columns = { time: [1, 2], site: [null, "north"] } as unknown as Record<string, number[]>;
  expect(() => columnsResponse(columns)).toThrow('Column "site" has "north" at position 1');
});
