#!/bin/sh
cd "$(dirname "$0")" || exit 1
if [ "$(uname -m)" = "arm64" ]; then
  open "./Agenti (Apple Silicon).app"
else
  open "./Agenti (Intel).app"
fi
