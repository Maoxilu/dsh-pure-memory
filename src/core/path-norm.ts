import { posix, win32 } from "node:path";

// Pure lexical key. P2 must supply canonical directories from DSH, not process.cwd().
export function workspaceKey(path: unknown, platform: NodeJS.Platform = process.platform): string | null {
  if (typeof path !== "string" || !path || /[\x00-\x1f]/u.test(path)) return null;
  if (platform !== "win32") {
    return posix.isAbsolute(path) ? posix.normalize(path).replace(/\/+$/, "") || "/" : null;
  }
  const input = path.replaceAll("/", "\\");
  if (!/^(?:[a-z]:\\|\\\\[^\\?.]+[^\\]*\\[^\\]+)/i.test(input)
      || /[<>:"|?*]/.test(input.replace(/^[a-z]:/i, ""))) return null;
  const key = win32.normalize(input).toLowerCase();
  return key === win32.parse(key).root ? key : key.replace(/\\+$/, "");
}

export function isVaultId(value: unknown): value is string {
  return typeof value === "string" && /^[a-z0-9][a-z0-9_-]{0,63}$/.test(value)
    && !/^(?:con|prn|aux|nul|com\d|lpt\d)$/.test(value);
}
