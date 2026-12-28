if (obj.status == 600) {
  set obj.status = 200;
  set obj.response = "OK";
  set obj.http.Content-Type = "text/plain";
  synthetic "ok";
  return(deliver);
}
