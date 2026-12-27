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
    pub(crate) fn first_present(&self, range: Range<usize>, forward: bool) -> Option<usize> {
        let range = range.start..range.end.min(self.length);
        if range.is_empty() {
            return None;
        }
        let lo = self
            .chunks
            .partition_point(|chunk| chunk.start + chunk.length <= range.start);
        let hi = self.chunks.partition_point(|chunk| chunk.start < range.end);
        let chunks: Box<dyn Iterator<Item = &Arc<PackedChunk>> + '_> = if forward {
            Box::new(self.chunks[lo..hi].iter())
        } else {
            Box::new(self.chunks[lo..hi].iter().rev())
        };
        for chunk in chunks {
            let start = range.start.saturating_sub(chunk.start);
            let end = range.end.saturating_sub(chunk.start).min(chunk.length);
            match &chunk.presence {
                Presence::None => continue,
                Presence::All => {
                    let values = &chunk.values[start..end];
                    let index = if forward {
                        values.iter().position(|value| value.is_finite())
                    } else {
                        values.iter().rposition(|value| value.is_finite())
                    };
                    if let Some(index) = index {
                        return Some(chunk.start + start + index);
                    }
                }
                Presence::Bitmap { words, ranks } => {
                    let indices: Box<dyn Iterator<Item = usize>> = if forward {
                        Box::new(start / 64..end.div_ceil(64))
                    } else {
                        Box::new((start / 64..end.div_ceil(64)).rev())
                    };
                    for index in indices {
                        let lower = start.saturating_sub(index * 64).min(64);
                        let upper = end.saturating_sub(index * 64).min(64);
                        let mut word =
                            words[index] & (u64::MAX.checked_shl(lower as u32).unwrap_or(0));
                        if upper < 64 {
                            word &= (1u64 << upper) - 1;
                        }
                        while word != 0 {
                            let bit = if forward {
                                word.trailing_zeros() as usize
                            } else {
                                63 - word.leading_zeros() as usize
                            };
                            let packed = packed_rank(words, ranks, index * 64 + bit);
                            if chunk.values[packed].is_finite() {
                                return Some(chunk.start + index * 64 + bit);
                            }
                            word &= !(1u64 << bit);
                        }
                    }
                }
            }
        }
        None
    }
    /// Iterate retained values directly, skipping absent bitmap spans without
    /// allocating a dense column or doing a rank/binary search per sample.
    pub(crate) fn visit_present(&self, range: Range<usize>, mut visit: impl FnMut(usize, f64)) {
        let range = range.start..range.end.min(self.length);
        if range.is_empty() {
            return;
        }
        for chunk in self
            .chunks
            .iter()
            .skip_while(|chunk| chunk.start + chunk.length <= range.start)
            .take_while(|chunk| chunk.start < range.end)
        {
            match &chunk.presence {
                Presence::None => {}
                Presence::All => {
                    let lo = range.start.saturating_sub(chunk.start);
                    let hi = range.end.saturating_sub(chunk.start).min(chunk.length);
                    for (offset, value) in chunk.values[lo..hi].iter().enumerate() {
                        visit(chunk.start + lo + offset, *value);
                    }
                }
                Presence::Bitmap { words, ranks } => {
                    let lo = range.start.saturating_sub(chunk.start) / 64;
                    let hi = range
                        .end
                        .saturating_sub(chunk.start)
                        .min(chunk.length)
                        .div_ceil(64);
                    for word_index in lo..hi {
                        let mut word = words[word_index];
                        let mut packed = ranks[word_index] as usize;
                        while word != 0 {
                            let bit = word.trailing_zeros() as usize;
                            let index = chunk.start + word_index * 64 + bit;
                            if range.contains(&index) {
                                visit(index, chunk.values[packed]);
                            }
                            packed += 1;
                            word &= word - 1;
                        }
                    }
                }
            }
        }
    }
    pub(super) fn prefix(&self, length: usize) -> Self {
        Self {
            length,
            chunks: self
                .chunks
                .iter()
                .take_while(|chunk| chunk.start < length)
                .cloned()
                .collect(),
        }
    }
    pub(super) fn extends(&self, previous: &Self) -> bool {
        self.length > previous.length
            && self.chunks.len() >= previous.chunks.len()
            && self
                .chunks
                .iter()
                .zip(&previous.chunks)
                .all(|(a, b)| Arc::ptr_eq(a, b))
    }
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
    /// Adds the values of a range to `output`, with NaN for the missing ones.
    pub(super) fn read(&self, range: Range<usize>, output: &mut Vec<f64>) {
        let end = range.end.min(self.length);
        let first = self
            .chunks
            .partition_point(|chunk| chunk.start + chunk.length <= range.start);
        for chunk in &self.chunks[first..] {
            if chunk.start >= end {
                break;
            }
            let part = range.start.max(chunk.start) - chunk.start
                ..end.min(chunk.start + chunk.length) - chunk.start;
            match &chunk.presence {
                Presence::None => output.resize(output.len() + part.len(), f64::NAN),
                Presence::All => output.extend_from_slice(&chunk.values[part]),
                Presence::Bitmap { words, ranks } => {
                    let mut next = packed_rank(words, ranks, part.start);
                    output.extend(part.map(|index| {
                        if words[index / 64] & (1 << (index % 64)) == 0 {
                            return f64::NAN;
                        }
                        next += 1;
                        chunk.values[next - 1]
                    }));
                }
            }
        }
    }
    /// The chunk that holds a row. Servers mostly send equal chunks, which need no search.
    #[inline]
    fn chunk_at(&self, index: usize) -> usize {
        let guess = index / self.chunks[0].length.max(1);
        match self.chunks.get(guess) {
            Some(chunk) if chunk.start <= index && index < chunk.start + chunk.length => guess,
            _ => self
                .chunks
                .partition_point(|chunk| chunk.start + chunk.length <= index),
        }
    }

    /// The first row and the values of a chunk without gaps.
    pub(super) fn dense_chunk(&self, index: usize) -> Option<(usize, &[f64])> {
        if index >= self.length {
            return None;
        }
        let chunk = &self.chunks[self.chunk_at(index)];
        let length = chunk.length.min(self.length - chunk.start);
        matches!(chunk.presence, Presence::All).then(|| (chunk.start, &chunk.values[..length]))
    }

    pub(super) fn value_at(&self, index: usize) -> f64 {
        if index >= self.length {
            return f64::NAN;
        }
        let chunk = &self.chunks[self.chunk_at(index)];
        let index = index - chunk.start;
        let packed_index = match &chunk.presence {
            Presence::None => return f64::NAN,
            Presence::All => index,
            Presence::Bitmap { words, ranks } => {
                if words[index / 64] & (1 << (index % 64)) == 0 {
                    return f64::NAN;
                }
                packed_rank(words, ranks, index)
            }
        };
        chunk.values[packed_index]
    }
}

/// How many values are present before an index.
fn packed_rank(words: &[u64], ranks: &[u32], index: usize) -> usize {
    let before = words[index / 64] & ((1u64 << (index % 64)) - 1);
    ranks[index / 64] as usize + before.count_ones() as usize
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
        let unprepared_values = self.unprepared_values + appended.len();
        if !memory_has_room_to_draw(unprepared_values) {
            return Err(MEMORY_FULL.into());
        }
        // Existing snapshots share immutable chunks; appending never clones source values.
        Arc::make_mut(values).append(length, presence, bitmap, appended)?;
        self.unprepared_values = unprepared_values;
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
    fn nearest_presence_skips_empty_chunks_word_boundaries_and_nonfinite_values() {
        let mut source = PackedColumn::default();
        source
            .append(3, 1, &[], vec![f64::NAN, 2.0, f64::NAN])
            .unwrap();
        source.append(500_000, 0, &[], vec![]).unwrap();
        let mut bitmap = vec![0; 17];
        for index in [0, 63, 64, 65, 129] {
            bitmap[index / 8] |= 1 << (index % 8);
        }
        source
            .append(130, 2, &bitmap, vec![3.0, f64::NAN, 4.0, f64::NAN, 5.0])
            .unwrap();
        for range in [0..source.length, 1..2, 499_990..500_100, 500_068..600_000] {
            let mut read = Vec::new();
            source.read(range.clone(), &mut read);
            let expected: Vec<_> = (range.start..range.end.min(source.length))
                .map(|index| source.value_at(index).to_bits())
                .collect();
            let read: Vec<_> = read.into_iter().map(f64::to_bits).collect();
            assert_eq!(read, expected);
        }
        assert_eq!(source.first_present(0..source.length, true), Some(1));
        assert_eq!(source.first_present(2..source.length, true), Some(500_003));
        assert_eq!(source.first_present(3..500_067, false), Some(500_003));
        assert_eq!(
            source.first_present(500_004..source.length, true),
            Some(500_067)
        );
        assert_eq!(
            source.first_present(500_068..source.length, true),
            Some(500_132)
        );
        assert_eq!(source.first_present(0..source.length, false), Some(500_132));
        assert_eq!(source.first_present(3..500_003, true), None);
        assert_eq!(source.first_present(10..10, false), None);
    }
    #[test]
    fn a_prefix_that_ends_inside_a_chunk_hides_the_rows_after_it() {
        for (presence, bitmap) in [(1, vec![]), (2, vec![0b1111])] {
            let mut source = PackedColumn::default();
            source
                .append(4, presence, &bitmap, vec![1.0, 2.0, 3.0, 4.0])
                .unwrap();
            let prefix = source.prefix(2);
            assert_eq!(prefix.first_present(0..4, false), Some(1));
            assert_eq!(prefix.first_present(2..4, true), None);
            let mut visited = Vec::new();
            prefix.visit_present(0..4, |index, value| visited.push((index, value)));
            assert_eq!(visited, [(0, 1.0), (1, 2.0)]);
        }
    }
    #[test]
    fn a_rejected_chunk_does_not_count_as_waiting_values() {
        let mut store = DataStore::default();
        store.reset_nullable("y".into()).unwrap();
        assert!(store.append_nullable("y", 3, 1, &[], vec![1.0]).is_err());
        assert_eq!(store.unprepared_values, 0);
        store.append_nullable("y", 1, 1, &[], vec![1.0]).unwrap();
        assert_eq!(store.unprepared_values, 1);
    }
    #[test]
    fn values_are_found_in_equal_and_unequal_chunks() {
        for lengths in [vec![100, 100, 100, 40], vec![0, 7, 100, 3, 250, 1]] {
            let mut source = PackedColumn::default();
            for &length in &lengths {
                let from = source.length;
                let values = (from..from + length).map(|index| index as f64).collect();
                source
                    .append(length, u8::from(length > 0), &[], values)
                    .unwrap();
            }
            source.append(5, 0, &[], vec![]).unwrap();
            let rows = source.length;
            let column = StoredColumn::Packed {
                values: Arc::new(source),
                revision: 1,
            };
            let nearby = NearbyValues::new(&column);
            for index in (0..rows + 2).chain((0..rows).rev()) {
                let expected = if index < rows - 5 {
                    index as f64
                } else {
                    f64::NAN
                };
                assert_eq!(column.value_at(index).to_bits(), expected.to_bits());
                assert_eq!(nearby.at(index).to_bits(), expected.to_bits());
            }
        }
    }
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
