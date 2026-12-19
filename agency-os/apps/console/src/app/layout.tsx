import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import '@fontsource-variable/anuphan';
import './globals.css';

// Every page is rendered per request: pages need the user's session, and the CSP nonce
// (src/proxy.ts) can only reach scripts that are rendered per request.
export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: { default: 'Agency OS', template: '%s · Agency OS' },
  description: 'Ops Console ของ Agency OS',
  robots: { index: false, follow: false },
};

export const viewport: Viewport = { colorScheme: 'dark', themeColor: '#1d407b' };

export default function RootLayout({ children }: { readonly children: ReactNode }): ReactNode {
  return (
    <html lang="th">
      <body className="min-h-screen text-ink antialiased">
        {/* Lit by the work on the page: see ui/room-light.tsx. */}
        <div className="room" aria-hidden="true" />
        {children}
      </body>
    </html>
  );
}
