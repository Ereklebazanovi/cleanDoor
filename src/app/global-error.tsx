"use client";

import { useEffect } from "react";
import * as Sentry from "@sentry/nextjs";
import { RotateCcw } from "lucide-react";
import "./globals.css";

/**
 * 🛰 The last resort: shown when the ROOT layout itself fails, which
 * `error.tsx` cannot catch because it lives inside that layout. It therefore
 * brings its own <html>, <body> and styles, and reports the error to Sentry,
 * since nothing else on the page is left to do it.
 *
 * The words are `error.tsx`'s, unchanged: a client who meets this page has
 * already met that one's sentence, and there is no approved second one.
 */
export default function GlobalError({
  error,
  unstable_retry,
}: {
  error: Error & { digest?: string };
  unstable_retry: () => void;
}) {
  useEffect(() => {
    Sentry.captureException(error);
  }, [error]);

  return (
    <html lang="ka">
      <body className="surface-app">
        <main className="grid min-h-dvh place-items-center p-6">
          <div className="text-center">
            <h1 className="font-heading text-2xl tracking-tight">რაღაც შეფერხდა</h1>
            <p className="mx-auto mt-2 max-w-xs text-sm text-muted-foreground">
              დროებითი ხარვეზია. სცადეთ თავიდან, ან დაბრუნდით ცოტა ხანში.
            </p>
            {error.digest && (
              <p className="mt-2 text-xs text-muted-foreground/60 tabular-nums">
                კოდი: {error.digest}
              </p>
            )}
            <button
              type="button"
              onClick={() => unstable_retry()}
              className="mt-8 inline-flex h-9 items-center gap-2 rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground"
            >
              <RotateCcw className="size-4" />
              თავიდან ცდა
            </button>
          </div>
        </main>
      </body>
    </html>
  );
}
