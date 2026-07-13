import type { Metadata } from "next";
import { Geist_Mono } from "next/font/google";
import { AuthProvider } from "@/context/AuthContext";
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


export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      className={`${geistMono.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col">
        <AuthProvider>{children}</AuthProvider>
      </body>
    </html>
  );
}
