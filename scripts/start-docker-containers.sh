#!/usr/bin/env bash
source "$(dirname "${BASH_SOURCE[0]}")/docker-common.sh"

port=${EVEWHO_PORT:-3002}
if [[ ! $port =~ ^[1-9][0-9]{0,4}$ ]] || (( port > 65535 )); then
    echo "EVEWHO_PORT must be a port number from 1 to 65535." >&2
    exit 1
fi

# Skip only a previously successful start with the same inputs and running containers.
inputs=$({
    printf '%s\0' "$port" "${EVEWHO_USER_AGENT:-}"
    tar --sort=name --mtime=@0 -cf - "${build_files[@]}" setup/evewho.ddl scripts/*.sh
} | sha256sum)

running_containers() {
    docker container inspect --format '{{.State.Running}} {{.Id}}' "$web" "$cron" "$db" "$cache"
}

if [[ -f scripts/.last-start ]] && containers=$(running_containers 2>/dev/null) &&
    [[ $containers != *false* && $(<scripts/.last-start) == "$inputs $containers" ]]; then
    exit 0
fi

scripts/build-docker-containers.sh
app_image=$(docker image inspect --format '{{.Id}}' "$web")
# Check the exact image we will start while the current stack is still running.
docker run --rm --network none "$app_image" sh -ec '
    for file in bin/*.js classes/*.js cron/*.js setup/migrate.js util/*.js www/controllers/*.js; do
        node --check "$file"
    done
'

for image in mysql:8.4 redis:7; do
    docker image inspect "$image" >/dev/null 2>&1 || docker pull "$image"
done
docker network inspect "$network" >/dev/null 2>&1 || docker network create "$network"

scripts/stop-docker-containers.sh
run=(docker run -d --restart unless-stopped --network "$network" --label "$label=true" --log-opt max-size=10m --log-opt max-file=3)

# The MySQL entrypoint runs the schema only when initializing an empty volume.
"${run[@]}" --name "$db" -v evewho-live-mysql:/var/lib/mysql \
    --mount "type=bind,src=$ROOT/setup/evewho.ddl,dst=/docker-entrypoint-initdb.d/01-schema.sql,readonly" \
    -e MYSQL_RANDOM_ROOT_PASSWORD=yes -e MYSQL_DATABASE=evewho \
    -e MYSQL_USER=evewho -e MYSQL_PASSWORD=local mysql:8.4
"${run[@]}" --name "$cache" --tmpfs /data redis:7 redis-server --save "" --appendonly no

wait_for_service() {
    local name=$1
    shift
    for ((attempt = 0; attempt < 90; attempt++)); do
        if "$@" >/dev/null 2>&1; then return 0; fi
        [[ $(docker inspect -f '{{.State.Running}}' "$name") == true ]] || break
        sleep 1
    done
    echo "$name failed to become ready. Check docker logs $name" >&2
    exit 1
}

# TCP is available only after MySQL finishes its temporary initialization server.
wait_for_service "$db" docker exec -e MYSQL_PWD=local "$db" mysql -h 127.0.0.1 -u evewho evewho \
    -e 'SELECT 1 FROM ew_characters LIMIT 1'
wait_for_service "$cache" docker exec "$cache" redis-cli ping

app=( "${run[@]}"
    -e MYSQL_HOST="$db" -e MYSQL_DB=evewho -e MYSQL_USER=evewho -e MYSQL_PASSWORD=local
    -e REDIS_HOST="$cache" -e "USER_AGENT=${EVEWHO_USER_AGENT:-EveWho-local (https://github.com/zKillboard/evewho)}" )

"${app[@]}" --name "$cron" -e HOME_REFRESH_SECONDS=60 "$app_image" node bin/cron.js

# Fundamen writes a short-lived key each time it schedules a one-second job.
scheduler_active() {
    [[ $(docker inspect -f '{{.State.Running}}' "$cron") == true ]] &&
        [[ -n $(docker exec "$cache" redis-cli --scan --pattern 'crin:current:0:update_characters.js:*') ]]
}
wait_for_service "$cron" scheduler_active

"${app[@]}" --name "$web" -p "127.0.0.1:$port:3002" "$app_image"

url="http://127.0.0.1:$port"
wait_for_service "$web" curl --fail --silent --max-time 3 "$url/"
containers=$(running_containers)
stamp=$(mktemp scripts/.last-start.XXXXXX)
printf '%s\n' "$inputs $containers" > "$stamp"
mv -f "$stamp" scripts/.last-start
echo "EveWho is ready at $url/"
