# Data transforms

Every transform discriminant and its input shape.

Package version: 0.5.0
Page: https://cyberstefnef.github.io/kvickchart/docs/api/transforms
Markdown: https://cyberstefnef.github.io/kvickchart/docs/api/transforms.md



{/* GENERATED FILE — run `npm run generate:site`; do not edit. */}

Every transform discriminant and its input shape. Generated from the `DataTransformInput` union — 6 members.

## `aggregate` [#aggregate]

```ts
&#123;
      readonly type: "aggregate";
      readonly groupBy: "x" | "y";
      readonly operation: "count" | "sum" | "mean" | "min" | "max";
    &#125;
```

## `bin` [#bin]

```ts
&#123;
      readonly type: "bin";
      readonly field: "x" | "y";
      readonly step?: number;
      readonly maxBins?: number;
    &#125;
```

## `calculate` [#calculate]

```ts
&#123;
      readonly type: "calculate";
      readonly field: "x" | "y";
      readonly operation:
        | "add"
        | "subtract"
        | "multiply"
        | "divide"
        | "pow"
        | "log"
        | "abs";
      readonly value?: number;
    &#125;
```

## `filter` [#filter]

```ts
&#123;
      readonly type: "filter";
      readonly field: "x" | "y";
      readonly operator: "eq" | "neq" | "lt" | "lte" | "gt" | "gte" | "between";
      readonly value: number;
      readonly max?: number;
    &#125;
```

## `histogram` [#histogram]

```ts
&#123;
      readonly type: "histogram";
      readonly field: "x" | "y";
      readonly bins?: number;
    &#125;
```

## `window` [#window]

```ts
&#123;
      readonly type: "window";
      readonly field: "x" | "y";
      readonly operation: "mean" | "sum" | "min" | "max";
      readonly size: number;
    &#125;
```
