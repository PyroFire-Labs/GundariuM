#!/usr/bin/env bash
set -euo pipefail
umask 077

root="${1:-$HOME/gundarium-redis-backups}"
stamp=$(date -u +%Y%m%dT%H%M%SZ)
backup="$root/production-$stamp"
mkdir -p "$root"
mkdir -m 700 "$backup"
vps=(ssh -T -o StrictHostKeyChecking=yes -o ForwardAgent=no gundarium-upcloud)

echo 'Capturing a fresh Redis snapshot and the production configuration inventory.'
"${vps[@]}" 'bash -se' > "$backup/production-state.tar.gz.partial" <<'VPS'
set -euo pipefail
umask 077
base="$HOME/gundarium-site"
release="$base/28c7966"
app=gundarium-web-4461f70
redis=gundarium-redis-prod
proxy=gundarium-https
scratch=$(mktemp -d)
trap 'rm -rf -- "$scratch"' EXIT

for container in "$app" "$redis" "$proxy"; do
  test "$(docker inspect --format '{{.State.Running}}' "$container")" = true
done

docker exec -i "$app" sh -se >&2 <<'APP'
DOPPLER_TOKEN=$(cat /run/secrets/gundarium-doppler)
export DOPPLER_TOKEN
exec doppler run --project gundarium --config prd --no-fallback \
  --only-secrets GUNDARIUM_REDIS_URL -- env -u DOPPLER_TOKEN node - <<'NODE'
const { createClient } = require('@redis/client')
const { setTimeout: delay } = require('node:timers/promises')
const client = createClient({
  url: process.env.GUNDARIUM_REDIS_URL,
  socket: { connectTimeout: 3000, reconnectStrategy: false },
})
client.on('error', () => {})

async function snapshot() {
  await client.connect()
  try {
    const lastSave = async () => Number(await client.sendCommand(['LASTSAVE']))
    const previous = await lastSave()
    const deadline = Date.now() + 60000
    while (Number((await client.sendCommand(['TIME']))[0]) <= previous) {
      if (Date.now() >= deadline) throw new Error('Redis clock did not advance')
      await delay(250)
    }
    await client.sendCommand(['BGSAVE'])
    while (Date.now() < deadline) {
      const info = await client.info('persistence')
      if (/^rdb_bgsave_in_progress:0\r?$/m.test(info)) {
        if (!/^rdb_last_bgsave_status:ok\r?$/m.test(info)) throw new Error('Snapshot failed')
        if (await lastSave() > previous) return
      }
      await delay(250)
    }
    throw new Error('Snapshot timed out')
  } finally {
    if (client.isOpen) await client.close()
  }
}

snapshot().catch(() => {
  console.error('Fresh native Redis snapshot could not be confirmed.')
  process.exitCode = 1
})
NODE
APP

docker cp "$redis:/data/dump.rdb" "$scratch/dump.rdb" >/dev/null
chmod 600 "$scratch/dump.rdb"
cp "$release/Caddyfile" "$release/refresh-leaderboard.sh" "$scratch/"
docker inspect --format '{{.Name}} {{.Image}} {{.Config.Image}}' \
  "$app" "$redis" "$proxy" > "$scratch/images.txt"
docker inspect --format '{{.Name}} restart={{.HostConfig.RestartPolicy.Name}} ports={{json .HostConfig.PortBindings}} networks={{range $key, $val := .NetworkSettings.Networks}}{{$key}} {{end}} mounts={{range .Mounts}}{{.Type}}:{{.Name}}:{{.Destination}} {{end}}' \
  "$app" "$redis" "$proxy" > "$scratch/production-layout.txt"
docker ps -a --format '{{.Names}} {{.Image}} {{.Status}}' > "$scratch/containers.txt"
docker volume ls --format '{{.Name}}' > "$scratch/volumes.txt"
{ crontab -l 2>/dev/null || true; } | awk '
  $0 !~ /^[[:space:]]*#/ && /refresh-leaderboard\.sh/ {print $1, $2, $3, $4, $5}
' > "$scratch/leaderboard-schedule.txt"
(cd "$scratch" && sha256sum dump.rdb > redis.SHA256)
tar -C "$scratch" -czf - .
VPS
mv "$backup/production-state.tar.gz.partial" "$backup/production-state.tar.gz"
mkdir "$backup/state"
tar -xzf "$backup/production-state.tar.gz" -C "$backup/state"
(cd "$backup/state" && shasum -a 256 -c redis.SHA256)

echo 'Streaming the three production Docker images. This may take several minutes.'
image_ids=()
while read -r container image_id _; do
  [[ "$image_id" =~ ^sha256:[0-9a-f]{64}$ ]] || exit 1
  image_ids+=("$image_id")
done < "$backup/state/images.txt"
test "${#image_ids[@]}" -eq 3
"${vps[@]}" "bash -o pipefail -c 'docker image save ${image_ids[*]} | gzip -1'" \
  > "$backup/production-images.tar.gz.partial"
gzip -t "$backup/production-images.tar.gz.partial"
tar -tzf "$backup/production-images.tar.gz.partial" > "$backup/image-archive-contents.txt"
grep -qx 'manifest.json' "$backup/image-archive-contents.txt"
mv "$backup/production-images.tar.gz.partial" "$backup/production-images.tar.gz"

echo 'Booting Redis from the verified Mac copy in an isolated test container.'
restore_command=$(cat <<'VPS'
set -eu
image=$(docker inspect --format '{{.Image}}' gundarium-redis-prod)
docker run --rm -i --network none --tmpfs /restore:mode=0700 "$image" sh -ec '
  umask 077
  cat > /restore/dump.rdb
  redis-check-rdb /restore/dump.rdb
  redis-server --dir /restore --dbfilename dump.rdb --appendonly no --save "" \
    --port 0 --unixsocket /restore/redis.sock --unixsocketperm 600 \
    --daemonize yes --pidfile /restore/redis.pid --logfile /restore/redis.log
  cli() { redis-cli -e --raw -s /restore/redis.sock "$@"; }
  for attempt in $(seq 1 15); do
    if cli PING 2>/dev/null | grep -qx PONG; then break; fi
    sleep 1
  done
  cli PING | grep -qx PONG || { cat /restore/redis.log >&2; exit 1; }
  keys=$(cli DBSIZE)
  entries=$(cli EVAL "return #cjson.decode(redis.call(\"GET\", KEYS[1])).entries" 1 leaderboard:cache)
  test "$keys" -gt 0
  test "$entries" -gt 0
  printf "Redis restore passed: %s keys, %s leaderboard entries.\n" "$keys" "$entries"
'
VPS
)
"${vps[@]}" "$restore_command" < "$backup/state/dump.rdb"
(cd "$backup" && shasum -a 256 production-state.tar.gz production-images.tar.gz > SHA256SUMS)
printf 'Verified production backup on Mac: %s\n' "$backup"
