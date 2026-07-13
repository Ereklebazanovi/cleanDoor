export default function AuthLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <main className="flex min-h-full flex-1 items-center justify-center bg-muted/30 p-4">
      {children}
    </main>
  );
}
