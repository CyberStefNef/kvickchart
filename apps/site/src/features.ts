import {
  Accessibility,
  Activity,
  BarChart3,
  Binary,
  Boxes,
  Braces,
  ChartNoAxesCombined,
  Database,
  Gauge,
  GitCompareArrows,
  Keyboard,
  Layers3,
  MousePointer2,
  Palette,
  ScanSearch,
  SlidersHorizontal,
  TableProperties,
  Workflow,
  type LucideIcon,
} from "lucide-react";

export type FeatureGroupId =
  | "data-performance"
  | "layout-scales"
  | "marks-presentation"
  | "interaction-accessibility"
  | "api-runtime";

export type FeatureGroup = {
  readonly id: FeatureGroupId;
  readonly title: string;
  readonly description: string;
};

export type Feature = {
  readonly id: string;
  readonly group: FeatureGroupId;
  readonly eyebrow: string;
  readonly title: string;
  readonly summary: string;
  readonly proof: string;
  readonly capabilities: readonly string[];
  readonly icon: LucideIcon;
  readonly example: string;
  readonly docs: string;
};

export const featureGroups: readonly FeatureGroup[] = [
  {
    id: "data-performance",
    title: "Data and performance",
    description:
      "Move from convenient application data to resident typed columns, incremental updates, and million-point interaction.",
  },
  {
    id: "layout-scales",
    title: "Layout and scales",
    description:
      "Build coordinated panes and axes on renderer-authoritative scale geometry.",
  },
  {
    id: "marks-presentation",
    title: "Marks and presentation",
    description:
      "Use the four production mark families, transform them in WASM, and keep the visible UI in the DOM.",
  },
  {
    id: "interaction-accessibility",
    title: "Interaction and accessibility",
    description:
      "Give pointer, touch, and keyboard users the same inspection, navigation, and durable selection model.",
  },
  {
    id: "api-runtime",
    title: "API and runtime editing",
    description:
      "Let definitions infer safe IDs, then evolve data, styling, and structure while the chart is alive.",
  },
] as const;

export const features: readonly Feature[] = [
  {
    id: "axes-panes",
    group: "layout-scales",
    eyebrow: "Layout",
    title: "Compose axes, shared domains, and stacked panes",
    summary:
      "Mix number and time axes, bind more than one axis to a pane, share an axis across panes, and order panes vertically.",
    proof: "Every series names its pane and x/y axes; shared axis IDs coordinate their domains.",
    capabilities: [
      "Number and time axis value types",
      "Multiple x and y axes per pane",
      "Axes shared across panes",
      "Ordered vertical pane stacks",
    ],
    icon: Layers3,
    example: "/examples#analysis-workspace",
    docs: "/docs/guides/axes-and-panes",
  },
  {
    id: "data-inputs",
    group: "data-performance",
    eyebrow: "Data",
    title: "Start with rows, columns, or generated ranges",
    summary:
      "Use ergonomic application rows, typed numeric columns, or a generated monotonic field without changing the chart definition.",
    proof: "The normalized dataset is columnar before it crosses into the worker.",
    capabilities: [
      "Row-oriented object data",
      "Float32Array and Float64Array columns",
      "Generated range fields",
      "Number and date/time values",
    ],
    icon: Database,
    example: "/examples#data-updates",
    docs: "/docs/guides/data",
  },
  {
    id: "data-reconciliation",
    group: "data-performance",
    eyebrow: "Updates",
    title: "Append or replace without retransmitting everything",
    summary:
      "KvickChart classifies unchanged, appended, and replaced columns automatically and exposes explicit append and replace commands.",
    proof: "Chunked append keeps earlier Rust-owned column data resident in the worker.",
    capabilities: [
      "Automatic unchanged/append/replace detection",
      "Explicit appendFieldData",
      "Explicit replaceFieldData",
      "Chunked typed-column append",
    ],
    icon: GitCompareArrows,
    example: "/examples#data-updates",
    docs: "/docs/guides/data-updates",
  },
  {
    id: "series-types",
    group: "marks-presentation",
    eyebrow: "Series",
    title: "Render line, scatter, bar, and area marks",
    summary:
      "Combine all four mark families in one definition, including baseline-aware area and bar geometry.",
    proof: "Series styles are discriminated by mark type and validated with the definition.",
    capabilities: [
      "Line width and visibility",
      "Scatter radius and visibility",
      "Bar width, radius, and baseline",
      "Area opacity, line width, and baseline",
    ],
    icon: BarChart3,
    example: "/examples#mark-gallery",
    docs: "/docs/guides/series-types",
  },
  {
    id: "styles-themes",
    group: "marks-presentation",
    eyebrow: "Styling",
    title: "Theme and restyle without rebuilding data",
    summary:
      "Set definition styles, apply themes, and change a series color live through a style-only worker and GPU palette path.",
    proof: "Color and visibility updates preserve resident columns and prepared geometry.",
    capabilities: [
      "Per-series color and mark style",
      "Live color overrides",
      "Live visibility overrides",
      "Style-only worker updates",
    ],
    icon: Palette,
    example: "/examples#mark-gallery",
    docs: "/docs/guides/styling",
  },
  {
    id: "scales",
    group: "layout-scales",
    eyebrow: "Scales",
    title: "Use linear, time, log, and symlog scales",
    summary:
      "Choose the scale that matches the domain, then reverse it, clamp it, or tune its logarithmic behavior.",
    proof: "Log bases and symlog constants are part of the normalized, validated definition.",
    capabilities: [
      "Linear and time scales",
      "Log scale with configurable base",
      "Symlog scale with configurable constant",
      "Reverse and clamp options",
    ],
    icon: Activity,
    example: "/examples#scale-gallery",
    docs: "/docs/guides/scales-and-domains",
  },
  {
    id: "transforms",
    group: "marks-presentation",
    eyebrow: "Transforms",
    title: "Derive analysis fields inside WASM",
    summary:
      "Attach ordered filter, calculate, bin, aggregate, window, and histogram transforms to a series.",
    proof: "Transforms execute in the renderer pipeline instead of materializing derived arrays in React.",
    capabilities: [
      "Filter and calculate",
      "Bin and aggregate",
      "Rolling window",
      "Histogram",
    ],
    icon: Workflow,
    example: "/examples#transform-pipeline",
    docs: "/docs/guides/transforms",
  },
  {
    id: "domains",
    group: "layout-scales",
    eyebrow: "Domains",
    title: "Follow data or take explicit control of the viewport",
    summary:
      "Let an axis follow incoming data, pin a fixed domain, fit it on demand, or navigate through native wheel, pan, and box gestures.",
    proof: "Reset restores the axis policy instead of guessing a domain in React.",
    capabilities: [
      "Data-follow and fixed policies",
      "Fit and reset commands",
      "Wheel and drag pan",
      "Box zoom on x, y, or both",
    ],
    icon: SlidersHorizontal,
    example: "/examples#scale-gallery",
    docs: "/docs/guides/scales-and-domains",
  },
  {
    id: "native-geometry",
    group: "layout-scales",
    eyebrow: "Geometry",
    title: "Keep domains and scale math authoritative in Rust",
    summary:
      "Ticks, domains, plotting bounds, transforms, and interaction all resolve from the same renderer-owned geometry.",
    proof: "The DOM presentation consumes resolved layout rather than reimplementing scale calculations.",
    capabilities: [
      "Renderer-owned active domains",
      "Renderer-owned tick positions",
      "Shared render and interaction transforms",
      "Resolved layout snapshots",
    ],
    icon: Binary,
    example: "/examples#analysis-workspace",
    docs: "/docs/concepts/worker-rendering",
  },
  {
    id: "picking",
    group: "interaction-accessibility",
    eyebrow: "Picking",
    title: "Resolve the right datum by pane and axis",
    summary:
      "Pick by x-coordinate or nearest point, scope candidates to a pane or axis, and retain both mark and source provenance.",
    proof: "Transformed marks can still identify the source rows that produced them.",
    capabilities: [
      "x and nearest pick modes",
      "Pane-scoped candidates",
      "Axis-scoped candidates",
      "Mark and source provenance",
    ],
    icon: ScanSearch,
    example: "/examples#interaction-accessibility",
    docs: "/docs/guides/inspection",
  },
  {
    id: "inspection",
    group: "interaction-accessibility",
    eyebrow: "Inspection",
    title: "Share one inspection model across input methods",
    summary:
      "Pointer, keyboard, and touch update the same inspection state, with pinning, formatting, tooltip content, and GPU emphasis.",
    proof: "A single native pick result drives the cursor, tooltip, announcements, and highlighted mark.",
    capabilities: [
      "Hover and pinned inspection",
      "Keyboard and touch exploration",
      "Custom value formatting",
      "Renderer-side emphasis and dimming",
    ],
    icon: MousePointer2,
    example: "/examples#interaction-accessibility",
    docs: "/docs/guides/inspection",
  },
  {
    id: "selection",
    group: "interaction-accessibility",
    eyebrow: "Selection",
    title: "Keep click, box, and keyboard selection durable",
    summary:
      "Represent datum and interval selections in chart state while React owns their accessible DOM presentation.",
    proof: "Selections survive pointer departure and remain available to application code.",
    capabilities: [
      "Click datum selection",
      "x, y, and xy interval selection",
      "Keyboard selection",
      "DOM selection overlay",
    ],
    icon: Boxes,
    example: "/examples#interaction-accessibility",
    docs: "/docs/guides/selection",
  },
  {
    id: "interaction-tools",
    group: "interaction-accessibility",
    eyebrow: "Tools",
    title: "Expose explicit pan, zoom, and selection tools",
    summary:
      "Switch between pan, box zoom, and interval selection on x, y, or both, or call the controller from your own toolbar.",
    proof: "Zoom buttons and viewport shortcuts provide non-drag alternatives.",
    capabilities: [
      "Pan, zoom, and select tools",
      "x, y, and xy modes",
      "Imperative interaction controller",
      "Non-drag zoom and reset actions",
    ],
    icon: Gauge,
    example: "/examples#analysis-workspace",
    docs: "/docs/guides/interaction",
  },
  {
    id: "keyboard-accessibility",
    group: "interaction-accessibility",
    eyebrow: "Accessibility",
    title: "Operate and understand the chart from the keyboard",
    summary:
      "Explore marks, change the viewport, create selections, pin readings, open help, and receive concise live announcements.",
    proof: "The focusable chart exposes a visible cursor and an accessible data-table alternative.",
    capabilities: [
      "Arrow-key datum exploration",
      "Viewport and selection shortcuts",
      "Live-region announcements",
      "Keyboard help and visible cursor",
    ],
    icon: Accessibility,
    example: "/examples#interaction-accessibility",
    docs: "/docs/guides/accessibility",
  },
  {
    id: "runtime-editing",
    group: "api-runtime",
    eyebrow: "Runtime",
    title: "Edit data, series, panes, and bindings live",
    summary:
      "Append or replace data, toggle visibility, reorder series, and add, remove, or rebind chart structure through commands.",
    proof: "Definition reconciliation preserves compatible state and reports blocked changes.",
    capabilities: [
      "Append and replace field data",
      "Add and remove axes, panes, and series",
      "Rebind fields, panes, and axes",
      "Move series before or after siblings",
    ],
    icon: TableProperties,
    example: "/examples#runtime-editing",
    docs: "/docs/guides/runtime-editing",
  },
  {
    id: "typed-definitions",
    group: "api-runtime",
    eyebrow: "Type safety",
    title: "Infer chart IDs into commands and React atoms",
    summary:
      "Define the chart once and carry its axis, pane, series, and field IDs into category-safe TypeScript APIs.",
    proof: "Autocomplete rejects misspelled IDs and prevents passing a pane ID where an axis ID belongs.",
    capabilities: [
      "Literal axis, pane, series, and field IDs",
      "Category-safe command arguments",
      "Typed atom-family keys",
      "Validated normalized definitions",
    ],
    icon: Braces,
    example: "/examples#runtime-editing",
    docs: "/docs/concepts/chart-definition",
  },
  {
    id: "headless-dom",
    group: "marks-presentation",
    eyebrow: "Composition",
    title: "Keep ticks, labels, legends, and overlays in the DOM",
    summary:
      "Compose headless React primitives or copy-owned registry components while the worker concentrates on GPU marks.",
    proof: "Tooltips, legends, axis text, cursors, hover, and selection remain inspectable application UI.",
    capabilities: [
      "Headless Chart compound components",
      "Copy-owned registry components",
      "DOM ticks, labels, legends, and tooltips",
      "DOM cursor, hover, and selection overlays",
    ],
    icon: Keyboard,
    example: "/examples#interaction-accessibility",
    docs: "/docs/guides/react-composition",
  },
  {
    id: "million-sample",
    group: "data-performance",
    eyebrow: "Performance",
    title: "Interact with a resident million-sample series",
    summary:
      "Transfer typed columns once, keep them in Rust-owned worker memory, and resolve later viewport and picking work by compact commands.",
    proof: "The browser performance suite guards million-sample line interaction and repeat-transfer behavior.",
    capabilities: [
      "Worker-owned Rust/WASM engine",
      "OffscreenCanvas WebGL2 rendering",
      "Resident typed columns",
      "Compact interaction commands",
    ],
    icon: ChartNoAxesCombined,
    example: "/examples#million-samples",
    docs: "/docs/concepts/performance",
  },
] as const;
