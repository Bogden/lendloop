import type { Metadata } from "next";
import type { ReactNode } from "react";
import "@fontsource-variable/figtree";
import "@fontsource-variable/bricolage-grotesque";
import "./board.css";

export const metadata: Metadata = {
  title: "LendLoop · Neighborhood tool library",
  description: "Borrow what you need. Lend what you don’t.",
};

export default function Layout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
