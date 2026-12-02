// Capture a snapshot of the current sandbox and time it.
//   npm run snapshot -- runtime|filesystem [--ttl 86400]
import { sb, loadState, saveState, log, time } from "./lib.js";

const kind = (process.argv[2] ?? "filesystem") as "filesystem" | "runtime";
const ttlIdx = process.argv.indexOf("--ttl");
const ttlSeconds = ttlIdx > 0 ? Number(process.argv[ttlIdx + 1]) : 86_400; // 1 day by default for spike hygiene
const state = loadState();
if (!state.sandboxId) throw new Error("No sandbox");
try {
  const snap = await time(`snapshot.${kind}`, () =>
    sb.snapshots.create({ sandboxId: state.sandboxId!, kind, name: `openbot-spike-${kind}-${Date.now().toString(36)}`, ttlSeconds, wait: { timeoutMs: 20 * 60_000 } }),
  );
  state.snapshots = [...(state.snapshots ?? []), snap.id];
  saveState(state);
  log("snapshot", { snap });
} catch (err) {
  log("snapshot.error", { kind, error: String(err), status: (err as { status?: number }).status });
  process.exitCode = 1;
}
