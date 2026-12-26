import type { CapacityView, HelpPageId } from '@agent-board/events';

/** A page in the sidebar: where it lives, its name, and the icon shown when the sidebar is slim. */
export interface NavPage {
  readonly id: HelpPageId | 'help';
  readonly href: string;
  readonly label: string;
  readonly icon: string;
}

export const NAV_PAGES: readonly NavPage[] = [
  { id: 'board', href: '/', label: 'Board', icon: '▦' },
  { id: 'routines', href: '/routines', label: 'Routines', icon: '☼' },
  { id: 'archive', href: '/archive', label: 'Archive', icon: '▭' },
  { id: 'projects', href: '/projects', label: 'Projects', icon: '▤' },
  { id: 'fleet', href: '/fleet', label: 'Fleet', icon: '⚙' },
  { id: 'stats', href: '/stats', label: 'Stats', icon: '▥' },
  { id: 'agents', href: '/agents', label: 'Agents', icon: '◉' },
  { id: 'schedules', href: '/schedules', label: 'Schedules', icon: '⏱' },
  { id: 'settings', href: '/settings', label: 'Settings', icon: '⚒' },
  { id: 'help', href: '/help', label: 'Help', icon: '?' },
];

/** The sidebar page a path belongs to. A card's page belongs to the Board. */
export function activePage(pathname: string): NavPage['id'] {
  const page = NAV_PAGES.find((p) => p.href !== '/' && (pathname === p.href || pathname.startsWith(`${p.href}/`)));
  return page?.id ?? 'board';
}

/** The pages the sidebar's project filter narrows; the others list everything whatever project is picked. */
const FILTERED_PAGES: readonly string[] = ['/', '/archive', '/fleet', '/stats', '/schedules'];

/** Whether the page at this path shows only the picked project; a card's own page does not. */
export function filtersByProject(pathname: string): boolean {
  return FILTERED_PAGES.includes(pathname);
}

/** How full the board is in a few words for the slim sidebar, such as "2/3", with "!" while new starts wait. */
export function capacityShort(capacity: CapacityView): string {
  const short = `${String(capacity.running)}/${String(capacity.limit)}`;
  return capacity.heldForUsage ? `${short} !` : short;
}
