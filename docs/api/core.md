# @kvickchart/core

The framework-independent engine: chart definitions, normalized data, feature state, commands, events, and the renderer contract.

Package version: 0.5.0
Page: https://cyberstefnef.github.io/kvickchart/docs/api/core
Markdown: https://cyberstefnef.github.io/kvickchart/docs/api/core.md



{/* GENERATED FILE — run `npm run generate:site`; do not edit. */}

The framework-independent engine: chart definitions, normalized data, feature state, commands, events, and the renderer contract.

Generated from `packages/core/src/index.ts`. 234 of 234 exports carry
source documentation; the rest show their resolved signature only.

## Functions [#functions]

### addAxis [#addaxis]

Returns a definition with an axis appended; call normalization to validate references.

```ts
<Row>(definition: ChartDefinitionInput<Row>, axisId: string, axis: Omit<AxisDefinitionInput, "id">) => ChartDefinitionInput<Row>
```

### addPane [#addpane]

Returns a definition with a pane appended; call normalization to validate its axes.

```ts
<Row>(definition: ChartDefinitionInput<Row>, paneId: string, pane: Omit<PaneDefinitionInput, "id">) => ChartDefinitionInput<Row>
```

### addSeries [#addseries]

Returns a definition with a series appended; call normalization to validate its bindings.

```ts
<Row>(definition: ChartDefinitionInput<Row>, seriesId: string, series: WithoutId<SeriesDefinitionInput<FieldKey<Row>>>) => ChartDefinitionInput<Row>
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

### chartFeatures [#chartfeatures]

Converts a named feature object into a tuple-like array while preserving inference.

```ts
<const Features extends Record<string, AnyChartFeature>>(features: Features) => readonly Features[keyof Features][]
```

### chunkedNumericField [#chunkednumericfield]

Creates a column from independently owned chunks without first concatenating them.

```ts
(chunks: readonly NumericColumnInput[]) => ChunkedNumericFieldInput
```

### colorFromHex [#colorfromhex]

Converts a three- or six-digit CSS hex color into linear RGBA and throws for invalid syntax.

```ts
(value: string, alpha?: number) => Color
```

### colorToHex [#colortohex]

Encodes a linear RGBA tuple as a CSS color; returns it in lowercase six-digit hex, omitting alpha.

```ts
(color: Color) => string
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

### createEditableDefinition [#createeditabledefinition]

Explicitly opts a definition into structural commands with dynamic IDs.

```ts
<const Definition extends ChartDefinitionInput<any>>(definition: Definition) => Atom<ChartDefinitionInput<ChartRowOf<Definition>>>
```

### createKvickChartCore [#createkvickchartcore]

Creates the framework-independent reactive chart core.
Invalid definitions, data, feature registration, or state ownership throw during construction.

```ts
<const Definition extends ChartDefinitionInput<any>, const Features extends readonly AnyChartFeature[] = StockChartFeatures>(options: KvickChartCoreOptions<ChartRowOf<Definition>, Features, Definition>) => KvickChartCoreInstance<ChartRowOf<Definition>, KvickChartFeatureKeys<Features>, KvickChartFeatureStateForDefinition<KvickChartFeatureStateForFeatures<Features>, Definition>, KvickChartFeatureResolvedStateForFeatures<Features>, Definition> & KvickChartFeatureMethodsForFeatures<Features>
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

### formatChartValidationError [#formatchartvalidationerror]

Formats one validation error for diagnostics and development UI.

```ts
(error: ChartValidationError) => string
```

### invertScaleAxisValue [#invertscaleaxisvalue]

Inverse of `scaleAxisValue`.

```ts
(scale: AxisScale | undefined, value: number) => number
```

### isNullableNumericField [#isnullablenumericfield]

Returns whether a value was created by `nullableNumericField`.

```ts
(value: unknown) => value is NullableNumericFieldInput
```

### isRangeField [#israngefield]

Returns whether a value was created by `rangeField`.

```ts
(value: unknown) => value is RangeField
```

### moveSeriesAfter [#moveseriesafter]

Moves a series immediately after another series; missing IDs leave order unchanged.

```ts
<Row>(definition: ChartDefinitionInput<Row>, seriesId: string, afterSeriesId: string) => ChartDefinitionInput<Row>
```

### moveSeriesBefore [#moveseriesbefore]

Moves a series immediately before another series; missing IDs leave order unchanged.

```ts
<Row>(definition: ChartDefinitionInput<Row>, seriesId: string, beforeSeriesId: string) => ChartDefinitionInput<Row>
```

### normalizeChartData [#normalizechartdata]

Validates and normalizes chart data, throwing `ChartValidationException` on failure.

```ts
<Row>(options: &#123; readonly data: ChartData<Row>;
  readonly definition: ChartDefinitionInput<Row>;
  &#125;) => NormalizedChartData
```

### normalizeChartDefinition [#normalizechartdefinition]

Validates, defaults, and indexes a definition, throwing `ChartValidationException` on failure.

```ts
<Row>(definition: ChartDefinitionInput<Row>) => CoreChartModel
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

### reconcileKvickChartState [#reconcilekvickchartstate]

Normalizes feature state without constructing a core and returns all validation errors.

```ts
<Row>(options: ReconcileKvickChartStateOptions<Row>) => ReconcileKvickChartStateResult
```

### removeAxis [#removeaxis]

Returns a definition without the named axis; dangling references are reported on validation.

```ts
<Row>(definition: ChartDefinitionInput<Row>, axisId: string) => ChartDefinitionInput<Row>
```

### removePane [#removepane]

Returns a definition without the named pane; dangling series are reported on validation.

```ts
<Row>(definition: ChartDefinitionInput<Row>, paneId: string) => ChartDefinitionInput<Row>
```

### removeSeries [#removeseries]

Returns a definition without the named series and leaves the input object unchanged.

```ts
<Row>(definition: ChartDefinitionInput<Row>, seriesId: string) => ChartDefinitionInput<Row>
```

### residentNumericField [#residentnumericfield]

Create a column handle; this does not allocate or materialize source values.

```ts
(source: &#123; readonly id: string;
  readonly column: number;
  &#125;, length: number, domain?: readonly [number, number]) => ResidentNumericFieldInput
```

### scaleAxisValue [#scaleaxisvalue]

Maps a data value into the scale's continuous space, matching the native renderer.

```ts
(scale: AxisScale | undefined, value: number) => number
```

### setPaneXAxes [#setpanexaxes]

Replaces the horizontal-axis order for one pane; an unknown pane is left unchanged.

```ts
<Row>(definition: ChartDefinitionInput<Row>, paneId: string, axisIds: readonly string[]) => ChartDefinitionInput<Row>
```

### setPaneYAxes [#setpaneyaxes]

Replaces the vertical-axis order for one pane; an unknown pane is left unchanged.

```ts
<Row>(definition: ChartDefinitionInput<Row>, paneId: string, axisIds: readonly string[]) => ChartDefinitionInput<Row>
```

### setSeriesPane [#setseriespane]

Moves one series to another pane; an unknown series is left unchanged.

```ts
<Row>(definition: ChartDefinitionInput<Row>, seriesId: string, paneId: string) => ChartDefinitionInput<Row>
```

### setSeriesX [#setseriesx]

Rebinds a series's horizontal data field; an unknown series is left unchanged.

```ts
<Row>(definition: ChartDefinitionInput<Row>, seriesId: string, field: FieldKey<Row>) => ChartDefinitionInput<Row>
```

### setSeriesXAxis [#setseriesxaxis]

Rebinds a series's horizontal axis; normalization reports invalid pane membership.

```ts
<Row>(definition: ChartDefinitionInput<Row>, seriesId: string, axisId: string) => ChartDefinitionInput<Row>
```

### setSeriesY [#setseriesy]

Rebinds a series's vertical data field; an unknown series is left unchanged.

```ts
<Row>(definition: ChartDefinitionInput<Row>, seriesId: string, field: FieldKey<Row>) => ChartDefinitionInput<Row>
```

### setSeriesYAxis [#setseriesyaxis]

Rebinds a series's vertical axis; normalization reports invalid pane membership.

```ts
<Row>(definition: ChartDefinitionInput<Row>, seriesId: string, axisId: string) => ChartDefinitionInput<Row>
```

### validateChartData [#validatechartdata]

Returns all data errors without throwing or allocating a renderer revision.

```ts
<Row>(options: &#123; readonly data: ChartData<Row>;
  readonly definition: ChartDefinitionInput<Row>;
  &#125;) => readonly ChartValidationError[]
```

### validateChartDefinition [#validatechartdefinition]

Collects every structural and style error in a chart definition without throwing.

```ts
<Row>(definition: ChartDefinitionInput<Row>) => readonly ChartValidationError[]
```

## Values [#values]

### axisDomainsFeature [#axisdomainsfeature]

Built-in feature that owns data-following and fixed axis domains.

```ts
any
```

### DEFAULT\_SERIES\_PALETTE [#default_series_palette]

Built-in linear RGBA colors used when a series and its theme omit a color.

```ts
any
```

### selectionFeature [#selectionfeature]

Built-in feature that owns series and interval selections.

```ts
any
```

### seriesVisibilityFeature [#seriesvisibilityfeature]

Built-in feature that owns per-series visibility.

```ts
any
```

### stockChartFeatures [#stockchartfeatures]

Default axis-domain, visibility, and selection features used by the core.

```ts
any
```

## Types [#types]

### AddAxisInput [#addaxisinput]

Axis payload used by structural add commands; the ID is supplied separately.

```ts
AddAxisInput
```

### AddPaneInput [#addpaneinput]

Pane payload used by structural add commands; the ID is supplied separately.

```ts
AddPaneInput
```

### AddSelectionIntervalInput [#addselectionintervalinput]

Interval-selection payload with an optional caller-owned selection ID.

```ts
AddSelectionIntervalInput<Definition>
```

### AddSeriesInput [#addseriesinput]

Row-typed series payload used by structural add commands.

```ts
AddSeriesInput<Row>
```

### AppendDataInput [#appenddatainput]

Fields appended together; validation happens after all fields extend.

```ts
Readonly<Partial<Record<FieldKey<Row>, NumericColumnInput
  | TemporalColumnInput
  | CategoryColumnInput>>>
```

### AppendFieldDataInput [#appendfielddatainput]

Numeric or temporal values accepted when appending to a resident field.

```ts
AppendFieldDataInput
```

### AreaSeriesDefinitionInput [#areaseriesdefinitioninput]

Definition for an area between a y channel and a constant or per-row baseline.

```ts
AreaSeriesDefinitionInput<Field, Id>
```

### AreaStackGaps [#areastackgaps]

How a stacked area treats an x value that is absent from one member.

```ts
AreaStackGaps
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

### AxisDimension [#axisdimension]

Cartesian axis dimension used throughout definitions and interaction state.

```ts
AxisDimension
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

### AxisScale [#axisscale]

Resolved scale options of a normalized axis.

```ts
import("/__w/kvickchart/kvickchart/packages/core/src/types").ScaleDefinitionInput & Required<Pick<import("/__w/kvickchart/kvickchart/packages/core/src/types").ScaleDefinitionInput, "type"
  | "clamp"
  | "reverse">> & Pick<import("/__w/kvickchart/kvickchart/packages/core/src/types").ScaleDefinitionInput, "base"
  | "constant">
```

### AxisSide [#axisside]

Placement accepted by either axis dimension.

```ts
AxisSide
```

### AxisSideFor [#axissidefor]

Resolves the valid side union for a particular axis dimension.

```ts
AxisSideFor<Dimension>
```

### AxisSiPrefix [#axissiprefix]

Fixed SI prefix, or an axis-domain-derived prefix when set to `auto`.

```ts
AxisSiPrefix
```

### AxisType [#axistype]

Semantic value kind used to format and scale an axis.

```ts
AxisType
```

### AxisZeroLineStyleInput [#axiszerolinestyleinput]

Stroke controls accepted by an axis zero line.

```ts
AxisZeroLineStyleInput
```

### BarSeriesDefinitionInput [#barseriesdefinitioninput]

Definition for bars extending from a constant baseline.

```ts
BarSeriesDefinitionInput<Field, Id>
```

### BoxPlotSeriesDefinitionInput [#boxplotseriesdefinitioninput]

Precomputed distribution summary. y is the median; whiskers use low/high.

```ts
BoxPlotSeriesDefinitionInput<Field, Id>
```

### Brand [#brand]

Adds a compile-time tag to a value without changing its runtime representation.

```ts
Brand<Value, Tag>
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

### ChangeSource [#changesource]

Origin attached to state transitions and emitted events.

```ts
ChangeSource
```

### ChartData [#chartdata]

Row-oriented objects or column-oriented fields accepted by normalization.

```ts
ChartData<Row>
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

### ChartFeature [#chartfeature]

Extension contract for state, commands, resolved atoms, and chart methods.

```ts
ChartFeature<Key, State, Methods, Resolved, InternalAtoms>
```

### ChartFeatureAtomsContext [#chartfeatureatomscontext]

Core atoms available when a feature creates private writable atoms.

```ts
ChartFeatureAtomsContext
```

### ChartFeatureChartContext [#chartfeaturechartcontext]

Core instance and private atoms available when a feature adds chart methods.

```ts
ChartFeatureChartContext<InternalAtoms>
```

### ChartFeatureContext [#chartfeaturecontext]

Definition model supplied while a feature creates or normalizes state.

```ts
ChartFeatureContext
```

### ChartFeatureResolvedAtomsContext [#chartfeatureresolvedatomscontext]

Core and private atoms available when a feature derives public resolved atoms.

```ts
ChartFeatureResolvedAtomsContext<InternalAtoms>
```

### ChartHoverChangeHandler [#charthoverchangehandler]

Callback invoked when the resolved renderer pick changes.

```ts
ChartHoverChangeHandler
```

### ChartIds [#chartids]

Typed lookup tables that brand the identifiers inferred from a definition.

```ts
ChartIds<Definition>
```

### ChartRowOf [#chartrowof]

Infers the row data type carried by a typed chart definition.

```ts
ChartRowOf<Definition>
```

### ChartThemeInput [#chartthemeinput]

Global palette and mark defaults inherited by series and axes.

```ts
ChartThemeInput
```

### ChartValidationError [#chartvalidationerror]

A stable, discriminated validation failure returned by normalization and commands.

Match on `code` when presenting recovery UI. New codes may be added as the public
definition and runtime surface grows.

```ts
ChartValidationError
```

### ChartValidationException [#chartvalidationexception]

Thrown by APIs whose contract requires a valid chart instead of returning errors.

The complete set of failures is available on `errors`; the message is a
human-readable summary and should not be parsed.

```ts
(errors: readonly ChartValidationError[]) => ChartValidationException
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

### ColumnFieldInput [#columnfieldinput]

Any field representation accepted by column-oriented chart data.

```ts
ColumnFieldInput
```

### CommandBlockedReason [#commandblockedreason]

Stable reason why an imperative command could not mutate chart state.

```ts
CommandBlockedReason
```

### CommandResult [#commandresult]

Result of an imperative chart command.

Check the status before mirroring a change into application state. Blocked
commands do not mutate chart state.

```ts
CommandResult
```

### CoreChartModel [#corechartmodel]

Indexed, normalized definition used internally by the core and renderer bridge.

```ts
CoreChartModel
```

### DataTransformInput [#datatransforminput]

An ordered, renderer-side transformation applied to one series.

Transforms read the normalized `x` and `y` channels produced by the series
accessors. Invalid parameters fail definition validation instead of partially
transforming resident data.

```ts
DataTransformInput
```

### EndpointRangeFieldInput [#endpointrangefieldinput]

Compact range described by inclusive endpoints and a length.

```ts
EndpointRangeFieldInput
```

### ErrorBarSeriesDefinitionInput [#errorbarseriesdefinitioninput]

Vertical uncertainty interval at x; y is the central estimate.

```ts
ErrorBarSeriesDefinitionInput<Field, Id>
```

### FieldKey [#fieldkey]

String-valued field names available on a row data type.

```ts
FieldKey<Row>
```

### FillStyleInput [#fillstyleinput]

Fill color and opacity applied to area and bar interiors.

```ts
FillStyleInput
```

### FinancialSeriesDefinitionInput [#financialseriesdefinitioninput]

Financial observations. x is time/position and y is the close field.

```ts
FinancialSeriesDefinitionInput<Field, Id>
```

### FixedStepRangeFieldInput [#fixedsteprangefieldinput]

Compact range described by a start value, fixed step, and length.

```ts
FixedStepRangeFieldInput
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

### KvickChartAtoms [#kvickchartatoms]

Read-only public atoms for registered feature state slices.

```ts
KvickChartAtoms<Keys, State>
```

### KvickChartAxisValueFormatOptions [#kvickchartaxisvalueformatoptions]

Locale and neighbouring tick context used by the DOM axis formatters.

```ts
KvickChartAxisValueFormatOptions
```

### KvickChartBaseAtoms [#kvickchartbaseatoms]

Writable internal atoms for registered feature state slices.

```ts
KvickChartBaseAtoms<Keys, State>
```

### KvickChartBatchTransaction [#kvickchartbatchtransaction]

Atomic mutation surface exposed inside `chart.batch`.

```ts
KvickChartBatchTransaction<Row, Keys, State, Definition>
```

### KvickChartCoreInstance [#kvickchartcoreinstance]

Typed imperative core instance assembled from the registered feature set.

```ts
KvickChartCoreInstance<Row, Keys, State, Resolved, Definition>
```

### KvickChartCoreOptions [#kvickchartcoreoptions]

Complete options for constructing a core, including exactly one definition source.

```ts
KvickChartCoreOptions<Row, Features, Definition>
```

### KvickChartCoreSetOptions [#kvickchartcoresetoptions]

Runtime option changes accepted by `KvickChartCoreInstance.setOptions`.

```ts
KvickChartCoreSetOptions<Row, Keys, State, Definition>
```

### KvickChartDefinitionOptions [#kvickchartdefinitionoptions]

Selects either a fixed definition or an application-owned definition atom.

```ts
KvickChartDefinitionOptions<Row, Definition>
```

### KvickChartDynamicCommandContext [#kvickchartdynamiccommandcontext]

Command name, payload, source, and transaction supplied to a dynamic handler.

```ts
KvickChartDynamicCommandContext<Row, Keys, State>
```

### KvickChartDynamicCommandHandler [#kvickchartdynamiccommandhandler]

Bivariant handler signature for feature-defined imperative commands.

```ts
(ctx: KvickChartDynamicCommandContext<Row, Keys, State>) => void
```

### KvickChartDynamicCommandMap [#kvickchartdynamiccommandmap]

Dynamic command handlers keyed by the names dispatched at runtime.

```ts
Readonly<Record<string, (ctx: KvickChartDynamicCommandContext<any, Keys, State>) => void>>
```

### KvickChartExternalAtoms [#kvickchartexternalatoms]

Optional application-owned writable atoms supplied for feature state slices.

```ts
Partial<&#123; readonly [Key in Keys]: Atom<State[Key]>; &#125;>
```

### KvickChartFeatureCommands [#kvickchartfeaturecommands]

Command map optionally contributed by one chart feature.

```ts
Readonly<Record<string, (ctx: KvickChartDynamicCommandContext<any, Keys, State>) => void>>
```

### KvickChartFeatureInternalAtoms [#kvickchartfeatureinternalatoms]

Private writable atoms returned by a custom feature's `createAtoms` hook.

```ts
KvickChartFeatureInternalAtoms<State>
```

### KvickChartFeatureKey [#kvickchartfeaturekey]

Key used to register and address a chart feature's state slice.

```ts
string
```

### KvickChartFeatureKeys [#kvickchartfeaturekeys]

Union of registered feature keys, defaulting to the three stock features.

```ts
KvickChartFeatureKeys<Features>
```

### KvickChartFeatureMethodsForFeatures [#kvickchartfeaturemethodsforfeatures]

Infers the methods contributed to a chart instance by a feature tuple.

```ts
KvickChartFeatureMethodsForFeatures<Features>
```

### KvickChartFeatureResolvedAtoms [#kvickchartfeatureresolvedatoms]

Read-only resolved atoms contributed by a custom feature.

```ts
KvickChartFeatureResolvedAtoms<State>
```

### KvickChartFeatureResolvedStateForFeatures [#kvickchartfeatureresolvedstateforfeatures]

Infers the resolved-state fields contributed by a feature tuple.

```ts
KvickChartFeatureResolvedStateForFeatures<Features>
```

### KvickChartFeatureState [#kvickchartfeaturestate]

State record for built-in feature keys.

```ts
KvickChartFeatureState<Keys>
```

### KvickChartFeatureStateForDefinition [#kvickchartfeaturestatefordefinition]

Narrows feature state IDs to the literal IDs in a chart definition.

```ts
KvickChartFeatureStateForDefinition<State, Definition>
```

### KvickChartFeatureStateForFeatures [#kvickchartfeaturestateforfeatures]

Infers the combined state record contributed by a feature tuple.

```ts
KvickChartFeatureStateForFeatures<Features>
```

### KvickChartResolvedAtoms [#kvickchartresolvedatoms]

Read-only atoms for every field of the stock resolved state.

```ts
KvickChartResolvedAtoms
```

### KvickChartResolvedAtomsForDefinition [#kvickchartresolvedatomsfordefinition]

Resolved atoms narrowed to the literal IDs in a definition.

```ts
KvickChartResolvedAtomsForDefinition<Definition>
```

### KvickChartResolvedAtomsForFeatures [#kvickchartresolvedatomsforfeatures]

Stock resolved atoms combined with those contributed by a feature tuple.

```ts
KvickChartResolvedAtomsForFeatures<Features>
```

### KvickChartResolvedState [#kvickchartresolvedstate]

Renderer-ready domains, hover, layout, styles, and runtime status.

```ts
KvickChartResolvedState
```

### KvickChartResolvedStateForDefinition [#kvickchartresolvedstatefordefinition]

Resolved chart state narrowed to the literal IDs in a definition.

```ts
KvickChartResolvedStateForDefinition<Definition>
```

### KvickChartRuntimeStatus [#kvickchartruntimestatus]

Lifecycle state consumed by status UI; failures retain their original cause.

```ts
KvickChartRuntimeStatus
```

### KvickChartState [#kvickchartstate]

Built-in serializable chart state shared by framework adapters.

```ts
KvickChartState
```

### KvickChartStatusUpdate [#kvickchartstatusupdate]

Direct or functional update accepted by the core runtime-status atom.

```ts
KvickChartStatusUpdate
```

### KvickRendererBridge [#kvickrendererbridge]

Framework-independent lifecycle, rendering, interaction, and teardown contract.

```ts
KvickRendererBridge
```

### LineCurve [#linecurve]

Path interpolation supported by line and area strokes.

```ts
LineCurve
```

### LineJoin [#linejoin]

Geometry used where two connected stroke segments meet.

```ts
LineJoin
```

### LineSeriesDefinitionInput [#lineseriesdefinitioninput]

Definition for a connected line series.

```ts
LineSeriesDefinitionInput<Field, Id>
```

### MarkerStyleInput [#markerstyleinput]

Shape and paint controls for line markers and scatter points.

```ts
MarkerStyleInput
```

### NormalizedAxisDefinition [#normalizedaxisdefinition]

Axis definition with defaults resolved for renderer consumption.

```ts
NormalizedAxisDefinition<Dimension, Id>
```

### NormalizedChartData [#normalizedchartdata]

Validated, indexed chart data with field usage and revision metadata.

```ts
NormalizedChartData
```

### NormalizedChartDefinition [#normalizedchartdefinition]

Definition shape after validation and default normalization.

```ts
NormalizedChartDefinition
```

### NormalizedDataField [#normalizeddatafield]

Normalized field representation understood by renderer bridges.

```ts
NormalizedDataField
```

### NormalizedFeatureState [#normalizedfeaturestate]

A feature's normalized state paired with recoverable validation errors.

```ts
NormalizedFeatureState<State>
```

### NormalizedNullableNumericChunk [#normalizednullablenumericchunk]

Validated packed nullable chunk retained until a renderer consumes it.

```ts
NormalizedNullableNumericChunk
```

### NormalizedNullableNumericField [#normalizednullablenumericfield]

Packed nullable numeric field with a lazy dense compatibility view.

```ts
NormalizedNullableNumericField
```

### NormalizedNumericField [#normalizednumericfield]

JavaScript-owned numeric chunks and revision metadata for incremental renderer updates.

```ts
NormalizedNumericField
```

### NormalizedRangeField [#normalizedrangefield]

Resident compact range plus revision metadata used for incremental updates.

```ts
NormalizedRangeField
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

### NumericColumnInput [#numericcolumninput]

Numeric column formats accepted without row-object conversion.

```ts
NumericColumnInput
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

### PolarBarSeriesDefinitionInput [#polarbarseriesdefinitioninput]

Polar bars: x is a continuous direction, y is the radial endpoint.

```ts
PolarBarSeriesDefinitionInput<Field, Id>
```

### PolarSectorAnnotation [#polarsectorannotation]

Filled angular interval, in the owning polar series angle units and radial data units.
Equal start/end angles draw a radial reference stroke. Angles may cross zero.

```ts
PolarSectorAnnotation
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

### RangeEndpoint [#rangeendpoint]

Numeric or temporal endpoint accepted by a generated range.

```ts
RangeEndpoint
```

### RangeField [#rangefield-1]

Branded compact range returned by `rangeField`.

```ts
RangeField
```

### RangeFieldInput [#rangefieldinput]

Either supported compact range description.

```ts
RangeFieldInput
```

### ReconcileKvickChartStateOptions [#reconcilekvickchartstateoptions]

Inputs for validating and normalizing feature state against a definition.

```ts
ReconcileKvickChartStateOptions<Row>
```

### ReconcileKvickChartStateResult [#reconcilekvickchartstateresult]

Reconciled feature state and every validation error encountered.

```ts
ReconcileKvickChartStateResult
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

### RendererBridgeError [#rendererbridgeerror]

Stable renderer failure shape suitable for fallback UI and diagnostics.

```ts
RendererBridgeError
```

### RendererBridgeResult [#rendererbridgeresult]

Non-throwing success or failure envelope used by renderer operations.

```ts
RendererBridgeResult<T>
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

### RendererPickRequest [#rendererpickrequest]

Pointer-picking request in CSS-pixel coordinates.

```ts
RendererPickRequest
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

### RendererRevealOptions [#rendererrevealoptions]

Reveal data in Cartesian panes using the renderer's resident GPU raster.

```ts
RendererRevealOptions
```

### RendererSeriesEmphasis [#rendererseriesemphasis]

Transient focus styling that dims every series except an optional target.

```ts
RendererSeriesEmphasis
```

### RendererSeriesStyle [#rendererseriesstyle]

Runtime-overridable paint properties for one series.

```ts
RendererSeriesStyle
```

### RendererSeriesStyleOverrides [#rendererseriesstyleoverrides]

Runtime series-style overrides keyed by series identifier.

```ts
Readonly<Record<string, RendererSeriesStyle>>
```

### RendererSeriesStyleUpdate [#rendererseriesstyleupdate]

Incremental runtime style update sent to a renderer.

```ts
RendererSeriesStyleUpdate
```

### RendererSurface [#renderersurface]

Canvas and measured pixel geometry supplied when initializing or resizing a renderer.

```ts
RendererSurface
```

### ReplaceFieldDataInput [#replacefielddatainput]

Complete replacement accepted for one resident data field.

```ts
ColumnFieldInput
```

### ResidentNumericFieldInput [#residentnumericfieldinput]

Metadata-only reference to a column owned by a renderer data source.

```ts
ResidentNumericFieldInput
```

### ResolvedAxisDomain [#resolvedaxisdomain]

Concrete renderer domain plus provenance describing how it was resolved.

```ts
ResolvedAxisDomain
```

### ResolvedLayoutDiagnostic [#resolvedlayoutdiagnostic]

Layout warning or error derived while reconciling measured pane rectangles.

```ts
ResolvedLayoutDiagnostic
```

### ResolvedSeriesStyle [#resolvedseriesstyle]

Resolved series style plus its user-facing label.

```ts
ResolvedSeriesStyle
```

### ResolvedSeriesStyles [#resolvedseriesstyles]

Resolved styles keyed by series identifier.

```ts
Readonly<Record<string, ResolvedSeriesStyle>>
```

### ScaleDefinitionInput [#scaledefinitioninput]

Optional scale behavior for an axis definition.

```ts
ScaleDefinitionInput
```

### ScaleType [#scaletype]

Scale algorithms implemented by the native renderer.

```ts
ScaleType
```

### ScatterSeriesDefinitionInput [#scatterseriesdefinitioninput]

Definition for an unconnected scatter series.

```ts
ScatterSeriesDefinitionInput<Field, Id>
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

### SeriesStyle [#seriesstyle]

Fully resolved runtime style for one series.

```ts
SeriesStyle
```

### SeriesStylePatch [#seriesstylepatch]

Runtime series-style change; `null` restores the definition color.

```ts
SeriesStylePatch
```

### SeriesType [#seriestype]

Mark kinds supported by the chart definition.

```ts
SeriesType
```

### SeriesVisibilityState [#seriesvisibilitystate]

Visibility flags keyed by series identifier.

```ts
Readonly<Record<string, boolean>>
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

### StrokeDash [#strokedash]

Named, renderer-owned stroke patterns whose lengths scale with stroke width.

```ts
StrokeDash
```

### StrokeStyleInput [#strokestyleinput]

Stroke paint and geometry. Connected strokes use miter joins by default.

```ts
StrokeStyleInput
```

### TemporalColumnInput [#temporalcolumninput]

Temporal instant column accepted for time axes.

```ts
TemporalColumnInput
```

### TemporalEndpoint [#temporalendpoint]

Temporal value accepted at either end of a generated range.

```ts
TemporalEndpoint
```

### TemporalInstantLike [#temporalinstantlike]

Minimal Temporal-compatible instant shape accepted by time fields.

```ts
TemporalInstantLike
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

### XAxisSide [#xaxisside]

Supported placement for a horizontal axis.

```ts
XAxisSide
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

### YAxisSide [#yaxisside]

Supported placement for a vertical axis.

```ts
YAxisSide
```
