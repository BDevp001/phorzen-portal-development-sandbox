#!/bin/sh
set -eu
cd "$(dirname "$0")"
LOCAL_SLICE=journeys
LOCAL_FIXTURE_VARIANT=
PORT=4794
export LOCAL_SLICE LOCAL_FIXTURE_VARIANT PORT
exec ./start-local.sh
