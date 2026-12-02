#!/bin/sh
set -eu
cd "$(dirname "$0")"
LOCAL_SLICE=operations
LOCAL_FIXTURE_VARIANT=
PORT=4791
export LOCAL_SLICE LOCAL_FIXTURE_VARIANT PORT
exec ./start-local.sh
