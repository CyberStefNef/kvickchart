use std::ops::Range;
use std::sync::Arc;

pub(crate) const ENVELOPE_BASE_BLOCK: usize = 64;
const ENVELOPE_CHUNK_SAMPLES: usize = 1_048_576;

#[derive(Clone, Copy, Debug)]
pub(crate) struct MinMax {
    // Rounded to f32, a peak on a large offset ties with its neighbors and is lost.
    pub(crate) min: f64,
    pub(crate) max: f64,
    pub(crate) min_index: usize,
    pub(crate) max_index: usize,
}

impl MinMax {
    #[inline]
    pub(crate) fn new(value: f64, index: usize) -> Self {
        Self {
            min: value,
            max: value,
            min_index: index,
            max_index: index,
        }
    }

    #[inline]
    fn include(&mut self, value: f64, index: usize) {
        if value < self.min {
            self.min = value;
            self.min_index = index;
        }
        if value > self.max {
            self.max = value;
            self.max_index = index;
        }
    }

    #[inline]
    fn merge(&mut self, other: Self) {
        if other.min < self.min {
            self.min = other.min;
            self.min_index = other.min_index;
        }
        if other.max > self.max {
            self.max = other.max;
            self.max_index = other.max_index;
        }
    }
}

#[derive(Clone, Debug)]
pub(crate) struct ChunkedMinMaxPyramid {
    chunks: Vec<Arc<MinMaxChunk>>,
    base_block: usize,
}

impl Default for ChunkedMinMaxPyramid {
    fn default() -> Self {
        Self::with_blocks_of(ENVELOPE_BASE_BLOCK)
    }
}

#[derive(Clone, Debug)]
struct MinMaxChunk {
    /// The first sample. The smallest blocks start at multiples of their length in all chunks
    /// alike, and so do larger ones, of which the first may lack samples. A query that starts and
    /// ends at such places reads no samples.
    start: usize,
    len: usize,
    base_block: usize,
    /// They can go on behind the last sample.
    levels: Arc<Vec<Vec<Block>>>,
}

/// The extremes of the samples of a block, as small as possible, since a view reads very many.
/// Places count from the start of the chunk. A block without any value has NaN.
#[derive(Clone, Copy, Debug)]
struct Block {
    min: f64,
    max: f64,
    min_at: u32,
    max_at: u32,
}

impl Block {
    fn new(min_max: Option<MinMax>, start: usize) -> Self {
        let [min, max] = min_max.map_or([f64::NAN; 2], |found| [found.min, found.max]);
        let at = |index: fn(MinMax) -> usize| min_max.map_or(0, |found| index(found) - start);
        Self {
            min,
            max,
            // A chunk is far shorter than the largest u32.
            min_at: at(|found| found.min_index) as u32,
            max_at: at(|found| found.max_index) as u32,
        }
    }

    #[inline]
    fn min_max(self, start: usize) -> Option<MinMax> {
        (!self.min.is_nan()).then(|| MinMax {
            min: self.min,
            max: self.max,
            min_index: start + self.min_at as usize,
            max_index: start + self.max_at as usize,
        })
    }

    #[inline]
    fn merge(&mut self, other: Self) {
        if other.min < self.min || self.min.is_nan() {
            self.min = other.min;
            self.min_at = other.min_at;
        }
        if other.max > self.max || self.max.is_nan() {
            self.max = other.max;
            self.max_at = other.max_at;
        }
    }
}

pub(crate) struct ChunkedMinMaxBuilder {
    chunks: Vec<Arc<MinMaxChunk>>,
    base_block: usize,
    current: Option<MinMaxChunkBuilder>,
}

struct MinMaxChunkBuilder {
    start: usize,
    len: usize,
    base_block: usize,
    base: Vec<Block>,
}

impl ChunkedMinMaxBuilder {
    /// V8 replaces its slow first code of a function only between calls.
    const SAMPLES_PER_CALL: usize = 4096;

    pub(crate) fn new() -> Self {
        Self::with_blocks_of(ENVELOPE_BASE_BLOCK)
    }

    fn with_blocks_of(base_block: usize) -> Self {
        debug_assert!(Self::SAMPLES_PER_CALL.is_multiple_of(base_block));
        Self {
            chunks: Vec::new(),
            base_block,
            current: None,
        }
    }

    /// Takes the next samples. All but the last ones fill whole blocks.
    pub(crate) fn extend(&mut self, mut y: impl FnMut(usize) -> f64, samples: Range<usize>) {
        let mut start = samples.start;
        while start < samples.end {
            if self.current.is_none() || start.is_multiple_of(ENVELOPE_CHUNK_SAMPLES) {
                self.finish_current();
                let mut chunk = MinMaxChunkBuilder::new(start, self.base_block);
                chunk.reserve(samples.end);
                self.current = Some(chunk);
            }
            let end = samples.end.min(start + Self::SAMPLES_PER_CALL);
            let end = end.min((start + 1).next_multiple_of(ENVELOPE_CHUNK_SAMPLES));
            if let Some(chunk) = &mut self.current {
                chunk.extend(&mut y, start..end);
            }
            start = end;
        }
    }

    pub(crate) fn finish(mut self) -> Option<ChunkedMinMaxPyramid> {
        self.finish_current();
        (!self.chunks.is_empty()).then_some(ChunkedMinMaxPyramid {
            chunks: self.chunks,
            base_block: self.base_block,
        })
    }

    fn finish_current(&mut self) {
        let Some(current) = self.current.take() else {
            return;
        };
        if let Some(chunk) = current.finish() {
            self.chunks.push(Arc::new(chunk));
        }
    }
}

impl MinMaxChunkBuilder {
    fn new(start: usize, base_block: usize) -> Self {
        Self {
            start,
            len: 0,
            base_block,
            base: Vec::new(),
        }
    }

    /// Makes room for the blocks up to a sample, or to the end of the chunk.
    fn reserve(&mut self, end: usize) {
        let end = end.min((self.start + 1).next_multiple_of(ENVELOPE_CHUNK_SAMPLES));
        let blocks = (end - self.start).div_ceil(self.base_block);
        self.base
            .reserve_exact(blocks.saturating_sub(self.base.len()));
    }

    #[inline(never)]
    fn extend(&mut self, y: &mut impl FnMut(usize) -> f64, samples: Range<usize>) {
        debug_assert!(self.len.is_multiple_of(self.base_block));
        debug_assert_eq!(self.start + self.len, samples.start);
        self.len += samples.len();
        let mut start = samples.start;
        while start < samples.end {
            let end = samples.end.min(start + self.base_block);
            // Nothing is written to memory before the block is complete.
            let mut found = MinMax {
                min: f64::INFINITY,
                max: f64::NEG_INFINITY,
                min_index: start,
                max_index: start,
            };
            for index in start..end {
                let value = y(index);
                if value.is_finite() {
                    found.include(value, index);
                }
            }
            let found = (found.min <= found.max).then_some(found);
            self.base.push(Block::new(found, self.start));
            start = end;
        }
    }

    /// Takes the blocks of a chunk that follows, and those between that have no value.
    fn join(&mut self, chunk: &MinMaxChunk) {
        self.skip_to(chunk.start);
        let shift = (chunk.start - self.start) as u32;
        let blocks = chunk.len.div_ceil(self.base_block);
        self.base
            .extend(chunk.levels[0][..blocks].iter().map(|block| Block {
                min_at: block.min_at + shift,
                max_at: block.max_at + shift,
                ..*block
            }));
        self.len += chunk.len;
    }

    fn skip_to(&mut self, start: usize) {
        self.len = start - self.start;
        self.base
            .resize(self.len / self.base_block, Block::new(None, 0));
    }

    fn finish(mut self) -> Option<MinMaxChunk> {
        if self.base.iter().all(|block| block.min.is_nan()) {
            return None;
        }

        self.base.shrink_to_fit();
        let mut first = self.start / self.base_block;
        let mut levels = vec![self.base];
        while levels.last().is_some_and(|level| level.len() > 1) {
            let previous = levels.last().expect("previous level exists");
            let mut next = Vec::with_capacity(previous.len() / 2 + 1);
            let (alone, pairs) = previous.split_at(first % 2);
            next.extend_from_slice(alone);
            first /= 2;
            for pair in pairs.chunks(2) {
                let mut block = pair[0];
                if let Some(other) = pair.get(1) {
                    block.merge(*other);
                }
                next.push(block);
            }
            levels.push(next);
        }

        Some(MinMaxChunk {
            start: self.start,
            len: self.len,
            base_block: self.base_block,
            levels: Arc::new(levels),
        })
    }
}

impl ChunkedMinMaxPyramid {
    /// Without any samples. Each block takes as much memory as eight samples, and only the samples
    /// of blocks that a query cuts apart are read.
    pub(crate) fn with_blocks_of(base_block: usize) -> Self {
        Self {
            chunks: Vec::new(),
            base_block,
        }
    }

    pub(crate) fn query(
        &self,
        y: impl Fn(usize) -> f64,
        start: usize,
        end: usize,
    ) -> Option<MinMax> {
        if start >= end {
            return None;
        }

        let mut output: Option<MinMax> = None;
        let first = self
            .chunks
            .partition_point(|chunk| chunk.start + chunk.len <= start);
        for chunk in &self.chunks[first..] {
            if chunk.start >= end {
                break;
            }
            let chunk_start = start.max(chunk.start);
            let chunk_end = end.min(chunk.start + chunk.len);
            let Some(min_max) = chunk.query(&y, chunk_start, chunk_end) else {
                continue;
            };
            if let Some(current) = &mut output {
                current.merge(min_max);
            } else {
                output = Some(min_max);
            }
        }

        output
    }

    /// For many queries that lie next to each other.
    pub(crate) fn nearby(&self) -> NearbyExtremes<'_> {
        NearbyExtremes {
            pyramid: self,
            chunk: 0,
        }
    }

    /// Adds the samples `start..end`. Trailing chunks that are not longer than what is added are
    /// joined with it, so that many small appends leave few chunks and cost little each. Their
    /// blocks stay as they are, and no sample of them is read again.
    pub(crate) fn appended(&self, y: impl FnMut(usize) -> f64, start: usize, end: usize) -> Self {
        let mut chunks = self.chunks.clone();
        let base_block = self.base_block;
        if start >= end {
            return Self { chunks, base_block };
        }
        // The new chunk also takes the samples of a block that is not whole.
        let first = start - start % base_block;
        if let Some(last) = chunks.pop_if(|last| last.start + last.len > first)
            && last.start < first
        {
            chunks.push(Arc::new(MinMaxChunk {
                len: first - last.start,
                ..(*last).clone()
            }));
        }
        let (mut kept, mut from) = (chunks.len(), first);
        while let Some(last) = chunks[..kept].last()
            && last.len <= end - from
            && !from.is_multiple_of(ENVELOPE_CHUNK_SAMPLES)
        {
            from = last.start;
            kept -= 1;
        }
        let mut builder = ChunkedMinMaxBuilder::with_blocks_of(base_block);
        if from < first {
            let mut joined = MinMaxChunkBuilder::new(from, base_block);
            joined.reserve(end);
            chunks.drain(kept..).for_each(|chunk| joined.join(&chunk));
            joined.skip_to(first);
            builder.current = Some(joined);
        }
        builder.extend(y, first..end);
        if let Some(appended) = builder.finish() {
            chunks.extend(appended.chunks);
        }
        Self { chunks, base_block }
    }

    #[cfg(test)]
    pub(crate) fn chunk(&self, index: usize) -> Arc<impl Sized + use<>> {
        self.chunks[index].clone()
    }

    /// The first sample from `start` on with at least this value.
    pub(crate) fn first_reaching(
        &self,
        y: impl Fn(usize) -> f64,
        start: usize,
        value: f64,
    ) -> Option<usize> {
        let first = self
            .chunks
            .partition_point(|chunk| chunk.start + chunk.len <= start);
        self.chunks[first..]
            .iter()
            .find_map(|chunk| chunk.first_reaching(&y, start.max(chunk.start), value))
    }

    /// About how many samples differ from their neighbors.
    pub(crate) fn varying_samples(&self) -> usize {
        let blocks = self.chunks.iter().filter_map(|chunk| {
            let blocks = chunk.levels.first()?.iter();
            Some(blocks.take(chunk.len.div_ceil(chunk.base_block)))
        });
        blocks
            .flatten()
            .filter(|block| block.min < block.max)
            .count()
            * self.base_block
    }

    #[cfg(test)]
    pub(crate) fn chunk_count(&self) -> usize {
        self.chunks.len()
    }
}

/// Remembers where the last query was.
pub(crate) struct NearbyExtremes<'a> {
    pyramid: &'a ChunkedMinMaxPyramid,
    chunk: usize,
}

impl NearbyExtremes<'_> {
    #[inline]
    pub(crate) fn query(
        &mut self,
        y: impl Fn(usize) -> f64,
        start: usize,
        end: usize,
    ) -> Option<MinMax> {
        let chunks = &self.pyramid.chunks;
        let holds =
            |chunk: &Arc<MinMaxChunk>| chunk.start <= start && end <= chunk.start + chunk.len;
        if !chunks.get(self.chunk).is_some_and(holds) {
            self.chunk = chunks.partition_point(|chunk| chunk.start + chunk.len <= start);
        }
        let chunk = chunks.get(self.chunk).filter(|chunk| holds(chunk));
        match chunk.and_then(|chunk| chunk.whole_blocks(start, end)) {
            Some(found) => found,
            None => self.pyramid.query(y, start, end),
        }
    }

    /// The same for finite samples, of which `slice` reads some at once. Nothing if they do not
    /// lie next to each other in memory, or if there are too many to look at one by one.
    #[inline]
    pub(crate) fn query_few<'v>(
        &mut self,
        slice: impl Fn(std::ops::Range<usize>) -> Option<&'v [f64]>,
        start: usize,
        end: usize,
    ) -> Option<MinMax> {
        let chunk = self.pyramid.chunks.get(self.chunk)?;
        if start < chunk.start || end > chunk.start + chunk.len {
            return None;
        }
        let block = chunk.base_block;
        let blocks_start = start.next_multiple_of(block).min(end);
        let blocks_end = (end - end % block).max(blocks_start);
        let mut found = None;
        if blocks_start < blocks_end {
            found = chunk.whole_blocks(blocks_start, blocks_end)?;
        }
        for part in [start..blocks_start, blocks_end..end] {
            if part.is_empty() {
                continue;
            }
            let values = slice(part.clone())?;
            let (mut min, mut max) = ((values[0], 0), (values[0], 0));
            for (index, value) in values.iter().enumerate() {
                if *value < min.0 {
                    min = (*value, index);
                }
                if *value > max.0 {
                    max = (*value, index);
                }
            }
            let part = MinMax {
                min: min.0,
                max: max.0,
                min_index: part.start + min.1,
                max_index: part.start + max.1,
            };
            include_min_max(&mut found, part);
        }
        found
    }
}

impl MinMaxChunk {
    /// Which of all blocks of a level is the first one of this chunk.
    #[inline]
    fn first_block(&self, level: usize) -> usize {
        (self.start / self.base_block) >> level
    }

    /// The extremes of a few blocks of one size that lie next to each other in memory. That is
    /// quicker than fewer blocks from several places. Nothing if these are not whole blocks.
    #[inline]
    fn whole_blocks(&self, start: usize, end: usize) -> Option<Option<MinMax>> {
        const FEW: usize = 16;
        if !(start | end).is_multiple_of(self.base_block) {
            return None;
        }
        let [start, end] = [start / self.base_block, end / self.base_block];
        let level = ((start | end).trailing_zeros() as usize).min(self.levels.len() - 1);
        let first = self.first_block(level);
        let blocks = self.levels[level].get((start >> level) - first..(end >> level) - first)?;
        let (first, others) = blocks.split_first()?;
        if others.len() >= FEW {
            return None;
        }
        let mut found = *first;
        for block in others {
            found.merge(*block);
        }
        Some(found.min_max(self.start))
    }

    fn first_reaching(&self, y: impl Fn(usize) -> f64, start: usize, value: f64) -> Option<usize> {
        let end = self.start + self.len;
        // The first block of a larger one can lie before this chunk.
        let block_at = |level: usize, block: usize| {
            let place = block.checked_sub(self.first_block(level))?;
            self.levels[level].get(place)
        };
        let reaches = |level: usize, block: usize| {
            block_at(level, block).is_some_and(|found| found.max >= value)
        };
        let samples = |block: usize| {
            let first = block * self.base_block;
            first.max(start)..(first + self.base_block).min(end)
        };
        // Up to the first block that may have it, then down to that block.
        let (mut level, mut block) = (0, start / self.base_block);
        if reaches(0, block)
            && let Some(found) = samples(block).find(|index| y(*index) >= value)
        {
            return Some(found);
        }
        block += 1;
        loop {
            block_at(level, block)?;
            if reaches(level, block) {
                break;
            }
            block += 1;
            while block.is_multiple_of(2) && level + 1 < self.levels.len() {
                block /= 2;
                level += 1;
            }
        }
        while level > 0 {
            level -= 1;
            block *= 2;
            block += usize::from(!reaches(level, block));
        }
        samples(block).find(|index| y(*index) >= value)
    }

    fn query(&self, y: impl Fn(usize) -> f64, start: usize, end: usize) -> Option<MinMax> {
        if start >= end {
            return None;
        }

        let start = start.max(self.start);
        let end = end.min(self.start + self.len);
        if start >= end {
            return None;
        }

        let mut output: Option<MinMax> = None;

        let head_end = start.next_multiple_of(self.base_block).min(end);
        for index in start..head_end {
            include_value(&mut output, y(index), index);
        }

        let block_end = end / self.base_block;
        self.query_blocks(head_end.div_ceil(self.base_block), block_end, &mut output);

        let tail_start = (block_end * self.base_block).max(head_end);
        for index in tail_start..end {
            include_value(&mut output, y(index), index);
        }

        output
    }

    #[inline]
    fn query_blocks(&self, mut start: usize, end: usize, output: &mut Option<MinMax>) {
        while start < end {
            let remaining = end - start;
            let mut level = floor_log2(remaining).min(self.levels.len().saturating_sub(1));
            while level > 0 && !start.is_multiple_of(1 << level) {
                level -= 1;
            }
            let block = self.levels[level][(start >> level) - self.first_block(level)];
            if let Some(min_max) = block.min_max(self.start) {
                include_min_max(output, min_max);
            }
            start += 1 << level;
        }
    }
}

#[inline]
fn include_value(output: &mut Option<MinMax>, value: f64, index: usize) {
    if !value.is_finite() {
        return;
    }
    if let Some(current) = output {
        current.include(value, index);
    } else {
        *output = Some(MinMax::new(value, index));
    }
}

#[inline]
fn include_min_max(output: &mut Option<MinMax>, min_max: MinMax) {
    if let Some(current) = output {
        current.merge(min_max);
    } else {
        *output = Some(min_max);
    }
}

#[inline]
fn floor_log2(value: usize) -> usize {
    usize::BITS as usize - 1 - value.leading_zeros() as usize
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn envelope_allocation_tracks_actual_samples_in_short_columns() {
        let mut builder = ChunkedMinMaxBuilder::new();
        builder.extend(|index| index as f64, 0..64);
        assert!(builder.current.as_ref().unwrap().base.capacity() < 64);
        builder.extend(|index| index as f64, 64..43_201);
        let pyramid = builder.finish().unwrap();
        let base = &pyramid.chunks[0].levels[0];
        assert_eq!(base.len(), 43_201usize.div_ceil(ENVELOPE_BASE_BLOCK));
        assert_eq!(base.capacity(), base.len());
    }

    #[test]
    fn min_max_pyramid_matches_exact_scan_for_unaligned_ranges() {
        let mut y: Vec<f64> = (0..257).map(|index| index as f64 - 120.0).collect();
        y[17] = -900.0;
        y[70] = 450.0;
        y[130] = -525.0;
        y[254] = 810.0;
        let mut builder = ChunkedMinMaxBuilder::new();
        builder.extend(|index| y[index], 0..y.len());
        let pyramid = builder.finish().expect("envelope was requested");

        for (start, end) in [(0, 1), (3, 70), (10, 141), (64, 193), (129, 257)] {
            let actual = pyramid
                .query(|index| y[index], start, end)
                .expect("range contains samples");
            let expected_min = y[start..end].iter().copied().fold(f64::INFINITY, f64::min);
            let expected_max = y[start..end]
                .iter()
                .copied()
                .fold(f64::NEG_INFINITY, f64::max);
            let (expected_min_offset, _) = y[start..end]
                .iter()
                .enumerate()
                .min_by(|left, right| left.1.total_cmp(right.1))
                .expect("range contains samples");
            let (expected_max_offset, _) = y[start..end]
                .iter()
                .enumerate()
                .max_by(|left, right| left.1.total_cmp(right.1))
                .expect("range contains samples");

            assert_eq!(actual.min, expected_min);
            assert_eq!(actual.max, expected_max);
            assert_eq!(actual.min_index, start + expected_min_offset);
            assert_eq!(actual.max_index, start + expected_max_offset);
        }

        assert!(pyramid.query(|index| y[index], 20, 20).is_none());
    }

    #[test]
    fn appended_samples_match_one_build_and_leave_few_chunks() {
        let y = |index: usize| match index % 97 {
            0 => f64::NAN,
            rest => 1.7e9 + ((index * 7919 + rest) % 1013) as f64 * 1e-3,
        };
        let mut appended = ChunkedMinMaxPyramid::default();
        let mut length = 0;
        for step in (0..3000).map(|index| 1 + index % 3) {
            let new = |index: usize| {
                assert!(index >= length - length % ENVELOPE_BASE_BLOCK);
                y(index)
            };
            appended = appended.appended(new, length, length + step);
            length += step;
        }
        assert!(appended.chunk_count() <= 14, "{}", appended.chunk_count());
        for (start, end) in [(0, length), (5, 6), (97, 98), (63, 4097), (2048, 5999)] {
            let expected = (start..end).map(y).filter(|value| value.is_finite()).fold(
                None,
                |range: Option<(f64, f64)>, value| {
                    Some(range.map_or((value, value), |(min, max)| {
                        (min.min(value), max.max(value))
                    }))
                },
            );
            let actual = appended
                .query(y, start, end)
                .map(|found| (found.min, found.max));
            assert_eq!(actual, expected);
        }
        // However many samples came at a time, blocks start at the same places.
        let ends = [64, 1920, 5952];
        for (start, end) in ends.into_iter().zip(&ends[1..]) {
            let none = |index| -> f64 { panic!("sample {index} of {start}..{end}") };
            assert!(appended.query(none, start, *end).is_some());
        }
    }

    #[test]
    fn joined_chunks_keep_stretches_without_a_value() {
        let y = |index: usize| match index {
            64..256 => f64::NAN,
            _ => (index * 7919 % 1013) as f64,
        };
        let mut appended = ChunkedMinMaxPyramid::default();
        for ends in [0, 64, 192, 256, 300, 1000].windows(2) {
            appended = appended.appended(y, ends[0], ends[1]);
        }
        assert_eq!(appended.chunk_count(), 1);
        let whole = ChunkedMinMaxPyramid::default().appended(y, 0, 1000);
        for (start, end) in [(0, 1000), (0, 64), (64, 256), (256, 320), (192, 1000)] {
            let places = |pyramid: &ChunkedMinMaxPyramid| {
                let found = pyramid.query(y, start, end)?;
                Some([found.min_index, found.max_index])
            };
            assert_eq!(places(&appended), places(&whole));
        }
    }

    #[test]
    fn every_chunk_answers_like_a_scan_of_its_samples() {
        let y = |index: usize| match (index * 7919) % 1013 {
            // Some blocks have no value at all.
            _ if (640..832).contains(&(index % 2048)) => f64::NAN,
            rest => rest as f64 + (index % 7) as f64 * 1e-3,
        };
        // The first chunk starts at 0, and each of the others where the one before was cut.
        let mut pyramid = ChunkedMinMaxPyramid::with_blocks_of(16);
        let mut length = 0;
        for step in [1000, 900, 5, 700, 1, 650, 90, 3000, 30, 7, 2000] {
            pyramid = pyramid.appended(y, length, length + step);
            length += step;
        }
        assert!(pyramid.chunks.iter().any(|chunk| chunk.start % 256 != 0));
        let scan = |start: usize, end: usize| {
            let mut found = None;
            (start..end).for_each(|index| include_value(&mut found, y(index), index));
            found.map(|found: MinMax| [found.min, found.max])
        };
        let mut nearby = pyramid.nearby();
        for size in [16, 48, 64, 128, 512, 1024] {
            for start in (0..length - size).step_by(size) {
                let expected = scan(start, start + size);
                let whole = nearby.query(y, start, start + size);
                assert_eq!(whole.map(|found| [found.min, found.max]), expected);
                if let Some(found) = whole {
                    let ends = [found.min_index, found.max_index];
                    assert!(ends.iter().all(|end| (start..start + size).contains(end)));
                    assert_eq!(ends.map(y), [found.min, found.max]);
                }
                let (start, end) = (start + 5, (start + size + 3).min(length));
                let part = pyramid.query(y, start, end);
                assert_eq!(part.map(|found| [found.min, found.max]), scan(start, end));
            }
        }
        let values: Vec<f64> = (0..length).map(y).collect();
        let mut answers = 0;
        for size in [1, 7, 16, 40, 100, 300] {
            for start in (0..length - size).step_by(11) {
                let samples = start..start + size;
                if values[samples.clone()].iter().any(|value| value.is_nan()) {
                    continue;
                }
                let few = nearby.query_few(|rows| values.get(rows), start, start + size);
                let whole = nearby.query(y, start, start + size);
                if let Some(found) = few {
                    answers += 1;
                    assert_eq!(Some([found.min, found.max]), scan(start, start + size));
                    let ends = [found.min_index, found.max_index];
                    assert!(ends.iter().all(|end| samples.contains(end)));
                    assert_eq!(ends.map(y), [found.min, found.max]);
                }
                assert!(whole.is_some());
            }
        }
        assert!(answers > length / 4, "{answers}");
        for start in (0..length).step_by(37) {
            for value in [900.0, 1010.0, 1012.005, 2000.0] {
                let expected = (start..length).find(|index| y(*index) >= value);
                assert_eq!(pyramid.first_reaching(y, start, value), expected);
            }
        }
        // Whole blocks of any size need no sample, wherever a chunk starts.
        let last = pyramid.chunks.last().unwrap();
        let start = last.start.next_multiple_of(256);
        assert!(last.whole_blocks(start, start + 512).is_some());
    }

    #[test]
    fn min_max_pyramid_preserves_indexes_across_empty_blocks() {
        let mut y = vec![f64::NAN; ENVELOPE_BASE_BLOCK * 3];
        y[2] = 8.0;
        y[ENVELOPE_BASE_BLOCK * 2 + 5] = -3.0;
        let mut builder = ChunkedMinMaxBuilder::new();
        builder.extend(|index| y[index], 0..y.len());
        let pyramid = builder.finish().expect("finite samples build an envelope");

        assert!(
            pyramid
                .query(
                    |index| y[index],
                    ENVELOPE_BASE_BLOCK,
                    ENVELOPE_BASE_BLOCK * 2
                )
                .is_none()
        );
        let actual = pyramid
            .query(|index| y[index], 0, ENVELOPE_BASE_BLOCK * 3)
            .expect("range contains finite samples");
        assert_eq!(actual.min, -3.0);
        assert_eq!(actual.min_index, ENVELOPE_BASE_BLOCK * 2 + 5);
        assert_eq!(actual.max, 8.0);
        assert_eq!(actual.max_index, 2);
    }
}
