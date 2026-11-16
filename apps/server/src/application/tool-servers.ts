import type { SkippedToolServer, ToolServerView } from '@agent-board/events';
import type { AgentProfile } from './ports.js';
import type { ToolServer, ToolServerFile } from './tool-server-ports.js';

/** Each tool server an agent names, with why it cannot be used: its file is missing or has a problem. */
export function agentServerStatus(
  profile: Pick<AgentProfile, 'mcp'>,
  files: readonly ToolServerFile[],
): { name: string; problem?: string }[] {
  return profile.mcp.map((name) => {
    const file = files.find((f) => f.name === name);
    return file && 'server' in file ? { name } : { name, problem: problemOf(name, file) };
  });
}

function problemOf(name: string, file: Extract<ToolServerFile, { problem: string }> | undefined): string {
  return file ? file.problem : `there is no tool server file tools/${name}.json`;
}

/** The tool servers a session gets, and those its agent names that it does not get, with why. */
export interface PickedServers {
  readonly servers: ToolServer[];
  readonly skipped: SkippedToolServer[];
}

/** Whether a file is for a server that is off until a project ticks it on. */
function isPerProject(file: ToolServerFile): boolean {
  return 'server' in file ? file.server.perProject : file.perProject === true;
}

/**
 * The tool servers an agent's session gets. A per-project server the card's project has not ticked on (`ticked`,
 * absent for a card with no project) is skipped, even when its file has a problem. Throws when any other server
 * cannot be used, so the task does not start without it.
 */
export function agentServers(
  profile: Pick<AgentProfile, 'name' | 'mcp'>,
  files: readonly ToolServerFile[],
  ticked?: readonly string[],
): PickedServers {
  const picked: PickedServers = { servers: [], skipped: [] };
  for (const name of profile.mcp) {
    const file = files.find((f) => f.name === name);
    if (file && isPerProject(file) && !ticked?.includes(name)) {
      picked.skipped.push({ name, reason: ticked ? 'not on for this project' : 'the card has no project' });
    } else if (file && 'server' in file) {
      picked.servers.push(file.server);
    } else {
      throw new Error(`${profile.name}'s tool server ${name} cannot be used: ${problemOf(name, file)}`);
    }
  }
  return picked;
}

/** Every file in `tools/`, as the Projects page's picker lists them. */
export function toolServerViews(files: readonly ToolServerFile[]): ToolServerView[] {
  return files.map((file) => ({
    name: file.name,
    perProject: isPerProject(file),
    ...('server' in file && file.server.kind === 'remote' ? { remote: true as const } : {}),
    ...('problem' in file ? { problem: file.problem } : {}),
  }));
}
