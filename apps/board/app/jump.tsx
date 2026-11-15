'use client';

import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useState, type KeyboardEvent, type ReactElement } from 'react';
import type { AgentView, ScheduleView } from '@agent-board/events';
import { moveSelection } from '../lib/board';
import {
  jumpGroups,
  markedPieces,
  onMac,
  opensJump,
  type JumpGroup,
  type JumpHit,
  type JumpSources,
  type QuickAction,
} from '../lib/jump';
import { serverApi } from './server-api';
import { useShell } from './shell-data';
import { useModal } from './use-modal';
import { useServerAction, type ServerAction } from './use-server-action';
import { useServerError } from './use-polling';
import './jump.css';

/** The server call behind each quick action Jump offers, as on the tiles. */
const QUICK_CALLS: Record<QuickAction, (id: string) => Promise<unknown>> = {
  ready: (id) => serverApi.moveToReady(id),
  approve: (id) => serverApi.approve(id),
  merge: (id) => serverApi.mergePullRequest(id),
};

/** ⌘K on a Mac (Ctrl+K elsewhere) opens Jump from any page, even while typing in a box. */
function useJumpKey(setJumping: (open: boolean) => void): void {
  useEffect(() => {
    const mac = onMac(navigator.userAgent);
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (!opensJump(event, mac)) return;
      event.preventDefault();
      setJumping(true);
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
    };
  }, [setJumping]);
}

/** Jump: the ⌘K box over every page. It is mounted only while open, so each opening starts empty. */
export function Jump(): ReactElement | null {
  const { jumping, setJumping } = useShell();
  useJumpKey(setJumping);
  if (!jumping) return null;
  return (
    <JumpDialog
      onClose={() => {
        setJumping(false);
      }}
    />
  );
}

/** The agents and schedules, read each time Jump opens; the cards and projects come from the shell. */
function useJumpSources(): { sources: JumpSources; error: string | undefined } {
  const shell = useShell();
  const [agents, setAgents] = useState<AgentView[]>([]);
  const [schedules, setSchedules] = useState<ScheduleView[]>([]);
  const { error, fail } = useServerError();
  useEffect(() => {
    serverApi.agents().then(setAgents, fail);
    serverApi.schedules().then(setSchedules, fail);
  }, [fail]);
  return { sources: { cards: shell.cards ?? [], projects: shell.projects, agents, schedules }, error };
}

/** Goes where a picked item points, or runs its action, then closes Jump. */
function usePick(onClose: () => void): { pick: (hit: JumpHit) => void; server: ServerAction } {
  const shell = useShell();
  const router = useRouter();
  const pathname = usePathname();
  const server = useServerAction(shell.refresh);
  const go = (href: string) => {
    const [path, hash] = href.split('#');
    // On the same page the router would not tell the page; setting the hash does, through `hashchange`.
    if (path === pathname && hash !== undefined) window.location.hash = hash;
    else router.push(href);
  };
  const pick = (hit: JumpHit) => {
    const target = hit.target;
    if (target.to === 'quick') {
      server.act(() => QUICK_CALLS[target.action](target.cardId), { key: hit.key, done: onClose });
      return;
    }
    if (target.to === 'page') go(target.href);
    if (target.to === 'project') {
      shell.setProject(target.projectId);
      go('/');
    }
    if (target.to === 'new_card') {
      shell.setAdding(true);
      go('/');
    }
    onClose();
  };
  return { pick, server };
}

/** The query, the item the arrows have reached, and what to do on ↑, ↓ and ↵. */
function useJumpQuery(sources: JumpSources, pick: (hit: JumpHit) => void) {
  const [query, setQuery] = useState('');
  const [chosen, setChosen] = useState<string>();
  const groups = jumpGroups(sources, query);
  const hits = groups.flatMap((g) => g.items);
  const active = hits.find((h) => h.key === chosen) ?? hits[0];
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      const keys = hits.map((h) => h.key);
      setChosen(moveSelection(keys, active?.key, event.key === 'ArrowDown' ? 1 : -1));
    }
    if (event.key === 'Enter' && active) {
      event.preventDefault();
      pick(active);
    }
  };
  const type = (text: string) => {
    setQuery(text);
    setChosen(undefined);
  };
  return { query, type, groups, active, setChosen, onKeyDown };
}

/** The box over the page: the query, what it finds, and the keys. */
function JumpDialog({ onClose }: { readonly onClose: () => void }): ReactElement {
  const modal = useModal(onClose);
  const { sources, error } = useJumpSources();
  const { pick: go, server } = usePick(onClose);
  const pick = (hit: JumpHit) => {
    if (!server.busy) go(hit);
  };
  const jump = useJumpQuery(sources, pick);
  return (
    <dialog className="ui jump" aria-label="Jump" {...modal}>
      <input
        className="jump-query"
        aria-label="Jump to"
        placeholder="Jump to a card, project, agent, schedule or page, or do something…"
        autoComplete="off"
        autoFocus
        value={jump.query}
        role="combobox"
        aria-expanded
        aria-controls="jump-list"
        aria-activedescendant={jump.active ? `jump-${jump.active.key}` : undefined}
        onChange={(e) => {
          jump.type(e.target.value);
        }}
        onKeyDown={jump.onKeyDown}
      />
      <JumpList
        groups={jump.groups}
        active={jump.active}
        pending={server.pending}
        onHover={jump.setChosen}
        onPick={pick}
      />
      {(server.error ?? error) !== undefined && <p className="error jump-error">{server.error ?? error}</p>}
      <footer className="jump-foot">
        <span>
          <kbd>↑</kbd>
          <kbd>↓</kbd> choose
        </span>
        <span>
          <kbd>↵</kbd> go or do
        </span>
        <span>
          <kbd>esc</kbd> close
        </span>
      </footer>
    </dialog>
  );
}

interface ListProps {
  readonly groups: readonly JumpGroup[];
  readonly active: JumpHit | undefined;
  /** The key of the item whose action is running. */
  readonly pending: string | undefined;
  readonly onHover: (key: string) => void;
  readonly onPick: (hit: JumpHit) => void;
}

/** What the query finds, under a heading for each kind. */
function JumpList({ groups, active, pending, onHover, onPick }: ListProps): ReactElement {
  return (
    <div className="jump-list" id="jump-list" role="listbox">
      {groups.map((group) => (
        <div key={group.label} role="group" aria-label={group.label}>
          <div className="jump-group">{group.label}</div>
          {group.items.map((hit) => (
            <JumpOption
              key={hit.key}
              hit={hit}
              active={hit.key === active?.key}
              busy={pending === hit.key}
              onHover={onHover}
              onPick={() => {
                onPick(hit);
              }}
            />
          ))}
        </div>
      ))}
      {groups.length === 0 && <p className="jump-empty">Nothing matches.</p>}
    </div>
  );
}

const KIND_LABEL: Record<JumpHit['kind'], string> = {
  card: 'Card',
  project: 'Project',
  agent: 'Agent',
  schedule: 'Schedule',
  page: 'Page',
  action: 'Action',
};

interface OptionProps {
  readonly hit: JumpHit;
  readonly active: boolean;
  /** Its action is running. */
  readonly busy: boolean;
  readonly onHover: (key: string) => void;
  readonly onPick: () => void;
}

/** One item: its label with the matched characters marked, what it is, and its kind. */
function JumpOption({ hit, active, busy, onHover, onPick }: OptionProps): ReactElement {
  return (
    <div
      id={`jump-${hit.key}`}
      role="option"
      aria-selected={active}
      aria-busy={busy}
      className={`jump-option${active ? ' active' : ''}`}
      onMouseMove={() => {
        onHover(hit.key);
      }}
      onClick={onPick}
    >
      <span className="jump-label">
        {markedPieces(hit.label, hit.marks).map((piece, i) =>
          piece.marked ? <mark key={i}>{piece.text}</mark> : <span key={i}>{piece.text}</span>,
        )}
      </span>
      <span className="jump-detail">{busy && hit.target.to === 'quick' ? hit.target.busyLabel : hit.detail}</span>
      <span className="chip">{KIND_LABEL[hit.kind]}</span>
    </div>
  );
}

/** The bar's button that opens Jump, saying its key. */
export function JumpButton(): ReactElement {
  const { setJumping } = useShell();
  return (
    <button
      type="button"
      className="jump-button"
      onClick={() => {
        setJumping(true);
      }}
    >
      Search or jump… <kbd>⌘K</kbd>
    </button>
  );
}
