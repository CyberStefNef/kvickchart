# @kvickchart/react

React lifecycle integration, the headless `Chart.*` primitives, and the hooks that expose chart state to components.

Package version: 0.5.0
Page: https://cyberstefnef.github.io/kvickchart/docs/api/react
Markdown: https://cyberstefnef.github.io/kvickchart/docs/api/react.md



{/* GENERATED FILE — run `npm run generate:site`; do not edit. */}

React lifecycle integration, the headless `Chart.*` primitives, and the hooks that expose chart state to components.

Generated from `packages/react/src/index.ts`. 162 of 162 exports carry
source documentation; the rest show their resolved signature only.

## Functions [#functions]

### annotationContainsPoint [#annotationcontainspoint]

Hit testing uses native canvas coordinates and never captures pointer input.

```ts
(type: ChartAnnotation["type"], geometry: AnnotationGeometry, point: &#123; readonly x: number;
  readonly y: number;
  &#125;) => boolean
```

### annotationCoordinates [#annotationcoordinates]

Resolve against the same pane, scales and domains as the native series.

```ts
(input: RendererInput
  | undefined, paneId: string, xAxisId: string, yAxisId: string) => &#123; rect: import("/__w/kvickchart/kvickchart/packages/core/src/renderer").RendererPlotRect;
  project(mark: ChartAnnotation): AnnotationGeometry
  | undefined;
  &#125;
```

### axisValueFraction [#axisvaluefraction]

Projects a data value to its position along an axis as a fraction of the
plot extent: 0 is the left or bottom edge and 1 is the right or top edge.

Log, symlog and reversed scales follow the native renderer. Values outside
the domain extrapolate beyond \[0, 1]; a value the scale cannot represent,
such as a negative value on a log axis, returns `NaN`.

```ts
(scale: AxisScale
  | undefined, domain: readonly [number, number], value: number) => number
```

### ChartAnnotationOverlay [#chartannotationoverlay]

Declarative shapes. Chart hover, pan and zoom remain active underneath.

```ts
(&#123; paneId, xAxisId, yAxisId, annotations, selectedId, onSelect, className, style, &#125;: ChartAnnotationOverlayProps) => import("/__w/kvickchart/kvickchart/node_modules/@types/react/index").JSX.Element
```

### colorFromHex [#colorfromhex]

Converts a three- or six-digit CSS hex color into linear RGBA and throws for invalid syntax.

```ts
(value: string, alpha?: number) => Color
```

### colorsFromCss [#colorsfromcss]

Resolve CSS colors, including variables and modern color spaces, in an element's scope.

```ts
(values: readonly string[], element?: Element) => readonly Color[]
```

### colorToHex [#colortohex]

Encodes a linear RGBA tuple as a CSS color; returns it in lowercase six-digit hex, omitting alpha.

```ts
(color: Color) => string
```

### createChartContext [#createchartcontext]

Create at module scope to preserve a chart instance's IDs and custom features in extracted UI.

```ts
<Instance extends ChartRootProps["chart"]>() => Readonly<&#123; Root: import("/__w/kvickchart/kvickchart/node_modules/@types/react/index").ForwardRefExoticComponent<Omit<ChartRootProps, "chart"> & &#123; readonly chart: Instance;
  &#125; & import("/__w/kvickchart/kvickchart/node_modules/@types/react/index").RefAttributes<HTMLDivElement>>;
  useChart: () => Instance;
  Surface: import("/__w/kvickchart/kvickchart/node_modules/@types/react/index").ForwardRefExoticComponent<Omit<CanvasHTMLAttributes<HTMLCanvasElement>, "children"> & &#123; readonly automaticInteractions?: boolean;
  readonly automaticHover?: boolean;
  readonly automaticKeyboard?: boolean;
  readonly clickSelect?: boolean;
  readonly doubleClickReset?: boolean;
  readonly doubleClickResetMode?: KvickChartInteractionMode;
  readonly dragPan?: boolean;
  readonly dragPanMode?: KvickChartInteractionMode;
  readonly hoverMode?: "auto"
  | "nearest"
  | "x"
  | "x-interpolate";
  readonly hoverScope?: "pane"
  | "axis";
  readonly hoverTolerancePx?: number;
  readonly inspectionDimOpacity?: number;
  readonly keyboardAnnouncementFormatter?: KvickChartKeyboardAnnouncementFormatter;
  readonly keyboardInstructions?: string;
  readonly keyboardPageStep?: number;
  readonly keyboardPanStep?: number;
  readonly keyboardSelectionStep?: number;
  readonly keyboardZoomDelta?: number;
  readonly onKeyboardHelpRequest?: () => void;
  readonly reveal?: ChartRevealOptions;
  readonly onRenderFrame?: (frame: RendererFrameResult) => void;
  readonly onViewDataRequest?: () => void;
  readonly pixelRatio?: number
  | "device";
  readonly touchInteractions?: TouchNavigationMode;
  readonly touchInspection?: boolean;
  readonly wheelZoom?: boolean
  | "focused";
  readonly wheelZoomMode?: KvickChartInteractionMode;
  &#125; & import("/__w/kvickchart/kvickchart/node_modules/@types/react/index").RefAttributes<HTMLCanvasElement>>;
  Pane: import("/__w/kvickchart/kvickchart/node_modules/@types/react/index").ForwardRefExoticComponent<HTMLAttributes<HTMLDivElement> & &#123; readonly asChild?: boolean;
  readonly style?: CSSProperties;
  &#125; & &#123; readonly id: PaneId;
  &#125; & import("/__w/kvickchart/kvickchart/node_modules/@types/react/index").RefAttributes<HTMLDivElement>>;
  Plot: import("/__w/kvickchart/kvickchart/node_modules/@types/react/index").ForwardRefExoticComponent<HTMLAttributes<HTMLDivElement> & &#123; readonly asChild?: boolean;
  readonly style?: CSSProperties;
  &#125; & &#123; readonly clip?: boolean;
  &#125; & import("/__w/kvickchart/kvickchart/node_modules/@types/react/index").RefAttributes<HTMLDivElement>>;
  AxisTicks: import("/__w/kvickchart/kvickchart/node_modules/@types/react/index").ForwardRefExoticComponent<Omit<HTMLAttributes<HTMLDivElement>, "children"> & &#123; readonly axisId: AxisId;
  readonly navigation?: boolean;
  readonly labelLaneSize?: number;
  readonly liveDuringInteraction?: boolean;
  readonly paneId?: PaneId;
  readonly side?: AxisSide;
  readonly tickLaneSize?: number
  | "auto";
  readonly tickLaneGroup?: string;
  readonly format?: KvickChartAxisTickFormatter;
  &#125; & import("/__w/kvickchart/kvickchart/node_modules/@types/react/index").RefAttributes<HTMLDivElement>>;
  Tooltip: (&#123; className, style, position, offset, smooth, animationDuration, content, open, anchor, ...props &#125;: import("/__w/kvickchart/kvickchart/packages/react/src/tooltip").ChartTooltipProps) => import("/__w/kvickchart/kvickchart/node_modules/@types/react/index").JSX.Element;
  AxisLabel: import("/__w/kvickchart/kvickchart/node_modules/@types/react/index").ForwardRefExoticComponent<HTMLAttributes<HTMLDivElement> & &#123; readonly axisId: AxisId;
  readonly navigation?: boolean;
  readonly labelLaneSize?: number;
  readonly paneId?: PaneId;
  readonly side?: AxisSide;
  readonly tickLaneSize?: number
  | "auto";
  readonly tickLaneGroup?: string;
  &#125; & import("/__w/kvickchart/kvickchart/node_modules/@types/react/index").RefAttributes<HTMLDivElement>>;
  InteractionOverlay: import("/__w/kvickchart/kvickchart/node_modules/@types/react/index").ForwardRefExoticComponent<Omit<HTMLAttributes<HTMLDivElement>, "children"> & &#123; readonly renderPreview?: (context: KvickChartInteractionPreviewContext) => ReactNode;
  &#125; & import("/__w/kvickchart/kvickchart/node_modules/@types/react/index").RefAttributes<HTMLDivElement>>;
  SelectionOverlay: import("/__w/kvickchart/kvickchart/node_modules/@types/react/index").ForwardRefExoticComponent<Omit<HTMLAttributes<HTMLDivElement>, "children"> & &#123; readonly axisId: AxisId;
  readonly paneId?: PaneId;
  readonly renderInterval?: (context: KvickChartSelectionIntervalContext) => ReactNode;
  &#125; & import("/__w/kvickchart/kvickchart/node_modules/@types/react/index").RefAttributes<HTMLDivElement>>;
  Annotations: (&#123; paneId, xAxisId, yAxisId, annotations, selectedId, onSelect, className, style, &#125;: import("/__w/kvickchart/kvickchart/packages/react/src/annotations").ChartAnnotationOverlayProps) => import("/__w/kvickchart/kvickchart/node_modules/@types/react/index").JSX.Element;
  Cursor: import("/__w/kvickchart/kvickchart/node_modules/@types/react/index").ForwardRefExoticComponent<Omit<HTMLAttributes<HTMLDivElement>, "children"> & &#123; readonly children?: (context: KvickChartInspectionCursorContext) => ReactNode;
  readonly guide?: "auto"
  | "x"
  | "y"
  | "crosshair"
  | "none";
  readonly smooth?: boolean;
  readonly showPoints?: boolean;
  readonly maxPoints?: number;
  &#125; & import("/__w/kvickchart/kvickchart/node_modules/@types/react/index").RefAttributes<HTMLDivElement>>;
  Inspection: (&#123; children &#125;: ChartInspectionProps) => import("/__w/kvickchart/kvickchart/node_modules/@types/react/index").JSX.Element;
  Subscribe: <TSource, TSelected = TSource>(&#123; source, selector, options, children, &#125;: ChartSubscribeProps<TSource, TSelected>) => import("/__w/kvickchart/kvickchart/node_modules/@types/react/index").JSX.Element;
  Status: (&#123; children &#125;: ChartStatusProps) => import("/__w/kvickchart/kvickchart/node_modules/@types/react/index").JSX.Element;
  Hover: (&#123; children &#125;: ChartHoverProps) => import("/__w/kvickchart/kvickchart/node_modules/@types/react/index").JSX.Element;
  &#125;>
```

### createChartDataView [#createchartdataview]

Metadata and opt-in local reads for UI. Native sources never expose array access.

```ts
(data: NormalizedChartData) => Readonly<&#123; revision: number;
  fields: readonly Readonly<&#123; id: string;
  length: number;
  access: "native"
  | "local";
  &#125;>[];
  rowCount: number;
  canReadValues: boolean;
  getValue(fieldId: string, index: number): number;
  &#125;>
```

### createChartRevealRenderer [#createchartrevealrenderer]

Forward presentation settings to the renderer. This binding creates no visual elements.

```ts
(renderer: KvickRendererBridge, getRoot: () => HTMLElement
  | null, options?: ChartRevealOptions) => &#123; renderer: &#123; setRenderInput(input: import("/__w/kvickchart/kvickchart/packages/core/src/renderer").RendererInput): Promise<import("/__w/kvickchart/kvickchart/packages/core/src/renderer").RendererBridgeResult<void>>;
  finishReveal?: () => Promise<import("/__w/kvickchart/kvickchart/packages/core/src/renderer").RendererBridgeResult<void>>;
  initialize: (surface: import("/__w/kvickchart/kvickchart/packages/core/src/renderer").RendererSurface) => Promise<import("/__w/kvickchart/kvickchart/packages/core/src/renderer").RendererBridgeResult<void>>;
  setAxisNavigation?: (state: import("/__w/kvickchart/kvickchart/packages/core/src/renderer").RendererAxisNavigationState
  | null) => Promise<import("/__w/kvickchart/kvickchart/packages/core/src/renderer").RendererBridgeResult<void>>;
  setSeriesStyles: (updates: readonly import("/__w/kvickchart/kvickchart/packages/core/src/renderer").RendererSeriesStyleUpdate[]) => Promise<import("/__w/kvickchart/kvickchart/packages/core/src/renderer").RendererBridgeResult<void>>;
  setSeriesEmphasis?: (emphasis: import("/__w/kvickchart/kvickchart/packages/core/src/renderer").RendererSeriesEmphasis) => Promise<import("/__w/kvickchart/kvickchart/packages/core/src/renderer").RendererBridgeResult<void>>;
  resize: (surface: import("/__w/kvickchart/kvickchart/packages/core/src/renderer").RendererSurface) => Promise<import("/__w/kvickchart/kvickchart/packages/core/src/renderer").RendererBridgeResult<void>>;
  render: () => Promise<import("/__w/kvickchart/kvickchart/packages/core/src/renderer").RendererBridgeResult<import("/__w/kvickchart/kvickchart/packages/core/src/renderer").RendererFrameResult>>;
  axisTicks: (request: import("/__w/kvickchart/kvickchart/packages/core/src/renderer").RendererAxisTicksRequest) => Promise<import("/__w/kvickchart/kvickchart/packages/core/src/renderer").RendererBridgeResult<import("/__w/kvickchart/kvickchart/packages/core/src/renderer").RendererAxisTicksResult>>;
  resolvedAxisDomains: () => Promise<import("/__w/kvickchart/kvickchart/packages/core/src/renderer").RendererBridgeResult<Readonly<Record<string, import("/__w/kvickchart/kvickchart/packages/core/src/types").ResolvedAxisDomain>>>>;
  axisDomainProposal: (request: import("/__w/kvickchart/kvickchart/packages/core/src/renderer").RendererAxisDomainProposalRequest) => Promise<import("/__w/kvickchart/kvickchart/packages/core/src/renderer").RendererBridgeResult<import("/__w/kvickchart/kvickchart/packages/core/src/renderer").RendererAxisDomainProposalResult>>;
  pick: (request: import("/__w/kvickchart/kvickchart/packages/core/src/renderer").RendererPickRequest) => Promise<import("/__w/kvickchart/kvickchart/packages/core/src/renderer").RendererBridgeResult<import("/__w/kvickchart/kvickchart/packages/core/src/renderer").RendererPickResult>>;
  navigatePick: (request: import("/__w/kvickchart/kvickchart/packages/core/src/renderer").RendererNavigatePickRequest) => Promise<import("/__w/kvickchart/kvickchart/packages/core/src/renderer").RendererBridgeResult<import("/__w/kvickchart/kvickchart/packages/core/src/renderer").RendererPickResult>>;
  destroy: () => void;
  &#125;;
  dispose(): void;
  &#125;
```

### createEditableDefinition [#createeditabledefinition]

Explicitly opts a definition into structural commands with dynamic IDs.

```ts
<const Definition extends ChartDefinitionInput<any>>(definition: Definition) => Atom<ChartDefinitionInput<ChartRowOf<Definition>>>
```

### createNullableNumericFieldBuilder [#createnullablenumericfieldbuilder]

Validates and indexes packed chunks incrementally instead of rescanning a
completed stream on the UI thread during chart normalization.

```ts
(options?: &#123; readonly transferOwnership?: boolean; &#125;) => NullableNumericFieldBuilder
```

### defineChart [#definechart]

Creates a row-typed definition helper with compile-time ID, field, pane, and axis checks.
Runtime validation still runs when the definition enters the chart core.

```ts
<Row extends Record<string, unknown>>() => <const Axes extends readonly AxisDefinitionInput[], const Panes extends readonly PaneDefinitionInput[], const SeriesList extends readonly SeriesDefinitionInput<FieldKey<Row>>[], const Theme extends ChartThemeInput
  | undefined = undefined>(definition: &#123; readonly axes: UniqueIds<Axes> & Axes;
  readonly panes: UniqueIds<Panes> & ValidatePanes<Axes, Panes> & Panes;
  readonly series: UniqueIds<SeriesList> & ValidateSeriesList<Row, Axes, Panes, SeriesList> & SeriesList;
  readonly theme?: Theme;
  &#125;) => &#123; readonly axes: Axes;
  readonly panes: Panes;
  readonly series: SeriesList;
  readonly theme?: Theme;
  &#125; & Omit<ChartDefinitionInput<Row>, "axes"
  | "panes"
  | "series"
  | "theme">
```

### defineSource [#definesource]

Row-owned source. Create once per immutable data/accessor revision, outside render or in useMemo.

```ts
<Row, const Fields extends SourceFields<Row>>(options: &#123; readonly data: readonly Row[];
  readonly fields: Fields;
  readonly key?: (row: Row, index: number) => string
  | number;
  &#125;) => Readonly<&#123; data: ColumnData<SourceValues<Fields>>;
  defineChart: ReturnType<typeof defineChart<SourceValues<Fields>>>;
  getObservation: (index: number) => SourceObservation<Row>
  | undefined;
  inspect: (point: RendererPickItem) => SourceInspection<Row>;
  &#125;>
```

### formatAxisDetailValue [#formataxisdetailvalue]

Formats a value for tooltips and inspection UI with more detail than an axis tick.

```ts
(value: number, axis: NormalizedAxisDefinition
  | undefined, options?: KvickChartAxisValueFormatOptions) => string
```

### formatAxisTickValue [#formataxistickvalue]

Formats one numeric or temporal tick and returns an em dash when formatting fails.

```ts
(value: number, axis: NormalizedAxisDefinition, options?: KvickChartAxisValueFormatOptions) => string
```

### formatAxisTickValues [#formataxistickvalues]

Formats a complete tick set, using spacing to choose useful time precision and
disambiguating repeated wall times around daylight-saving transitions.

```ts
(values: readonly number[], axis: NormalizedAxisDefinition, options?: Omit<KvickChartAxisValueFormatOptions, "ticks">) => readonly string[]
```

### formatAxisUnit [#formataxisunit]

Returns the unit displayed after applying the axis's resolved SI prefix.

```ts
(axis: NormalizedAxisDefinition
  | undefined, options?: KvickChartAxisValueFormatOptions) => string
  | undefined
```

### loadWasmStream [#loadwasmstream]

Fetch in the rendering worker and decode directly into its native source store.

```ts
(request: Omit<StreamRequest, "id">, options?: &#123; signal?: AbortSignal;
  onProgress?: (points: number) => void;
  onUpdate?: (source: WasmStreamDataset) => void;
  &#125;) => Promise<WasmStreamDataset>
```

### nullableNumericField [#nullablenumericfield]

Creates a compact nullable column from presence maps and packed values.

With `transferOwnership`, the renderer takes the buffers. A renderer that restarts,
such as after a back/forward-cache restore, then needs new data.

```ts
(chunks: readonly NullableNumericChunkInput[], options?: &#123; readonly transferOwnership?: boolean;
  &#125;) => NullableNumericFieldInput
```

### rangeField [#rangefield]

Creates a branded compact range; invalid values are reported during data normalization.

```ts
(input: FixedStepRangeFieldInput) => RangeField
```

### readFieldValue [#readfieldvalue]

Read one JavaScript-owned value without materializing an entire chunked column.

```ts
(field: NormalizedDataField, index: number) => number | undefined
```

### residentNumericField [#residentnumericfield]

Create a column handle; this does not allocate or materialize source values.

```ts
(source: &#123; readonly id: string;
  readonly column: number;
  &#125;, length: number, domain?: readonly [number, number]) => ResidentNumericFieldInput
```

### themeFromCss [#themefromcss]

Resolve the standard frame's CSS paint tokens into the shared chart theme.
Explicit theme fields win. Series-level settings still override theme defaults.
Call after a theme change, outside pointer handlers. CSS only supplies colors;
stroke/marker geometry stays in ChartThemeInput and series settings.

```ts
(element: Element, explicit?: ChartThemeInput, paletteSize?: number) => ChartThemeInput
```

### useChartAxisDomain [#usechartaxisdomain]

Control an axis and report gesture changes once per frame without feeding acknowledgements back into the chart.

```ts
(&#123; chart, axisId, domain, onDomainChange, locked &#125;: &#123; chart: KvickChartReactInstance<any, any>;
  axisId: AxisId;
  domain?: readonly [number, number];
  onDomainChange?: (domain: readonly [number, number]) => void;
  locked?: boolean;
  &#125;) => void
```

### useChartData [#usechartdata]

Metadata and capability-aware local value access. Native columns are never materialized.

```ts
() => Readonly<&#123; revision: number;
  fields: readonly Readonly<&#123; id: string;
  length: number;
  access: "native"
  | "local";
  &#125;>[];
  rowCount: number;
  canReadValues: boolean;
  getValue(fieldId: string, index: number): number;
  &#125;>
```

### useChartHover [#usecharthover]

Subscribes to transient hover picks for the nearest chart.

```ts
() => RendererPickResult
```

### useChartInspection [#usechartinspection]

Returns pinned and keyboard inspection state plus its commands.

```ts
() => KvickChartInspectionController
```

### useChartInteraction [#usechartinteraction]

Returns the interaction controller and its current preview state.

```ts
() => KvickChartInteractionController
```

### useChartPointerPosition [#usechartpointerposition]

Subscribe to pointer presentation at most once per frame without React renders.
An undefined position means pointer tracking ended (leave, drag, or keyboard).
Use this for DOM overlays only; selected values still come from inspection.

```ts
(update: (position: ChartPointerPosition
  | undefined) => void, enabled?: boolean) => void
```

### useChartRendererInput [#usechartrendererinput]

Advanced renderer integration; application data components should use useChartData.

```ts
() => RendererInput | undefined
```

### useChartRevealRenderer [#usechartrevealrenderer]

Bind a renderer reveal to the chart root and dispose it when the binding changes.

```ts
(renderer: KvickRendererBridge
  | null
  | undefined, root: RefObject<HTMLElement
  | null>, options: ChartRevealOptions
  | undefined) => KvickRendererBridge
  | null
  | undefined
```

### useChartSeries [#usechartseries]

Subscribes to resolved series styles and visibility for legend UI.

```ts
() => ResolvedSeriesStyles
```

### useChartStatus [#usechartstatus]

Subscribes to the combined status of the nearest chart view.

```ts
() => KvickChartViewStatus
```

### useCssColors [#usecsscolors]

Resolve a palette on mount and when ancestor theme classes or inline variables change.

```ts
(values: readonly string[], scope?: RefObject<Element
  | null>) => readonly Color[]
  | undefined
```

### useEditableDefinition [#useeditabledefinition]

Creates one editable definition atom per component mount. Subsequent inputs are not resets.

```ts
<const Definition extends ChartDefinitionInput<any>>(definition: Definition) => import("/__w/kvickchart/kvickchart/node_modules/@tanstack/store/dist/types").Atom<ChartDefinitionInput<ChartRowOf<Definition>>>
```

### useKvickChart [#usekvickchart]

Creates and reconciles a chart instance for a component lifecycle.

Keep definitions and large input arrays referentially stable. An invalid
definition or invalid data throws during the first render. Later invalid updates
and renderer failures are reported through `status`; the suspense variant throws
invalid updates to the nearest error boundary.

```ts
<const Definition extends ChartDefinitionInput<any>, const Features extends readonly ChartFeature<any, any, any, any, any>[] = StockReactFeatures>(options: UseKvickChartOptions<ChartRowOf<Definition>, Features, Definition>) => KvickChartReactInstance<ChartRowOf<Definition>, KvickChartFeatureKeys<Features>, KvickChartFeatureStateForDefinition<KvickChartFeatureStateForFeatures<Features>, Definition>, KvickChartFeatureResolvedStateForFeatures<Features>, KvickChartFeatureMethodsForFeatures<Features>, Definition>
```

### useKvickChartInstance [#usekvickchartinstance]

Returns the chart instance from the nearest `Chart.Root`.

```ts
<Row = unknown>() => KvickChartReactInstance<Row>
```

### useKvickChartSuspense [#usekvickchartsuspense]

Creates a chart and throws core failures to the nearest error boundary.
Renderer preparation does not suspend; read its progress through Chart.Status.

```ts
<const Definition extends ChartDefinitionInput<any>, const Features extends readonly ChartFeature<any, any, any, any, any>[] = StockReactFeatures>(options: UseKvickChartOptions<ChartRowOf<Definition>, Features, Definition>) => KvickChartReactInstance<ChartRowOf<Definition>, KvickChartFeatureKeys<Features>, KvickChartFeatureStateForDefinition<KvickChartFeatureStateForFeatures<Features>, Definition>, KvickChartFeatureResolvedStateForFeatures<Features>, KvickChartFeatureMethodsForFeatures<Features>, Definition>
```

### useKvickPaneId [#usekvickpaneid]

Returns the typed pane ID provided by the nearest `Chart.Pane`.

```ts
() => PaneId
```

## Values [#values]

### Chart [#chart]

Headless React primitives. Styling and higher-level composition live in source registries.

```ts
any
```

## Types [#types]

### AnnotationGeometry [#annotationgeometry]

Projected annotation endpoints in pane-local CSS pixels.

```ts
AnnotationGeometry
```

### AppendDataInput [#appenddatainput]

Fields appended together; validation happens after all fields extend.

```ts
Readonly<Partial<Record<FieldKey<Row>, NumericColumnInput
  | TemporalColumnInput
  | CategoryColumnInput>>>
```

### AxisCategory [#axiscategory]

Stable category identity and optional presentation label. Array order determines axis order.

```ts
AxisCategory
```

### AxisDefinitionInput [#axisdefinitioninput]

User-authored axis configuration validated by `normalizeChartDefinition`.

```ts
AxisDefinitionInput<Dimension, Id>
```

### AxisDomainState [#axisdomainstate]

Application-owned axis intent: derive from data or use an explicit domain.

```ts
AxisDomainState
```

### AxisEmptyVisibility [#axisemptyvisibility]

Controls whether an axis with no visible contributing series remains visible.

```ts
AxisEmptyVisibility
```

### AxisFormatDefinitionInput [#axisformatdefinitioninput]

Locale and time-zone preferences used by default axis formatters.

```ts
AxisFormatDefinitionInput
```

### AxisId [#axisid]

Branded identifier for an axis, optionally constrained by dimension.

```ts
AxisId<Dimension>
```

### AxisIdOf [#axisidof]

Infers every axis identifier declared by a chart definition.

```ts
AxisIdOf<Definition>
```

### AxisLocale [#axislocale]

One locale or an ordered locale fallback list for axis formatting.

```ts
AxisLocale
```

### AxisNumberNotation [#axisnumbernotation]

Numeric notation applied consistently to an axis and its detail values.

```ts
AxisNumberNotation
```

### AxisSiPrefix [#axissiprefix]

Fixed SI prefix, or an axis-domain-derived prefix when set to `auto`.

```ts
AxisSiPrefix
```

### BoxPlotSeriesDefinitionInput [#boxplotseriesdefinitioninput]

Precomputed distribution summary. y is the median; whiskers use low/high.

```ts
BoxPlotSeriesDefinitionInput<Field, Id>
```

### CategoryColumnInput [#categorycolumninput]

Category IDs or numeric dictionary codes, with optional missing entries.

```ts
CategoryColumnInput
```

### CategoryFieldKey [#categoryfieldkey]

String-valued category fields. Numeric codes use the axis dictionary's zero-based indices.

```ts
CategoryFieldKey<Row>
```

### ChartAnnotation [#chartannotation]

Data-coordinate marks. Omitted y endpoints create a full-height interval.

```ts
ChartAnnotation
```

### ChartAnnotationOverlayProps [#chartannotationoverlayprops]

Pane axes, marks and selection handlers for a declarative annotation overlay.

```ts
ChartAnnotationOverlayProps
```

### ChartAxisLabelProps [#chartaxislabelprops]

Props for a product-styled DOM label positioned for one pane axis.

```ts
ChartAxisLabelProps
```

### ChartAxisTicksProps [#chartaxisticksprops]

Props for renderer-derived, DOM-rendered ticks for an axis in a measured pane.

```ts
ChartAxisTicksProps
```

### ChartCursorProps [#chartcursorprops]

Props for a DOM cursor positioned from inspection or keyboard pick state.

```ts
ChartCursorProps
```

### ChartDataView [#chartdataview]

Source metadata and optional local reads, without renderer configuration.

```ts
Readonly<&#123; revision: number;
  fields: readonly Readonly<&#123; id: string;
  length: number;
  access: "native"
  | "local";
  &#125;>[];
  rowCount: number;
  canReadValues: boolean;
  getValue(fieldId: string, index: number): number;
  &#125;>
```

### ChartDefinitionInput [#chartdefinitioninput]

Complete user-authored chart schema, parameterized by its row data type.

```ts
ChartDefinitionInput<Row>
```

### ChartEvent [#chartevent]

Every committed chart notification.

Events are emitted after their state transition. Blocked and failed commands
leave the previous model active and carry the source that requested the change.

```ts
ChartEvent
```

### ChartEventHandler [#charteventhandler]

Receives committed chart events in emission order.

```ts
ChartEventHandler
```

### ChartHoverProps [#charthoverprops]

Render-prop contract for transient renderer picking results.

```ts
ChartHoverProps
```

### ChartIds [#chartids]

Typed lookup tables that brand the identifiers inferred from a definition.

```ts
ChartIds<Definition>
```

### ChartInspectionProps [#chartinspectionprops]

Render-prop contract for pinned and keyboard inspection state.

```ts
ChartInspectionProps
```

### ChartInteractionOverlayProps [#chartinteractionoverlayprops]

Props for presenting the active pan, zoom, or selection gesture preview.

```ts
ChartInteractionOverlayProps
```

### ChartPaneProps [#chartpaneprops]

Props for `Chart.Pane`, a measured region associated with one definition pane.

```ts
ChartPaneProps
```

### ChartPlotProps [#chartplotprops]

Props for `Chart.Plot`, the measured drawable rectangle inside the current pane.

```ts
ChartPlotProps
```

### ChartPointerPosition [#chartpointerposition]

Canvas-local pointer coordinates, independent of asynchronous data picking.

```ts
ChartPointerPosition
```

### ChartRevealOptions [#chartrevealoptions]

Native GPU reveal. Works with ordinary data and worker-owned streams.

```ts
RendererRevealOptions
```

### ChartRootProps [#chartrootprops]

Props for `Chart.Root`, the context and DOM boundary for one chart instance.

```ts
ChartRootProps
```

### ChartRowOf [#chartrowof]

Infers the row data type carried by a typed chart definition.

```ts
ChartRowOf<Definition>
```

### ChartSelectionOverlayProps [#chartselectionoverlayprops]

Props for presenting committed and preview interval selections over a plot.

```ts
ChartSelectionOverlayProps
```

### ChartStatusProps [#chartstatusprops]

Render-prop contract for the combined core, renderer, and surface status.

```ts
ChartStatusProps
```

### ChartSubscribeProps [#chartsubscribeprops]

Props for a selector-backed render subscription to chart state.

```ts
ChartSubscribeProps<TSource, TSelected>
```

### ChartSurfaceProps [#chartsurfaceprops]

Props for `Chart.Surface`, which owns canvas rendering and input controllers.

Supply an accessible label. Renderer or controller errors are reflected through
chart status rather than thrown from pointer handlers.

```ts
ChartSurfaceProps
```

### ChartTooltipProps [#charttooltipprops]

Tooltip content, chart-relative anchoring, measured placement and motion options.

```ts
ChartTooltipProps
```

### ChartValidationError [#chartvalidationerror]

A stable, discriminated validation failure returned by normalization and commands.

Match on `code` when presenting recovery UI. New codes may be added as the public
definition and runtime surface grows.

```ts
ChartValidationError
```

### Color [#color]

Linear RGBA input, with channels from zero to one. Use colorFromHex for CSS swatches. Rendering composites opacity in sRGB to match CSS/SVG.

```ts
Color
```

### ColorScaleInput [#colorscaleinput]

Numeric color mapping for heatmap cells.

```ts
ColorScaleInput
```

### ColumnData [#columndata]

Column-oriented data keyed by fields from the chart's row type.

```ts
ColumnData<Row>
```

### CommandResult [#commandresult]

Result of an imperative chart command.

Check the status before mirroring a change into application state. Blocked
commands do not mutate chart state.

```ts
CommandResult
```

### ErrorBarSeriesDefinitionInput [#errorbarseriesdefinitioninput]

Vertical uncertainty interval at x; y is the central estimate.

```ts
ErrorBarSeriesDefinitionInput<Field, Id>
```

### FinancialSeriesDefinitionInput [#financialseriesdefinitioninput]

Financial observations. x is time/position and y is the close field.

```ts
FinancialSeriesDefinitionInput<Field, Id>
```

### HeatmapSeriesDefinitionInput [#heatmapseriesdefinitioninput]

One rectangular cell per observation. Category axes supply cell sizes automatically.

```ts
HeatmapSeriesDefinitionInput<Field, Id>
```

### IntervalSeriesDefinitionInput [#intervalseriesdefinitioninput]

An independent horizontal interval at y, retaining both original x boundaries.

```ts
IntervalSeriesDefinitionInput<Field, Id>
```

### KvickChartAxisTickContext [#kvickchartaxistickcontext]

Axis, domain, and sibling-tick context supplied to a custom tick formatter.

```ts
KvickChartAxisTickContext
```

### KvickChartAxisTickFormatter [#kvickchartaxistickformatter]

Render callback used to format one axis tick as React content.

```ts
KvickChartAxisTickFormatter
```

### KvickChartAxisValueFormatOptions [#kvickchartaxisvalueformatoptions]

Locale and neighbouring tick context used by the DOM axis formatters.

```ts
KvickChartAxisValueFormatOptions
```

### KvickChartInspectionController [#kvickchartinspectioncontroller]

Inspection state plus pinning and emphasis controls exposed by `useChartInspection`.

```ts
KvickChartInspectionController
```

### KvickChartInspectionCursorContext [#kvickchartinspectioncursorcontext]

Positioned pick and pin state supplied to custom cursor content.

```ts
KvickChartInspectionCursorContext
```

### KvickChartInspectionState [#kvickchartinspectionstate]

Candidate, pinned, and emphasized-series state used by inspection UI.

```ts
KvickChartInspectionState
```

### KvickChartInteractionController [#kvickchartinteractioncontroller]

Interaction state plus imperative controls exposed by `useChartInteraction`.

```ts
KvickChartInteractionController
```

### KvickChartInteractionMode [#kvickchartinteractionmode]

Axis dimensions affected by wheel and pointer interactions.

```ts
KvickChartInteractionMode
```

### KvickChartInteractionPreview [#kvickchartinteractionpreview]

In-progress box selection or zoom rectangle, or an inactive preview.

```ts
KvickChartInteractionPreview
```

### KvickChartInteractionPreviewContext [#kvickchartinteractionpreviewcontext]

Active interaction preview plus its ready-to-apply DOM positioning style.

```ts
KvickChartInteractionPreviewContext
```

### KvickChartInteractionState [#kvickchartinteractionstate]

Current interaction focus, tool, axis mode, and gesture preview.

```ts
KvickChartInteractionState
```

### KvickChartInteractionTool [#kvickchartinteractiontool]

Active pointer behavior provided by `Chart.InteractionOverlay`.

```ts
KvickChartInteractionTool
```

### KvickChartKeyboardAnnouncementContext [#kvickchartkeyboardannouncementcontext]

Renderer input and picked item used to create a keyboard announcement.

```ts
KvickChartKeyboardAnnouncementContext
```

### KvickChartKeyboardAnnouncementFormatter [#kvickchartkeyboardannouncementformatter]

Callback that creates accessible text for keyboard chart exploration.

```ts
KvickChartKeyboardAnnouncementFormatter
```

### KvickChartKeyboardCursorContext [#kvickchartkeyboardcursorcontext]

Backward-compatible name for `KvickChartInspectionCursorContext`.

```ts
KvickChartInspectionCursorContext
```

### KvickChartReactInstance [#kvickchartreactinstance]

The framework-independent core instance extended with renderer and React status.

```ts
KvickChartReactInstance<Row, Keys, State, Resolved, Methods, Definition>
```

### KvickChartReactStatus [#kvickchartreactstatus]

Combined core, renderer, and surface lifecycle state exposed to React views.

```ts
KvickChartRuntimeStatus
```

### KvickChartResolvedAtomsForDefinition [#kvickchartresolvedatomsfordefinition]

Resolved atoms narrowed to the literal IDs in a definition.

```ts
KvickChartResolvedAtomsForDefinition<Definition>
```

### KvickChartResolvedStateForDefinition [#kvickchartresolvedstatefordefinition]

Resolved chart state narrowed to the literal IDs in a definition.

```ts
KvickChartResolvedStateForDefinition<Definition>
```

### KvickChartSelectionIntervalContext [#kvickchartselectionintervalcontext]

Selection interval plus resolved pane geometry supplied to overlay children.

```ts
KvickChartSelectionIntervalContext
```

### KvickChartSelectionMode [#kvickchartselectionmode]

Axis dimensions affected by box selection and zoom interactions.

```ts
KvickChartInteractionMode
```

### KvickChartState [#kvickchartstate]

Built-in serializable chart state shared by framework adapters.

```ts
KvickChartState
```

### KvickChartViewState [#kvickchartviewstate]

View-level lifecycle states used to select loading, empty, fallback, or chart UI.

```ts
KvickChartViewState
```

### KvickChartViewStatus [#kvickchartviewstatus]

View state paired with the lower-level runtime status and original failure cause.

```ts
KvickChartViewStatus
```

### NormalizedAxisDefinition [#normalizedaxisdefinition]

Axis definition with defaults resolved for renderer consumption.

```ts
NormalizedAxisDefinition<Dimension, Id>
```

### NormalizedDataField [#normalizeddatafield]

Normalized field representation understood by renderer bridges.

```ts
NormalizedDataField
```

### NormalizedResidentField [#normalizedresidentfield]

Native column metadata. Values can only be inspected through the owning renderer.

```ts
NormalizedResidentField
```

### NullableNumericChunkInput [#nullablenumericchunkinput]

A logical numeric chunk whose values contain only present entries.

```ts
NullableNumericChunkInput
```

### NullableNumericFieldBuilder [#nullablenumericfieldbuilder]

Incremental producer that validates nullable chunks as a stream arrives.

```ts
NullableNumericFieldBuilder
```

### NullableNumericFieldInput [#nullablenumericfieldinput]

Packed nullable chunks used to avoid allocating missing numeric slots.

```ts
NullableNumericFieldInput
```

### NullableNumericPresence [#nullablenumericpresence]

Presence information for a packed nullable numeric chunk.

```ts
NullableNumericPresence
```

### NumericFieldKey [#numericfieldkey]

Numeric fields, including missing observations.

```ts
NumericFieldKey<Row>
```

### PaneDefinitionInput [#panedefinitioninput]

Declares a pane and the ordered axes it owns.

```ts
PaneDefinitionInput<Id>
```

### PaneId [#paneid]

Branded identifier for a chart pane.

```ts
PaneId
```

### PaneIdOf [#paneidof]

Infers pane identifiers declared by a chart definition.

```ts
PaneIdOf<Definition>
```

### PieSeriesDefinitionInput [#pieseriesdefinitioninput]

A pie or donut in its pane. x identifies a slice; y supplies a nonnegative value.

```ts
PieSeriesDefinitionInput<Field, Id>
```

### RadarSeriesDefinitionInput [#radarseriesdefinitioninput]

A closed polygon over the category x axis, with radius measured on the y axis.

```ts
RadarSeriesDefinitionInput<Field, Id>
```

### RadialSeriesDefinitionInput [#radialseriesdefinitioninput]

Concentric category bands whose clockwise arc length represents y on the value axis.

```ts
RadialSeriesDefinitionInput<Field, Id>
```

### RangeField [#rangefield-1]

Branded compact range returned by `rangeField`.

```ts
RangeField
```

### RendererAxisDomainInteractionMode [#rendereraxisdomaininteractionmode]

Axis dimensions affected by pan, zoom, selection, or reset interaction.

```ts
RendererAxisDomainInteractionMode
```

### RendererAxisDomainProposalAxis [#rendereraxisdomainproposalaxis]

One axis-domain change proposed by the renderer.

```ts
RendererAxisDomainProposalAxis
```

### RendererAxisDomainProposalRequest [#rendereraxisdomainproposalrequest]

Interaction geometry submitted to the renderer for domain inversion.

```ts
RendererAxisDomainProposalRequest
```

### RendererAxisDomainProposalResult [#rendereraxisdomainproposalresult]

Proposed domains for the pane under an interaction, or an inactive result.

```ts
RendererAxisDomainProposalResult
```

### RendererAxisNavigationState [#rendereraxisnavigationstate]

Transient feedback applied to the renderer's existing axis geometry.

```ts
RendererAxisNavigationState
```

### RendererAxisNavigationTarget [#rendereraxisnavigationtarget]

A specific axis in a pane. Axis lanes need not lie inside the plot.

```ts
RendererAxisNavigationTarget
```

### RendererAxisTick [#rendereraxistick]

One renderer-positioned axis tick.

```ts
RendererAxisTick
```

### RendererAxisTicksRequest [#rendereraxisticksrequest]

Request for renderer-derived ticks on one prepared pane axis.

```ts
RendererAxisTicksRequest
```

### RendererAxisTicksResult [#rendereraxisticksresult]

Active tick geometry or an inactive result when the pane or axis is unavailable.

```ts
RendererAxisTicksResult
```

### RendererFrameResult [#rendererframeresult]

Outcome and optional diagnostic statistics for one rendered frame.

```ts
RendererFrameResult
```

### RendererInput [#rendererinput]

Complete normalized snapshot transferred to a renderer bridge.

```ts
RendererInput
```

### RendererNavigatePickRequest [#renderernavigatepickrequest]

Keyboard navigation request relative to an optional current picked item.

```ts
RendererNavigatePickRequest
```

### RendererPickItem [#rendererpickitem]

One picked series datum or interpolated mark geometry.

```ts
RendererPickItem
```

### RendererPickResult [#rendererpickresult]

Shared-x or nearest-mark picking result returned by the renderer.

```ts
RendererPickResult
```

### RendererPlotRect [#rendererplotrect]

Measured plot rectangle for one pane in CSS-pixel coordinates.

```ts
RendererPlotRect
```

### ResidentNumericFieldInput [#residentnumericfieldinput]

Metadata-only reference to a column owned by a renderer data source.

```ts
ResidentNumericFieldInput
```

### SelectionInterval [#selectioninterval]

Durable interval selection expressed in one axis's data coordinates.

```ts
SelectionInterval
```

### SelectionState [#selectionstate]

Selected series and axis intervals owned by the selection feature.

```ts
SelectionState
```

### SeriesDefinitionInput [#seriesdefinitioninput]

Discriminated union of every supported series definition.

```ts
SeriesDefinitionInput<Field, Id>
```

### SeriesId [#seriesid]

Branded identifier for a chart series.

```ts
SeriesId
```

### SeriesIdOf [#seriesidof]

Infers series identifiers declared by a chart definition.

```ts
SeriesIdOf<Definition>
```

### SourceFields [#sourcefields]

Named numeric, temporal, or categorical accessors over an application row.

```ts
Readonly<Record<string, (row: Row, index: number) => SourceValue>>
```

### SourceInspection [#sourceinspection]

Original observations stay outside the renderer; aggregates are read only on demand.

```ts
SourceInspection<Row>
```

### SourceObservation [#sourceobservation]

An original application row with its source index and stable application key.

```ts
SourceObservation<Row>
```

### SourceValue [#sourcevalue]

Values accepted by row source accessors; nullish values represent gaps.

```ts
SourceValue
```

### SourceValues [#sourcevalues]

Inferred field types used by a source-specific chart definition.

```ts
SourceValues<Fields>
```

### TouchNavigationMode [#touchnavigationmode]

Enable touch gestures, disable them, or reserve one-finger movement for page scrolling.

```ts
TouchNavigationMode
```

### UseKvickChartOptions [#usekvickchartoptions]

Creation options for the React lifecycle.

Provide external atoms when application state is authoritative. Passing a null
renderer deliberately disables drawing while preserving the core runtime.

```ts
UseKvickChartOptions<Row, Features, Definition>
```

### WasmStreamDataset [#wasmstreamdataset]

Loaded source with native column handles and its renderer. Call dispose when the source is no longer needed, including when no chart is mounted.

```ts
WasmStreamDataset
```

### XAxisId [#xaxisid]

Branded identifier for a horizontal axis.

```ts
XAxisId
```

### XAxisIdOf [#xaxisidof]

Infers horizontal-axis identifiers declared by a chart definition.

```ts
XAxisIdOf<Definition>
```

### XFieldKey [#xfieldkey]

Numeric or temporal positional fields.

```ts
XFieldKey<Row>
```

### YAxisId [#yaxisid]

Branded identifier for a vertical axis.

```ts
YAxisId
```

### YAxisIdOf [#yaxisidof]

Infers vertical-axis identifiers declared by a chart definition.

```ts
YAxisIdOf<Definition>
```
