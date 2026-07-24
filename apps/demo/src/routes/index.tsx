import { createFileRoute } from "@tanstack/react-router";
import { createAtom } from "@tanstack/store";
import {
  DndContext,
  DragOverlay,
  PointerSensor,
  pointerWithin,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type DragCancelEvent,
  type DragEndEvent,
  type DragOverEvent,
  type DragStartEvent,
  type UniqueIdentifier,
} from "@dnd-kit/core";
import {
  Activity,
  BarChart3,
  Database,
  Eye,
  EyeOff,
  Gauge,
  GripVertical,
  Layers,
  LineChart,
  Plus,
  RotateCcw,
  Scissors,
  SlidersHorizontal,
  Trash2,
} from "lucide-react";
import {
  Fragment,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";

import {
  Chart,
  colorFromHex,
  colorToHex,
  defineChart,
  rangeField,
  useKvickChart,
  useChartData,
  useChartInspection,
  useChartInteraction,
  type AxisDomainState,
  type AxisEmptyVisibility,
  type KvickChartReactInstance,
  type ChartDefinitionInput,
  type ColumnData,
  type CommandResult,
  type RendererFrameResult,
  type RendererInput,
  type RendererPickItem,
  type RendererPlotRect,
} from "@kvickchart/react";

import { Badge } from "../components/ui/badge";
import { Button } from "../components/ui/button";
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "../components/ui/card";
import { Input } from "../components/ui/input";
import { Label } from "../components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "../components/ui/select";
import { Tabs, TabsList, TabsTrigger } from "../components/ui/tabs";
import { cn } from "../lib/utils";

type DemoRow = {
  timeTemperature1: number;
  timeTemperature2: number;
  timePressure: number;
  timePower: number;
  temperature1: number;
  temperature2: number;
  pressure: number;
  power: number;
};

type DemoDataShape = {
  readonly temperature1Length: number;
  readonly temperature2Length: number;
  readonly pressureLength: number;
  readonly powerLength: number;
  readonly revision: number;
};

type DemoPanel = "state" | "layout" | "data";
type HoverGuide = "cross" | "vertical" | "horizontal" | "point" | "none";
type HoverMode = "x" | "nearest";
type HoverScope = "pane" | "axis";
type DemoPaneSourceId = "temperature1" | "temperature2" | "pressure" | "power";
type DemoField = Extract<keyof DemoRow, string>;

type DemoPaneStyle = {
  readonly title?: string;
  readonly leftLabel?: string;
  readonly rightLabel?: string;
  readonly xLabel?: string;
  readonly height?: number;
};

type DemoPaneView = {
  readonly id: string;
  readonly xAxisIds: readonly string[];
  readonly yAxisIds: readonly string[];
  readonly yAxisLabels: readonly DemoAxisLabelView[];
  readonly title: string;
  readonly leftLabel: string;
  readonly rightLabel: string;
  readonly xLabel: string;
  readonly height: number;
  readonly removable: boolean;
};

type DemoAxisLabelView = {
  readonly axisId: string;
  readonly color: string | undefined;
  readonly side: "left" | "right";
  readonly text: string;
};

type DemoPaneDragSnapshot = {
  readonly id: string;
  readonly title: string;
  readonly imageUrl?: string;
  readonly width: number;
  readonly height: number;
};

type DemoAxisView = {
  readonly id: string;
  readonly dimension: "x" | "y";
  readonly type: "number" | "time";
  readonly label?: string;
  readonly unit?: string;
  readonly side: "top" | "bottom" | "left" | "right";
  readonly emptyVisibility?: AxisEmptyVisibility;
};

const INITIAL_SAMPLE_COUNT = 240;
const APPEND_SAMPLE_COUNT = 24;
const START_TIME_MS = Date.UTC(2026, 0, 1, 0, 0);
const STEP_TIME_MS = 60_000;

const DEMO_PANE_SOURCES: Record<
  DemoPaneSourceId,
  {
    readonly label: string;
    readonly x: DemoField;
    readonly y: DemoField;
    readonly axisLabel: string;
    readonly unit: string;
    readonly side: "left" | "right";
    readonly color: readonly [number, number, number, number];
    readonly cssColor: string;
  }
> = {
  temperature1: {
    label: "temperature1",
    x: "timeTemperature1",
    y: "temperature1",
    axisLabel: "Temperature 1",
    unit: "deg C",
    side: "left",
    color: [0.23, 0.51, 0.96, 1],
    cssColor: "#3b82f6",
  },
  temperature2: {
    label: "temperature2",
    x: "timeTemperature2",
    y: "temperature2",
    axisLabel: "Temperature 2",
    unit: "deg C",
    side: "left",
    color: [0.98, 0.44, 0.52, 1],
    cssColor: "#fb7185",
  },
  pressure: {
    label: "pressure",
    x: "timePressure",
    y: "pressure",
    axisLabel: "Pressure",
    unit: "bar",
    side: "right",
    color: [0.2, 0.83, 0.6, 1],
    cssColor: "#34d399",
  },
  power: {
    label: "power",
    x: "timePower",
    y: "power",
    axisLabel: "Power",
    unit: "kW",
    side: "right",
    color: [0.98, 0.75, 0.14, 1],
    cssColor: "#fbbf24",
  },
};

const BASE_SERIES_IDS = new Set(["temperature1", "temperature2", "pressure", "power"]);
const BASE_AXIS_IDS = new Set(["timeAxis", "temperatureAxis", "pressureAxis", "powerAxis"]);
const AXIS_TEXT_COLORS: Record<string, string> = {
  diagnosticPowerAxis: "#7c3aed",
  powerAxis: "#d97706",
  pressureAxis: "#059669",
  temperatureAxis: "#475569",
};
const DEMO_AXIS_TICK_LANE_SIZE = 36;
const DEMO_AXIS_LABEL_LANE_SIZE = 20;

const chartDef = defineChart<DemoRow>()({
  axes: [
    { id: "timeAxis", dimension: "x", type: "time", label: "Time" },
    { id: "temperatureAxis", dimension: "y", label: "Temperature", unit: "deg C" },
    { id: "pressureAxis", dimension: "y", label: "Pressure", unit: "bar", side: "right" },
    {
      id: "powerAxis",
      dimension: "y",
      label: "Power",
      unit: "kW",
      side: "right",
      emptyVisibility: "hide",
    },
  ],
  panes: [
    {
      id: "main",
      xAxes: ["timeAxis"],
      yAxes: ["temperatureAxis", "pressureAxis", "powerAxis"],
    },
  ],
  series: [
    {
      id: "temperature1",
      type: "line",
      x: "timeTemperature1",
      xAxis: "timeAxis",
      y: "temperature1",
      yAxis: "temperatureAxis",
      pane: "main",
      label: "temperature1",
      color: [0.23, 0.51, 0.96, 1],
    },
    {
      id: "temperature2",
      type: "line",
      x: "timeTemperature2",
      xAxis: "timeAxis",
      y: "temperature2",
      yAxis: "temperatureAxis",
      pane: "main",
      label: "temperature2",
      color: [0.98, 0.44, 0.52, 1],
    },
    {
      id: "pressure",
      type: "line",
      x: "timePressure",
      xAxis: "timeAxis",
      y: "pressure",
      yAxis: "pressureAxis",
      pane: "main",
      label: "pressure",
      color: [0.2, 0.83, 0.6, 1],
    },
    {
      id: "power",
      type: "line",
      x: "timePower",
      xAxis: "timeAxis",
      y: "power",
      yAxis: "powerAxis",
      pane: "main",
      label: "power",
      color: [0.98, 0.75, 0.14, 1],
    },
  ],
});

export const Route = createFileRoute("/")({
  component: Demo,
});

function Demo() {
  const [activePanel, setActivePanel] = useState<DemoPanel>("state");
  const [selectedAxis, setSelectedAxis] = useState("timeAxis");
  const [zoomScale, setZoomScale] = useState(0.65);
  const [panPercent, setPanPercent] = useState(10);
  const [targetSampleCount, setTargetSampleCount] = useState(INITIAL_SAMPLE_COUNT);
  const [hoverGuide, setHoverGuide] = useState<HoverGuide>("vertical");
  const [hoverMode, setHoverModeState] = useState<HoverMode>("x");
  const [hoverScope, setHoverScope] = useState<HoverScope>("pane");
  const [hoverTolerancePx, setHoverTolerancePx] = useState(32);
  const [lastCommand, setLastCommand] = useState("Ready");
  const [renderedPointCount, setRenderedPointCount] = useState<number | undefined>(undefined);
  const [paneOrder, setPaneOrder] = useState<readonly string[]>(["main"]);
  const [paneStyles, setPaneStyles] = useState<Record<string, DemoPaneStyle>>({
    main: {
      title: "Main workspace",
      leftLabel: "Temperature",
      rightLabel: "Pressure / Power",
      xLabel: "Time",
      height: 420,
    },
  });
  const [newPaneSource, setNewPaneSource] = useState<DemoPaneSourceId>("power");
  const [draggedPaneId, setDraggedPaneId] = useState<string | undefined>(undefined);
  const [activeDropIndex, setActiveDropIndex] = useState<number | undefined>(undefined);
  const [dragSnapshot, setDragSnapshot] = useState<DemoPaneDragSnapshot | undefined>(undefined);
  const chartRootRef = useRef<HTMLDivElement | null>(null);
  const nextPaneNumberRef = useRef(1);
  const paneDragSensors = useSensors(
    useSensor(PointerSensor, {
      activationConstraint: {
        distance: 4,
      },
    }),
  );

  const definitionAtomRef =
    useRef<ReturnType<typeof createAtom<ChartDefinitionInput<DemoRow>>> | undefined>(undefined);
  if (!definitionAtomRef.current) {
    definitionAtomRef.current = createAtom<ChartDefinitionInput<DemoRow>>(chartDef);
  }
  const dataShapeRef = useRef(defaultDataShape());
  const dataRef = useRef<ColumnData<DemoRow> | undefined>(undefined);
  if (!dataRef.current) {
    dataRef.current = buildDemoData(dataShapeRef.current);
  }
  const axisDomainsAtomRef =
    useRef<ReturnType<typeof createAtom<Record<string, AxisDomainState>>> | undefined>(undefined);
  if (!axisDomainsAtomRef.current) {
    axisDomainsAtomRef.current = createAtom<Record<string, AxisDomainState>>({
      timeAxis: { source: "data" },
      temperatureAxis: { source: "data" },
      pressureAxis: { source: "data" },
      powerAxis: { source: "data" },
    });
  }
  const axisDomainsAtom = axisDomainsAtomRef.current;
  const atomsRef =
    useRef<{ readonly axisDomains: typeof axisDomainsAtom } | undefined>(undefined);
  if (!atomsRef.current) {
    atomsRef.current = {
      axisDomains: axisDomainsAtom,
    };
  }

  const chart = useKvickChart({
    data: dataRef.current,
    definitionAtom: definitionAtomRef.current,
    atoms: atomsRef.current,
  });

  const hasDiagnostics = chart.model.panesById.has("diagnostics");
  const pressurePaneActive = chart.model.panesById.has("pressurePane");
  const temperature2OnPressure =
    chart.model.seriesById.get("temperature2")?.yAxis === "pressureAxis";
  const tempScatterActive = chart.model.seriesById.has("temperature1Scatter");
  const pressureBarsActive = chart.model.seriesById.has("pressureBars");
  const powerAreaActive = chart.model.seriesById.has("powerArea");
  const axisIds = chart.model.axisOrder;
  const paneViews = buildPaneViews(chart, paneOrder, paneStyles);

  const runCommand = async (label: string, command: () => Promise<CommandResult>) => {
    const result = await command();
    setLastCommand(`${label}: ${result.status}`);
  };

  const setHoverMode = (mode: HoverMode) => {
    setHoverModeState(mode);
    if (mode === "nearest") {
      setHoverScope("pane");
    }
  };

  const updatePaneStyle = (paneId: string, update: DemoPaneStyle) => {
    setPaneStyles((current) => ({
      ...current,
      [paneId]: {
        ...current[paneId],
        ...update,
      },
    }));
  };

  const registerPaneView = (paneId: string, style: DemoPaneStyle) => {
    setPaneOrder((current) => addPaneToOrder(current, paneId));
    setPaneStyles((current) => ({
      ...current,
      [paneId]: {
        ...current[paneId],
        ...style,
      },
    }));
  };

  const unregisterPaneView = (paneId: string) => {
    setPaneOrder((current) => current.filter((candidate) => candidate !== paneId));
    setPaneStyles((current) => {
      const next = { ...current };
      delete next[paneId];
      return next;
    });
  };

  const addCustomPane = () => {
    const sourceId = newPaneSource;
    const source = DEMO_PANE_SOURCES[sourceId];
    const paneNumber = nextPaneNumberRef.current;
    nextPaneNumberRef.current += 1;
    const paneId = `pane-${paneNumber}`;
    const axisId = `${paneId}-${sourceId}-axis`;
    const seriesId = `${paneId}-${sourceId}`;

    void runCommand(`Add ${source.label} pane`, async () => {
      const result = await chart.batch((tx) => {
        tx.addAxis(axisId, {
          dimension: "y",
          label: source.axisLabel,
          unit: source.unit,
          side: source.side,
          emptyVisibility: "hide",
        });
        tx.addPane(paneId, {
          xAxes: ["timeAxis"],
          yAxes: [axisId],
        });
        tx.addSeries(seriesId, {
          type: "line",
          x: source.x,
          xAxis: "timeAxis",
          y: source.y,
          yAxis: axisId,
          pane: paneId,
          label: `${source.label} pane ${paneNumber}`,
          color: source.color,
        });
      }, "api");
      if (result.status === "applied") {
        registerPaneView(paneId, {
          title: `${source.label} pane ${paneNumber}`,
          leftLabel: source.side === "left" ? source.axisLabel : "",
          rightLabel: source.side === "right" ? source.unit : "",
          xLabel: "Time",
          height: 300,
        });
      }
      return result;
    });
  };

  const removePaneView = (paneId: string) => {
    if (paneId === "main") {
      return;
    }
    const pane = chart.model.panesById.get(paneId);
    if (!pane) {
      unregisterPaneView(paneId);
      return;
    }
    const seriesIds = chart.model.seriesOrder.filter(
      (seriesId) => chart.model.seriesById.get(seriesId)?.pane === paneId,
    );
    const removableAxisIds = pane.yAxes.filter((axisId) => !BASE_AXIS_IDS.has(axisId));
    void runCommand(`Remove ${paneLabel(paneId, paneStyles)}`, async () => {
      const result = await chart.batch((tx) => {
        seriesIds.forEach((seriesId) => {
          if (BASE_SERIES_IDS.has(seriesId)) {
            tx.setSeriesPane(seriesId, "main");
            return;
          }
          tx.removeSeries(seriesId);
        });
        if (paneId === "pressurePane") {
          tx.setPaneYAxes("main", ["temperatureAxis", "pressureAxis", "powerAxis"]);
        }
        tx.removePane(paneId);
        removableAxisIds.forEach((axisId) => tx.removeAxis(axisId));
      }, "api");
      if (result.status === "applied") {
        unregisterPaneView(paneId);
      }
      return result;
    });
  };

  const movePaneToIndex = (sourcePaneId: string, dropIndex: number) => {
    setPaneOrder((current) =>
      reorderPaneIdsToIndex(
        paneViews.map((pane) => pane.id),
        current,
        sourcePaneId,
        dropIndex,
      ),
    );
    setLastCommand(`Move ${paneLabel(sourcePaneId, paneStyles)}: local`);
  };

  const startPaneDnd = (paneId: string) => {
    setDraggedPaneId(paneId);
    setActiveDropIndex(paneViews.findIndex((pane) => pane.id === paneId));
    setDragSnapshot(capturePaneDragSnapshot(chartRootRef.current, paneId, paneStyles));
  };

  const finishPaneDnd = () => {
    setDraggedPaneId(undefined);
    setActiveDropIndex(undefined);
    setDragSnapshot(undefined);
  };

  const handlePaneDragStart = (event: DragStartEvent) => {
    const paneId = String(event.active.id);
    if (!chart.model.panesById.has(paneId)) {
      return;
    }
    startPaneDnd(paneId);
  };

  const handlePaneDragOver = (event: DragOverEvent) => {
    setActiveDropIndex(paneDropIndexFromId(event.over?.id));
  };

  const handlePaneDragEnd = (event: DragEndEvent) => {
    const sourcePaneId = String(event.active.id);
    const dropIndex = paneDropIndexFromId(event.over?.id);
    finishPaneDnd();
    if (dropIndex !== undefined) {
      movePaneToIndex(sourcePaneId, dropIndex);
    }
  };

  const handlePaneDragCancel = (_event: DragCancelEvent) => {
    finishPaneDnd();
  };

  const addDiagnostics = () =>
    runCommand("Add diagnostics pane", async () => {
      const result = await chart.batch((tx) => {
        if (chart.model.panesById.has("diagnostics")) {
          return;
        }
        tx.addAxis("diagnosticPowerAxis", {
          dimension: "y",
          label: "Diagnostics",
          unit: "kW",
          side: "right",
          emptyVisibility: "hide",
        });
        tx.addPane("diagnostics", {
          xAxes: ["timeAxis"],
          yAxes: ["diagnosticPowerAxis"],
        });
        tx.addSeries("diagnosticPower", {
          type: "line",
          x: "timePower",
          xAxis: "timeAxis",
          y: "power",
          yAxis: "diagnosticPowerAxis",
          pane: "diagnostics",
          label: "diagnosticPower",
          color: [0.66, 0.48, 0.92, 1],
        });
      }, "api");
      if (result.status === "applied") {
        registerPaneView("diagnostics", {
          title: "Diagnostics",
          leftLabel: "Power",
          rightLabel: "kW",
          xLabel: "Time",
          height: 300,
        });
      }
      return result;
    });

  const removeDiagnostics = () =>
    runCommand("Remove diagnostics pane", async () => {
      const result = await chart.batch((tx) => {
        if (chart.model.seriesById.has("diagnosticPower")) {
          tx.removeSeries("diagnosticPower");
        }
        if (chart.model.panesById.has("diagnostics")) {
          tx.removePane("diagnostics");
        }
        if (chart.model.axesById.has("diagnosticPowerAxis")) {
          tx.removeAxis("diagnosticPowerAxis");
        }
      }, "api");
      if (result.status === "applied") {
        unregisterPaneView("diagnostics");
      }
      return result;
    });

  const togglePressurePane = () =>
    runCommand(pressurePaneActive ? "Merge pressure pane" : "Split pressure pane", async () => {
      const result = await chart.batch((tx) => {
        if (pressurePaneActive) {
          tx.setSeriesPane("pressure", "main");
          tx.setPaneYAxes("main", ["temperatureAxis", "pressureAxis", "powerAxis"]);
          tx.removePane("pressurePane");
          return;
        }
        if (temperature2OnPressure) {
          tx.setSeriesYAxis("temperature2", "temperatureAxis");
        }
        tx.addPane("pressurePane", {
          xAxes: ["timeAxis"],
          yAxes: ["pressureAxis"],
        });
        tx.setSeriesPane("pressure", "pressurePane");
        tx.setPaneYAxes("main", ["temperatureAxis", "powerAxis"]);
      }, "api");
      if (result.status === "applied") {
        if (pressurePaneActive) {
          unregisterPaneView("pressurePane");
        } else {
          registerPaneView("pressurePane", {
            title: "Pressure",
            leftLabel: "Pressure",
            rightLabel: "bar",
            xLabel: "Time",
            height: 300,
          });
        }
      }
      return result;
    });

  const toggleTempScatter = () =>
    runCommand(tempScatterActive ? "Remove temp scatter" : "Add temp scatter", () =>
      tempScatterActive
        ? chart.removeSeries("temperature1Scatter", "api")
        : chart.addSeries(
            "temperature1Scatter",
            {
              type: "scatter",
              x: "timeTemperature1",
              xAxis: "timeAxis",
              y: "temperature1",
              yAxis: "temperatureAxis",
              pane: "main",
              label: "temp1 scatter",
              color: [0.05, 0.58, 0.9, 0.9],
            },
            "api",
          ),
    );

  const togglePressureBars = () =>
    runCommand(pressureBarsActive ? "Remove pressure bars" : "Add pressure bars", () =>
      pressureBarsActive
        ? chart.removeSeries("pressureBars", "api")
        : chart.addSeries(
            "pressureBars",
            {
              type: "bar",
              x: "timePressure",
              xAxis: "timeAxis",
              y: "pressure",
              yAxis: "pressureAxis",
              pane: pressurePaneActive ? "pressurePane" : "main",
              label: "pressure bars",
              color: [0.06, 0.7, 0.45, 0.28],
            },
            "api",
          ),
    );

  const togglePowerArea = () =>
    runCommand(powerAreaActive ? "Remove power area" : "Add power area", () =>
      powerAreaActive
        ? chart.removeSeries("powerArea", "api")
        : chart.addSeries(
            "powerArea",
            {
              type: "area",
              x: "timePower",
              xAxis: "timeAxis",
              y: "power",
              yAxis: "powerAxis",
              pane: "main",
              label: "power area",
              color: [0.96, 0.62, 0.05, 0.24],
            },
            "api",
          ),
    );

  const replaceTemperature1 = () =>
    runCommand("Replace temp 1 data", async () => {
      const nextShape = {
        ...dataShapeRef.current,
        revision: dataShapeRef.current.revision + 1,
      };
      const nextData = buildDemoData(nextShape);
      const result = await chart.replaceFieldData("temperature1", nextData.temperature1!, "api");
      if (result.status === "applied") {
        dataShapeRef.current = nextShape;
        dataRef.current = nextData;
      }
      return result;
    });

  const appendTemperature1 = () =>
    runCommand("Append temp 1 data", async () => {
      const current = dataShapeRef.current;
      const nextShape = {
        ...current,
        temperature1Length: current.temperature1Length + APPEND_SAMPLE_COUNT,
        revision: current.revision + 1,
      };
      const appended = buildTemperature1Column(
        current.temperature1Length,
        APPEND_SAMPLE_COUNT,
        nextShape.revision,
      );
      const result = await chart.appendFieldData("temperature1", appended, "api");
      if (result.status === "applied") {
        dataShapeRef.current = nextShape;
        dataRef.current = buildDemoData(nextShape);
      }
      return result;
    });

  const resetDataset = () =>
    runCommand("Reset dataset", async () => {
      const nextShape = defaultDataShape(dataShapeRef.current.revision + 1);
      const nextData = buildDemoData(nextShape);
      const result = await chart.setData(nextData, "api");
      if (result.status === "applied") {
        dataShapeRef.current = nextShape;
        dataRef.current = nextData;
        setTargetSampleCount(INITIAL_SAMPLE_COUNT);
      }
      return result;
    });

  const applySampleCount = () =>
    runCommand("Set sample count", async () => {
      const length = Math.max(1, Math.round(targetSampleCount));
      const nextShape = {
        temperature1Length: length,
        temperature2Length: length,
        pressureLength: length,
        powerLength: length,
        revision: dataShapeRef.current.revision + 1,
      };
      const nextData = buildDemoData(nextShape);
      const result = await chart.setData(nextData, "api");
      if (result.status === "applied") {
        dataShapeRef.current = nextShape;
        dataRef.current = nextData;
        setTargetSampleCount(length);
      }
      return result;
    });

  const selectTimeWindow = () =>
    runCommand("Select window", () =>
      chart.batch((tx) => {
        tx.clearSelection();
        tx.addSelectionInterval({
          id: "demo-time-window",
          axisId: "timeAxis",
          domain: [
            START_TIME_MS + STEP_TIME_MS * 45,
            START_TIME_MS + STEP_TIME_MS * 95,
          ],
        });
      }, "api"),
    );

  const selectedResolvedDomain = chart.resolvedStore.state.axisDomains?.[selectedAxis]?.domain;
  const zoomSelectedAxis = () =>
    runCommand("Zoom selected axis", () => {
      const domain = chart.resolvedStore.state.axisDomains?.[selectedAxis]?.domain;
      const anchor = domain ? (domain[0] + domain[1]) / 2 : START_TIME_MS;
      return chart.zoomAxisDomain(selectedAxis, anchor, zoomScale, "api");
    });
  const panSelectedAxis = (direction: 1 | -1) =>
    runCommand(direction > 0 ? "Pan selected axis forward" : "Pan selected axis back", () => {
      const domain = chart.resolvedStore.state.axisDomains?.[selectedAxis]?.domain;
      const span = domain ? domain[1] - domain[0] : STEP_TIME_MS * 30;
      return chart.panAxisDomain(selectedAxis, direction * span * (panPercent / 100), "api");
    });

  return (
    <main className="min-h-screen bg-slate-100 p-4 text-slate-950 lg:p-5">
      <section className="mb-4 grid gap-3 rounded-md border border-slate-300 bg-white p-3 shadow-sm">
        <div className="grid gap-3 xl:grid-cols-[minmax(220px,auto)_1fr] xl:items-start">
          <div>
            <div className="flex items-center gap-2">
              <LineChart className="h-5 w-5 text-teal-700" aria-hidden="true" />
              <h1 className="text-lg font-semibold leading-6">KvickChart</h1>
            </div>
            <p className="mt-1 text-sm text-slate-500">Multi-axis analysis workspace</p>
          </div>

          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <StatusBadges chart={chart} renderedPointCount={renderedPointCount} />
            <Chart.Subscribe source={axisDomainsAtom}>
              {(axisDomains) => {
                const timeDomain = axisDomains.timeAxis;
                const label = formatAxisDomainLabel(timeDomain);
                return (
                  <Badge
                    data-external-time-domain={label}
                    data-external-time-source={timeDomain?.source}
                    variant="outline"
                    className={cn(
                      "external-domain-meter grid min-h-8 min-w-[152px] content-center gap-px px-2.5 py-1",
                      timeDomain?.source === "fixed"
                        ? "border-amber-300 bg-amber-50 text-amber-800"
                        : "border-teal-300 bg-teal-50 text-teal-800",
                    )}
                  >
                    <span className="text-slate-500">Time domain</span>
                    <strong className="font-semibold">{label}</strong>
                  </Badge>
                );
              }}
            </Chart.Subscribe>
            <Badge variant="outline" className="h-8 max-w-full truncate bg-white text-slate-600">
              {lastCommand}
            </Badge>
          </div>
        </div>

        <Chart.Subscribe source={chart.atoms.seriesVisibility}>
          {(visibility) => (
            <Chart.Subscribe source={chart.resolvedAtoms.seriesStyles}>
              {(seriesStyles) => (
                <div className="flex flex-wrap gap-2" aria-label="Series visibility and colors">
                  {chart.model.seriesOrder.map((seriesId) => {
                    const visible = visibility[seriesId] ?? true;
                    const seriesStyle = seriesStyles[seriesId];
                    return (
                      <div className="flex items-center" key={seriesId}>
                        <Button
                          size="sm"
                          variant="outline"
                          className={cn(
                            "rounded-r-none",
                            visible &&
                              "border-teal-400 bg-teal-50 text-teal-900 hover:bg-teal-100",
                          )}
                          onClick={() =>
                            void runCommand(`Toggle ${seriesId}`, () =>
                              chart.setSeriesVisible(seriesId, !visible, "legend"),
                            )
                          }
                        >
                          {visible ? (
                            <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                          ) : (
                            <EyeOff className="h-3.5 w-3.5" aria-hidden="true" />
                          )}
                          {seriesStyle?.label ?? seriesId}
                        </Button>
                        <input
                          aria-label={`Change ${seriesStyle?.label ?? seriesId} color`}
                          className="h-8 w-9 cursor-pointer rounded-r-md border border-l-0 border-slate-300 bg-white p-1"
                          data-series-color-picker={seriesId}
                          type="color"
                          value={colorToHex(seriesStyle?.color ?? [0.39, 0.45, 0.55, 1])}
                          onInput={(event) => {
                            const alpha = seriesStyle?.color[3] ?? 1;
                            void chart.setSeriesStyle(
                              seriesId,
                              { color: colorFromHex(event.currentTarget.value, alpha) },
                              "style",
                            );
                          }}
                        />
                      </div>
                    );
                  })}
                </div>
              )}
            </Chart.Subscribe>
          )}
        </Chart.Subscribe>
      </section>

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(360px,430px)] xl:items-start">
        <DndContext
          id="demo-pane-dnd"
          collisionDetection={pointerWithin}
          sensors={paneDragSensors}
          onDragCancel={handlePaneDragCancel}
          onDragEnd={handlePaneDragEnd}
          onDragOver={handlePaneDragOver}
          onDragStart={handlePaneDragStart}
        >
          <Chart.Root
            ref={chartRootRef}
            chart={chart}
            className={cn(
              "chart-root relative grid min-h-[calc(100vh-180px)] min-w-0 auto-rows-auto content-start overflow-hidden border border-slate-300 bg-white",
              paneViews.length > 1 && "multi-panes",
            )}
            data-core-status={chart.status.coreStatus}
            data-status-error={formatStatusError(chart.status.error)}
            data-render-status={chart.status.renderStatus}
            data-surface-status={chart.status.surfaceStatus}
          >
            <Chart.Surface
              aria-label="Environmental and power time-series analysis chart"
              className="absolute inset-0 h-full w-full outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-teal-600"
              dragPanMode="xy"
              hoverMode={hoverMode}
              hoverScope={hoverScope}
              hoverTolerancePx={hoverTolerancePx}
              onRenderFrame={(frame) => {
                writeFrameDataset(chartRootRef.current, frame);
                const nextPointCount = frameRawPointCount(frame);
                setRenderedPointCount((current) =>
                  current === nextPointCount ? current : nextPointCount,
                );
              }}
            />
            <Chart.InteractionOverlay className="z-20 border border-dashed border-teal-700 bg-teal-400/15 text-teal-800" />
            <DemoInteractionToolbar />
            <PaneDropZone
              active={activeDropIndex === 0}
              dropIndex={0}
              visible={Boolean(draggedPaneId)}
            />
            {paneViews.map((pane, index) => (
              <Fragment key={pane.id}>
                <ChartPaneView
                  chart={chart}
                  draggedPaneId={draggedPaneId}
                  hoverGuide={hoverGuide}
                  pane={pane}
                />
                <PaneDropZone
                  active={activeDropIndex === index + 1}
                  dropIndex={index + 1}
                  visible={Boolean(draggedPaneId)}
                />
              </Fragment>
            ))}
          </Chart.Root>
          <DragOverlay dropAnimation={null}>
            {dragSnapshot ? <PaneDragPreview snapshot={dragSnapshot} /> : null}
          </DragOverlay>
        </DndContext>

        <aside className="grid min-w-0 gap-3 rounded-md border border-slate-300 bg-white p-3 shadow-sm xl:sticky xl:top-5 xl:max-h-[calc(100vh-40px)] xl:overflow-auto">
          <Tabs
            value={activePanel}
            onValueChange={(value) => setActivePanel(value as DemoPanel)}
            className="grid gap-3"
          >
            <TabsList className="grid w-full grid-cols-3">
              <TabsTrigger value="state">
                <SlidersHorizontal className="h-4 w-4" aria-hidden="true" />
                State
              </TabsTrigger>
              <TabsTrigger value="layout">
                <Layers className="h-4 w-4" aria-hidden="true" />
                Layout
              </TabsTrigger>
              <TabsTrigger value="data">
                <Database className="h-4 w-4" aria-hidden="true" />
                Data
              </TabsTrigger>
            </TabsList>
          </Tabs>
          <ControlPanel
            activePanel={activePanel}
            axisIds={axisIds}
            selectedAxis={selectedAxis}
            setSelectedAxis={setSelectedAxis}
            selectedResolvedDomain={selectedResolvedDomain}
            zoomScale={zoomScale}
            setZoomScale={setZoomScale}
            panPercent={panPercent}
            setPanPercent={setPanPercent}
            hoverMode={hoverMode}
            setHoverMode={setHoverMode}
            hoverGuide={hoverGuide}
            setHoverGuide={setHoverGuide}
            hoverScope={hoverScope}
            setHoverScope={setHoverScope}
            hoverTolerancePx={hoverTolerancePx}
            setHoverTolerancePx={setHoverTolerancePx}
            zoomSelectedAxis={zoomSelectedAxis}
            panSelectedAxis={panSelectedAxis}
            chart={chart}
            runCommand={runCommand}
            paneViews={paneViews}
            paneStyles={paneStyles}
            newPaneSource={newPaneSource}
            setNewPaneSource={setNewPaneSource}
            addCustomPane={addCustomPane}
            removePaneView={removePaneView}
            updatePaneStyle={updatePaneStyle}
            hasDiagnostics={hasDiagnostics}
            pressurePaneActive={pressurePaneActive}
            temperature2OnPressure={temperature2OnPressure}
            tempScatterActive={tempScatterActive}
            pressureBarsActive={pressureBarsActive}
            powerAreaActive={powerAreaActive}
            addDiagnostics={addDiagnostics}
            removeDiagnostics={removeDiagnostics}
            togglePressurePane={togglePressurePane}
            toggleTempScatter={toggleTempScatter}
            togglePressureBars={togglePressureBars}
            togglePowerArea={togglePowerArea}
            replaceTemperature1={replaceTemperature1}
            appendTemperature1={appendTemperature1}
            resetDataset={resetDataset}
            targetSampleCount={targetSampleCount}
            setTargetSampleCount={setTargetSampleCount}
            applySampleCount={applySampleCount}
            selectTimeWindow={selectTimeWindow}
          />
        </aside>
      </div>
      {draggedPaneId ? (
        <div className="pointer-events-none fixed left-1/2 top-4 z-50 -translate-x-1/2 rounded-md border border-teal-300 bg-teal-50 px-3 py-1 text-sm font-medium text-teal-900 shadow-lg">
          Dragging {paneLabel(draggedPaneId, paneStyles)}
        </div>
      ) : null}
    </main>
  );
}

function DemoInteractionToolbar() {
  const interaction = useChartInteraction();
  const inspection = useChartInspection();
  const [helpVisible, setHelpVisible] = useState(false);

  return (
    <div
      aria-label="Chart interaction tools"
      className="pointer-events-auto absolute right-2 top-2 z-30 flex max-w-[calc(100%-3rem)] flex-wrap items-center justify-end gap-1 rounded-md border border-slate-300 bg-white/95 p-1 text-xs shadow-sm backdrop-blur"
      data-demo-interaction-toolbar
      role="toolbar"
    >
      {(["pan", "zoom", "select"] as const).map((tool) => (
        <Button
          aria-label={`${tool === "zoom" ? "Box zoom" : tool} tool`}
          aria-pressed={interaction.tool === tool}
          className="h-7 px-2 text-xs"
          key={tool}
          onClick={() => interaction.setTool(tool)}
          size="sm"
          type="button"
          variant={interaction.tool === tool ? "default" : "outline"}
        >
          {tool === "zoom" ? "Box zoom" : tool === "select" ? "Select" : "Pan"}
        </Button>
      ))}
      {interaction.tool !== "pan" ? (
        <select
          aria-label="Interaction axes"
          className="h-7 rounded-md border border-slate-300 bg-white px-1 outline-none focus-visible:ring-2 focus-visible:ring-teal-600"
          onChange={(event) =>
            interaction.setSelectionMode(
              event.currentTarget.value as "x" | "y" | "xy",
            )
          }
          value={interaction.selectionMode}
        >
          <option value="x">X</option>
          <option value="y">Y</option>
          <option value="xy">X + Y</option>
        </select>
      ) : null}
      <Button
        aria-label="Pan left"
        className="size-7 p-0"
        onClick={() => interaction.panBy(48, 0)}
        size="icon"
        type="button"
        variant="outline"
      >
        ←
      </Button>
      <Button
        aria-label="Pan right"
        className="size-7 p-0"
        onClick={() => interaction.panBy(-48, 0)}
        size="icon"
        type="button"
        variant="outline"
      >
        →
      </Button>
      <Button
        aria-label="Zoom out"
        className="size-7 p-0"
        onClick={interaction.zoomOut}
        size="icon"
        type="button"
        variant="outline"
      >
        −
      </Button>
      <Button
        aria-label="Zoom in"
        className="size-7 p-0"
        onClick={interaction.zoomIn}
        size="icon"
        type="button"
        variant="outline"
      >
        +
      </Button>
      <Button
        className="h-7 px-2 text-xs"
        onClick={interaction.reset}
        size="sm"
        type="button"
        variant="outline"
      >
        Reset
      </Button>
      <Button
        aria-pressed={interaction.exploring}
        className="h-7 px-2 text-xs"
        onClick={
          interaction.exploring
            ? interaction.exitExplore
            : interaction.enterExplore
        }
        size="sm"
        type="button"
        variant="outline"
      >
        {interaction.exploring ? "Exit explore" : "Explore"}
      </Button>
      <Button
        aria-pressed={inspection.pinned}
        className="h-7 px-2 text-xs"
        disabled={!inspection.pinned && !inspection.canPin}
        onClick={inspection.togglePinned}
        size="sm"
        type="button"
        variant="outline"
      >
        {inspection.pinned ? "Unpin reading" : "Pin reading"}
      </Button>
      <Button
        aria-expanded={helpVisible}
        className="h-7 px-2 text-xs"
        onClick={() => setHelpVisible((visible) => !visible)}
        size="sm"
        type="button"
        variant="outline"
      >
        Keyboard help
      </Button>
      {helpVisible ? (
        <div
          className="basis-full rounded border border-slate-200 bg-slate-50 p-2 text-left leading-relaxed text-slate-600"
          role="note"
        >
          Enter starts exploration. Arrows inspect data, Enter or Space selects,
          P pins the current reading, +/− zooms, Control or Command with arrows
          pans, 0 resets, and Escape exits or cancels. Press S for interval
          selection, position with arrows, then hold Space and use arrows to
          size it.
        </div>
      ) : null}
    </div>
  );
}

function ChartPaneView({
  chart,
  draggedPaneId,
  hoverGuide,
  pane,
}: {
  readonly chart: KvickChartReactInstance<DemoRow>;
  readonly draggedPaneId: string | undefined;
  readonly hoverGuide: HoverGuide;
  readonly pane: DemoPaneView;
}) {
  const { attributes, isDragging, listeners, setNodeRef } = useDraggable({
    id: pane.id,
  });
  const leftAxisLaneCount = Math.max(
    1,
    pane.yAxisLabels.filter((label) => label.side === "left").length,
  );
  const rightAxisLaneCount = Math.max(
    1,
    pane.yAxisLabels.filter((label) => label.side === "right").length,
  );
  const axisLaneSize = DEMO_AXIS_TICK_LANE_SIZE + DEMO_AXIS_LABEL_LANE_SIZE;
  const paneStyle = {
    gridTemplateColumns: `${leftAxisLaneCount * axisLaneSize}px minmax(0, 1fr) ${
      rightAxisLaneCount * axisLaneSize
    }px`,
    minHeight: pane.height,
  } satisfies CSSProperties;
  const isDragged = draggedPaneId === pane.id || isDragging;
  const yAxisLabelById = new Map(pane.yAxisLabels.map((label) => [label.axisId, label]));
  const paneId = chart.ids.panes[pane.id];

  return (
    <>
      <Chart.Pane
        id={paneId}
        data-demo-pane-id={pane.id}
        className={cn(
          "pane-grid pointer-events-none relative z-[1] grid grid-rows-[minmax(0,1fr)_40px] gap-0 p-5 max-[720px]:p-3",
          isDragged && "bg-teal-50/30 opacity-80 ring-2 ring-inset ring-teal-400",
          pane.id !== "main" && "border-t border-slate-200",
        )}
        style={paneStyle}
      >
        <Button
          {...attributes}
          {...listeners}
          aria-label={`Drag ${pane.title} pane`}
          className="pointer-events-auto absolute left-2 top-2 z-10 size-7 cursor-grab p-0 active:cursor-grabbing"
          ref={setNodeRef}
          size="icon"
          type="button"
          variant="ghost"
        >
          <GripVertical className="h-4 w-4" aria-hidden="true" />
        </Button>
        <Chart.Plot className="plot-area relative col-start-2 row-start-1 min-h-0 min-w-0 overflow-hidden border border-slate-200 bg-transparent">
          <Chart.SelectionOverlay
            axisId={chart.ids.axes.timeAxis}
            className="z-[1]"
            renderInterval={(context) => (
              <div
                className="border-x border-teal-800/45 bg-teal-500/20"
                data-selection-id={context.interval.id}
                key={context.interval.id}
                style={context.style}
              />
            )}
          />
          <HoverOverlay chart={chart} guide={hoverGuide} paneId={pane.id} />
        </Chart.Plot>
        <div className="x-axis col-start-2 row-start-2 flex items-end justify-center text-xs text-slate-500">
          {pane.xLabel}
        </div>
      </Chart.Pane>
      {pane.xAxisIds.map((axisId) => (
        <Chart.AxisTicks
          key={`${pane.id}:${axisId}`}
          axisId={chart.ids.axes[axisId]}
          className="z-[2] text-[11px] leading-none text-slate-500"
          paneId={paneId}
        />
      ))}
      {pane.yAxisIds.map((axisId) => (
        <Chart.AxisTicks
          key={`${pane.id}:${axisId}`}
          axisId={chart.ids.axes[axisId]}
          className="z-[2] text-[11px] leading-none text-slate-500"
          paneId={paneId}
          labelLaneSize={DEMO_AXIS_LABEL_LANE_SIZE}
          style={axisTickColorStyle(yAxisLabelById.get(axisId)?.color)}
          tickLaneSize={DEMO_AXIS_TICK_LANE_SIZE}
        />
      ))}
      {pane.yAxisLabels.map((label) => (
          <Chart.AxisLabel
            key={`${pane.id}:${label.axisId}:label`}
            axisId={chart.ids.axes[label.axisId]}
            className={cn(
              "z-[2] flex items-center text-[10px] font-semibold uppercase tracking-normal",
              label.side === "left" ? "justify-end" : "justify-start",
            )}
            data-axis-label-text={label.side}
            labelLaneSize={DEMO_AXIS_LABEL_LANE_SIZE}
          paneId={paneId}
          side={label.side}
          style={axisTickColorStyle(label.color)}
          tickLaneSize={DEMO_AXIS_TICK_LANE_SIZE}
        >
          <span
            className={cn(
              "block max-h-[min(70%,160px)] overflow-hidden text-ellipsis whitespace-nowrap text-center [writing-mode:vertical-rl]",
              label.side === "left" && "rotate-180",
            )}
          >
            {label.text}
          </span>
        </Chart.AxisLabel>
      ))}
    </>
  );
}

function axisTickColorStyle(color: string | undefined): CSSProperties | undefined {
  return color ? { color } : undefined;
}

function PaneDropZone({
  active,
  dropIndex,
  visible,
}: {
  readonly active: boolean;
  readonly dropIndex: number;
  readonly visible: boolean;
}) {
  const { isOver, setNodeRef } = useDroppable({
    id: paneDropId(dropIndex),
  });
  const highlighted = visible && (active || isOver);

  return (
    <div
      ref={setNodeRef}
      className={cn(
        "pointer-events-auto relative z-20 flex items-center justify-center border-y border-dashed text-xs font-medium transition-all",
        visible ? "h-8 opacity-100" : "h-2 opacity-0",
        highlighted
          ? "border-teal-400 bg-teal-50 text-teal-900"
          : "border-slate-300 bg-white/80 text-slate-500",
      )}
      data-pane-drop-index={dropIndex}
    >
      {visible ? (
        <span className="rounded-full border border-current bg-white px-2 py-0.5">
          Drop pane here
        </span>
      ) : null}
    </div>
  );
}

function PaneDragPreview({ snapshot }: { readonly snapshot: DemoPaneDragSnapshot }) {
  const width = clamp(snapshot.width, 260, 560);
  const height = clamp(snapshot.height, 160, 340);

  return (
    <div
      className="overflow-hidden rounded-md border border-teal-300 bg-white shadow-2xl ring-2 ring-teal-400/50"
      data-pane-drag-preview={snapshot.id}
      style={{ height, width }}
    >
      <div className="flex h-8 items-center gap-2 border-b border-slate-200 bg-teal-50 px-3 text-sm font-medium text-teal-950">
        <GripVertical className="h-4 w-4" aria-hidden="true" />
        <span className="truncate">{snapshot.title}</span>
      </div>
      {snapshot.imageUrl ? (
        <img
          alt=""
          className="h-[calc(100%-2rem)] w-full object-cover"
          draggable={false}
          src={snapshot.imageUrl}
        />
      ) : (
        <div className="grid h-[calc(100%-2rem)] place-items-center bg-slate-50 text-sm text-slate-500">
          Chart pane
        </div>
      )}
    </div>
  );
}

function ControlPanel(props: {
  readonly activePanel: DemoPanel;
  readonly axisIds: readonly string[];
  readonly selectedAxis: string;
  readonly setSelectedAxis: (axisId: string) => void;
  readonly selectedResolvedDomain?: readonly [number, number];
  readonly zoomScale: number;
  readonly setZoomScale: (value: number) => void;
  readonly panPercent: number;
  readonly setPanPercent: (value: number) => void;
  readonly paneViews: readonly DemoPaneView[];
  readonly paneStyles: Record<string, DemoPaneStyle>;
  readonly newPaneSource: DemoPaneSourceId;
  readonly setNewPaneSource: (sourceId: DemoPaneSourceId) => void;
  readonly addCustomPane: () => void;
  readonly removePaneView: (paneId: string) => void;
  readonly updatePaneStyle: (paneId: string, update: DemoPaneStyle) => void;
  readonly hoverGuide: HoverGuide;
  readonly setHoverGuide: (guide: HoverGuide) => void;
  readonly hoverMode: HoverMode;
  readonly setHoverMode: (mode: HoverMode) => void;
  readonly hoverScope: HoverScope;
  readonly setHoverScope: (scope: HoverScope) => void;
  readonly hoverTolerancePx: number;
  readonly setHoverTolerancePx: (value: number) => void;
  readonly zoomSelectedAxis: () => void;
  readonly panSelectedAxis: (direction: 1 | -1) => void;
  readonly chart: KvickChartReactInstance<DemoRow>;
  readonly runCommand: (label: string, command: () => Promise<CommandResult>) => Promise<void>;
  readonly hasDiagnostics: boolean;
  readonly pressurePaneActive: boolean;
  readonly temperature2OnPressure: boolean;
  readonly tempScatterActive: boolean;
  readonly pressureBarsActive: boolean;
  readonly powerAreaActive: boolean;
  readonly addDiagnostics: () => void;
  readonly removeDiagnostics: () => void;
  readonly togglePressurePane: () => void;
  readonly toggleTempScatter: () => void;
  readonly togglePressureBars: () => void;
  readonly togglePowerArea: () => void;
  readonly replaceTemperature1: () => void;
  readonly appendTemperature1: () => void;
  readonly resetDataset: () => void;
  readonly targetSampleCount: number;
  readonly setTargetSampleCount: (value: number) => void;
  readonly applySampleCount: () => void;
  readonly selectTimeWindow: () => void;
}) {
  if (props.activePanel === "layout") {
    return (
      <div className="grid gap-3">
        <Card size="sm">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Layers className="h-4 w-4" aria-hidden="true" />
              Pane builder
            </CardTitle>
            <CardAction>
              <Button onClick={props.addCustomPane}>
                <Plus className="h-4 w-4" aria-hidden="true" />
                Add pane
              </Button>
            </CardAction>
          </CardHeader>
          <CardContent className="grid gap-3">
            <Field label="New pane source">
              <Select
                value={props.newPaneSource}
                onValueChange={(value) => props.setNewPaneSource(value as DemoPaneSourceId)}
              >
                <SelectTrigger className="w-full" aria-label="New pane source">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {demoPaneSourceIds().map((sourceId) => (
                    <SelectItem key={sourceId} value={sourceId}>
                      {DEMO_PANE_SOURCES[sourceId].label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            <div className="grid gap-2 sm:grid-cols-2">
              <Button
                disabled={props.hasDiagnostics}
                variant="outline"
                onClick={props.addDiagnostics}
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                Diagnostics preset
              </Button>
              <Button
                disabled={!props.hasDiagnostics}
                variant="outline"
                onClick={props.removeDiagnostics}
              >
                <Trash2 className="h-4 w-4" aria-hidden="true" />
                Remove diagnostics
              </Button>
              <Button
                variant="outline"
                className={cn(
                  props.pressurePaneActive &&
                    "border-teal-400 bg-teal-50 text-teal-900 hover:bg-teal-100",
                )}
                onClick={props.togglePressurePane}
              >
                <Layers className="h-4 w-4" aria-hidden="true" />
                {props.pressurePaneActive ? "Merge pressure" : "Split pressure"}
              </Button>
              <Button
                variant="outline"
                onClick={() =>
                  void props.runCommand("Power first", () =>
                    props.chart.moveSeriesBefore("power", "temperature1", "api"),
                  )
                }
              >
                <Activity className="h-4 w-4" aria-hidden="true" />
                Power first
              </Button>
              <Button
                disabled={props.temperature2OnPressure || props.pressurePaneActive}
                variant="outline"
                onClick={() =>
                  void props.runCommand("Temp 2 to pressure", () =>
                    props.chart.setSeriesYAxis("temperature2", "pressureAxis", "api"),
                  )
                }
              >
                <Gauge className="h-4 w-4" aria-hidden="true" />
                Temp 2 to pressure
              </Button>
              <Button
                disabled={!props.temperature2OnPressure}
                variant="outline"
                onClick={() =>
                  void props.runCommand("Temp 2 to temperature", () =>
                    props.chart.setSeriesYAxis("temperature2", "temperatureAxis", "api"),
                  )
                }
              >
                <RotateCcw className="h-4 w-4" aria-hidden="true" />
                Restore temp 2 axis
              </Button>
            </div>
          </CardContent>
        </Card>

        <div className="grid gap-2">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-sm font-medium text-slate-800">
              <Layers className="h-4 w-4" aria-hidden="true" />
              Pane stack
            </div>
            <Badge variant="outline" className="bg-white">
              {props.paneViews.length} panes
            </Badge>
          </div>
          {props.paneViews.map((pane) => (
            <PaneLayoutCard
            key={pane.id}
              pane={pane}
              paneStyle={props.paneStyles[pane.id]}
              removePaneView={props.removePaneView}
              updatePaneStyle={props.updatePaneStyle}
            />
          ))}
        </div>

        <Card size="sm">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <LineChart className="h-4 w-4" aria-hidden="true" />
              Marks
            </CardTitle>
          </CardHeader>
          <CardContent className="grid gap-2 sm:grid-cols-3">
            <ToggleButton active={props.tempScatterActive} onClick={props.toggleTempScatter}>
              <LineChart className="h-4 w-4" aria-hidden="true" />
              Temp scatter
            </ToggleButton>
            <ToggleButton active={props.pressureBarsActive} onClick={props.togglePressureBars}>
              <BarChart3 className="h-4 w-4" aria-hidden="true" />
              Pressure bars
            </ToggleButton>
            <ToggleButton active={props.powerAreaActive} onClick={props.togglePowerArea}>
              <Activity className="h-4 w-4" aria-hidden="true" />
              Power area
            </ToggleButton>
          </CardContent>
        </Card>
      </div>
    );
  }

  if (props.activePanel === "data") {
    return (
      <div className="grid gap-3 rounded-lg border border-slate-200 bg-slate-50 p-3">
        <PanelHeader icon={<Database className="h-4 w-4" />} title="Data updates" />
        <div className="grid gap-2 sm:grid-cols-3">
          <Button onClick={props.replaceTemperature1}>
            <Scissors className="h-4 w-4" aria-hidden="true" />
            Replace temp 1 data
          </Button>
          <Button onClick={props.appendTemperature1}>
            <Plus className="h-4 w-4" aria-hidden="true" />
            Append temp 1 data
          </Button>
          <Button onClick={props.resetDataset}>
            <RotateCcw className="h-4 w-4" aria-hidden="true" />
            Reset dataset
          </Button>
        </div>
        <div className="grid gap-3 sm:grid-cols-[minmax(120px,1fr)_auto] sm:items-end">
          <Field label="Sample count">
            <Input
              aria-label="Sample count"
              inputMode="numeric"
              min={1}
              type="number"
              value={props.targetSampleCount}
              onChange={(event) => {
                const next = Number(event.currentTarget.value);
                props.setTargetSampleCount(Number.isFinite(next) ? next : props.targetSampleCount);
              }}
            />
          </Field>
          <Button onClick={props.applySampleCount}>Apply data size</Button>
        </div>
        <div className="grid gap-2 sm:grid-cols-3">
          <Button
            variant="outline"
            onClick={() => props.setTargetSampleCount(Math.max(1, props.targetSampleCount + 1_000))}
          >
            +1k
          </Button>
          <Button
            variant="outline"
            onClick={() =>
              props.setTargetSampleCount(Math.max(1, props.targetSampleCount + 10_000))
            }
          >
            +10k
          </Button>
          <Button
            variant="outline"
            onClick={() =>
              props.setTargetSampleCount(Math.max(1, Math.round(props.targetSampleCount) * 2))
            }
          >
            Double
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="grid gap-3 rounded-lg border border-slate-200 bg-slate-50 p-3">
      <PanelHeader icon={<SlidersHorizontal className="h-4 w-4" />} title="State commands" />
      <div className="grid gap-3 sm:grid-cols-[150px_1fr]">
        <Field label="Axis">
          <Select
            value={props.selectedAxis}
            onValueChange={props.setSelectedAxis}
          >
            <SelectTrigger className="w-full" aria-label="Axis">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {props.axisIds.map((axisId) => (
                <SelectItem key={axisId} value={axisId}>
                  {axisLabel(axisId)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        <div className="grid gap-2 sm:grid-cols-3">
          <Button
            onClick={() =>
              void props.runCommand("Fit axis domain", () =>
                props.chart.fitAxisDomain(props.selectedAxis, "api"),
              )
            }
          >
            Fit
          </Button>
          <Button
            onClick={() =>
              void props.runCommand("Follow axis data", () =>
                props.chart.followAxisData(props.selectedAxis, "api"),
              )
            }
          >
            Follow data
          </Button>
          <Button
            onClick={() =>
              void props.runCommand("Follow all axes", () =>
                props.chart.batch((tx) => {
                  props.axisIds.forEach((axisId) => tx.followAxisData(axisId));
                }, "api"),
              )
            }
          >
            Follow all
          </Button>
        </div>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Zoom scale">
          <Input
            aria-label="Zoom scale"
            inputMode="decimal"
            min={0.000001}
            step={0.05}
            type="number"
            value={props.zoomScale}
            onChange={(event) => {
              const next = Number(event.currentTarget.value);
              props.setZoomScale(
                Number.isFinite(next) ? Math.max(0.000001, next) : props.zoomScale,
              );
            }}
          />
        </Field>
        <Field label="Pan step %">
          <Input
            aria-label="Pan step"
            inputMode="decimal"
            min={1}
            step={1}
            type="number"
            value={props.panPercent}
            onChange={(event) => {
              const next = Number(event.currentTarget.value);
              props.setPanPercent(Number.isFinite(next) ? Math.max(1, next) : props.panPercent);
            }}
          />
        </Field>
      </div>
      <div className="grid gap-2 sm:grid-cols-4">
        <Button onClick={props.zoomSelectedAxis}>Zoom selected</Button>
        <Button onClick={() => props.panSelectedAxis(-1)}>Pan back</Button>
        <Button onClick={() => props.panSelectedAxis(1)}>Pan forward</Button>
        <Button
          onClick={() =>
            void props.runCommand("Reset axis domain", () =>
              props.chart.resetAxisDomain(props.selectedAxis, "api"),
            )
          }
        >
          Reset axis
        </Button>
      </div>
      <div className="grid gap-2 sm:grid-cols-4">
        <Button onClick={props.selectTimeWindow}>Select window</Button>
        <Button
          onClick={() =>
            void props.runCommand("Clear selection", () => props.chart.clearSelection("api"))
          }
        >
          Clear selection
        </Button>
        <Button
          onClick={() =>
            void props.runCommand("Select power series", () =>
              props.chart.selectSeries("power", "api"),
            )
          }
        >
          Select power
        </Button>
        <Button
          onClick={() =>
            void props.runCommand("Reset visibility", () =>
              props.chart.resetSeriesVisibilityToDefault("api"),
            )
          }
        >
          Reset visibility
        </Button>
      </div>
      <div className="grid gap-3 sm:grid-cols-[1fr_1fr_1fr_100px]">
        <Field label="Hover mode">
          <Select
            value={props.hoverMode}
            onValueChange={(value) => props.setHoverMode(value as HoverMode)}
          >
            <SelectTrigger className="w-full" aria-label="Hover mode">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="x">X</SelectItem>
              <SelectItem value="nearest">Nearest</SelectItem>
            </SelectContent>
          </Select>
        </Field>
        <Field label="Guide">
          <Select
            value={props.hoverGuide}
            onValueChange={(value) => props.setHoverGuide(value as HoverGuide)}
          >
            <SelectTrigger className="w-full" aria-label="Hover guide">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="vertical">Vertical</SelectItem>
              <SelectItem value="horizontal">Horizontal</SelectItem>
              <SelectItem value="cross">Cross</SelectItem>
              <SelectItem value="point">Point</SelectItem>
              <SelectItem value="none">None</SelectItem>
            </SelectContent>
          </Select>
        </Field>
        <Field label="Hover scope">
          <Select
            value={props.hoverScope}
            onValueChange={(value) => props.setHoverScope(value as HoverScope)}
            disabled={props.hoverMode === "nearest"}
          >
            <SelectTrigger className="w-full" aria-label="Hover scope">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="pane">Pane</SelectItem>
              <SelectItem value="axis">Axis</SelectItem>
            </SelectContent>
          </Select>
        </Field>
        <Field label="Tolerance">
          <Input
            aria-label="Hover tolerance"
            inputMode="numeric"
            min={0}
            type="number"
            value={props.hoverTolerancePx}
            onChange={(event) => {
              const next = Number(event.currentTarget.value);
              props.setHoverTolerancePx(
                Number.isFinite(next) ? Math.max(0, next) : props.hoverTolerancePx,
              );
            }}
          />
        </Field>
      </div>
      <div className="text-xs text-slate-500">
        {props.selectedResolvedDomain
          ? `Resolved ${axisLabel(props.selectedAxis)}: ${formatDomain(props.selectedAxis, props.selectedResolvedDomain)}`
          : "Selected axis has no resolved domain yet."}
      </div>
    </div>
  );
}

function ToggleButton({
  active,
  children,
  onClick,
}: {
  readonly active: boolean;
  readonly children: ReactNode;
  readonly onClick: () => void;
}) {
  return (
    <Button
      variant="outline"
      className={cn(active && "border-teal-400 bg-teal-50 text-teal-900 hover:bg-teal-100")}
      onClick={onClick}
    >
      {children}
    </Button>
  );
}

function PaneLayoutCard({
  pane,
  paneStyle,
  removePaneView,
  updatePaneStyle,
}: {
  readonly pane: DemoPaneView;
  readonly paneStyle: DemoPaneStyle | undefined;
  readonly removePaneView: (paneId: string) => void;
  readonly updatePaneStyle: (paneId: string, update: DemoPaneStyle) => void;
}) {
  const title = paneStyle?.title ?? pane.title;
  const leftLabel = paneStyle?.leftLabel ?? pane.leftLabel;
  const rightLabel = paneStyle?.rightLabel ?? pane.rightLabel;
  const xLabel = paneStyle?.xLabel ?? pane.xLabel;
  const height = paneStyle?.height ?? pane.height;

  return (
    <Card size="sm" data-demo-pane-card={pane.id}>
      <CardHeader>
        <CardTitle className="flex min-w-0 items-center gap-2">
          <span className="grid size-7 place-items-center text-slate-500">
            <GripVertical className="h-4 w-4" aria-hidden="true" />
          </span>
          <span className="truncate">{title}</span>
        </CardTitle>
        <CardDescription>{pane.id}</CardDescription>
        <CardAction>
          {pane.removable ? (
            <Button
              aria-label={`Remove ${title} pane`}
              size="icon"
              type="button"
              variant="ghost"
              onClick={() => removePaneView(pane.id)}
          >
              <Trash2 className="h-4 w-4" aria-hidden="true" />
            </Button>
          ) : (
            <Badge variant="outline">Base</Badge>
          )}
        </CardAction>
      </CardHeader>
      <CardContent className="grid gap-2 sm:grid-cols-2">
        <Field label="Title">
          <Input
            aria-label={`${pane.id} pane title`}
            value={title}
            onChange={(event) => updatePaneStyle(pane.id, { title: event.currentTarget.value })}
          />
        </Field>
        <Field label="Height">
          <Input
            aria-label={`${pane.id} pane height`}
            inputMode="numeric"
            type="number"
            value={height}
            onChange={(event) => {
              const next = Number(event.currentTarget.value);
              updatePaneStyle(pane.id, {
                height: Number.isFinite(next) ? Math.max(1, next) : height,
              });
            }}
          />
        </Field>
        <Field label="Left label">
          <Input
            aria-label={`${pane.id} pane left label`}
            value={leftLabel}
            onChange={(event) =>
              updatePaneStyle(pane.id, { leftLabel: event.currentTarget.value })
            }
          />
        </Field>
        <Field label="Right label">
          <Input
            aria-label={`${pane.id} pane right label`}
            value={rightLabel}
            onChange={(event) =>
              updatePaneStyle(pane.id, { rightLabel: event.currentTarget.value })
            }
          />
        </Field>
        <Field className="sm:col-span-2" label="X label">
          <Input
            aria-label={`${pane.id} pane x label`}
            value={xLabel}
            onChange={(event) => updatePaneStyle(pane.id, { xLabel: event.currentTarget.value })}
          />
        </Field>
      </CardContent>
    </Card>
  );
}

function PanelHeader({ icon, title }: { readonly icon: ReactNode; readonly title: string }) {
  return (
    <div className="flex items-center gap-2 text-sm font-semibold text-slate-800">
      {icon}
      {title}
    </div>
  );
}

function StatusBadges({
  chart,
  renderedPointCount,
}: {
  readonly chart: KvickChartReactInstance<DemoRow>;
  readonly renderedPointCount: number | undefined;
}) {
  return (
    <>
      <StatusBadge ready={chart.status.coreStatus === "ready"}>
        core {chart.status.coreStatus}
      </StatusBadge>
      <StatusBadge ready={chart.status.surfaceStatus === "ready"}>
        surface {chart.status.surfaceStatus}
      </StatusBadge>
      <StatusBadge ready={chart.status.renderStatus === "rendered"}>
        render {chart.status.renderStatus}
      </StatusBadge>
      <Badge
        data-rendered-points={renderedPointCount ?? undefined}
        variant="outline"
        className="rendered-points-meter h-8 border-slate-300 bg-white text-slate-700"
      >
        points {formatRenderedPointCount(renderedPointCount)}
      </Badge>
    </>
  );
}

function StatusBadge({ ready, children }: { readonly ready: boolean; readonly children: ReactNode }) {
  return (
    <Badge
      variant="outline"
      className={cn(
        "h-8",
        ready
          ? "border-teal-300 bg-teal-50 text-teal-800"
          : "border-amber-300 bg-amber-50 text-amber-800",
      )}
    >
      {children}
    </Badge>
  );
}

function Field({
  label,
  children,
  className,
}: {
  readonly label: string;
  readonly children: ReactNode;
  readonly className?: string;
}) {
  return (
    <div className={cn("grid gap-1.5", className)}>
      <Label className="text-xs text-slate-600">{label}</Label>
      {children}
    </div>
  );
}

const PANE_DROP_ID_PREFIX = "pane-drop:";

function paneDropId(dropIndex: number): string {
  return `${PANE_DROP_ID_PREFIX}${dropIndex}`;
}

function paneDropIndexFromId(id: UniqueIdentifier | undefined): number | undefined {
  if (typeof id !== "string" || !id.startsWith(PANE_DROP_ID_PREFIX)) {
    return undefined;
  }
  const index = Number(id.slice(PANE_DROP_ID_PREFIX.length));
  return Number.isInteger(index) && index >= 0 ? index : undefined;
}

function capturePaneDragSnapshot(
  root: HTMLDivElement | null,
  paneId: string,
  paneStyles: Record<string, DemoPaneStyle>,
): DemoPaneDragSnapshot {
  const pane = root?.querySelector<HTMLElement>(`[data-demo-pane-id="${cssEscape(paneId)}"]`);
  const rect = pane?.getBoundingClientRect();
  return {
    id: paneId,
    title: paneLabel(paneId, paneStyles),
    imageUrl: root && pane && rect ? capturePaneCanvasImage(root, rect) : undefined,
    width: rect?.width ?? 360,
    height: rect?.height ?? 220,
  };
}

function capturePaneCanvasImage(
  root: HTMLDivElement,
  paneRect: DOMRect,
): string | undefined {
  const canvas = root.querySelector("canvas");
  if (!(canvas instanceof HTMLCanvasElement)) {
    return undefined;
  }
  const canvasRect = canvas.getBoundingClientRect();
  if (canvasRect.width <= 0 || canvasRect.height <= 0) {
    return undefined;
  }

  const sourceScaleX = canvas.width / canvasRect.width;
  const sourceScaleY = canvas.height / canvasRect.height;
  const sourceX = Math.max(0, Math.floor((paneRect.left - canvasRect.left) * sourceScaleX));
  const sourceY = Math.max(0, Math.floor((paneRect.top - canvasRect.top) * sourceScaleY));
  const sourceWidth = Math.max(
    1,
    Math.min(canvas.width - sourceX, Math.ceil(paneRect.width * sourceScaleX)),
  );
  const sourceHeight = Math.max(
    1,
    Math.min(canvas.height - sourceY, Math.ceil(paneRect.height * sourceScaleY)),
  );
  const scale = Math.min(1, 560 / Math.max(1, paneRect.width));
  const copy = document.createElement("canvas");
  copy.width = Math.max(1, Math.floor(paneRect.width * scale));
  copy.height = Math.max(1, Math.floor(paneRect.height * scale));
  const context = copy.getContext("2d");
  if (!context) {
    return undefined;
  }

  try {
    context.drawImage(
      canvas,
      sourceX,
      sourceY,
      sourceWidth,
      sourceHeight,
      0,
      0,
      copy.width,
      copy.height,
    );
    return copy.toDataURL("image/png");
  } catch {
    return undefined;
  }
}

function cssEscape(value: string): string {
  return typeof CSS !== "undefined" && "escape" in CSS ? CSS.escape(value) : value;
}

function buildPaneViews(
  chart: KvickChartReactInstance<DemoRow>,
  paneOrder: readonly string[],
  paneStyles: Record<string, DemoPaneStyle>,
): readonly DemoPaneView[] {
  return orderedPaneIds(chart.model.paneOrder, paneOrder)
    .map((paneId) => {
      const pane = chart.model.panesById.get(paneId);
      if (!pane) {
        return undefined;
      }
      const yAxes = pane.yAxes
        .map((axisId) => chart.model.axesById.get(axisId))
        .filter((axis) => axis !== undefined)
        .filter(
          (axis) => axis.dimension === "y" && demoAxisVisibleForPresentation(chart, axis),
        );
      const xAxes = pane.xAxes
        .map((axisId) => chart.model.axesById.get(axisId))
        .filter((axis) => axis !== undefined)
        .filter(
          (axis) => axis.dimension === "x" && demoAxisVisibleForPresentation(chart, axis),
        );
      const style = paneStyles[paneId];
      const defaultTitle = paneId === "main" ? "Main workspace" : axisLabel(paneId);
      return {
        id: paneId,
        xAxisIds: xAxes.map((axis) => axis.id),
        yAxisIds: yAxes.map((axis) => axis.id),
        yAxisLabels: yAxes.map((axis) => ({
          axisId: axis.id,
          color: axisTextColor(chart, paneId, axis.id),
          side: axis.side === "right" ? "right" : "left",
          text: axisTitleText(axis),
        })),
        title: style?.title ?? defaultTitle,
        leftLabel: style?.leftLabel ?? paneSideLabel(yAxes, "left"),
        rightLabel: style?.rightLabel ?? paneSideLabel(yAxes, "right"),
        xLabel: style?.xLabel ?? paneXAxisLabel(xAxes),
        height: style?.height ?? (paneId === "main" ? 420 : 300),
        removable: paneId !== "main",
      } satisfies DemoPaneView;
    })
    .filter((pane) => pane !== undefined);
}

function demoAxisVisibleForPresentation(
  chart: KvickChartReactInstance<DemoRow>,
  axis: DemoAxisView,
): boolean {
  return (
    axis.emptyVisibility !== "hide" ||
    (chart.resolvedStore.state.axisDomains?.[axis.id]?.contributors.length ?? 0) > 0
  );
}

function orderedPaneIds(modelOrder: readonly string[], paneOrder: readonly string[]): readonly string[] {
  const modelPaneIds = new Set(modelOrder);
  const ordered = paneOrder.filter((paneId) => modelPaneIds.has(paneId));
  for (const paneId of modelOrder) {
    if (!ordered.includes(paneId)) {
      ordered.push(paneId);
    }
  }
  return ordered;
}

function addPaneToOrder(paneOrder: readonly string[], paneId: string): readonly string[] {
  if (paneOrder.includes(paneId)) {
    return paneOrder;
  }
  return [...paneOrder, paneId];
}

function reorderPaneIdsToIndex(
  visiblePaneOrder: readonly string[],
  currentPaneOrder: readonly string[],
  sourcePaneId: string,
  dropIndex: number,
): readonly string[] {
  if (!visiblePaneOrder.includes(sourcePaneId)) {
    return currentPaneOrder;
  }
  const nextVisibleOrder = visiblePaneOrder.filter((paneId) => paneId !== sourcePaneId);
  const boundedDropIndex = clamp(dropIndex, 0, nextVisibleOrder.length);
  nextVisibleOrder.splice(boundedDropIndex, 0, sourcePaneId);
  const hiddenPaneIds = currentPaneOrder.filter((paneId) => !nextVisibleOrder.includes(paneId));
  return [...nextVisibleOrder, ...hiddenPaneIds];
}

function paneSideLabel(
  axes: readonly DemoAxisView[],
  side: "left" | "right",
): string {
  const sideAxes = axes.filter((axis) => axis.side === side);
  if (sideAxes.length === 1 && side === "right" && sideAxes[0].unit) {
    return sideAxes[0].unit;
  }
  return sideAxes.map((axis) => axis.label ?? axisLabel(axis.id)).join(" / ");
}

function axisTitleText(axis: DemoAxisView): string {
  return axis.label ?? axisLabel(axis.id);
}

function axisTextColor(
  chart: KvickChartReactInstance<DemoRow>,
  paneId: string,
  axisId: string,
): string | undefined {
  const knownColor = AXIS_TEXT_COLORS[axisId] ?? inferredAxisTextColor(axisId);
  if (knownColor) {
    return knownColor;
  }
  const seriesIds = chart.model.seriesOrder.filter((seriesId) => {
    const series = chart.model.seriesById.get(seriesId) as
      | { readonly pane?: string; readonly yAxis?: string }
      | undefined;
    return series?.pane === paneId && series.yAxis === axisId;
  });
  const preferredSeriesId = seriesIds.find((seriesId) => BASE_SERIES_IDS.has(seriesId)) ?? seriesIds[0];
  if (!preferredSeriesId) {
    return undefined;
  }
  return rendererColorToCss(
    chart.resolvedAtoms.seriesStyles.get()[preferredSeriesId]?.color,
  );
}

function inferredAxisTextColor(axisId: string): string | undefined {
  const normalized = axisId.toLowerCase();
  if (normalized.includes("pressure")) {
    return "#059669";
  }
  if (normalized.includes("power")) {
    return "#d97706";
  }
  if (normalized.includes("temperature")) {
    return "#2563eb";
  }
  return undefined;
}

function rendererColorToCss(value: unknown): string | undefined {
  if (!Array.isArray(value) || value.length < 3) {
    return undefined;
  }
  const [red, green, blue] = value;
  if (typeof red !== "number" || typeof green !== "number" || typeof blue !== "number") {
    return undefined;
  }
  return `rgb(${rendererColorChannel(red)}, ${rendererColorChannel(green)}, ${rendererColorChannel(blue)})`;
}

function rendererColorChannel(value: number): number {
  return Math.round(clamp(value, 0, 1) * 255);
}

function paneXAxisLabel(axes: readonly DemoAxisView[]): string {
  const axis = axes[0];
  return axis?.label ?? "Time";
}

function frameRawPointCount(frame: RendererFrameResult): number | undefined {
  const stats = objectRecord(frame.stats);
  const renderer = objectRecord(stats?.renderer);
  const rawPoints = renderer?.rawPoints;
  return typeof rawPoints === "number" && Number.isFinite(rawPoints)
    ? Math.round(rawPoints)
    : undefined;
}

function formatRenderedPointCount(value: number | undefined): string {
  return value === undefined ? "-" : value.toLocaleString("en");
}

function paneLabel(paneId: string, paneStyles: Record<string, DemoPaneStyle>): string {
  return paneStyles[paneId]?.title ?? axisLabel(paneId);
}

function demoPaneSourceIds(): readonly DemoPaneSourceId[] {
  return ["temperature1", "temperature2", "pressure", "power"];
}

function writeFrameDataset(root: HTMLDivElement | null, frame: RendererFrameResult): void {
  if (!root) {
    return;
  }
  const stats = objectRecord(frame.stats);
  const renderer = objectRecord(stats?.renderer);
  root.dataset.frameRendered = String(frame.rendered);
  writeDatasetValue(root, "frameBackend", stringValue(stats?.backend));
  writeDatasetValue(root, "framePath", stringValue(renderer?.path));
  writeDatasetValue(root, "frameRenderMs", numberValue(stats?.renderMs));
  writeDatasetValue(root, "frameRendererTotalMs", numberValue(renderer?.totalMs));
  writeDatasetValue(root, "frameSceneBuildMs", numberValue(renderer?.sceneBuildMs));
  writeDatasetValue(root, "frameLineSegments", numberValue(renderer?.lineSegments));
  writeDatasetValue(root, "frameRawPoints", numberValue(renderer?.rawPoints));
}

function writeDatasetValue(root: HTMLDivElement, key: string, value: string | undefined): void {
  if (value === undefined) {
    delete root.dataset[key];
    return;
  }
  root.dataset[key] = value;
}

function objectRecord(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === "object" ? (value as Record<string, unknown>) : undefined;
}

function stringValue(value: unknown): string | undefined {
  return typeof value === "string" ? value : undefined;
}

function numberValue(value: unknown): string | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value.toFixed(3) : undefined;
}

function formatStatusError(error: unknown): string | undefined {
  if (!error || typeof error !== "object") {
    return undefined;
  }
  const record = error as {
    readonly cause?: unknown;
    readonly code?: unknown;
    readonly message?: unknown;
  };
  const cause = objectRecord(record.cause);
  const causeText =
    record.cause === undefined ? undefined : String(record.cause);
  return [
    typeof record.code === "string" ? record.code : undefined,
    typeof record.message === "string" ? record.message : undefined,
    typeof cause?.message === "string" ? cause.message : undefined,
    causeText && causeText !== "[object Object]" ? causeText : undefined,
  ]
    .filter((value): value is string => Boolean(value))
    .join(": ") || undefined;
}

function formatAxisDomainLabel(domain: AxisDomainState | undefined): string {
  if (!domain || domain.source === "data") {
    return "data";
  }
  return formatDomain("timeAxis", domain.domain);
}

function formatDomain(axisId: string, domain: readonly [number, number]): string {
  if (axisId === "timeAxis") {
    const format = new Intl.DateTimeFormat("en", {
      hour: "2-digit",
      minute: "2-digit",
      timeZone: "UTC",
    });
    return `${format.format(domain[0])}-${format.format(domain[1])}`;
  }
  return `${formatHoverValue(domain[0])}-${formatHoverValue(domain[1])}`;
}

function axisLabel(axisId: string): string {
  return axisId
    .replace(/Axis$/, "")
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/^./, (char) => char.toUpperCase());
}

function defaultDataShape(revision = 0): DemoDataShape {
  return {
    temperature1Length: INITIAL_SAMPLE_COUNT,
    temperature2Length: INITIAL_SAMPLE_COUNT,
    pressureLength: INITIAL_SAMPLE_COUNT,
    powerLength: INITIAL_SAMPLE_COUNT,
    revision,
  };
}

function buildDemoData(shape: DemoDataShape): ColumnData<DemoRow> {
  return {
    timeTemperature1: timeRange(shape.temperature1Length),
    timeTemperature2: timeRange(shape.temperature2Length),
    timePressure: timeRange(shape.pressureLength),
    timePower: timeRange(shape.powerLength),
    temperature1: buildTemperature1Column(0, shape.temperature1Length, shape.revision),
    temperature2: buildTemperature2Column(0, shape.temperature2Length, shape.revision),
    pressure: numericColumn(shape.pressureLength, (index) => {
      const t = index / 12;
      return 7 + Math.sin(t * 0.35 + shape.revision * 0.08) * 0.6;
    }),
    power: numericColumn(shape.powerLength, (index) => {
      const t = index / 12;
      return 42 + Math.cos(t * 0.5 + shape.revision * 0.1) * 8;
    }),
  };
}

function timeRange(length: number) {
  return rangeField({ start: START_TIME_MS, step: STEP_TIME_MS, length });
}

function buildTemperature1Column(
  startIndex: number,
  length: number,
  revision: number,
): Float64Array {
  return numericColumn(length, (offset) => {
    const t = (startIndex + offset) / 12;
    return 22 + Math.sin(t + revision * 0.22) * 4 + Math.cos(t * 0.2) * 0.8;
  });
}

function buildTemperature2Column(
  startIndex: number,
  length: number,
  revision: number,
): Float64Array {
  return numericColumn(length, (offset) => {
    const t = (startIndex + offset) / 12;
    return 20 + Math.cos(t * 0.7 + revision * 0.16) * 3;
  });
}

function numericColumn(length: number, valueAt: (index: number) => number): Float64Array {
  const values = new Float64Array(length);
  for (let index = 0; index < length; index += 1) {
    values[index] = valueAt(index);
  }
  return values;
}

function HoverOverlay({
  chart,
  guide,
  paneId,
}: {
  readonly chart: KvickChartReactInstance<DemoRow>;
  readonly guide: HoverGuide;
  readonly paneId: string;
}) {
  const inspection = useChartInspection();
  const renderInput = useChartData();
  const hover = inspection.result;
  const rect = renderInput?.plotRects.find((plotRect) => plotRect.paneId === paneId);
  if (!hover.active || !renderInput || !rect || rect.width <= 0 || rect.height <= 0) {
    return (
      <div
        className="hover-overlay pointer-events-none absolute inset-0 z-[2]"
        aria-hidden="true"
      />
    );
  }

  const x = clamp(hover.canvasX - rect.x, 0, rect.width);
  const items = hover.items.filter((item) => item.paneId === paneId);
  if (items.length === 0) {
    return (
      <div
        className="hover-overlay pointer-events-none absolute inset-0 z-[2]"
        aria-hidden="true"
      />
    );
  }
  const y = clamp(
    hoverItemCanvasY(items[0], rect, renderInput) ?? hover.canvasY - rect.y,
    0,
    rect.height,
  );

  return (
    <div
      className="hover-overlay pointer-events-none absolute inset-0 z-[2]"
      data-hover-guide={guide}
      data-pinned={inspection.pinned ? "true" : "false"}
    >
      {guide === "cross" || guide === "vertical" ? (
        <div
          aria-hidden="true"
          className="hover-line vertical absolute bottom-0 top-0 w-px bg-teal-800/40"
          style={{ left: x }}
        />
      ) : null}
      {guide === "cross" || guide === "horizontal" ? (
        <div
          aria-hidden="true"
          className="hover-line horizontal absolute left-0 right-0 h-px bg-teal-800/40"
          style={{ top: y }}
        />
      ) : null}
      {guide !== "none" ? (
        <div
          aria-hidden="true"
          className="hover-anchor absolute h-[9px] w-[9px] -translate-x-1/2 -translate-y-1/2 border-2 border-teal-800 bg-white"
          style={{ left: x, top: y }}
        />
      ) : null}
      <div
        aria-label={inspection.pinned ? "Pinned chart reading" : undefined}
        aria-live={inspection.pinned ? "polite" : undefined}
        className={cn(
          "hover-readout absolute max-h-40 w-52 overflow-auto border border-slate-300 bg-white/95 p-2 text-slate-950 shadow-lg",
          inspection.pinned ? "pointer-events-auto" : "pointer-events-none",
        )}
        onPointerLeave={() => inspection.setEmphasizedSeries(undefined)}
        role={inspection.pinned ? "group" : "tooltip"}
        style={readoutPosition(x, y, rect)}
      >
        <div className="flex items-start justify-between gap-2">
          <div className="hover-time text-xs font-bold leading-tight">
            {formatHoverTime(hover.x)}
          </div>
          {inspection.pinned ? (
            <button
              aria-label="Unpin chart reading"
              className="rounded px-1 text-slate-500 outline-none hover:bg-slate-100 focus-visible:ring-2 focus-visible:ring-teal-600"
              onClick={(event) => {
                const surface = event.currentTarget
                  .closest(".chart-root")
                  ?.querySelector<HTMLCanvasElement>("canvas");
                inspection.setEmphasizedSeries(undefined);
                inspection.clearPinned();
                surface?.focus({ preventScroll: true });
              }}
              type="button"
            >
              ×
            </button>
          ) : null}
        </div>
        <div className="hover-series mt-1.5 grid gap-1">
          {items.map((item) => {
            const axis = renderInput.definition.axes.find(
              (candidate) => candidate.id === item.yAxisId,
            );
            const content = (
              <>
                <span className="min-w-0 truncate text-slate-500">
                  {seriesLabel(chart, item.seriesId)}
                </span>
                <strong className="font-bold text-slate-950">
                  {formatHoverValue(item.y)}
                  {axis?.unit ? ` ${axis.unit}` : ""}
                </strong>
              </>
            );
            return inspection.pinned ? (
              <button
                aria-label={`Highlight ${seriesLabel(chart, item.seriesId)}`}
                className={cn(
                  "hover-row grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-2.5 rounded-sm text-left text-xs leading-tight outline-none focus-visible:ring-2 focus-visible:ring-teal-600",
                  inspection.emphasizedSeriesId &&
                    inspection.emphasizedSeriesId !== item.seriesId &&
                    "opacity-40",
                )}
                data-emphasized={
                  inspection.emphasizedSeriesId === item.seriesId ? "true" : "false"
                }
                key={`${item.seriesId}:${item.index}`}
                onBlur={() => inspection.setEmphasizedSeries(undefined)}
                onClick={() => inspection.setEmphasizedSeries(item.seriesId)}
                onFocus={() => inspection.setEmphasizedSeries(item.seriesId)}
                onPointerEnter={() => inspection.setEmphasizedSeries(item.seriesId)}
                onPointerLeave={() => inspection.setEmphasizedSeries(undefined)}
                type="button"
              >
                {content}
              </button>
            ) : (
              <div
                className="hover-row grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-2.5 text-xs leading-tight"
                key={`${item.seriesId}:${item.index}`}
              >
                {content}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

function hoverItemCanvasY(
  item: RendererPickItem,
  rect: RendererPlotRect,
  input: RendererInput,
): number | undefined {
  const axis = input.definition.axes.find((candidate) => candidate.id === item.yAxisId);
  const domain = input.axisDomains[item.yAxisId]?.domain;
  if (!axis || axis.dimension !== "y" || !domain || !isFiniteDomain(domain)) {
    return undefined;
  }
  const span = domain[1] - domain[0];
  if (span <= 0) {
    return undefined;
  }
  return rect.height - ((item.y - domain[0]) / span) * rect.height;
}

function isFiniteDomain(domain: readonly [number, number]): boolean {
  return (
    Number.isFinite(domain[0]) &&
    Number.isFinite(domain[1]) &&
    domain[0] < domain[1]
  );
}

function readoutPosition(
  x: number,
  y: number,
  rect: RendererPlotRect,
): { readonly left?: number; readonly right?: number; readonly top?: number; readonly bottom?: number } {
  const nearRight = x > rect.width - 210;
  const nearBottom = y > rect.height - 132;
  return {
    left: nearRight ? undefined : x + 12,
    right: nearRight ? rect.width - x + 12 : undefined,
    top: nearBottom ? undefined : y + 12,
    bottom: nearBottom ? rect.height - y + 12 : undefined,
  };
}

function formatHoverTime(value: number): string {
  return new Intl.DateTimeFormat("en", {
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "UTC",
  }).format(value);
}

function formatHoverValue(value: number): string {
  return Number.isFinite(value) ? value.toLocaleString("en", { maximumFractionDigits: 2 }) : "-";
}

function seriesLabel(
  chart: KvickChartReactInstance<DemoRow>,
  seriesId: string,
): string {
  return chart.model.seriesById.get(seriesId)?.label ?? seriesId.replace(/([a-z])([0-9])/g, "$1 $2");
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}
