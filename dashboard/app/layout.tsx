import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Guest reviews · Azzurro Hotels",
  description: "Booking.com guest reviews for four Azzurro Hotels properties",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en-AU">
      <body>{children}</body>
    </html>
  );
}
