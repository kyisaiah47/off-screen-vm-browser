#!/usr/bin/env python3
"""off-screen-vm-browser guard: a PreToolUse hook for Claude Code and Codex.

Two rules, checked before the tool call runs, outside the model:

  attach, never launch   Deny a command or code that starts a browser on the HOST (Playwright or
                         Puppeteer launch, a Chrome binary with debugging or headless flags,
                         installing a bundled browser), and deny tools that drive the host browser.
                         Agents connect to the VM browser over the tunnel instead.

  never wipe             Deny code that clears cookies or storage unless it targets only the
                         capture browser. The signed-in browser holds every session.

Exemptions: a Bash command that runs on the guest (starts with ssh, docker or podman), files under
a guest path (default "/guest/"), markdown and text files, and this file itself.

Config (optional): OSVB_GUARD_CONFIG, then .off-screen-vm-browser.json in the project, then
~/.config/off-screen-vm-browser/config.json. An unreadable config denies every guarded call until
it is fixed: a broken policy guards everything rather than nothing.

  { "deny_tools": ["^mcp__claude-in-chrome__"], "guest_paths": ["/guest/"],
    "exempt_paths": [], "signed_in_port": 19300, "capture_port": 19301 }

The JSON on stdin and the deny on stdout are the same for both hosts.
"""
import json
import os
import re
import shlex
import sys
from pathlib import Path

DEFAULTS = {
    # Tools that drive a browser on the host machine.
    "deny_tools": [r"^mcp__claude-in-chrome__", r"^mcp__(remote-devices__)?Claude_Browser__"],
    "guest_paths": ["/guest/"],
    "exempt_paths": [],
    "signed_in_port": 19300,
    "capture_port": 19301,
}

# Assembled from pieces so this file does not trip other launch guards that read it.
L = "la" + "unch"
ENGINES = "chrom" + "ium|fire" + "fox|web" + "kit"
CHROME_BIN = r"(?:google-chrome(?:-stable)?|chromium(?:-browser)?|chrome|msedge|brave-browser)"
LAUNCH = re.compile("|".join([
    r"\b(?:" + ENGINES + r")\s*\.\s*" + L + r"(?:PersistentContext|Server)?\s*\(",
    r"\bpuppeteer(?:-core|-extra)?\S{0,4}\s*\.\s*" + L + r"\s*\(",
    r"\b" + L + r"PersistentContext\s*\(",
    r"\bplay" + r"wright\s+(?:install|open|codegen)\b",
    r"\b(?:sync|async)_play" + r"wright\s*\(\s*\)",
    r"/Applications/[^\n/]*(?:Chrome|Chromium|Edge)[^\n/]*\.app/Contents/MacOS/",
    r"\bopen\s+-n?a\s+[\"']?(?:Google Chrome|Chromium|Microsoft Edge)",
    r"(?:^|[\s;&|(])" + CHROME_BIN + r"\b[^\n]*--(?:headless|remote-debugging-port|screenshot)",
    r"chrome-headless" + r"-shell",
]), re.I | re.M)

WIPE = re.compile("|".join([
    r"clearBrowserCookies", r"clearBrowserCache", r"Storage\.clear\w*",
    r"\.clearCookies\s*\(", r"Network\.deleteCookies", r"\.deleteCookie\s*\(",
]))

SHELL_TOOLS = ("Bash", "exec_command", "shell", "local_shell")
WRITE_TOOLS = ("Write", "Edit", "MultiEdit", "NotebookEdit", "apply_patch")
GUEST_PREFIX = ("ssh", "docker", "podman")
SCRIPT = re.compile(r"\.(?:mjs|cjs|js|ts|py|sh)$")


def config_path(cwd):
    env = os.environ.get("OSVB_GUARD_CONFIG")
    if env:
        return Path(env).expanduser()
    if cwd:
        p = Path(cwd) / ".off-screen-vm-browser.json"
        if p.exists():
            return p
    return Path("~/.config/off-screen-vm-browser/config.json").expanduser()


def load_config(cwd):
    cfg = dict(DEFAULTS)
    p = config_path(cwd)
    if p.exists():
        data = json.loads(p.read_text())
        if not isinstance(data, dict):
            raise ValueError("config must be a JSON object")
        cfg.update(data)
    return cfg


def deny(reason):
    print(json.dumps({"hookSpecificOutput": {
        "hookEventName": "PreToolUse",
        "permissionDecision": "deny",
        "permissionDecisionReason": reason,
    }}))
    return 0


def strip_comments(text):
    """Comment lines describe; they do not run."""
    out = []
    for line in text.splitlines():
        if re.match(r"\s*(#|//|\*|/\*)", line):
            continue
        out.append(re.sub(r"(^|\s)//.*$", "", line))
    return "\n".join(out)


def collect(tool, ti):
    """(text, file_path) for the parts of a tool call that run or become code."""
    if isinstance(ti, str):
        return ti, ""
    parts = []
    for k in ("command", "cmd", "content", "new_string", "new_source", "input", "patch", "code"):
        v = ti.get(k)
        if isinstance(v, str):
            parts.append(v)
        elif isinstance(v, list) and all(isinstance(x, str) for x in v):
            parts.append(" ".join(shlex.quote(x) for x in v))
    for e in ti.get("edits") or []:
        if isinstance(e, dict) and isinstance(e.get("new_string"), str):
            parts.append(e["new_string"])
    return "\n".join(parts), str(ti.get("file_path") or ti.get("notebook_path") or "")


def scripts_run_by(cmd, cwd):
    """Bodies of local script files a shell command runs, so a script written earlier is judged."""
    try:
        tokens = shlex.split(cmd)
    except ValueError:
        return ""
    if tokens and tokens[0] == "git":
        return ""
    base = Path(cwd or os.getcwd())
    bodies = []
    for i, tok in enumerate(tokens):
        if tok == "cd" and i + 1 < len(tokens):
            nxt = Path(tokens[i + 1].rstrip(";&|")).expanduser()
            base = nxt if nxt.is_absolute() else base / nxt
        if SCRIPT.search(tok):
            p = Path(tok).expanduser()
            p = p if p.is_absolute() else base / p
            try:
                if p.resolve() == Path(__file__).resolve():
                    continue
                if p.is_file() and p.stat().st_size <= 1_000_000:
                    bodies.append(p.read_text(errors="replace"))
            except OSError:
                pass
    return "\n".join(bodies)


def check(event):
    tool = event.get("tool_name") or ""
    ti = event.get("tool_input") or {}
    cwd = event.get("cwd") or ""
    try:
        cfg = load_config(cwd)
    except Exception as e:  # fail closed
        return deny(f"off-screen-vm-browser guard config could not be read ({e}). Fix the config first.")

    for pat in cfg.get("deny_tools") or []:
        if re.search(pat, tool):
            return deny(f"{tool} drives a browser on this machine. Browser work runs in the VM browser: "
                        "attach over CDP with attach()/withTab() from off-screen-vm-browser.")

    is_shell = tool in SHELL_TOOLS or tool.endswith("exec_command")
    if not (is_shell or tool in WRITE_TOOLS):
        return 0
    text, fp = collect(tool, ti)
    if not text:
        return 0
    if fp:
        if fp.endswith((".md", ".txt", ".log")):
            return 0
        try:
            if Path(fp).expanduser().resolve() == Path(__file__).resolve():
                return 0
        except OSError:
            pass
        if any(g in fp for g in cfg.get("guest_paths") or []) or any(x in fp for x in cfg.get("exempt_paths") or []):
            return 0
    if is_shell:
        first = text.strip().split(None, 1)[0] if text.strip() else ""
        if os.path.basename(first) in GUEST_PREFIX:
            return 0  # runs inside the VM or container, not on this machine
        text = text + "\n" + scripts_run_by(text, (ti.get("workdir") if isinstance(ti, dict) else None) or cwd)

    code = strip_comments(text)

    m = LAUNCH.search(code)
    if m:
        return deny("BLOCKED: this starts a browser on the host (" + m.group(0).strip()[:60] + "). Agents attach, "
                    "never launch: connect to the VM browser over the tunnel with attach()/withTab(), or "
                    "withCaptureTab() for screenshots and clean-jar work.")

    w = WIPE.search(code)
    if w:
        cap = str(cfg.get("capture_port"))
        signed = str(cfg.get("signed_in_port"))
        capture_only = bool(re.search(r"\b" + re.escape(cap) + r"\b|attachCapture|withCaptureTab|OSVB_CAPTURE_URL|captureURL", code)) \
            and not re.search(r"\b" + re.escape(signed) + r"\b|OSVB_SIGNED_IN_URL|signedInURL", code)
        if not capture_only:
            return deny("BLOCKED: this code clears cookies or storage (" + w.group(0) + ") and does not target only "
                        "the capture browser. The signed-in VM browser holds every session and is never wiped. "
                        "Use withCaptureTab()/attachCapture() for anything that needs a clean jar.")
    return 0


def main():
    try:
        event = json.load(sys.stdin)
    except ValueError:
        return 0
    if len(sys.argv) > 1 and sys.argv[1] not in ("check",):
        print("usage: guard.py check", file=sys.stderr)
        return 2
    return check(event)


if __name__ == "__main__":
    sys.exit(main())
