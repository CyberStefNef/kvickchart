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

struct Frame {
    column: usize,
    length: usize,
    observed: usize,
    bytes: usize,
}
struct StreamDecoder {
    columns: Vec<Arc<PackedColumn>>,
    info: Vec<StreamColumnInfo>,
    pending: Vec<u8>,
    frame: Option<Frame>,
    points: u64,
    complete: bool,
    max_pending_bytes: usize,
}
impl StreamDecoder {
    fn new(lengths: Vec<usize>) -> Self {
        Self {
            columns: lengths.iter().map(|_| Arc::default()).collect(),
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
        }
    }
    fn write(&mut self, mut bytes: &[u8]) -> Result<(), String> {
        while !bytes.is_empty() {
            if self.complete {
                return Err("Trailing bytes after the source terminator".into());
            }
            let expected = self.frame.as_ref().map_or(12, |frame| frame.bytes);
            let count = bytes.len().min(expected - self.pending.len());
            self.pending
                .try_reserve(count)
                .map_err(|_| "Source frame allocation failed")?;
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
                } else {
                    let bitmap_bytes = if frame.observed > 0 && frame.observed < frame.length {
                        frame.length.div_ceil(8)
                    } else {
                        0
                    };
                    let mut values = Vec::new();
                    values
                        .try_reserve_exact(frame.observed)
                        .map_err(|_| "Source values allocation failed")?;
                    let info = &mut self.info[frame.column];
                    for bytes in payload[bitmap_bytes..].chunks_exact(8) {
                        let value = f64::from_le_bytes(bytes.try_into().unwrap());
                        if value.is_infinite() {
                            return Err("Source values must not be infinite".into());
                        }
                        if value.is_finite() {
                            info.domain = Some(info.domain.map_or([value, value], |[min, max]| {
                                [min.min(value), max.max(value)]
                            }));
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
                    Arc::make_mut(&mut self.columns[frame.column]).append(
                        frame.length,
                        presence,
                        &payload[..bitmap_bytes],
                        values,
                    )?;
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
                let body_bytes = if column == u32::MAX as usize {
                    if length != 0 || observed != 0 {
                        return Err("Invalid source terminator".into());
                    }
                    8
                } else {
                    let info = self.info.get(column).ok_or("Unknown source column")?;
                    if length == 0
                        || observed > length
                        || length > info.length - self.columns[column].length
                    {
                        return Err("Invalid source frame length".into());
                    }
                    let bitmap = if observed > 0 && observed < length {
                        length.div_ceil(8)
                    } else {
                        0
                    };
                    observed
                        .checked_mul(8)
                        .and_then(|size| size.checked_add(bitmap))
                        .ok_or("Source frame size overflow")?
                };
                self.frame = Some(Frame {
                    column,
                    length,
                    observed,
                    bytes: body_bytes,
                });
                // A missing-only frame has no body, so consume it even at a network boundary.
                if body_bytes == 0 {
                    self.frame = None;
                    Arc::make_mut(&mut self.columns[column]).append(length, 0, &[], vec![])?;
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
    pub fn max_pending_bytes(&self) -> usize {
        self.decoder.max_pending_bytes
    }
}
#[wasm_bindgen]
impl KvickChart {
    pub fn bind_stream_column(
        &mut self,
        field_id: String,
        source: &WasmStreamSource,
        index: usize,
    ) -> Result<(), JsValue> {
        source
            .decoder
            .finish()
            .map_err(|error| JsValue::from_str(&error))?;
        validate_field_id(&field_id)?;
        let column = source
            .decoder
            .columns
            .get(index)
            .ok_or_else(|| JsValue::from_str("Unknown source column"))?;
        self.data_store.columns.insert(
            field_id.clone(),
            StoredColumn::Packed {
                values: Arc::clone(column),
                revision: 1,
            },
        );
        self.data_store
            .changes
            .insert(field_id, StoredColumnChange::Replace);
        self.bump_native_scene_revision();
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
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
        assert_eq!(prepared.series["temperature"].rows.len(), 3);
        for (name, column) in &store.columns {
            let index = fields.iter().position(|field| field == name).unwrap();
            let StoredColumn::Packed { values, .. } = column else {
                panic!("Stream was materialized")
            };
            assert!(Arc::ptr_eq(values, &decoder.columns[index]));
        }
        let row = &prepared.series["temperature"].rows[1];
        assert_eq!(row.values[..3], [4.0, 3.0, 6.0]);
    }
}
