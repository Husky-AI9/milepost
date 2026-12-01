# Devpost submission draft — Milepost

**Tagline:** Milestones for Jira that forecast themselves.
**Category:** Apps for Business Teams
**Bonus prizes:** Best Agents · Best app with Atlassian MCP · Best apps with Teamwork Graph integration
**Built with:** Atlassian Forge · Jira · Confluence · Rovo (rovo:agent, rovo:mcp) · Teamwork Graph (graph:connector) · Forge SQL · UI Kit · JavaScript · SVG

| Field | Value |
|---|---|
| Video (YouTube, public) | _paste after upload_ |
| Installation link | _paste the link from the developer console › Milepost › Distribution (sharing with anyone since 1 Dec 2026; Jira + Confluence)_ |
| Code | https://github.com/Husky-AI9/milepost |

> Vote counts below are Atlassian's public tickets (checked 30 Nov 2026). Customers, dollar figures and dates in the video are the demo seed's example data, and the video's end card says so.
> Best Marketplace published app: not entered yet. If you list Milepost for Jira (`MARKETPLACE.cmd`, `marketing/LISTING.md`), add this bonus with this write-up: "Milepost for Jira is the Jira-only edition of this project, submitted to the Atlassian Marketplace as a free app. It is built from the same code and repository as its own Forge app, because an app submitted for listing can no longer be shared with the installation link the judges use, and Forge apps for Jira and Confluence together can only be listed as paid apps. Marketplace review ticket: <link>." A submission can win only one bonus prize, so this adds a chance rather than a second prize.

## Inspiration

Jira users have asked for milestones for over a decade: [JRACLOUD-89585 "Milestones for Advanced Roadmaps"](https://jira.atlassian.com/browse/JRACLOUD-89585) has 850 votes since 2014, and [JRACLOUD-91595 "Milestones for Basic Roadmaps"](https://jira.atlassian.com/browse/JRACLOUD-91595) has 2,423 since 2019. Both are still under consideration.

But a marker on a roadmap is only half of what people mean. A launch isn't one date: support has to be ready five working days before the release, docs three days before, and the launch post must not go out before the release ships. A customer go-live sits on top of the same epic. When engineering moves the release, every one of those dates moves too, and usually nobody hears about it until the day.

## What it does

Milepost makes milestones a first-class, self-forecasting object in Jira:

- **Forecast from the work.** Each milestone links to the Jira issues, epics or release that deliver it. Its forecast comes from the plan (due date, fix version, sprint, the latest open child of an epic), and its status says why: On track, At risk, Missed, Hit or No forecast.
- **The ripple.** Milestones can follow each other with an offset in working days ("Support ready, T−5"), or `not_before` for announcements. Track a Jira release and its milestone follows the release date. Move the release and everything that follows it moves, within seconds, up to three levels deep.
- **See it.** An interactive roadmap with team lanes and dependency connectors, a slip chart (milestone trend analysis) built from daily history, and a visual what-if. The page refreshes itself and flashes what changed. Native UI Kit line, donut and bar charts show the same data.
- **Why did it move?** Every forecast is recorded once a day with its cause, so "why did the Acme go-live move?" has an answer with dates: "−5 days of slack · Release 4.2 moved 22 Dec 2026 → 29 Dec 2026".
- **What if?** "What if we move 4.2 a week?" shows what breaks and what gains room, without touching Jira.
- **Alerts with drafts.** When a milestone gets worse, its owner gets an email with the reason, the ripple and a drafted update to the customer or stakeholders.
- **Check before you commit.** "Can we promise Initech a go-live on 20 Feb?" returns yes / risky / no / unknown from the real plan, with a safer date.
- **Capture and share in Confluence.** Highlight "Legal signs off the DPA update before the 4.2 launch" and it becomes a milestone that follows Release 4.2. Scan a whole plan page. Put the live roadmap on any page with the **Milepost timeline** macro, filtered to what each viewer can see.

## Who it's for

Product, program and release managers (the roadmap and the ripple), launch teams in Support, Docs, Sales and Marketing (their dates follow the release), customer success (go-lives with the value at stake), and leadership (one page, a weekly stakeholder update drafted for them). Day-one installer: the head of product operations or the release manager.

## How we built it

- **Forge SQL:** milestones (migrations v007–v017 add type, team, dependencies, offsets, timing, release id and baseline date to the original table), links, alerts, suggestions, issue snapshots and `milestone_history`: one row per milestone per day, upserted on every re-forecast.
- **Rules engine:** pure JavaScript, unit-tested: projections, status rules, `not_before`, working-day offsets, release pinning, the ripple, the what-if, trend series and "why did it move?".
- **Charts:** pure SVG generators (roadmap, slip chart, what-if), unit-tested and rendered in a UI Kit `Frame` that receives the chart model over the Forge events bridge. CSP-clean: no inline styles or scripts. Accessible: every row is focusable with a full text description, and there's a native list view.
- **Jira:** `jira:globalPage`, `jira:issuePanel`, `jira:issueContext` (dynamic badge), `jira:adminPage`; triggers on issue updates (including fix version scope changes), version events (updated, released, unreleased, deleted) and sprints, plus an hourly sweep.
- **Jira Service Management:** on a request, the panel's "Promise a date" ties the date to the Jira issue that fixes it.
- **Confluence:** a UI Kit `macro` with configuration, `confluence:contextMenu`, `confluence:contentAction` and `confluence:contentBylineItem`.
- **Rovo:** the `rovo:agent` "Milepost" with nine actions.
- **Atlassian MCP:** `rovo:mcp` exposes eight of them as tools, plus an open-source `SKILL.md`.
- **Teamwork Graph:** a `graph:connector` ingests every milestone as an `atlassian:document`.
- **Runs on Atlassian:** no external egress.

Design choice: rules decide every date and status. Rovo explains, drafts and suggests, so it can't talk a date into being safe.

## Bonus write-ups

**Best Agents.** `rovo:agent` "Milepost" with reusable actions `list-milestones`, `milestones-at-risk`, `why-did-it-move`, `check-date`, `what-if-move`, `exposure-for-issue`, `log-milestone`, `draft-update` and `suggest-milestones`. Starters: "Which Q1 milestones are at risk?", "Why did Release 4.2 move?", "What if we move 4.2 a week?", "Can we promise Initech a go-live on 20 Feb?", "Draft this week's stakeholder update."

**Best app with Atlassian MCP.** `rovo:mcp` "Milepost" exposes every action except `suggest-milestones`, so an agent in Claude or Cursor can ask what moves if a release slips before anyone commits to a date. `skills/milepost/SKILL.md` ships with the repo.

**Best Teamwork Graph integration.** `graph:connector` (`atlassian:document`, upsert, incremental). Each milestone is ingested with its type, team, dates, forecast, status, reason, the milestone it follows and the Jira keys behind it, and kept in sync on every re-forecast and hourly, so Rovo Search answers "what's at risk this quarter?". Checked on a Forge demo site: connecting the connector ingested all 11 demo milestones in one push.


## Testing instructions (for judges)

Use a site with Jira and Confluence, and Rovo for the agent steps (a Forge demo site has all three; free developer sites have no Rovo chat).

1. **Install** with the installation link above, on Jira and Confluence of the same site.
2. **Load the demo:** Jira › Settings › Apps › **Milepost setup** › *Seed the demo launch plan*. Enter a Jira project key and a Confluence space key, then **Seed demo**. It creates release 4.2, a few issues, ten milestones dated from today and a *Q1 launch plan* page.
3. **Roadmap:** Jira › Apps › **Milepost**. Hover *Release 4.2* to light up what follows it; try **Slip chart** and **What if?**.
4. **The live move:** Jira › the project's **Releases** › 4.2 › move the release date one week later. Within about 30 seconds the release is back on track, Support ready, Docs ready and the launch post move five working days, and *Acme Corp go-live* turns At risk. The **Alerts** tab shows the alert and its drafted update; open the milestone for *Why did it move?*.
5. **Confluence:** on the *Q1 launch plan* page, ••• › Apps › **Scan page for milestones** and confirm the DPA update (it follows Release 4.2). Insert the **Milepost timeline** macro on any page.
6. **Rovo:** Ask Rovo › choose the **Milepost** agent › "Why did the Acme Corp go-live move?" or "What if we move 4.2 a week?".
7. **Teamwork Graph (optional):** Atlassian Administration › Apps › Sites › your site › Connected apps › Milepost › **Connections** › Connect. Milestones then appear in Rovo Search.
8. **MCP (optional):** an org admin turns on the tools on the same Connected apps page (**Tools**), then add `https://mcp.atlassian.com/forge/ca959c7c-7bc9-4ec6-b6e7-0bf5dc96dbd9` as a remote MCP server in Claude, Cursor or Rovo Studio. `skills/milepost/SKILL.md` in the repo tells an agent when to use each tool.

**Reset** on the setup page clears Milepost's data and can delete the demo issues and release. Full notes: the README's *Judge test instructions*.

## Challenges

- **Honest forecasts when plans are incomplete:** due date → fix version → sprint end → latest open child, with "No forecast" as its own warning instead of a silent pass.
- **Dependencies without a Gantt tool:** three columns (parent, offset in working days, timing) cover launch checklists, and `not_before` covers announcements.
- **History for free:** one row per milestone per day, written by the same re-forecast that the triggers and the hourly sweep already run.
- **Rich charts inside UI Kit:** a Frame for the interactive SVG, fed over the events bridge, with a native fallback if it doesn't load.
- **Alert fatigue:** alerts on status changes only, email only when things get worse or a milestone is hit.

## What's next

Milestones from Jira Product Discovery ideas, Compass components and Statuspage incidents; per-team hit rates over quarters; and warnings in the Jira edit screen (UI modifications) before a date that breaks a milestone is saved.
