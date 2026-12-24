# Touch support

What works with touch, what is missing, and what has been tested.

Package version: 0.5.0
Page: https://cyberstefnef.github.io/kvickchart/docs/meta/mobile-compatibility
Markdown: https://cyberstefnef.github.io/kvickchart/docs/meta/mobile-compatibility.md



Charts pan, zoom and show readings by touch. Some actions still need a keyboard or
mouse, so KvickChart is **not yet fully usable through touch alone**.

## What works [#what-works]

| Feature      | Touch                                                                                                                                                |
| ------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| Pan and zoom | One finger pans time, two fingers pan and pinch. Vertical swipes scroll the page. Pie, donut, radar, and radial charts do not pan or zoom by design. |
| One axis     | Drag or pinch its lane.                                                                                                                              |
| Readings     | Tap a mark to pin its reading. Tap elsewhere to dismiss it.                                                                                          |
| Dense charts | Search, isolation, and paging in the series panel.                                                                                                   |

See [pan and zoom](https://cyberstefnef.github.io/kvickchart/docs/interaction/pan-zoom#touch-navigation) for the options.

## What is missing [#what-is-missing]

* **Select and box zoom.** A finger always pans, also when the `select` or `zoom` tool
  is active. A tap pins a reading and does not trigger `clickSelect`.
* **Reset, help, and data view in the registry frame.** They open from the keyboard or
  by double-click only. Add your own buttons with
  [`useChartInteraction()`](https://cyberstefnef.github.io/kvickchart/docs/interaction/pan-zoom) if touch users need them.
* **Selecting annotations.** `Chart.Annotations` calls `onSelect` from Enter and Space
  only.
* **Small charts.** At 320 CSS pixels wide, a pinned reading with several values can
  cover most of the plot. Several legend and panel controls are smaller than 44 CSS
  pixels.

## What has been tested [#what-has-been-tested]

All chart families are checked for rendering, tap-to-pin readings, and overflow in
Chromium's phone and tablet emulation at 320, 390, and 768 CSS pixels, and Cartesian
charts also for pinch zoom. The emulation runs on a desktop computer.

Physical Android and iOS devices, Safari on iOS, mobile memory limits, and screen
readers on phones have not been tested. Try them before you rely on them.

Contributors can run these checks after a site build. Tests marked as expected
failures document the missing actions above.

```bash
npm run test:mobile:audit
```
