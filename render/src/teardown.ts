// Terminate every sandbox in the spike group, delete snapshots (except --keep <id>), optionally the image and group.
//   npm run teardown -- [--keep snp-…] [--all]   (--all also deletes the image and the group)
import { sb, loadState, saveState, log } from "./lib.js";

const state = loadState();
const sandboxGroupId = state.groupId;
if (!sandboxGroupId) throw new Error("No group in state");
const keepIdx = process.argv.indexOf("--keep");
const keep = keepIdx > 0 ? process.argv[keepIdx + 1] : undefined;

for (const { sandbox } of await sb.list({ sandboxGroupId, limit: 100 })) {
  if (sandbox.status === "terminated") continue;
  await sb.terminate(sandbox.id);
  log("sandbox.terminated", { id: sandbox.id, was: sandbox.status });
}
for (const { snapshot: snap } of await sb.snapshots.list({ sandboxGroupId, limit: 100 })) {
  if (snap.id === keep) { log("snapshot.kept", { id: snap.id }); continue; }
  await sb.snapshots.delete({ sandboxGroupId, snapshotId: snap.id });
  log("snapshot.deleted", { id: snap.id });
}
if (process.argv.includes("--all")) {
  for (const { image } of await sb.images.list({ sandboxGroupId, limit: 100 })) {
    await sb.images.delete({ sandboxGroupId, imageId: image.id });
    log("image.deleted", { id: image.id });
  }
  await sb.deleteGroup(sandboxGroupId);
  log("group.deleted", { id: sandboxGroupId });
  saveState({});
} else {
  saveState({ ...state, sandboxId: undefined, snapshots: keep ? [keep] : [] });
}
