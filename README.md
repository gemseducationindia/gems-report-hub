# GEMS Reports Hub

One home page for every GEMS Education India report and dashboard.

- Sign in with your productivity dashboard login. You only see the reports your login can open.
- Each report opens in a new tab, already signed in (same session as the dashboards, 12-hour limit on this page).
- Admin gets **Users** (admin.js, loaded for admins only):
  - **Dashboards**: every productivity dashboard / Call audit / Team Manager / hub login. Add, change access, set or look up passwords, make admin, remove. Same encrypted format and GitHub token ("gh") as the dashboard's Users tab.
  - **Marketing audit**: its own logins, managed the same way after a one-time link (the marketing Admin's key is sealed to the hub admins in gems-team-productivity `hub/links.json`).
  - **Keys**: the Claude sign-in and GitHub tokens with their expiry dates (gems-team-productivity `ask/status.json`), renewed here through `ask-admin.yml`. Admins see a warning on the home page from 15 days before a key expires until it is renewed.
- "Ask GEMS" (AI business assistant): type a question and Claude answers from the dashboard data, limited to your login's campuses. Each question starts a GitHub Actions run in gems-team-productivity (`ask.yml`, see `ask/README.md` there); answers take about a minute.

Static page, no build step: `index.html` is the whole site. Served by GitHub Pages from `main` (root).

## Budgets

**Budget vs spend** (`budget/`, Admin and Corporate only) reads `budget/budget.enc.json`, encrypted by `budget/seal.py` so only those
logins can open it. Keep the readable budget file outside this repo; to change a budget, edit that file and run
`python budget/seal.py <file>`, then commit. Run it again after adding, resetting or removing an Admin or Corporate login.
