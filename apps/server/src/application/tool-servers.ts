import type { AgentProfile, ToolServer, ToolServerFile } from './ports.js';

/** Each tool server an agent names, with why it cannot be used: its file is missing or has a problem. */
export function agentServerStatus(
  profile: Pick<AgentProfile, 'mcp'>,
  files: readonly ToolServerFile[],
): { name: string; problem?: string }[] {
  return profile.mcp.map((name) => {
    const file = files.find((f) => f.name === name);
    if (!file) return { name, problem: `there is no tool server file tools/${name}.json` };
    return 'problem' in file ? { name, problem: file.problem } : { name };
  });
}

/** The tool servers an agent's session gets. Throws when one cannot be used, so the task does not start without it. */
export function agentServers(
  profile: Pick<AgentProfile, 'name' | 'mcp'>,
  files: readonly ToolServerFile[],
): ToolServer[] {
  const broken = agentServerStatus(profile, files).find((s) => s.problem !== undefined);
  if (broken) throw new Error(`${profile.name}'s tool server ${broken.name} cannot be used: ${String(broken.problem)}`);
  return files.flatMap((f) => ('server' in f && profile.mcp.includes(f.name) ? [f.server] : []));
}
