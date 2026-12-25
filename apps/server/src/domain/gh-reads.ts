/** The flags every `gh search` command a routine may run takes. */
const SEARCH = [
  ...['app', 'archived', 'assignee', 'author', 'closed', 'commenter', 'comments', 'created', 'interactions'],
  ...['involves', 'json', 'label', 'language', 'limit', 'locked', 'match', 'mentions', 'milestone', 'no-assignee'],
  ...['no-label', 'no-milestone', 'no-project', 'order', 'owner', 'project', 'reactions', 'repo', 'sort', 'state'],
  ...['team-mentions', 'updated', 'visibility'],
];

/**
 * The only `gh` commands a routine's agent may run, each with the only flags it may give. All of them read. `--web` is
 * left out as it opens the user's browser, `--watch` as it never ends, and `--jq` and `--template` as they are small
 * programs, and a jq program can print the environment `gh` runs in.
 */
export const GH_READS: Readonly<Record<string, readonly string[]>> = {
  'pr list': [
    ...['app', 'assignee', 'author', 'base', 'draft', 'head', 'json', 'label', 'limit', 'repo', 'search', 'state'],
  ],
  'pr view': ['comments', 'json', 'repo'],
  'pr diff': ['name-only', 'patch', 'repo'],
  'pr checks': ['json', 'repo', 'required'],
  'search prs': [
    ...SEARCH,
    ...['base', 'checks', 'draft', 'head', 'merged', 'merged-at', 'review', 'review-requested', 'reviewed-by'],
  ],
  'search issues': [...SEARCH, 'include-prs'],
  'issue view': ['comments', 'json', 'repo'],
};

const LONG_FLAG = /^--([a-z][a-z-]*)(?:=|$)/;

/**
 * Why a routine's agent may not run `gh` with these arguments; nothing when it may. Every argument that starts with a
 * dash must be a listed flag written in full, even where `gh` would read it as the flag before's value, so what `gh`
 * makes of the rest never matters. That refuses `--` and short flags too, as several of those can hide in one word.
 */
export function ghReadProblem(args: readonly string[]): string | undefined {
  const command = args.slice(0, 2).join(' ');
  const flags = Object.hasOwn(GH_READS, command) ? GH_READS[command] : undefined;
  if (flags === undefined) {
    return `A routine may only run gh ${Object.keys(GH_READS).join(', gh ')}, with the command as the first two arguments`;
  }
  const refused = args.slice(2).find((arg) => arg.startsWith('-') && !flags.includes(LONG_FLAG.exec(arg)?.[1] ?? ''));
  if (refused === undefined) return undefined;
  return `gh ${command} may not get ${refused} here; it takes only ${flags.map((flag) => `--${flag}`).join(', ')}`;
}
