import type { Metadata, Viewport } from "next";
import { Geist_Mono } from "next/font/google";
import { AuthProvider } from "@/context/AuthContext";
import { Toaster } from "@/components/ui/sonner";
import "./globals.css";

// Sans ფონტი FiraGO-ა (globals.css → --font-sans, @fontsource/firago-ით).
// next/font რჩება მხოლოდ mono-სთვის.
const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "Clean Door",
  description:
    "პრემიუმ საყოფაცხოვრებო კონსიერჟი: სასტუმროს სტანდარტი შენს სახლში, ვაკესა და საბურთალოზე.",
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
    <html lang="ka" className={`${geistMono.variable} h-full antialiased`}>
      <body className="flex min-h-full flex-col">
        <AuthProvider>{children}</AuthProvider>
        <Toaster position="top-center" />
      </body>
    </html>
  );
}
