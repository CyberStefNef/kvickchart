let channel: MessageChannel | undefined;
const pending: (() => void)[] = [];

/** Lets the worker handle the messages that came in the meantime. */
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
