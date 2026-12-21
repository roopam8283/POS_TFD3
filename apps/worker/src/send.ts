import net from "node:net";

const DEFAULT_TIMEOUT_MS = 3000;

export type SendTarget = {
  host: string;
  port: number;
  timeoutMs?: number;
};

/** Send bytes to a network printer. Times out so a dead printer cannot hang. */
export function sendToPrinter(
  target: SendTarget,
  payload: Buffer,
): Promise<void> {
  const timeoutMs = target.timeoutMs ?? DEFAULT_TIMEOUT_MS;

  return new Promise((resolve, reject) => {
    const socket = new net.Socket();
    let settled = false;

    const finish = (error?: Error) => {
      if (settled) {
        return;
      }
      settled = true;
      socket.destroy();
      if (error) {
        reject(error);
        return;
      }
      resolve();
    };

    socket.setTimeout(timeoutMs);
    socket.once("timeout", () => {
      finish(new Error(`Printer timeout ${target.host}:${target.port}`));
    });
    socket.once("error", (error) => {
      finish(error);
    });
    socket.connect(target.port, target.host, () => {
      socket.write(payload, (error) => {
        if (error) {
          finish(error);
          return;
        }
        socket.end(() => finish());
      });
    });
  });
}
