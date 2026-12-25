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
  // Necesario para que env(safe-area-inset-*) tenga valor en iOS: con la
  // barra de estado black-translucent la app ya se pinta bajo ella, y la
  // pantalla de movimientos usa el inset para no quedar debajo del reloj.
  viewportFit: "cover",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="es" className={`${archivo.variable} h-full antialiased`}>
      <body className="min-h-full flex flex-col">{children}</body>
    </html>
  );
}
