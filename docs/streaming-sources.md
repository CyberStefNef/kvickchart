# Streams

How numbers get from a server into the chart without JavaScript arrays. To use it, see
[the guide](guide/data.md#stream-from-a-server). `columnsResponse` from
`@kvickchart/react/server` and `encode_columns` in Python write the format below.

## Rules

- The worker fetches the response, and Rust decodes it. The page only gets handles.
- One unfinished frame is held at a time. The next part is read once it is stored.
- A source cannot be changed. Load another one for other data.
- It survives the chart that shows it. With `loadWasmStream`, call `dispose()` yourself;
  `useWasmStream` does it for you.
- `onUpdate` gets the rows that arrived in all columns so far.
- When the memory is full, the source keeps those rows and sets `memoryFull`.

## Wire format

All numbers are little endian.

1. Eight ASCII bytes, `KVICK001` or `KVICK002`, then the length of the header as u32.
2. The header as JSON: `{ "columns": [{ "name", "length" }, …], "metadata": … }`. `name` is
   optional. A column with even steps also has `start` and `step`, and neither frames nor an index.
3. Frames, in any order of columns:
   - u32 column index, u32 row count, u32 count of present values.
   - If some but not all values are present: a bitmap of `ceil(rows / 8)` bytes, lowest bit first.
   - The present values as Float64.
4. Only in `KVICK002`, between frames: u32 `0xfffffffe`, u32 length of at most 1 MiB, u32 zero, then
   JSON that replaces the metadata.
5. The end: u32 `0xffffffff`, u32 zero, u32 zero, u64 count of all present values.

Every column must reach its length, and nothing may follow the end. Use frames of equal length, so
that the renderer finds a row without a search.
