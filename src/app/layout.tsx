import type { Metadata, Viewport } from "next";
import { AuthProvider } from "@/context/AuthContext";
import { SettingsProvider } from "@/context/SettingsContext";
import { ServiceWorkerRegistrar } from "@/components/app-shell/ServiceWorkerRegistrar";
import { Toaster } from "@/components/ui/sonner";
import "./globals.css";

/* 🔤 ყველა ფონტი `globals.css`-შია, npm პაკეტებიდან.
 *
 * Archivo და Geist Mono აქ `next/font/google`-ით იტვირთებოდა, რაც ნიშნავდა,
 * რომ ყოველი სუფთა build Google-ის სერვერზე იყო დამოკიდებული. 2026-08-10-ს
 * Google-მა Archivo-ს ფაილებზე 404 დააბრუნა და **მთელი build ჩავარდა** — ანუ
 * გარე სერვისს შეეძლო ჩვენი დეპლოის გაჩერება. ეს პირველად მაშინ გამოჩნდა,
 * როცა ქეშის გასუფთავებამ ფონტების ხელახლა ჩამოტვირთვა გამოიწვია, ანუ ხაფანგი
 * თვეობით ჩუმად იდო.
 *
 * "კარი როგორც სისტემა": ციფრები (ბინის ნომერი, ვიზიტის დრო) და ლათინური
 * wordmark ერთ, სიგნალურ გროტესკზეა (Archivo) — ეს არის ტაბულაზე ამოტვიფრული
 * ნაწილი. ქართული მთავრული და FiraGO იმავე ადგილიდან მოდის.
 */

export const metadata: Metadata = {
  title: "Clean Door",
  description:
    "დაივიწყეთ საყოფაცხოვრებო რუტინა. ჩვენი ასისტენტი უზრუნველყოფს თქვენი კარის სივრცის მოწესრიგებას, ორშაბათიდან შაბათის ჩათვლით, კვირა დასვენებაა. კომფორტი თქვენს კართან.",
  applicationName: "Clean Door",
  // 📱 iOS ignores the web manifest's `display` field. Without this block the
  // icon can be added to the home screen but still opens inside Safari, with
  // the address bar, which is most of what installing was for.
  appleWebApp: {
    capable: true,
    title: "Clean Door",
    // Opaque black rather than translucent: the ground is already #0b0b0b, so
    // this matches exactly, and nothing slides under the notch on a screen
    // whose safe-area handling has not been checked in standalone mode.
    statusBarStyle: "black",
  },
  // The share preview should not resolve URLs against localhost in production.
  metadataBase: new URL("https://www.cleandoor.ge"),
};

// viewport-fit=cover: bottom nav respects the iPhone home-indicator safe area.
//
// ⚠️ ONE theme, and it is dark (see the note in `globals.css`). The two-entry
// light/dark themeColor this used to carry named #fafaf7 and #1c1c1a, and the
// ground has been #0b0b0b since the palette moved to the evening brand — so
// the browser chrome was painting a colour the page no longer contains.
export const viewport: Viewport = {
  viewportFit: "cover",
  themeColor: "#0b0b0b",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="ka"
      className="h-full antialiased"
    >
      <body className="flex min-h-full flex-col">
        {/* Settings sit inside Auth so a screen can read both, and outside
            everything else because a threshold is global. They do not depend on
            being signed in: `config/app` is world-readable (like `buildings`),
            since it holds three operational numbers and no secrets. */}
        <AuthProvider>
          <SettingsProvider>{children}</SettingsProvider>
        </AuthProvider>
        <Toaster position="top-center" />
        <ServiceWorkerRegistrar />
      </body>
    </html>
  );
}
