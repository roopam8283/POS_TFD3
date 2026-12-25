"use client";

import { useEffect } from "react";
import { applyTheme } from "../lib/theme";

export function ThemeBoot() {
  useEffect(() => {
    applyTheme();
  }, []);
  return null;
}
