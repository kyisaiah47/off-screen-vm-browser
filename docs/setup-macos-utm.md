[← Back to README](../README.md)

# Setup: macOS host with UTM

This guide runs the browsers in a UTM virtual machine on a Mac. The guest can be macOS or Linux. Both work the same way from the host: SSH into the guest, two browsers on guest loopback, one forward from the host.

## 1. Create the VM

- Create a macOS or Linux guest in UTM with a desktop session. 4 GB of memory and 2 cores are enough for a browser with a handful of tabs.
- Remove the sound device from the VM's settings, so nothing in the guest can reach your speakers.
- Use the default shared network. Note the guest's address, written `<guest-ip>` below, or give it a hostname such as `vm.local`.
- In a macOS guest, turn on automatic login and turn off sleep and the screen lock, so the browser always has a running desktop session:

```sh
# inside a macOS guest
sudo pmset -a sleep 0 displaysleep 0 disksleep 0
```

## 2. SSH from the host into the guest

Turn on Remote Login (macOS) or install `openssh-server` (Linux) in the guest. Then create a key on the host that is used only for this tunnel, and pin the guest's host key:

```sh
# on the host
ssh-keygen -t ed25519 -f ~/.ssh/osvb_vm -N ''
ssh-copy-id -i ~/.ssh/osvb_vm.pub agent@<guest-ip>
ssh -i ~/.ssh/osvb_vm agent@<guest-ip> true   # accept the host key once
```

## 3. Install a browser and start both instances

Install any Chromium-based browser in the guest: Chrome, Chromium, Edge, Brave or Opera Neon. Copy `setup/guest/` into the guest and run the start script from the guest's desktop session:

```sh
# inside a macOS guest
BROWSER_APP="Google Chrome" ./start-browsers.sh
# inside a Linux guest
BROWSER=google-chrome ./start-browsers.sh
```

The script starts the signed-in browser on guest port 9300 with the profile `~/.osvb/signed-in`, and the capture browser on guest port 9301 with the profile `~/.osvb/capture`. Both run with `--mute-audio` and with DevTools on guest loopback. It does nothing for a port that already answers, so it is safe to run on a timer.

To keep the browsers running, load `setup/guest/osvb-browsers.plist` as a LaunchAgent in a macOS guest, or enable `setup/guest/osvb-browsers.service` as a user unit in a Linux guest. Both run the script every 30 seconds.

## 4. Sign in once

Open the UTM window. In the signed-in browser, sign in to the sites your agents will use. Do not sign the capture browser in to anything. Take a VM snapshot afterwards.

## 5. Open the tunnel from the host

```sh
OSVB_GUEST=agent@<guest-ip> OSVB_KEY=~/.ssh/osvb_vm ./setup/host/tunnel.sh
```

To keep it up, edit the paths in `setup/host/osvb-tunnel.plist` and load it as a LaunchAgent on the host:

```sh
cp setup/host/osvb-tunnel.plist ~/Library/LaunchAgents/com.example.osvb-tunnel.plist
launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/com.example.osvb-tunnel.plist
node bin/osvb.mjs status
```

## 6. Put the window away

Minimize the UTM window or move it to another desktop. The guest keeps running. Open the window again when an agent reports a challenge or when you want to watch.

---

[← Back to README](../README.md) | [Linux setup →](setup-linux.md)
