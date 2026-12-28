# Azure tests

The Front Door behind Core's `azurepurge` and `azurefirewall` jobs (`AzureDelay.FrontDoor` in its settings) and the `azure-frontdoor-cached-static` performance test. The `azuredns` job doesn't use it.

- `/purge-text/azurepurge`: a text from our REST API. Core replaces it on every run, then purges it.

The other two are files in a public Cloud Storage bucket, the one the Google purge test uses, so there is no storage account:

- `/firewall`: behind a firewall rule that blocks every `x-adp-probe` header but one.
- `/static`: never changes. Asked for on a second endpoint without a firewall, see the end.

A Standard profile costs $35 a month plus requests, however little it does.

## Set up

Pick the names yourself. `$group` is an existing resource group and `$bucket` the bucket.

```bash
az afd profile create -g $group -n $profile --sku Standard_AzureFrontDoor
az afd endpoint create -g $group --profile-name $profile -n $endpoint
az afd origin-group create -g $group --profile-name $profile -n files --sample-size 4 --successful-samples-required 2 --additional-latency-in-milliseconds 0
az afd origin create -g $group --profile-name $profile --origin-group-name files -n cloudstorage \
  --host-name storage.googleapis.com --origin-host-header storage.googleapis.com --enabled-state Enabled --http-port 80 --https-port 443 --priority 1 --weight 1000
```

- A rule set with one rule, for every request: always cache for a day, ignore the query. It doesn't apply to files with `no-store`, `no-cache` or `private`: Front Door never caches those (`x-cache: PRIVATE_NOSTORE`). So our API sends the purge text with `max-age=0`.
- A route for `/*` with that rule set, HTTPS only, origin path `/$bucket`, linked to the default domain. Keep the `/*`: Front Door only passes on what the `*` stands for, so a route for exactly `/static` asks for the bucket itself and gets a 403.
- A route for `/purge-text/*`, also with that rule set and HTTPS only, origin path `/v1/purge-text`, to an origin group of its own: `delay.cloudflare.chaika.me`, sent that name as the host header.
- A firewall policy (`az network front-door waf-policy create --sku Standard_AzureFrontDoor --mode Prevention`) with one custom rule. Core replaces the rule on every run, so only the policy's name matters.
- A second endpoint for `/static`, with the same route.
- A third endpoint for the WebSocket monitor, with a route for `/ws` to an origin group of its own: the monitor's target, sent its own name as the host header. No caching (Front Door drops the `Upgrade` header then) and no firewall. The target's server has to let in the address ranges of the service tag `AzureFrontDoor.Backend`, or Front Door answers 504.
- A security policy that puts the firewall in front of the first endpoint only. `az afd security-policy create` changed its options, so create it in the portal or with `az rest`.

A new Front Door answers 404 with `x-cache: CONFIG_NOCACHE` until it has reached every location, which can take most of an hour.

## Storage

The `azure-storage-enam-*` performance tests upload and download 10 kB in a storage account of their own (Standard LRS, East US, no public access), in a container named `perf` with a 10 kB file named `10kb`. Core signs every request in its headers with the account's key (`AzureStorageKey` of the test). Don't use a signed address (SAS) instead: addresses end up in error messages, which are public. The upload test also needs the header `x-ms-blob-type: BlockBlob`. Both run every 5 minutes.

## Cosmos DB

The `azure-cosmosdb-enam-containerapp` performance test reads one small item, `{"id": "1", "value": "..."}`, through the `/cosmos` address of the container app in `scripts/perf/containers/aspnet`. App and database are both in East US 2.

- An account in the free tier (one per subscription: 1000 RU/s and 25 GB), with keys switched off (`disableLocalAuth`) and a total limit of 1000 RU/s, so it can't cost anything. Database `perf` with 400 RU/s, container `read-test` with the partition key `/id`.
- The app signs in as itself (system-assigned identity) with the built-in role "Cosmos DB Built-in Data Reader" on just that container.
- The app's settings: `COSMOS_ENDPOINT`, and `APIKEY_SHA256`, the SHA-256 of Core's key. Without the right key `/cosmos` answers 404.
- Its image has a tag of its own, `cosmos`. `latest` is also used elsewhere.
- In Core's settings the test has a `StartSecond`, so Core asks one location per second and not while `azure-containerapp-uncached-hello-world` runs. Six at once need new encrypted connections to Cosmos DB at the same moment, too much for a quarter of a CPU: some rounds took 90 ms instead of 22.
- The app asks Cosmos DB's REST API itself. Microsoft's SDK works in the background, which stalled the "Hello World" of the same app for up to a second.

## Access

Core signs in with the identity it already has for Azure DNS. Give it a custom role with these actions only, on just the profile and the firewall policy:

```
Microsoft.Cdn/profiles/afdEndpoints/purge/action
Microsoft.Network/frontDoorWebApplicationFirewallPolicies/read
Microsoft.Network/frontDoorWebApplicationFirewallPolicies/write
```

## How often

Front Door handles changes one after the other and refuses a purge while the last one isn't finished, so both jobs run every 20 minutes. A purge takes about 3 minutes and a firewall rule about 11, so the firewall job starts 5 minutes after the purge and is done before the next one. They ask every 10 to 30 seconds, because every request is billed.

There is no test for other settings, on purpose. Changing a rule that sets a response header takes about 11 minutes too (measured by hand in December 2026), and a firewall change sent meanwhile waits for it: 15 minutes instead of 11. A purge doesn't wait. The three would only fit one after the other at one run every 30 minutes.

Front Door closes the connection after every request the firewall blocks. The firewall job's probes share connections with anything else that asks the same hostname from the same worker, so until December 27, 2026 `azure-frontdoor-cached-static` showed 24 to 42 ms instead of 10 while that job ran. Front Door itself wasn't slower. That's why it has a hostname of its own: endpoints in the same profile are free.
