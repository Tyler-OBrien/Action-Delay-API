# Copies of Core's Postgres tables

Core writes to Postgres on the US server. NL and Singapore each hold a copy for their REST API, kept by Postgres' own logical replication (Postgres 19):

    US  ->  NL  ->  Singapore

Copies are normally well under a second behind. Copied tables: `Jobs`, `JobLocations`, `JobData`, `LocationData`, `ColoData`, `JobErrors`, `Incident`. `MetalData` is left out on purpose: it changes a lot and the copies don't need it.

- US and NL have a publication `adp` (the list of tables) and a login `adp_copy` that can only read those tables and receive their changes.
- NL and Singapore have a subscription. Its login is in `/var/lib/postgresql/.pgpass-adp`, not in the subscription.
- US and NL keep at most 8 GB of changes for a copy that is offline (`max_slot_wal_keep_size`), about 10 hours on the US server. After that the copy needs a refill.

`replica.sh` is in `/opt/action-delay-api-replication/` on all three servers. Run it as root on the copy:

    replica.sh check      # is it copying, and is every row the same as at its source
    replica.sh refill     # empty the tables and copy everything again, about 20 seconds
    replica.sh takeover   # stop following: this server's tables become the ones to write to

The tables are empty for a moment during a refill, and a refill on NL passes through to Singapore.

## A new column

Table changes are not copied. Add the column on **Singapore, then NL, then US**, and let it be null or have a default.

In the other order, copying stops with `missing replicated column` in the copy's Postgres log. It continues by itself once the column is there. Removing a column goes the other way round: US, NL, Singapore. To rename one, add the new column, move Core over, then remove the old one.

`__EFMigrationsHistory` is not copied either, so apply EF migrations to each server in that same order.

## A new table

Only needed if the REST API on the copies reads it. The table needs a primary key.

1. Create it on all three servers.
2. On US, then on NL: `grant select on "NewTable" to adp_copy; alter publication adp add table "NewTable";`
3. On NL, then on Singapore: `alter subscription <name> refresh publication;` (`\dRs` shows the name). This also copies the rows that are already there.

The table must be empty on the copies before step 3, otherwise copying it fails on duplicate rows.

## The US server is lost

1. On NL: `replica.sh takeover`. Singapore keeps following NL.
2. Point the programs that write (Core, performance, AI) at NL's database. NL only runs the Bunny tests today, so the others have to be set up there first.

When the US server returns, **keep its Core, performance and AI programs off**: two servers writing at once can't be merged. Then, on US:

1. Drop the slot it kept for NL: `select pg_drop_replication_slot(slot_name) from pg_replication_slots;`
2. Give it the login for NL's database in `/var/lib/postgresql/.pgpass-adp` (owner postgres, mode 600).
3. `replica.sh refill 'host=<NL> user=adp_copy dbname=postgres passfile=/var/lib/postgresql/.pgpass-adp'`

US is then a copy of NL. Changes from its last moments that had not reached NL are gone, normally less than a second.

## Good to know

- A copy is not a backup: a wrong delete or update reaches the copies within a second.
- If NL is down, Singapore falls behind until it is back.
- Never insert new rows into these tables on a copy. If the source sends the same key later, copying stops. Updating a row with the value the source also gets is fine; the Bunny purge job does that on NL.
