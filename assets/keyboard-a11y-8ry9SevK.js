import{r as e}from"./rolldown-runtime-BLXQ4ufn.js";import{F as t}from"./index-DxBOLXmT.js";var n=e(t()),r={title:`Keyboard and accessibility`,description:`Expose keyboard navigation, focus, help, and alternative data access.`},i=`

Give \`Chart.Surface\` an \`aria-label\` and a visible focus style. Tab to the canvas,
then press Enter to explore. Automatic keyboard handling is enabled by default.

| Key                  | Action                                                       |
| -------------------- | ------------------------------------------------------------ |
| Enter                | Enter exploration; while exploring, select the current item. |
| Escape               | Leave exploration or cancel an active interaction.           |
| Left / Right         | Previous / next x position.                                  |
| Up / Down            | Previous / next series.                                      |
| Home / End           | First / last position.                                       |
| Page Up / Page Down  | Move by \`keyboardPageStep\`.                                  |
| P                    | Toggle pinned inspection.                                    |
| + / −                | Zoom x; Alt targets y, Shift targets both.                   |
| 0                    | Reset both axes; Alt targets y.                              |
| Ctrl or Cmd + arrows | Pan the corresponding axis; Shift includes both axes.        |
| Shift + Enter        | Call \`onViewDataRequest\`.                                    |
| ?                    | Call \`onKeyboardHelpRequest\`.                                |

Navigation and zoom keys apply while exploring. Add \`Chart.Cursor\` to show the
inspection position. Customize \`keyboardInstructions\` or
\`keyboardAnnouncementFormatter\` when the default announcements need application context.

The data/help shortcuts call your callbacks; they do not open built-in dialogs.
Provide a table, textual summary, or application data view and non-drag controls.
Native stream fields have no general table reader, so use a summary and picked
values or an application-owned bounded data endpoint. Keep controls reachable by
Tab and avoid intercepting keyboard events before they reach the surface.
`,a={contents:[{heading:void 0,content:"Give `Chart.Surface` an `aria-label` and a visible focus style. Tab to the canvas,\nthen press Enter to explore. Automatic keyboard handling is enabled by default."},{heading:void 0,content:`Key`},{heading:void 0,content:`Action`},{heading:void 0,content:`Enter`},{heading:void 0,content:`Enter exploration; while exploring, select the current item.`},{heading:void 0,content:`Escape`},{heading:void 0,content:`Leave exploration or cancel an active interaction.`},{heading:void 0,content:`Left / Right`},{heading:void 0,content:`Previous / next x position.`},{heading:void 0,content:`Up / Down`},{heading:void 0,content:`Previous / next series.`},{heading:void 0,content:`Home / End`},{heading:void 0,content:`First / last position.`},{heading:void 0,content:`Page Up / Page Down`},{heading:void 0,content:"Move by `keyboardPageStep`."},{heading:void 0,content:`P`},{heading:void 0,content:`Toggle pinned inspection.`},{heading:void 0,content:`+ / −`},{heading:void 0,content:`Zoom x; Alt targets y, Shift targets both.`},{heading:void 0,content:`0`},{heading:void 0,content:`Reset both axes; Alt targets y.`},{heading:void 0,content:`Ctrl or Cmd + arrows`},{heading:void 0,content:`Pan the corresponding axis; Shift includes both axes.`},{heading:void 0,content:`Shift + Enter`},{heading:void 0,content:"Call `onViewDataRequest`."},{heading:void 0,content:`?`},{heading:void 0,content:"Call `onKeyboardHelpRequest`."},{heading:void 0,content:"Navigation and zoom keys apply while exploring. Add `Chart.Cursor` to show the\ninspection position. Customize `keyboardInstructions` or\n`keyboardAnnouncementFormatter` when the default announcements need application context."},{heading:void 0,content:`The data/help shortcuts call your callbacks; they do not open built-in dialogs.
Provide a table, textual summary, or application data view and non-drag controls.
Native stream fields have no general table reader, so use a summary and picked
values or an application-owned bounded data endpoint. Keep controls reachable by
Tab and avoid intercepting keyboard events before they reach the surface.`}],headings:[]},o=[];function s(e){let t={code:`code`,p:`p`,table:`table`,tbody:`tbody`,td:`td`,th:`th`,thead:`thead`,tr:`tr`,...e.components};return n.jsxs(n.Fragment,{children:[n.jsxs(t.p,{children:[`Give `,n.jsx(t.code,{children:`Chart.Surface`}),` an `,n.jsx(t.code,{children:`aria-label`}),` and a visible focus style. Tab to the canvas,
then press Enter to explore. Automatic keyboard handling is enabled by default.`]}),`
`,n.jsxs(t.table,{children:[n.jsx(t.thead,{children:n.jsxs(t.tr,{children:[n.jsx(t.th,{children:`Key`}),n.jsx(t.th,{children:`Action`})]})}),n.jsxs(t.tbody,{children:[n.jsxs(t.tr,{children:[n.jsx(t.td,{children:`Enter`}),n.jsx(t.td,{children:`Enter exploration; while exploring, select the current item.`})]}),n.jsxs(t.tr,{children:[n.jsx(t.td,{children:`Escape`}),n.jsx(t.td,{children:`Leave exploration or cancel an active interaction.`})]}),n.jsxs(t.tr,{children:[n.jsx(t.td,{children:`Left / Right`}),n.jsx(t.td,{children:`Previous / next x position.`})]}),n.jsxs(t.tr,{children:[n.jsx(t.td,{children:`Up / Down`}),n.jsx(t.td,{children:`Previous / next series.`})]}),n.jsxs(t.tr,{children:[n.jsx(t.td,{children:`Home / End`}),n.jsx(t.td,{children:`First / last position.`})]}),n.jsxs(t.tr,{children:[n.jsx(t.td,{children:`Page Up / Page Down`}),n.jsxs(t.td,{children:[`Move by `,n.jsx(t.code,{children:`keyboardPageStep`}),`.`]})]}),n.jsxs(t.tr,{children:[n.jsx(t.td,{children:`P`}),n.jsx(t.td,{children:`Toggle pinned inspection.`})]}),n.jsxs(t.tr,{children:[n.jsx(t.td,{children:`+ / −`}),n.jsx(t.td,{children:`Zoom x; Alt targets y, Shift targets both.`})]}),n.jsxs(t.tr,{children:[n.jsx(t.td,{children:`0`}),n.jsx(t.td,{children:`Reset both axes; Alt targets y.`})]}),n.jsxs(t.tr,{children:[n.jsx(t.td,{children:`Ctrl or Cmd + arrows`}),n.jsx(t.td,{children:`Pan the corresponding axis; Shift includes both axes.`})]}),n.jsxs(t.tr,{children:[n.jsx(t.td,{children:`Shift + Enter`}),n.jsxs(t.td,{children:[`Call `,n.jsx(t.code,{children:`onViewDataRequest`}),`.`]})]}),n.jsxs(t.tr,{children:[n.jsx(t.td,{children:`?`}),n.jsxs(t.td,{children:[`Call `,n.jsx(t.code,{children:`onKeyboardHelpRequest`}),`.`]})]})]})]}),`
`,n.jsxs(t.p,{children:[`Navigation and zoom keys apply while exploring. Add `,n.jsx(t.code,{children:`Chart.Cursor`}),` to show the
inspection position. Customize `,n.jsx(t.code,{children:`keyboardInstructions`}),` or
`,n.jsx(t.code,{children:`keyboardAnnouncementFormatter`}),` when the default announcements need application context.`]}),`
`,n.jsx(t.p,{children:`The data/help shortcuts call your callbacks; they do not open built-in dialogs.
Provide a table, textual summary, or application data view and non-drag controls.
Native stream fields have no general table reader, so use a summary and picked
values or an application-owned bounded data endpoint. Keep controls reachable by
Tab and avoid intercepting keyboard events before they reach the surface.`})]})}function c(e={}){let{wrapper:t}=e.components||{};return t?n.jsx(t,{...e,children:n.jsx(s,{...e})}):s(e)}export{i as _markdown,c as default,r as frontmatter,a as structuredData,o as toc};