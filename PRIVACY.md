# Milepost privacy policy

Last updated: 2 December 2026

This policy covers both editions of Milepost: **Milepost** (Jira, with Confluence as an option) and **Milepost for Jira** (the Marketplace edition, Jira only). Both are Forge apps that run on Atlassian: their code runs on Atlassian's Forge platform, their data is kept in Forge hosted storage for your site, and they have no external network access, so nothing they handle is sent outside Atlassian.

## What Milepost stores

In Forge SQL, for your site only:

- **Milestones:** title, the customer or group it is for, dates, value at stake, team, the milestone it follows, the Jira issue keys behind it and, in the Confluence edition, the Confluence pages and short excerpts of page text you scan or highlight. Suggestions keep short excerpts of notes you give the Rovo agent.
- **Forecast history:** one row per milestone per day (dates, status and the reason it changed), and the latest forecast date of each linked Jira issue.
- **Alerts:** the status change, its reason and a drafted update.
- **Atlassian account IDs:** the milestone owner, who created a milestone and who confirmed or dismissed a suggestion.

Milepost does not store names or email addresses. A drafted update is signed with the owner's display name only when it is shown or emailed; the name is looked up from Atlassian at that moment. (Drafts written by versions before 2 December 2026 may contain the owner's name; they are cleared when that account is updated or closed, see below.)

Milepost reads Jira issues and releases (and, in the Confluence edition, Confluence pages) through Atlassian's APIs to forecast milestones. It does not copy them beyond the items above. Milepost for Jira only reads Jira; it never changes issues or releases.

## How it is used

Only to run Milepost on your site: forecasts, alerts, charts, the Rovo agent and its MCP tools, and in the Confluence edition the page scan and timeline macro. When a milestone gets worse, Milepost asks Jira to email its owner. Drafted customer and stakeholder updates are never sent by Milepost. If a site admin connects the Teamwork Graph connector, milestones are also added to your site's Teamwork Graph, which stays within Atlassian.

Milepost has no analytics, tracking or third-party services, and the data is not sold or shared.

## Who can see it

People who can use Milepost in Jira on your site see all milestones. In Confluence, Milepost only shows milestones whose Jira work the viewer can see.

## Closed and updated Atlassian accounts

Once a week Milepost reports the account IDs it keeps to Atlassian's personal data reporting API. When Atlassian says an account was closed, Milepost erases that ID from milestones and suggestions and clears drafted updates on that person's milestones. When an account was updated, it clears those drafts.

## Keeping and deleting data

Data stays until you delete it: **Reset** on the Milepost setup page (Jira settings › Apps) clears it. When the app is uninstalled, Atlassian deletes its hosted storage as described in the [Forge hosted storage data lifecycle](https://developer.atlassian.com/platform/forge/storage-reference/hosted-storage-data-lifecycle/).

## Contact

Questions or requests: [github.com/Husky-AI9/milepost/issues](https://github.com/Husky-AI9/milepost/issues).
