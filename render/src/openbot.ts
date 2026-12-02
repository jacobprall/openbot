// The commands that stand in for the image's ENTRYPOINT. Render does not run ENTRYPOINT/CMD
// and ignores USER, so exec runs as root and we drop to the image's `openbot` user ourselves.
export const AS_OPENBOT =
  "runuser -u openbot -- env HOME=/data USER=openbot LOGNAME=openbot LANG=C.UTF-8 XDG_RUNTIME_DIR=/run/openbot " +
  "PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin:/data/.local/bin";

/** Root prep: data dir, runtime dir, and a 1 GiB /dev/shm (the Docker docs ask for --shm-size 1g). */
export const PREP = `set -u
install -d -o openbot -g openbot -m 0700 /data /run/openbot
shm=$(df --output=size -k /dev/shm 2>/dev/null | tail -n1 | tr -d ' ')
if [ "\${shm:-0}" -lt 1048576 ]; then
  mount -o remount,size=1g /dev/shm 2>/dev/null || { mkdir -p /dev/shm && mount -t tmpfs -o size=1g,mode=1777 tmpfs /dev/shm; }
fi
df -h /dev/shm | tail -n1`;

/** Start the container entrypoint detached from the exec stream; logs go to /data/openbot-container.log. */
export const START = `cd /data && (nohup setsid ${AS_OPENBOT} /usr/bin/tini -s -- /opt/OpenBot/app/resources/hosting/openbot-container \
  >>/data/openbot-container.log 2>&1 </dev/null &); echo started`;

export const STATUS = `timeout 20 ${AS_OPENBOT} openbot status 2>&1; echo "exit=$?"`;

/** True when the Electron main process runs (match on comm, so pgrep never matches this shell). */
export const IS_LIVE = "pgrep -u openbot -x openbot >/dev/null && echo live || echo none";

/** Poll `openbot status` until the control socket answers (or give up after `seconds`). */
export const WAIT_READY = (seconds: number) => `for i in $(seq 1 ${seconds}); do
  if [ -S /run/openbot/control.sock ] && timeout 10 ${AS_OPENBOT} openbot status >/tmp/st 2>&1; then echo "ready_after_s=$i"; cat /tmp/st; exit 0; fi
  sleep 1
done
echo "not_ready_after_s=${seconds}"; cat /tmp/st; tail -n 40 /data/openbot-container.log; exit 1`;
