#!/usr/bin/env bash
set -euo pipefail

ROOT=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
cd "$ROOT"

if ! error=$(docker info 2>&1 >/dev/null); then
    if (( EUID != 0 )) && [[ ${error,,} == *"permission denied"* ]]; then
        docker() {
            sudo docker "$@"
        }
        docker info >/dev/null
    else
        echo "$error" >&2
        exit 1
    fi
fi

label=com.evewho.local
network=evewho-local
web=evewho-local-www
cron=evewho-local-cron
db=evewho-local-mysql
cache=evewho-local-redis
build_files=(scripts/Dockerfile package.json package-lock.json bin classes cron setup/migrate.js setup/*.sql util www)

remove_container() {
    local owner
    owner=$(docker container inspect --format '{{ index .Config.Labels "com.evewho.local" }}' "$1" 2>/dev/null) || return 0
    if [[ $owner != true ]]; then
        echo "Refusing to remove unrelated container $1" >&2
        exit 1
    fi
    docker stop "$1"
    docker rm -v "$1"
}
