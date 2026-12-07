# GitHub — where the code lives

One-liner: *"GitHub stores your project's code. Claude creates projects (repos) there, proposes changes (pull requests), and adds them."*

## 0. Leftovers (from preflight)

- `GH_TOKEN` / `GITHUB_TOKEN` set in a shell file → `gh auth login` refuses to run and the check stays ❌. Offer to comment the line out (their OK), then they open a new Terminal window.
- Old account stored: ask "keep using `<old>`?" If yes, they just log in again with it. If no, `gh auth logout -h github.com -u <old>` (their OK).
- The check uses `gh auth status --active`, so a dead second account doesn't block it.

## 1. Account

Have an account → have them sign in at https://github.com/login to make sure they know the password.

New:
> Go to https://github.com/signup, sign up with your personal email, pick a username you're happy to show in links, verify your email. When GitHub asks for two-factor authentication, choose **passkey** (Touch ID — easiest) and save the recovery codes in Notes or your password manager. Reply *done* with your username.

## 2. Log the Mac in (they run it)

> In a **new Terminal window** paste:
> ```
> gh auth login --hostname github.com --git-protocol https --web
> ```
> - *"Authenticate Git with your GitHub credentials?"* → **Y**, Enter.
> - It shows a code like `ABCD-1234`. Press Enter, sign in, type the code, click **Authorize**.
> - When it says "Logged in as …", reply *done*.

Then you: `gh auth setup-git` and `bash ~/.config/ai-builder/bin/check_setup.sh github`. Record: `state.mjs set github.username <login>`.

## 3. Git identity (ask before changing)

Show the current `git config --global user.name/email`. Suggest GitHub's private no-reply email so their personal address isn't published:

```bash
GH_ID=$(gh api user --jq .id); GH_LOGIN=$(gh api user --jq .login)
echo "Suggested: $(gh api user --jq '.name // .login') <${GH_ID}+${GH_LOGIN}@users.noreply.github.com>"
```

Only after they say yes:

```bash
git config --global user.name "<name>"
git config --global user.email "<GH_ID>+<GH_LOGIN>@users.noreply.github.com"
git config --global init.defaultBranch main
```

If they'd rather keep a work email, keep it. (The setup window offers this as a button.)

## Optional

- Deleting repos from Claude: off by default. If wanted: `gh auth refresh -h github.com -s delete_repo` (they run it).
- Claude Code on the web / GitHub Actions: `/install-github-app` in Claude Code. Not needed for local work.
