#!/bin/sh
cd "$(dirname "$0")" || exit 1
if [ "$(uname -m)" = "arm64" ]; then
  open "./Agenti 2.0 (Apple Silicon).app"
else
  open "./Agenti 2.0 (Intel).app"
fi
