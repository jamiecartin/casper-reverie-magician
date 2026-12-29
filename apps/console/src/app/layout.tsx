import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Casper Reverie Magician",
  description: "Agent console for Casper Reverie Magician, an open source CRM",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-screen font-sans">{children}</body>
    </html>
  );
}
