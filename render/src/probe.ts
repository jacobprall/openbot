// Doctor / probe: runs each M1 check inside the sandbox and prints trimmed evidence.
//   npm run probe                 # all checks against state.sandboxId
//   npm run probe -- userns shm   # selected checks
//   npm run probe -- --ports      # also try sandbox ingress (ports.expose) on 8080
import { sb, loadState, log, sh, trim } from "./lib.js";
import { AS_OPENBOT, STATUS } from "./openbot.js";

const state = loadState();
const id = process.argv.find((a) => a.startsWith("sbx-")) ?? state.sandboxId;
if (!id) throw new Error("No sandbox id");

const OB = AS_OPENBOT;
// The session bus and keyring of the running server live in its environment; borrow them for the D-Bus checks.
const SERVER_ENV = `pid=$(cat /run/openbot/openbot.pid); \
export $(tr '\\0' '\\n' </proc/$pid/environ | grep -E '^(DBUS_SESSION_BUS_ADDRESS|GNOME_KEYRING_CONTROL|DISPLAY)=' | xargs)`;
// A STUN binding request (RFC 5389) over bash /dev/udp; prints the response length.
const STUN = (host: string, port: number) =>
  `( exec 3<>/dev/udp/${host}/${port} && printf '\\x00\\x01\\x00\\x00\\x21\\x12\\xa4\\x42abcdefghijkl' >&3 && timeout 4 head -c 20 <&3 | wc -c ) 2>&1 | tail -n1`;
const TCP = (host: string, port: string) => `timeout 5 bash -c "exec 3<>/dev/tcp/${host}/${port}" 2>&1 && echo open || echo closed`;
const HTTPS = (url: string) => `curl -sS -o /dev/null -m 10 -w '%{http_code} %{time_total}s' ${url} 2>&1`;

const checks: Record<string, string> = {
  env: `id; uname -r; head -n2 /etc/os-release; nproc; free -m | head -n2; df -h / /data | tail -n +1; cat /proc/1/comm; \
    echo "systemd: $(command -v systemctl >/dev/null && (systemctl is-system-running 2>&1 || true) || echo absent)"`,
  seccomp: `grep -E '^(Seccomp|Seccomp_filters|NoNewPrivs|CapEff):' /proc/self/status; ${OB} grep -E '^(Seccomp|NoNewPrivs|CapEff):' /proc/self/status`,
  userns: `cat /proc/sys/user/max_user_namespaces 2>&1; cat /proc/sys/kernel/unprivileged_userns_clone 2>&1; \
    cat /proc/sys/kernel/apparmor_restrict_unprivileged_userns 2>&1; \
    ${OB} unshare --user --map-root-user id 2>&1 && echo "userns(openbot): ok"; \
    ${OB} unshare --user --map-root-user --pid --fork --mount-proc true 2>&1 && echo "userns+pidns(openbot): ok"; \
    ls -l /opt/OpenBot/app/chrome-sandbox 2>&1`,
  shm: `df -h /dev/shm; mount | grep -E ' /dev/shm ' ; grep -c disable-dev-shm-usage /proc/$(pgrep -u openbot -o -x openbot 2>/dev/null || echo self)/cmdline 2>/dev/null || true`,
  xvfb: `pgrep -a Xvfb; for d in :0 :1; do DISPLAY=$d xdpyinfo 2>&1 | grep -E 'name of display|dimensions' ; done; pgrep -a openbox | head -n1`,
  dbus: `pgrep -a dbus-daemon | head -n3; ${SERVER_ENV}; echo "bus=\${DBUS_SESSION_BUS_ADDRESS:-none}" | sed 's/guid=.*/guid=…/'; \
    ${OB} env DBUS_SESSION_BUS_ADDRESS="$DBUS_SESSION_BUS_ADDRESS" dbus-send --session --print-reply --dest=org.freedesktop.DBus / org.freedesktop.DBus.ListNames 2>&1 | grep -oE '"[^"]+"' | grep -v ':' | head`,
  keyring: `pgrep -a gnome-keyring | head -n2; ls -l /data/.local/share/keyrings/ 2>&1; ${SERVER_ENV}; \
    ${OB} env DBUS_SESSION_BUS_ADDRESS="$DBUS_SESSION_BUS_ADDRESS" dbus-send --session --print-reply --dest=org.freedesktop.secrets \
    /org/freedesktop/secrets/collection/login org.freedesktop.DBus.Properties.Get string:org.freedesktop.Secret.Collection string:Locked 2>&1 | tail -n1`,
  electron: `ps -u openbot -o pid,rss,args --no-headers | grep -E '/opt/OpenBot/app/openbot' | sed -E 's/(--[a-z-]+=)[^ ]{40,}/\\1…/g' | cut -c1-220 | head -n 12; \
    echo "renderers: $(pgrep -u openbot -fc -- '--type=renderer')  zygotes: $(pgrep -u openbot -fc -- '--type=zygote')  no-sandbox: $(pgrep -u openbot -fc -- '--no-sandbox')"; \
    echo "rss_mb_total: $(ps -u openbot -o rss= | awk '{s+=$1} END {print int(s/1024)}')"; free -m | sed -n 2p`,
  logs: `tail -n 25 /data/openbot-container.log 2>&1; ls /data/.config/OpenBot/logs 2>/dev/null | tail -n3; \
    grep -h -iE 'sandbox|namespace|seccomp|shm|keyring|secret|error' /data/.config/OpenBot/logs/*.log 2>/dev/null | tail -n 20 | cut -c1-240`,
  status: STATUS,
  bwrap: `${OB} bwrap --ro-bind / / --dev /dev --proc /proc --tmpfs /tmp --unshare-all --die-with-parent true 2>&1 && echo "bwrap(unshare-all): ok"; \
    ${OB} bwrap --ro-bind / / --dev /dev --proc /proc --unshare-user --unshare-pid --unshare-net true 2>&1 && echo "bwrap(user,pid,net): ok"; \
    ls /sys/kernel/security/apparmor 2>&1 | head -n2; cat /proc/self/attr/current 2>&1`,
  egress: `for u in https://api.openbot.run/ https://openbot.run/ https://signal1.openbot.run/ https://signal2.openbot.run/ https://hooks.openbot.run/ https://api.x.ai/ https://example.com/; do echo "$u $(${HTTPS("$u")})"; done; \
    echo "dns turn: $(getent hosts turn.openbot.run turn2.openbot.run | tr '\\n' ' ')"; \
    for hp in "turn.openbot.run 3478" "turn.openbot.run 5349" "turn.openbot.run 443" "signal1.openbot.run 443"; do set -- $hp; echo "tcp $1:$2 $(${TCP("$1", "$2")})"; done; \
    echo "stun udp turn.openbot.run:3478 bytes=$(${STUN("turn.openbot.run", 3478)})"; \
    echo "stun udp stun.l.google.com:19302 bytes=$(${STUN("stun.l.google.com", 19302)})"`,
  disk: `du -sh /opt/OpenBot 2>/dev/null; du -sh /data 2>/dev/null; df -h / | tail -n1`,
};

const wanted = process.argv.slice(2).filter((a) => checks[a]);
for (const name of wanted.length ? wanted : Object.keys(checks)) {
  // Upload each check as a script so no quoting layer sits between us and bash.
  await sb.upload(id, `/tmp/probe-${name}.sh`, checks[name]);
  const r = await sh(id, `bash /tmp/probe-${name}.sh`);
  console.log(`\n### ${name} (exit ${r.exitCode})\n${trim((r.stdout + r.stderr).trim(), 2500)}`);
}

if (process.argv.includes("--ports")) {
  // Sandbox ingress: is ports.expose enabled for this workspace?
  try {
    await sh(id, `cd /tmp && (setsid bash -c 'while true; do printf "HTTP/1.1 200 OK\\r\\nContent-Length: 2\\r\\n\\r\\nok" | timeout 5 nc -l -p 8080 -q 1 || sleep 1; done' >/dev/null 2>&1 </dev/null &) ; echo listening`);
    const port = await sb.ports.expose({ sandboxId: id, port: 8080 });
    log("ports.expose", { port });
    const list = await sb.ports.list({ sandboxId: id });
    log("ports.list", { list });
    await sb.ports.hide({ sandboxId: id, port: 8080 });
    log("ports.hide", { ok: true });
  } catch (err) {
    log("ports.expose.error", { error: String(err), status: (err as { status?: number }).status });
  }
}
