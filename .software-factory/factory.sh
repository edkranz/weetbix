#!/bin/bash
# The software factory's steps, called by .github/workflows/weetbix-factory.yml. How it works: .github/README.md.
#   gate      should this issue be worked on now, and how
#   context   the issue, the owner's replies and pictures, for Claude to read
#   claude    run Claude once, unattended
#   submit    check the patch and push it as a pull request
#   finish    merge and release, send back for repair, retry later, or hand to the owner
#   sweep     start the next issue that is waiting
# Only text written by the owner reaches Claude. Issue text is never put in a command.
set -euo pipefail

OWNER=edkranz
DAILY_CAP=${DAILY_CAP:-6}
MAX_REPAIRS=${MAX_REPAIRS:-3}
MAX_RETRIES=${MAX_RETRIES:-6}
POLL=${POLL:-20}
HERE=$(cd "$(dirname "$0")" && pwd)

out() { echo "$1" >> "${GITHUB_OUTPUT:-/dev/null}"; }
number() { [[ "$1" =~ ^[0-9]+$ ]]; }
comment() { gh issue comment "$ISSUE" --body "$1" >/dev/null; }
open_pr() { gh pr list --state open --head "factory/issue-$ISSUE" --json number,headRefOid --jq '.[0] // empty | "\(.number) \(.headRefOid)"'; }
# how many of our comments have this mark, since it was last the owner's turn
marks() {
  gh api "repos/$GH_REPO/issues/$ISSUE/comments" --paginate \
    --jq '.[] | select(.user.login == "github-actions[bot]") | .body | capture("<!-- factory:(?<mark>[a-z]+) -->").mark' \
    | awk -v mark="$1" '$0 == "end" { n = 0 } $0 == mark { n++ } END { print n + 0 }'
}
# "#12 - Zoom calls record by themselves"
pr_name() { gh pr view "$PR" --json number,title --jq '"#\(.number) - \(.title)"'; }

gate() {
  stop() { out go=false; echo "Not working on it: $1"; exit 0; }
  number "$ISSUE" || stop "the issue isn't a number"
  [[ "${FACTORY_ENABLED:-}" == true ]] || stop "the repository variable FACTORY_ENABLED isn't 'true'"

  local issue labels
  issue=$(gh issue view "$ISSUE" --json author,state,labels)
  [[ "$(jq -r .author.login <<<"$issue")" == "$OWNER" ]] || stop "$OWNER didn't write it"
  [[ "$(jq -r .state <<<"$issue")" == OPEN ]] || stop "it is closed"
  labels=$(jq -r '[.labels[].name] | join(",")' <<<"$issue")
  has() { [[ ",$labels," == *",factory:$1,"* ]]; }

  for l in factory factory:working factory:waiting factory:needs-you factory:shipped factory:skip factory:incident; do
    gh label create "$l" --color 5319e7 --force >/dev/null
  done
  has skip && stop "it is labelled factory:skip"
  has incident && stop "it is an incident"
  # the owner replying, opening it again or starting the workflow by hand is a new go at it
  if has needs-you || has shipped; then
    [[ "$EVENT" == issue_comment || "$ACTION" == reopened || "${ACTOR:-}" == "$OWNER" ]] || stop "it is waiting for the owner"
  elif [[ "$EVENT" == issue_comment ]]; then
    stop "a reply only starts an issue that is waiting for the owner"
  fi

  local pr sha mode=new
  read -r pr sha <<<"$(open_pr)" || true
  if [[ -n "${pr:-}" ]]; then
    # a reply asks for something different, and a commit already found wanting needs repair; otherwise only the checks
    # and the review are still to do
    mode=resume
    if [[ "$EVENT" == issue_comment ]] || gh api "repos/$GH_REPO/issues/$pr/comments" --paginate \
        --jq '.[] | select(.user.login == "github-actions[bot]") | .body' | grep -F "<!-- factory:rejected $sha -->" >/dev/null; then mode=repair; fi
  fi

  if (( $(gh issue list --state open --label factory:incident --json number --jq length) > 0 )); then
    gh issue edit "$ISSUE" --add-label factory:waiting >/dev/null
    stop "a release went wrong (an open factory:incident issue), so nothing new starts"
  fi
  if [[ "$mode" == new ]]; then
    local started
    started=$(gh pr list --state all --label factory --search "created:>=$(date -u +%F)" --limit 100 --json number --jq length)
    if (( started >= DAILY_CAP )); then
      has waiting || comment "Factory: $DAILY_CAP issues were started today already, so this one starts tomorrow."
      gh issue edit "$ISSUE" --add-label factory:waiting >/dev/null
      stop "the daily limit is reached"
    fi
  fi

  gh issue edit "$ISSUE" --add-label factory:working --remove-label factory:waiting --remove-label factory:needs-you --remove-label factory:shipped >/dev/null
  echo "Working on #$ISSUE ($mode)"
  out go=true; out "mode=$mode"; out "pr=${pr:-}"; out "sha=${sha:-}"
}

# context <folder>: needs a token that can read issues
context() {
  local dir=$1 pr i=0 url
  mkdir -p "$dir/images"
  {
    gh api "repos/$GH_REPO/issues/$ISSUE" --jq "select(.user.login == \"$OWNER\") | \"# \(.title)\n\n\(.body // \"\")\""
    gh api "repos/$GH_REPO/issues/$ISSUE/comments" --paginate --jq ".[] | select(.user.login == \"$OWNER\") | \"\n## Reply from the owner, \(.created_at)\n\n\(.body)\""
  } > "$dir/issue.md"
  [[ -s "$dir/issue.md" ]] || { echo "nothing to read in the issue" >&2; exit 1; }
  # pictures pasted into the issue: GitHub's own file store only
  { grep -oE 'https://github\.com/user-attachments/assets/[0-9a-fA-F-]+' "$dir/issue.md" || true; } | sort -u | head -6 | while read -r url; do
    i=$((i + 1))
    curl -fsSL --max-time 60 --max-filesize 10000000 "$url" -o "$dir/images/$i" || { rm -f "$dir/images/$i"; continue; }
    case "$(file -b --mime-type "$dir/images/$i")" in
      image/png) mv "$dir/images/$i" "$dir/images/$i.png";;
      image/jpeg) mv "$dir/images/$i" "$dir/images/$i.jpg";;
      image/gif) mv "$dir/images/$i" "$dir/images/$i.gif";;
      image/webp) mv "$dir/images/$i" "$dir/images/$i.webp";;
      *) rm -f "$dir/images/$i";;
    esac
  done
  pr=${PR:-}
  if number "$pr"; then
    gh pr view "$pr" --json body --jq .body > "$dir/summary.md"
    # the reviewer has no commands to run, so it gets the change as a file
    if [[ -n "${SHA:-}" ]]; then git diff "origin/main...$SHA" > "$dir/change.diff"; fi
    # the newest report only: earlier ones were dealt with, or are repeated in it
    gh api "repos/$GH_REPO/issues/$pr/comments" --paginate --jq '.[] | select(.user.login == "github-actions[bot]" and (.body | startswith("## Factory"))) | @base64' \
      | tail -1 | base64 --decode > "$dir/feedback.md"
  fi
  ls -R "$dir"
}

BUILD_SCHEMA='{"type":"object","properties":{"status":{"type":"string","enum":["done","blocked"]},"title":{"type":"string"},"summary":{"type":"string"},"try_it":{"type":"string"}},"required":["status","title","summary","try_it"]}'
REVIEW_SCHEMA='{"type":"object","properties":{"verdict":{"type":"string","enum":["approve","changes"]},"summary":{"type":"string"},"findings":{"type":"array","items":{"type":"object","properties":{"severity":{"type":"string","enum":["blocking","minor"]},"file":{"type":"string"},"problem":{"type":"string"},"fix":{"type":"string"}},"required":["severity","file","problem","fix"]}}},"required":["verdict","summary","findings"]}'

# claude build|review <context folder> <result.json>: no token but Claude's own. What it prints stays out of the public log.
run_claude() {
  local job=$1 dir=$2 result=$3 schema turns extra raw
  raw=$(mktemp)
  if [[ "$job" == build ]]; then
    schema=$BUILD_SCHEMA; turns=200
    extra=(--tools "Read,Edit,Write,Glob,Grep,Bash" --add-dir "$dir" --add-dir "$WEETBIX_TRY_DIR"
      --allowedTools "Read,Glob,Grep,Edit(weetbix/**),Edit(.github/README.md),Bash(sh weetbix/try.sh),Bash(sh weetbix/try.sh *),Bash(git diff *),Bash(git status *),Bash(git log *),Bash(git show *),Bash(git grep *),Bash(node --check *)")
  else
    schema=$REVIEW_SCHEMA; turns=80
    extra=(--tools "Read,Glob,Grep" --add-dir "$dir" --allowedTools "Read,Glob,Grep")
  fi
  { cat "$HERE/$job.md"; printf '\n---\n\nContext folder: %s\n' "$dir"; [[ "$job" == review ]] || printf 'Mode: %s\nRepository, where you edit: %s\nTry folder, a copy only to read: %s\n' "$MODE" "$PWD" "$WEETBIX_TRY_DIR"; } > "$raw.prompt"
  # try.sh takes minutes; the credentials are kept from the commands Claude runs
  BASH_DEFAULT_TIMEOUT_MS=1800000 BASH_MAX_TIMEOUT_MS=1800000 CLAUDE_CODE_SUBPROCESS_ENV_SCRUB=1 \
    claude -p --output-format json --json-schema "$schema" --max-turns "$turns" --permission-mode dontAsk --setting-sources user \
      --strict-mcp-config --no-session-persistence "${extra[@]}" < "$raw.prompt" > "$raw" 2> "$raw.err" || echo "claude ended with exit code $?"
  jq -r '"turns: \(.num_turns // "?"), ended: \(.subtype // "?"), refused: \([.permission_denials // [] | .[] | .tool_name + " " + ((.tool_input.file_path // .tool_input.command // "") | split("\n")[0] | .[:80])] | join("; "))" + (if .is_error then "\nerror: \(.result // "?" | tostring | .[:300])" else "" end)' "$raw" 2>/dev/null || echo "claude gave no result"
  jq -e '.structured_output // empty' "$raw" > "$result" 2>/dev/null || { rm -f "$result"; echo "no answer in the expected form"; }
  rm -f "$raw" "$raw.prompt" "$raw.err"
}

# guard <from> <to>: why only the owner may merge this change, if so
guard() {
  local path
  while read -r path; do
    case "$path" in
      weetbix/build.sh|weetbix/copy.sh|weetbix/try.sh|weetbix/version.mjs|weetbix/developer-id.pem) echo "- It changes \`$path\`, which signs or publishes the app.";;
      weetbix/*|.github/README.md) ;;
      *) echo "- It changes \`$path\`. Only \`weetbix/\` and the fork's README may change, or syncing with Yogurt breaks.";;
    esac
  done < <(git -c core.quotePath=false diff --name-only --no-renames "$1" "$2")
  if [[ "$(git show "$1:weetbix/config.json" | jq -S 'del(.autoRecord)')" != "$(git show "$2:weetbix/config.json" | jq -S 'del(.autoRecord)')" ]]; then
    echo "- It changes the app's identity in \`weetbix/config.json\`."
  fi
  git diff --name-only --no-renames --diff-filter=D "$1" "$2" -- 'weetbix/*.spec.ts' | sed 's/.*/- It deletes the check `&`./'
  git diff --raw --no-renames "$1" "$2" | awk '$2 == "120000" || $2 == "160000" { print "- It adds a link instead of a file."; exit }'
}

# submit <folder with result.json and change.patch>: from a checkout of the main it was built on. In resume mode there is
# nothing to push, only the pull request to look over again.
submit() {
  local dir=$1 status title issue reasons pr=${PR:-} sha=${SHA:-}
  if [[ "$MODE" == resume ]]; then
    out status=done
    reasons=$(guard "$(git merge-base origin/main "$sha")" "$sha")
  else
    status=$(jq -r '.status // empty' "$dir/result.json" 2>/dev/null || true)
    out "status=${status:-none}"
    [[ "$status" == "done" ]] || { echo "Nothing to submit (${status:-no answer})"; return 0; }
    if [[ ! -s "$dir/change.patch" ]]; then out empty=true; echo "It changed nothing"; return 0; fi
    (( $(wc -c < "$dir/change.patch") < 1000000 )) || { echo "the patch is over 1 MB" >&2; exit 1; }
    git apply --index --whitespace=nowarn "$dir/change.patch"

    title=$(jq -r .title "$dir/result.json" | tr -d '\r' | tr '\n' ' ' | cut -c1-100)
    issue=$(gh issue view "$ISSUE" --json number,title --jq '"#\(.number) - \(.title)"')
    git config user.name 'github-actions[bot]'
    git config user.email '41898282+github-actions[bot]@users.noreply.github.com'
    git commit -q -m "$title" -m "For $issue"
    sha=$(git rev-parse HEAD)
    reasons=$(guard HEAD~1 HEAD)
    if grep -qF 'Only `weetbix/`' <<<"$reasons"; then
      # it may hold a workflow, which must not even reach a branch
      sha=""
    else
      jq -r --arg issue "$issue" '"Closes \($issue)\n\n\(.summary)\n\n**Try it:** \(.try_it)"' "$dir/result.json" > "$dir/body.md"
      git push -q --force "https://x-access-token:$GH_TOKEN@github.com/$GH_REPO.git" "HEAD:refs/heads/factory/issue-$ISSUE"
      read -r pr _ <<<"$(open_pr)" || true
      if [[ -n "${pr:-}" ]]; then gh pr edit "$pr" --title "$title" --body-file "$dir/body.md" >/dev/null
      else
        gh pr create --base main --head "factory/issue-$ISSUE" --label factory --title "$title" --body-file "$dir/body.md" >/dev/null
        read -r pr _ <<<"$(open_pr)"
      fi
    fi
  fi
  out "pr=$pr"; out "sha=$sha"
  if [[ -n "$reasons" ]]; then { echo "owner<<END_OF_REASONS"; echo "$reasons"; echo END_OF_REASONS; } >> "${GITHUB_OUTPUT:-/dev/null}"; fi
  echo "Pull request ${pr:-none}, commit ${sha:-not pushed}"
}

to_owner() {
  gh issue edit "$ISSUE" --remove-label factory:working --add-label factory:needs-you >/dev/null
  comment "$(printf '<!-- factory:end -->\n**Factory: over to you.**\n\n%s\n\nReply here and it carries on from your answer. [Log](%s)' "$1" "$RUN_URL")"
  echo "Handed to the owner"
}
try_later() {
  local n; n=$(marks retry)
  if (( n >= MAX_RETRIES )); then to_owner "Claude stopped without an answer $n times on this issue."; return; fi
  gh issue edit "$ISSUE" --remove-label factory:working --add-label factory:waiting >/dev/null
  comment "$(printf '<!-- factory:retry -->\nFactory: Claude stopped without an answer, most likely a usage limit. It tries again within about an hour (%s of %s). [Log](%s)' "$((n + 1))" "$MAX_RETRIES" "$RUN_URL")"
}
send_back() {
  local n; n=$(marks repair)
  if (( n >= MAX_REPAIRS )); then to_owner "$(printf 'It still has problems after %s repairs, in %s.\n\n%s' "$n" "$(pr_name)" "$1")"; return; fi
  gh pr comment "$PR" --body "$(printf '## Factory: changes needed\n<!-- factory:rejected %s -->\n\n%s\n\n[Log](%s)' "$SHA" "$1" "$RUN_URL")" >/dev/null
  comment "$(printf '<!-- factory:repair -->\nFactory: %s needs changes, so it is being repaired (%s of %s).' "$(pr_name)" "$((n + 1))" "$MAX_REPAIRS")"
  gh workflow run weetbix-factory.yml --ref main -f issue="$ISSUE"
}
incident() {
  to_owner "$(printf '%s was merged, but no new version came out of it. %s' "$(pr_name)" "$1")"
  gh issue create --title "Factory: the release after pull request $PR failed" --label factory:incident --body \
    "$(printf '%s was merged, but no new version came out of it.\n\n%s\n\nThe version you have keeps working. Nothing new starts until this issue is closed. To undo the change, revert that pull request.' "$(pr_name)" "$1")" >/dev/null
  exit 1
}

# the release run started on main since $1, if any
release_run() { gh run list --workflow weetbix-release.yml --branch main --limit 10 --json databaseId,createdAt --jq "[.[] | select(.createdAt >= \"$1\")] | .[0].databaseId // empty"; }

release() {
  local since id="" next conclusion url tag i
  since=$(date -u +%Y-%m-%dT%H:%M:%SZ)
  # a merge made with the workflow's token starts no workflow by itself
  gh workflow run weetbix-release.yml --ref main
  for i in $(seq 1 15); do sleep "$POLL"; id=$(release_run "$since"); [[ -z "$id" ]] || break; done
  [[ -n "$id" ]] || incident "The release never started."
  while :; do
    until [[ "$(gh run view "$id" --json status --jq .status)" == completed ]]; do sleep "$POLL"; done
    conclusion=$(gh run view "$id" --json conclusion --jq .conclusion)
    # a push to main in the meantime replaces it with a newer one, which has this change too
    [[ "$conclusion" == cancelled ]] || break
    sleep "$POLL"; next=$(release_run "$since"); [[ -n "$next" && "$next" != "$id" ]] || break; id=$next
  done
  url="https://github.com/$GH_REPO/actions/runs/$id"
  [[ "$conclusion" == success ]] || incident "The [release run]($url) ended with: $conclusion."
  # the run also succeeds when a signing secret is missing, with nothing published
  tag=$(gh release view --json tagName,publishedAt,assets --jq "select(.publishedAt >= \"$since\" and ([.assets[].name] | contains([\"latest-mac.yml\", \"Weetbix-mac-arm64.zip\", \"Weetbix-mac-arm64.dmg\"]))) | .tagName")
  [[ -n "$tag" ]] || incident "The [release run]($url) succeeded, but the newest release isn't a complete new one."
  gh issue edit "$ISSUE" --remove-label factory:working --add-label factory:shipped >/dev/null
  comment "$(printf '<!-- factory:end -->\n**Shipped in [Weetbix %s](https://github.com/%s/releases/tag/%s)**, with %s.\n\n%s\n\nWeetbix looks for updates about once a day and installs them when you quit. Not right? Reopen this issue and say what is wrong.' \
    "${tag#v}" "$GH_REPO" "$tag" "$(pr_name)" "$(gh pr view "$PR" --json body --jq '.body | split("**Try it:** ")[1] // "" | if . == "" then "" else "**Try it:** " + . end')")"
  gh issue close "$ISSUE" --reason completed >/dev/null
  echo "Shipped $tag"
}

# finish <build folder> <check folder> <review folder>
finish() {
  local verdict report state i
  [[ "$SUBMIT" == success ]] || { to_owner "The factory itself failed before there was a change to check."; return; }
  case "$STATUS" in
    none) try_later; return;;
    blocked) to_owner "$(jq -r .summary "$1/result.json")"; return;;
  esac
  if [[ "$EMPTY" == true ]]; then to_owner "$(printf 'It finished without changing anything.\n\n%s' "$(jq -r .summary "$1/result.json")")"; return; fi
  if [[ -n "$OWNER_ONLY" && -z "$SHA" ]]; then to_owner "$(printf 'The change was not used:\n\n%s' "$OWNER_ONLY")"; return; fi
  if [[ "$CHECK" == failure ]]; then
    send_back "$(printf 'The checks did not pass (`sh weetbix/try.sh`). The end of their output:\n\n```\n%s\n```' \
      "$(tail -c 12000 "$2/check.log" 2>/dev/null || echo 'There is no output: the check could not start.')")"
    return
  fi
  [[ "$CHECK" == success ]] || { to_owner "The checks on $(pr_name) did not finish."; return; }
  if [[ -n "$OWNER_ONLY" ]]; then
    to_owner "$(printf 'The checks passed, but only you can merge %s:\n\n%s\n\nMerging it yourself starts the release.' "$(pr_name)" "$OWNER_ONLY")"
    return
  fi
  verdict=$(jq -r '.verdict // empty' "$3/result.json" 2>/dev/null || true)
  [[ -n "$verdict" ]] || { try_later; return; }
  report=$(jq -r '.summary + "\n\n" + ([.findings[] | "- **\(.severity)** `\(.file)`: \(.problem) Fix: \(.fix)"] | join("\n"))' "$3/result.json")
  if [[ "$verdict" != approve ]] || jq -e '.findings | any(.severity == "blocking")' "$3/result.json" >/dev/null; then send_back "$report"; return; fi

  gh pr comment "$PR" --body "$(printf '## Factory: approved\n\n%s\n\nReviewed at %s.' "$report" "$SHA")" >/dev/null
  # only the exact commit that was checked and reviewed
  if ! gh pr merge "$PR" --squash --delete-branch --match-head-commit "$SHA"; then
    for i in $(seq 1 12); do state=$(gh pr view "$PR" --json mergeable --jq .mergeable); [[ "$state" == UNKNOWN ]] || break; sleep "$POLL"; done
    if [[ "$state" == CONFLICTING ]]; then send_back "main changed in the meantime and conflicts with this. Apply the change again on top of it."
    else to_owner "$(pr_name) was approved, but GitHub would not merge it."; fi
    return
  fi
  release
}

sweep() {
  local busy next
  [[ "${FACTORY_ENABLED:-}" == true ]] || { echo "switched off"; return; }
  busy=$(gh run list --workflow weetbix-factory.yml --limit 30 --json status --jq '[.[] | select(.status != "completed")] | length')
  (( busy == 0 )) || { echo "the factory is busy"; return; }
  # nothing is running, so an issue still marked as being worked on was dropped halfway
  for ISSUE in $(gh issue list --state open --label factory:working --json number --jq '.[].number'); do
    to_owner "The run working on this stopped halfway."
  done
  (( $(gh issue list --state open --label factory:incident --json number --jq length) == 0 )) || { echo "an incident is open"; return; }
  next=$(gh issue list --state open --label factory:waiting --json number --jq 'sort_by(.number) | .[0].number // empty')
  [[ -n "$next" ]] || { echo "nothing is waiting"; return; }
  gh workflow run weetbix-factory.yml --ref main -f issue="$next"
  echo "Started #$next"
}

command=${1:?}; shift
case "$command" in
  gate|context|submit|finish|sweep) "$command" "$@";;
  claude) run_claude "$@";;
  *) echo "unknown step $command" >&2; exit 1;;
esac
