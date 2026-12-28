# Every request becomes a log line, so only Core may ask
if (!req.http.apikey || req.http.apikey != table.lookup(keys, "core")) {
  error 403 "Forbidden";
}
error 600;
