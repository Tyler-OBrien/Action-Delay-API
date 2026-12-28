# Fastly delay tests

Two small Fastly services behind Core's `fastlyconfig` and `fastlydictionary` jobs. They answer by themselves, there is no server behind them.

| Job | What changes | How it goes live |
|---|---|---|
| `fastlyconfig` | the target of a redirect (`/redirect`) | a new version of the service: copy the active one, change one line, activate it |
| `fastlydictionary` | a value in a dictionary (`/value`) | at once, without a new version |

## Set up

```bash
A="--service-id=... --version=latest"
fastly service create --name=action-delay-api-config-update
fastly service domain create $A --name=<name>.global.ssl.fastly.net
fastly service vcl snippet create $A --name=target --type=recv --priority=10 --content=redirect.target.vcl
fastly service vcl snippet create $A --name=recv --type=recv --content=redirect.recv.vcl
fastly service vcl snippet create $A --name=redirect --type=error --content=redirect.error.vcl
fastly service version activate $A

B="--service-id=... --version=latest"
fastly service create --name=action-delay-api-dictionary
fastly service domain create $B --name=<name>.global.ssl.fastly.net
fastly service dictionary create $B --name=delay
fastly service vcl snippet create $B --name=recv --type=recv --content=dictionary.recv.vcl
fastly service vcl snippet create $B --name=answer --type=error --content=dictionary.error.vcl
fastly service version activate $B
fastly service dictionary-entry create --service-id=... --dictionary-id=... --key=value --value=start
```

Core needs an automation token with the Engineer role, limited to these two services. In its settings:

```json
"FastlyDelay": {
  "Token": "...",
  "Config": { "ServiceId": "...", "Hostname": "<name>.global.ssl.fastly.net" },
  "Dictionary": { "ServiceId": "...", "Hostname": "<name>.global.ssl.fastly.net", "DictionaryId": "..." }
}
```

## Good to know

- Measured by hand in December 2026: both kinds of change take 20 to 70 seconds, and for some seconds after the first new answer
  a location still gets the old one now and then, because each Fastly machine picks the change up by itself. As in the DNS jobs, the
  first new answer counts.
- Two changes in one account a few seconds apart arrived at the same moment, so the jobs run at least 5 minutes apart.
- Fastly keeps every version of a service for good and names no maximum. At one every 30 minutes that's about 17,500 a year. If it
  ever refuses another one, the job shows an API error: make a new service and change `ServiceId` and `Hostname`.
- The list of versions can be some seconds behind, so ask for `version/active` rather than looking for the newest in the list.
- Every request is billed: about 1,000 a run for each job.
