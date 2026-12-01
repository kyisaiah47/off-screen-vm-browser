# A headed browser in a container: Xvfb display, openbox, x11vnc for the human hand-off.
# Build from the repo root:  docker build -f setup/linux/Dockerfile -t osvb-browser .
# Publish on HOST LOOPBACK ONLY: -p 127.0.0.1:19300:9300 -p 127.0.0.1:19301:9301 -p 127.0.0.1:5900:5900
# A container shares the host kernel; a full VM is the stronger boundary.
FROM debian:bookworm-slim
RUN apt-get update \
 && apt-get install -y --no-install-recommends chromium xvfb openbox x11vnc socat curl ca-certificates fonts-liberation \
 && rm -rf /var/lib/apt/lists/*
RUN useradd -m -s /bin/sh agent
COPY setup/guest/start-browsers.sh /usr/local/bin/start-browsers.sh
COPY setup/linux/entrypoint.sh /usr/local/bin/osvb-entrypoint
RUN chmod +x /usr/local/bin/start-browsers.sh /usr/local/bin/osvb-entrypoint
USER agent
# The browsers listen on container loopback (19400/19401); socat exposes them as 9300/9301.
# Chromium's sandbox needs user namespaces; if your runtime lacks them, pass
# -e OSVB_EXTRA_FLAGS=--no-sandbox and accept the weaker isolation.
ENV DISPLAY=:99 BROWSER=chromium OSVB_PROFILES=/home/agent/.osvb \
    OSVB_SIGNED_PORT=19400 OSVB_CAPTURE_PORT=19401
VOLUME /home/agent/.osvb
EXPOSE 9300 9301 5900
ENTRYPOINT ["/usr/local/bin/osvb-entrypoint"]
