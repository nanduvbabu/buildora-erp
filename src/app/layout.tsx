import type { Metadata } from "next";
import { Inter } from "next/font/google";
import "./globals.css";
import { AppShell } from "../components/AppShell";

// Served from our own site, so every computer shows the same letters. latin-ext holds the rupee sign.
const inter = Inter({ subsets: ['latin', 'latin-ext'], variable: '--font-inter', display: 'swap' });

export const metadata: Metadata = {
  title: "Buildora | Construction ERP",
  description: "Construction ERP & Cost-Control Platform.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={inter.variable} data-theme="light" suppressHydrationWarning>
      <head><script dangerouslySetInnerHTML={{ __html: "try{if(localStorage.getItem('buildora.theme')==='dark')document.documentElement.dataset.theme='dark'}catch(e){}" }} /></head>
      <body>
        <AppShell>
          {children}
        </AppShell>
      </body>
    </html>
  );
}
