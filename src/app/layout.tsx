import type { Metadata, Viewport } from 'next';
import Script from 'next/script';
import 'leaflet/dist/leaflet.css';
import 'leaflet.markercluster/dist/MarkerCluster.css';
import 'leaflet.markercluster/dist/MarkerCluster.Default.css';
import './globals.css';

export const metadata: Metadata = {
  title: 'RoadAssist Tashkent — Автопомощь и эвакуация 24/7',
  description: 'Telegram Mini App экстренной автопомощи, СТО-карты и видеоконсультаций в Ташкенте',
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
  viewportFit: 'cover',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ru" suppressHydrationWarning>
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link
          href="https://fonts.googleapis.com/css2?family=JetBrains+Mono:wght@400;500;600;700&family=Plus+Jakarta+Sans:wght@400;500;600;700;800&display=swap"
          rel="stylesheet"
        />
      </head>
      <body
        suppressHydrationWarning
        className="font-sans antialiased bg-[#F6F7F9] text-[#373B47] overflow-hidden"
        style={
          {
            '--font-jakarta': '"Plus Jakarta Sans", -apple-system, BlinkMacSystemFont, sans-serif',
            '--font-mono': '"JetBrains Mono", ui-monospace, monospace',
          } as React.CSSProperties
        }
      >
        <Script src="https://telegram.org/js/telegram-web-app.js" strategy="afterInteractive" />
        {children}
      </body>
    </html>
  );
}
