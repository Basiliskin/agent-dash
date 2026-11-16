import { describe, expect, it } from 'vitest';
import { AGENT_NAME, SKILL_FILE, SKILL_LIMITS, agentCreated, newAgent, type NewAgentInput } from './new-agent.js';

const text = (s: string) => new TextEncoder().encode(s);
const ctx = { at: '2026-11-16T09:00:00.000Z', nextId: () => 'e1' };

const INPUT: NewAgentInput = {
  name: ' pdf-forms ',
  role: ' Fills in PDF forms. ',
  tools: ['Bash', ' Read ', 'Read', ''],
  maxTurns: 60,
  timeLimitMinutes: 30,
  model: ' ',
  skill: {
    name: 'pdf-forms',
    files: [
      { path: 'SKILL.md', bytes: text('---\nname: pdf-forms\n---\n') },
      { path: 'scripts/fill.py', bytes: text('print(1)') },
    ],
  },
};

const withFiles = (paths: string[]) => ({
  ...INPUT,
  skill: { name: 'pdf-forms', files: paths.map((path) => ({ path, bytes: text('x') })) },
});

describe('AGENT_NAME', () => {
  it('takes the names an agent folder may have', () => {
    expect(['builder', 'code-reviewer2'].every((n) => AGENT_NAME.test(n))).toBe(true);
    expect(['Builder', '../etc', 'a/b', '-x', ''].some((n) => AGENT_NAME.test(n))).toBe(false);
  });
});

describe(newAgent.name, () => {
  it('trims the fields, drops empty and repeated tools and an empty model, and lists the skill', () => {
    const agent = newAgent(INPUT, ['builder']);
    expect(agent.name).toBe('pdf-forms');
    expect(agent.role).toBe('Fills in PDF forms.\n');
    expect(agent.settings).toEqual({
      tools: ['Bash', 'Read'],
      maxTurns: 60,
      timeLimitMinutes: 30,
      skills: ['pdf-forms'],
    });
    expect(agent.skill.files.map((f) => f.path)).toEqual(['SKILL.md', 'scripts/fill.py']);
    expect(newAgent({ ...INPUT, model: ' opus ' }, []).settings.model).toBe('opus');
  });

  it('refuses a taken or bad name, an empty role, and limits that are not positive', () => {
    expect(() => newAgent(INPUT, ['pdf-forms'])).toThrow('There is already an agent named pdf-forms');
    expect(() => newAgent({ ...INPUT, name: 'PDF Forms' }, [])).toThrow('An agent name needs lowercase');
    expect(() => newAgent({ ...INPUT, skill: { ...INPUT.skill, name: '../x' } }, [])).toThrow('A skill name');
    expect(() => newAgent({ ...INPUT, role: ' ' }, [])).toThrow('An agent needs a role');
    expect(() => newAgent({ ...INPUT, maxTurns: 0 }, [])).toThrow('Max turns must be a positive number');
    expect(() => newAgent({ ...INPUT, timeLimitMinutes: Number.NaN }, [])).toThrow('The time limit must be');
  });

  it('refuses a skill without SKILL.md, with paths that leave its folder, repeated, too many or too big', () => {
    expect(SKILL_FILE).toBe('SKILL.md');
    expect(() => newAgent(withFiles(['README.md']), [])).toThrow('needs SKILL.md at its top');
    expect(() => newAgent(withFiles(['sub/SKILL.md']), [])).toThrow('needs SKILL.md');
    for (const bad of ['../x', '/etc/passwd', 'a//b', './a', 'a\\b']) {
      expect(() => newAgent(withFiles(['SKILL.md', bad]), [])).toThrow(`${bad} is not a path inside`);
    }
    expect(() => newAgent(withFiles(['SKILL.md', 'a', 'a']), [])).toThrow('a is in the skill twice');
    const many = Array.from({ length: SKILL_LIMITS.files }, (_, i) => `f${String(i)}`);
    expect(() => newAgent(withFiles(['SKILL.md', ...many]), [])).toThrow('at most 200 files');
    const big = { path: 'big.bin', bytes: new Uint8Array(SKILL_LIMITS.bytes) };
    const files = [...INPUT.skill.files, big];
    expect(() => newAgent({ ...INPUT, skill: { name: 'pdf-forms', files } }, [])).toThrow('at most 10 MB');
  });
});

describe(agentCreated.name, () => {
  it('records the settings, the skill and its file paths, not their contents', () => {
    expect(agentCreated(newAgent({ ...INPUT, model: 'opus' }, []), ctx)).toEqual({
      id: 'e1',
      type: 'agent.created',
      at: ctx.at,
      name: 'pdf-forms',
      actor: { kind: 'user' },
      tools: ['Bash', 'Read'],
      maxTurns: 60,
      timeLimitMinutes: 30,
      model: 'opus',
      skill: 'pdf-forms',
      files: ['SKILL.md', 'scripts/fill.py'],
    });
  });
});
