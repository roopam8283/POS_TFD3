import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const webRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const browserDirs = ["app", "lib", "components"];
const sourcePattern = /\.(ts|tsx|js|jsx|mjs)$/;
const absoluteHostPattern = /localhost|127\.0\.0\.1/;

function listSourceFiles(dir: string): string[] {
  const entries = readdirSync(dir);
  const files: string[] = [];
  for (const entry of entries) {
    const fullPath = path.join(dir, entry);
    if (statSync(fullPath).isDirectory()) {
      files.push(...listSourceFiles(fullPath));
      continue;
    }
    if (sourcePattern.test(entry) && !entry.endsWith(".test.ts")) {
      files.push(fullPath);
    }
  }
  return files;
}

describe("LAN browser URLs", () => {
  it("keeps browser code free of absolute localhost URLs", () => {
    const offenders: string[] = [];
    for (const dir of browserDirs) {
      for (const file of listSourceFiles(path.join(webRoot, dir))) {
        const text = readFileSync(file, "utf8");
        if (absoluteHostPattern.test(text)) {
          offenders.push(path.relative(webRoot, file));
        }
      }
    }
    expect(offenders).toEqual([]);
  });

  it("allows LAN dev origins and proxies /api to the local API", () => {
    const config = readFileSync(path.join(webRoot, "next.config.mjs"), "utf8");
    expect(config).toContain('allowedDevOrigins: ["192.168.*.*"]');
    expect(config).toContain('source: "/api/:path*"');
    expect(config).toContain('destination: "http://127.0.0.1:3001/:path*"');
  });
});
