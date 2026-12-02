#!/bin/sh
set -eu
cd "$(dirname "$0")"
LOCAL_SLICE=lifecycle
LOCAL_FIXTURE_VARIANT=proof-task-remediation
PORT=4790
export LOCAL_SLICE LOCAL_FIXTURE_VARIANT PORT
exec ./start-local.sh
