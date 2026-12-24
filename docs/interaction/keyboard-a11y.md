# Keyboard and accessibility

Expose keyboard navigation, focus, help, and alternative data access.

Package version: 0.5.0
Page: https://cyberstefnef.github.io/kvickchart/docs/interaction/keyboard-a11y
Markdown: https://cyberstefnef.github.io/kvickchart/docs/interaction/keyboard-a11y.md



Give `Chart.Surface` an `aria-label` and a visible focus style. Tab to the canvas,
then press Enter to explore. Automatic keyboard handling is enabled by default.

| Key                  | Action                                                       |
| -------------------- | ------------------------------------------------------------ |
| Enter                | Enter exploration; while exploring, select the current item. |
| Escape               | Leave exploration or cancel an active interaction.           |
| Left / Right         | Previous / next x position.                                  |
| Up / Down            | Previous / next series.                                      |
| Home / End           | First / last position.                                       |
| Page Up / Page Down  | Move by `keyboardPageStep`.                                  |
| P                    | Toggle pinned inspection.                                    |
| + / −                | Zoom x; Alt targets y, Shift targets both.                   |
| 0                    | Reset both axes; Alt targets y.                              |
| Ctrl or Cmd + arrows | Pan the corresponding axis; Shift includes both axes.        |
| Shift + Enter        | Call `onViewDataRequest`.                                    |
| ?                    | Call `onKeyboardHelpRequest`.                                |

Navigation and zoom keys apply while exploring. Add `Chart.Cursor` to show the
inspection position. Customize `keyboardInstructions` or
`keyboardAnnouncementFormatter` when the default announcements need application context.

The data/help shortcuts call your callbacks; they do not open built-in dialogs.
Provide a table, textual summary, or application data view and non-drag controls.
Native stream fields have no general table reader, so use a summary and picked
values or an application-owned bounded data endpoint. Keep controls reachable by
Tab and avoid intercepting keyboard events before they reach the surface.
