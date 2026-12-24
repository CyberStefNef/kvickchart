# Chart events

Every event the chart core emits.

Package version: 0.5.0
Page: https://cyberstefnef.github.io/kvickchart/docs/api/events
Markdown: https://cyberstefnef.github.io/kvickchart/docs/api/events.md



{/* GENERATED FILE — run `npm run generate:site`; do not edit. */}

Every event the chart core emits. Generated from the `ChartEvent` union — 10 members.

## `commandBlocked` [#commandblocked]

```ts
&#123;
      readonly type: "commandBlocked";
      readonly command: string;
      readonly reason: "featureNotRegistered";
      readonly source: ChangeSource;
    &#125;
```

## `commandFailed` [#commandfailed]

```ts
&#123;
      readonly type: "commandFailed";
      readonly command: string;
      readonly error: ChartValidationError;
      readonly source: ChangeSource;
    &#125;
```

## `dataChanged` [#datachanged]

```ts
&#123;
      readonly type: "dataChanged";
      readonly source: ChangeSource;
    &#125;
```

## `definitionChangeBlocked` [#definitionchangeblocked]

```ts
&#123;
      readonly type: "definitionChangeBlocked";
      readonly command: string;
      readonly reason: "readonlyDefinition";
      readonly source: ChangeSource;
    &#125;
```

## `definitionChanged` [#definitionchanged]

```ts
&#123;
      readonly type: "definitionChanged";
      readonly added?: DefinitionChangeSet;
      readonly removed?: DefinitionChangeSet;
      readonly changed?: DefinitionChangeSet;
      readonly source: ChangeSource;
    &#125;
```

## `resolvedLayoutChanged` [#resolvedlayoutchanged]

```ts
&#123;
      readonly type: "resolvedLayoutChanged";
      readonly changed: ResolvedLayoutChangeSet;
      readonly diagnostics: readonly ResolvedLayoutDiagnostic[];
      readonly source: ChangeSource;
    &#125;
```

## `resolvedStateChanged` [#resolvedstatechanged]

```ts
&#123;
      readonly type: "resolvedStateChanged";
      readonly changed: ResolvedStateChangeSet;
      readonly source: ChangeSource;
    &#125;
```

## `stateChangeBlocked` [#statechangeblocked]

```ts
&#123;
      readonly type: "stateChangeBlocked";
      readonly slice: string;
      readonly reason:
        | "featureNotRegistered"
        | "readonlyAtom"
        | "externalAtomOwned";
      readonly source: ChangeSource;
    &#125;
```

## `stateChanged` [#statechanged]

```ts
&#123;
      readonly type: "stateChanged";
      readonly slice: string;
      readonly changed: readonly string[];
      readonly owner: "internal" | "external";
      readonly source: ChangeSource;
    &#125;
```

## `stateReconciled` [#statereconciled]

```ts
&#123;
      readonly type: "stateReconciled";
      readonly reason: "definitionChanged";
      readonly added?: StateReconciliationChanges;
      readonly removed?: StateReconciliationChanges;
      readonly preserved?: StateReconciliationChanges;
      readonly nextState: Record<string, unknown>;
      readonly source: ChangeSource;
    &#125;
```
