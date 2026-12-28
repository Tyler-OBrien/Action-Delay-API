if (obj.status == 618) {
  set obj.status = 302;
  set obj.http.Location = req.http.X-Target;
  set obj.http.Cache-Control = "no-store";
  synthetic {""};
  return(deliver);
}
