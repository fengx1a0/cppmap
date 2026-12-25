# AisleMap · 逛展地图

Mobile positioning, walking estimates and local-first wish lists for exhibition maps. The original application **小多web** was created by **多不会 (duobuhui)**. This unofficial adaptation is maintained by fengx1a0.

[CP33 map](https://111.229.150.20/cpmap/) · [iPhone field test](https://111.229.150.20/cpmap/check/) · [中文](README.md)

This release contains the independently developed modules, the same standalone field test used on the site, a synthetic corridor and a small sample catalog. The original interface, CP33 catalog and routing implementation remain outside this distribution. The sample catalog cannot exchange wish codes with the live edition.

## Quick start

Use Node.js 22.2 or later and Python 3.10 or later with SQLite. The core tests use standard libraries.

```sh
git clone https://github.com/fengx1a0/cppmap.git
cd cppmap
npm test
npm run test:position
npm run test:venue
npm start
```

Open [the local field test](http://127.0.0.1:8787/) on your computer. To test a phone, serve the single file built by `npm run build` at `dist/check/index.html` over HTTPS. In Safari, try three walks of a measured 20 m segment. For a stationary test, collect 30–60 seconds of readings. Copy the summary to a Mac and run `pbpaste | node tools/compare-field.cjs`. Measurements stay on the device. A small spread does not establish absolute accuracy.

For automated mobile browser checks, install Chrome, run `npm ci`, then `npx playwright-core install webkit firefox` and `npm run test:field`. Test inputs are synthetic. Real iOS and Android permissions, radio conditions and indoor accuracy require field measurements.

## Integration

- [Location manager](location.js) requests foreground position updates only after user action. It attempts a fresh reading after roughly three seconds without a suitable update. Browser scheduling and sensor availability can delay fixes.
- [Tracking](tracker.js) and [motion](motion.js) use a known start, observed steps and optional heading. See the [route adapter](docs/adapter.md). Verify the floor, gate and final booth against signs.
- [Wish lists](docs/wishes.md) work locally. The [backup API](server/README.md) uses a random device ID and a separate secret. A changed identity suspends automatic merging. No location trace enters a wish backup.

See the [MIT license](LICENSE), [attribution and third-party data terms](NOTICE.md), [contributing guide](CONTRIBUTING.md) and [security guidance](SECURITY.md). OpenStreetMap data excerpts are © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), licensed under ODbL 1.0.
