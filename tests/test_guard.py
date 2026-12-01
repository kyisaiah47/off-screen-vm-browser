"""Tests for hooks/guard.py. Run: python3 -m unittest discover -s tests

Launch and wipe strings are assembled from pieces so guards that read this file do not misread it.
"""
import json
import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

GUARD = Path(__file__).resolve().parent.parent / "hooks" / "guard.py"
L = "la" + "unch"
PW_LAUNCH = "chromium." + L + "({ headless: false })"
PPTR_LAUNCH = "puppeteer." + L + "()"
CHROME_FLAGS = "chromium --remote-" + "debugging-port=9300 --mute-audio"
WIPE = "Network.clear" + "BrowserCookies"


def run(event, env=None):
    e = dict(os.environ)
    e.pop("OSVB_GUARD_CONFIG", None)
    e["HOME"] = tempfile.mkdtemp()  # no user config
    if env:
        e.update(env)
    p = subprocess.run([sys.executable, str(GUARD), "check"], input=json.dumps(event),
                       capture_output=True, text=True, env=e)
    assert p.returncode == 0, p.stderr
    return json.loads(p.stdout)["hookSpecificOutput"] if p.stdout.strip() else None


def bash(cmd, cwd="/tmp"):
    return {"tool_name": "Bash", "tool_input": {"command": cmd}, "cwd": cwd}


def write(path, content):
    return {"tool_name": "Write", "tool_input": {"file_path": path, "content": content}, "cwd": "/tmp"}


class LaunchRule(unittest.TestCase):
    def test_playwright_launch_in_bash_denied(self):
        out = run(bash(f"node -e \"const b = await {PW_LAUNCH}\""))
        self.assertEqual(out["permissionDecision"], "deny")
        self.assertIn("attach", out["permissionDecisionReason"])

    def test_puppeteer_launch_in_written_code_denied(self):
        out = run(write("/proj/scrape.mjs", f"const browser = await {PPTR_LAUNCH};"))
        self.assertEqual(out["permissionDecision"], "deny")

    def test_chrome_binary_with_debug_flag_denied_on_host(self):
        self.assertEqual(run(bash(CHROME_FLAGS))["permissionDecision"], "deny")

    def test_guest_command_over_ssh_allowed(self):
        self.assertIsNone(run(bash(f"ssh vm '{CHROME_FLAGS}'")))

    def test_guest_path_allowed(self):
        self.assertIsNone(run(write("/proj/setup/guest/start.sh", CHROME_FLAGS)))
        self.assertEqual(run(write("/proj/setup/host/start.sh", CHROME_FLAGS))["permissionDecision"], "deny")

    def test_script_run_by_bash_is_read(self):
        d = tempfile.mkdtemp()
        Path(d, "run.mjs").write_text(f"await {PPTR_LAUNCH}\n")
        self.assertEqual(run(bash("node run.mjs", cwd=d))["permissionDecision"], "deny")
        Path(d, "ok.mjs").write_text("// would call " + PPTR_LAUNCH + " but this is a comment\n")
        self.assertIsNone(run(bash("node ok.mjs", cwd=d)))

    def test_host_browser_tool_denied(self):
        out = run({"tool_name": "mcp__claude-in-chrome__navigate", "tool_input": {"url": "https://example.com"}})
        self.assertEqual(out["permissionDecision"], "deny")

    def test_attach_code_allowed(self):
        self.assertIsNone(run(write("/proj/job.mjs", "import { withTab } from 'off-screen-vm-browser';\nawait withTab(async (p) => p.goto('https://example.com'));")))

    def test_markdown_is_prose(self):
        self.assertIsNone(run(write("/proj/README.md", f"Never call {PW_LAUNCH} on the host.")))

    def test_codex_exec_command(self):
        out = run({"tool_name": "exec_command", "tool_input": {"cmd": f"node -e '{PPTR_LAUNCH}'"}})
        self.assertEqual(out["permissionDecision"], "deny")


class WipeRule(unittest.TestCase):
    def test_wipe_on_signed_in_denied(self):
        out = run(write("/proj/shot.mjs", f"await withTab(async (p, s) => {{ const c = await p.createCDPSession(); await c.send('{WIPE}'); }});"))
        self.assertEqual(out["permissionDecision"], "deny")
        self.assertIn("capture", out["permissionDecisionReason"])

    def test_wipe_on_capture_allowed(self):
        self.assertIsNone(run(write("/proj/shot.mjs", f"await withCaptureTab(async (p) => {{ const c = await p.createCDPSession(); await c.send('{WIPE}'); }});")))

    def test_capture_plus_signed_in_reference_denied(self):
        code = f"const a = process.env.OSVB_SIGNED_IN_URL;\nawait withCaptureTab(async (p) => (await p.createCDPSession()).send('{WIPE}'));"
        self.assertEqual(run(write("/proj/shot.mjs", code))["permissionDecision"], "deny")

    def test_delete_cookie_denied(self):
        self.assertEqual(run(write("/proj/x.mjs", "await page.delete" + "Cookie({ name: 'sid' });"))["permissionDecision"], "deny")


class Config(unittest.TestCase):
    def test_bad_config_fails_closed(self):
        d = tempfile.mkdtemp()
        Path(d, ".off-screen-vm-browser.json").write_text("{ not json")
        out = run({"tool_name": "Bash", "tool_input": {"command": "ls"}, "cwd": d})
        self.assertEqual(out["permissionDecision"], "deny")

    def test_custom_capture_port(self):
        d = tempfile.mkdtemp()
        cfg = Path(d, "c.json")
        cfg.write_text(json.dumps({"capture_port": 29301, "signed_in_port": 29300}))
        code = f"const u = 'http://127.0.0.1:29301';\nawait (await p.createCDPSession()).send('{WIPE}');"
        self.assertIsNone(run(write("/proj/x.mjs", code), env={"OSVB_GUARD_CONFIG": str(cfg)}))

    def test_other_tools_pass(self):
        self.assertIsNone(run({"tool_name": "Read", "tool_input": {"file_path": "/etc/hosts"}}))


if __name__ == "__main__":
    unittest.main()
