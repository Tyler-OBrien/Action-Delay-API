package db

import (
	"errors"

	"github.com/jackc/pgx/v5"
)

// NotFound reports whether a query for one row found none.
func NotFound(err error) bool { return errors.Is(err, pgx.ErrNoRows) }
