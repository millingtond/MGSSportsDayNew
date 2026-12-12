# MGS Sports Day — notes for Claude

## Git: every change is committed and pushed
- The owner requires that every change is committed AND pushed to GitHub (`origin/main`), every time.
- After finishing each change, commit it yourself with a clear, descriptive message
  (e.g. `scoreboard: show ties in standings`) and `git push`. Keep commits small and focused.
- A Stop hook (`.claude/hooks/auto-commit-push.sh`) is a safety net: it auto-commits and pushes
  anything left uncommitted at the end of a turn, and blocks anything that looks like a secret.
- This repo is PUBLIC. Never commit service-account keys (`*-admin.json`), `.env` files,
  private keys, or student personal data.
- Committing/pushing code is NOT deploying. Never run `firebase deploy` without asking first.
