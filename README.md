# GEMS Reports Hub

One home page for every GEMS Education India report and dashboard.

- Sign in with your productivity dashboard login. You only see the reports your login can open.
- Each report opens in a new tab, already signed in (same session as the dashboards, 12-hour limit on this page).
- Admin sees "Who can see what": every login and what it opens. Passwords are never shown.
- "Ask GEMS" (AI business assistant): type a question and Claude answers from the dashboard data, limited to your login's campuses. Each question starts a GitHub Actions run in gems-team-productivity (`ask.yml`, see `ask/README.md` there); answers take about a minute.

Static page, no build step: `index.html` is the whole site. Served by GitHub Pages from `main` (root).
