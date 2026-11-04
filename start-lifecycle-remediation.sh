#!/bin/sh
set -eu
cd "$(dirname "$0")"
LOCAL_SLICE=lifecycle
LOCAL_FIXTURE_VARIANT=lifecycle-remediation
PORT=4789
export LOCAL_SLICE LOCAL_FIXTURE_VARIANT PORT
exec ./start-local.sh
