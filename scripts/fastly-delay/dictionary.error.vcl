if (obj.status == 619) {
  set obj.status = 200;
  set obj.http.Content-Type = "text/plain";
  set obj.http.Cache-Control = "no-store";
  synthetic table.lookup(delay, "value", "missing");
  return(deliver);
}
