-- The tables this API uses, for sqlc only. They belong to Core, whose EF Core migrations
-- (Action-Delay-API-Core/Migrations) create and change them: nothing runs this file.
-- Columns the API doesn't read are left out.

CREATE TABLE "Jobs" (
    "InternalJobName"    text        NOT NULL PRIMARY KEY,
    "JobName"            text        NOT NULL,
    "JobType"            text        NOT NULL,
    "JobDescription"     text        NOT NULL,
    "LastRunTime"        timestamptz,
    "LastRunLengthMs"    numeric,
    "LastRunStatus"      text,
    "CurrentRunTime"     timestamptz,
    "CurrentRunLengthMs" numeric,
    "CurrentRunStatus"   text,
    "LastEditDate"       timestamp   NOT NULL DEFAULT now()
);

CREATE TABLE "JobLocations" (
    "InternalJobName"    text        NOT NULL,
    "LocationName"       text        NOT NULL,
    "JobName"            text        NOT NULL,
    "LastRunTime"        timestamptz,
    "LastRunLengthMs"    numeric,
    "LastRunStatus"      text,
    "CurrentRunTime"     timestamptz,
    "CurrentRunLengthMs" numeric,
    "CurrentRunStatus"   text,
    "ColoId"             integer     NOT NULL,
    PRIMARY KEY ("InternalJobName", "LocationName")
);

CREATE TABLE "LocationData" (
    "LocationName"             text             NOT NULL PRIMARY KEY,
    "FriendlyLocationName"     text             NOT NULL,
    "FriendlyRegionName"       text             NOT NULL,
    "Region"                   text             NOT NULL,
    "Provider"                 text             NOT NULL,
    "ASN"                      integer          NOT NULL,
    "CfLatency"                double precision NOT NULL,
    "PathToCF"                 text             NOT NULL,
    "LocationLatitude"         double precision NOT NULL,
    "LocationLongitude"        double precision NOT NULL,
    "ColoFriendlyLocationName" text             NOT NULL,
    "ColoId"                   integer          NOT NULL,
    "IATA"                     text             NOT NULL,
    "LastUpdate"               timestamptz      NOT NULL,
    "LastChange"               timestamptz      NOT NULL,
    "Enabled"                  boolean          NOT NULL,
    "ColoLatitude"             double precision NOT NULL,
    "ColoLongitude"            double precision NOT NULL
);

CREATE TABLE "ColoData" (
    "ColoId"       integer          NOT NULL PRIMARY KEY,
    "IATA"         text             NOT NULL,
    "FriendlyName" text             NOT NULL,
    "Country"      text             NOT NULL,
    "Latitude"     double precision NOT NULL,
    "Longitude"    double precision NOT NULL,
    "CfRegionDo"   text,
    "CfRegionLb"   text
);

CREATE TABLE "Incident" (
    "Id"             uuid        NOT NULL PRIMARY KEY,
    "RuleId"         text        NOT NULL,
    "InternalRuleId" text        NOT NULL,
    "Target"         text        NOT NULL,
    "TargetType"     integer     NOT NULL,
    "StartedAt"      timestamptz NOT NULL,
    "EndedAt"        timestamptz,
    "Active"         boolean     NOT NULL,
    "CurrentValue"   text        NOT NULL,
    "ThresholdValue" text        NOT NULL,
    "Type"           text        NOT NULL
);

CREATE TABLE "JobErrors" (
    "ErrorHash"        text NOT NULL PRIMARY KEY,
    "ErrorDescription" text NOT NULL,
    "ErrorType"        text NOT NULL
);

-- The text each purge job last wrote.
CREATE TABLE "JobData" (
    "JobName"     text NOT NULL PRIMARY KEY,
    "Value"       text NOT NULL,
    "Metadata"    text NOT NULL,
    "LastUpdated" timestamptz NOT NULL
);
