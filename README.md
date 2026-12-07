# Football Match Tracker

Follows your team's matches live on the BUSY Bar: score, clock and events, with no phone on a second screen.

## What you see

- **During a match:** a shield in each team's colours, the score alternating every 2 seconds with the team codes (e.g. BAR-RMA), and the minute with a blinking live dot, or HT, ET HT, *Pens 4-2*. Red and yellow marks by each shield, with a count past one.
- **Before kick-off:** the kick-off time, with the day if it is not today, e.g. *Sat 15:00*.
- **After the match:** the final score and FT, with the date for older days.

Live matches come first, rotating when several are on; if none, the next kick-offs, then recent results.

When something happens, an alert interrupts the scoreboard, with a sound and the LED:

- **Goal:** GOAL! in the scorer's team colour, the scorer scrolling by, with *(pen)* or *(OG)*, then the new score. A fanfare, and the LED in the team's colour.
- **Red card:** a red card and the name, a short-long whistle, a red LED.
- **Yellow card:** a yellow card and the name, one whistle, a yellow LED.
- **Substitution:** green and red arrows and *Liaigre for Baquerizo 45'* (on, then off), a chime, a green LED.
- **Shootout penalty scored:** a P in the team's colour, the taker, then the shootout score.
- **Match phase:** kick-off, half-time, extra time, penalties, full time, delays, suspensions or postponements, with the score, a whistle and a white LED.

## Controls

- **Wheel:** browse AUTO and each match; 3 seconds after the last turn, rotation carries on from the match on screen.
- **OK:** pick the match shown. It stays on screen and is the only one that alerts. Pick AUTO to rotate and alert for every match again.
- **BACK:** skips the alerts playing, then leaves browsing, then quits.

## Settings

Changes apply the next time the app starts.

- **Teams:** only matches with these teams, e.g. *ARS, Real Madrid*. Empty shows every match.
- **Leagues:** up to six ESPN league codes, e.g. eng.1, esp.1, uefa.champions, fifa.world. Default eng.1.
- **Past days:** also show results from the last 0 to 7 days.
- **Matches to rotate**, **Seconds per match:** what rotates when nothing is live.
- **Refresh:** every 30 s by default while a match is live or about to start; else every 5 minutes.
- **Yellow card alerts** and **Match phase alerts:** on or off.
- **Substitutions:** on, off, or auto (on when Teams is set).
- **Sound:** on or off.
- **Alerts only:** the screen stays dark, lit only for alerts.
- **Demo:** two simulated matches, a match minute per second.
- **Date:** one day instead of today, as YYYYMMDD.
- **Replay:** play back a finished match, chosen with Date, Teams and Leagues.
- **Priority:** 1 to 100, default 50. A BUSY session runs at 90, so scores give way to it.

## Data and privacy

- Scores and events come from ESPN's unofficial, undocumented API, with no key or account. ESPN can change or withdraw it at any time.
- Subs come from team rosters, a moment after other events.
- Leagues are capped at 10 matches a day, with no "all leagues" option: the Bar has too little memory.
- The app sends no personal data, stores nothing on the Bar and shows no club logos.
- Not affiliated with or endorsed by ESPN. The data and team names belong to ESPN and their owners; use the app for personal, non-commercial purposes within [ESPN's Terms of Use](https://disneytermsofuse.com/english/).

## Without a connection

- **Connecting...** or **No Wi-Fi:** the app waits for Wi-Fi, then asks ESPN again.
- **ESPN unavailable:** ESPN did not answer; the app retries, waiting longer each time, up to 10 minutes. Scores already loaded stay on screen.
- **No matches:** nothing for your teams and leagues on that day.

## Source

[Source code](https://github.com/0xSoul24/football-match-tracker), [development notes](https://github.com/0xSoul24/football-match-tracker/blob/master/DEVELOPMENT.md) and the [MIT license](https://github.com/0xSoul24/football-match-tracker/blob/master/LICENSE).
