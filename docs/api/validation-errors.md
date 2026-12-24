# Validation errors

Every stable validation error code and its payload.

Package version: 0.5.0
Page: https://cyberstefnef.github.io/kvickchart/docs/api/validation-errors
Markdown: https://cyberstefnef.github.io/kvickchart/docs/api/validation-errors.md



{/* GENERATED FILE — run `npm run generate:site`; do not edit. */}

Every stable validation error code and its payload. Generated from the `ChartValidationError` union — 33 members.

## `area_baseline_length_mismatch` [#area_baseline_length_mismatch]

```ts
&#123;
      readonly code: "area_baseline_length_mismatch";
      readonly seriesId: string;
      readonly yField: string;
      readonly baselineField: string;
      readonly yLength: number;
      readonly baselineLength: number;
    &#125;
```

## `axis_dimension_mismatch` [#axis_dimension_mismatch]

```ts
&#123;
      readonly code: "axis_dimension_mismatch";
      readonly axisId: string;
      readonly expected: AxisDimension;
      readonly actual: AxisDimension;
    &#125;
```

## `axis_not_in_pane` [#axis_not_in_pane]

```ts
&#123;
      readonly code: "axis_not_in_pane";
      readonly axisId: string;
      readonly paneId: string;
      readonly dimension: AxisDimension;
    &#125;
```

## `changed_definition_atom` [#changed_definition_atom]

```ts
&#123; readonly code: "changed_definition_atom"; readonly reason: string &#125;
```

## `changed_feature_set` [#changed_feature_set]

```ts
&#123; readonly code: "changed_feature_set"; readonly reason: string &#125;
```

## `changed_state_ownership` [#changed_state_ownership]

```ts
&#123; readonly code: "changed_state_ownership"; readonly reason: string &#125;
```

## `data_field_missing` [#data_field_missing]

```ts
&#123; readonly code: "data_field_missing"; readonly field: string &#125;
```

## `data_length_mismatch` [#data_length_mismatch]

```ts
&#123;
      readonly code: "data_length_mismatch";
      readonly seriesId: string;
      readonly xField: string;
      readonly yField: string;
      readonly xLength: number;
      readonly yLength: number;
    &#125;
```

## `duplicate_id` [#duplicate_id]

```ts
&#123;
      readonly code: "duplicate_id";
      readonly id: string;
      readonly idType: "axis" | "pane" | "series" | "selection";
    &#125;
```

## `duplicate_state_ownership` [#duplicate_state_ownership]

```ts
&#123;
      readonly code: "duplicate_state_ownership";
      readonly slice: string;
      readonly owners: readonly ("initialState" | "atoms")[];
    &#125;
```

## `external_atom_owned` [#external_atom_owned]

```ts
&#123;
      readonly code: "external_atom_owned";
      readonly slice: string;
      readonly command: string;
    &#125;
```

## `invalid_axis_domain` [#invalid_axis_domain]

```ts
&#123;
      readonly code: "invalid_axis_domain";
      readonly axisId: string;
      readonly reason: string;
    &#125;
```

## `invalid_axis_empty_visibility` [#invalid_axis_empty_visibility]

```ts
&#123;
      readonly code: "invalid_axis_empty_visibility";
      readonly axisId: string;
      readonly value: string;
    &#125;
```

## `invalid_axis_side` [#invalid_axis_side]

```ts
&#123;
      readonly code: "invalid_axis_side";
      readonly axisId: string;
      readonly side: string;
    &#125;
```

## `invalid_axis_type` [#invalid_axis_type]

```ts
&#123;
      readonly code: "invalid_axis_type";
      readonly axisId: string;
      readonly axisType: string;
    &#125;
```

## `invalid_data_value` [#invalid_data_value]

```ts
&#123;
      readonly code: "invalid_data_value";
      readonly field: string;
      readonly index: number;
      readonly reason: string;
    &#125;
```

## `invalid_definition_options` [#invalid_definition_options]

```ts
&#123; readonly code: "invalid_definition_options"; readonly reason: string &#125;
```

## `invalid_range_field` [#invalid_range_field]

```ts
&#123;
      readonly code: "invalid_range_field";
      readonly field: string;
      readonly reason: string;
    &#125;
```

## `missing_axis` [#missing_axis]

```ts
&#123; readonly code: "missing_axis"; readonly axisId: string &#125;
```

## `missing_axis_list` [#missing_axis_list]

```ts
&#123;
      readonly code: "missing_axis_list";
      readonly paneId: string;
      readonly dimension: AxisDimension;
    &#125;
```

## `missing_pane` [#missing_pane]

```ts
&#123; readonly code: "missing_pane"; readonly paneId: string &#125;
```

## `missing_series` [#missing_series]

```ts
&#123; readonly code: "missing_series"; readonly seriesId: string &#125;
```

## `missing_series_accessor` [#missing_series_accessor]

```ts
&#123;
      readonly code: "missing_series_accessor";
      readonly seriesId: string;
      readonly dimension: AxisDimension;
    &#125;
```

## `missing_series_axis` [#missing_series_axis]

```ts
&#123;
      readonly code: "missing_series_axis";
      readonly seriesId: string;
      readonly dimension: AxisDimension;
    &#125;
```

## `missing_state_id` [#missing_state_id]

```ts
&#123;
      readonly code: "missing_state_id";
      readonly slice: string;
      readonly id: string;
    &#125;
```

## `readonly_definition` [#readonly_definition]

```ts
&#123; readonly code: "readonly_definition"; readonly command: string &#125;
```

## `readonly_state_atom` [#readonly_state_atom]

```ts
&#123;
      readonly code: "readonly_state_atom";
      readonly slice: string;
      readonly command: string;
    &#125;
```

## `referenced_axis` [#referenced_axis]

```ts
&#123;
      readonly code: "referenced_axis";
      readonly axisId: string;
      readonly seriesIds: readonly string[];
      readonly paneIds?: readonly string[];
    &#125;
```

## `referenced_pane` [#referenced_pane]

```ts
&#123;
      readonly code: "referenced_pane";
      readonly paneId: string;
      readonly seriesIds: readonly string[];
    &#125;
```

## `unknown_state_id` [#unknown_state_id]

```ts
&#123;
      readonly code: "unknown_state_id";
      readonly slice: string;
      readonly id: string;
    &#125;
```

## `unregistered_state_slice` [#unregistered_state_slice]

```ts
&#123; readonly code: "unregistered_state_slice"; readonly slice: string &#125;
```

## `unsupported_accessor` [#unsupported_accessor]

```ts
&#123;
      readonly code: "unsupported_accessor";
      readonly field: string;
      readonly reason: string;
    &#125;
```

## `unsupported_temporal_value` [#unsupported_temporal_value]

```ts
&#123;
      readonly code: "unsupported_temporal_value";
      readonly field: string;
      readonly reason: string;
    &#125;
```
