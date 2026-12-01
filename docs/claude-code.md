[← Back to README](../README.md)

# Claude Code setup

Install the plugin. It registers `hooks/guard.py check` as a `PreToolUse` hook on every tool call and adds a skill that tells the agent how to attach.

```text
/plugin marketplace add kyisaiah47/off-screen-vm-browser
/plugin install off-screen-vm-browser@off-screen-vm-browser
```

To wire the hook by hand instead, merge `examples/claude-code/settings.json` into `~/.claude/settings.json`:

```json
{
  "hooks": {
    "PreToolUse": [
      { "matcher": "*", "hooks": [ { "type": "command", "command": "python3 ~/.off-screen-vm-browser/guard.py check", "timeout": 10 } ] }
    ]
  }
}
```

Set the endpoints if you changed the example ports, in your shell profile or the `env` block of the settings file:

```sh
export OSVB_SIGNED_IN_URL=http://127.0.0.1:19300
export OSVB_CAPTURE_URL=http://127.0.0.1:19301
```

If you use a browser MCP server, point it at the tunnel rather than letting it start a browser. Playwright MCP takes `--cdp-endpoint` and Chrome DevTools MCP takes `--browserUrl`. Those servers do not run through `attach()`, so the runtime wipe guard does not apply to them. The hook still checks the code the agent writes.

---

[← Back to README](../README.md) | [Codex setup →](codex.md)
