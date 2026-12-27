#!/bin/sh
set -eu
cd "$(dirname "$0")"
exec node scripts/server.mjs "${1:-8080}"
