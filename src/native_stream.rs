//! Incremental packed-column transport decoder. Only one frame is staged;
//! completed observations are stored directly in the authoritative source.
use super::*;
use js_sys::Uint32Array;

#[derive(Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct StreamColumnInfo {
    length: usize,
    domain: Option<[f64; 2]>,
}
#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct StreamColumnSnapshot {
    length: usize,
    received_length: usize,
    domain: Option<[f64; 2]>,
}

fn join_domains(a: [f64; 2], b: [f64; 2]) -> [f64; 2] {
    [a[0].min(b[0]), a[1].max(b[1])]
}

struct Frame {
    column: usize,
    length: usize,
    observed: usize,
    /// Of the body, and of the bitmap that it begins with.
    bytes: usize,
    bitmap_bytes: usize,
}
struct StreamDecoder {
    columns: Vec<Arc<PackedColumn>>,
    info: Vec<StreamColumnInfo>,
    /// The first row and the domain of each frame of a column.
    frames: Vec<Vec<(usize, [f64; 2])>>,
    has_room: fn(usize) -> bool,
    pending: Vec<u8>,
    frame: Option<Frame>,
    points: u64,
    complete: bool,
    max_pending_bytes: usize,
    metadata: Option<String>,
    /// A frame had no room. The ones before it stay.
    memory_full: bool,
}
impl StreamDecoder {
    fn new(lengths: Vec<usize>) -> Self {
        Self {
            columns: lengths.iter().map(|_| Arc::default()).collect(),
            frames: vec![Vec::new(); lengths.len()],
            has_room: memory_has_room_to_draw,
            info: lengths
                .into_iter()
                .map(|length| StreamColumnInfo {
                    length,
                    domain: None,
                })
                .collect(),
            pending: Vec::new(),
            frame: None,
            points: 0,
            complete: false,
            max_pending_bytes: 0,
            metadata: None,
            memory_full: false,
        }
    }
    fn write(&mut self, bytes: &[u8]) -> Result<(), String> {
        match self.decode(bytes) {
            // The chart goes on with what it has.
            Err(error) if error == MEMORY_FULL && self.received_length() > 0 => {
                self.memory_full = true;
                Ok(())
            }
            result => result,
        }
    }
    fn received_length(&self) -> usize {
        self.columns
            .iter()
            .map(|column| column.length)
            .min()
            .unwrap_or(0)
    }
    /// Of the rows that a chart can show. The memory can be full before each column has them all.
    fn domain(&self, column: usize) -> Option<[f64; 2]> {
        if !self.memory_full {
            return self.info[column].domain;
        }
        let rows = self.received_length();
        let shown = self.frames[column]
            .iter()
            .take_while(|frame| frame.0 < rows);
        shown.map(|frame| frame.1).reduce(join_domains)
    }
    fn decode(&mut self, mut bytes: &[u8]) -> Result<(), String> {
        while !bytes.is_empty() {
            if self.complete {
                return Err("Trailing bytes after the source terminator".into());
            }
            let expected = self.frame.as_ref().map_or(12, |frame| frame.bytes);
            let count = bytes.len().min(expected - self.pending.len());
            self.pending.try_reserve(count).map_err(|_| MEMORY_FULL)?;
            self.pending.extend_from_slice(&bytes[..count]);
            bytes = &bytes[count..];
            self.max_pending_bytes = self.max_pending_bytes.max(self.pending.len());
            if self.pending.len() < expected {
                continue;
            }
            if let Some(frame) = self.frame.take() {
                let payload = std::mem::take(&mut self.pending);
                if frame.column == u32::MAX as usize {
                    let declared = u64::from_le_bytes(payload.as_slice().try_into().unwrap());
                    if declared != self.points
                        || self
                            .columns
                            .iter()
                            .zip(&self.info)
                            .any(|(column, info)| column.length != info.length)
                    {
                        return Err(
                            "Incomplete source columns or incorrect observation count".into()
                        );
                    }
                    self.complete = true;
                } else if frame.column == u32::MAX as usize - 1 {
                    self.metadata = Some(
                        String::from_utf8(payload).map_err(|_| "Invalid source metadata UTF-8")?,
                    );
                } else {
                    if !(self.has_room)(self.points as usize) {
                        return Err(MEMORY_FULL.into());
                    }
                    let mut values = Vec::new();
                    values
                        .try_reserve_exact(frame.observed)
                        .map_err(|_| MEMORY_FULL)?;
                    let mut domain: Option<[f64; 2]> = None;
                    for bytes in payload[frame.bitmap_bytes..].as_chunks().0 {
                        let value = f64::from_le_bytes(*bytes);
                        if value.is_infinite() {
                            return Err("Source values must not be infinite".into());
                        }
                        if value.is_finite() {
                            domain = Some(
                                domain
                                    .map_or([value; 2], |domain| join_domains(domain, [value; 2])),
                            );
                        }
                        values.push(value);
                    }
                    let presence = if frame.observed == 0 {
                        0
                    } else if frame.observed == frame.length {
                        1
                    } else {
                        2
                    };
                    let start = self.columns[frame.column].length;
                    Arc::make_mut(&mut self.columns[frame.column]).append(
                        frame.length,
                        presence,
                        &payload[..frame.bitmap_bytes],
                        values,
                    )?;
                    if let Some(domain) = domain {
                        self.frames[frame.column].push((start, domain));
                        let all = &mut self.info[frame.column].domain;
                        *all = Some(all.map_or(domain, |all| join_domains(all, domain)));
                    }
                    self.points = self
                        .points
                        .checked_add(frame.observed as u64)
                        .ok_or("Source count overflow")?;
                }
            } else {
                let column = u32::from_le_bytes(self.pending[0..4].try_into().unwrap()) as usize;
                let length = u32::from_le_bytes(self.pending[4..8].try_into().unwrap()) as usize;
                let observed = u32::from_le_bytes(self.pending[8..12].try_into().unwrap()) as usize;
                self.pending.clear();
                let mut bitmap_bytes = 0;
                let body_bytes = if column == u32::MAX as usize {
                    if length != 0 || observed != 0 {
                        return Err("Invalid source terminator".into());
                    }
                    8
                } else if column == u32::MAX as usize - 1 {
                    if observed != 0 || length == 0 {
                        return Err("Invalid source metadata frame".into());
                    }
                    length
                } else {
                    let info = self.info.get(column).ok_or("Unknown source column")?;
                    if length == 0
                        || observed > length
                        || length > info.length - self.columns[column].length
                    {
                        return Err("Invalid source frame length".into());
                    }
                    if observed > 0 && observed < length {
                        bitmap_bytes = length.div_ceil(8);
                    }
                    observed
                        .checked_mul(8)
                        .and_then(|size| size.checked_add(bitmap_bytes))
                        .ok_or("Source frame size overflow")?
                };
                // A missing-only frame has no body, so consume it even at a network boundary.
                if body_bytes == 0 {
                    Arc::make_mut(&mut self.columns[column]).append(length, 0, &[], vec![])?;
                } else {
                    self.frame = Some(Frame {
                        column,
                        length,
                        observed,
                        bytes: body_bytes,
                        bitmap_bytes,
                    });
                }
            }
        }
        Ok(())
    }
    fn finish(&self) -> Result<(), String> {
        if self.complete {
            Ok(())
        } else {
            Err("Source stream ended before its terminator".into())
        }
    }
}

#[wasm_bindgen]
pub struct WasmStreamSource {
    decoder: StreamDecoder,
}
#[wasm_bindgen]
impl WasmStreamSource {
    #[wasm_bindgen(constructor)]
    pub fn new(lengths: Uint32Array) -> Self {
        Self {
            decoder: StreamDecoder::new(lengths.to_vec().into_iter().map(|n| n as usize).collect()),
        }
    }
    pub fn write(&mut self, bytes: Uint8Array) -> Result<f64, JsValue> {
        self.decoder
            .write(&bytes.to_vec())
            .map_err(|error| JsValue::from_str(&error))?;
        Ok(self.decoder.points as f64)
    }
    pub fn finish(&self) -> Result<JsValue, JsValue> {
        self.decoder
            .finish()
            .map_err(|error| JsValue::from_str(&error))?;
        serde_wasm_bindgen::to_value(&self.decoder.info).map_err(js_error)
    }
    /// Metadata only. Values stay in immutable packed chunks, including while rendering.
    pub fn snapshot(&self) -> Result<JsValue, JsValue> {
        let columns: Vec<_> = self
            .decoder
            .info
            .iter()
            .zip(&self.decoder.columns)
            .enumerate()
            .map(|(index, (info, column))| StreamColumnSnapshot {
                length: info.length,
                received_length: column.length,
                domain: self.decoder.domain(index),
            })
            .collect();
        serde_wasm_bindgen::to_value(&columns).map_err(js_error)
    }
    /// Whether a frame had no room. The source keeps the ones before it.
    pub fn memory_full(&self) -> bool {
        self.decoder.memory_full
    }
    pub fn max_pending_bytes(&self) -> usize {
        self.decoder.max_pending_bytes
    }
    pub fn take_metadata(&mut self) -> Option<String> {
        self.decoder.metadata.take()
    }
    pub fn received_length(&self) -> usize {
        self.decoder.received_length()
    }
}
#[wasm_bindgen]
impl KvickChart {
    pub fn bind_stream_column(
        &mut self,
        field_id: String,
        source: &WasmStreamSource,
        index: usize,
        length: Option<usize>,
    ) -> Result<(), JsValue> {
        validate_field_id(&field_id)?;
        let column = source
            .decoder
            .columns
            .get(index)
            .ok_or_else(|| JsValue::from_str("Unknown source column"))?;
        let prefix;
        let column = if let Some(length) = length {
            if length > column.length {
                return Err(JsValue::from_str("Stream prefix is not received"));
            }
            if length < column.length {
                prefix = Arc::new(column.prefix(length));
                &prefix
            } else {
                column
            }
        } else {
            column
        };
        if matches!(self.data_store.columns.get(&field_id), Some(StoredColumn::Packed { values, .. }) if Arc::ptr_eq(values, column))
        {
            return Ok(());
        }
        let previous = self.data_store.columns.get(&field_id);
        let revision = previous.map_or(1, |column| column.revision().wrapping_add(1));
        let appended = previous.and_then(|previous| {
            let StoredColumn::Packed { values, revision } = previous else {
                return None;
            };
            column.extends(values).then_some((*revision, values.length))
        });
        self.data_store.columns.insert(
            field_id.clone(),
            StoredColumn::Packed {
                values: Arc::clone(column),
                revision,
            },
        );
        if let Some((revision, length)) = appended {
            self.data_store.record_append(&field_id, revision, length);
        } else {
            self.data_store
                .changes
                .insert(field_id, StoredColumnChange::Replace);
        }
        self.bump_native_scene_revision();
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn partial_render_snapshots_share_received_chunks_and_preserve_old_values() {
        let mut decoder = StreamDecoder::new(vec![4]);
        let frame = |values: [f64; 2]| {
            let mut bytes = Vec::new();
            for word in [0u32, 2, 2] {
                bytes.extend(word.to_le_bytes());
            }
            for value in values {
                bytes.extend(value.to_le_bytes());
            }
            bytes
        };
        decoder.write(&frame([1.0, 2.0])).unwrap();
        let previous = Arc::clone(&decoder.columns[0]);
        assert!(decoder.finish().is_err());
        decoder.write(&frame([3.0, 4.0])).unwrap();
        assert!(decoder.columns[0].extends(&previous));
        assert_eq!(previous.length, 2);
        assert!(previous.value_at(2).is_nan());
        let prefix = decoder.columns[0].prefix(2);
        assert_eq!(prefix.value_at(1), 2.0);
        assert!(prefix.value_at(2).is_nan());
        assert_eq!(decoder.columns[0].value_at(3), 4.0);
    }

    #[test]
    fn a_full_memory_leaves_the_domains_of_the_rows_that_every_column_has() {
        let frame = |column: u32, values: [f64; 2]| {
            let mut bytes = Vec::new();
            for word in [column, 2, 2] {
                bytes.extend(word.to_le_bytes());
            }
            bytes.extend(values.map(f64::to_le_bytes).as_flattened());
            bytes
        };
        let mut decoder = StreamDecoder::new(vec![4, 4]);
        decoder.has_room = |points| points < 6;
        decoder.write(&frame(0, [1.0, 2.0])).unwrap();
        decoder.write(&frame(1, [5.0, 6.0])).unwrap();
        decoder.write(&frame(0, [3.0, 40.0])).unwrap();
        assert_eq!(decoder.domain(0), Some([1.0, 40.0]));
        decoder.write(&frame(1, [70.0, 8.0])).unwrap();
        assert!(decoder.memory_full);
        assert_eq!(decoder.received_length(), 2);
        assert_eq!(decoder.domain(0), Some([1.0, 2.0]));
        assert_eq!(decoder.domain(1), Some([5.0, 6.0]));
    }

    fn fixture() -> Vec<u8> {
        let mut bytes = Vec::new();
        for word in [0u32, 3, 2] {
            bytes.extend(word.to_le_bytes());
        }
        bytes.push(5);
        bytes.extend(1.125f64.to_le_bytes());
        bytes.extend(9.75f64.to_le_bytes());
        for word in [1u32, 100_000, 0] {
            bytes.extend(word.to_le_bytes());
        }
        for word in [u32::MAX, 0, 0] {
            bytes.extend(word.to_le_bytes());
        }
        bytes.extend(2u64.to_le_bytes());
        bytes
    }
    #[test]
    fn source_decoder_handles_every_network_boundary_without_dense_missing_slots() {
        let bytes = fixture();
        for boundary in 1..=bytes.len() {
            let mut decoder = StreamDecoder::new(vec![3, 100_000]);
            for chunk in bytes.chunks(boundary) {
                decoder.write(chunk).unwrap();
            }
            decoder.finish().unwrap();
            assert_eq!(decoder.columns[0].value_at(0), 1.125);
            assert!(decoder.columns[0].value_at(1).is_nan());
            assert_eq!(decoder.columns[0].value_at(2), 9.75);
            assert!(decoder.columns[1].value_at(99_999).is_nan());
            assert_eq!(decoder.info[0].domain, Some([1.125, 9.75]));
            assert_eq!(decoder.points, 2);
            assert!(decoder.max_pending_bytes <= 17);
        }
    }
    #[test]
    fn source_decoder_rejects_truncation_trailing_bytes_and_incomplete_columns() {
        let bytes = fixture();
        for end in 0..bytes.len() {
            let mut decoder = StreamDecoder::new(vec![3, 100_000]);
            decoder.write(&bytes[..end]).unwrap();
            assert!(decoder.finish().is_err());
        }
        let mut decoder = StreamDecoder::new(vec![3, 100_001]);
        assert!(decoder.write(&bytes).is_err());
        let mut decoder = StreamDecoder::new(vec![3, 100_000]);
        decoder.write(&bytes).unwrap();
        assert!(decoder.write(&[1]).is_err());
    }
    #[test]
    fn streamed_category_and_financial_channels_prepare_without_dense_copies() {
        let fields = ["time", "temperature", "open", "low", "high"];
        let channels = [
            [0.0, 1.0, 2.0],
            [3.0, 5.0, 4.0],
            [2.0, 4.0, 5.0],
            [1.0, 3.0, 2.0],
            [4.0, 6.0, 7.0],
        ];
        let mut bytes = Vec::new();
        for (index, values) in channels.iter().enumerate() {
            for word in [index as u32, 3, 3] {
                bytes.extend(word.to_le_bytes());
            }
            for value in values {
                bytes.extend(f64::to_le_bytes(*value));
            }
        }
        for word in [u32::MAX, 0, 0] {
            bytes.extend(word.to_le_bytes());
        }
        bytes.extend(15u64.to_le_bytes());
        let mut decoder = StreamDecoder::new(vec![3; 5]);
        for chunk in bytes.chunks(7) {
            decoder.write(chunk).unwrap();
        }
        decoder.finish().unwrap();
        let mut store = DataStore::default();
        for (index, name) in fields.iter().enumerate() {
            store.columns.insert(
                (*name).into(),
                StoredColumn::Packed {
                    values: decoder.columns[index].clone(),
                    revision: 1,
                },
            );
        }
        let mut input = crate::data_store_tests::native_render_input();
        input.axes[0].kind = crate::axis_ticks::AxisKind::Category;
        input.axes[0].category_count = Some(3);
        input.axis_domains.get_mut("timeAxis").unwrap().domain = [-0.5, 2.5];
        input.series[0].mark = MarkKind::Candlestick;
        input.series[0].options = Some(NativeMarkOptions {
            open: Some("open".into()),
            low: Some("low".into()),
            high: Some("high".into()),
            ..Default::default()
        });
        let layout = prepare_native_layout(&input, &store).unwrap();
        let prepared = layout.mark_data.as_ref().unwrap();
        assert_eq!(prepared.series["temperature"].all_rows().len(), 3);
        for (name, column) in &store.columns {
            let index = fields.iter().position(|field| field == name).unwrap();
            let StoredColumn::Packed { values, .. } = column else {
                panic!("Stream was materialized")
            };
            assert!(Arc::ptr_eq(values, &decoder.columns[index]));
        }
        let row = &prepared.series["temperature"].row(1).unwrap();
        assert_eq!(row.values[..3], [4.0, 3.0, 6.0]);
    }
}
