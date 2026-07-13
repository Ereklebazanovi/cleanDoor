"use client";

/**
 * Re-mounts on every in-shell navigation, giving each page a soft fade-in.
 * Cheap "native app" feel without the experimental View Transitions API.
 */
export default function AppTemplate({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <div className="animate-in fade-in slide-in-from-bottom-1 duration-300">
      {children}
    </div>
  );
}
