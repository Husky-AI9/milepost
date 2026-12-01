# Milepost for Jira: Marketplace listing kit

Everything to paste into the listing form, and the images to upload (all in this folder). Every text field is within the Marketplace limit (checked).

## Before you open the listing form

1. **Build and deploy the app:** double-click `MARKETPLACE.cmd` in the app folder. It creates *Milepost for Jira* as its own Forge app (the Codegeist app and its installation link are not touched), deploys it to production and installs it on your demo site so you can try it.
2. **Turn on sharing for it:** developer console › *Milepost for Jira* › Distribution › Edit › **Sharing with anyone**, with the same details as Milepost (Independent developer; support `https://github.com/Husky-AI9/milepost/issues`; privacy policy `https://github.com/Husky-AI9/milepost/blob/main/PRIVACY.md`; stores personal data: Yes).
3. **Publish your developer space:** developer console › Settings › *Make public on Marketplace* › Review & publish. You accept the Marketplace Partner Agreement; it needs a billing account, makes the space name and a contact email public, and can't be undone. The space is called **Mileposts** today; rename it first if you want another partner name (the banner says "by Mileposts"; I can redo it in a minute).
4. **Create the listing:** Marketplace › Manage › *Create new app* › choose **Milepost for Jira** (it appears once 1–3 are done) › Free.

## Listing text

| Field | Text |
|---|---|
| App name | Milepost for Jira |
| Tagline | Milestones that forecast themselves from your Jira work, and show what moves when a release date moves. |
| Summary | Track releases, launches, customer go-lives and audits as milestones that forecast themselves from the Jira work behind them. Move a release date and Milepost moves what follows it, flags what's now at risk and drafts the update. |
| Pricing | Free |
| App website | https://github.com/Husky-AI9/milepost |
| Documentation | https://github.com/Husky-AI9/milepost/blob/main/docs/milepost-for-jira.md |
| Support | https://github.com/Husky-AI9/milepost/issues |
| Privacy policy | https://github.com/Husky-AI9/milepost/blob/main/PRIVACY.md |
| End user terms | Atlassian's standard customer terms, if the form offers them |
| Video (optional) | Leave empty for now: the Codegeist demo also shows the Confluence features, which this edition doesn't have. I can cut a Jira-only version. |
| Categories | Project management; Reports (or the closest the form offers) |
| Keywords | milestones, roadmap, release, launch, forecast, dependencies, at risk, Rovo |

**More details** (paste as is):

```
Milepost turns the dates your teams commit to into milestones that forecast themselves from the Jira work behind them.

• Link a milestone to a release, an epic or issues, or to the milestone it follows (for example 5 working days before a release).
• Each one is forecast from due dates, sprints and release dates, and re-forecast within seconds when that work changes.
• When a milestone gets worse, its owner is emailed through Jira with an honest update drafted to edit and send.
• The roadmap, slip chart and what-if show what moves before you move it.
• Ask the Milepost agent in Rovo, or its MCP tools, what's at risk and why.
• Optional Teamwork Graph connector: milestones in Rovo Search.

Runs on Atlassian: Milepost only reads Jira, never changes your issues or releases, and nothing leaves Atlassian.
```

## Highlights

| | Highlight 1 | Highlight 2 | Highlight 3 |
|---|---|---|---|
| Title | Every milestone, forecast from the work | See what moves when a date moves | Ask Rovo what's at risk, why and what if |
| Summary | Releases, launches, customer go-lives, audits and events on one roadmap. The bar is the Jira work behind a milestone, the diamond is the date you committed to, and red hatching is a forecast running past it. | Move a release in Jira and Milepost re-forecasts within seconds. Launch milestones keep their lead times, and a customer go-live on the same work turns At risk, with an alert to its owner. | The Milepost agent in Rovo, also available as MCP tools, answers what's at risk, why a date moved and what happens if you move it. A what-if never changes anything in Jira. |
| Screenshot (1840×900) | `highlight-1-roadmap.png` | `highlight-2-ripple.png` | `highlight-3-rovo.png` |
| Cropped (580×330) | `highlight-1-roadmap-crop.png` | `highlight-2-ripple-crop.png` | `highlight-3-rovo-crop.png` |
| Caption | The Milepost roadmap in Jira: each milestone is forecast from its release, epics or issues, and launch milestones follow the release they depend on. | Release 4.2 moved a week later in Jira: Support, Docs and the launch post moved five working days with it, and the Acme Corp go-live turned At risk. | The Milepost agent explains why the Acme Corp go-live moved, and previews a one-week release move before anyone changes a date. |

More screenshots (1840×900), with captions:

| Add to | File | Caption |
|---|---|---|
| Highlight 1 | `more-4-slip.png` | The slip chart: each line is one milestone's forecast at every weekly check. A rising line keeps slipping. |
| Highlight 2 | `more-1-alert.png` | Its owner is emailed through Jira, with an honest update drafted for them to edit and send. Milepost never sends it. |
| Highlight 2 | `more-2-why.png` | Why did it move? Every change to a milestone's forecast, newest first, with its date and the Jira change behind it. |
| Highlight 3 | `more-3-whatif.png` | What if? Preview moving a release: what breaks, what gains room. Nothing changes in Jira until you do. |

Logo: `logo-144.png` (144×144). Banner: `banner-1120x548.png` (or `banner-560x274.png`).

The charts are rendered by the app's own chart frame; the Jira and Rovo pictures are screenshots from the demo site. Customers, dates and dollar figures are example data.

## Privacy and security tab

| Question | Answer |
|---|---|
| Where is data stored? | Atlassian Forge hosted storage (Forge SQL) for the customer's site only |
| Does the app send data outside Atlassian? | No. No external network access ("Runs on Atlassian"); no remote hosts |
| Personal data | Atlassian account IDs only (milestone owner, who created a milestone, who confirmed a suggestion). No names or email addresses are stored; names are looked up when shown |
| Personal data reporting | Yes: the account IDs are reported weekly through the personal data reporting API; closed accounts are erased |
| Encryption | At rest and in transit, by the Forge platform |
| Retention and deletion | Until an admin selects Reset (Milepost setup) or uninstalls; storage is deleted per Atlassian's Forge hosted storage lifecycle |
| Logs | Forge platform logs with counts and errors; no personal data is logged on purpose |
| Third parties and subprocessors | None besides Atlassian |
| Does the app change customer data in Jira? | No. Jira access is read-only, plus notifications through Jira |

Answer the security questionnaire honestly: where a control doesn't exist for a one-person project (for example formal business continuity testing), say No and explain.

## Scopes (the reviewer asks why each is needed)

| Scope | Why |
|---|---|
| `read:jira-work` | Read the issues, epics, sprints and releases behind each milestone |
| `read:jira-user` | Show the owner's name; check that the viewer can use Jira |
| `send:notification:jira` | Email a milestone's owner through Jira when it gets worse |
| `read:object:jira`, `write:object:jira`, `delete:object:jira` | Teamwork Graph connector: add and update milestones in the site's graph, only after an admin connects it |
| `storage:app` | Milestones, daily history and alerts in Forge SQL |
| `report:personal-data` | Weekly personal data report; erase closed accounts |

Remote hostnames or IP addresses contacted: **none**.

## Notes for the reviewer (testing steps)

```
Milepost for Jira needs no setup outside Jira and makes no external calls.
1. Jira > Settings > Apps > Milepost setup > Track Jira releases: enter a project key with a release that has a release date and issues, then Track.
2. Jira > Apps > Milepost > Add a milestone: e.g. "Support ready", following that release, -5 working days; and a customer go-live linked to an epic in the release, due a few days after the release date.
3. Move the release date one week later in the project's Releases page. Within about 30 seconds Milepost moves "Support ready" with it and turns the go-live At risk; the Alerts tab shows the alert with a drafted update (the owner also gets a Jira email).
4. Optional: Rovo > choose the Milepost agent > "Which milestones are at risk?" or "Why did <milestone> move?".
User guide: https://github.com/Husky-AI9/milepost/blob/main/docs/milepost-for-jira.md
```

## After you submit

Copy the review ticket link (or the listing link once approved) into the Devpost form: it enters Milepost for the **Best Marketplace Published App** bonus.
