export function capturePointer(element: Element, pointerId: number): void {
  try {
    element.setPointerCapture(pointerId);
  } catch {
    // The browser may have released the pointer before the handler ran.
  }
}

export function releasePointerCapture(element: Element, pointerId: number): void {
  try {
    element.releasePointerCapture(pointerId);
  } catch {
    // The pointer may already be released or its element may be detached.
  }
}
