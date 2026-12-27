//! The samples between the gaps of a line, for any number of gaps.
use super::*;

/// Edges that gather before they are stored.
const PART: usize = 4096;

/// They lie in blocks, so that more samples never need a copy of all edges.
#[derive(Clone, Debug, Default)]
pub(super) struct FiniteRuns {
    /// Where the runs start and end, by turns. The last one is still open without an end.
    edges: Blocks<u32>,
    added: Vec<u32>,
    length: usize,
}

impl BlockValue for u32 {}

impl FiniteRuns {
    /// A single run so far.
    pub(super) fn unbroken(length: usize) -> KvickResult<Self> {
        let mut runs = Self::default();
        if length > 0 {
            runs.push(0, true)?;
            runs.length = length;
            runs.store()?;
        }
        Ok(runs)
    }

    /// Takes in the next sample. `store` must follow after the last one.
    #[inline(always)]
    pub(super) fn push(&mut self, index: usize, finite: bool) -> KvickResult<()> {
        self.length = index + 1;
        let open = (self.edges.len() + self.added.len()) % 2 == 1;
        if finite == open {
            return Ok(());
        }
        self.added.push(index as u32);
        if self.added.len() < PART {
            return Ok(());
        }
        self.store()
    }

    #[inline(never)]
    pub(super) fn store(&mut self) -> KvickResult<()> {
        self.edges
            .append(self.added.len(), copy_slice(&self.added))
            .map_err(|_| KvickError::message(MEMORY_FULL))?;
        self.added.clear();
        Ok(())
    }

    pub(super) fn len(&self) -> usize {
        self.edges.len().div_ceil(2)
    }

    pub(super) fn get(&self, run: usize) -> Option<Range<usize>> {
        let start = self.edges.get(run * 2)? as usize;
        let end = self.edges.get(run * 2 + 1);
        Some(start..end.map_or(self.length, |end| end as usize))
    }

    /// The runs from this one on.
    pub(super) fn from(&self, run: usize) -> impl Iterator<Item = Range<usize>> + '_ {
        (run..self.len()).filter_map(|run| self.get(run))
    }

    /// The first run that ends after a sample.
    pub(super) fn first_after(&self, sample: usize) -> usize {
        self.partition(|run| run.end <= sample)
    }

    /// How many runs, from the first one on, meet a condition that no later one meets again.
    pub(super) fn partition(&self, meets: impl Fn(&Range<usize>) -> bool) -> usize {
        let (mut low, mut high) = (0, self.len());
        while low < high {
            let middle = low + (high - low) / 2;
            if self.get(middle).is_some_and(|run| meets(&run)) {
                low = middle + 1;
            } else {
                high = middle;
            }
        }
        low
    }
}

impl PartialEq for FiniteRuns {
    fn eq(&self, other: &Self) -> bool {
        self.from(0).eq(other.from(0))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn runs(samples: impl Iterator<Item = bool>) -> FiniteRuns {
        let mut runs = FiniteRuns::default();
        for (index, finite) in samples.enumerate() {
            runs.push(index, finite).unwrap();
        }
        runs.store().unwrap();
        runs
    }

    #[test]
    fn finds_the_runs_between_gaps() {
        let line = runs([false, true, true, false, false, true].into_iter());
        assert_eq!(line.from(0).collect::<Vec<_>>(), [1..3, 5..6]);
        assert_eq!(
            [0, 2, 3, 5, 6].map(|sample| line.first_after(sample)),
            [0, 0, 1, 1, 2]
        );
        assert_eq!(FiniteRuns::unbroken(7).unwrap().get(0), Some(0..7));
        assert_eq!(FiniteRuns::unbroken(0).unwrap().len(), 0);
    }

    #[test]
    fn goes_on_where_it_ended_with_a_gap_at_every_other_sample() {
        let count = 5 * PART;
        let mut grown = FiniteRuns::unbroken(1).unwrap();
        for index in 1..count {
            grown.push(index, index % 2 == 0).unwrap();
            if index % 777 == 0 {
                grown.store().unwrap();
            }
        }
        grown.store().unwrap();
        assert_eq!(grown, runs((0..count).map(|index| index % 2 == 0)));
        assert_eq!(grown.len(), count / 2);
        assert_eq!(grown.get(1000), Some(2000..2001));
    }
}
