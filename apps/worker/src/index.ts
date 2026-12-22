import { prisma } from "@pos/db";
import { startBackupSchedule } from "./backup.js";
import { processQueueOnce } from "./queue.js";

const POLL_MS = 500;

async function loop(): Promise<void> {
  for (;;) {
    try {
      await processQueueOnce(prisma);
    } catch (error) {
      console.error(error);
    }
    await new Promise((resolve) => {
      setTimeout(resolve, POLL_MS);
    });
  }
}

console.log("Print worker started.");
startBackupSchedule();
void loop();
