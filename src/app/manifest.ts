import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Expense AI — Asisten Pengeluaran Pribadi",
    short_name: "Expense AI",
    description:
      "Catat pengeluaran lewat Telegram Bot & pantau analisis budget secara akurat.",
    start_url: "/",
    display: "standalone",
    background_color: "#F3EEE3",
    theme_color: "#D9541E",
    lang: "id",
    icons: [
      {
        src: "/icons/icon-192.svg",
        sizes: "192x192",
        type: "image/svg+xml",
        purpose: "any",
      },
      {
        src: "/icons/icon-512.svg",
        sizes: "512x512",
        type: "image/svg+xml",
        purpose: "any",
      },
    ],
  };
}
