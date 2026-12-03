# Sleigh Run — RLB Digital Christmas Challenge

A draw-the-road Christmas game. Pure HTML/JS: no build step, no server.

## 1. Put the game online (GitHub Pages, ~3 min, website only)
1. Go to github.com/new → name it `sleigh-run` → **Public** → Create repository.
2. Click **uploading an existing file** → drag in every file from this folder → **Commit changes**.
3. **Settings → Pages** → Source: *Deploy from a branch* → Branch: `main`, folder `/ (root)` → **Save**.
4. After about a minute the game is live at `https://<your-username>.github.io/sleigh-run/`. Share that link.

The game works straight away. Without step 2 below, each player only sees their own scores.

## 2. Turn on the team leaderboard (Google Sheet, ~5 min, copy-paste)
1. Open sheets.new (a new Google Sheet) and name it "Sleigh Run scores".
2. **Extensions → Apps Script** → delete what's there → paste all of `leaderboard-google-sheet.gs` → Save.
3. **Deploy → New deployment** → gear icon → **Web app**. Execute as: **Me**. Who has access: **Anyone** → Deploy → authorise with your Google account.
4. Copy the **Web app URL** (ends in `/exec`).
5. On GitHub, open `config.js` → pencil icon → paste the URL between the quotes → **Commit changes**.
   Within a minute the leaderboard is live for everyone.

Scores appear in the sheet's **Scores** tab. Delete a row there to remove a player.
If you edit the script later, use **Deploy → Manage deployments → Edit → New version** so the URL stays the same.

## Good to know
- The repo is public, so anyone with the link can play. That's fine for a team game, but don't put anything private in it.
- The leaderboard recomputes totals from per-level bests and caps them, so silly numbers can't be posted. Scores never go down.
- Each browser gets its own player id, so the same person on a new device starts fresh.
