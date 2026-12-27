import { describe, expect, test, vi } from "vite-plus/test";

import { createLatestTaskController } from "../src/controllers/latest-task-controller";

function deferred(): {
  readonly promise: Promise<void>;
  readonly resolve: () => void;
} {
  let resolve!: () => void;
  const promise = new Promise<void>((next) => {
    resolve = next;
  });
  return { promise, resolve };
}

async function flushPromises(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
}

describe("latest task controller", () => {
  test("runs one task at a time and keeps only the latest waiting task", async () => {
    const first = deferred();
    const runs: number[] = [];
    const currentChecks: Array<() => boolean> = [];
    const controller = createLatestTaskController({ onError: vi.fn() });

    controller.schedule(async ({ isCurrent }) => {
      runs.push(1);
      currentChecks.push(isCurrent);
      await first.promise;
    });
    controller.schedule(() => {
      runs.push(2);
    });
    controller.schedule(() => {
      runs.push(3);
    });

    expect(runs).toEqual([1]);
    expect(currentChecks[0]?.()).toBe(false);
    first.resolve();
    await flushPromises();

    expect(runs).toEqual([1, 3]);
    expect(controller.isIdle()).toBe(true);
  });

  test("cancel invalidates running work, drops waiting work, and drops its error", async () => {
    const first = deferred();
    const onError = vi.fn();
    const controller = createLatestTaskController({ onError });
    let runningIsCurrent = true;
    const skipped = vi.fn();

    controller.schedule(async ({ isCurrent }) => {
      await first.promise;
      runningIsCurrent = isCurrent();
      throw new Error("failed task");
    });
    controller.schedule(skipped);
    controller.cancel();
    first.resolve();
    await flushPromises();

    expect(runningIsCurrent).toBe(false);
    expect(skipped).not.toHaveBeenCalled();
    expect(onError).not.toHaveBeenCalled();
    expect(controller.isIdle()).toBe(true);

    controller.schedule(() => {
      throw new Error("failed task");
    });
    expect(onError).toHaveBeenCalledWith(expect.objectContaining({ message: "failed task" }));
  });
});


test("queued updates preserve active work, while cancellation revokes it", async () => {
  const first = deferred();
  const controller = createLatestTaskController({ onError: vi.fn() });
  let active!: () => boolean;
  controller.schedule(async ({ isActive }) => { active = isActive; await first.promise; });
  controller.schedule(() => {});
  expect(active()).toBe(true);
  controller.cancel();
  expect(active()).toBe(false);
  first.resolve();
  await vi.waitFor(() => expect(controller.isIdle()).toBe(true));
});
