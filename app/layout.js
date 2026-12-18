// The outer shell shared by every page.
import "./globals.css";

export const metadata = {
  title: "DueNow - Operations Tracker",
  description: "Daily operations tracker with deadline alerts",
};

export const viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#eb0a1e",
};

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
