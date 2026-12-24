"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Button } from "../../../components/Button";
import { Card } from "../../../components/Card";
import { PageSkeleton } from "../../../components/Skeleton";
import { fetchMe, isManagerRole } from "../../../lib/api";
import { handleBootFailure } from "../../../lib/boot";
import {
  ACCENTS,
  applyTheme,
  readAccent,
  readTheme,
  writeAccent,
  writeTheme,
  type AccentName,
  type ThemeName,
} from "../../../lib/theme";
import { getSessionToken } from "../../../lib/session";

export default function AppearancePage() {
  const router = useRouter();
  const [ready, setReady] = useState(false);
  const [error, setError] = useState("");
  const [theme, setTheme] = useState<ThemeName>("light");
  const [accent, setAccent] = useState<AccentName>("deep-red");

  useEffect(() => {
    async function boot(): Promise<void> {
      if (!getSessionToken()) {
        router.replace("/");
        return;
      }
      try {
        const me = await fetchMe();
        if (!isManagerRole(me.user.role)) {
          router.replace("/home");
          return;
        }
        setTheme(readTheme());
        setAccent(readAccent());
        applyTheme();
        setReady(true);
      } catch (bootError) {
        handleBootFailure(bootError, router, setError);
        setReady(true);
      }
    }
    void boot();
  }, [router]);

  if (!ready) {
    return <PageSkeleton />;
  }

  return (
    <main className="min-h-screen bg-canvas p-4 sm:p-6">
      <div className="mb-6 flex items-center justify-between gap-3">
        <h1 className="text-3xl font-semibold">Appearance</h1>
        <Button variant="secondary" onClick={() => router.push("/home")}>
          Back
        </Button>
      </div>
      {error ? <p className="mb-4 text-lg text-red-700">{error}</p> : null}
      <Card className="mb-4">
        <h2 className="mb-3 text-2xl font-semibold">Theme on this device</h2>
        <div className="flex flex-wrap gap-3">
          {(["light", "dark"] as const).map((item) => (
            <Button
              key={item}
              variant={theme === item ? "primary" : "secondary"}
              onClick={() => {
                setTheme(item);
                writeTheme(item);
              }}
            >
              {item === "light" ? "Light" : "Dark"}
            </Button>
          ))}
        </div>
      </Card>
      <Card>
        <h2 className="mb-3 text-2xl font-semibold">Accent colour on this device</h2>
        <div className="flex flex-wrap gap-3">
          {(Object.keys(ACCENTS) as AccentName[]).map((item) => (
            <Button
              key={item}
              variant={accent === item ? "primary" : "secondary"}
              onClick={() => {
                setAccent(item);
                writeAccent(item);
              }}
            >
              {ACCENTS[item].label}
            </Button>
          ))}
        </div>
      </Card>
    </main>
  );
}
