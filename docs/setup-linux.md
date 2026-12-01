[← Back to README](../README.md)

# Setup: Linux VM or container

There are two options on a Linux host. A full VM under QEMU or libvirt gives the strongest boundary. A container with a virtual display is lighter and shares the host kernel.

## Option A: a QEMU or libvirt VM

Create a guest with any desktop, or a minimal guest with Xvfb and a VNC server. Leave out the sound device. Then follow steps 2 to 5 of the UTM guide: SSH key, `start-browsers.sh`, sign in once, and the tunnel. The guest steps are the same. ([UTM guide](setup-macos-utm.md))

On the host, run the tunnel under systemd as a user unit:

```sh
mkdir -p ~/.config/systemd/user
cp setup/host/osvb-tunnel.service ~/.config/systemd/user/
# edit OSVB_GUEST and OSVB_KEY in the unit, then:
systemctl --user daemon-reload
systemctl --user enable --now osvb-tunnel.service
node bin/osvb.mjs status
```

For a VM without a desktop, `virt-viewer` or any VNC client opens the display when you need to clear a challenge.

## Option B: a container with Xvfb and VNC

`setup/linux/Dockerfile` builds a Debian image with Chromium, Xvfb, a small window manager, x11vnc and socat. The browsers bind loopback inside the container. socat exposes the two DevTools ports and VNC on the container interface, and Docker publishes them on host loopback only:

```sh
docker build -f setup/linux/Dockerfile -t osvb-browser .
docker run -d --name osvb --shm-size=1g \
  -e VNC_PASSWORD=change-me \
  -p 127.0.0.1:19300:9300 -p 127.0.0.1:19301:9301 -p 127.0.0.1:5900:5900 \
  -v osvb-profiles:/home/agent/.osvb \
  osvb-browser
node bin/osvb.mjs status
```

With this option there is no SSH tunnel: the published ports are the forward. Connect a VNC client to `127.0.0.1:5900` to sign in once and to clear challenges. The named volume keeps both profiles across container restarts.

A container shares the host kernel. Use it on a machine you trust, or put it inside a VM.

---

[← UTM setup](setup-macos-utm.md) | [Back to README](../README.md)
