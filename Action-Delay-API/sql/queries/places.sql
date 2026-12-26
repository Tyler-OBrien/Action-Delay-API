-- name: LocationNames :many
SELECT "LocationName", "FriendlyRegionName" FROM "LocationData" ORDER BY "LocationName";

-- name: Locations :many
SELECT * FROM "LocationData" ORDER BY "LocationName";

-- name: Location :one
SELECT * FROM "LocationData" WHERE "LocationName" = $1;

-- name: CountEnabledLocations :one
SELECT count(*) FROM "LocationData" WHERE "Enabled";

-- name: Colos :many
SELECT * FROM "ColoData" ORDER BY "ColoId";

-- name: ActiveIncidents :many
SELECT * FROM "Incident" WHERE "Type" = $1 AND "Active" ORDER BY "StartedAt";
