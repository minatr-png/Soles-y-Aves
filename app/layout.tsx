import type { Metadata, Viewport } from "next";
import { Archivo } from "next/font/google";
import "./globals.css";

const archivo = Archivo({
  variable: "--font-archivo",
  subsets: ["latin"],
  weight: ["400", "500", "600", "700", "800"],
});

export const metadata: Metadata = {
  title: "Ahorros",
  description: "Cuentas compartidas",
  manifest: "/manifest.webmanifest",
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent",
    title: "Ahorros",
  },
};

export const viewport: Viewport = {
  themeColor: "#eceaea",
  // Sin viewportFit "cover" a propósito: con él, la app instalada en iOS se
  // pinta bajo la barra de estado y la cabecera translúcida deja una franja
  // blanca detrás del reloj. Sin él, iOS mantiene la app dentro de la zona
  // segura y env(safe-area-inset-*) vale 0 (los max()/calc() lo toleran).
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="es" className={`${archivo.variable} h-full antialiased`}>
      <body className="min-h-full flex flex-col">{children}</body>
    </html>
  );
}
