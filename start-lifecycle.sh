#!/bin/sh
set -eu
cd "$(dirname "$0")"
LOCAL_SLICE=lifecycle
export LOCAL_SLICE
exec ./start-local.sh
