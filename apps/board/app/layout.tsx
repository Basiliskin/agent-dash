import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { AppShell } from './app-shell';
import './theme.css';

export const metadata: Metadata = {
  title: 'Agent Board',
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
