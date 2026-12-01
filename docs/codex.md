[← Back to README](../README.md)

# Codex setup

Codex sends the same hook JSON as Claude Code, so the same script works. Its shell tool is `exec_command`, which the guard already handles.

```sh
git clone https://github.com/kyisaiah47/off-screen-vm-browser.git
mkdir -p ~/.off-screen-vm-browser ~/.agents/skills
cp off-screen-vm-browser/hooks/guard.py ~/.off-screen-vm-browser/guard.py
test ! -e ~/.agents/skills/off-screen-browser && cp -R off-screen-vm-browser/skills/off-screen-browser ~/.agents/skills/
```

Merge `examples/codex/hooks.json` into `~/.codex/hooks.json` and keep any hooks you already have. Codex may ask you to trust the new hook the first time it runs.

```json
{
  "hooks": {
    "PreToolUse": [
      { "hooks": [ { "type": "command", "command": "python3 ~/.off-screen-vm-browser/guard.py check", "timeout": 10, "statusMessage": "Checking browser rules..." } ] }
    ]
  }
}
```

The config lookup is the same as in Claude Code: `OSVB_GUARD_CONFIG`, then `.off-screen-vm-browser.json` in the project, then `~/.config/off-screen-vm-browser/config.json`.

---

[← Claude Code setup](claude-code.md)
