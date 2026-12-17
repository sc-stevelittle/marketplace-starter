"use client";

import { useEffect } from "react";

/**
 * Blok flips its tokens under `.dark` on <html>. The Marketplace SDK doesn't expose the
 * host theme, so follow the user's OS preference rather than forcing one mode.
 */
export function ThemeSync() {
  useEffect(() => {
    const query = window.matchMedia("(prefers-color-scheme: dark)");
    const apply = () => document.documentElement.classList.toggle("dark", query.matches);
    apply();
    query.addEventListener("change", apply);
    return () => query.removeEventListener("change", apply);
  }, []);
  return null;
}
