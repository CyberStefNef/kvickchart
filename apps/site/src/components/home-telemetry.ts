/** Simulated battery telemetry with related current, temperature, and voltage channels. */

/** 20 Hz: fast enough that the opening window is already denser than the pixels under it. */
export const SAMPLE_RATE_HZ = 20;
export const STEP_MS = 1000 / SAMPLE_RATE_HZ;
export const SAMPLES = 4_000_000;
export const START = Date.UTC(2026, 0, 6, 6, 0, 0);
export const RUN_SECONDS = (SAMPLES * STEP_MS) / 1000;
/** The still integrates one step per second instead of twenty. Everything slower
 *  than a second survives, which at whole-run zoom is everything visible. */
export const POSTER_STRIDE = 20;

/** One discharge-then-charge cycle, so the run holds several complete ones. */
const CYCLE_SECONDS = 10_800;
const CAPACITY_AH = 700;

export type TelemetryChannelId = "moduleA" | "moduleB" | "moduleC" | "current" | "voltage";
export type TelemetryPaneId = "thermal" | "current" | "voltage";

export type TelemetryChannel = {
  readonly id: TelemetryChannelId;
  readonly label: string;
  readonly pane: TelemetryPaneId;
  readonly color: string;
};

/**
 * Hues are the first slots of the validated categorical order. The three module
 * traces share a pane and so are held to the all-pairs separation gate; the two
 * single-trace panes take the next slots in order rather than reusing one.
 */
export const CHANNELS: readonly TelemetryChannel[] = [
  { id: "moduleA", label: "Module A", pane: "thermal", color: "#3987e5" },
  { id: "moduleB", label: "Module B", pane: "thermal", color: "#d95926" },
  { id: "moduleC", label: "Module C", pane: "thermal", color: "#199e70" },
  { id: "current", label: "Pack current", pane: "current", color: "#c98500" },
  { id: "voltage", label: "Pack voltage", pane: "voltage", color: "#d55181" },
];

export const RESIDENT_POINTS = CHANNELS.length * SAMPLES;

export type TelemetryPane = {
  readonly id: TelemetryPaneId;
  readonly label: string;
  readonly unit: string;
  readonly axisLabel: string;
  /** Fixed so the visible window is never squashed by the rest of the run's extent. */
  readonly domain: readonly [number, number];
  readonly tickCount: number;
};

export const PANES: readonly TelemetryPane[] = [
  { id: "thermal", label: "Cell temperature", unit: "°C", axisLabel: "Temperature", domain: [20, 56], tickCount: 4 },
  { id: "current", label: "Pack current", unit: "A", axisLabel: "Current", domain: [-160, 320], tickCount: 4 },
  { id: "voltage", label: "Pack voltage", unit: "V", axisLabel: "Voltage", domain: [640, 740], tickCount: 3 },
];

export type TelemetryColumns = Readonly<Record<TelemetryChannelId, Float32Array>>;

/** Integer hash in [-1, 1]. No trigonometry, so the octaves below stay cheap. */
function hash(n: number): number {
  let x = Math.imul(n ^ 0x27d4eb2d, 0x165667b1);
  x ^= x >>> 15;
  x = Math.imul(x, 0x2545f491);
  return (x >>> 0) / 2_147_483_647.5 - 1;
}

/** Smoothstep-interpolated lattice noise: continuous, and continuous in slope. */
function valueNoise(x: number): number {
  const cell = Math.floor(x);
  const fraction = x - cell;
  const weight = fraction * fraction * (3 - 2 * fraction);
  return hash(cell) * (1 - weight) + hash(cell + 1) * weight;
}

/** Summed octaves. Structure at several scales is what makes zooming worth doing. */
function fbm(x: number, octaves: number): number {
  let sum = 0;
  let amplitude = 1;
  let frequency = 1;
  let total = 0;
  for (let octave = 0; octave < octaves; octave += 1) {
    sum += valueNoise(x * frequency) * amplitude;
    total += amplitude;
    amplitude *= 0.5;
    frequency *= 2.13;
  }
  return sum / total;
}

/** Heat per second at a given current: a conduction term plus the I²R term. */
function heatRate(amps: number): number {
  const magnitude = amps < 0 ? -amps : amps;
  return 3.73e-4 * magnitude + 1.07e-6 * amps * amps;
}

/**
 * Fills every channel in one pass over `count` samples of the run.
 *
 * `stride` integrates in coarser steps and emits one sample per step, which is
 * how the server-rendered still covers the whole run for a fraction of the work:
 * the thermal and coulomb time constants are minutes, so a one-second step keeps
 * the shape the renderer will draw over it.
 *
 * `offsetSeconds` starts the run further into the noise field. Every run begins
 * from a cold pack, so appended runs stack up as a longer campaign of distinct
 * sessions rather than the same one repeated.
 */
export function buildTelemetry(count: number, stride = 1, offsetSeconds = 0): TelemetryColumns {
  const length = Math.ceil(count / stride);
  const moduleA = new Float32Array(length);
  const moduleB = new Float32Array(length);
  const moduleC = new Float32Array(length);
  const current = new Float32Array(length);
  const voltage = new Float32Array(length);

  const dt = stride / SAMPLE_RATE_HZ;
  const socStep = (dt / 3600 / CAPACITY_AH) * 100;
  let temperatureA = 23.4;
  let temperatureB = 24.8;
  let temperatureC = 22.6;
  let stateOfCharge = 96;

  for (let i = 0; i < length; i += 1) {
    // The offset moves the noise field, so an appended run is a different run
    // rather than a repeat of the first one.
    const t = offsetSeconds + i * dt;
    const cycle = t % CYCLE_SECONDS;
    const position = cycle / CYCLE_SECONDS;
    const ripple = fbm(t * 2.7, 2);

    let amps: number;
    if (position > 0.76) {
      // Constant current into the pack, then a tapering constant-voltage tail.
      const elapsed = cycle - 0.76 * CYCLE_SECONDS;
      const ramp = elapsed < 60 ? elapsed / 60 : 1;
      const progress = (position - 0.76) / 0.24;
      amps = -96 * ramp * (1 - 0.72 * progress * progress) + 4 * ripple;
    } else {
      const demand = fbm(t / 96, 4);
      const gust = fbm(t / 5.5, 3);
      amps = 70 + 210 * demand + 70 * gust + 11 * ripple;
    }
    current[i] = amps;

    const ambient = 21.5 + 1.8 * fbm(t / 2600, 2);
    const heat = heatRate(amps);
    // The coolant loop opens above its setpoint, which is the knee in each trace.
    const coolA = temperatureA > 44 ? 0.00384 : 0.0016;
    const coolB = temperatureB > 46 ? 0.00312 : 0.0013;
    const coolC = temperatureC > 42 ? 0.00456 : 0.0019;
    temperatureA += (heat - (temperatureA - ambient) * coolA) * dt;
    temperatureB += (heat * 1.14 - (temperatureB - ambient - 1.4) * coolB) * dt;
    temperatureC += (heat * 0.92 - (temperatureC - ambient + 0.8) * coolC) * dt;
    // Sensor noise, so a pixel column at rest is a band rather than a hairline.
    moduleA[i] = temperatureA + 0.05 * hash(i * 3);
    moduleB[i] = temperatureB + 0.06 * hash(i * 3 + 1);
    moduleC[i] = temperatureC + 0.04 * hash(i * 3 + 2);

    stateOfCharge -= amps * socStep;
    if (stateOfCharge > 100) stateOfCharge = 100;
    else if (stateOfCharge < 4) stateOfCharge = 4;
    // Open-circuit voltage tracks the coulomb count; the pack sags under load.
    voltage[i] = 640 + 0.9 * stateOfCharge - amps * 0.06 + 0.3 * hash(i * 3 + 7);
  }

  return { moduleA, moduleB, moduleC, current, voltage };
}
