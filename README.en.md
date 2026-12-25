# AisleMap · 逛展地图

The original application **小多web** was created by **多不会 (duobuhui)**. AisleMap is maintained by fengx1a0. This unofficial mobile map covers the ground floor of the National Exhibition and Convention Center in Shanghai for COMICUP 33.

[Live map](https://111.229.150.20/cpmap/) · [iPhone field test](https://111.229.150.20/cpmap/check/) · [中文](README.md) · [MIT license](LICENSE)

The repository contains the full CP33 application, including eight halls, 11,586 fixed points, the walking network, entrance guides, offline cache, wish lists, the SQLite backup service, tests and deployment scripts. See [v1.5.1 build verification](docs/releases/v1.5.1.md).

## Run locally

Use Python 3.10 or later with SQLite. The npm commands require Node.js 22.2 or later.

```sh
git clone https://github.com/fengx1a0/cppmap.git
cd cppmap
npm start
```

Open the [map](http://127.0.0.1:8787/cpmap/) or [field test](http://127.0.0.1:8787/cpmap/check/). The preview listens on loopback. Press Ctrl+C to stop it and clean up the temporary backup database. Local browser storage persists. You can also use Python alone and select a different port.

```sh
python3 tools/build.py
python3 -B tests/serve.py --preview --port 8787
```

For production, serve the map over HTTPS and keep the database outside the web root. The [deployment guide](deploy/README.md) covers Ubuntu, Nginx, systemd, certificates, renewal, rollback and the [backup API](server/README.md). Credentials and live user records are not distributed.

## Using the map

- Select a destination from search, the map or your wish list. The start defaults to your current location. A suitable fix starts route planning automatically. A ticket entrance or a manually chosen start takes precedence for that plan. If no fix is available, the destination stays selected while you retry or choose a landmark.
- Open the map before reaching the venue. Its current tab can work offline after loading. The HTTPS version also supports offline reopening once the map reports a complete cache and the browser retains it.
- A filled arrow shows travel direction or phone orientation, depending on the available sensors. An outlined arrow points along the route. A dot means no usable direction is available. Amber indicates an estimate or a position that needs checking. In map mode, tap 看朝向 after locating to enable the compass without counting steps.
- During navigation, a colored label shows positioning quality. The circle indicates the estimated radius in meters. Tap 强制校准 next to the remaining distance to request a fresh position. 校准成功 means a new usable fix was accepted. 校准失败 means none was available. This action leaves the planned destination in place.
- Starting navigation enables route tracking and step detection. Planning requests a temporary fix for up to eight seconds. The browser provides foreground location fixes. After roughly three seconds without a suitable fix, the app tries to obtain a fresh reading. When signal drops, a known position and detected steps can support a labeled estimate. When both position and direction are uncertain after a stop, the app keeps the last position and counts steps without advancing the marker. Keep walking as usual. Tracking resumes automatically when supported by the sensors. A single turn does not trigger a warning. Verify gates and booth numbers against signs. A phone cannot reliably distinguish adjacent booths or floors.
- Wish lists work locally. Device backup is optional. A changed or missing identity pauses automatic merging. Changing host, protocol or browser creates a separate storage context. Use a CP33 sharing code to copy selected places and optional notes. Visit status and credentials stay behind.

## Build and verify

`npm run build` produces `dist/index.html`, `dist/sw.js` and `dist/check/index.html`. Browser tests use Google Chrome installed locally and the Playwright WebKit and Firefox engines. These tests use phone viewports and synthetic inputs. Field accuracy requires measurements on site.

```sh
npm ci
npx playwright-core install webkit firefox
npm test
npm run test:routes
npm run test:mobile
npm run test:navigation
npm run test:origin
npm run test:arrow
npm run test:calibration
npm run test:turns
npm run test:walls
npm run test:offline-navigation
npm run test:heading
npm run test:system
CPMAP_ENGINES=webkit,chromium,firefox npm run test:wishes
npm run test:field
```

Run `node tools/replay-position.cjs` to reproduce 19 synthetic scenarios. Run `node tools/replay-heading.cjs` to compare [heading sources and interference](docs/heading.md). For physical measurements, use the [field test](docs/field-test.md) and pipe the summary to `node tools/compare-field.cjs`. See the [positioning plan](docs/positioning-plan.md) for limits and suggested on-site checks.

All project code is released under the [MIT License](LICENSE). See [attribution](NOTICE.md), [contributing](CONTRIBUTING.md) and [security guidance](SECURITY.md). OpenStreetMap data excerpts are © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), licensed under ODbL 1.0.
