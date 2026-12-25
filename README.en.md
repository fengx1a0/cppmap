# AisleMap · 逛展地图

[**Open the map**](https://111.229.150.20/cpmap/) · [中文](README.md) · [Run locally](#run-locally) · [MIT](LICENSE)

An unofficial mobile map for COMICUP 33 at the National Exhibition and Convention Center in Shanghai. Explore **8 ground-floor halls and 11,586 mapped locations** in your browser, from the metro exit to the aisle in front of your booth.

<p align="center">
  <a href="docs/screenshots/overview.png"><img width="32%" src="docs/screenshots/overview.png" alt="All eight CP33 halls around the central plaza"></a>
  <a href="docs/screenshots/booth.png"><img width="32%" src="docs/screenshots/booth.png" alt="Booth 贰T69 in Hall 2.1, its themed section and neighboring booths"></a>
  <a href="docs/screenshots/navigation.png"><img width="32%" src="docs/screenshots/navigation.png" alt="Simulated navigation to 贰T69 with 23 m remaining and a left turn in 9 m"></a>
</p>
<p align="center"><sub>Overview · Booth · Navigation (simulated location)</sub></p>

## A walk from Hall 7.1 to booth 贰T69

Search for `2T69`, open **贰T69**, and tap **去这里** (Directions). The route starts at your current location by default. To plan ahead, choose **常服普票入口** (general admission) as the starting point.

AisleMap models walkable space on a **half-meter grid**. Routes lead to the aisle in front of a booth, weaving around columns, partitions and queue barriers. The planner accounts for one-way access at Hall 7.1 and the change in pedestrian flow on the west walkway at 3 pm.

From Hall 7.1, leave through Gate 01 and follow the commercial arcade to the northeast passage. Your route preference determines which gate you take into Hall 2.1.

| Preference | Hall 2.1 entrance | Approx. walk |
| --- | --- | ---: |
| Default | Gate 03 | 375 m |
| Wider aisles | Gate 01 | 383 m |
| Main gates | Gate 01 | 373 m |

The arrow follows your progress, and the route card counts down to the next turn. If location updates stop, the phone can estimate short stretches from steps and heading until a reliable fix returns. Indoor accuracy varies. Use the circle to gauge uncertainty and check the last few meters against booth numbers and gate signs.

## At the convention

- **Choose your ticket type** to see how to get from a metro exit or drop-off point to your entrance. Six admission categories are available.
- **Find stamp stops by hall** with a search like `二馆集章`. That gives you the 35 stops in Hall 2.1 out of 171 marked booths. You can also search by street, exhibitor or amenity.
- **Share a wish list** by sending a text code to a friend. They can paste it to import your picks and optional notes. Each of you can filter by hall and check off visits independently.
- **Load the map before arriving** to use search, entrance guides, routes and wish lists offline. Once the HTTPS page shows **本版已缓存**, you can also reopen it offline while the browser retains its cache.

<details>
<summary>See the entrance guide, cross-hall route and wish list</summary>

<p align="center">
  <a href="docs/screenshots/access.png"><img width="32%" src="docs/screenshots/access.png" alt="Directions from Metro Line 2 Exit 5 to the general admission entrance in Hall 7.1"></a>
  <a href="docs/screenshots/route.png"><img width="32%" src="docs/screenshots/route.png" alt="The 375 m walk from general admission to 贰T69, with gate directions"></a>
  <a href="docs/screenshots/wishlist.png"><img width="32%" src="docs/screenshots/wishlist.png" alt="A sample wish list with hall filters, notes, sharing controls and one of four stops visited"></a>
</p>

</details>

Location and motion data stay on the phone. Wish lists are stored in the current browser with optional [cloud backup](server/README.md). Copy a sharing code before switching browsers, devices or site addresses.

## Run locally

Use Python 3.10+ with SQLite, Node.js 22.2+ and npm.

```sh
git clone https://github.com/fengx1a0/cppmap.git
cd cppmap
npm start
```

Open the [local map](http://127.0.0.1:8787/cpmap/) or [location check](http://127.0.0.1:8787/cpmap/check/). Run `npm run test:position` to replay [19 positioning scenarios](docs/position-replay.md), including walks between halls, missed turns and signal loss.

[Development and testing](CONTRIBUTING.md) · [Deployment](deploy/README.md) · [Phone navigation](docs/navigation.md) · [Changelog](CHANGELOG.md)

## Credits and license

**多不会 (duobuhui)** created the original application, **小多web**. AisleMap is adapted and maintained by fengx1a0. Project code is available under the [MIT License](LICENSE). Fan booth numbers are inferred from the floor plan. Follow on-site signs and staff directions. See [data sources and attribution](NOTICE.md) and [security guidance](SECURITY.md).
