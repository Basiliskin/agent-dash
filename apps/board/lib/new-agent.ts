/** Making an agent from a skill folder: what the dialog fills in from SKILL.md, and what it sends the server. */

/** The tools an agent gets when its SKILL.md has no `allowed-tools`: the builder's. */
export const DEFAULT_TOOLS = ['Bash', 'Read', 'Edit', 'Write', 'Glob', 'Grep', 'TodoWrite'] as const;

const AGENT_NAME = /^[a-z][a-z0-9-]*$/;

/** One file of the picked folder, by its path inside the skill folder. */
export interface SkillPath<F> {
  readonly path: string;
  readonly file: F;
}

/**
 * The picked folder's name and its files, by their path inside it. A browser names each file from the picked
 * folder down (`pdf-forms/scripts/fill.py`); hidden files and folders, such as `.DS_Store` or `.git`, are left out.
 */
export function skillPaths<F>(picked: readonly { relativePath: string; file: F }[]): {
  folder: string;
  files: SkillPath<F>[];
} {
  const folder = picked[0]?.relativePath.split('/')[0] ?? '';
  const files = picked
    .map(({ relativePath, file }) => ({ path: relativePath.split('/').slice(1).join('/'), file }))
    .filter(({ path }) => path !== '' && !path.split('/').some((part) => part.startsWith('.')));
  return { folder, files };
}

/** What SKILL.md's frontmatter says, for the fields the dialog uses. */
export interface SkillHeader {
  readonly name?: string;
  readonly description?: string;
  /** The tools `allowed-tools` names, without their rules: `Bash(git:*)` is `Bash`. */
  readonly tools?: string[];
}

/** Reads SKILL.md's frontmatter: one `key: value` a line, with lists and folded text indented under their key. */
export function skillHeader(skillMd: string): SkillHeader {
  const lines = skillMd.replace(/\r\n/g, '\n').split('\n');
  if (lines[0]?.trim() !== '---') return {};
  const end = lines.indexOf('---', 1);
  const fields = frontmatter(lines.slice(1, end === -1 ? lines.length : end));
  const tools = fields.get('allowed-tools');
  return {
    ...optional('name', fields.get('name')),
    ...optional('description', fields.get('description')),
    ...(tools === undefined || tools === '' ? {} : { tools: toolNames(tools) }),
  };
}

function optional<K extends string>(key: K, value: string | undefined): Partial<Record<K, string>> {
  return value === undefined || value === '' ? {} : ({ [key]: value } as Record<K, string>);
}

/**
 * Each top-level key with its value, and the indented lines under it (list items, or text after `>` or `|`) joined
 * by spaces.
 */
function frontmatter(lines: readonly string[]): Map<string, string> {
  const fields = new Map<string, string>();
  let key: string | undefined;
  for (const line of lines) {
    const top = /^([A-Za-z][\w-]*):\s*(.*)$/.exec(line);
    if (top) {
      key = String(top[1]);
      const value = unquote(String(top[2]));
      fields.set(key, /^[>|][-+]?$/.test(value) ? '' : value);
    } else if (key !== undefined && /^\s+\S/.test(line)) {
      const more = unquote(line.trim().replace(/^-\s*/, ''));
      fields.set(key, [fields.get(key), more].filter((part) => part !== '').join(' '));
    }
  }
  return fields;
}

function unquote(value: string): string {
  const trimmed = value.trim();
  return /^(["']).*\1$/.test(trimmed) ? trimmed.slice(1, -1) : trimmed;
}

/** Tool names from an `allowed-tools` value: `Bash(git add:*), Read Write` gives Bash, Read and Write. */
function toolNames(value: string): string[] {
  const names = [...value.replace(/\([^)]*\)/g, '').matchAll(/[A-Za-z_][\w-]*/g)].map((m) => m[0]);
  return [...new Set(names)];
}

/** A name made fit for a folder: lowercase letters, digits and dashes, starting with a letter. */
export function folderName(raw: string): string {
  const name = raw
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^[^a-z]+/, '')
    .replace(/-+$/, '');
  return name === '' ? 'agent' : name;
}

/** The name, or the first of `<name>-2`, `<name>-3`… that no agent has. */
export function freeName(name: string, taken: readonly string[]): string {
  let n = 1;
  const candidate = () => (n === 1 ? name : `${name}-${String(n)}`);
  while (taken.includes(candidate())) n += 1;
  return candidate();
}

/** The dialog's fields, as text the user can change. */
export interface NewAgentForm {
  readonly name: string;
  readonly role: string;
  /** Comma-separated tool names. */
  readonly tools: string;
  /** Where the tools came from, to say so beside them. */
  readonly toolsFrom: 'skill' | 'default';
  readonly maxTurns: string;
  readonly timeLimitMinutes: string;
  /** Empty for Claude Code's default. */
  readonly model: string;
  /** The skill's folder name inside the agent, `agents/<name>/skills/<skill>/`. */
  readonly skill: string;
}

/**
 * The dialog's first fields for a skill: its name, cleaned and made free; a role from its description that points
 * at the skill; its `allowed-tools`, or the default set; and the builder's limits.
 */
export function newAgentForm(folder: string, skillMd: string, taken: readonly string[]): NewAgentForm {
  const header = skillHeader(skillMd);
  const skill = folderName(header.name ?? folder);
  const about = header.description ?? `You do the work the ${skill} skill describes.`;
  return {
    name: freeName(skill, taken),
    role: `${about}\n\nUse the \`${skill}\` skill for this work: it is in your skills, with any scripts and references it needs.`,
    tools: (header.tools ?? DEFAULT_TOOLS).join(', '),
    toolsFrom: header.tools === undefined ? 'default' : 'skill',
    maxTurns: '60',
    timeLimitMinutes: '30',
    model: '',
    skill,
  };
}

/** What stops the agent being made, as the server would say it; nothing when the fields are fine. */
export function newAgentProblem(form: NewAgentForm, taken: readonly string[]): string | undefined {
  const name = form.name.trim();
  if (!AGENT_NAME.test(name)) return 'A name needs lowercase letters, digits and dashes, starting with a letter';
  if (taken.includes(name)) return `There is already an agent named ${name}`;
  if (form.role.trim() === '') return 'An agent needs a role';
  if (!isPositive(form.maxTurns)) return 'Max turns must be a positive number';
  if (!isPositive(form.timeLimitMinutes)) return 'The time limit must be a positive number';
  return undefined;
}

function isPositive(text: string): boolean {
  const number = Number(text);
  return text.trim() !== '' && Number.isFinite(number) && number > 0;
}

/** A skill file as the server takes it: its path inside the skill and its contents in base64. */
export interface SkillFileBody {
  readonly path: string;
  readonly data: string;
}

/** The body of `POST /agents`. */
export interface NewAgentBody {
  readonly name: string;
  readonly role: string;
  readonly tools: string[];
  readonly maxTurns: number;
  readonly timeLimitMinutes: number;
  readonly model?: string;
  readonly skill: { readonly name: string; readonly files: readonly SkillFileBody[] };
}

export function newAgentBody(form: NewAgentForm, files: readonly SkillFileBody[]): NewAgentBody {
  const model = form.model.trim();
  return {
    name: form.name.trim(),
    role: form.role,
    tools: form.tools
      .split(',')
      .map((tool) => tool.trim())
      .filter((tool) => tool !== ''),
    maxTurns: Number(form.maxTurns),
    timeLimitMinutes: Number(form.timeLimitMinutes),
    ...(model === '' ? {} : { model }),
    skill: { name: form.skill, files },
  };
}
