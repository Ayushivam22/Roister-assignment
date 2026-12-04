import type { Metadata } from "next";
import Link from "next/link";
import "./globals.css";

export const metadata: Metadata = {
  title: "roister · Lead List Qualification",
  description: "Qualify outbound lead lists against an ICP",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <div className="flex min-h-screen">
          <aside className="hidden w-56 shrink-0 border-r border-slate-200 bg-white md:block">
            <div className="px-5 py-5 text-lg font-bold tracking-tight">roister</div>
            <nav className="space-y-1 px-3 text-sm">
              <Link href="/" className="flex items-center gap-2 rounded-lg bg-blue-50 px-3 py-2 font-medium text-blue-700">
                <span aria-hidden>▦</span> Campaigns
              </Link>
              <span className="flex cursor-not-allowed items-center gap-2 rounded-lg px-3 py-2 text-slate-400" title="Not part of this assignment">
                <span aria-hidden>⚙</span> Settings
              </span>
            </nav>
          </aside>
          <main className="min-w-0 flex-1 px-4 py-6 md:px-8">{children}</main>
        </div>
      </body>
    </html>
  );
}
