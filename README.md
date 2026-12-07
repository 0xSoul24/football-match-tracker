# Football Match Tracker

Follows your team's matches live on the BUSY Bar. The score, match clock and events appear on the Bar itself, so you don't need your phone open on a second screen.

## What it shows

Team crests on both sides, the score in the middle, alternating every 2 seconds with the team codes (e.g. BAR-RMA), and the match minute with a blinking live dot underneath, or HT, ET HT, *Pens 4-2* in a shootout. Next to each crest, a red mark for red cards and a yellow mark for yellow cards, with the count when there is more than one.

When something happens, the scoreboard is interrupted, the speaker plays a sound and the status LED blinks:

- **Goal:** GOAL! flashes in the scoring team's colour, the scorer scrolls by, with *(pen)* or *(OG)*, then the new score. A short fanfare, and the LED in the team's colour.
- **Red card:** a blinking red card and the player's name, a short-long whistle and a red LED.
- **Yellow card:** a shorter blinking yellow card and the name, one whistle blast and a yellow LED.
- **Substitution:** green and red arrows and *Liaigre for Baquerizo 45'* (player on, then off), a soft chime and a green LED.
- **Shootout penalty scored:** a P in the team's colour, the taker, then the shootout score.
- **Match phase:** kick-off, half-time, extra time, penalties, full time, and delays, suspensions or postponements, with the score. A whistle and a white LED.

Live matches come first, rotating when several are on; if none, the next kick-offs, then recent results.

## Controls

- **Wheel:** browse AUTO and each followed match; 3 seconds after the last turn, rotation carries on from the match on screen.
- **OK:** pick the match shown. A picked match stays on screen and is the only one that alerts. Pick AUTO to go back to rotating and to alerts from every match.
- **BACK:** skips the alerts playing, then leaves browsing, then quits.

## Settings

- **Teams:** only show matches with these teams, e.g. *ARS, Real Madrid, Czechia*. Empty shows every match.
- **Leagues:** up to six ESPN league codes, e.g. eng.1, esp.1, ita.1, ger.1, fra.1, uefa.champions, uefa.nations, fifa.world. Default eng.1.
- **Past days:** also show results from the last 0 to 7 days.
- **Matches to rotate** and **Seconds per match:** what rotates when nothing is live.
- **Refresh:** every 30 s by default while a match is live or about to start; else every 5 minutes.
- **Yellow card alerts:** off leaves just the mark on the scoreboard.
- **Match phase alerts:** on or off.
- **Substitutions:** on, off, or auto (on when Teams is set, since subs cost extra requests).
- **Sound:** play a sound with each alert.
- **Alerts only:** the screen stays dark and lights up only for alerts.
- **Demo:** two simulated matches, a match minute per second.
- **Date:** show one day instead of today, as YYYYMMDD.
- **Replay:** play back a finished match, chosen with Date, Teams and Leagues, extra time and shootout included.
- **Priority:** 1 to 100, default 50. A BUSY session runs at 90, so the scores give way to it and come back after.

## Good to know

- Needs Wi-Fi. While the Bar is connecting or offline, the app says so and checks again as soon as it is back.
- Scores, events and crests come from ESPN's unofficial, undocumented API, which ESPN can change or withdraw at any time. Subs come from the team rosters, a moment after other events.
- This app is not affiliated with or endorsed by ESPN. The data, team names and crests belong to ESPN and their owners; use the app for personal, non-commercial purposes and within [ESPN's Terms of Use](https://disneytermsofuse.com/english/).
- Leagues are capped at 10 matches a day, and there is no "all leagues" option: the Bar has too little memory.

## Source

[Source code](https://github.com/0xSoul24/football-match-tracker), [development notes](https://github.com/0xSoul24/football-match-tracker/blob/master/DEVELOPMENT.md) and the [MIT license](https://github.com/0xSoul24/football-match-tracker/blob/master/LICENSE).
