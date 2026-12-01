# Milepost for Jira: user guide

Milepost turns the dates your teams commit to (releases, launches, customer go-lives, contracts, audits and events) into milestones that forecast themselves from the Jira work behind them. When a date moves in Jira, Milepost moves what follows it, tells you what is now at risk, and drafts the update you need to send.

Milepost for Jira only reads Jira. It never changes your issues or releases, and nothing it handles leaves Atlassian.

## Get started in five minutes

1. **Install** Milepost for Jira from the Atlassian Marketplace.
2. **Track a release.** Jira › Settings (gear) › Apps › **Milepost setup** › *Track Jira releases*. Enter a project key, select **Find releases**, then **Track** a release that has a release date. Its milestone follows the release date and is forecast from the work in the release.
3. **Add milestones.** Jira › Apps › **Milepost** › *Add a milestone*:
   - a launch milestone that **follows** the release, for example *Support ready*, 5 working days before it;
   - a customer go-live linked to the **epic or issues** that deliver it, with who it is for and the value at stake;
   - an event or internal checkpoint with just a date.
4. **Move a date in Jira**, for example the release date. Within seconds Milepost re-forecasts: what follows the release moves with it, and anything that now lands late turns **At risk**. Its owner is emailed through Jira, and the **Alerts** tab shows the alert with a drafted update.

## How a milestone is forecast

A milestone's forecast comes from its linked Jira work: an issue's due date, then its fix version's release date, then its sprint's end date. For an epic, Milepost uses its latest open child. A release milestone pins its work to the release date.

| Status | Means |
|---|---|
| On track | The forecast is on or before the milestone date |
| At risk | The forecast is after the milestone date |
| Missed | The date passed with work still open, or the work was delivered late |
| Hit | All linked work was done on or before the date |
| No forecast | The linked work has no date to check against |

Every status comes with a sentence saying why, for example *PLAT-142 now lands 29 Dec (fix version), 3 days after the milestone date*.

**Following milestones.** A milestone can follow another with an offset in working days (*Docs ready, 3 working days before Release 4.2*). Move the parent and its followers move too. Choose **Not before the parent ships** for announcements, emails or pricing pages that must not go out before the work does.

**Team lead times.** In Milepost setup you can set how many working days before a release each team usually needs to be ready. New launch milestones start with those offsets.

## Seeing and explaining change

- **Roadmap** (Jira › Apps › Milepost): milestones in team lanes, each parent with its followers beneath it. Bar = forecast, diamond = milestone date, red hatching = forecast past the date. Hover a row and everything that depends on it lights up.
- **Slip chart:** each line is one milestone's forecast at every weekly check. A rising line keeps slipping.
- **What if?:** pick a milestone and a new date, or nudge it a week, to see what breaks and what gains room. Nothing changes in Jira.
- **Why did it move?** Open a milestone to see every change to its forecast, newest first, with its date and the Jira change behind it.
- **Issue panel and badge:** on a Jira issue, the Milestones panel lists the milestones that depend on it, and the badge shows how many are at risk before anyone moves a date.

## Alerts and drafted updates

When a milestone gets worse (or is hit), its owner receives a Jira email with the reason and a drafted update for the customer or stakeholders. Drafts are for a person to edit and send; Milepost never sends them. The **Alerts** tab keeps the list.

## Rovo agent and MCP tools

Ask the **Milepost** agent in Rovo:

- *Which milestones are at risk this quarter?*
- *Why did the Acme go-live move?*
- *What if we move the next release a week?*
- *Can we promise a customer a go-live on 20 Feb?* (with the issue that would deliver it)
- *Draft this week's stakeholder update.*

The same answers are available as MCP tools for agents such as Claude or Cursor. An organization admin turns the tools on in Atlassian Administration › Apps › Sites › *your site* › Connected apps › Milepost for Jira › **Tools**; then add `https://mcp.atlassian.com/forge/<app id>` as a remote MCP server.

## Teamwork Graph and Rovo Search

To make milestones findable in Rovo Search, an admin connects Milepost's Teamwork Graph connector: Atlassian Administration › Apps › Sites › *your site* › Connected apps › Milepost for Jira › **Connections** › Connect. Milestones are pushed when they change and every hour. Ingested milestones are visible to everyone in your workspace.

## Data and privacy

Milestones, their daily forecast history and alerts are kept in Forge hosted storage for your site. Milepost keeps Atlassian account IDs (owners and who created a milestone) but no names or email addresses, reports those account IDs to Atlassian once a week and erases closed accounts. Details: [privacy policy](../PRIVACY.md).

**Reset:** Milepost setup › *Reset Milepost data* deletes every milestone, its history, alerts and suggestions. Nothing in Jira is changed. When you uninstall the app, Atlassian deletes its storage.

## Permissions

| Scope | Why |
|---|---|
| `read:jira-work` | Read the issues, epics, sprints and releases behind each milestone |
| `read:jira-user` | Show the owner's name, and check that the viewer can use Jira |
| `send:notification:jira` | Email a milestone's owner through Jira when it gets worse |
| `read:object:jira`, `write:object:jira`, `delete:object:jira` | Teamwork Graph connector: add and update milestones in your site's graph, only after an admin connects it |
| `storage:app` | Keep milestones, history and alerts in Forge hosted storage |
| `report:personal-data` | Report stored account IDs to Atlassian weekly and erase closed accounts |

Milepost makes no calls outside Atlassian.

## Support

Questions, problems and ideas: [github.com/Husky-AI9/milepost/issues](https://github.com/Husky-AI9/milepost/issues).
