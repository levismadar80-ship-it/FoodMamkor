# Native iPhone Safari QA without a device cloud

This local path uses the open-source Appium XCUITest driver. It does not
create a BrowserStack session, log in to the site, or place any order. It reuses
the native edge gesture from the existing real-device test and captures an
XCTest recording for each return, plus the before/after visual references.

## Requirements

- A Mac with Xcode and a paired, authorized iPhone. Follow
  [Appium device preparation](https://appium.github.io/appium-xcuitest-driver/latest/getting-started/device-setup/) and
  [WebDriverAgent provisioning](https://appium.github.io/appium-xcuitest-driver/latest/getting-started/provisioning-profile/).
- Set the phone's iOS/Safari settings for remote testing. Match the relevant
  iOS and system language, then use the side where that phone performs Back.
- The script requests
  [native XCTest recording](https://appium.github.io/appium-xcuitest-driver/latest/reference/execute-methods/#mobile-startxctestscreenrecording)
  at 60 fps, without enabling insecure flags; use a supported iOS 18+ device and
  current driver. A no-video, insufficient-rate or incomplete run is inconclusive.
- Use an authorized, seeded test origin without bypass tokens or credentials
  in the URL. Do not point this at production by default. A protected preview
  still needs normal authorized access on that phone.

On the Mac, use supported Node and Xcode releases, then:

```sh
npm install -g appium
appium driver install xcuitest
appium driver doctor xcuitest
appium --address 127.0.0.1 --port 4723
```

In a separate terminal:

```sh
python3 -m pip install Appium-Python-Client numpy imageio-ffmpeg
python3 scripts/ios-sim/appium_local_swipe.py \
  --base https://YOUR-AUTHORIZED-TEST-ORIGIN \
  --udid YOUR-PAIRED-IPHONE-UDID \
  --xcode-config /path/to/local-wda-signing.xcconfig \
  --edge left --cards 1 3 4 9 15 --out /tmp/mehamakor-appium
```

If your phone uses the other edge, pass `--edge right`. For a shorter
run you can select named journeys with
`--journeys home-map group-buy second-experience`; omit names (just
`--journeys`) for cards only. The script reports every attempted journey,
writes each native movie and its before/after screenshots, and exits 0 for a
completed pass, 1 for an observed regression, or 2 when the run cannot
support a conclusion. Numeric layout checks and visible-film evidence are
separate: a correct url or screenshot does not waive a visual glitch.

## Coverage boundary

Playwright WebKit, the existing iOS simulator workflow, native Safari on a
physical device, and a third-party app's embedded browser are separate
environments. For an embedded browser that cannot expose its web context,
collect a manual screen recording on the affected device and replay the same
journey. Keep screenshots and videos local or in an authorized build artifact;
do not capture personal accounts or sensitive URLs.

This is a VISTA-inspired application of visual references plus explicit
interaction checkpoints, not an installation of the
[VISTA research benchmark](https://arxiv.org/abs/2605.26144).
