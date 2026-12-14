'use client';

import { usePathname } from 'next/navigation';
import type { ReactElement, ReactNode } from 'react';
import { showsShell } from '../lib/login';
import { FilterStrip } from './filter-strip';
import { Jump } from './jump';
import { ShellProvider } from './shell-data';
import { Sidebar } from './sidebar';
import { ReplyProvider } from './suggested-replies';
import { ToastProvider } from './toast';
import './shell.css';

/**
 * Every page but the login page, which sits alone: the sidebar with the projects, pages, capacity and notifications, the page beside it under the project
 * it is filtered to, and Jump (⌘K).
 */
export function AppShell({ children }: { children: ReactNode }): ReactElement {
  const pathname = usePathname();
  if (!showsShell(pathname)) return <>{children}</>;
  return (
    <ShellProvider>
      <ToastProvider>
        <ReplyProvider>
          <div className="app-shell">
            <Sidebar />
            <div className="app-main">
              <FilterStrip />
              {children}
            </div>
            <Jump />
          </div>
        </ReplyProvider>
      </ToastProvider>
    </ShellProvider>
  );
}
