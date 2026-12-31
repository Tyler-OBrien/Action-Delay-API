#!/usr/bin/env bash
# This server's copy of Core's Postgres tables, kept by logical replication. Run it as root on the
# server that holds the copy. README.md says when to use what.
#
#   replica.sh check               is it copying, and is every row the same as at its source
#   replica.sh refill [CONNINFO]   empty the tables and copy everything again, from the same source or a new one
#   replica.sh takeover            stop following the source: this server's tables become the ones to write to
set -euo pipefail

SUBSCRIPTION="adp_$(hostname -s | tr -c 'a-z0-9\n' _)"
PSQL=${PSQL:-runuser -u postgres -- psql}

sql() { (cd / && $PSQL -XqAt -v ON_ERROR_STOP=1 -d "${DB:-postgres}" "$@"); }
source_conninfo() { sql -c "select subconninfo from pg_subscription where subname = '$SUBSCRIPTION'"; }
at_source() { (cd / && $PSQL -XqAt -v ON_ERROR_STOP=1 "$@"); }
# Which tables are copied is decided by the source's publication, so a new table needs no change here.
published_tables() { at_source "$1" -c "select tablename from pg_publication_tables where pubname = 'adp' order by 1"; }

# Lets go of the source without asking it, since it may be gone, and then removes the slot it keeps for us.
stop_following() {
  local from try
  from=$(source_conninfo)
  [ -n "$from" ] || return 0
  sql -c "alter subscription $SUBSCRIPTION disable"
  sql -c "alter subscription $SUBSCRIPTION set (slot_name = none)"
  sql -c "drop subscription $SUBSCRIPTION"
  for try in 1 2 3; do
    PGCONNECT_TIMEOUT=5 at_source "$from" -c "select pg_drop_replication_slot('$SUBSCRIPTION')" > /dev/null 2>&1 && return 0
    sleep 1
  done
  echo "The old source did not answer. When it is back, run there: select pg_drop_replication_slot('$SUBSCRIPTION');"
}

# key, hash, and whether the row was left alone for 10 seconds. The two timestamps are left out: the
# Bunny purge job writes its row on two servers itself, a moment apart.
rows() {
  cat <<SQL
set timezone = 'UTC';
select md5(concat_ws('|', $2)), md5((to_jsonb(t) - 'LastEditDate' - 'LastUpdated')::text),
       coalesce((to_jsonb(t) ->> 'LastEditDate')::timestamp < '$3'::timestamp, true) from "$1" t;
SQL
}

check() {
  local from cutoff bad=0 table tables key work
  from=$(source_conninfo)
  [ -n "$from" ] || { echo "This server follows nobody (no subscription $SUBSCRIPTION)."; exit 1; }
  sql -F ' ' -c "select 'following: ' || (pid is not null) || ', last word from the source ' || coalesce(round(extract(epoch from now() - last_msg_receipt_time))::text, '?') || ' s ago' from pg_stat_subscription where subname = '$SUBSCRIPTION' and relid is null"
  tables=$(published_tables "$from")
  work=$(mktemp -d)
  cutoff=$(sql -c "select (now() at time zone 'utc') - interval '10 seconds'")
  for table in $tables; do
    key=$(sql -c "select string_agg(format('%I', attname), ', ' order by attnum) from pg_index join pg_attribute on attrelid = indrelid and attnum = any(indkey) where indisprimary and indrelid = '\"$table\"'::regclass")
    rows "$table" "$key" "$cutoff" | at_source "$from" > "$work/source"
    rows "$table" "$key" "$cutoff" | sql > "$work/copy"
    awk -F'|' -v table="$table" '
      NR == FNR { hash[$1] = $2; n++; next }
      { m++; if (!($1 in hash)) extra += $3 == "t"; else { if ($3 == "t" && hash[$1] != $2) different++; delete hash[$1] } }
      END { for (k in hash) missing++
        printf "%-13s %6d rows here, %6d at the source: %d missing, %d different, %d extra\n", table, m, n, missing, different, extra
        exit (missing + different + extra > 0) }' "$work/source" "$work/copy" || bad=1
  done
  return $bad
}

refill() {
  local from=${1:-$(source_conninfo)} start=$SECONDS tables
  [ -n "$from" ] || { echo "Say which source: replica.sh refill 'host=... user=... dbname=postgres passfile=...'"; exit 1; }
  tables=$(published_tables "$from") && [ -n "$tables" ] || { echo "The source does not answer or publishes nothing; nothing was changed."; exit 1; }
  stop_following
  # Switched off at first: this reserves the source's slot, so a refusal comes before anything is emptied.
  # Never print the connection string: it could hold a password.
  sql -c "create subscription $SUBSCRIPTION connection '${from//\'/\'\'}' publication adp with (enabled = false)" 2> /dev/null || {
    echo "Could not subscribe. Nothing was emptied, but this server follows nobody now, so its copy gets old."
    echo "Look for an old slot at the source (select * from pg_replication_slots), then: replica.sh refill 'host=...'"
    exit 1
  }
  sql -c "truncate $(printf '"%s"\n' $tables | paste -sd, -)"
  sql -c "alter subscription $SUBSCRIPTION enable"
  until [ "$(sql -c "select count(*) from pg_subscription_rel where srsubstate <> 'r'")" = 0 ]; do
    [ $((SECONDS - start)) -lt 300 ] || { echo "Not finished after 5 minutes; the Postgres log says why. It keeps trying."; exit 1; }
    sleep 0.5
  done
  echo "Filled again in $((SECONDS - start)) s."
}

case "${1:-}" in
  check) check ;;
  refill) refill "${2:-}" ;;
  takeover) stop_following; echo "This server follows nobody now. Servers that follow it carry on." ;;
  *) sed -n '2,8s/^# \{0,1\}//p' "$0"; exit 1 ;;
esac
