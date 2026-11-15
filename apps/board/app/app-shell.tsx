import type { ReactElement, ReactNode } from 'react';
import { ShellProvider } from './shell-data';
import { Sidebar } from './sidebar';
import { ToastProvider } from './toast';
import './shell.css';

/** Every page: the sidebar with the pages, project, capacity and notifications, and the page beside it. */
export function AppShell({ children }: { children: ReactNode }): ReactElement {
  return (
    <ShellProvider>
      <ToastProvider>
        <div className="app-shell">
          <Sidebar />
          <div className="app-main">{children}</div>
        </div>
      </ToastProvider>
    </ShellProvider>
  );
}
