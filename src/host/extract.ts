import { createHash, randomUUID } from "node:crypto";
import { EXTRACTION_PROMPT, rejectReason } from "../core/gatekeeper.js";
import { layers, type Layer, type Route } from "../types.js";
import type { Agent, Llm } from "./protocol.js";

export const hash = (s: string) => createHash("sha256").update(s).digest("hex");
export interface Input { key: string; text: string }
export interface Candidate { source: string; layer: Layer; text: string; replaces?: string }
export function humanMessages(agent: Agent): Input[] {
  return agent.session.deriveMessages().flatMap(m => {
    if (m.role !== "user" || m.source?.kind !== "user" || !m.id) return [];
    const text = m.content.filter(b => b.type === "text").map(b => b.text ?? "").join("\n").trim();
    if (!text) return [];
    return [{ key: hash(JSON.stringify([agent.session.id, m.id, text])), text: text.slice(0, 2400) }];
  });
}

function parse(text: string, batch: Input[], writable: Layer[]): Candidate[] {
  const json = text.trim().replace(/^\x60{3}(?:json)?\s*/i, "").replace(/\s*\x60{3}$/, "");
  const rows: unknown = JSON.parse(json);
  if (!Array.isArray(rows) || rows.length > 16) throw new Error("Invalid extraction");
  return rows.flatMap(row => {
    if (!row || !Number.isInteger(row.source) || !batch[row.source] || !writable.includes(row.layer)
        || typeof row.text !== "string" || row.text.length > 300) throw new Error("Invalid candidate structure");
    if (rejectReason(row.text)) return [];
    // A valid index alone doesn't prove a claim. Accept only extractive statements.
    const normalize = (s: string) => s.normalize("NFKC").trim().replace(/[。.!！]+$/u, "")
      .replace(/^(?:我|用户)/u, "用户").replace(/^(?:I|the user)\b/iu, "user").toLowerCase();
    const claim = normalize(row.text);
    if (!claim || !batch[row.source]!.text.split(/[。！!\n]+|(?<=\.)\s+/u).some(sentence => normalize(sentence) === claim)) return [];
    const candidate: Candidate = { source: batch[row.source]!.key, layer: row.layer, text: row.text.trim() };
    // Only literal corrections of the user's own explicit earlier statement can be requested.
    if (typeof row.replaces === "string" && batch[row.source]!.text.includes(row.replaces)
        && /更正|改为|改成|纠正|不再|correction|no longer/iu.test(batch[row.source]!.text) && row.replaces.length >= 2)
      candidate.replaces = row.replaces;
    return [candidate];
  });
}

export async function extract(llm: Llm, agent: Agent, route: Route, batch: Input[], signal: AbortSignal) {
  const { provider, model } = agent.session.requestHeader()?.config ?? {};
  if (!provider || !model) throw new Error("No conversation model");
  const writable = layers.filter(l => route[l]?.mode === "rw");
  const call = await llm.prepareCall({ provider, model, maxTokens: 1024 }, signal, (controls, info) => {
    const { reasoningEffort: _previous, ...options } = controls;
    const lowest = info.reasoning?.efforts[0]?.id;
    return lowest ? { ...options, reasoningEffort: lowest } : options;
  });
  signal.throwIfAborted();
  const system = EXTRACTION_PROMPT + "\n只写 " + writable.join(", ") +
    "。每项额外给出 source（本批消息从 0 开始的整数编号），不能编造来源。" +
    "稳定事实进 profile，近期事件进 recent，值得日后检索的具体细节进 archive。" +
    "每条只选一层。text 必须逐字摘录完整的独立陈述句，只能将句首的我改成用户，不得补充或概括。";
  const messages = [{ role: "user", id: randomUUID(), source: { kind: "pure-memory" },
    content: [{ type: "text", text: JSON.stringify(batch.map((item, source) => ({ source, text: item.text }))) }] }];
  const parts = new Map<number, string>();
  let complete = false;
  for await (const chunk of call.stream({
    ...call.config, system, messages, sessionId: agent.session.id, signal, purpose: "pure-memory",
  })) {
    signal.throwIfAborted();
    const index = chunk.index ?? 0;
    if (chunk.type === "text-delta") parts.set(index, (parts.get(index) ?? "") + (chunk.text ?? ""));
    if (chunk.type === "block-end" && chunk.block?.type === "text") parts.set(index, chunk.block.text ?? "");
    if (chunk.type === "finish") complete = chunk.reason?.kind === "stop";
  }
  if (!complete) throw new Error("Incomplete extraction");
  return parse([...parts].sort(([a], [b]) => a - b).map(([, value]) => value).join(""), batch, writable);
}
