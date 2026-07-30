import type { Metadata, Viewport } from "next";
import { Geist_Mono, Noto_Serif_Georgian } from "next/font/google";
import { AuthProvider } from "@/context/AuthContext";
import { Toaster } from "@/components/ui/sonner";
import "./globals.css";

// Sans ფონტი FiraGO-ა (globals.css → --font-sans, @fontsource/firago-ით).
const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

// Display ფონტი (რებრენდი 2026-07-19): ქართული სერიფი სათაურებისთვის და
// ლათინური wordmark-ისთვის. ერთი ოჯახი ორივესთვის, რედაქციული განცდისთვის.
const notoSerifGeorgian = Noto_Serif_Georgian({
  variable: "--font-display",
  subsets: ["georgian", "latin"],
  weight: ["400", "500", "600", "700"],
});

export const metadata: Metadata = {
  title: "Clean Door",
  description:
    "დაივიწყეთ საყოფაცხოვრებო რუტინა. ჩვენი ასისტენტი ყოველ საღამოს უზრუნველყოფს თქვენი კარის სივრცის მოწესრიგებას. ყოველდღიური კომფორტი თქვენს კართან.",
};

// viewport-fit=cover: bottom nav respects the iPhone home-indicator safe area.
export const viewport: Viewport = {
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#fafaf7" },
    { media: "(prefers-color-scheme: dark)", color: "#1c1c1a" },
  ],
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="ka"
      className={`${geistMono.variable} ${notoSerifGeorgian.variable} h-full antialiased`}
    >
      <body className="flex min-h-full flex-col">
        <AuthProvider>{children}</AuthProvider>
        <Toaster position="top-center" />
      </body>
    </html>
  );
}
