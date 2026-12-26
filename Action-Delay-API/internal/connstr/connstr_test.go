package connstr

import (
	"testing"

	"github.com/jackc/pgx/v5"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestParse(t *testing.T) {
	values, err := Parse(`Server=localhost; Username=u; Password="a;b=c"; Include Error Detail=True;; note='x y' ;`)
	require.NoError(t, err)
	assert.Equal(t, Values{"server": "localhost", "username": "u", "password": "a;b=c", "include error detail": "True", "note": "x y"}, values)

	for _, bad := range []string{"Server", "=x", `Password="open`} {
		_, err := Parse(bad)
		assert.Error(t, err, bad)
	}
	values, err = Parse("  ")
	require.NoError(t, err)
	assert.Empty(t, values)
}

func TestParsePostgres(t *testing.T) {
	// The shape of the live strings on both core hosts.
	pg, err := ParsePostgres("Server=localhost;Username=adp;Password=p'w\\d;Database=postgres;Include Error Detail=True")
	require.NoError(t, err)
	assert.Equal(t, Postgres{Host: "localhost", User: "adp", Password: `p'w\d`, Database: "postgres", Port: 5432}, pg)

	// pgx must read back exactly what was written, awkward password included.
	cfg, err := pgx.ParseConfig(pg.DSN())
	require.NoError(t, err)
	assert.Equal(t, "localhost", cfg.Host)
	assert.EqualValues(t, 5432, cfg.Port)
	assert.Equal(t, "adp", cfg.User)
	assert.Equal(t, `p'w\d`, cfg.Password)
	assert.Equal(t, "postgres", cfg.Database)

	pg, err = ParsePostgres("Host=db.internal;Port=6432;User ID=adp;Pwd=x")
	require.NoError(t, err)
	assert.Equal(t, Postgres{Host: "db.internal", User: "adp", Password: "x", Database: "adp", Port: 6432}, pg)

	_, err = ParsePostgres("Username=adp")
	assert.Error(t, err)
	_, err = ParsePostgres("Host=x;Port=abc")
	assert.Error(t, err)
}

func TestParseClickHouse(t *testing.T) {
	// The live strings spell "password" in lower case.
	ch, err := ParseClickHouse("Host=localhost;Port=8123;Username=default;password=secret;Database=default")
	require.NoError(t, err)
	assert.Equal(t, ClickHouse{Host: "localhost", User: "default", Password: "secret", Database: "default", Port: 8123}, ch)
	assert.Equal(t, "http://localhost:8123/", ch.URL())

	ch, err = ParseClickHouse("Host=ch.internal;Protocol=https")
	require.NoError(t, err)
	assert.Equal(t, "https://ch.internal:8443/", ch.URL())
	assert.Equal(t, "default", ch.User)

	_, err = ParseClickHouse("Port=8123")
	assert.Error(t, err)
}
