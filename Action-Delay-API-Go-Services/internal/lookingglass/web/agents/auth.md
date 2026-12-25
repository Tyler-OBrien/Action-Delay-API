# Probe auth.md

Agents may use Probe without registering. There are no accounts, keys, tokens or sign-in, so there is nothing to register for and no credential to send.

Call the MCP server at {{.PublicURL}}/mcp, the JSON API at {{.PublicURL}}/v1/probes or the A2A agent at {{.PublicURL}}/a2a directly. The limits are per network address: {{.RunsPerClient}} checks a minute, {{.RunsAtOnce}} at once and {{.TestsPerClient}} locations an hour.

The guide for programs is at {{.PublicURL}}/llms.txt
