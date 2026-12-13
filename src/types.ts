export const layers = ["profile", "recent", "archive"] as const;
export type Layer = typeof layers[number];
export type Access = "off" | "ro" | "rw";
export type Binding = Readonly<{ vault: string; mode: "ro" | "rw" }>;
export type LayerConfig = Binding | string | null | { mode: "off" };
export type WorkspaceConfig = {
  enabled: boolean;
  automatic?: boolean;
  policy?: Preset | "follow" | "off" | "custom";
  revision?: string;
  vault?: string;
  mode?: Access;
} & Partial<Record<Layer, LayerConfig>>;
export type Preset = "private" | "profile" | "shared";
export interface Matrix {
  workspaces: Record<string, WorkspaceConfig>;
  preset?: Preset;
  names?: Record<string, string>;
  known?: string[];
  revision?: string;
}
export type Route = Readonly<Record<Layer, Binding | null>>;

export interface RecentEntry { date: string; text: string }
export interface Memory extends RecentEntry {
  id: string;
  source?: string;
  supersedes: string[];
  /** A correction was erased. Its predecessor stays historical. */
  retired?: true;
}
export interface Match extends RecentEntry { id: string; score: number }
export interface EmbeddingConfig {
  enabled: boolean;
  provider: "ollama" | "openai";
  model: string;
  /** Origin for Ollama, API base (including /v1) for OpenAI-compatible servers. */
  baseUrl?: string;
  allowRemote?: boolean;
  apiKey?: string;
  dimensions?: number;
}
export interface VectorIndex {
  indexVersion: 1;
  provider: EmbeddingConfig["provider"];
  model: string;
  endpointHash: string;
  dimensions: number;
  entries: { id: string; contentHash: string; vector: number[] }[];
  pending: string[];
}
