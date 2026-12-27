use std::ops::Range;

/// The vertex buffers of a scene.
pub(super) const SCENE_BUFFERS: usize = 8;

/// A byte budget shared by all geometry buffers in one GPU submission.
/// Empty buffers still get an allocation, but never spend upload budget.
pub(super) struct UploadBatch {
    lengths: [usize; SCENE_BUFFERS],
    pub kind: usize,
    pub offset: usize,
    remaining: usize,
}

impl UploadBatch {
    pub fn new(lengths: [usize; SCENE_BUFFERS], kind: usize, offset: usize, budget: usize) -> Self {
        Self {
            lengths,
            kind,
            offset,
            remaining: budget,
        }
    }
}

impl Iterator for UploadBatch {
    type Item = (usize, Range<usize>);

    fn next(&mut self) -> Option<Self::Item> {
        if self.kind == self.lengths.len() || self.remaining == 0 {
            return None;
        }
        let kind = self.kind;
        let start = self.offset;
        let count = (self.lengths[kind] - start).min(self.remaining);
        let end = start + count;
        self.remaining -= count;
        if end == self.lengths[kind] {
            self.kind += 1;
            self.offset = 0;
        } else {
            self.offset = end;
        }
        Some((kind, start..end))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    const BUDGET: usize = super::super::SCENE_UPLOAD_CHUNK_BYTES;

    #[test]
    fn tiny_scene_batches_all_buffers_and_preserves_empty_allocations() {
        let mut batch = UploadBatch::new([144, 1024, 0, 64, 0, 0, 0, 0], 0, 0, BUDGET);
        let ranges: Vec<_> = batch.by_ref().collect();
        assert_eq!(
            ranges,
            vec![
                (0, 0..144),
                (1, 0..1024),
                (2, 0..0),
                (3, 0..64),
                (4, 0..0),
                (5, 0..0),
                (6, 0..0),
                (7, 0..0)
            ]
        );
        assert_eq!(batch.kind, SCENE_BUFFERS);
    }

    #[test]
    fn twenty_million_resident_points_stay_bounded_and_upload_exactly_once() {
        // A partial buffer before the large resident column exercises budget
        // sharing across buffer boundaries, not just splitting one array.
        let lengths = [144, 0, BUDGET + 12, 0, 20_000_000 * 8, 6 * 64, 0, 0];
        let mut written = [0; SCENE_BUFFERS];
        let (mut kind, mut offset, mut submissions) = (0, 0, 0);
        while kind < SCENE_BUFFERS {
            let mut batch = UploadBatch::new(lengths, kind, offset, BUDGET);
            let mut bytes = 0;
            for (buffer, range) in batch.by_ref() {
                assert_eq!(range.start, written[buffer], "no gaps or repeated bytes");
                bytes += range.len();
                written[buffer] = range.end;
            }
            assert!(bytes <= BUDGET);
            assert!(batch.kind > kind || batch.offset > offset);
            kind = batch.kind;
            offset = batch.offset;
            submissions += usize::from(bytes > 0);
        }
        assert_eq!(written, lengths);
        assert_eq!(submissions, lengths.iter().sum::<usize>().div_ceil(BUDGET));
    }

    #[test]
    fn exact_budget_and_trailing_empty_buffers_finish_without_another_submission() {
        let mut first = UploadBatch::new([BUDGET, 0, 0, 0, 0, 0, 0, 0], 0, 0, BUDGET);
        assert_eq!(first.next(), Some((0, 0..BUDGET)));
        assert_eq!(first.next(), None);
        let mut final_batch = UploadBatch::new(
            [BUDGET, 0, 0, 0, 0, 0, 0, 0],
            first.kind,
            first.offset,
            BUDGET,
        );
        assert_eq!(
            final_batch
                .by_ref()
                .map(|(_, range)| range.len())
                .sum::<usize>(),
            0
        );
        assert_eq!(final_batch.kind, SCENE_BUFFERS);
    }
}
