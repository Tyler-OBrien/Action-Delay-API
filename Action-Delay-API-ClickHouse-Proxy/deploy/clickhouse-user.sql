-- The proxy's own ClickHouse user: it can read the tables, and change nothing.
-- readonly = 2 still lets it send the limits of each question (rows, seconds).
CREATE USER OR REPLACE adp_proxy IDENTIFIED WITH sha256_password BY '<password>' HOST LOCAL SETTINGS readonly = 2;
GRANT SELECT ON default.* TO adp_proxy;
