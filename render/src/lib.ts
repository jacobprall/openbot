// Shared helpers for the M1 spike. RENDER_API_KEY comes from the environment only.
import { Render } from "@renderinc/sdk";
import { readFileSync, writeFileSync, existsSync } from "node:fs";

if (!process.env.RENDER_API_KEY) {
  throw new Error("RENDER_API_KEY is not set (source it from your env file; never commit it)");
}

export const render = new Render({ region: "oregon" });
export const sb = render.sandboxes;

export const GROUP_NAME = process.env.SANDBOX_GROUP_NAME ?? "openbot-spike";
export const IMAGE_TAG = process.env.OPENBOT_IMAGE ?? "ghcr.io/nightly-labs/openbot:0.82.0";
export const IMAGE_NAME = process.env.OPENBOT_IMAGE_NAME ?? "openbot";
export const PLAN = process.env.SANDBOX_PLAN ?? "2c-4g";

const STATE = new URL("../.state.json", import.meta.url);
export type State = { groupId?: string; imageId?: string; sandboxId?: string; snapshots?: string[] };
export const loadState = (): State => (existsSync(STATE) ? JSON.parse(readFileSync(STATE, "utf8")) : {});
export const saveState = (s: State) => writeFileSync(STATE, `${JSON.stringify(s, null, 2)}\n`);

export const log = (event: string, fields: Record<string, unknown> = {}) =>
  console.log(JSON.stringify({ t: new Date().toISOString(), event, ...fields }));

export async function time<T>(label: string, fn: () => Promise<T>): Promise<T> {
  const start = performance.now();
  try {
    return await fn();
  } finally {
    log("timing", { label, ms: Math.round(performance.now() - start) });
  }
}

/** Run `bash -c` in the sandbox and return the result (never throws on non-zero exit). */
export async function sh(sandboxId: string, command: string) {
  return sb.exec(sandboxId, command).result();
}

export const trim = (s: string, n = 1500) => (s.length > n ? `${s.slice(0, n)}…[${s.length - n} more]` : s);
