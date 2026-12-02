#!/bin/sh
set -eu
cd "$(dirname "$0")"
LOCAL_SLICE=portal
LOCAL_FIXTURE_VARIANT=
PORT=4796
export LOCAL_SLICE LOCAL_FIXTURE_VARIANT PORT
exec ./start-local.sh
