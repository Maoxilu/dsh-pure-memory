import { Runtime } from "./host/runtime.js";
import { endpoint, panel } from "./host/panel.js";
import type { Agent, Host, Settings } from "./host/protocol.js";

export const inject = ["agents", "workspaceRegistry", "llm", "systemPrompt", "tools", "connection"];

export function apply(ctx: Host, config: Settings = {}) {
  const memory = new Runtime(ctx, config);
  const warn = () => ctx.logger.warn("pure-memory: skipped an unavailable memory operation");
  const connect = (agent: Agent, fresh: boolean) =>
    memory.serial(() => memory.connect(agent, fresh)).catch(warn);
  ctx.effect(() => () => memory.dispose(), "pure-memory: release agent scopes and timers");
  ctx.connection.fetch.register({
    path: endpoint, methods: ["POST"], requestBody: "buffered", fetch: request => panel(memory, request),
  });
  ctx.on("agent/created", ({ agent, source }) => connect(agent, source === "startup"));
  ctx.on("agent/status", ({ agent, status }) => memory.status(agent, status ?? agent.status));
  ctx.on("agent/disposed", ({ agent }) => { void memory.detach(agent).catch(warn); });
  ctx.on("session/event", (session, event) => {
    if (event.type !== "compaction/summary") return;
    for (const live of memory.live.values()) if (live.agent.session === session) live.compacted = true;
  });
  for (const agent of ctx.agents.list()) void connect(agent, false);
}
