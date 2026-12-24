import type { PrismaClient, Printer, PrintJob } from "@pos/db";
import { encodeDocument, encodeEscPos, type RenderDocument } from "./escpos.js";
import { sendToPrinter } from "./send.js";

const MAX_ATTEMPTS = 3;
const RETRY_WAIT_MS = 200;

export type SendFn = (
  host: string,
  port: number,
  payload: Buffer,
) => Promise<void>;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

async function defaultSend(
  host: string,
  port: number,
  payload: Buffer,
): Promise<void> {
  await sendToPrinter({ host, port }, payload);
}

/** Process one queued job for a printer, retrying up to 3 times. */
export async function processJob(
  prisma: PrismaClient,
  job: PrintJob,
  printer: Printer,
  send: SendFn = defaultSend,
  retryWaitMs = RETRY_WAIT_MS,
): Promise<void> {
  await prisma.printJob.update({
    where: { id: job.id },
    data: { status: "printing" },
  });

  let lastError = "Unknown print error";
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
    try {
      if (printer.connectionType !== "network" || !printer.ipAddress) {
        throw new Error("Only network printers are supported in this step");
      }
      const document = job.renderDocument as RenderDocument | null;
      const bytes =
        document && Array.isArray(document.parts)
          ? encodeDocument(document, { openDrawer: job.openDrawer })
          : encodeEscPos(job.renderedText, {
              openDrawer: job.openDrawer,
            });
      await send(printer.ipAddress, printer.port, bytes);
      await prisma.printJob.update({
        where: { id: job.id },
        data: {
          status: "printed",
          attempts: attempt,
          lastError: null,
        },
      });
      return;
    } catch (error) {
      lastError = error instanceof Error ? error.message : "Print failed";
      await prisma.printJob.update({
        where: { id: job.id },
        data: { attempts: attempt, lastError },
      });
      if (attempt < MAX_ATTEMPTS) {
        await sleep(retryWaitMs);
      }
    }
  }

  await prisma.printJob.update({
    where: { id: job.id },
    data: { status: "failed", lastError },
  });
}

/** Take the oldest queued job for each active printer and process it. */
export async function processQueueOnce(
  prisma: PrismaClient,
  send: SendFn = defaultSend,
  retryWaitMs = RETRY_WAIT_MS,
): Promise<number> {
  const printers = await prisma.printer.findMany({
    where: { isActive: true },
  });
  let processed = 0;

  for (const printer of printers) {
    const job = await prisma.printJob.findFirst({
      where: { printerId: printer.id, status: "queued" },
      orderBy: { createdAt: "asc" },
    });
    if (!job) {
      continue;
    }
    await processJob(prisma, job, printer, send, retryWaitMs);
    processed += 1;
  }

  return processed;
}
