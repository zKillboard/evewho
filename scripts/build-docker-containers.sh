#!/usr/bin/env bash
source "$(dirname "${BASH_SOURCE[0]}")/docker-common.sh"

# Send only application files to Docker. Keep .env and host node_modules out.
tar -cf - "${build_files[@]}" | docker build -t evewho-local-www -f scripts/Dockerfile -
