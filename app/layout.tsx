import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "PixelClean | Background Remover",
  description: "AI-assisted background removal for graphic designers with an intuitive interface."
};

export default function RootLayout({
  children
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
