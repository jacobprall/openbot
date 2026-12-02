// List sandbox groups and existing sandboxes so the spike reuses or creates its own group.
import { sb, GROUP_NAME, loadState, saveState, log } from "./lib.js";

const groups = await sb.listGroups({ limit: 50 });
log("groups", { groups: groups.map(({ sandboxGroup: g }) => ({ id: g.id, name: g.name })) });
const state = loadState();
let group = groups.map((g) => g.sandboxGroup).find((g) => g.name === GROUP_NAME);
if (!group && process.argv.includes("--create")) {
  group = await sb.createGroup({ name: GROUP_NAME, region: "oregon" });
  log("group.created", { group });
}
if (group) {
  state.groupId = group.id;
  saveState(state);
  const sandboxes = await sb.list({ sandboxGroupId: group.id, limit: 50 });
  log("sandboxes", { n: sandboxes.length, sandboxes: sandboxes.map((s) => ({ id: s.sandbox.id, name: s.sandbox.name, status: s.sandbox.status })) });
}
