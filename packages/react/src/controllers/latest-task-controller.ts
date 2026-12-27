export type LatestTaskContext = {
  readonly isCurrent: () => boolean;
  /** Remains active when newer work queues, but ends on explicit cancellation. */
  readonly isActive: () => boolean;
};

export type LatestTask = (context: LatestTaskContext) => void | Promise<void>;

export type LatestTaskController = {
  readonly schedule: (task: LatestTask) => void;
  readonly cancel: () => void;
  readonly isIdle: () => boolean;
};

export function createLatestTaskController(options: {
  /** Receives what a task throws, unless it was cancelled. */
  readonly onError: (error: unknown) => void;
}): LatestTaskController {
  let revision = 0;
  let running = false;
  let cancellation = 0;
  let pending: { readonly revision: number; readonly task: LatestTask } | undefined;

  const drain = async (): Promise<void> => {
    if (running || !pending) {
      return;
    }
    running = true;
    const next = pending;
    const activeCancellation = cancellation;
    pending = undefined;
    try {
      await next.task({
        isCurrent: () => revision === next.revision,
        isActive: () => cancellation === activeCancellation,
      });
    } catch (error) {
      if (cancellation === activeCancellation) options.onError(error);
    } finally {
      running = false;
      if (pending) {
        void drain();
      }
    }
  };

  return {
    schedule: (task) => {
      revision += 1;
      pending = { revision, task };
      void drain();
    },
    cancel: () => {
      cancellation += 1;
      revision += 1;
      pending = undefined;
    },
    isIdle: () => !running && !pending,
  };
}
