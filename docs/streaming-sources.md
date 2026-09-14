# Database-to-WASM loading

Accepted baseline, 2026-09-06: retain the current streaming and native ownership
implementation. Future changes use full cutovers without compatibility paths.
A reusable server-side encoder, a React loading/lifecycle hook and a complete
public integration example are explicitly deferred; they are not required for
this accepted implementation.

The raw-data route uses a single `KVICK001` column stream. The old point-object response, page-side binary decoder, and response accumulation were removed.

PostgreSQL reads bounded batches from one exported snapshot and emits original numeric observations as presence bitmaps and packed Float64 values. The response preserves backpressure and can use lossless streaming gzip. Its disconnect handler cancels this response's checked-out query connections, prevents new batches, and closes the iterator before the session returns to the pool.

`loadWasmStream` creates the rendering worker before any chart canvas is mounted. That worker fetches the response, decodes only the JSON metadata in JavaScript, and passes incoming bytes directly to `WasmStreamSource`. Rust validates frame boundaries, logical extents, bitmaps, the final observation count, and end-of-stream. It computes column domains during ingestion. Only one unfinished frame is staged, and the worker finishes each native write before reading another network chunk.

The page receives immutable resident column handles, domains, counts, and ordinary series metadata. Handles contain no sample arrays. A chart binds these handles to the same native packed columns through shared ownership. Chart destruction can therefore release GPU resources while retaining a source for another chart mount. Explicit source disposal terminates the worker and releases the source; the application does this on cancellation, replacement, and route unmount. Appending JavaScript values to a resident source is rejected; replacement requires a new source.

This removes duplicate full source datasets from JavaScript. Network chunks, native frame staging, indexes and GPU geometry still need memory. It is not literal zero copying across the browser, WASM and GPU boundaries, and it requires no experimental browser features.

## Performance contract for API and component changes

The direct WASM stream remains a first-class input path. Developer-experience
improvements must preserve this accepted implementation and its measured
performance. In particular:

- Keep fetching and numeric decoding in the worker/native path, with bounded
  staging and backpressure.
- Keep observation values in native columns. Do not construct JavaScript rows,
  materialize complete columns, or retain a duplicate JavaScript source dataset
  to support a shared public abstraction.
- Keep pan, zoom, and hover on the existing request path. Do not add worker round
  trips, source transfers, broad subscriptions, or React renders for convenience.
- Keep source ownership independent of presentation updates. Changing a tooltip,
  legend, style, or layout must not refetch or re-upload the source.
- Keep optional value inspection lazy. A future table or export reader must
  request bounded data explicitly and do no work when unused.

A common source API may describe JavaScript rows, JavaScript columns, and native
handles, but must expose their different reading capabilities. Typed accessors
for row input must not imply JavaScript accessor execution for streamed samples.
Native inspection must not promise an original `datum` object: values, source
identity, and provenance are sufficient for a pick. `defineSource` supplies optional typed accessors and original observations for
JavaScript-owned rows. A bounded native row reader is not currently shipped.

## Current presentation limits

`useChartData()` exposes a UI data view with explicit local/native field access,
row count, and opt-in indexed reads. Native reads return `undefined` without
worker traffic. `KvickChartDataTable` checks that capability and shows customizable
unavailable content for native sources. Local reads traverse chunks without
materializing complete numeric columns.

`useChartRendererInput()` exposes advanced normalized renderer input. Resident
handles have `kind: "residentNumeric"` and no `values`/`chunks` properties. The
worker transport continues to bind the same native source identity; this public
representation change does not transfer the observations. Native hover and
inspection keep using the existing picking path.

Do not convert the full source into JavaScript arrays to enable a table.

The headless primitives and copy-owned registry remain the presentation model.
Source improvements should make those components easier to compose without
moving ingestion or chart semantics into copied UI.

## Wire format

All integers and values below are little endian:

- Eight ASCII bytes `KVICK001`, then a u32 JSON-header byte length.
- JSON `{ "columns": [{ "length": logicalLength }, ...], "metadata": applicationMetadata }`.
- Each frame: u32 column index, u32 logical length, u32 observed count. Frames append to their own column and may be interleaved across columns.
- If `0 < observed count < logical length`, a bitmap of `ceil(logical length / 8)` bytes follows, least-significant bit first. Empty and entirely present frames omit the bitmap.
- Exactly `observed count` Float64 values follow in logical-index order. Missing entries consume no value slots.
- Terminator: u32 `0xffffffff`, u32 zero, u32 zero, u64 total observed count. Every column must reach its declared logical length, and trailing or truncated data fails the load.

## Replay and validation

Replay snapshots retain a stream request descriptor and column handles. The fixture fetches into its own worker and remaps the recorded handles to that source. To preserve exact historical data, supply the captured binary response with `--stream-file`; the replay server streams this file, rather than embedding samples in JSON or loading the full file into Node memory.

```sh
node scripts/replay.mjs test --case path/to/case.replay.json \
  --stream-file path/to/timeline.columns --project correctness
```

`tests/replay/cases/streamed-source.replay.json` is the small source-loading and interaction contract. Native and bridge tests cover fragmentation, truncated input, source metadata, immutable ownership and disposal. API tests cover disconnects during a read, failed cancelled queries, completed streams, and connection isolation.

Changes touching ingestion, data ownership, subscriptions, worker traffic, or
interaction need before/after evidence against the accepted baseline. Use the
same source, replay, browser, GPU, and build profile. Compare ingestion memory
and staging, request counts and latency, main/worker tasks, and chart/input frame
cadence as applicable. Keep correctness, sharpness, and source-disposal checks;
a timing improvement does not compensate for lost observations or stale output.
Do not relax existing budgets to accommodate a convenience API. The small
stream contract alone does not establish performance on a large application
recording. See [replay guidance](../tests/replay/README.md).
