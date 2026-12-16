#!/usr/bin/env bash
source "$(dirname "${BASH_SOURCE[0]}")/docker-common.sh"

remove_container "$web"
remove_container "$cron"
remove_container "$cache"
remove_container "$db"
# The named MySQL volume survives docker rm -v.
