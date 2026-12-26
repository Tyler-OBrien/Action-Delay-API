#!/usr/bin/env bash
# Lets this server's Vector also send the REST API's traces and metrics. Run it as root, with
# vector.yaml beside it. To undo it, delete the two files it writes and restart Vector.
set -euo pipefail
umask 027
cd "$(dirname "$0")"
NEW=/etc/vector/action-delay-api.yaml
UNIT=/etc/systemd/system/vector.service.d/zz-action-delay-api.conf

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

cat > "$UNIT" <<U
[Service]
ExecStartPre=
ExecStartPre=/usr/bin/vector validate --no-environment /etc/vector/vector.yaml $NEW
ExecStart=
ExecStart=/usr/bin/vector --config /etc/vector/vector.yaml --config $NEW
U
chmod 644 "$UNIT"
systemctl daemon-reload
systemctl restart vector
