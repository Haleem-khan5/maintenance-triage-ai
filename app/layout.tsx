import { Nav } from "./components/Nav";
import "./globals.css";

export const metadata = { title: "Maintenance triage" };
export const viewport = { width: "device-width", initialScale: 1 };

export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <a href="#content" className="skip">
          Skip to content
        </a>
        <Nav label={process.env.DATA_LABEL} />
        <main id="content">{children}</main>
      </body>
    </html>
  );
}
