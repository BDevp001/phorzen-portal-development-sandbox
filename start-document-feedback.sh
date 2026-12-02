#!/bin/sh
set -eu
cd "$(dirname "$0")"
LOCAL_SLICE=document-feedback
LOCAL_FIXTURE_VARIANT=
PORT=4795
export LOCAL_SLICE LOCAL_FIXTURE_VARIANT PORT
exec ./start-local.sh
