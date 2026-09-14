pub(crate) const ENVELOPE_BASE_BLOCK: usize = 64;
const ENVELOPE_CHUNK_SAMPLES: usize = 1_048_576;

#[derive(Clone, Copy, Debug)]
pub(crate) struct MinMax {
    pub(crate) min: f32,
    pub(crate) max: f32,
    pub(crate) min_index: usize,
    pub(crate) max_index: usize,
}

impl MinMax {
    #[inline]
    pub(crate) fn new(value: f32, index: usize) -> Self {
        Self {
            min: value,
            max: value,
            min_index: index,
            max_index: index,
        }
    }

    #[inline]
    fn include(&mut self, value: f32, index: usize) {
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
    chunks: Vec<MinMaxChunk>,
}

#[derive(Clone, Debug)]
struct MinMaxChunk {
    start: usize,
    len: usize,
    base_block: usize,
    levels: Vec<Vec<Option<MinMax>>>,
}

pub(crate) struct ChunkedMinMaxBuilder {
    chunks: Vec<MinMaxChunk>,
    current: Option<MinMaxChunkBuilder>,
}

struct MinMaxChunkBuilder {
    start: usize,
    len: usize,
    base_block: usize,
    base: Vec<Option<MinMax>>,
    current_block: Option<MinMax>,
    current_block_len: usize,
}

impl ChunkedMinMaxBuilder {
    pub(crate) fn new() -> Self {
        Self {
            chunks: Vec::new(),
            current: None,
        }
    }

    pub(crate) fn push(&mut self, value: f64, index: usize) {
        if self
            .current
            .as_ref()
            .is_none_or(|chunk| chunk.len == ENVELOPE_CHUNK_SAMPLES)
        {
            self.finish_current();
            self.current = Some(MinMaxChunkBuilder::new(index));
        }

        self.current
            .as_mut()
            .expect("current chunk exists")
            .push(value as f32, index);
    }

    pub(crate) fn finish(mut self) -> Option<ChunkedMinMaxPyramid> {
        self.finish_current();
        (!self.chunks.is_empty()).then_some(ChunkedMinMaxPyramid {
            chunks: self.chunks,
        })
    }

    fn finish_current(&mut self) {
        let Some(current) = self.current.take() else {
            return;
        };
        if let Some(chunk) = current.finish() {
            self.chunks.push(chunk);
        }
    }
}

impl MinMaxChunkBuilder {
    fn new(start: usize) -> Self {
        Self {
            start,
            len: 0,
            base_block: ENVELOPE_BASE_BLOCK,
            base: Vec::new(),
            current_block: None,
            current_block_len: 0,
        }
    }

    fn push(&mut self, value: f32, index: usize) {
        if value.is_finite() {
            if let Some(min_max) = &mut self.current_block {
                min_max.include(value, index);
            } else {
                self.current_block = Some(MinMax::new(value, index));
            }
        }

        self.len += 1;
        self.current_block_len += 1;
        if self.current_block_len == self.base_block {
            self.flush_block();
        }
    }

    fn finish(mut self) -> Option<MinMaxChunk> {
        self.flush_block();
        if self.base.iter().all(Option::is_none) {
            return None;
        }

        self.base.shrink_to_fit();
        let mut levels = vec![self.base];
        while levels.last().is_some_and(|level| level.len() > 1) {
            let previous = levels.last().expect("previous level exists");
            let mut next = Vec::with_capacity(previous.len().div_ceil(2));
            for chunk in previous.chunks(2) {
                next.push(merged_min_max(chunk[0], chunk.get(1).copied().flatten()));
            }
            levels.push(next);
        }

        Some(MinMaxChunk {
            start: self.start,
            len: self.len,
            base_block: self.base_block,
            levels,
        })
    }

    fn flush_block(&mut self) {
        if self.current_block_len == 0 {
            return;
        }
        self.base.push(self.current_block.take());
        self.current_block_len = 0;
    }
}

impl ChunkedMinMaxPyramid {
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
        for chunk in &self.chunks {
            if chunk.start >= end || chunk.start + chunk.len <= start {
                continue;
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

    pub(crate) fn appended(&self, y: &[f64], start: usize, end: usize) -> Self {
        if start >= end {
            return self.clone();
        }
        let mut builder = ChunkedMinMaxBuilder::new();
        for (offset, &value) in y[start..end].iter().enumerate() {
            builder.push(value, start + offset);
        }
        let mut chunks = self.chunks.clone();
        if let Some(appended) = builder.finish() {
            chunks.extend(appended.chunks);
        }
        Self { chunks }
    }
}

impl MinMaxChunk {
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

        let local_start = start - self.start;
        let local_end = end - self.start;
        let aligned_local_start = local_start.div_ceil(self.base_block) * self.base_block;
        let aligned_start = self.start + aligned_local_start;
        let head_end = aligned_start.min(end);
        for index in start..head_end {
            include_value(&mut output, y(index) as f32, index);
        }

        let block_start = (head_end - self.start) / self.base_block;
        let block_end = local_end / self.base_block;
        self.query_blocks(block_start, block_end, &mut output);

        let tail_start = self.start + block_end * self.base_block;
        let tail_start = tail_start.max(head_end);
        for index in tail_start..end {
            include_value(&mut output, y(index) as f32, index);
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
            if let Some(min_max) = self.levels[level][start >> level] {
                include_min_max(output, min_max);
            }
            start += 1 << level;
        }
    }
}

#[inline]
fn include_value(output: &mut Option<MinMax>, value: f32, index: usize) {
    if !value.is_finite() {
        return;
    }
    if let Some(current) = output {
        current.include(value, index);
    } else {
        *output = Some(MinMax::new(value, index));
    }
}

fn merged_min_max(left: Option<MinMax>, right: Option<MinMax>) -> Option<MinMax> {
    match (left, right) {
        (Some(mut left), Some(right)) => {
            left.merge(right);
            Some(left)
        }
        (Some(value), None) | (None, Some(value)) => Some(value),
        (None, None) => None,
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
        builder.push(1.0, 0);
        assert!(builder.current.as_ref().unwrap().base.capacity() < 64);
        for index in 1..43_201 {
            builder.push(index as f64, index);
        }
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
        for (index, &value) in y.iter().enumerate() {
            builder.push(value, index);
        }
        let pyramid = builder.finish().expect("envelope was requested");

        for (start, end) in [(0, 1), (3, 70), (10, 141), (64, 193), (129, 257)] {
            let actual = pyramid
                .query(|index| y[index], start, end)
                .expect("range contains samples");
            let expected_min = y[start..end].iter().copied().fold(f64::INFINITY, f64::min) as f32;
            let expected_max = y[start..end]
                .iter()
                .copied()
                .fold(f64::NEG_INFINITY, f64::max) as f32;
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
    fn min_max_pyramid_preserves_indexes_across_empty_blocks() {
        let mut y = vec![f64::NAN; ENVELOPE_BASE_BLOCK * 3];
        y[2] = 8.0;
        y[ENVELOPE_BASE_BLOCK * 2 + 5] = -3.0;
        let mut builder = ChunkedMinMaxBuilder::new();
        for (index, &value) in y.iter().enumerate() {
            builder.push(value, index);
        }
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
