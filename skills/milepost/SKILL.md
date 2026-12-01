---
name: milepost
description: Answer questions about milestones (releases, launches, customer go-lives, contracts, audits, events) using Milepost's forecasts from Jira. Use when someone asks what's at risk, why a date moved, what happens if a release moves, or whether a date is safe to commit to.
---

# Milepost

Milepost is a Forge app on the user's Atlassian site. Every milestone is forecast from the Jira work behind it, and milestones can follow each other ("Support ready, 5 working days before Release 4.2"). Its MCP server (`https://mcp.atlassian.com/forge/<appId>`) exposes the tools below. Dates, forecasts and statuses come from a deterministic rules engine: report them as returned, quote the `why`, never recompute them.

Statuses: On track, At risk, Missed, Hit, No forecast, Dropped. "Slack" is days to spare: negative means the forecast lands after the milestone date.

## Questions

| Question | Tool |
|---|---|
| What are Marketing's milestones this quarter? | `list-milestones` with `team` (and `windowDays`) |
| Which milestones are at risk? | `milestones-at-risk` (`windowDays`, default 90) |
| Why did the Acme go-live move? | `why-did-it-move` with `milestone`; list causes newest first, with dates |
| What if we move 4.2 a week? | `what-if-move` with `milestone` and `shiftDays: 7` (or `newDate`) |
| If PLAT-142 slips, what moves? | `exposure-for-issue` |
| Write this week's update | `draft-update` with `audience: stakeholders` (or `customer` plus a `milestone`) |

For a what-if, lead with what **breaks**, then what **gains room**, and say that nothing changed in Jira. A milestone that follows another one can't be moved on its own: move the one it follows.

## Before anyone commits to a date

Call `check-date` with the Jira issue that would deliver the work and the proposed date (YYYY-MM-DD).

- `verdict: yes`: safe. Still mention any reasons returned.
- `verdict: risky`: say so plainly and offer `safeDate` instead.
- `verdict: no`: the plan already lands after that date. Don't suggest committing to it.
- `verdict: unknown`: the work has no plan date; ask the team for one first.

If the user hasn't said which Jira issue delivers the work, ask. Don't guess issue keys.

## Adding a milestone

Confirm the name, the date (or the milestone it follows and the offset in working days, e.g. −5), the type, the team and any Jira issue keys with the user, then call `log-milestone`. Use `timing: not_before` for announcements that must not go out before the work ships. The owner is alerted automatically when it slips.

## Style

Lead with the milestone, its date, its forecast and its status, then the reason. Dates as 2 Feb 2027, money as $400k. List as: milestone – date – forecast – status – team.
