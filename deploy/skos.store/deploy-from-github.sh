#!/usr/bin/env bash
# Installed by the server administrator and bound to the dedicated Actions SSH key.
set -euo pipefail
umask 077
cd /opt/skos

compose=(docker compose --env-file .env)
command=${SSH_ORIGINAL_COMMAND:-}
if [[ "$command" == probe ]]; then
  docker inspect --format '{{.Config.Image}} {{.State.Status}}' skos-web-1 skos-api-1 skos-worker-1
  exit
fi
if [[ ! "$command" =~ ^deploy\ ([a-f0-9]{40})$ ]]; then
  echo "Unsupported deployment command." >&2
  exit 2
fi
version="git-${BASH_REMATCH[1]}"

exec 9>/opt/skos/.deploy.lock
flock -w 60 9

smoke() {
  curl --fail --silent --show-error --max-time 10 http://127.0.0.1:8200/health/ready >/dev/null || return 1
  curl --fail --silent --show-error --max-time 20 --resolve skos.store:443:127.0.0.1 \
    https://skos.store/ru/catalog | grep -F 'data-testid="catalog-count"' >/dev/null
}

previous_web=$(docker inspect --format '{{.Config.Image}}' skos-web-1)
previous_api=$(docker inspect --format '{{.Config.Image}}' skos-api-1)
previous_worker=$(docker inspect --format '{{.Config.Image}}' skos-worker-1)
web="skos-web:$version"
backend="skos-backend:$version"
if [[ "$previous_web" == "$web" && "$previous_api" == "$backend" && "$previous_worker" == "$backend" ]]; then
  cat >/dev/null
  smoke
  echo "$version is already running."
  exit
fi

available_mib=$(df -Pm . | awk 'NR == 2 {print $4}')
if (( available_mib < 1500 )); then
  echo "Less than 1500 MiB available for the incoming Docker images." >&2
  exit 1
fi

override=$(mktemp /opt/skos/.deploy-compose.XXXXXX)
log=/opt/skos/.deploy.log
: > "$log"
switch_attempted=0
finish() {
  local status=$?
  trap - EXIT HUP INT TERM
  if (( status != 0 )); then
    echo "Deployment failed. Server details are in $log." >&2
    if (( switch_attempted )); then
      if "${compose[@]}" up -d --no-deps --wait --wait-timeout 150 api worker web >>"$log" 2>&1 &&
        smoke >>"$log" 2>&1; then
        echo "Restored the previous application images."
      else
        echo "Application rollback failed. Check /opt/skos on the server." >&2
      fi
    fi
  fi
  rm -f -- "$override"
  exit "$status"
}
trap finish EXIT
trap 'exit 1' HUP INT TERM

echo "Loading $version."
docker load >>"$log" 2>&1
docker image inspect "$web" "$backend" >/dev/null 2>>"$log"

cat > "$override" <<EOF
services:
  web:
    image: $web
  api:
    image: $backend
  worker:
    image: $backend
  migrate:
    image: $backend
EOF
candidate=("${compose[@]}" -f docker-compose.yml -f "$override")

echo "Backing up PostgreSQL and applying migrations."
./backup.sh >>"$log" 2>&1
"${candidate[@]}" run --rm -T --no-deps migrate >>"$log" 2>&1

echo "Starting the new application images."
switch_attempted=1
"${candidate[@]}" up -d --no-deps --wait --wait-timeout 150 api worker web >>"$log" 2>&1
for service in api worker web; do
  image=$backend
  [[ "$service" != web ]] || image=$web
  test "$(docker inspect --format '{{.Config.Image}} {{.State.Status}}' "skos-$service-1")" = "$image running"
done
smoke >>"$log" 2>&1
mv -f -- "$override" docker-compose.override.yml
switch_attempted=0

# Keep the active and previous images. Cleanup is limited to SKOS CI release tags.
while IFS= read -r tag; do
  if [[ "$tag" =~ ^skos-(web|backend):git-[a-f0-9]{40}$ && "$tag" != "$web" && "$tag" != "$backend" &&
    "$tag" != "$previous_web" && "$tag" != "$previous_api" && "$tag" != "$previous_worker" ]]; then
    docker image rm "$tag" >>"$log" 2>&1 || true
  fi
done < <(docker image ls --format '{{.Repository}}:{{.Tag}}')
echo "Deployed $version."
