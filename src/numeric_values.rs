//! Numeric columns in blocks, so that a column grows without a second copy of itself.
use std::sync::Arc;

const BLOCK_BITS: usize = 17;
/// One MiB of values.
pub(super) const BLOCK: usize = 1 << BLOCK_BITS;

pub(super) const MEMORY_FULL: &str = "The memory of the chart is full";

/// Values in blocks. The last ones, too few for a block, lie in small pieces: while a layout
/// still reads a piece, more values need a copy of it, and that happens for every column of a
/// live chart in every frame.
#[derive(Clone, Debug)]
pub(super) struct Blocks<T> {
    blocks: Vec<Arc<Vec<T>>>,
    pieces: Vec<Arc<Vec<T>>>,
    length: usize,
}

pub(super) type NumericValues = Blocks<f64>;

const PIECE_BITS: usize = 12;
const PIECE: usize = 1 << PIECE_BITS;

/// What a column can store.
pub(super) trait BlockValue: Copy + Default {
    fn is_refused(&self) -> bool {
        false
    }
}

impl BlockValue for f64 {
    fn is_refused(&self) -> bool {
        self.is_infinite()
    }
}

impl BlockValue for [f64; 2] {}

#[derive(Debug, PartialEq, Eq)]
pub(super) enum AppendError {
    /// The memory cannot hold the values and what drawing them needs.
    MemoryFull,
    Infinite,
}

impl<T> Default for Blocks<T> {
    fn default() -> Self {
        Self {
            blocks: Vec::new(),
            pieces: Vec::new(),
            length: 0,
        }
    }
}

impl<T: BlockValue> Blocks<T> {
    pub(super) fn len(&self) -> usize {
        self.length
    }

    #[inline]
    pub(super) fn get(&self, index: usize) -> Option<T> {
        if let Some(block) = self.blocks.get(index >> BLOCK_BITS) {
            return block.get(index & (BLOCK - 1)).copied();
        }
        let index = index - (self.blocks.len() << BLOCK_BITS);
        let piece = self.pieces.get(index >> PIECE_BITS)?;
        piece.get(index & (PIECE - 1)).copied()
    }

    /// The first index and the values of the part with this value.
    pub(super) fn block(&self, index: usize) -> Option<(usize, &[T])> {
        if let Some(block) = self.blocks.get(index >> BLOCK_BITS) {
            return Some((index >> BLOCK_BITS << BLOCK_BITS, block));
        }
        let first = self.blocks.len() << BLOCK_BITS;
        let piece = (index - first) >> PIECE_BITS;
        let values = self.pieces.get(piece).filter(|_| index < self.length)?;
        Some((first + (piece << PIECE_BITS), values))
    }

    /// The values of a range, as one slice for each part.
    pub(super) fn slices(&self, range: std::ops::Range<usize>) -> impl Iterator<Item = &[T]> {
        let end = range.end.min(self.length);
        let mut start = range.start;
        std::iter::from_fn(move || {
            let (first, values) = self.block(start).filter(|_| start < end)?;
            let part = &values[start - first..(end - first).min(values.len())];
            start += part.len();
            Some(part)
        })
    }

    pub(super) fn iter(&self) -> impl Iterator<Item = T> {
        self.slices(0..self.length).flatten().copied()
    }

    /// Adds `count` values, which `write` puts into each part from its offset on. Without room for
    /// all of them, or with an infinite one among them, the column stays as it was.
    pub(super) fn append(
        &mut self,
        count: usize,
        write: impl FnMut(usize, &mut [T]),
    ) -> Result<(), AppendError> {
        self.append_if(count, write, || true)
    }

    /// The same, but `accept` can still refuse all of them at the end for a lack of memory.
    pub(super) fn append_if(
        &mut self,
        count: usize,
        mut write: impl FnMut(usize, &mut [T]),
        accept: impl FnOnce() -> bool,
    ) -> Result<(), AppendError> {
        let (length, blocks, pieces) = (self.length, self.blocks.len(), self.pieces.len());
        // The pieces that became a block.
        let mut merged = None;
        let mut result = Ok(());
        let mut done = 0;
        while done < count && result.is_ok() {
            result = self.append_part(count - done, |part| write(done, part), &mut merged);
            done = self.length - length;
        }
        if result.is_ok() && !accept() {
            result = Err(AppendError::MemoryFull);
        }
        if result.is_err() {
            // This must not need any memory.
            self.length = length;
            self.blocks.truncate(blocks);
            if let Some(merged) = merged {
                self.pieces = merged;
            }
            self.pieces.truncate(pieces);
            let rest = length % PIECE;
            if let Some(last) = self.pieces.last_mut().and_then(Arc::get_mut)
                && rest > 0
            {
                last.truncate(rest);
            }
        }
        result
    }

    /// Drops the last values. Whole blocks leave only, so more than `length` can remain.
    pub(super) fn truncate(&mut self, length: usize) {
        let blocks = length.div_ceil(BLOCK);
        if blocks > self.blocks.len() || length >= self.length {
            return;
        }
        self.blocks.truncate(blocks);
        self.pieces.clear();
        self.length = blocks << BLOCK_BITS;
    }

    /// Fills the last piece, or adds another one or a whole block, with up to `count` values.
    fn append_part(
        &mut self,
        count: usize,
        write: impl FnOnce(&mut [T]),
        merged: &mut Option<Vec<Arc<Vec<T>>>>,
    ) -> Result<(), AppendError> {
        let full = |_| AppendError::MemoryFull;
        let fill = |values: &mut Vec<T>, part: usize| {
            let start = values.len();
            values.resize(start + part, T::default());
            write(&mut values[start..]);
            if values[start..].iter().any(T::is_refused) {
                values.truncate(start);
                return Err(AppendError::Infinite);
            }
            Ok(())
        };
        if self.pieces.is_empty() && count >= BLOCK {
            let mut block = Vec::new();
            block.try_reserve_exact(BLOCK).map_err(full)?;
            fill(&mut block, BLOCK)?;
            self.blocks.try_reserve(1).map_err(full)?;
            self.blocks.push(Arc::new(block));
            self.length += BLOCK;
            return Ok(());
        }
        let used = self.length % PIECE;
        let part = count.min(PIECE - used);
        fill(self.last_piece(used, part)?, part)?;
        self.length += part;
        if self.length.is_multiple_of(BLOCK) {
            let mut block = Vec::new();
            block.try_reserve_exact(BLOCK).map_err(full)?;
            for piece in &self.pieces {
                block.extend_from_slice(piece);
            }
            self.blocks.try_reserve(1).map_err(full)?;
            self.blocks.push(Arc::new(block));
            let pieces = std::mem::take(&mut self.pieces);
            merged.get_or_insert(pieces);
        }
        Ok(())
    }

    /// The last piece, or a new one, with room for `part` more values.
    fn last_piece(&mut self, used: usize, part: usize) -> Result<&mut Vec<T>, AppendError> {
        let full = |_| AppendError::MemoryFull;
        if used == 0 {
            let mut piece = Vec::new();
            piece.try_reserve_exact(part).map_err(full)?;
            self.pieces.try_reserve(1).map_err(full)?;
            self.pieces.push(Arc::new(piece));
        }
        let last = self.pieces.last_mut().expect("a started piece");
        let room = Arc::get_mut(last).is_some_and(|piece| piece.capacity() - used >= part);
        if !room {
            // Also when a layout still reads the piece. Extra room serves the next appends.
            let mut piece = Vec::new();
            piece
                .try_reserve_exact((used + part).max(used + used / 2).min(PIECE))
                .map_err(full)?;
            piece.extend_from_slice(&last[..used]);
            *last = Arc::new(piece);
        }
        Ok(Arc::get_mut(last).expect("an unshared piece"))
    }
}

/// Reads values that are close to each other without finding their part each time.
pub(super) struct NearbyBlocks<'a, T> {
    blocks: &'a Blocks<T>,
    part: std::cell::Cell<(usize, &'a [T])>,
}

impl<'a, T: BlockValue> NearbyBlocks<'a, T> {
    pub(super) fn new(blocks: &'a Blocks<T>) -> Self {
        Self {
            blocks,
            part: Default::default(),
        }
    }

    /// The value, which must be there.
    #[inline(always)]
    pub(super) fn at(&self, index: usize) -> &'a T {
        let (start, values) = self.part.get();
        match values.get(index.wrapping_sub(start)) {
            Some(value) => value,
            None => self.move_to(index),
        }
    }

    #[inline(never)]
    fn move_to(&self, index: usize) -> &'a T {
        let part = self.blocks.block(index).expect("a stored value");
        self.part.set(part);
        &part.1[index - part.0]
    }
}

pub(super) fn copy_slice<T: Copy>(values: &[T]) -> impl FnMut(usize, &mut [T]) + '_ {
    |offset, part| part.copy_from_slice(&values[offset..offset + part.len()])
}

impl TryFrom<&[f64]> for NumericValues {
    type Error = AppendError;

    fn try_from(values: &[f64]) -> Result<Self, AppendError> {
        let mut result = Self::default();
        result.append(values.len(), copy_slice(values))?;
        Ok(result)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn values(range: std::ops::Range<usize>) -> Vec<f64> {
        range.map(|value| value as f64).collect()
    }

    /// Whether all ways to read a column agree that it has the values from zero to `length`.
    fn check(column: &NumericValues, length: usize) {
        assert_eq!(column.len(), length);
        assert!(column.iter().eq((0..length).map(|value| value as f64)));
        assert_eq!(
            (column.blocks.len(), column.pieces.len()),
            (length / BLOCK, (length % BLOCK).div_ceil(PIECE))
        );
        for index in [0, PIECE - 1, PIECE, BLOCK - 1, BLOCK, length.max(1) - 1] {
            let value = (index < length).then_some(index as f64);
            assert_eq!(column.get(index), value);
            let part = column.block(index);
            assert_eq!(part.map(|(first, part)| part[index - first]), value);
        }
        assert!(column.get(length).is_none() && column.block(length).is_none());
        let range = length / 3..length - length / 3;
        let read: Vec<f64> = column.slices(range.clone()).flatten().copied().collect();
        assert_eq!(read, values(range));
        assert_eq!(column.slices(7..7).count(), 0);
    }

    #[test]
    fn appends_across_blocks_and_leaves_shared_values_alone() {
        let mut column = NumericValues::default();
        let mut shared = Vec::new();
        for length in [
            5,
            6,
            PIECE,
            PIECE + 1,
            BLOCK - 3,
            BLOCK - 2,
            BLOCK,
            BLOCK + 9,
        ]
        .into_iter()
        .chain([2 * BLOCK - 1, 4 * BLOCK + 5, 4 * BLOCK + 5 + 3 * PIECE])
        {
            let added = values(column.len()..length);
            column.append(added.len(), copy_slice(&added)).unwrap();
            check(&column, length);
            shared.push(column.clone());
        }
        for column in shared {
            let length = column.len();
            check(&column, length);
        }
    }

    #[test]
    fn an_append_copies_no_more_than_a_piece() {
        let mut column = NumericValues::try_from(values(0..BLOCK - PIECE / 2).as_slice()).unwrap();
        let before = column.clone();
        column.append(1, |_, part| part.fill(1.0)).unwrap();
        let pieces = column.pieces.iter().zip(&before.pieces);
        let copied = pieces.filter(|(new, old)| !Arc::ptr_eq(new, old)).count();
        assert_eq!((copied, column.pieces.len()), (1, BLOCK / PIECE));
    }

    #[test]
    fn dropped_values_leave_whole_blocks_and_can_come_again() {
        let mut column =
            NumericValues::try_from(values(0..2 * BLOCK + PIECE + 5).as_slice()).unwrap();
        let shared = column.clone();
        // Only pieces lie behind it.
        column.truncate(2 * BLOCK + 3);
        check(&column, 2 * BLOCK + PIECE + 5);
        column.truncate(2 * BLOCK);
        check(&column, 2 * BLOCK);
        column.truncate(7);
        check(&column, BLOCK);
        let added = values(BLOCK..BLOCK + 9);
        column.append(added.len(), copy_slice(&added)).unwrap();
        check(&column, BLOCK + 9);
        check(&shared, 2 * BLOCK + PIECE + 5);
    }

    #[test]
    fn a_refused_append_changes_nothing() {
        for length in [
            0,
            10,
            PIECE,
            BLOCK - PIECE - 1,
            BLOCK - 1,
            BLOCK,
            BLOCK + 10,
        ] {
            let mut column = NumericValues::try_from(values(0..length).as_slice()).unwrap();
            for shared in [false, true] {
                let before = shared.then(|| column.clone());
                for count in [1, PIECE, BLOCK, 2 * BLOCK] {
                    // The last of them is infinite.
                    let result = column.append(count, |offset, part| {
                        part.fill(1.0);
                        if offset + part.len() == count {
                            part[part.len() - 1] = f64::INFINITY;
                        }
                    });
                    assert_eq!(result, Err(AppendError::Infinite));
                    check(&column, length);
                    let result = column.append_if(count, |_, part| part.fill(1.0), || false);
                    assert_eq!(result, Err(AppendError::MemoryFull));
                    check(&column, length);
                }
                if let Some(before) = before {
                    check(&before, length);
                }
            }
            let added = values(length..length + 3);
            column.append(3, copy_slice(&added)).unwrap();
            check(&column, length + 3);
        }
    }
}
