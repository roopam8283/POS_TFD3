import type { Metadata } from "next";
import { SessionHeader } from "../components/SessionHeader";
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
    <html lang="en">
      <body>
        <SessionHeader />
        {children}
      </body>
    </html>
  );
}
