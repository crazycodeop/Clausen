import "./globals.css";
import { Providers } from "./providers";

export const metadata = {
  metadataBase: new URL(
    process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000"
  ),
  title: {
    default: "PactForge CLM — Configurable Contract Lifecycle Management",
    template: "%s | PactForge CLM",
  },
  description:
    "AI-powered, multi-tenant Contract Lifecycle Management SaaS built for flexible legal workflows, automated obligations, e-signatures, and enterprise tenant isolation.",
  openGraph: {
    type: "website",
    siteName: "PactForge CLM",
    title: "PactForge CLM — Configurable Contract Lifecycle Management",
    description:
      "Provide capabilities, not restrictions. Flexible contract workflows, AI playbooks, and provider-independent e-signatures.",
  },
  robots: {
    index: true,
    follow: true,
  },
};

export default function RootLayout({ children }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body>
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
