# M1 spike: OpenBot server in a Render Sandbox

Date: 2026-12-02 (PT). OpenBot image `ghcr.io/nightly-labs/openbot:0.82.0`, `@renderinc/sdk` 1.12.0, Node 24, plan `2c-4g`, Oregon.
Personal, noncommercial use only (OpenBot is PolyForm Noncommercial 1.0.0). Nothing here is sent upstream.

## Verdict: GO

The unmodified image runs on Render Sandboxes with Electron's sandbox enabled. It needs no seccomp profile, `/dev/shm` workaround or `--no-sandbox`. The server is ready about 4 s after start, and a runtime snapshot restores the live process tree in about 1.2 s. The remaining gaps are sign-in, which needs Jacob's claim, and WebRTC remote sessions under an allow-list (see the egress row).

## Results

| Unknown | Result | Evidence (trimmed) |
|---|---|---|
| Guest | Firecracker-style microVM, kernel `6.18.51-render1+`, Ubuntu 24.04.5, no systemd, exec runs as root | PID 1 `/opt/render/sandboxserver/init`; `systemd: absent` |
| seccomp / user namespaces (Electron, Chromium) | ✅ Allowed | `Seccomp: 0`, `NoNewPrivs: 0`; as `openbot`: `unshare --user --map-root-user` ok, user+pid ns ok; `max_user_namespaces 15744`; no AppArmor |
| Electron sandbox | ✅ Sandboxed | zygotes 3, renderer `--enable-sandbox`, `--no-sandbox` count 0; RSS about 1.2–1.4 GB signed out |
| `/dev/shm` | ✅ 2.0 GB tmpfs by default | `shm 2.0G /dev/shm`; Chromium not given `--disable-dev-shm-usage` |
| Xvfb | ✅ `:0` and `:1` at 1280x800, openbox up | `xdpyinfo` dimensions 1280x800 on both |
| D-Bus without systemd | ✅ Session bus from `dbus-launch` | `dbus-daemon --session` running. The system bus is absent (harmless log line `Failed to connect to /run/dbus/system_bus_socket`). |
| Keyring | ✅ gnome-keyring started and unlocked by the entrypoint; `login.keyring` written to `/data` | `gnome-keyring-daemon --unlock --components=secrets`; storing a session gets fully proven at sign-in (OpenBot fails with `session_not_storable` otherwise) |
| bubblewrap (Codex/Claude agent sandboxes) | ✅ Works | as `openbot`: `bwrap --unshare-all … true` ok; `--unshare-user --unshare-pid --unshare-net` ok |
| Runtime snapshot of live Electron + Xvfb | ✅ Works | capture 10.6 s, 570 MB; restore → `openbot status` ok after 1.2 s, same PIDs, no restart |
| Egress, allow-all | ✅ | api.openbot.run 200, openbot.run 200, signal1/2 and hooks HTTPS reachable; UDP STUN to turn.openbot.run:3478 answers |
| Egress, HTTPS-only allow-list (`openbot.run`, `*.openbot.run`, model hosts, GitHub) | ⚠️ Account and signal OK, UDP blocked | Allowed hosts return 200/404 and `example.com` is reset. UDP STUN gets 0 bytes. TCP to turn:3478/5349/443 "connects", but every port returns the TLS cert `CN = hooks.openbot.run`, so the proxy sends all TLS to the host's HTTPS endpoint. Raw TURN/UDP and TURN/TCP can't pass, and TURN-TLS isn't proven. **Use allow-all if remote desktop or WebRTC from the apps is needed.** |
| Ingress (`ports.expose`) | ✅ Enabled in the Render-DX workspace | `expose(8080)` → `https://<sandbox-id>--8080.onrender.run`; `list` and `hide` ok (not needed in v1) |
| Image import | ✅ | 1.52 GB compressed (8 layers), `/opt/OpenBot` 660 MB on disk; import 162 s, far under the 30 min limit |
| Login | ⏸ Blocked on Jacob (claim) | Signed-out server is waiting: `Account: signed out … Server: unconfigured` |

## Timings

| Step | Time |
|---|---|
| Image import (0.82.0) | 162 s |
| Sandbox create from image (`wait`) | 0.7 s |
| Start → `openbot status` answers (cold) | 3.3 s (about 4 s) |
| Create → ready, allow-list sandbox | 5.3 s |
| Runtime snapshot capture | 10.6 s (570 MB) |
| Create from runtime snapshot → ready | 1.2 s total |

## Gotchas found

- Render skips ENTRYPOINT and USER, so start it yourself as root: `runuser -u openbot -- env HOME=/data … tini -s -- …/openbot-container`, inside `(nohup setsid … &)`. A `setsid … & disown` without the subshell keeps the exec stream open.
- Start it **once**. A second entrypoint run deletes the live server's `control.sock` (`rm -f $XDG_RUNTIME_DIR/control.sock`), and then `openbot status` hangs. Check `pgrep -u openbot -x openbot` first; `pgrep -f` matches the checking shell.
- `openbot status` blocks for about 30 s when there's no socket. Gate it on `[ -S /run/openbot/control.sock ]` plus `timeout`.
- OpenBot's agent CLIs (Claude, Grok, Gemini, OpenCode…) report "not downloaded". They download in-app after sign-in and need egress to their hosts.

## Claim login: what Jacob does (about 2 minutes)

1. In the OpenBot desktop app: **Add server → Other options → New server on another computer**.
2. The app shows a command like `{ echo OPENBOT_CLAIM=<claim>; curl … install-server.sh; } | sudo bash -s`. Copy **only** `<claim>`. It's single-use and lasts 15 minutes.
3. Send the claim to Dev (or run step 4 yourself). Dev does this:
   - `npm run up`, creating a sandbox in group `openbot-spike` from image `openbot`.
   - It uploads the claim to `/run/openbot/claim` (mode 0600, owned by `openbot`) and runs `runuser -u openbot -- openbot login --claim --name "Render sandbox" < /run/openbot/claim; rm -f /run/openbot/claim`.
   - It runs `npm run probe -- status`, which should show `Account: <your email>` and `Server: online`.
4. The server then shows up in the app's server list as "Render sandbox".
Don't use the email-code `openbot login`: it needs a TTY, and Render exec has none.

## Kept for M2 and the claim login (cheap; delete if unused after a day)

- Workspace: Render-DX `tea-d4nln5a4d50c739mbaog` (the only workspace this key reaches)
- Sandbox group: `openbot-spike` `sbg-dc87stl9fdbs73aub0d0`
- Imported image: `openbot` `sbb-dc87t3jsu4pg00cnh3mg` (source digest `sha256:3426c43c1effb7058a262f4dbb099ad2ccc1148454df2cb0494158915703994c`)
- No sandboxes, no snapshots. Remove everything with `npm run teardown -- --all`.

Spend for the spike: about $0.15 (three 2c-4g sandboxes, about 26 sandbox-minutes total, plus one 570 MB snapshot kept for 1 minute).

## Run it

```sh
cd render && npm i
export RENDER_API_KEY=… RENDER_WORKSPACE_ID=tea-…   # never commit these
npm run groups -- --create     # dedicated group
npm run import-image           # ghcr.io/nightly-labs/openbot:0.82.0
npm run up                     # create, start, wait for status
npm run probe -- --ports       # all checks
npm run snapshot -- runtime
npm run up -- --snapshot snp-… # restore
npm run up -- --policy allow-list
npm run teardown               # sandboxes + snapshots (add --all for image + group)
```
