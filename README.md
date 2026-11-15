# Football Match Tracker

Follows your team's matches live on the BUSY Bar. The score, match clock and events appear on the Bar itself, so you don't need your phone open on a second screen.

A JavaScript app for the BUSY Bar, generated from the BUSY JS app template. It is a port of the `football.py` desktop script to run on the Bar itself, with no computer in between.

## What it shows

Team crests on both sides, the score in the middle (alternating every 2 seconds with the team codes, e.g. `BAR-RMA`), and the match minute with a blinking live dot underneath. Next to each crest, a red mark for red cards and a yellow mark below it for yellow cards, with the count beside the mark when there is more than one; a player sent off for a second yellow counts only as a red.

When something happens, the scoreboard is interrupted, the speaker plays a sound and the status LED blinks:

| Event | Screen | Sound | LED |
| --- | --- | --- | --- |
| Goal | GOAL! flashes in the scoring team's colour, the scorer scrolls by, then the scoreboard for 4 s: the team codes, then the new score | short fanfare | team colour |
| Red card | blinking red card and the player's name | whistle, short-long | red |
| Yellow card | shorter blinking yellow card and the name | one whistle blast | yellow |
| Substitution | green and red arrows and `Liaigre for Baquerizo 45'` (player on, then player off) | soft chime | green |

In AUTO, alerts from every followed match play in the order they happened, each starting with the match (`NOR-DEN  DEN  R. Kristensen 38'`). With a match picked with the wheel, only that match's alerts play, starting with just the team (`DEN  R. Kristensen 38'`); what happens in the others meanwhile is not played later. One team's subs within a minute of each other share one alert (`Ibanez for Suarez, Manas for Rebbach 55'`); new subs wait one refresh in case ESPN lists the rest of that change a moment later.

Live matches come first, rotating when several are on. If nothing is live, the next kick-offs, then the most recent results; results from earlier days show their date, e.g. `FT 20/9`.

**Controls.** Turn the wheel to browse `AUTO` and each followed match (its position, e.g. `2/3`, shows where the minute usually is) and press OK to pick it. A picked match stays on screen, even in alerts-only mode, and is the only one that alerts; `AUTO` goes back to rotating and to alerts from every match. While the wheel is turning nothing rotates; 3 seconds after the last turn without a pick, browsing gives up and `AUTO` carries on from the match on screen. BACK skips the alerts playing, then leaves browsing, then quits.

Data comes from ESPN's public APIs: the scoreboard (`site.api.espn.com`) for scores, goals and cards, match rosters and athletes (`sports.core.api.espn.com`) for subs; team logos come from ESPN's image resizer at 16×16.

### Settings

| Setting | Default | |
| --- | --- | --- |
| Teams | empty | comma-separated abbreviations or parts of ESPN's names, e.g. `ARS, Real Madrid, Czechia`; empty shows every match |
| Leagues | `eng.1` | up to six ESPN slugs: `eng.1`, `esp.1`, `ita.1`, `ger.1`, `fra.1`, `uefa.champions`, `uefa.nations`, `fifa.world`, … |
| Past days | 0 | also show results from the last N days (0–7) |
| Matches to rotate | 3 | upcoming or finished matches to rotate through (1–5) |
| Seconds per match | 8 | rotation time when several matches are shown |
| Refresh | 30 s | for leagues with a match live or kicking off within 15 minutes; the others every 5 minutes |
| Yellow card alerts | on | off leaves just the mark on the scoreboard |
| Substitutions | `auto` | `on`, `off`, or `auto`: on when Teams is set, since each match on costs two extra ESPN requests per refresh |
| Sound | on | play a sound with each alert |
| Alerts only | off | the screen stays black and lights up only for alerts |
| Demo | off | two simulated matches, one match minute per second; the second kicks off 20 s after the first, the first has a goal at 4', a yellow at 9', a red at 17', another yellow at 31' and a sub at 60' |
| Date | empty | show one day instead of today, as `YYYYMMDD` |
| Replay | off | play back the first finished match found, with Date, Teams and Leagues to choose it: two ticks before kick-off, then 10 match minutes a second, with shorter alerts |
| Priority | 50 | draw priority, 1–100. Built-in apps run at 10 and a BUSY session at 90, so by default the scores give way to a session and come back after it |

### Differences from football.py

The screen, alerts, sounds, wheel, demo and replay work as in `football.py`. The Bar's firmware shapes a few choices, and a few are deliberate:

- **A picked match silences the others' alerts.** `football.py` keeps alerting for every match.

- **No `all` league.** The worldwide scoreboard is about 700 KiB of JSON, more than the app heap can hold. Pick the leagues instead. Each scoreboard is read whole with `text()` and walked one match at a time (`src/scan.ts`), so only one match's objects exist at once.
- **At most 10 matches per league and day.** While a response is read, its body and its text are both in the heap, and running out of heap restarts the whole Bar. ESPN has no paging, so each request asks for `limit=10` (about 145 KiB at most). The heap is 384 KiB: on the Bar, a 100 KiB matchday overflowed 128 and 192 KiB.
- **Subs come from rosters.** ESPN's per-match summary is about 400 KiB, so `src/subs.ts` reads each team's roster (16 KiB) and looks the names up (5 KiB per player). Only subs made while the app watches a match are looked up; a replay looks up all of them when it starts, which takes a few seconds per sub.
- **Crests are XPM bitmaps.** Logos arrive at runtime, and apps cannot upload assets, so they are fetched at 16×16, decoded on the Bar (`src/png.ts`, from vane-busybar) and sent inline. Decoding takes about 1.2 s per crest on the Bar, so decoded crests are cached in `localStorage`; a striped shield in the team's colours stands in until a logo arrives.
- **Sounds are packaged.** The same notes as `football.py`, generated once by `npm run sounds` (`tools/sounds.mjs`) into `src/sounds/`. If playing fails once, sound turns itself off.
- **No body readers.** The firmware reboots the Bar when an app is quit while a reader's `read()` is pending, so responses are read with `text()` / `arrayBuffer()`.
- **Kick-offs on other days show the day**, e.g. `Sat 15:00` or `12/11 20:45`, since ESPN's scoreboard can list the next matchday.
- **BACK quits**, in place of Ctrl+C.
- **Failed requests back off** instead of retrying at once: from 5 s until the first scoreboard arrives (the network may still be coming up), from the refresh interval after, up to 10 minutes. While the Bar is joining Wi-Fi (`Connecting...`) or has none (`No Wi-Fi`), only its Wi-Fi status is read, every 5 or 30 s, and ESPN is asked again as soon as it connects; and there is no terminal log. `--host` and `--token` have no equivalent: the app runs on the Bar.

## Getting started

```sh
npm install
npm run build         # build the app into dist/app.0xsoul.match-tracker.tgz
npm run app:install   # install it on the BUSY Bar connected over USB
npm run app:run       # launch the installed app
```

The app's id is `app.0xsoul.match-tracker`, set in `src/appmeta/manifest.json`. An id is `<namespace>.<app>`, at most 32 characters, made of Latin letters, digits, underscores, dashes, and dots, and not starting with a dot. If yours still says `app.example`, change it to your own namespace before publishing.

## Layout

`src/` is the app — everything in it is yours to edit.

The entry point is `src/main.ts` (or `src/main.js`). The name is fixed: the build turns it into `scripts/main.js`, the file the BUSY Bar starts. Any imported modules are emitted as separate files alongside it in `scripts/`, unless `npm run build -- --bundle` inlines them.

`src/main.ts` is run from top to bottom, not imported: it starts the app by calling `main()` at the end and must not export anything. Imported modules can use standard exports.

```
my-app/
├── src/                          the app
│   ├── main.ts                   the entry point: function main(), called at the end
│   ├── appmeta/
│   │   ├── manifest.json         id, name, version, api_version
│   │   ├── settings.json         the settings screen — optional
│   │   ├── icon_front_8x8.png    front icon, 8×8 color — optional
│   │   └── icon_back_11x11.png   back icon, 11×11 grayscale — optional
│   ├── images/
│   ├── animations/
│   └── sounds/
├── shared/                       app-level helpers, imported as @shared/*
```

Both icons are optional; without them a default is used.

## Resources

Anything in `src/` that isn't a source file is copied into the package, sorted by what the BUSY Bar can read:

| Extension | Destination |
| --- | --- |
| `.png` `.image` | `images/` |
| `.anim` | `animations/` |
| `.snd` | `sounds/` |
| anything else | `resources/` |

A file in `src/images`, `src/animations` or `src/sounds` keeps its folder as long as the BUSY Bar reads its format.

`images/`, `animations/` and `sounds/` hold only those formats. An image, animation or sound in another format — `.jpg`, `.gif`, `.svg`, `.wav`, `.mp3` and the like — goes to `resources/`, and the build warns that the device cannot read it.

Everything the app draws goes through the layout helpers in `@busy-app/busy-lib`: build a tree out of `row` / `column` / `stack`, hand it to `render()`, and send the result with `device.DisplayDraw()`. The screen is 72×16 pixels.

## Input

`listen("input", handler)` delivers the device keys: `ok`, `start` and `back` with a `press` / `release` / `short` / `long` / `repeat` action, and `encoder` with a `delta` of `1` or `-1`. It returns an unbind function.

Use `short` as the default action for a button press: it fires once, after a normal press and release. `press` fires immediately on key down and is followed by `short`, so handling `press` as a tap can react twice. Use `long` and `repeat` for hold gestures.

## Commands

| Command | Description |
| --- | --- |
| `npm run build` | empties `dist/` and builds the package into `dist/app.0xsoul.match-tracker.tgz` |
| `npm run build -- --emit dir` | leaves the `app.0xsoul.match-tracker/` folder instead of the `.tgz` |
| `npm run build -- --emit both` | leaves the folder and the `.tgz` |
| `npm run build -- --out <path>` | builds into `<path>` instead, replacing only this app's package there |
| `npm run build -- --tgz-name <name>` | names the `.tgz`, e.g. `"{id}-{version}.tgz"` |
| `npm run build -- --no-minify` | readable output, for debugging |
| `npm run build -- --bundle` | inlines every module into one `main.js` |
| `npm run build -- --addr <host>` | sets the BUSY Bar address the app connects to, `localhost` by default |
| `npm run typecheck` | type-checks the app |
| `npm run app:install` | installs `dist/app.0xsoul.match-tracker.tgz` on the BUSY Bar; build it first with `npm run build` |
| `npm run app:uninstall` | removes the app from the BUSY Bar, keeping its settings |
| `npm run app:run` | launches the installed app |
| `npm run app:stop` | quits the running app |

The four `app:` commands talk to the BUSY Bar connected over USB. For a device connected over Wi-Fi, pass `--addr <host>` with its network IP address or hostname, and `--password <password>` if password protection is enabled:

```sh
npm run app:install -- --addr <host>
npm run app:install -- --addr <host> --password <password>
```

## Build output

The package folder is named after the app id:

```
dist/
└── app.0xsoul.match-tracker/
    ├── appmeta/manifest.json
    ├── scripts/main.js
    └── images/ animations/ sounds/ resources/
```

By default the build packs that folder into `dist/app.0xsoul.match-tracker.tgz`, with the folder itself at the root of the archive, and removes the folder; `--emit dir` keeps only the folder, `--emit both` keeps both. `--tgz-name` gives the archive another name; `{id}` and `{version}` in it are replaced with the manifest values.

## Releasing

Pushing a git tag matching the manifest `version` (e.g. `0.1.0`) builds the app and attaches `app.0xsoul.match-tracker-<version>.tgz` to a GitHub release. The release notes open with the app's name, id, version and API version. The release fails when the tag differs from the manifest `version`.

## Manifest

`src/appmeta/manifest.json` carries the app's identity and a couple of knobs (see the [apps documentation](https://github.com/busy-app/busybar-firmware/blob/dev/documentation/JavaScript%20Applications.dox.md)):

| Field | Description |
| --- | --- |
| `format_version` | manifest format, `1` — required |
| `id` | up to 32 characters — required |
| `name` | display name — required |
| `version` | semver, e.g. `1.0.0` — required |
| `api_version` | minimum BUSY Bar HTTP API version the app needs, e.g. `27.12.0` — required |
| `description`, `author` | free form, default `""` |
| `heap_size_kib` | memory for the app heap, 1–512, default 128 |
| `debug` | when true, shown only in developer mode, default false |

Raise `heap_size_kib` if the app runs out of memory.

## Node version

The app builds on Node 24 — the version in `.nvmrc` and the range `engines` allows. Node 26 breaks the build and is excluded. With `fnm` or `nvm` installed, `fnm use` / `nvm use` picks the right one up from `.nvmrc`.

## Settings

To give the app a settings screen, add `src/appmeta/settings.json` describing the fields, then read the stored values:

```ts
import { loadValues } from "@shared/settings";

const values = await loadValues();
```

`loadValues()` returns `null` when nothing is stored yet — use the defaults.
