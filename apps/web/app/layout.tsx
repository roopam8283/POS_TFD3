import type { Metadata } from "next";
import { GuestModeGuard } from "../components/GuestModeGuard";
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
        <GuestModeGuard />
        <SessionHeader />
        {children}
      </body>
    </html>
  );
}
