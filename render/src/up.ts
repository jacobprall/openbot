// Create a sandbox from the imported image (default) or a snapshot (--snapshot <id>), start OpenBot, time it.
//   npm run up                      # cold start from the image
//   npm run up -- --snapshot snp-…  # start from a snapshot (filesystem: re-runs START; runtime: checks the live process)
//   npm run up -- --policy allow-list
import { sb, PLAN, loadState, saveState, log, time, sh, trim } from "./lib.js";
import { IS_LIVE, PREP, START, WAIT_READY } from "./openbot.js";
import type { SandboxNetworkPolicy } from "@renderinc/sdk";

const arg = (name: string) => {
  const i = process.argv.indexOf(name);
  return i > 0 ? process.argv[i + 1] : undefined;
};
const state = loadState();
if (!state.groupId || !state.imageId) throw new Error("Run groups and import-image first");

// HTTPS-only allow-list the spike tests; everything OpenBot needs to reach its account service.
const ALLOW = ["openbot.run", "*.openbot.run", "api.x.ai", "api.openai.com", "api.anthropic.com", "github.com", "*.github.com", "*.githubusercontent.com"];
const policy: SandboxNetworkPolicy =
  arg("--policy") === "allow-list"
    ? { type: "allow-list", rules: ALLOW.map((domain) => ({ domain })) }
    : { type: "allow-all" };

const snapshotId = arg("--snapshot");
const t0 = performance.now();
const sandbox = await time("sandbox.create", () =>
  sb.create({
    sandboxGroupId: state.groupId,
    name: `openbot-spike-${Date.now().toString(36)}`,
    ...(snapshotId ? { snapshotId } : { image: state.imageId, plan: PLAN, networkPolicy: policy }),
    timeoutSeconds: Number(process.env.SANDBOX_TIMEOUT_S ?? 3 * 3600),
    idleTimeoutSeconds: Number(process.env.SANDBOX_IDLE_S ?? 1800),
    wait: { timeoutMs: 15 * 60_000 },
  } as Parameters<typeof sb.create>[0]),
);
log("sandbox.created", { id: sandbox.id, status: sandbox.status, plan: sandbox.plan, networkPolicy: sandbox.networkPolicy });
state.sandboxId = sandbox.id;
saveState(state);

if (process.argv.includes("--no-start")) process.exit(0);

const running = await sh(sandbox.id, IS_LIVE);
log("process.before_start", { out: running.stdout.trim() });
if (running.stdout.trim() !== "live") {
  log("prep", { out: trim((await sh(sandbox.id, PREP)).stdout) });
  log("start", { out: (await sh(sandbox.id, START)).stdout.trim() });
}
const ready = await time("openbot.ready", () => sh(sandbox.id, WAIT_READY(180)));
log("openbot.status", { exit: ready.exitCode, out: trim(ready.stdout + ready.stderr, 3000) });
log("timing", { label: "total.create_to_ready", ms: Math.round(performance.now() - t0) });
