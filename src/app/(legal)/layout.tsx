import { Navbar } from "@/components/landing/Navbar";
import { SiteFooter } from "@/components/landing/SiteFooter";

export default function LegalLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <div className="flex min-h-dvh flex-col">
      <Navbar />
      <main className="mx-auto w-full max-w-3xl flex-1 px-4 py-10">
        <article className="prose-sm space-y-4 [&_h1]:font-heading [&_h1]:text-3xl [&_h1]:tracking-tight [&_h2]:mt-8 [&_h2]:font-heading [&_h2]:text-lg [&_h2]:tracking-tight [&_p]:text-sm [&_p]:leading-relaxed [&_p]:text-muted-foreground [&_ul]:list-disc [&_ul]:pl-5 [&_ul]:text-sm [&_ul]:text-muted-foreground [&_li]:mt-1">
          {children}
        </article>
      </main>
      <SiteFooter />
    </div>
  );
}
