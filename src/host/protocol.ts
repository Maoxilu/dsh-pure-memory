import type { EmbeddingConfig } from "../types.js";

// Small structural contracts for the 0.2.1 host. Cordis supplies all services.
export type Off = () => unknown;
export interface DshMessage {
  id: string;
  role: string;
  source?: { kind?: string };
  content: Array<{ type: string; text?: string }>;
}
export interface Scope {
  systemPrompt: { section(s: {
    name: string; order: number; interpolate: false; text: (context: { agent?: Agent }) => string;
  }): Off };
  tools: { register(tool: RecallTool): Off };
}
export interface RecallTool {
  name: string;
  description: string;
  parameters: object;
  output: { schema: object; render(args: unknown, value: string): { type: "text"; text: string }[] };
  execute(args: { query?: unknown; topK?: unknown }, exec: { agent: Agent; signal: AbortSignal }): Promise<string>;
  isConcurrencySafe(): boolean;
}
export interface Agent {
  id: string;
  status: string;
  ctx: { inject(services: string[], register: (scope: Scope) => void): PromiseLike<unknown> & { dispose(): Promise<void> } };
  session: {
    id: string;
    header: { cwd?: string; parentSession?: string; origin?: string; delegationDepth?: number };
    requestHeader(): { config?: { provider?: string; model?: string } } | undefined;
    deriveMessages(): DshMessage[];
  };
}
export interface ModelChunk {
  type: string; index?: number; text?: string; reason?: { kind: string };
  block?: { type: string; text?: string };
}
export interface Llm {
  prepareCall(config: { provider: string; model: string; maxTokens: number }, signal: AbortSignal,
    configure: (controls: Record<string, unknown>, info: { reasoning?: { efforts: { id: string }[] } }) => object):
    Promise<{ config: Record<string, unknown>; stream(request: Record<string, unknown>): AsyncIterable<ModelChunk> }>;
}
export interface Host {
  agents: { list(): Agent[]; roots(): Agent[] };
  workspaceRegistry: { list(): { path: string; title: string }[] };
  llm: Llm;
  connection: { fetch: { register(options: {
    path: string; methods: string[]; requestBody: "buffered"; fetch(request: Request): Promise<Response>;
  }): Off } };
  on(event: "agent/created" | "agent/disposed" | "agent/status",
    callback: (event: { agent: Agent; status?: string; source?: string }) => unknown): Off;
  on(event: "session/event", callback: (session: Agent["session"], event: { type: string }) => void): Off;
  effect(init: () => Off, label: string): Off;
  logger: { warn(message: string): void };
}
export interface Settings {
  dataDir?: string;
  idleMs?: number;
  minMessages?: number;
  timeoutMs?: number;
  embeddings?: EmbeddingConfig;
}
