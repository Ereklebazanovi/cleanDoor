"use client";

import { RotateCcw, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <main className="grid min-h-dvh place-items-center p-6">
      <div className="text-center">
        <span className="mx-auto grid size-12 place-items-center rounded-xl bg-primary text-primary-foreground">
          <Sparkles className="size-5" />
        </span>
        <h1 className="mt-8 font-heading text-2xl tracking-tight">
          რაღაც შეფერხდა
        </h1>
        <p className="mx-auto mt-2 max-w-xs text-sm text-muted-foreground">
          დროებითი ხარვეზია. სცადეთ თავიდან, ან დაბრუნდით ცოტა ხანში.
        </p>
        {error.digest && (
          <p className="mt-2 text-xs text-muted-foreground/60 tabular-nums">
            კოდი: {error.digest}
          </p>
        )}
        <Button onClick={reset} className="mt-8">
          <RotateCcw className="size-4" />
          თავიდან ცდა
        </Button>
      </div>
    </main>
  );
}
