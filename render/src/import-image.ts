// Import the public OpenBot server image into the spike's sandbox group and time it.
import { sb, IMAGE_TAG, IMAGE_NAME, loadState, saveState, log, time } from "./lib.js";

const state = loadState();
if (!state.groupId) throw new Error("Run `npm run groups -- --create` first");
const sandboxGroupId = state.groupId;

const existing = await sb.images.list({ sandboxGroupId, name: IMAGE_NAME, status: ["succeeded"] });
if (existing.length && !process.argv.includes("--force")) {
  state.imageId = existing[0].image.id;
  saveState(state);
  log("image.reuse", { image: existing[0].image });
} else {
  const started = await sb.images.import({ sandboxGroupId, name: IMAGE_NAME, source: IMAGE_TAG });
  log("image.import.started", { id: started.id, status: started.status });
  state.imageId = started.id;
  saveState(state);
  try {
    const ready = await time("image.import", () =>
      sb.images.waitUntilReady({ sandboxGroupId, imageId: started.id }, { timeoutMs: 40 * 60_000, intervalMs: 10_000 }),
    );
    log("image.ready", { image: ready });
  } catch (err) {
    const img = await sb.images.get({ sandboxGroupId, imageId: started.id });
    log("image.failed", { image: img, error: String(err) });
    process.exitCode = 1;
  }
}
