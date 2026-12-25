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

/** A repo on github.com. `gh` also takes `HOST/OWNER/REPO` and whole addresses, which would send it to another host. */
const REPO = /^(?:github\.com\/)?[\w.-]+\/[\w.-]+$/;
/** The commands that read one item, which `gh` also takes as an address on any host. */
const READS_ITEM: readonly string[] = ['pr view', 'pr diff', 'pr checks', 'issue view'];
const ITEM = /^(?:\d+|https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/(?:pull|issues)\/\d+(?:[/?#]\S*)?)$/;
/** What `--json` takes. */
const FIELDS = /^[A-Za-z]+(?:,[A-Za-z]+)*$/;

/**
 * Why a routine's agent may not run `gh` with these arguments; nothing when it may. Every argument that starts with a
 * dash must be a listed flag written in full, even where `gh` would read it as the flag before's value, so what `gh`
 * makes of the rest never matters. That refuses `--` and short flags too, as several of those can hide in one word.
 *
 * It may reach github.com only: a host named by planted text would be sent whatever the agent put in the address.
 * It must name the repo it reads, as `gh` would otherwise take the one of the folder it runs in.
 */
export function ghReadProblem(args: readonly string[]): string | undefined {
  const command = args.slice(0, 2).join(' ');
  const flags = Object.hasOwn(GH_READS, command) ? GH_READS[command] : undefined;
  if (flags === undefined) {
    return `A routine may only run gh ${Object.keys(GH_READS).join(', gh ')}, with the command as the first two arguments`;
  }
  const refused = args.slice(2).find((arg) => arg.startsWith('-') && !flags.includes(LONG_FLAG.exec(arg)?.[1] ?? ''));
  if (refused !== undefined) {
    return `gh ${command} may not get ${refused} here; it takes only ${flags.map((flag) => `--${flag}`).join(', ')}`;
  }
  return repoProblem(args) ?? (READS_ITEM.includes(command) ? itemProblem(args.slice(2)) : undefined) ?? noRepo(args);
}

/** The searches need no repo, and an item's address names its own. */
function noRepo(args: readonly string[]): string | undefined {
  const command = args.slice(0, 2).join(' ');
  if (command.startsWith('search ') || reposIn(args).length > 0) return undefined;
  const missing = `gh ${command} must name its repo here; add --repo owner/name`;
  if (!READS_ITEM.includes(command)) return missing;
  if (args.some((arg) => arg.startsWith('https:'))) return undefined;
  return `${missing}, or give the item's https://github.com address`;
}

function reposIn(args: readonly string[]): string[] {
  return args.flatMap((arg, i) => {
    if (arg === '--repo') return [args[i + 1] ?? ''];
    return arg.startsWith('--repo=') ? [arg.slice('--repo='.length)] : [];
  });
}

function repoProblem(args: readonly string[]): string | undefined {
  const refused = reposIn(args).find((repo) => !REPO.test(repo));
  if (refused === undefined) return undefined;
  return `--repo may not be "${refused}" here; it takes one repo on github.com, as owner/name`;
}

/** Holds every word to an item, or to the value of the flag right before it, whichever of the two `gh` takes it for. */
function itemProblem(args: readonly string[]): string | undefined {
  const refused = args.find((arg, i) => {
    const before = args[i - 1];
    if (arg.startsWith('-') || before === '--repo') return false;
    return !ITEM.test(arg) && !(before === '--json' && FIELDS.test(arg));
  });
  if (refused === undefined) return undefined;
  return `"${refused}" may not be read here; give a number, or the item's https://github.com address`;
}
