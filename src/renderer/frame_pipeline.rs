use std::sync::{
    Arc,
    atomic::{AtomicBool, Ordering},
};

/// Overlap CPU encoding with the preceding GPU submission. A third submission
/// waits for the first to complete, so input cannot build an unbounded queue.
/// Uploads use the same slots; their individual fences still govern publication.
pub(super) struct FramePipeline {
    latest: Arc<AtomicBool>,
    encoding_fence: Arc<AtomicBool>,
}

impl Default for FramePipeline {
    fn default() -> Self {
        Self {
            latest: Arc::new(AtomicBool::new(true)),
            encoding_fence: Arc::new(AtomicBool::new(true)),
        }
    }
}

impl FramePipeline {
    pub(super) fn can_encode(&self) -> bool {
        self.encoding_fence.load(Ordering::Relaxed)
    }

    pub(super) fn is_idle(&self) -> bool {
        self.latest.load(Ordering::Relaxed)
    }

    pub(super) fn latest_fence(&self) -> Arc<AtomicBool> {
        self.latest.clone()
    }

    pub(super) fn submitted(&mut self) -> Arc<AtomicBool> {
        self.encoding_fence = self.latest.clone();
        self.latest = Arc::new(AtomicBool::new(false));
        self.latest.clone()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn encoding_overlaps_work_without_queuing_a_third_submission() {
        let mut pipeline = FramePipeline::default();
        assert!(pipeline.can_encode());
        assert!(pipeline.is_idle());
        let first = pipeline.submitted();
        assert!(pipeline.can_encode());
        assert!(!pipeline.is_idle());
        let second = pipeline.submitted();
        assert!(!pipeline.can_encode());
        first.store(true, Ordering::Relaxed);
        assert!(pipeline.can_encode());
        assert!(!pipeline.is_idle());
        let third = pipeline.submitted();
        assert!(!pipeline.can_encode());
        second.store(true, Ordering::Relaxed);
        assert!(pipeline.can_encode());
        assert!(!pipeline.is_idle());
        third.store(true, Ordering::Relaxed);
        assert!(pipeline.is_idle());
    }

    #[test]
    fn publication_fence_stays_attached_to_its_submission() {
        let mut pipeline = FramePipeline::default();
        let upload = pipeline.submitted();
        let publication = pipeline.latest_fence();
        let preview = pipeline.submitted();
        upload.store(true, Ordering::Relaxed);
        assert!(publication.load(Ordering::Relaxed));
        assert!(!preview.load(Ordering::Relaxed));
        assert!(!pipeline.is_idle());
    }
}
