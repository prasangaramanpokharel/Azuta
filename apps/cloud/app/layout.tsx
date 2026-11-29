import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "WebIntel Cloud — Zero-Setup Edge UI, SEO & Visual Diff Studio",
  description:
    "Public AI-ready web UI, responsive layout, contrast, SEO, Core Web Vitals, and pixelmatch visual regression inspector powered by Cloudflare Workers, vinext, Browser Rendering, R2, and D1.",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
