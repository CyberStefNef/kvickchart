/** Preserve the renderer's pixel grid when CSS dimensions contain a fraction.
 * At 1x the backing bitmap is the floored CSS size. Higher-density and bounded
 * GPU surfaces retain their existing sizing.
 */
export function surfaceObjectFit(
  width: number,
  height: number,
  backingWidth: number,
  backingHeight: number,
): "none" | "fill" {
  return backingWidth === Math.floor(width) && backingHeight === Math.floor(height)
    ? "none"
    : "fill";
}
