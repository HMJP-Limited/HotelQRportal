#!/bin/sh
set -eu
free=$(df -Pk /srv | awk 'END{print int($4/1024)}')
if [ "$free" -lt 5120 ]; then
 logger -p daemon.crit -t hotelqr-capacity "Critical storage: $free MiB available. Suspend packaging and expand storage."
 exit 1
elif [ "$free" -lt 20480 ]; then
 logger -p daemon.warning -t hotelqr-capacity "Low storage: $free MiB available. Plan volume expansion."
fi
