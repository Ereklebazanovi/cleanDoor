"use client";

import { useEffect } from "react";

/**
 * 🎨 Puts `surface-app` on `<body>` while an app screen is mounted.
 *
 * The layouts wrap their pages in a `surface-app` div, but dialogs, the phone
 * "მეტი" sheet and toasts are portalled straight into `document.body`, outside
 * that div, so they took the marketing site's night palette from `:root`: a
 * black, square-cornered box in another typeface over a light screen (December
 * audit A-01). Custom properties follow the DOM, not the React tree, so the
 * class has to be where the portals land.
 *
 * Removed on unmount, so the marketing pages keep their own ground.
 */
export function BodySurface() {
  useEffect(() => {
    document.body.classList.add("surface-app");
    return () => document.body.classList.remove("surface-app");
  }, []);
  return null;
}
