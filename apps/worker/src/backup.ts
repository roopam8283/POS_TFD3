import { spawn } from "node:child_process";
import path from "node:path";

const hour = Number(process.env.BACKUP_HOUR ?? 2);
const repoRoot = path.resolve(__dirname, "../../..");
let lastRunDate = "";

function runBackup(): void {
  const child = spawn(
    "node",
    ["--env-file=.env", "apps/api/dist/backup/cli.js"],
    { cwd: repoRoot, stdio: "inherit" },
  );
  child.on("exit", (code) => {
    if (code !== 0) {
      console.error(`Backup exited with ${code}`);
    }
  });
}

/** Check once a minute and run the backup when the local hour matches BACKUP_HOUR. */
export function startBackupSchedule(): void {
  setInterval(() => {
    const now = new Date();
    const today = now.toISOString().slice(0, 10);
    if (now.getHours() === hour && lastRunDate !== today) {
      lastRunDate = today;
      console.log(`Starting nightly backup for ${today}`);
      runBackup();
    }
  }, 60 * 1000);

  console.log(`Backup worker watching local hour ${hour}.`);
}
