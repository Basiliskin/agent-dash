import type { ReactElement } from 'react';
import type { Briefing, BriefingItem, BriefingStatus } from '@agent-board/events';
import { actionItem, briefingChips, briefingFacts, changeTag, itemGroups, wentWrong } from '../../lib/routines';

/** Failed or Partial, and how many items need the user. */
export function BriefingChips(props: { readonly status: BriefingStatus; readonly needsYou: number }): ReactElement {
  return (
    <>
      {briefingChips(props.status, props.needsYou).map((chip) => (
        <span key={chip.label} className={`chip tone-${chip.tone}`}>
          {chip.label}
        </span>
      ))}
    </>
  );
}

/**
 * A briefing to read at a glance: the summary on top, what went wrong with a Failed or Partial one, the items with
 * Needs you first, then what the user could do. Its text comes from an agent, so all of it shows as plain text.
 */
export function BriefingPane(props: { readonly briefing: Briefing; readonly trial?: boolean }): ReactElement {
  const { briefing, trial = false } = props;
  return (
    <article>
      <small className="dim">
        {briefing.title} · {briefingFacts(briefing, trial ? 'Trial' : undefined)}{' '}
        <BriefingChips status={briefing.status} needsYou={briefing.needsYou.length} />
      </small>
      <h2 className="briefing-summary">{briefing.summary}</h2>
      {briefing.status === 'failed' && <WentWrong briefing={briefing} />}
      {itemGroups(briefing).map((group) => (
        <section key={group.title} className={group.title === 'Needs you' ? 'briefing-needs-you' : undefined}>
          <h3>{group.title}</h3>
          <ul>
            {group.items.map((item, i) => (
              <li key={i}>
                <ChangeTag item={item} />
                <ItemLink item={item} />
                {item.note !== undefined && <span className="dim"> {item.note}</span>}
              </li>
            ))}
          </ul>
        </section>
      ))}
      <Actions briefing={briefing} />
      {briefing.status !== 'failed' && <WentWrong briefing={briefing} />}
      <NotConnected briefing={briefing} />
    </article>
  );
}

/** New, Still open or Resolved, before the item it is about. */
function ChangeTag({ item }: { readonly item: BriefingItem }): ReactElement | null {
  const tag = changeTag(item);
  return tag === undefined ? null : <span className={`chip briefing-tag tone-${tag.tone}`}>{tag.label}</span>;
}

function ItemLink({ item }: { readonly item: BriefingItem }): ReactElement {
  return (
    <a href={item.link} target="_blank" rel="noreferrer">
      {item.title}
    </a>
  );
}

function Actions({ briefing }: { readonly briefing: Briefing }): ReactElement | null {
  if (briefing.actions.length === 0) return null;
  return (
    <section>
      <h3>What you could do</h3>
      {briefing.actions.map((action, i) => {
        const item = actionItem(briefing, action);
        return (
          <div key={i} className="briefing-action">
            <b>{action.text}</b>
            {item && (
              <>
                {' · '}
                <ItemLink item={item} />
              </>
            )}
            <Steps steps={action.steps} />
          </div>
        );
      })}
    </section>
  );
}

function WentWrong({ briefing }: { readonly briefing: Briefing }): ReactElement | null {
  const problems = wentWrong(briefing);
  if (problems.length === 0) return null;
  return (
    <section className={`briefing-wrong ${briefing.status}`}>
      <h3>What went wrong, and how to fix it</h3>
      {problems.map((problem, i) => (
        <Problem key={i} {...problem} />
      ))}
    </section>
  );
}

/** Sources never set up: said, not hidden, but nothing went wrong. */
function NotConnected({ briefing }: { readonly briefing: Briefing }): ReactElement | null {
  if (briefing.notConnected.length === 0) return null;
  return (
    <section className="dim">
      <h3>Not connected</h3>
      {briefing.notConnected.map((problem, i) => (
        <Problem key={i} what={problem.what} steps={problem.steps} />
      ))}
    </section>
  );
}

function Problem({ what, steps }: { readonly what?: string; readonly steps: readonly string[] }): ReactElement {
  return (
    <div className="briefing-problem">
      {what}
      <Steps steps={steps} />
    </div>
  );
}

function Steps({ steps }: { readonly steps: readonly string[] }): ReactElement | null {
  if (steps.length === 0) return null;
  return (
    <ol>
      {steps.map((step, i) => (
        <li key={i}>{step}</li>
      ))}
    </ol>
  );
}
