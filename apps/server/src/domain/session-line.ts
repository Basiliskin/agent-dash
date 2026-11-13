import type { SessionLineSummary } from '@agent-board/events';

const MAX_TEXT = 500;

type Json = Record<string, unknown>;

/**
 * Turns one raw stream-json line from a Claude Code session into readable entries.
 * Never throws: a line that is not JSON becomes one `unparsed` entry.
 */
export function summarizeSessionLine(raw: string): SessionLineSummary[] {
  const event = parseObject(raw);
  if (!event) return [{ kind: 'unparsed', text: clip(raw) }];
  switch (event['type']) {
    case 'system':
      return [summarizeSystem(event)];
    case 'assistant':
      return contentBlocks(event).flatMap(summarizeAssistantBlock);
    case 'user':
      return contentBlocks(event).flatMap(summarizeToolResult);
    case 'rate_limit_event':
      return [summarizeRateLimit(event)];
    case 'result':
      return [summarizeResult(event)];
    default:
      return [{ kind: 'other', text: text(event['type']) || 'unknown event' }];
  }
}

function summarizeSystem(event: Json): SessionLineSummary {
  const subtype = text(event['subtype']);
  if (subtype === 'init')
    return { kind: 'init', text: `Session started with ${text(event['model']) || 'unknown model'}` };
  if (subtype === 'permission_denied') {
    return {
      kind: 'permission_denied',
      text: clip(text(event['message'])),
      toolName: text(event['tool_name']),
      isError: true,
    };
  }
  return { kind: 'other', text: `system/${subtype}` };
}

function summarizeAssistantBlock(block: Json): SessionLineSummary[] {
  if (block['type'] === 'text') return [{ kind: 'assistant_text', text: clip(text(block['text'])) }];
  if (block['type'] === 'tool_use') {
    const name = text(block['name']);
    return [{ kind: 'tool_call', toolName: name, text: clip(`${name} ${describeInput(block['input'])}`) }];
  }
  return [];
}

function summarizeToolResult(block: Json): SessionLineSummary[] {
  if (block['type'] !== 'tool_result') return [];
  return [{ kind: 'tool_result', text: clip(resultText(block['content'])), isError: block['is_error'] === true }];
}

function summarizeRateLimit(event: Json): SessionLineSummary {
  const window = asObject(asObject(asObject(event['rate_limit_info'])?.['unifiedWindows'])?.['five_hour']);
  const utilization = window?.['utilization'];
  if (typeof utilization !== 'number') return { kind: 'rate_limit', text: 'Plan usage updated' };
  const resetsAt = window?.['resetsAt'];
  return {
    kind: 'rate_limit',
    text: `Plan usage: ${String(Math.round(utilization * 100))}% of the five-hour window`,
    fiveHourUtilization: utilization,
    // Claude Code gives the reset time in Unix seconds.
    ...(typeof resetsAt === 'number' ? { fiveHourResetsAt: new Date(resetsAt * 1000).toISOString() } : {}),
  };
}

function summarizeResult(event: Json): SessionLineSummary {
  const summary: SessionLineSummary = {
    kind: 'result',
    text: text(event['result']),
    isError: event['is_error'] === true,
  };
  return {
    ...summary,
    ...numberField('costUsd', event['total_cost_usd']),
    ...numberField('turns', event['num_turns']),
    ...numberField('durationMs', event['duration_ms']),
    ...(event['subtype'] === 'error_max_turns' ? { hitTurnLimit: true } : {}),
  };
}

function numberField<K extends string>(key: K, value: unknown): Partial<Record<K, number>> {
  return typeof value === 'number' ? ({ [key]: value } as Record<K, number>) : {};
}

/** The most telling field of a tool's input: a command, a file path or a pattern. */
function describeInput(input: unknown): string {
  const fields = asObject(input);
  if (!fields) return '';
  const key = ['command', 'file_path', 'pattern', 'path'].find((k) => typeof fields[k] === 'string');
  return key ? text(fields[key]) : JSON.stringify(fields);
}

function resultText(content: unknown): string {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  return content.map((part: unknown) => text(asObject(part)?.['text'])).join('\n');
}

function contentBlocks(event: Json): Json[] {
  const content = asObject(event['message'])?.['content'];
  if (!Array.isArray(content)) return [];
  return content.map((block: unknown) => asObject(block)).filter((block): block is Json => block !== undefined);
}

function parseObject(raw: string): Json | undefined {
  try {
    return asObject(JSON.parse(raw));
  } catch {
    return undefined;
  }
}

function asObject(value: unknown): Json | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Json) : undefined;
}

function text(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function clip(value: string): string {
  return value.length > MAX_TEXT ? `${value.slice(0, MAX_TEXT)}…` : value;
}
