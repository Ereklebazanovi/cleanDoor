import { Skeleton } from "@/components/ui/skeleton";

/** Instant route-level skeleton while a page in the app shell loads. */
export default function AppLoading() {
  return (
    <div className="mx-auto w-full max-w-lg p-4 md:p-8">
      <Skeleton className="h-8 w-40" />
      <Skeleton className="mt-2 h-4 w-56" />
      <Skeleton className="mt-6 h-36 w-full rounded-2xl" />
      <Skeleton className="mt-4 h-44 w-full rounded-2xl" />
    </div>
  );
}
