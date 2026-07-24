export type LatestTaskContext = {
  readonly revision: number;
  readonly isCurrent: () => boolean;
};

export type LatestTask = (context: LatestTaskContext) => void | Promise<void>;

export type LatestTaskController = {
  readonly schedule: (task: LatestTask) => number;
  readonly cancel: () => void;
  readonly isIdle: () => boolean;
};

export function createLatestTaskController(options: {
  readonly onError?: (error: unknown) => void;
} = {}): LatestTaskController {
  let revision = 0;
  let running = false;
  let pending: { readonly revision: number; readonly task: LatestTask } | undefined;

  const drain = async (): Promise<void> => {
    if (running || !pending) {
      return;
    }
    running = true;
    const next = pending;
    pending = undefined;
    try {
      await next.task({
        revision: next.revision,
        isCurrent: () => revision === next.revision,
      });
    } catch (error) {
      options.onError?.(error);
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
      return revision;
    },
    cancel: () => {
      revision += 1;
      pending = undefined;
    },
    isIdle: () => !running && !pending,
  };
}
