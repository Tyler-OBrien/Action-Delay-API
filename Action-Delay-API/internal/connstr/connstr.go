// Package connstr reads the .NET connection strings in the settings files ("Server=localhost;
// Username=x; Password=y"), so the Go services can use the same settings.
package connstr

import (
	"errors"
	"fmt"
	"strconv"
	"strings"
)

// Values holds a connection string's settings by lower-case key.
type Values map[string]string

// Parse splits "Key=Value; Key=Value". Keys match without regard to case or surrounding spaces.
// A value may be wrapped in single or double quotes to hold a semicolon.
func Parse(s string) (Values, error) {
	values := Values{}
	for {
		s = strings.TrimLeft(s, "; \t\r\n") // empty settings ("a=b;;c=d") are skipped
		if s == "" {
			break
		}
		key, rest, found := strings.Cut(s, "=")
		if !found {
			return nil, errors.New("connection string: setting without a value")
		}
		key = strings.ToLower(strings.TrimSpace(key))
		if key == "" {
			return nil, errors.New("connection string: value without a name")
		}
		rest = strings.TrimLeft(rest, " \t")
		var value string
		if len(rest) > 0 && (rest[0] == '\'' || rest[0] == '"') {
			end := strings.IndexByte(rest[1:], rest[0])
			if end < 0 {
				return nil, fmt.Errorf("connection string: %s has an unclosed quote", key)
			}
			value, rest = rest[1:1+end], rest[2+end:]
			_, rest, _ = strings.Cut(rest, ";")
		} else {
			value, rest, _ = strings.Cut(rest, ";")
			value = strings.TrimSpace(value)
		}
		values[key] = value
		s = rest
	}
	return values, nil
}

// First returns the value of the first key that is set and not empty.
func (v Values) First(keys ...string) string {
	for _, key := range keys {
		if value := v[key]; value != "" {
			return value
		}
	}
	return ""
}

// Postgres is what a Npgsql connection string says about where and how to connect.
type Postgres struct {
	Host, User, Password, Database string
	Port                           int
}

// ParsePostgres reads a Npgsql connection string. Settings that tune Npgsql itself (pooling,
// "Include Error Detail") are ignored.
func ParsePostgres(s string) (Postgres, error) {
	values, err := Parse(s)
	if err != nil {
		return Postgres{}, err
	}
	out := Postgres{
		Host:     values.First("host", "server"),
		User:     values.First("username", "user name", "user id", "userid", "user", "uid"),
		Password: values.First("password", "pwd"),
		Database: values.First("database", "db"),
		Port:     5432,
	}
	if out.Host == "" {
		return Postgres{}, errors.New("postgres connection string: no Host or Server")
	}
	if port := values["port"]; port != "" {
		if out.Port, err = strconv.Atoi(port); err != nil {
			return Postgres{}, errors.New("postgres connection string: Port is not a number")
		}
	}
	if out.Database == "" {
		out.Database = out.User // as Npgsql does
	}
	return out, nil
}

// DSN returns the settings in the keyword form pgx reads.
func (p Postgres) DSN() string {
	quote := func(s string) string {
		return "'" + strings.NewReplacer(`\`, `\\`, `'`, `\'`).Replace(s) + "'"
	}
	return fmt.Sprintf("host=%s port=%d user=%s password=%s dbname=%s sslmode=prefer connect_timeout=15",
		quote(p.Host), p.Port, quote(p.User), quote(p.Password), quote(p.Database))
}

// ClickHouse is what a ClickHouse.Client connection string says about where to connect.
type ClickHouse struct {
	Host, User, Password, Database string
	Port                           int
	TLS                            bool
}

// ParseClickHouse reads a ClickHouse.Client connection string. That client speaks HTTP, so the
// port is the HTTP port (8123 unless set).
func ParseClickHouse(s string) (ClickHouse, error) {
	values, err := Parse(s)
	if err != nil {
		return ClickHouse{}, err
	}
	out := ClickHouse{
		Host:     values.First("host", "server"),
		User:     values.First("username", "user", "uid"),
		Password: values.First("password", "pwd"),
		Database: values.First("database"),
		TLS:      strings.EqualFold(values["protocol"], "https"),
	}
	if out.Host == "" {
		return ClickHouse{}, errors.New("clickhouse connection string: no Host")
	}
	if out.User == "" {
		out.User = "default"
	}
	if out.Database == "" {
		out.Database = "default"
	}
	out.Port = 8123
	if out.TLS {
		out.Port = 8443
	}
	if port := values["port"]; port != "" {
		if out.Port, err = strconv.Atoi(port); err != nil {
			return ClickHouse{}, errors.New("clickhouse connection string: Port is not a number")
		}
	}
	return out, nil
}

// URL is the HTTP endpoint, without credentials.
func (c ClickHouse) URL() string {
	scheme := "http"
	if c.TLS {
		scheme = "https"
	}
	return fmt.Sprintf("%s://%s:%d/", scheme, c.Host, c.Port)
}
