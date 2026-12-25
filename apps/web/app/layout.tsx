import type { Metadata } from "next";
import { AppProviders } from "../components/AppProviders";
import "./globals.css";

export const metadata: Metadata = {
  title: "Top Family Dhaba POS",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" data-theme="light">
      <body>
        <AppProviders>{children}</AppProviders>
      </body>
    </html>
  );
}
