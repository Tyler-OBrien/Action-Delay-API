#!/usr/bin/env bash
# Lets this server's Vector also send the REST API's traces and metrics. Run it as root, with
# vector.yaml beside it. To undo it, delete the two files it writes and restart Vector. If fleet.conf names
# action-delay-api.yaml, run the fleet's installer after deleting that file, or Vector doesn't start.
set -euo pipefail
umask 027
cd "$(dirname "$0")"
NEW=/etc/vector/action-delay-api.yaml
UNIT=/etc/systemd/system/vector.service.d/zz-action-delay-api.conf
FLEET=/etc/systemd/system/vector.service.d/fleet.conf

# The server and the login are the ones of the fleet's own settings.
python3 - "$NEW" <<'PY'
import re, sys
fleet, ours = open("/etc/vector/vector.yaml").read(), open("vector.yaml").read()
for name, pattern in {
    "__SERVER__": r'^ +endpoint: "?(https://[^/"]+)/api/v1/write"?$',
    "__USER__": r'^ +user: "?([^"\s]+)"?$',
    "__PASSWORD__": r'^ +password: "?([^"\s]+)"?$',
}.items():
    found = set(re.findall(pattern, fleet, re.M))
    if len(found) != 1:
        sys.exit(f"{name}: found {len(found)} values in /etc/vector/vector.yaml, expected one")
    ours = ours.replace(name, found.pop())
open(sys.argv[1], "w").write(ours)
PY
chgrp vector "$NEW"
/usr/bin/vector validate --no-environment /etc/vector/vector.yaml "$NEW" | tail -1

# The fleet's start command may name our file already. One of our own would then leave out the fleet's other files.
if grep -qs -- "--config $NEW\( \|\$\)" "$FLEET"; then
  rm -f "$UNIT"
else
  cat > "$UNIT" <<U
[Service]
ExecStartPre=
ExecStartPre=/usr/bin/vector validate --no-environment /etc/vector/vector.yaml $NEW
ExecStart=
ExecStart=/usr/bin/vector --config /etc/vector/vector.yaml --config $NEW
U
  chmod 644 "$UNIT"
fi
systemctl daemon-reload
systemctl restart vector
