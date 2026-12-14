import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import { AppShell } from './app-shell';
import './theme.css';

// The manifest is app/manifest.ts; these add what iOS reads from the page instead, for a board added to the home screen.
export const metadata: Metadata = {
  title: 'Agent Board',
  icons: {
    icon: { url: '/icons/favicon-32.png', sizes: '32x32', type: 'image/png' },
    apple: { url: '/icons/apple-touch-icon.png', sizes: '180x180' },
  },
  appleWebApp: { capable: true, title: 'Agent Board', statusBarStyle: 'default' },
};

// The phone's bars take the colour of the board's panels, in light and dark mode (theme.css's --panel).
export const viewport: Viewport = {
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#ffffff' },
    { media: '(prefers-color-scheme: dark)', color: '#18181d' },
  ],
};

export default function RootLayout({ children }: { children: ReactNode }): ReactNode {
  return (
    <html lang="en">
      <body>
        <AppShell>{children}</AppShell>
      </body>
    </html>
  );
}
