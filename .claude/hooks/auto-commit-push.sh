#!/usr/bin/env bash
# Stop hook: after every Claude turn, commit any changes and push to GitHub.
# Refuses to commit anything that looks like a secret (this repo is PUBLIC).
cd "${CLAUDE_PROJECT_DIR:-$(git rev-parse --show-toplevel)}" || exit 0

msg() { local m; m=$(printf "%s" "$1" | tr -d "\"\\\\" | tr "\n" " "); printf "{\"systemMessage\": \"%s\"}\n" "$m"; exit 0; }

[ -z "$(git status --porcelain)" ] && exit 0   # nothing changed

git add -A 2>/dev/null

# Secret guard: unstage and stop if anything sensitive is about to be committed.
bad=$(git diff --cached --name-only | grep -Ei '(admin|service.?account|adminsdk|credential)[^/]*\.json$|(^|/)\.env($|\.)|\.pem$|\.key$' | grep -v '\.env\.example$')
if [ -z "$bad" ]; then
  bad=$(git diff --cached -U0 -- . ':!.claude/hooks' | grep -E '^\+.*(BEGIN [A-Z ]*PRIVATE KEY|"private_key_id")' | head -1)
fi
if [ -n "$bad" ]; then
  git reset -q
  msg "Auto-commit BLOCKED: possible secret staged ($(echo $bad | head -c 80)). Nothing committed or pushed."
fi

files=$(git diff --cached --name-only | head -5 | tr '\n' ' ')
count=$(git diff --cached --name-only | wc -l | tr -d ' ')
git commit -q -m "Auto-commit: ${count} file(s) changed" -m "Files: ${files}" \
  -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>" || msg "Auto-commit failed (git commit error)."

branch=$(git rev-parse --abbrev-ref HEAD)
if git push -q origin "$branch" 2>/dev/null; then
  msg "Committed and pushed ${count} file(s) to origin/${branch}."
elif git pull -q --rebase origin "$branch" 2>/dev/null && git push -q origin "$branch" 2>/dev/null; then
  msg "Committed, rebased on remote, and pushed ${count} file(s) to origin/${branch}."
else
  git rebase --abort 2>/dev/null
  msg "Committed locally but PUSH FAILED to origin/${branch} - run git status / git push to resolve."
fi
