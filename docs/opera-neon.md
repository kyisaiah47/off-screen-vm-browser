[← Back to README](../README.md)

# Opera Neon, an optional browser

The pattern works with any Chromium-based browser. Opera Neon is an optional VM browser because it includes agent features. It is not required.

## What Neon offers

- **MCP Connector.** Neon can act as an MCP server for external AI clients such as Claude Code. Opera announced it on March 31, 2026. You enable it from the MCP icon in the Neon toolbar, choose a preset client or copy the MCP server URL into a custom client, and authenticate with OAuth inside Neon.
- **Connector tools.** Three read tools are on by default: read tabs, read page content and take a screenshot. Write tools are off by default and can be turned on one by one: switch and close tabs, mouse and keyboard input, go back, search, navigate and fill forms. Reading history is a separate opt-in.
- **Neon Do.** A built-in agent that acts inside your own browser session rather than in a cloud browser. Neon Do can also connect to remote MCP servers as a client.
- **Subscription.** Opera lists the MCP Connector and Neon's agent features for Neon subscribers.

## How it fits this pattern

Run Neon in the VM as the signed-in browser. Neon is built on Chromium, so the CDP path in this repo works the same as with Chrome.

`start-browsers.sh` passes the debugging port and a dedicated `--user-data-dir`, and agents attach over the tunnel as usual.

The MCP Connector is a second way in. It gives an MCP client a fixed set of tools with per-tool switches, instead of the full protocol that CDP exposes. The connector is a separate path from the SSH tunnel, so the loopback-only boundary in this repo does not cover it. Review Opera's documentation for how it is reached before you rely on it.

```sh
# inside a macOS guest
BROWSER_APP="Opera Neon" ./start-browsers.sh
```

## Sources

- Opera's March 2026 announcement of the MCP Connector. ([press.opera.com](https://press.opera.com/tag/mcp-connector))
- Neon's connector setup page lists the available tools. ([operaneon.com](https://operaneon.com/news/opera-neon-adds-mcp-connector-to-the-browser))
- Neon help and FAQ. ([help.opera.com](https://help.opera.com/en/?p=83328))

---

[← Back to README](../README.md)
