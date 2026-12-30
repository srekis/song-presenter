#!/usr/bin/env bash
set -euo pipefail

# Release script.
# - on main: run lint + tests, then push main (triggers GitHub deploy workflow)
# - on other branch: update main, commit everything, push branch, merge main and
#   verify (lint+tests), squash branch commits into one and merge into main, then
#   switch to main, delete the branch and push main.
#
# Usage: ./scripts/release.sh ["commit message"]
# If no commit message is given, the script suggests one from the branch changes
# and asks for confirmation (or uses the suggestion automatically in non-interactive mode).

msg_arg="${1:-}"
root="$(git rev-parse --show-toplevel)"
cd "$root"

branch="$(git rev-parse --abbrev-ref HEAD)"

run_checks() {
  echo "==> pnpm lint"
  pnpm lint
  echo "==> pnpm test"
  pnpm test
}

auto_message() {
  local base="main"
  local subjects
  subjects=$(git log --reverse --format=%s "${base}..HEAD" 2>/dev/null | sed '/^$/d' || true)

  # Single existing commit and no pending work -> reuse it.
  if [[ -n "$subjects" && -z "$(git status --porcelain 2>/dev/null)" ]]; then
    local count
    count=$(printf '%s\n' "$subjects" | grep -c . || true)
    if [[ "$count" -eq 1 ]]; then
      printf '%s\n' "$subjects"
      return
    fi
  fi

  local all_files summary
  all_files=$(
    {
      git diff --name-only "${base}...HEAD" 2>/dev/null || true
      git diff --name-only 2>/dev/null || true
      git diff --name-only --cached 2>/dev/null || true
      git ls-files --others --exclude-standard 2>/dev/null || true
    } | sed '/^$/d' | sort -u
  )

  if [[ -n "$all_files" ]]; then
    summary=$(printf '%s\n' "$all_files" | awk -F/ '
      function add(k) { if (!(k in seen)) { seen[k]=1; order[++n]=k } }
      {
        f=$0
        if (f ~ /(^|\/)Makefile$/) add("local dev make targets")
        else if (f ~ /scripts\/release\.sh/) add("release script")
        else if (f ~ /README\.md/) add("docs")
        else if (f ~ /song-view\.(html|css|ts)$/) add("song view controls")
        else if (f ~ /app\.(html|css|ts)$/) add("global song search")
        else if (f ~ /styles\.css$/) add("UI control sizing")
        else if (f ~ /sidebar/) add("sidebar")
        else if (f ~ /library-bar/) add("library bar")
        else if (f ~ /library/) add("library")
        else if (f ~ /i18n/) add("i18n")
        else if (f ~ /\.spec\./) add("tests")
        else if (f ~ /^docs\//) add("docs")
        else if (f ~ /^\.github\//) add("CI/workflow")
        else {
          name=$NF; sub(/\.[^.]+$/, "", name); gsub(/[-_]/, " ", name); add(name)
        }
      }
      END { sep=""; for (i=1; i<=n; i++) { printf "%s%s", sep, order[i]; sep=", " } }
    ')
  fi

  if [[ -n "$summary" ]]; then
    summary="$(printf '%s' "$summary" | awk '{ $1=toupper(substr($1,1,1)) substr($1,2); print }')"
    printf '%s\n' "$summary"
    return
  fi

  if [[ -n "$subjects" ]]; then
    printf '%s\n' "$subjects" | tail -n 1
    return
  fi

  local b
  b=$(git rev-parse --abbrev-ref HEAD 2>/dev/null || echo release)
  b=${b#*/}
  b=${b//[-_]/ }
  b="$(printf '%s' "$b" | awk '{ if (length($0) > 0) { $1=toupper(substr($1,1,1)) substr($1,2) } print }')"
  printf '%s\n' "${b:-Release}"
}

resolve_message() {
  if [[ -n "$msg_arg" ]]; then
    printf '%s\n' "$msg_arg"
    return
  fi

  local suggested
  suggested="$(auto_message)"

  echo "==> branch changes (vs main):"
  {
    git log --oneline main..HEAD 2>/dev/null || true
    git status --short 2>/dev/null || true
  } | sed 's/^/    /'

  if [[ -t 0 ]]; then
    echo "==> suggested commit message: $suggested"
    read -r -p "Commit message [$suggested]: " input
    if [[ -n "${input:-}" ]]; then
      printf '%s\n' "$input"
    else
      printf '%s\n' "$suggested"
    fi
  else
    echo "==> using commit message: $suggested"
    printf '%s\n' "$suggested"
  fi
}

if [[ "$branch" == "main" ]]; then
  run_checks
  echo "==> git push origin main"
  git push origin main
  echo "==> pushed; GitHub Actions deploy workflow will run on main"
  exit 0
fi

echo "==> release branch: $branch"

echo "==> fetch origin"
git fetch origin --prune

echo "==> update local main from origin/main"
if git show-ref --verify --quiet refs/heads/main; then
  git fetch origin main:main
else
  git branch --track main origin/main
fi

msg="$(resolve_message)"

if [[ -n "$(git status --porcelain)" ]]; then
  echo "==> commit all changes on $branch"
  git add -A
  git commit -m "$msg"
else
  echo "==> no local changes to commit"
fi

echo "==> push $branch"
git push -u origin "$branch"

echo "==> merge main into $branch"
git merge main --no-edit

run_checks

echo "==> squash branch into one commit on main"
git checkout main
git pull --ff-only origin main
git merge --squash "$branch"
if git diff --cached --quiet; then
  echo "Nothing to release: no changes compared to main." >&2
  git checkout "$branch"
  exit 1
fi
git commit -m "$msg"

echo "==> delete branch $branch"
git branch -D "$branch"
git push origin --delete "$branch" || true

echo "==> push main"
git push origin main

echo "==> done; GitHub Actions deploy workflow will run on main"
