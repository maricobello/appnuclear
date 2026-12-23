import type { Metadata, Viewport } from "next";
import { headers } from "next/headers";
import { GeistMono } from "geist/font/mono";
import { GeistSans } from "geist/font/sans";
import localFont from "next/font/local";
import { cookieToInitialState } from "wagmi";
import { Providers } from "@/components/Providers";
import { Header } from "@/components/Header";
import { Footer } from "@/components/Footer";
import { wagmiConfig } from "@/lib/web3/config";
import { siteUrl } from "@/lib/web3/chains";
import { getT } from "@/i18n/server";
import { OG_IMAGE } from "@/lib/og";
import { I18nProvider } from "@/i18n/client";
import { CloudflareAnalytics } from "@/components/security/CloudflareAnalytics";
import "./globals.css";

/** Serifa editorial dos títulos (Source Serif 4, OFL), servida pelo próprio site: nenhum host externo. */
const serif = localFont({
  src: "../../node_modules/@fontsource-variable/source-serif-4/files/source-serif-4-latin-wght-normal.woff2",
  weight: "200 900",
  style: "normal",
  display: "swap",
  variable: "--font-serif",
  fallback: ["Georgia", "serif"],
});

export async function generateMetadata(): Promise<Metadata> {
  const { d, f } = await getT();
  return {
    metadataBase: new URL(siteUrl),
    title: { default: d.meta.default, template: "%s · Aferi Capital" },
    description: d.meta.description,
    openGraph: { title: "Aferi Capital", description: d.lp.desc, type: "website", locale: f.tag.replace("-", "_"), images: [OG_IMAGE] },
    twitter: { card: "summary_large_image", images: [OG_IMAGE.url] },
  };
}

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f7f6f3" },
    { media: "(prefers-color-scheme: dark)", color: "#0c1016" },
  ],
  colorScheme: "light dark",
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const initialState = cookieToInitialState(wagmiConfig, (await headers()).get("cookie"));
  const { locale, d } = await getT();
  return (
    <html lang={locale} className={`${GeistSans.variable} ${GeistMono.variable} ${serif.variable} h-full antialiased`}>
      <body className="flex min-h-full flex-col">
        <I18nProvider locale={locale} dict={d}>
        <Providers initialState={initialState}>
          <a href="#conteudo" className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-lg focus:bg-brand focus:px-3 focus:py-2 focus:text-brand-ink">
            {d.common.skip}
          </a>
          <Header />
          <main id="conteudo" className="flex-1">
            {children}
          </main>
          <Footer />
        </Providers>
        </I18nProvider>
        <CloudflareAnalytics />
      </body>
    </html>
  );
}
