import { createAtom } from "@tanstack/store";

import type { ChartFeature, CommandResult, NormalizedFeatureState } from "../src";

export type ThresholdState = {
  readonly threshold: number;
};

export type ThresholdMethods = {
  readonly setThresholdValue: (threshold: number) => Promise<CommandResult>;
};

export type ThresholdResolvedState = {
  readonly thresholdLabel: string;
};

export type ThresholdInternalAtoms = {
  readonly thresholdUpdateCount: number;
};

export type ThresholdCounterMethods = ThresholdMethods & {
  readonly setCountedThresholdValue: (
    threshold: number,
  ) => Promise<CommandResult>;
};

export type ThresholdCounterResolvedState = ThresholdResolvedState & {
  readonly thresholdUpdateCount: number;
};

export const thresholdFeature: ChartFeature<"threshold", ThresholdState> = {
  key: "threshold",
  commands: {
    setThreshold: ({ payload, tx }) => {
      const threshold = Number(
        (payload as { readonly threshold?: unknown }).threshold,
      );
      tx.setFeatureState("threshold", () => ({ threshold }), ["threshold"]);
    },
  },
  getDefaultState: () => ({ threshold: 1 }),
  normalizeState: (_ctx, state) => normalizeThresholdState(state),
};

export const thresholdMethodFeature: ChartFeature<
  "threshold",
  ThresholdState,
  ThresholdMethods
> = {
  key: "threshold",
  commands: thresholdFeature.commands,
  getDefaultState: thresholdFeature.getDefaultState,
  normalizeState: thresholdFeature.normalizeState,
  createChart: ({ chart }) => ({
    setThresholdValue: (threshold) =>
      chart.dispatchCommand("setThreshold", { threshold }, "api"),
  }),
};

export const thresholdResolvedFeature: ChartFeature<
  "threshold",
  ThresholdState,
  ThresholdMethods,
  ThresholdResolvedState
> = {
  ...thresholdMethodFeature,
  createResolvedAtoms: ({ atoms }) => ({
    thresholdLabel: createAtom(() => {
      const state = atoms.threshold?.get();
      return isThresholdState(state)
        ? `threshold:${state.threshold}`
        : "threshold:1";
    }),
  }),
};

export const thresholdCounterFeature: ChartFeature<
  "threshold",
  ThresholdState,
  ThresholdCounterMethods,
  ThresholdCounterResolvedState,
  ThresholdInternalAtoms
> = {
  ...thresholdFeature,
  createAtoms: () => ({
    thresholdUpdateCount: createAtom(0),
  }),
  createResolvedAtoms: ({ atoms, featureAtoms }) => ({
    thresholdLabel: createAtom(() => {
      const state = atoms.threshold?.get();
      return isThresholdState(state)
        ? `threshold:${state.threshold}`
        : "threshold:1";
    }),
    thresholdUpdateCount: createAtom(
      () => featureAtoms.thresholdUpdateCount?.get() ?? 0,
    ),
  }),
  createChart: ({ chart, featureAtoms }) => ({
    setThresholdValue: (threshold) =>
      chart.dispatchCommand("setThreshold", { threshold }, "api"),
    setCountedThresholdValue: (threshold) => {
      featureAtoms.thresholdUpdateCount?.set((count) => count + 1);
      return chart.dispatchCommand("setThreshold", { threshold }, "api");
    },
  }),
};

function normalizeThresholdState(
  state: unknown,
): NormalizedFeatureState<ThresholdState> {
  if (isThresholdState(state)) {
    return { state, errors: [] };
  }
  if (state === undefined) {
    return { state: { threshold: 1 }, errors: [] };
  }
  return {
    state: { threshold: 1 },
    errors: [
      {
        code: "invalid_definition_options",
        reason: "threshold must be finite",
      },
    ],
  };
}

function isThresholdState(value: unknown): value is ThresholdState {
  if (!value || typeof value !== "object" || !("threshold" in value)) {
    return false;
  }
  const threshold = (value as { readonly threshold: unknown }).threshold;
  return typeof threshold === "number" && Number.isFinite(threshold);
}
