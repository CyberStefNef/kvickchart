//! Authoritative nullable source storage: packed f64 values and presence/rank metadata.
//! No dense array of missing slots is allocated, including for rendering and picking.
use super::*;

#[derive(Clone, Debug, Default)]
pub(super) struct PackedColumn {
    chunks: Vec<Arc<PackedChunk>>,
    pub(super) length: usize,
}

#[derive(Debug)]
struct PackedChunk {
    start: usize,
    length: usize,
    values: Box<[f64]>,
    presence: Presence,
}

#[derive(Debug)]
enum Presence {
    All,
    None,
    Bitmap {
        words: Box<[u64]>,
        ranks: Box<[u32]>,
    },
}

impl PackedColumn {
    pub(super) fn append(
        &mut self,
        length: usize,
        presence: u8,
        bitmap: &[u8],
        values: Vec<f64>,
    ) -> Result<(), String> {
        let next_length = self
            .length
            .checked_add(length)
            .ok_or("Nullable column length overflow")?;
        let presence = match presence {
            0 if bitmap.is_empty() && values.is_empty() => Presence::None,
            1 if bitmap.is_empty() && values.len() == length => Presence::All,
            2 if bitmap.len() == length.div_ceil(8) => {
                let mut words = Vec::with_capacity(length.div_ceil(64));
                let mut ranks = Vec::with_capacity(length.div_ceil(64));
                let mut count = 0u32;
                for bytes in bitmap.chunks(8) {
                    let mut word = [0u8; 8];
                    word[..bytes.len()].copy_from_slice(bytes);
                    let word = u64::from_le_bytes(word);
                    ranks.push(count);
                    count = count
                        .checked_add(word.count_ones())
                        .ok_or("Nullable chunk rank overflow")?;
                    words.push(word);
                }
                if count as usize != values.len()
                    || (!length.is_multiple_of(64)
                        && words.last().is_some_and(|word| word >> (length % 64) != 0))
                {
                    return Err(
                        "Nullable bitmap does not match its logical length and packed values"
                            .into(),
                    );
                }
                Presence::Bitmap {
                    words: words.into_boxed_slice(),
                    ranks: ranks.into_boxed_slice(),
                }
            }
            _ => return Err("Invalid nullable chunk presence, length or values".into()),
        };
        if length > 0 {
            self.chunks.push(Arc::new(PackedChunk {
                start: self.length,
                length,
                values: values.into_boxed_slice(),
                presence,
            }));
        }
        self.length = next_length;
        Ok(())
    }

    #[inline]
    pub(super) fn value_at(&self, index: usize) -> f64 {
        if index >= self.length {
            return f64::NAN;
        }
        let chunk_index = self
            .chunks
            .partition_point(|chunk| chunk.start + chunk.length <= index);
        let chunk = &self.chunks[chunk_index];
        let index = index - chunk.start;
        let packed_index = match &chunk.presence {
            Presence::None => return f64::NAN,
            Presence::All => index,
            Presence::Bitmap { words, ranks } => {
                let word = words[index / 64];
                let mask = 1u64 << (index % 64);
                if word & mask == 0 {
                    return f64::NAN;
                }
                ranks[index / 64] as usize + (word & (mask - 1)).count_ones() as usize
            }
        };
        chunk.values[packed_index]
    }
}

impl DataStore {
    pub(super) fn reset_nullable(&mut self, field_id: String) -> Result<(), JsValue> {
        validate_field_id(&field_id)?;
        let revision = self
            .columns
            .get(&field_id)
            .map_or(1, |column| column.revision().wrapping_add(1));
        self.provenance.remove(&field_id);
        self.columns.insert(
            field_id.clone(),
            StoredColumn::Packed {
                values: Arc::default(),
                revision,
            },
        );
        self.changes.insert(field_id, StoredColumnChange::Replace);
        Ok(())
    }

    pub(super) fn append_nullable(
        &mut self,
        field_id: &str,
        length: usize,
        presence: u8,
        bitmap: &[u8],
        appended: Vec<f64>,
    ) -> Result<(), String> {
        let Some(StoredColumn::Packed { values, revision }) = self.columns.get_mut(field_id) else {
            return Err(format!(
                "Column {field_id} must be initialized as nullable before append"
            ));
        };
        // Existing snapshots share immutable chunks; appending never clones source values.
        Arc::make_mut(values).append(length, presence, bitmap, appended)?;
        *revision = revision.wrapping_add(1);
        self.changes
            .insert(field_id.to_owned(), StoredColumnChange::Replace);
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn packed_source_preserves_values_gaps_chunk_boundaries_and_snapshot_ownership() {
        let mut source = PackedColumn::default();
        source.append(3, 1, &[], vec![1.125, 2.25, 3.5]).unwrap();
        source.append(100_000, 0, &[], vec![]).unwrap();
        let mut bitmap = vec![0; 17];
        for index in [0, 63, 64, 65, 129] {
            bitmap[index / 8] |= 1 << (index % 8);
        }
        source
            .append(130, 2, &bitmap, vec![4.125, 5.25, 6.5, 7.75, 8.875])
            .unwrap();
        for (offset, value) in [(0, 4.125), (63, 5.25), (64, 6.5), (65, 7.75), (129, 8.875)] {
            assert_eq!(source.value_at(100_003 + offset), value);
        }
        for index in [3, 100_002, 100_004, source.length] {
            assert!(source.value_at(index).is_nan());
        }
        assert_eq!(
            source.chunks.iter().map(|c| c.values.len()).sum::<usize>(),
            8
        );
        let snapshot = source.clone();
        source.append(1, 1, &[], vec![9.0]).unwrap();
        assert!(Arc::ptr_eq(&source.chunks[2], &snapshot.chunks[2]));
        assert!(snapshot.value_at(snapshot.length).is_nan());
    }
    #[test]
    fn malformed_chunks_do_not_modify_source() {
        let mut source = PackedColumn::default();
        for (len, kind, bitmap, values) in [
            (1, 2, vec![2], vec![1.0]),
            (9, 2, vec![1], vec![1.0]),
            (2, 1, vec![], vec![1.0]),
            (1, 0, vec![], vec![1.0]),
        ] {
            assert!(source.append(len, kind, &bitmap, values).is_err());
            assert_eq!(source.length, 0);
            assert!(source.chunks.is_empty());
        }
    }
}
