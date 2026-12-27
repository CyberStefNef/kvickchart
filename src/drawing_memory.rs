//! What drawing needs beside the columns. A failed allocation would stop the engine, so a chart shows
//! fewer rows before it comes to that.
use super::*;

const MIB: usize = 1 << 20;
/// Browsers do not give an engine more.
const MOST: usize = 4095 * MIB;
/// Until then nothing has to be counted.
const PLENTY: usize = 512 * MIB;
/// A series with fewer rows never needs much at once.
const MANY_ROWS: usize = 1 << 20;
/// For the pictures, and what is small enough not to be counted.
const BASE: usize = 96 * MIB;

/// The bytes that a series keeps for each row, that it needs for a moment while it takes in more
/// rows, that the pointer needs for each row some time later, and that do not depend on the rows.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
struct Needs {
    kept: usize,
    briefly: usize,
    index: usize,
    fixed: usize,
}

impl Needs {
    fn of(series: &NativeRenderSeries, store: &DataStore) -> Self {
        let options = series.options.as_ref();
        let stacked = options.is_some_and(|options| options.stack.is_some());
        let unsorted = matches!(series.mark, MarkKind::Line | MarkKind::Scatter)
            && series.length >= point_index::INDEXED_POINTS
            && !seems_sorted(store, &series.x);
        let needs = match series.mark {
            MarkKind::Bar if stacked => Self {
                kept: 10,
                briefly: 4,
                ..Self::default()
            },
            MarkKind::Interval => Self {
                kept: 28,
                briefly: 4,
                ..Self::default()
            },
            MarkKind::Heatmap => Self {
                kept: 6,
                briefly: 8,
                fixed: 160 * MIB,
                ..Self::default()
            },
            MarkKind::Pie | MarkKind::Radar | MarkKind::Radial => Self {
                kept: 104,
                briefly: 104,
                ..Self::default()
            },
            // An envelope takes an eighth of its values.
            _ => Self {
                kept: 2,
                index: if unsorted { 5 } else { 0 },
                // The segments that show have to be found.
                fixed: if unsorted && series.length > MANY_ROWS && series.mark == MarkKind::Line {
                    128 * MIB
                } else {
                    0
                },
                ..Self::default()
            },
        };
        if series.mark != MarkKind::Scatter && !series.show_markers {
            return needs;
        }
        // The points that a picture needs, twice while they are sorted.
        Self {
            fixed: needs.fixed + 330 * MIB,
            ..needs
        }
    }

    /// Without the fixed ones. The rows that are known and that have an index are paid for.
    fn bytes(&self, known: usize, indexed: usize, rows: usize) -> usize {
        let new = self.kept.saturating_mul(rows - known);
        let index = self.index.saturating_mul(rows - indexed);
        new.saturating_add(index)
            .saturating_add(self.briefly.saturating_mul(rows))
    }
}

/// Most of the fixed bytes are free again before the next series needs them.
fn fixed_bytes(needs: impl Iterator<Item = Needs> + Clone) -> usize {
    // Together they can be more than an engine with 32 bits can count.
    let fixed = needs.map(|needs| needs.fixed as u64);
    let most = fixed.clone().max().unwrap_or(0);
    let all = most + (fixed.sum::<u64>() - most) / 4;
    usize::try_from(all).unwrap_or(usize::MAX)
}

/// Whether some rows from everywhere in a column are in order. The others almost always are as well
/// then.
fn seems_sorted(store: &DataStore, field: &str) -> bool {
    const SOME: usize = 256;
    let Some(column) = store.columns.get(field) else {
        return false;
    };
    let every = column.length().div_ceil(SOME).max(1);
    let values = (0..column.length()).step_by(every);
    let values = values.map(|row| column.value_at(row));
    let values = values.filter(|value| value.is_finite());
    values.clone().is_sorted() || values.is_sorted_by(|a, b| a >= b)
}

/// Whether so many bytes are left.
pub(super) fn memory_has_room(bytes: usize) -> bool {
    #[cfg(target_arch = "wasm32")]
    {
        if core::arch::wasm32::memory_size(0) < PLENTY / 65_536 {
            return true;
        }
        // Drawing takes many parts of this size at most, and they need not lie next to each other.
        // What this reserves stays for later use.
        const PART: usize = 16 * MIB;
        let mut parts: Vec<Vec<u8>> = Vec::with_capacity(bytes / PART + 1);
        (0..bytes.div_ceil(PART)).all(|_| {
            let mut part = Vec::new();
            let fits = part.try_reserve_exact(PART).is_ok();
            parts.push(part);
            fits
        })
    }
    #[cfg(not(target_arch = "wasm32"))]
    {
        let _ = (bytes, PLENTY);
        true
    }
}

/// Whether the memory still has room for drawing after `values` more ones arrived.
pub(super) fn memory_has_room_to_draw(values: usize) -> bool {
    memory_has_room(BASE.saturating_add(values))
}

/// Whether all rows of a chart fit, together with what the last picture has ready.
pub(super) fn input_fits(
    input: &NativeRenderInput,
    store: &DataStore,
    previous: Option<&NativePreparedLayout>,
) -> bool {
    let known = |series: &NativeRenderSeries| {
        let mut known = previous?.series.iter();
        let known =
            known.find(|known| known.series_id == series.id && known.mark == series.mark)?;
        Some(known.length.min(series.length))
    };
    // The picture of the same rows has its memory already, and would count twice here.
    if (input.series.iter()).all(|series| known(series) == Some(series.length)) {
        return true;
    }
    let needs = input.series.iter().map(|series| Needs::of(series, store));
    let rows = input
        .series
        .iter()
        .zip(needs.clone())
        .map(|(series, needs)| {
            let indexed = store.indexed_rows(series).min(series.length);
            needs.bytes(known(series).unwrap_or(0), indexed, series.length)
        });
    let fixed = BASE.saturating_add(fixed_bytes(needs.clone()));
    memory_has_room(rows.fold(fixed, usize::saturating_add))
}

/// About how many of `rows` fit, if everything else has to share the memory with them.
pub(super) fn rows_that_fit(input: &NativeRenderInput, store: &DataStore, rows: usize) -> usize {
    let columns = store.columns.values();
    let numeric = columns.filter(|column| !matches!(column, StoredColumn::Range { .. }));
    let needs = input.series.iter().map(|series| Needs::of(series, store));
    let per_row = 8 * numeric.count()
        + needs
            .clone()
            .map(|needs| needs.kept + needs.briefly + needs.index)
            .sum::<usize>();
    let fixed = fixed_bytes(needs).saturating_add(BASE + 64 * MIB);
    (MOST.saturating_sub(fixed) / per_row.max(1)).min(rows)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::data_store_tests::native_render_input;

    /// How many of a billion rows fit into a chart of so many series over one x column.
    fn rows_of(
        series: usize,
        x: impl Fn(usize) -> f64,
        change: fn(&mut NativeRenderSeries),
    ) -> usize {
        const ROWS: usize = 1_000_000_000;
        let mut store = DataStore::default();
        let mut input = native_render_input();
        let mut first = input.series[0].clone();
        first.length = ROWS;
        change(&mut first);
        // Only a sample of the values counts here, not how many there are.
        store
            .register_numeric(first.x.clone(), (0..1000).map(x).collect())
            .unwrap();
        input.series = (0..series)
            .map(|index| NativeRenderSeries {
                y: format!("y{index}"),
                ..first.clone()
            })
            .collect();
        for series in &input.series {
            store.register_numeric(series.y.clone(), vec![0.0]).unwrap();
        }
        rows_that_fit(&input, &store, ROWS)
    }

    #[test]
    fn many_series_share_the_memory_for_what_each_needs_only_briefly() {
        let sorted = |row| row as f64;
        let wild = |row| ((row * 7919) % 1013) as f64;
        // Eight bytes for each value and two for what drawing keeps of it.
        let lines = rows_of(100, sorted, |_| {});
        let expected = (4095 - 160) * MIB / (101 * 8 + 100 * 2);
        assert_eq!(lines, expected);
        assert_eq!(rows_of(100, |row| -(row as f64), |_| {}), lines);
        // Of what a line that goes back and forth needs, most is free again before the next one.
        let tangles = rows_of(100, wild, |_| {});
        assert!(tangles < lines / 5 && tangles > 0, "{tangles} of {lines}");
        assert!(rows_of(1, wild, |_| {}) > lines * 40);
        // Points keep an index for the pointer.
        let points = rows_of(1, wild, |series| series.mark = MarkKind::Scatter);
        let expected = (4095 - 160 - 330) * MIB / (2 * 8 + 7);
        assert_eq!(points, expected);
        // It finds sorted ones without.
        let points = rows_of(1, sorted, |series| series.mark = MarkKind::Scatter);
        let expected = (4095 - 160 - 330) * MIB / (2 * 8 + 2);
        assert_eq!(points, expected);
    }

    #[test]
    fn the_index_for_the_pointer_counts_until_it_is_there() {
        let needs = Needs {
            kept: 2,
            index: 5,
            ..Needs::default()
        };
        assert_eq!(needs.bytes(100, 0, 110), 2 * 10 + 5 * 110);
        assert_eq!(needs.bytes(100, 100, 110), 7 * 10);
    }
}
