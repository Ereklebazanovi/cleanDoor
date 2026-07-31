import type { Metadata, Viewport } from "next";
import { Archivo, Geist_Mono } from "next/font/google";
import { AuthProvider } from "@/context/AuthContext";
import { Toaster } from "@/components/ui/sonner";
import "./globals.css";

// Sans ფონტი FiraGO-ა (globals.css → --font-sans, @fontsource/firago-ით).
const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

// "კარი როგორც სისტემა": ციფრები (ბინის ნომერი, ვიზიტის დრო) და ლათინური
// wordmark ერთ, სიგნალურ გროტესკზეა — ეს არის ტაბულაზე ამოტვიფრული ნაწილი.
// ქართული მთავრული (ტაბულის წარწერები) globals.css-იდან მოდის.
const archivo = Archivo({
  variable: "--font-plate-latin",
  subsets: ["latin"],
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
      className={`${geistMono.variable} ${archivo.variable} h-full antialiased`}
    >
      <body className="flex min-h-full flex-col">
        <AuthProvider>{children}</AuthProvider>
        <Toaster position="top-center" />
      </body>
    </html>
  );
}
