import "@fontsource-variable/inter";
import "@fontsource-variable/plus-jakarta-sans";
import type { Metadata, Viewport } from "next";
import { ToastProvider } from "@/components/ui/toast-provider";
import { ServiceWorkerRegister } from "@/components/ui/sw-register";
import "./globals.css";

export const metadata: Metadata = {
  title: {
    default: "Expense AI — Asisten Pengeluaran Pribadi",
    template: "%s | Expense AI",
  },
  description:
    "Catat pengeluaran lewat Telegram Bot & pantau analisis anggaran akurat berbasis PostgreSQL.",
  applicationName: "Expense AI",
  manifest: "/manifest.webmanifest",
  appleWebApp: {
    capable: true,
    statusBarStyle: "default",
    title: "Expense AI",
  },
  icons: {
    icon: [
      { url: "/icons/icon-192.svg", type: "image/svg+xml" },
      { url: "/icons/icon-512.svg", type: "image/svg+xml" },
    ],
    apple: [{ url: "/icons/icon-192.svg" }],
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#F3EEE3" },
    { media: "(prefers-color-scheme: dark)", color: "#111111" },
  ],
};

const COLOR_SCHEME_INIT_SCRIPT =
  '(function(){try{var s=localStorage.getItem("color-scheme");if(s==="light"||s==="dark"){var m=document.querySelector(\'meta[name="color-scheme"]\');if(m)m.setAttribute("content",s);}}catch(e){}})();';

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="id" suppressHydrationWarning>
      <head>
        <meta name="color-scheme" content="light dark" />
        <script
          dangerouslySetInnerHTML={{ __html: COLOR_SCHEME_INIT_SCRIPT }}
        />
      </head>
      <body className="min-h-dvh antialiased">
        <ServiceWorkerRegister />
        <ToastProvider>{children}</ToastProvider>
      </body>
    </html>
  );
}
