#!/bin/sh
# Starts as root only to hand /data to the node user (a host folder mounted there is often
# created by root), then runs the server as node.
set -e
if [ "$(id -u)" = "0" ]; then
  chown -R node:node /data
  exec su-exec node "$@"
fi
exec "$@"
