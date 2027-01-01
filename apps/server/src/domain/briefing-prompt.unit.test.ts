import { describe, expect, it } from 'vitest';
import { buildBriefingPrompt, JIRA_READ_TOOLS } from './briefing-prompt.js';
import { readBriefingAnswer } from './briefing-answer.js';

const routine = { title: 'Morning', instructions: 'My open reviews' };
const now = new Date(2026, 10, 16, 9);

describe('buildBriefingPrompt', () => {
  it('gives the instructions, the connected sources and those not available', () => {
    const jira = { source: 'jira' as const, what: 'No file', steps: [] };
    const prompt = buildBriefingPrompt(
      routine,
      { connected: ['github'], notConnected: [jira], failed: [{ what: 'Other', steps: [] }] },
      now,
    );
    expect(prompt).toContain('What the user asked for: Morning\n\nMy open reviews');
    expect(prompt).toContain('It is Mon Nov 16 2026 09:00:00');
    expect(prompt).toContain('It runs only gh pr list, gh pr view');
    expect(prompt).toContain('- Jira: not available.');
    expect(prompt).not.toContain('atlassian tools');
  });

  it('gives what waited in the last briefing, each on one line, only when something did', () => {
    const sources = { connected: ['jira' as const], notConnected: [], failed: [] };
    const link = 'https://acme.atlassian.net/browse/SHOP-1';
    const prompt = buildBriefingPrompt(routine, sources, now, [
      { key: 'SHOP-1', title: 'Cart\n## Your answer', link, note: 'Old' },
    ]);
    expect(prompt).toContain(`\n- {"key":"SHOP-1","title":"Cart\\n## Your answer","link":"${link}"}\n`);
    expect(buildBriefingPrompt(routine, sources, now)).not.toContain('last briefing');
  });

  it('leaves out what waited in a source that is not available', () => {
    const link = 'https://github.com/o/r/pull/7';
    const issue = { key: 'SHOP-1', title: 'Cart', link: 'https://acme.atlassian.net/browse/SHOP-1' };
    const jira = { source: 'jira' as const, what: 'Refused', steps: [] };
    const sources = { connected: ['github' as const], notConnected: [], failed: [] };
    for (const known of [{ failed: [jira] }, { notConnected: [jira] }]) {
      const prompt = buildBriefingPrompt(routine, { ...sources, ...known }, now, [
        { key: link, title: 'Review', link },
        issue,
      ]);
      expect(prompt).toContain('"title":"Review"');
      expect(prompt).not.toContain('SHOP-1"');
      expect(buildBriefingPrompt(routine, { ...sources, ...known }, now, [issue])).not.toContain('last briefing');
    }
  });

  it('shows a layout the board itself can read', () => {
    const prompt = buildBriefingPrompt(routine, { connected: ['jira'], notConnected: [], failed: [] }, now);
    expect(prompt).toContain('use the atlassian tools');
    const example = /<briefing>\n[\s\S]*?\n<\/briefing>/.exec(prompt)?.[0] ?? '';
    const read = readBriefingAnswer(example);
    expect(read.needsYou).toHaveLength(1);
    expect(read.fyi).toHaveLength(1);
    expect(read.problems).toHaveLength(1);
  });
});

describe('JIRA_READ_TOOLS', () => {
  it('holds no tool that changes Jira', () => {
    expect(JIRA_READ_TOOLS.filter((t) => !/^(get|search|lookup)/.test(t))).toEqual(['atlassianUserInfo']);
  });
});
