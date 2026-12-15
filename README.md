# Milepost

> **Milestones for Jira that forecast themselves.**

Releases, launches, customer go-lives, contracts, audits and events: each milestone in Milepost is forecast from the Jira work behind it, re-forecast the moment that work moves, and drawn on a live roadmap where you can see what moves with it. Move a release in Jira and the launch milestones that follow it move too; the customer go-live that now lands late turns **At risk**, and its owner gets an alert with an update already drafted.

Codegeist 2026 · **Apps for Business Teams** · bonus tracks: Best Agents, Best app with Atlassian MCP, Best Teamwork Graph integration.

![The Milepost roadmap: milestones in team lanes, dependents connected to the release they follow, forecasts against milestone dates](docs/charts/roadmap.svg)

---

## Why

Jira users have asked for milestones for years:

- [JRACLOUD-91595 "Milestones for Basic Roadmaps"](https://jira.atlassian.com/browse/JRACLOUD-91595): 2,423 votes, open since March 2019.
- [JRACLOUD-89585 "Milestones for Advanced Roadmaps"](https://jira.atlassian.com/browse/JRACLOUD-89585): 850 votes, open since October 2014.

Both are still "Under consideration" (checked 30 Nov 2026). A milestone marker on a roadmap would only be half the answer: the date that matters is the one the work says, and the question is always *what else moves when it does?* Milepost answers both.

## What it does

| | Where | How |
|---|---|---|
| **Forecast** | Every milestone | Its forecast comes from the linked Jira work: due date → fix version release date → sprint end; for an epic, the latest open child. On track, At risk, Missed, Hit or No forecast, with a sentence saying why. |
| **Follow** | Dependent milestones | "Support ready, 5 working days before Release 4.2." A dependent follows its parent's date with an offset in working days. `not_before` covers announcements that must not go out before the work ships. |
| **Sync releases** | Jira versions | Track a Jira release and its milestone takes the release date and the work in the release. Change, release, unrelease or delete the version in Jira and Milepost follows. |
| **Ripple** | Triggers | A change to a due date, fix version, sprint, status or parent re-forecasts every milestone on that work, then the milestones that follow them (up to three levels), within seconds. A daily sweep catches dates that pass. |
| **See** | Jira › Apps › Milepost | An interactive roadmap (below), a slip chart of five weeks of forecasts, a what-if, native trend and status charts, alerts, suggestions and the full list. Refreshes itself every 30 seconds and flashes what changed. |
| **Ask why** | Detail view, Rovo | "Why did the Acme go-live move?" lists every recorded change, newest first: "−5 days of slack · Release 4.2 moved 22 Dec 2026 → 29 Dec 2026". |
| **What if** | Chart, Milestones page, Rovo | "What if we move 4.2 a week?" previews what breaks, what gains room and what doesn't change, without touching Jira. |
| **Alert** | Owner email + Alerts tab | When a milestone gets worse (or is hit), its owner gets a Jira email with the reason, the ripple, and a drafted update to the customer or stakeholders. |
| **Check first** | Issue panel, page, Rovo, MCP | "Can we promise Initech a go-live on 20 Feb?" → yes / risky / no / unknown, with reasons and a safer date. |
| **Capture** | Confluence | Highlight a sentence › **Add as milestone**, or ••• › **Scan page for milestones**: "Legal signs off the DPA update before the 4.2 launch" becomes a milestone that follows Release 4.2. Nothing is added until a person confirms it. |
| **Share** | Confluence macro | **Milepost timeline** puts the live roadmap on any page, filtered by team, type and window. It only shows milestones the viewer can see in Jira. |
| **Agent** | Rovo, MCP, Teamwork Graph | A Rovo agent with nine actions, eight of them MCP tools for Claude, Cursor or Rovo Studio; every milestone is in Teamwork Graph for Rovo Search. |

## The charts

All three are drawn by pure, unit-tested SVG generators (`src/lib/charts/`) and shown in a UI Kit `Frame`, with native UI Kit charts and an accessible list view beside them.

| Roadmap | Slip chart | What if? |
|---|---|---|
| ![Roadmap](docs/charts/roadmap-after-move.svg) | ![Slip chart](docs/charts/slip-chart.svg) | ![What if](docs/charts/what-if.svg) |
| Team lanes; each parent with its dependents beneath it, joined by connectors (red when the dependent is late). Diamond = milestone date, bar = forecast, hatched red = forecast past the date, faded diamond = where it was first set. Hover a row and its whole chain lights up; rows that changed since the last refresh flash. Group by team or type; replay the build. | Milestone trend analysis: each line is one milestone's forecast at every weekly check. Flat is stable, rising is slipping. Built from `milestone_history`, one row per milestone per day. | Pick a milestone and a date, or nudge it a week: arrows show every milestone that moves with it, coloured by whether it breaks or gains room. Nothing changes in Jira. |

PNG screenshots of the live chart frame, light and dark, are in `docs/screenshots/` for the Devpost gallery.

The same data feeds the native **Trend** tab: a UI Kit `LineChart` of days to spare week by week, a `DonutChart` of statuses and a `StackBarChart` by team, with a table under the line chart for screen readers.

## Forecast rules

Rules decide every date and status; the Rovo agent explains and drafts around them but never decides (`src/lib/engine.js`, unit-tested).

| Status | Rule |
|---|---|
| Hit | All linked work done on or before the milestone date |
| Missed | Milestone date passed with work open, or delivered late |
| At risk | Forecast after the milestone date. For `not_before`: also when the parent's forecast lands after this date (it would go out before the work) |
| No forecast | Linked work has no date to check against |
| On track | Forecast on or before the milestone date |

- **Slack** is the days between the forecast and the milestone date. Dependents' dates move in working days.
- A **release milestone** pins its work to the release date: an issue in the release with no later date of its own lands with the release.
- **History:** every re-forecast upserts one row per milestone per day (`milestone_history`): the trend chart, the slip chart and "why did it move?" read from it.
- **Alerts** fire only on status changes, and email only when things get worse or a milestone is hit.

---

## Judge test instructions

You need a Jira site (Confluence optional, Rovo for the agent steps). Times below are "within seconds" unless noted.

1. **Install** with the installation link on the Devpost page, into Jira and (optionally) Confluence on the same site.
2. **Seed the demo:** Jira › Settings › Apps › **Milepost setup** › *Seed the demo launch plan*. Enter a Jira project key (and a Confluence space key to get the plan page), then **Seed demo**. Three steps run and a table shows ten milestones, dated relative to today (D):
   - **Release 4.2** (D+21) is **At risk**: its SSO epic has a story due D+23, the date nobody updated.
   - Four launch milestones follow it: Sales enablement (T−10, Hit), Support ready (T−5, On track), Docs ready (T−3, At risk), Launch post (not before the release, At risk).
   - Acme Corp go-live (D+25, $400k, 2 days to spare), Initech go-live, Globex security review (At risk), SOC 2 fieldwork and a trade show (Hit).
3. **The roadmap:** Jira › Apps › **Milepost**. Hover Release 4.2: its chain lights up. Switch to **Slip chart**: five weeks of forecasts, with the Globex review sliding. Open the **Trend** tab for the native charts.
4. **The live beat:** in Jira, open the project's **Releases**, edit 4.2 and move its release date one week later (D+28). Within seconds:
   - Release 4.2 goes back to **On track** (its work now fits).
   - Support ready, Docs ready and the launch post move five working days with it.
   - **Acme Corp go-live turns At risk**: the SSO epic now lands D+28, after its D+25 date. The owner (you) gets a Jira email with a drafted update to Acme, and the **Alerts** tab shows it.
   - The Milepost page redraws within 30 seconds and flashes the milestones that changed.
5. **Why?** Click *Acme Corp go-live*: the detail shows its forecast, what follows it, and *Why did it move?* with the release change.
6. **What if?** In the chart, choose **What if?**, pick Release 4.2 and click **+1 week**: see what would break and what would gain room. Nothing changes in Jira.
7. **Engineering view:** open the SSO epic. The **Milestones** panel shows every milestone that moves with it, and *Can we commit to a date?* checks a date against the plan.
8. **Confluence:** on the seeded *Q1 launch plan* page, ••• › **Scan page for milestones**, then confirm one (for example the DPA sign-off, which follows Release 4.2). Insert the **Milepost timeline** macro on any page.
9. **Rovo:** Rovo chat › Agents › **Milepost**: "Which Q1 milestones are at risk?", "Why did Release 4.2 move?", "What if we move 4.2 a week?", "Draft this week's stakeholder update."

**Reset** on the setup page clears Milepost's data and can delete the demo issues and release.

---

## Install and deploy (developer)

Requires Node 22+, the Forge CLI (`npm install -g @forge/cli@latest`) and an Atlassian Cloud site with Jira, Confluence and Rovo. The easiest is a Forge demo site (`forge site provision`, then `forge install --demo-site`): it comes with Rovo, which free developer sites don't have ([demo sites](https://developer.atlassian.com/platform/forge/provision-a-demo-development-site/), [getting started](https://developer.atlassian.com/platform/forge/getting-started/)).

```bash
git clone https://github.com/Husky-AI9/milepost && cd milepost
forge login                 # in your own terminal, so your API token stays with you
npm install
npm run pin                 # replace "latest" with the exact versions installed (@forge/react must be 11.2.0+)
npm test                    # engine, timeline, chart and capture unit tests (no site needed)
npm run smoke               # end-to-end backend run against in-memory Jira and SQL fakes
npm run build               # bundles the chart frame into static/milepost-frame/frame.js (required)
forge register              # first time only: replaces the placeholder app id
forge lint
forge deploy
forge install --product jira --site <your-site>.atlassian.net
forge install --product confluence --site <your-site>.atlassian.net   # optional, same site
```

On Windows, double-click **`DEPLOY.cmd`** in the app folder (or run `powershell -ExecutionPolicy Bypass -File scripts\deploy.ps1 -Site <your-site>.atlassian.net`), or **`DEMO-SITE.cmd`** to deploy to production and install on your Forge demo site instead. Either runs all of the above, asks only for your site and, the first time, your Forge login (you type the token into Forge's own prompt), refuses to deploy a frame built for the test harness, and writes a secret-free `deploy-result.txt` when it finishes. `npm run charts` regenerates the SVGs in `docs/charts/` from the demo scenario.

The Teamwork Graph connector's two icons are served from this repo (`static/icons/connector-*.svg` on `main`). If you fork it, point the two URLs under `graph:connector` in `manifest.yml` at your fork.

Tables are created automatically on install and upgrade, and again if a query ever finds one missing.

### Milepost for Jira (Marketplace edition)

The same source builds two editions (`src/edition.js`):

| | Milepost (this app, Codegeist) | Milepost for Jira (Marketplace) |
|---|---|---|
| Atlassian apps | Jira, Confluence optional | Jira |
| Jira scopes | read and write (the demo seed creates issues and a release) | read only, plus notifications |
| Demo seed | yes | no |
| Shared by | installation link | Marketplace listing |

Forge apps for more than one Atlassian app can only be listed on the Marketplace as paid apps, and a submitted app can no longer be shared by link, so the free listing is its own app. **`MARKETPLACE.cmd`** builds it in `..\milepost-for-jira` from `editions/jira/manifest.yml` (generated by `npm run edition:jira`; a test fails if it drifts), runs both editions' tests, registers it on the first run, deploys it to production and installs it on your demo site. Listing text and images: `marketing/`.

Both editions report the account ids they keep to Atlassian once a week and erase closed accounts (`src/services/privacy.js`); see [PRIVACY.md](PRIVACY.md).

### Teamwork Graph and MCP

- **Teamwork Graph:** Atlassian Administration › Apps › Sites › *your site* › Connected apps › Milepost › **Connections** › Connect. No credentials are needed: the data is already on your site.
- **MCP:** an org admin enables the tools on the same Connected apps page (**Tools**). Then add `https://mcp.atlassian.com/forge/<appId>` (the UUID in `app.id`) as a remote MCP server, for example `claude mcp add --transport http milepost https://mcp.atlassian.com/forge/<appId>`. `skills/milepost/SKILL.md` teaches an agent when to call each tool.

---

## Architecture

| Need | Forge piece |
|---|---|
| Milestones page, setup | `jira:globalPage` "Milepost", `jira:adminPage` "Milepost setup" |
| On the work | `jira:issuePanel` "Milestones" and a `jira:issueContext` badge (dynamic properties) |
| Interactive charts | A UI Kit `Frame` (`static/milepost-frame`, bundled from `src/frame/main.js`) that receives the chart model over the Forge events bridge |
| Confluence | `macro` (UI Kit, with config), `confluence:contextMenu`, `confluence:contentAction`, `confluence:contentBylineItem` |
| React to plan changes | `trigger` on issue updates and version events (updated, released, unreleased, deleted) and sprint updates; daily `scheduledTrigger` |
| Storage | Forge SQL: milestones (in the `commitments` table, migrations v007–v017), links, alerts, suggestions, issue snapshots, **`milestone_history`**, settings |
| Agent | `rovo:agent` "Milepost" with 9 `action` modules |
| MCP | `rovo:mcp` exposing 8 of those actions as tools |
| Teamwork Graph | `graph:connector` ingesting milestones as `atlassian:document` objects |

```
src/lib/          pure engine: dates, status rules, dependents, what-if, history and trend series,
                  timeline layout, capture, drafts, SVG charts (all unit-tested)
src/db/           Forge SQL schema and queries
src/atlassian/    Jira and Confluence REST clients
src/services/     milestones, releases, graph sync, demo seed
src/handlers/     resolvers, triggers, Rovo actions, graph connector
src/frontend/     UI Kit screens (Milestones page, issue panel, setup, Confluence, macro)
src/frame/        the chart frame's script
static/           the frame's HTML and CSS, icons
```

**Runs on Atlassian:** no `permissions.external`, so no data leaves Atlassian. What Milepost stores, and how to delete it: [PRIVACY.md](PRIVACY.md). The `manage:jira-project` scope is there for one thing: the demo seed creates (and Reset deletes) the demo release, and Jira only lets apps create versions with that scope. Anything shown in Confluence (the macro, the byline, the pickers in capture) is filtered to milestones whose Jira work the viewer can see, checked as that viewer and failing closed.

## Known limits

- The Milestones page in Jira shows every milestone to any Jira user of the app; issue-specific views and tools check that the user can see the issue.
- "For" (a customer, the board, a regulator) is free text; there's no CRM lookup.
- Capture is rule-based English. It favours precision; anything it misses can be added by highlighting.
- The ripple re-forecasts dependents one after another, which is fine at team scale; very large sites would move it to an async queue.
- Multi-product Forge apps (Jira + Confluence) can only be listed on the Marketplace as paid apps.
