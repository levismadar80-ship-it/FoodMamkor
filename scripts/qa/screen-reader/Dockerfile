# Orca, the screen reader of Linux, with a virtual screen and the libraries
# Chromium needs. The browser itself is mounted from Playwright by listen.sh.
FROM ubuntu:26.04
RUN apt-get update -qq && DEBIAN_FRONTEND=noninteractive apt-get install -y -qq --no-install-recommends \
    orca at-spi2-core dbus-x11 dconf-cli libglib2.0-bin speech-dispatcher speech-dispatcher-espeak-ng espeak-ng \
    xvfb openbox xdotool fonts-dejavu ca-certificates \
    libnss3 libnspr4 libatk1.0-0t64 libatk-bridge2.0-0t64 libcups2t64 libxkbcommon0 libgbm1 libasound2t64 \
    libxcomposite1 libxdamage1 libxfixes3 libxrandr2 libpango-1.0-0 libcairo2 \
    && apt-get clean
COPY inside.sh /inside.sh
CMD ["dbus-run-session", "bash", "/inside.sh"]
