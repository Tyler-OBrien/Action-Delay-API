#!/usr/bin/env bash
#
# Wires up the systemd side of the location roster health check service.
#
# Everything here is a file copy except three things that are easy to get wrong by hand:
#   - the env file is created but never overwritten, so an upgrade cannot eat your secrets
#   - the binary is replaced via rename, because writing over a running one fails ETXTBSY
#   - the service is restarted only if it was already running
#
# Two ways to run it, both fine:
#   in place  - the bundle already sits at /opt/action-delay-api-healthchecks-v2 (rsync,
#               Salt, git checkout). Only the systemd wiring is done.
#   from else - the bundle is unpacked somewhere else. Files are copied into place first.
#
# If a config-management system already owns the unit file and the service state, this
# script has nothing left to do; drop it.

set -euo pipefail

SRC="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
DST=/opt/action-delay-api-healthchecks-v2
UNIT=/etc/systemd/system/action-delay-healthchecks.service

if [[ $EUID -ne 0 ]]; then
	echo "error: must run as root" >&2
	exit 1
fi

for f in action-delay-healthchecks config.yaml env.example action-delay-healthchecks.service; do
	if [[ ! -f "$SRC/$f" ]]; then
		echo "error: $f missing from $SRC" >&2
		exit 1
	fi
done

if ! file "$SRC/action-delay-healthchecks" 2>/dev/null | grep -q 'ELF 64-bit.*x86-64'; then
	echo "warning: binary does not look like a linux/amd64 ELF; continuing anyway" >&2
fi

if [[ "$SRC" == "$DST" ]]; then
	echo "==> bundle is already at $DST, doing systemd wiring only"
	chmod 0755 "$DST/action-delay-healthchecks"
else
	echo "==> installing to $DST"
	install -d -m 0755 "$DST"

	# Rename rather than overwrite: replacing a running executable in place fails with
	# ETXTBSY, and rename is atomic so there is no window with a half-written binary.
	install -m 0755 "$SRC/action-delay-healthchecks" "$DST/.action-delay-healthchecks.new"
	mv -f "$DST/.action-delay-healthchecks.new" "$DST/action-delay-healthchecks"

	# config.yaml is fleet-identical and safe to overwrite on upgrade.
	install -m 0644 "$SRC/config.yaml" "$DST/config.yaml"
	install -m 0644 "$SRC/env.example" "$DST/env.example"
fi

# The env file holds secrets and per-host settings, so never clobber an existing one.
if [[ -f "$DST/env" ]]; then
	echo "    keeping existing $DST/env"
else
	install -m 0640 "$SRC/env.example" "$DST/env"
	echo "    created $DST/env from the example"
fi

echo "==> installing systemd unit"
install -m 0644 "$SRC/action-delay-healthchecks.service" "$UNIT"
systemctl daemon-reload

RUNNING=no
systemctl is-active --quiet action-delay-healthchecks && RUNNING=yes

echo
if grep -qE '^LOCATION_NAME=CHANGEME' "$DST/env"; then
	echo "NEXT: set LOCATION_NAME in $DST/env to this machine's location code, then:"
	echo "  systemctl enable --now action-delay-healthchecks"
elif [[ $RUNNING == yes ]]; then
	echo "==> restarting to pick up the new binary"
	systemctl restart action-delay-healthchecks
	echo "done. verify with:"
	echo "  curl -s http://127.0.0.1:5199/internal/locations | jq '{Status,EnabledCount,TotalConfigured,Producer}'"
else
	echo "installed. start with:"
	echo "  systemctl enable --now action-delay-healthchecks"
fi
