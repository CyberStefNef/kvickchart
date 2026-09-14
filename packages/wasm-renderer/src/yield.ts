let channel: MessageChannel | undefined;
const pending: (() => void)[] = [];

/** Give queued interaction messages a turn between structural refinement steps. */
export function yieldToRendererInput(): Promise<void> {
  channel ??= createChannel();
  return new Promise((resolve) => {
    pending.push(resolve);
    channel!.port2.postMessage(null);
  });
}

function createChannel(): MessageChannel {
  const result = new MessageChannel();
  result.port1.onmessage = () => pending.shift()?.();
  return result;
}
