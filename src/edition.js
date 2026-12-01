// Which edition this build is.
//
// 'full'  The Codegeist build: Jira and Confluence in one app, with the demo seed.
// 'jira'  The Marketplace build "Milepost for Jira", made by scripts/marketplace.ps1 from the
//         same source with editions/jira/manifest.yml: Jira only, read-only Jira scopes, so no
//         Confluence modules and no demo seeding (which creates issues and a release).
//
// scripts/marketplace.ps1 rewrites the next line in its copy of the app. Keep it on one line.
export const EDITION = 'full';

export const HAS_CONFLUENCE = EDITION === 'full';
export const CAN_SEED_DEMO = EDITION === 'full';
