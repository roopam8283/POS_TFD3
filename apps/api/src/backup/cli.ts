import { loadBackupSettings } from "./config.js";
import { restoreBackup } from "./restore.js";
import { runBackup } from "./run.js";

async function main(): Promise<void> {
  const settings = loadBackupSettings();
  const [command, filePath, targetDatabase] = process.argv.slice(2);
  if (command === "restore") {
    if (!filePath || !targetDatabase) {
      throw new Error("Usage: restore <backup-file> <new-database-name>");
    }
    const counts = await restoreBackup({
      settings,
      filePath,
      targetDatabase,
    });
    console.log(`Restored into ${targetDatabase}`);
    console.log(JSON.stringify(counts));
    return;
  }

  const result = await runBackup(settings);
  console.log(`Backup written to ${result.filePath}`);
  console.log(JSON.stringify(result.counts));
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
