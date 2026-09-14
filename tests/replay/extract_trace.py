#!/usr/bin/env python3
"""Recover delivered chart input coordinates/cadence from a DevTools trace.

Wheel deltas/buttons are not recorded by Chrome's standard trace categories.
They are supplied explicitly, and marked as inferred in the output.
"""

import argparse
import bisect
import collections
import gzip
import hashlib
import json
import math
from pathlib import Path


def extract(events, wheel_deltas, canvas_bounds=None):
    hits = [e for e in events if e["name"] == "HitTest" and "endData" in e.get("args", {})]
    canvases = collections.Counter(
        (e["pid"], e["args"]["endData"].get("nodeId"))
        for e in hits
        if e["args"]["endData"].get("nodeName", "").startswith("CANVAS")
    )
    if not canvases:
        raise ValueError("Trace contains no canvas hit-test coordinates")
    pid, node = canvases.most_common(1)[0][0]
    hits = sorted((e for e in hits if e["pid"] == pid), key=lambda e: e["ts"])
    times = [e["ts"] for e in hits]
    viewport = next(
        (
            e["args"]["data"]["viewport_rect"]
            for e in events
            if e["name"] == "PaintTimingVisualizer::Viewport" and e["pid"] == pid
        ),
        None,
    )
    if viewport is None:
        raise ValueError("Trace lacks viewport dimensions")
    width, height = max(viewport[::2]), max(viewport[1::2])
    left, top, w, h = canvas_bounds or (0, 0, width, height)
    handlers = sorted(
        (
            e
            for e in events
            if e["name"] == "WidgetBaseInputHandler::OnHandleInputEvent"
            and e["pid"] == pid
            and e.get("ph") == "X"
        ),
        key=lambda e: e["ts"],
    )
    output = []
    last_point = None
    pressed = False
    wheel_group = -1
    last_wheel = -1e20
    omitted = collections.Counter()
    inferred_release = False
    names = {"MouseMove": "move", "MouseWheel": "wheel", "MouseDown": "down", "MouseUp": "up"}
    for handler in handlers:
        kind = names.get(handler.get("args", {}).get("event"))
        if kind is None:
            continue
        first = bisect.bisect_left(times, handler["ts"])
        candidates = [
            e
            for e in hits[first : bisect.bisect_right(times, handler["ts"] + handler["dur"])]
            if e["tid"] == handler["tid"]
        ]
        hit = next(
            (
                e["args"]["endData"]
                for e in candidates
                if e["args"]["endData"].get("nodeId") == node
            ),
            None,
        )
        if hit:
            last_point = [(hit["x"] - left) / w, (hit["y"] - top) / h]
        elif kind == "up" and pressed and last_point:
            inferred_release = True  # Release uses the last recovered position.
        else:
            omitted[kind] += 1
            continue
        if kind == "down":
            pressed = True
        if kind == "up":
            if not pressed:
                omitted["unpairedUp"] += 1
                continue
            pressed = False
        event = {
            "at": handler["ts"] / 1000,
            "type": kind,
            "x": last_point[0],
            "y": last_point[1],
            "buttons": int(pressed),
        }
        if kind == "wheel":
            if handler["ts"] - last_wheel > 350_000:
                wheel_group += 1
            last_wheel = handler["ts"]
            event.update(
                deltaX=0,
                deltaY=wheel_deltas[wheel_group % len(wheel_deltas)],
                deltaMode=0,
                wheelGroup=wheel_group,
            )
        if kind in ("up", "down"):
            event["button"] = 0
        output.append(event)
    if not output:
        raise ValueError("No chart handlers could be matched to hit tests")
    start = output[0]["at"]
    for event in output:
        event["at"] = round(event["at"] - start, 3)
    if pressed:
        inferred_release = True
        output.append(
            {**output[-1], "at": output[-1]["at"] + 1, "type": "up", "buttons": 0, "button": 0}
        )
    interaction = {
        "provenance": {
            "kind": "reconstructed",
            "timing": "delivered renderer input handlers",
            "coordinates": "canvas-relative with supplied bounds"
            if canvas_bounds
            else "viewport-relative mapped onto replay canvas",
            "inferred": (
                ["pointer release position or missing release"] if inferred_release else []
            )
            + ["wheel deltas and direction", "left mouse button", "no keyboard modifiers"]
            + ([] if canvas_bounds else ["canvas placement; original bounds absent from trace"]),
            "wheelDeltas": wheel_deltas,
            "wheelGroupGapMs": 350,
            "canvasNodeId": node,
            "omittedHandlers": dict(omitted),
        },
        "viewport": {"width": width, "height": height},
        "deviceScaleFactor": next(
            e["args"]["data"].get("dpr", 1)
            for e in events
            if e["name"] == "PaintTimingVisualizer::Viewport" and e["pid"] == pid
        ),
        "events": output,
    }
    return {
        "schema": "kvickchart-replay/2",
        "id": "reconstructed-chart",
        "title": "Reconstructed chart interaction",
        "runs": ["performance"],
        "provenance": interaction["provenance"],
        "viewport": {
            **interaction["viewport"],
            "deviceScaleFactor": interaction["deviceScaleFactor"],
        },
        "fixture": {
            "kind": "dense",
            "series": 623,
            "samples": 10080,
            "width": max(400, width - 48),
            "height": 560,
        },
        "phases": [
            {
                "name": "recorded-interaction",
                "events": interaction["events"],
                "expect": {"rendered": True, "minLineSegments": 1},
            }
        ],
        "budgets": {
            "dispatchP95Ms": 25,
            "workerTaskMaxMs": 50,
            "requests": {"pick": {"p95Ms": 150}},
        },
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("trace", type=Path)
    parser.add_argument("--out", required=True, type=Path)
    parser.add_argument("--id", default="reconstructed-chart")
    parser.add_argument(
        "--wheel-deltas",
        default="-80,80",
        help="Comma-separated deltas cycled across wheel bursts; inferred, not recovered",
    )
    parser.add_argument(
        "--canvas-bounds", help="Optional measured x,y,width,height in source viewport CSS pixels"
    )
    args = parser.parse_args()
    opener = gzip.open if args.trace.suffix == ".gz" else open
    with opener(args.trace, "rt") as handle:
        source = json.load(handle)
    deltas = [float(v) for v in args.wheel_deltas.split(",")]
    bounds = tuple(float(v) for v in args.canvas_bounds.split(",")) if args.canvas_bounds else None
    if not deltas or not all(v and abs(v) < 10000 for v in deltas):
        parser.error("wheel deltas must be finite, nonzero pixel deltas below 10000")
    if bounds and (
        len(bounds) != 4
        or not all(math.isfinite(v) for v in bounds)
        or bounds[2] <= 0
        or bounds[3] <= 0
    ):
        parser.error("canvas bounds need x,y and positive width,height")
    result = extract(source["traceEvents"], deltas, bounds)
    result["id"] = args.id
    result["provenance"].update(
        trace=args.trace.name, sha256=hashlib.sha256(args.trace.read_bytes()).hexdigest()
    )
    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_text(json.dumps(result, indent=2) + "\n")
    print(
        json.dumps(
            {
                "output": str(args.out),
                "events": len(result["phases"][0]["events"]),
                "durationMs": result["phases"][0]["events"][-1]["at"],
                "counts": dict(
                    collections.Counter(e["type"] for e in result["phases"][0]["events"])
                ),
                "inferred": result["provenance"]["inferred"],
            },
            indent=2,
        )
    )


if __name__ == "__main__":
    main()
