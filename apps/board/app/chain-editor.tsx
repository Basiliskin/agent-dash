'use client';

import { Fragment, useState, type ReactElement } from 'react';
import type { AgentView, TemplateView } from '@agent-board/events';
import { exactTemplate } from '../lib/chain-composer';
import {
  chainProblem,
  firstFree,
  insertStep,
  isWaiting,
  moveStep,
  removeAt,
  swapAgent,
  toggleStop,
  type DraftStep,
} from '../lib/edit-chain';
import { usePhone } from './use-phone';

interface ChainEditorProps {
  readonly agents: readonly AgentView[];
  readonly templates: readonly TemplateView[];
  readonly steps: readonly DraftStep[];
  readonly onSteps: (steps: DraftStep[]) => void;
}

/** What the agent picker is open for: a new step in a gap, or another agent for a step. */
type Picking = { readonly at: number } | { readonly swap: number };

/**
 * The card's chain in its Edit form, one box per task. Drag a waiting task onto a + to move it, click a + to put an
 * agent there, or click a task's agent to give it another; ‹ and › move a task from the keyboard. On a phone, where a
 * finger cannot drag, the tasks are a list from top to bottom and ↑ and ↓ move one. Tasks that have started are
 * greyed out and stay where they are, with no + before them.
 */
export function ChainEditor({ agents, templates, steps, onSteps }: ChainEditorProps): ReactElement {
  const [picking, setPicking] = useState<Picking>();
  const change = (next: DraftStep[]) => {
    setPicking(undefined);
    onSteps(next);
  };
  return (
    <div className="chain-editor" role="group" aria-label="Chain">
      <ChainRow steps={steps} picking={picking} onPicking={setPicking} onSteps={change} />
      {picking !== undefined && (
        <AgentPicker
          agents={agents}
          label={
            'at' in picking
              ? `Add at place ${String(picking.at + 1)}:`
              : `Instead of ${steps[picking.swap]?.agent ?? ''}:`
          }
          onPick={(agent) => {
            change(
              'at' in picking
                ? insertStep(steps, picking.at, agent, { templates, agents })
                : swapAgent(steps, picking.swap, agent, { templates, agents }),
            );
          }}
          onCancel={() => {
            setPicking(undefined);
          }}
        />
      )}
      <ChainVerdict steps={steps} template={exactTemplate(templates, steps)?.name} />
    </div>
  );
}

interface ChainRowProps {
  readonly steps: readonly DraftStep[];
  readonly picking: Picking | undefined;
  readonly onPicking: (picking: Picking) => void;
  readonly onSteps: (steps: DraftStep[]) => void;
}

/** The tasks in order, with a + before each waiting one and at the end. */
function ChainRow({ steps, picking, onPicking, onSteps }: ChainRowProps): ReactElement {
  const [dragged, setDragged] = useState<number>();
  const phone = usePhone();
  const free = firstFree(steps);
  const slot = (at: number) => (
    <Slot
      at={at}
      open={picking !== undefined && 'at' in picking && picking.at === at}
      onPick={() => {
        onPicking({ at });
      }}
      onDrop={
        dragged === undefined
          ? undefined
          : () => {
              onSteps(moveStep(steps, dragged, at));
            }
      }
    />
  );
  return (
    <div className="chain-editor-row">
      {steps.map((step, i) => (
        <Fragment key={step.key}>
          {i >= free && slot(i)}
          <StepBox
            step={step}
            index={i}
            steps={steps}
            phone={phone}
            picking={picking !== undefined && 'swap' in picking && picking.swap === i}
            onSteps={onSteps}
            onSwap={() => {
              onPicking({ swap: i });
            }}
            onDrag={setDragged}
          />
        </Fragment>
      ))}
      {slot(steps.length)}
    </div>
  );
}

interface SlotProps {
  readonly at: number;
  readonly open: boolean;
  readonly onPick: () => void;
  /** Drops the dragged task here; absent while nothing is dragged. */
  readonly onDrop: (() => void) | undefined;
}

/** A + between tasks: click it to put an agent there, or drop a dragged task on it. */
function Slot({ at, open, onPick, onDrop }: SlotProps): ReactElement {
  const [over, setOver] = useState(false);
  return (
    <button
      type="button"
      className={`chain-editor-slot${over ? ' over' : ''}`}
      aria-label={`Add an agent at place ${String(at + 1)}`}
      aria-pressed={open}
      title="Add an agent here, or drop a task here"
      onClick={onPick}
      onDragOver={(e) => {
        if (onDrop === undefined) return;
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => {
        setOver(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        onDrop?.();
      }}
    >
      +
    </button>
  );
}

interface StepBoxProps {
  readonly step: DraftStep;
  readonly index: number;
  readonly steps: readonly DraftStep[];
  /** A phone's width: the tasks run down the page, and none is dragged. */
  readonly phone: boolean;
  /** Whether the agent picker is open to give this task another agent. */
  readonly picking: boolean;
  readonly onSteps: (steps: DraftStep[]) => void;
  readonly onSwap: () => void;
  readonly onDrag: (index: number | undefined) => void;
}

/** One task: its agent and title; a waiting one can be dragged, moved, removed, swapped and made a stop. */
function StepBox({ step, index, steps, phone, picking, onSteps, onSwap, onDrag }: StepBoxProps): ReactElement {
  const waiting = isWaiting(step);
  const last = index === steps.length - 1;
  return (
    <div
      className={stepClass(step, waiting, picking)}
      draggable={waiting && !phone}
      onDragStart={(e) => {
        e.dataTransfer.setData('text/plain', step.key);
        e.dataTransfer.effectAllowed = 'move';
        onDrag(index);
      }}
      onDragEnd={() => {
        onDrag(undefined);
      }}
    >
      <StepAgent step={step} waiting={waiting} picking={picking} onSwap={onSwap} />
      <span className="chain-editor-title">{step.title}</span>
      <div className="chain-editor-tools">
        {waiting && !last && (
          <button
            type="button"
            aria-pressed={step.checkpoint !== undefined}
            title="Stop the card for you after this task"
            onClick={() => {
              onSteps(toggleStop(steps, index));
            }}
          >
            stop after
          </button>
        )}
        {!waiting && step.checkpoint !== undefined && <span className="dim">stops after</span>}
        {waiting && <MoveButtons index={index} steps={steps} onSteps={onSteps} agent={step.agent} phone={phone} />}
      </div>
    </div>
  );
}

interface StepAgentProps {
  readonly step: DraftStep;
  readonly waiting: boolean;
  readonly picking: boolean;
  readonly onSwap: () => void;
}

/** A task's agent: a button that opens the agent picker while the task waits, plain text with its state once started. */
function StepAgent({ step, waiting, picking, onSwap }: StepAgentProps): ReactElement {
  if (!waiting)
    return (
      <span className="chain-editor-agent">
        {step.agent} <span className="dim">{step.started}</span>
      </span>
    );
  return (
    <button
      type="button"
      className="chain-editor-agent"
      title="Give this task another agent"
      aria-expanded={picking}
      onClick={onSwap}
    >
      {step.agent}
    </button>
  );
}

/** A task box's class: greyed out once started, outlined when new or when the agent picker is open for it. */
function stepClass(step: DraftStep, waiting: boolean, picking: boolean): string {
  return `chain-editor-step${waiting ? '' : ' started'}${step.taskId === undefined ? ' new' : ''}${picking ? ' picking' : ''}`;
}

interface MoveButtonsProps {
  readonly index: number;
  readonly steps: readonly DraftStep[];
  readonly onSteps: (steps: DraftStep[]) => void;
  readonly agent: string;
  readonly phone: boolean;
}

/**
 * ‹ and › move a waiting task one place, for the keyboard; on a phone, where the tasks run down the page, they are ↑
 * and ↓, and the way to move one. ✕ takes it out.
 */
function MoveButtons({ index, steps, onSteps, agent, phone }: MoveButtonsProps): ReactElement {
  return (
    <>
      <button
        type="button"
        className="chain-editor-move"
        aria-label={`Move ${agent} earlier`}
        disabled={index <= firstFree(steps)}
        onClick={() => {
          onSteps(moveStep(steps, index, index - 1));
        }}
      >
        {phone ? '↑' : '‹'}
      </button>
      <button
        type="button"
        aria-label={`Move ${agent} later`}
        disabled={index >= steps.length - 1}
        onClick={() => {
          onSteps(moveStep(steps, index, index + 2));
        }}
      >
        {phone ? '↓' : '›'}
      </button>
      <button
        type="button"
        aria-label={`Remove ${agent}`}
        onClick={() => {
          onSteps(removeAt(steps, index));
        }}
      >
        ✕
      </button>
    </>
  );
}

interface AgentPickerProps {
  readonly agents: readonly AgentView[];
  /** What picking an agent does, shown before the agents. */
  readonly label: string;
  readonly onPick: (agent: string) => void;
  readonly onCancel: () => void;
}

/** Every agent, to put in a gap or give a task. */
function AgentPicker({ agents, label, onPick, onCancel }: AgentPickerProps): ReactElement {
  return (
    <div className="chain-editor-picker" role="group" aria-label="Pick an agent">
      <span className="dim">{label}</span>
      {agents.map((a) => (
        <button
          key={a.name}
          type="button"
          title={a.summary}
          onClick={() => {
            onPick(a.name);
          }}
        >
          {a.name}
        </button>
      ))}
      <button type="button" onClick={onCancel}>
        Cancel
      </button>
    </div>
  );
}

/** Why the chain cannot be saved, or which template it is. */
function ChainVerdict({ steps, template }: { steps: readonly DraftStep[]; template: string | undefined }) {
  const problem = chainProblem(steps);
  if (problem !== undefined) return <p className="error">{problem}</p>;
  if (template === undefined) return <p className="hint">This chain is no template&apos;s.</p>;
  return (
    <p className="hint">
      This chain is the <b>{template}</b> template.
    </p>
  );
}
