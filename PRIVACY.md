# Milepost privacy policy

Last updated: 1 December 2026

Milepost is a Forge app for Jira and Confluence. It runs on Atlassian: its code runs on Atlassian's Forge platform, its data is kept in Forge hosted storage for your site, and it has no external network access, so nothing it handles is sent outside Atlassian.

## What Milepost stores

In Forge SQL, for your site only:

- **Milestones:** title, the customer or group it is for, dates, value at stake, team, the milestone it follows, the Jira issue keys and Confluence pages behind it, and short excerpts of page text you scan or highlight.
- **Forecast history:** one row per milestone per day (dates, status and the reason it changed), and the latest forecast date of each linked Jira issue.
- **Alerts:** the status change, its reason and the drafted update. A drafted update is signed with the milestone owner's display name.
- **Atlassian account IDs:** the milestone owner, who created a milestone and who confirmed or dismissed a suggestion.

Milepost reads Jira issues, releases and Confluence pages through Atlassian's APIs to forecast milestones. It does not copy them beyond the items above.

## How it is used

Only to run Milepost on your site: forecasts, alerts, charts, the Confluence macro, the Rovo agent and its MCP tools. When a milestone gets worse, Milepost asks Jira to email its owner. Drafted customer and stakeholder updates are never sent by Milepost. If a site admin connects the Teamwork Graph connector, milestones are also added to your site's Teamwork Graph, which stays within Atlassian.

Milepost has no analytics, tracking or third-party services, and the data is not sold or shared.

## Who can see it

People who use Milepost on your site. Confluence views and issue-level views only show milestones whose Jira work the viewer can see.

## Keeping and deleting data

Data stays until you delete it: **Reset** on the Milepost setup page (Jira settings › Apps) clears it. When the app is uninstalled, Atlassian deletes its hosted storage as described in the [Forge hosted storage data lifecycle](https://developer.atlassian.com/platform/forge/storage-reference/hosted-storage-data-lifecycle/).

## Contact

Questions or requests: [github.com/Husky-AI9/milepost/issues](https://github.com/Husky-AI9/milepost/issues).
