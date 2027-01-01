/**
 * The median and the range that holds the true median with at least 99% confidence. It follows from
 * the order of the samples alone, so a few rounds that something else disturbed do not move it.
 */
export function interval(samples) {
  const sorted = [...samples].sort((a, b) => a - b);
  const n = sorted.length;
  // The chance that at most `skip` of n samples are below the true median, as for n coin flips.
  let chance = 0.5 ** n;
  let total = chance;
  let skip = 0;
  while (2 * total <= 0.01) {
    skip++;
    chance *= (n - skip + 1) / skip;
    total += chance;
  }
  if (!skip) throw new Error("Needs at least 8 samples");
  const middle = (sorted[(n - 1) >> 1] + sorted[n >> 1]) / 2;
  return { low: sorted[skip - 1], middle, high: sorted[n - skip] };
}
