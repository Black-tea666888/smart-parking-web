<h1 align="center">Smart Parking Spot Detection</h1>

<p align="center">
  Real-time parking availability from light + weight sensors, shown on three web front ends.
</p>

<p align="center">
  <a href="https://smart-parking-8df51.web.app/user/"><img alt="User site" src="https://img.shields.io/badge/User_site-live-F5B700?style=for-the-badge"></a>
  <a href="https://smart-parking-8df51.web.app/"><img alt="Admin site" src="https://img.shields.io/badge/Admin_site-live-0F172A?style=for-the-badge"></a>
  <a href="https://smart-parking-8df51.web.app/owner/"><img alt="Owner page" src="https://img.shields.io/badge/Owner_page-live-334155?style=for-the-badge"></a>
</p>

<p align="center">
  <a href="https://github.com/Black-tea666888/smart-parking-web/actions/workflows/deploy.yml"><img alt="Deploy" src="https://github.com/Black-tea666888/smart-parking-web/actions/workflows/deploy.yml/badge.svg"></a>
  <img alt="Firebase" src="https://img.shields.io/badge/Firebase-Hosting%20%7C%20RTDB%20%7C%20Auth-FFCA28?logo=firebase&logoColor=black">
  <img alt="Gemini" src="https://img.shields.io/badge/AI-Gemini-4285F4?logo=googlegemini&logoColor=white">
  <img alt="No build step" src="https://img.shields.io/badge/build-none-22C55E">
  <img alt="Languages" src="https://img.shields.io/badge/UI-中文%20%2F%20EN-8B5CF6">
</p>

<p align="center"><img src="docs/hero.jpg" alt="User, admin and owner pages" width="100%"></p>

## Overview

Each parking spot has a **light sensor** and a **weight sensor**. Using both cuts false readings from shadows, people or objects left in the spot.
Two ESP32 boards (indoor and outdoor) push spot status to **Firebase Realtime Database**, and every page updates within about a second.

| | Page | Who it's for | Sign-in |
|---|---|---|---|
| [`/user/`](https://smart-parking-8df51.web.app/user/) | **User site** | Drivers looking for a spot | None |
| [`/`](https://smart-parking-8df51.web.app/) | **Admin site** | Parking lot staff | Verified email + owner approval |
| [`/owner/`](https://smart-parking-8df51.web.app/owner/) | **Owner page** | The lot owner | Owner account |

---

## User site · `/user/`

<table>
<tr>
<td width="70%"><img src="docs/user.gif" alt="User site on desktop"></td>
<td width="30%"><img src="docs/user-phone.gif" alt="User site on phone"></td>
</tr>
</table>

<p align="center"><img src="docs/lot3d.gif" width="620" alt="3D lot: cars drive in and out, then a guided drive to spot I2"></p>

- **One main card at a time**: take me to the best spot, walk-through directions while driving, my car once parked, or a notification when the lot is full. Everything fits the first phone screen
- **Nothing in the way**: the toolbar tucks behind a labelled tab as you scroll or drive, the roof lifts off the back row, and the spot list folds. A help panel says where each one went
- **Live 3D lot** (WebGL): cars drive in and out as the sensors change, the load plate sinks under the car, and drag or pinch turns the view. Free, in-use, held and maintenance spots differ in shape as well as color. Weak devices and reduced-data mode get a lighter view, and there is a flat view in the settings
- **Status bar with one segment per spot**, so you can see where the free ones are at a glance
- **Suggested spot**: one tap picks the best free spot, plays the drive there from the driver's seat, then shows the route
- **Navigation**: open the lot in Google Maps or Apple Maps
- **10-minute hold**: reserve a spot while you drive in, with a reminder 2 minutes before it ends
- **Find my car**: remember where you parked
- **Ask AI**: plain-language questions such as "which spots are free outdoors?", with voice input and spoken answers
- **Works offline**: shows the last data received, still finds your car, and reconnects by itself
- **Installable PWA** with offline shell, large-text mode and a QR code for sharing

## Admin site · `/`

<table>
<tr>
<td width="70%"><img src="docs/admin.gif" alt="Admin site on desktop"></td>
<td width="30%"><img src="docs/admin-phone.gif" alt="Admin site on phone"></td>
</tr>
</table>

- **Overview dashboard**: free spots, indoor / outdoor split and current occupancy
- **Usage trend** for 24 hours, 3 days or 7 days, with a busy-hour threshold line
- **Live spot cards**: free spots glow; tap one to mark it taken or free, or put it under maintenance
- **Time in spot**: how long each spot has been taken or free, with stays over 12 hours marked
- **Weight reading** on each card once the ESP32 uploads `sensors/<spot>`, marked when it disagrees with the spot status
- **Event log** with search, filters and CSV export
- **3D floor plan** shared with the user site: tap a spot to change it, with a flat view one tap away
- **AI summary and AI daily report** generated from the live data
- Access only after **email verification** and **approval by the owner**

## Owner page · `/owner/`

<table>
<tr>
<td width="70%"><img src="docs/owner.gif" alt="Owner page on desktop"></td>
<td width="30%"><img src="docs/owner-phone.gif" alt="Owner page on phone"></td>
</tr>
</table>

- **Grant access by email**: manager, custom or co-owner roles
- **Custom permissions**: view only, switch spots, set maintenance, export CSV, clear the log
- **Expiry date** for each grant, after which access ends automatically
- **Revoke** any grant instantly; the person is signed out of the admin site

> The recordings use demo data and placeholder accounts. `node tests/record.js` makes them again from the current pages.

---

## Architecture

```mermaid
flowchart LR
  subgraph Sensors["Each parking spot"]
    L[Light sensor]
    W[Weight sensor]
  end
  L --> E1[ESP32 · indoor]
  W --> E1
  L --> E2[ESP32 · outdoor]
  W --> E2
  E1 --> DB[(Firebase<br>Realtime Database)]
  E2 --> DB
  DB <--> U[User site<br>/user/]
  DB <--> A[Admin site<br>/]
  DB <--> O[Owner page<br>/owner/]
  DB <--> APP[Android app]
  AUTH[Firebase Auth<br>+ App Check] -.-> A
  AUTH -.-> O
  AI[Gemini<br>Firebase AI Logic] -.-> U
  AI -.-> A
```

## Language switch

Every page has a **中文 / EN** button at the top (`i18n.js`).
The choice is saved per browser, and the AI assistant, voice input and spoken answers follow the selected language.

## Tech stack

| Layer | Used |
|---|---|
| Front end | Plain HTML, CSS and JavaScript, no framework, no build step |
| Data | Firebase Realtime Database (live listeners) |
| Accounts | Firebase Authentication, email verification, App Check |
| 3D | three.js (WebGL 2) |
| AI | Gemini through Firebase AI Logic, with shared response cache |
| Hosting | Firebase Hosting, auto-deployed by GitHub Actions |
| Hardware | ESP32, light sensors, load cells |

## Repository layout

```
.
├── index.html          Admin site
├── user/               User site (PWA: manifest, service worker, icons, QR code)
├── owner/              Owner page
├── i18n.js             中文 / EN switch shared by all pages
├── sw.js               Removes the old user-page service worker
├── tests/              Browser tests with a fake Firebase (not deployed)
├── docs/               Screenshots and recordings for this README
├── firebase.json       Hosting config
└── .github/workflows/  Auto deploy
```

## 3D lot

`user/lot3d.js` draws the scene. It loads after the page is usable and stops drawing when nothing changes. `user/three.min.js` is [three.js](https://threejs.org) 0.180 (MIT), cut down to the parts used. To rebuild it: `npm i three@0.180 esbuild`, then
`npx esbuild tests/three/entry.js --bundle --minify --format=esm --legal-comments=inline --target=es2020 --outfile=user/three.min.js`.

## Tests

```bash
cd tests && npm install && npx playwright install chromium && npm test
```

The tests open all three pages in Chromium with an in-memory stand-in for Firebase, so they never touch live data. They cover holds, offline start, roles, maintenance, CSV export, keyboard use, and the layout at four screen sizes in both languages.

## Deploy

```bash
firebase deploy --only hosting
```

Every push to `main` runs the tests and, if they pass, deploys through GitHub Actions (`.github/workflows/deploy.yml`) and appears under **Deployments**.
It needs the repository secret `FIREBASE_SERVICE_ACCOUNT_SMART_PARKING_8DF51` (created by `firebase init hosting:github`); without it the `deploy` job is skipped and nothing is published.

`database.rules.json` is not in this public repository because it contains the owner's email.
