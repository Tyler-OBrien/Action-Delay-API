# Vercel delay tests

The Vercel project behind Core's `vercelpurge`, `vercelfirewall` and `vercelredirect` jobs (`VercelDelay` in its settings). It has no code. The `verceldns` job doesn't use it: that one changes a TXT record in a domain of its own, added to Vercel with its DNS zone turned on. Vercel doesn't take a subdomain for that, and a token limited to a project can't reach it.

- `/purge`: a file from a public Cloud Storage bucket, cached by Vercel under the tag `purge-probe`. Core replaces the file with `no-store`, or Google would cache it too. The `Vercel-CDN-Cache-Control` header makes Vercel cache it anyway.
- `/firewall`: a page behind a firewall rule that blocks every request without the right `x-adp-probe` header.
- `/redirect`: answered by a firewall rule. There is no such page.

To set it up, put the bucket in `vercel.json`, run `vercel deploy --prod`, turn on the project's firewall and add two custom rules. Core replaces their contents on every run, so only their IDs matter. The project has to be reachable without signing in.

Give Core an access token limited to this one project (Account Settings, Tokens, then pick the project under Scope). It can purge and edit the firewall, and reaches nothing else in the account.

The free plan has 1 million requests a month for the whole account and pauses the account past that, so the jobs run every 30 minutes, and the two firewall ones ask once a second. They are 10 minutes apart, because Vercel challenges an address for 10 minutes when it asks a lot in a short time.

## Edge function

`functions/` is the `vercel-functions-uncached-10kb` performance test: an edge function which returns 10 kB. It has a project of its own. It runs in the Vercel region where the request arrives.

- Every 4 minutes from every location is about 740,000 requests a month, and a free plan has 1 million. Every minute would be 2.9 million.
- A firewall rule denies `/warm-up`, where the probes open their connection. Vercel doesn't count denied requests, and keeps the connection open.
- Vercel recommends normal functions over edge functions, but those run in one region on a free plan and three on Pro.

Deploy it with `vercel deploy --prod` in that folder.
