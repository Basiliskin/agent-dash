import type { ReactElement, ReactNode } from 'react';
import { Jump } from './jump';
import { ShellProvider } from './shell-data';
import { Sidebar } from './sidebar';
import { ReplyProvider } from './suggested-replies';
import { ToastProvider } from './toast';
import './shell.css';

/** Every page: the sidebar with the pages, project, capacity and notifications, the page beside it, and Jump (⌘K). */
export function AppShell({ children }: { children: ReactNode }): ReactElement {
  return (
    <ShellProvider>
      <ToastProvider>
        <ReplyProvider>
          <div className="app-shell">
            <Sidebar />
            <div className="app-main">{children}</div>
            <Jump />
          </div>
        </ReplyProvider>
      </ToastProvider>
    </ShellProvider>
  );
}
