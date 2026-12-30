# AisleMap · 逛展地图

[**Event guide (中文)**](docs/events.md) · [CSV template](docs/places.md) · [Floor-plan tool](docs/measure.md) · [中文](README.md) · [MIT](LICENSE)

AisleMap is a mobile map for the ground floor of the National Exhibition and Convention Center in Shanghai. The `模块分支` branch shares one venue model across events. Each event defines its open halls, tickets, entrances, exits, booth sizes, stamp stops and crowd controls. [CP33](events/cp33/) remains the default.

## Preview a different event

```sh
git clone --branch 模块分支 https://github.com/fengx1a0/cppmap.git
cd cppmap
npm start -- --event demo26
```

Open the [local preview](http://127.0.0.1:8787/cpmap/). The fictional [DEMO26](events/demo26/) uses three halls, moves VIP admission to the northwest and turns the old queue hall into a market.

<p align="center">
  <a href="docs/screenshots/module-overview.png"><img width="32%" src="docs/screenshots/module-overview.png" alt="Three open halls and five closed halls"></a>
  <a href="docs/screenshots/module-access.png"><img width="32%" src="docs/screenshots/module-access.png" alt="Admission cards and relocated VIP entrance"></a>
  <a href="docs/screenshots/module-strip.png"><img width="32%" src="docs/screenshots/module-strip.png" alt="Variable-pitch table rows and stamp locations"></a>
</p>
<p align="center"><sub>Open halls · VIP entrance · Market stalls and stamps</sub></p>

```sh
npm run event:new -- spring27 --name 'Spring Fair' --date 2027-04-30 --halls 2,3,7
npm run measure -- spring27
npm run check:event -- spring27
npm start -- --event spring27 --port 8788
```

Open `dist/measure/index.html` to measure two opposing corners and copy a CSV row. Add individual locations to `events/spring27/places.csv`, repeated tables to `layout.json`, and admission instructions to `access.json`. Validation checks references, footprint conflicts, available doors and access to the plaza. Each build carries a single event. Wish lists, cloud backups and exchange codes are scoped to that event.

## CP33 map

The [CP33 release](https://github.com/fengx1a0/cppmap/tree/v1.7.0) covers eight halls and 11,586 locations. The following pictures and figures describe that event.

<p align="center">
  <a href="docs/screenshots/overview.png"><img width="32%" src="docs/screenshots/overview.png" alt="Eight exhibition halls surrounding the central plaza"></a>
  <a href="docs/screenshots/booth.png"><img width="32%" src="docs/screenshots/booth.png" alt="Booth details with the themed area, row and neighboring booth numbers"></a>
  <a href="docs/screenshots/navigation.png"><img width="32%" src="docs/screenshots/navigation.png" alt="Direction arrow, estimated accuracy circle and turn guidance using simulated location"></a>
</p>
<p align="center"><sub>Overview · Booth details · Navigation (simulated location)</sub></p>

## Venue model and navigation

The map scales from **eight halls to individual booths**. The overview shows the halls, plazas and connecting passages. Zooming in reveals themed streets, rows and booth numbers. Fan booth numbers are inferred from the floor plan. Each booth card shows nearby numbers in the same row.

A **half-meter grid** distinguishes the space occupied by a table from the aisle in front of it. Routes account for columns, partitions, queue barriers, one-way access and time-based crowd controls. The planner can favor wider aisles, main gates or both.

Routes start at **your current location** by default. You can also choose a starting point. The phone combines location updates, steps and heading to show progress and upcoming turns. During brief signal gaps it can use steps to estimate progress along the route. A circle shows the estimated range. Indoor accuracy varies, so check gate and booth numbers against venue signs.

## Convention features

- **Entrance guides** cover six admission categories and include metro exits, drop-off points, parking and shuttle information.
- **Place search** supports abbreviated booth codes, themed streets, exhibitors and amenities. The map lists 171 booths associated with stamp collecting, which you can filter by hall.
- **Wish lists** group stops by hall and keep notes and visit progress. Friends can exchange picks and optional notes through a text code while tracking visits independently.
- **Multi-stop routes** can cover all your saved places or a selection. Choose a first stop or let the map pick one from your location when navigation starts. Previews show only the legs between stops. A short [route code](docs/navigation.md#路线码) shares the itinerary while keeping each person’s visit history separate.
- **Offline access** keeps search, entrance maps, routing and wish lists available in a loaded tab. Once the HTTPS page shows **本版已缓存**, it can also reopen offline while the browser retains its cache.

<details>
<summary>See entrance guides, wish lists and multi-stop routes</summary>

<p align="center">
  <a href="docs/screenshots/access.png"><img width="32%" src="docs/screenshots/access.png" alt="Entrance guide with admission categories and arrival options"></a>
  <a href="docs/screenshots/wishlist.png"><img width="32%" src="docs/screenshots/wishlist.png" alt="Wish list with hall filters, notes, visit progress and sharing controls"></a>
  <a href="docs/screenshots/route.png"><img width="32%" src="docs/screenshots/route.png" alt="Numbered stops across halls, walking distances between stops and estimated total time"></a>
</p>

</details>

Location and motion data stay on the phone. Wish lists are stored in the current browser with optional [cloud backup](server/README.md).

## Run locally

Use Python 3.10+ with SQLite, Node.js 22.2+ and npm.

```sh
npm start
```

[Local map](http://127.0.0.1:8787/cpmap/) · [Location check](http://127.0.0.1:8787/cpmap/check/) · [Development and testing](CONTRIBUTING.md) · [Deployment](deploy/README.md)

[Phone navigation](docs/navigation.md) · [Position simulations](docs/position-replay.md) · [Field testing](docs/field-test.md) · [Changelog](CHANGELOG.md)

## Credits and license

**多不会 (duobuhui)** created the original application, **小多web**. AisleMap is adapted and maintained by fengx1a0. Project code is available under the [MIT License](LICENSE). See [data sources and attribution](NOTICE.md) and [security guidance](SECURITY.md).
