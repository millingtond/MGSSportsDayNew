# MGS Sports Day — Event‑Day Runbook

The one‑page plan for running the day. (For *testing* the platform beforehand, see [TESTING.md](TESTING.md).)

| App | URL | Who holds it |
|---|---|---|
| **Scoreboard** | `mgssportsday-55624.web.app` (add `?kiosk=1` on the big screen) | On the projector / big screen |
| **Entry** | `mgssportsday-entry.web.app` (prefects scan a QR — no typing the URL) | Prefects' phones at each station |
| **Admin** | `mgssportsday-admin.web.app` | The results tent (laptop/tablet) |

**The golden rule:** *nothing scores until the tent presses Commit, and standings are always re‑derived from the committed results.* So you can never "break" the table — any mistake is fixed by correcting the result, and the board recomputes itself.

---

## ✅ T‑minus: pre‑flight (the day before / that morning)

Admin → **Pre-flight** checks most of this list for you (season, date, timetable, roster, codes covering every event, leftovers from rehearsals, standings, board mode, admins). Get it to **All set**, then do the rest by hand.


- [ ] **Wipe the test data.** Admin → **Config → Danger zone → Reset season**. The board should go blank (0 of 100). *(Reset keeps station access codes, so printed QR cards survive it.)*
- [ ] **Board is Live.** Admin → **Dashboard** → confirm the status strip says *Board is LIVE* (not Suspense).
- [ ] **Add your helpers as admins.** Admin → **Admins** → add each tent helper's email (they each create an account first, then you add them).
- [ ] **Generate a code per station.** Admin → **Access codes** → one per marshal point (e.g. `100m‑Finish`, `Long‑Jump`), scoped to that station's event(s), `maxMints` = how many phones share it. **Print the QR cards.** Delete any leftover test codes.
- [ ] **Print the paper backups.** `print/backup-by-station.pdf` — give each marshal **their event's sheets** as a Plan B. (Regenerate with `pnpm sheets` if you changed the roster.)
- [ ] **Put the board up.** Open the scoreboard with `?kiosk=1`, press **F11** (full‑screen), and set the display to **never sleep**.
- [ ] **One live rehearsal result.** Make a separate **Rehearsal** code (so no station card loses a phone slot), have one phone scan it → submit a result → tent commits → watch the board move. Then **Reset season** once more so you start clean, and **delete the Rehearsal code** (that also signs out the phone that used it). The station codes and their printed cards are untouched.

---

## 👥 Who does what

- **Prefects (trackside):** scan their station QR → tap their name once → after each race, tap the forms **in finishing order** → **Submit**. At **field events** they type each form's best distance or height instead, and the app works out the places (equal marks share a place); *Tap the order* is still there if they prefer. It says *Saved* instantly, even with no signal, and syncs itself. *If their phone is dead or won't scan: write on the paper sheet and walk it to the tent.*
- **Results tent (admin):** work the **Review Queue** — green/agreed results commit in one tap (or press **C** to commit all agreed); red **conflicts** show a diff, pick the right one. With two or more tent laptops, a result someone else is amending, committing or editing shows **👀 Sam is amending this**: leave it to them. Type **paper sheets** in via **Contests**. Enter record marks. Keep an eye on the status strip, and glance at **Tent health** now and then: it lists every station with when it was last heard from, and puts any station with an **overdue** race (or gone **quiet** for 20+ minutes with races still to come) at the top.
- **Announcer (optional):** Admin → **Announcer** on a laptop or tablet by the PA. Each committed result appears as a script to read out; it moves to the newest one on its own. Set how awkward form names are said under **Config → Forms → Say it as…**.
- **Board operator:** runs the scoreboard, and works the **Suspense → Reveal** kill‑switch around announcements.

---

## 🎬 Run of show

1. **Events run.** Prefects submit after each race; the tent commits from the Queue; the board moves live.
2. **Keep the queue drained.** Commit agreed results as they land (keyboard: **J/K** to move, **Enter** to commit, **C** for all‑agreed). Don't let a backlog build before announcements.
3. **Before the final announcements** (e.g. before the relays, or before prize‑giving):
   1. Drain the queue and ask every tent laptop to **stop committing**.
   2. Glance at the Dashboard: it should say the standings are **up to date**. If it doesn't, press **♻️ Recompute now** and wait for *"Standings recomputed."* (Laptops committing at the same moment can no longer leave the board a result behind: each recompute waits for the others.)
   3. Admin → **Dashboard → Suspense**. The public board hides the live result so the winner stays a secret.
4. **The reveal.** Every commit made during Suspense updates the standings as usual, so there's nothing to recompute first. Then, when you're ready to announce: **Reveal Champions** → the board plays the champion animation with confetti. **Go Live** afterwards to return to normal.

---

## 🔧 If something goes wrong (quick reference)

| Problem | What to do |
|---|---|
| **A prefect's phone has no signal** | Nothing to do — their result saved on the phone and syncs automatically when signal returns. The phone shows a "↻ N to sync" pill until it does. |
| **A phone is dead / won't scan** | Use the **paper sheet** for that event; a tent helper types it into **Contests** (pick the cell → type the order → Commit). Identical result. |
| **Two prefects entered the same race differently** | It shows in the Queue as a red **Conflict** with the differing positions highlighted — pick the correct submission and commit it. |
| **A result was committed wrong** | Admin → **Contests** → open that cell → **Edit/correct** → fix the order → give a reason → Commit. The board re‑derives instantly; the old version is kept in the audit log. |
| **A record needs entering** | Admin → **Records** (or type the winner's mark when committing) → enter the time/distance → it auto‑checks against the standing record and flags **equals/beats**. |
| **The big screen froze** | It auto‑reloads if data stops arriving. If not, just **refresh the page** (the board is read‑only — refreshing loses nothing). |
| **A station code leaked / wrong people using it** | Admin → **Access codes** → **disable** that code. Phones signed in with it are refused on their very next submission. Issue a fresh code. |
| **A station has gone quiet / a race is overdue** | Admin → **Tent health** shows which station and which races. Its phone may have lost signal (results will sync when it returns) or run flat: send a runner, and use the paper sheet if needed. |
| **The tent laptop drops offline** | The status strip turns to **⚠ Offline — reconnecting** — *stop committing* until it says **Live data** again, so you're not acting on stale info. |
| **The running order changes** (a race moved, two swapped, one cancelled) | Admin → **Schedule → ✎ Edit timetable**: change the time, take the row out, or add one (lunch, prize-giving), then **Save timetable**. Every board, the overdue list and Tent health follow at once. If the whole day is just late, use **Running behind** instead. |
| **Spectators need to know something** (a race moved, lost property) | Admin → **Dashboard → 📣 Notice on the public board**. It shows on every scoreboard, the big screen and the Suspense screen until you **Clear** it. It's public: keep it to public information. (For prefects only, use **📢 Message all prefects** in the Review Queue.) |
| **The board looks a result behind** | Admin → **Dashboard → ♻️ Recompute now**. Safe to press any time — it re‑derives the whole table from the committed results. |
| **You need to start completely fresh** | Admin → **Config → Danger zone → Reset season**. Wipes all results/submissions and the audit log, reseeds a blank season, sets the board back to Live. Station access codes are **kept**, so the printed QR cards keep working. |

---

## 🏁 After the event

- Leave the board on **Reveal** for as long as you like for photos.
- The **audit log** (Admin → Audit) is the full record of every commit, correction and void for sign‑off.
- Nothing else to do — there's no "save" step; the committed results *are* the record.

---

## 🗄️ Data safety (set up once; Daniel runs these)

**Retention (GDPR).** Prefect submissions (prefect name, device id) and the audit log are deleted
automatically **365 days** after they were made, by a Firestore TTL policy on their `expireAt` field.
Committed results, standings, records and the Hall of Fame are kept. To switch it on:

1. Deploy the policy: `firebase deploy --only firestore:indexes --account danmill72@gmail.com --project mgssportsday-55624`
   (it lives in `firestore.indexes.json`; Firestore takes a few minutes to build it).
2. Admin → **Config → Data retention → Apply to older records**, once, so submissions and audit entries
   written before this existed get a deletion date too. Anything already over a year old goes within a day.

Download the audit log (Admin → Audit) before it expires if you want to keep a copy for sign-off.

**Backups.** Firestore keeps nothing by itself. Turn on both (they cost pennies at this size):

```powershell
# Point-in-time recovery: roll back to any minute in the last 7 days
gcloud firestore databases update --database="(default)" --enable-pitr --project mgssportsday-55624
# Weekly backup, kept for 14 weeks (covers the run-up to the day and the weeks after it)
gcloud firestore backups schedules create --database="(default)" --recurrence=weekly --day-of-week=SUN --retention=14w --project mgssportsday-55624
```

To restore, `gcloud firestore databases restore` creates a *new* database from a backup; copy back
what you need from there. The admin's **Export** and **Back up submissions** downloads are still
the quickest copy to take on the day itself.

---

## 🗓️ New season (once a year, after Sports Day)

Rolling 2026 → 2027 takes one data edit, one button and one one-line code change. Deploys are by Daniel.

1. **Confirm the forms.** In `tools/seed/src/data.ts` → `SEASON_ROSTERS['2027']`, replace the Year 9
   placeholders (`TBC1`–`TBC8`) with the real tutor pairs, and check Year 10 (assumed to be the 2026
   Year 9 pairs) and the date. Delete the `provisional` line. Commit, push, deploy the functions.
2. **Prepare the season.** Admin → Dashboard → **🗓️ Seasons** → *Prepare 2027* (type `START 2027`).
   This creates 2027, carries every record broken in 2026 forward as the new standing record, and
   **archives 2026**. From then on, 2026's results can't be committed, corrected or voided. Its board
   stays exactly as it was, and the public boards still show 2026.
3. **Rehearse.** Open all three apps with `?season=2027` (the DRY RUN stripe shows). Afterwards, reset
   2027 from Admin → Config while still on `?season=2027`. A reset keeps the carried-forward records.
4. **Go live.** Change `SEASON_ID` in `packages/config-types/src/index.ts` to `'2027'` (the only place
   it lives). Run the gates, commit, push, then deploy hosting and functions. Then Admin → Dashboard →
   **Recompute**. Every app, label and printout now says 2027.
5. **Codes and admins.** Station QR codes are not tied to a season, so they keep working. Disable any
   you no longer want, and print new ones if the stations changed.

If the 2027 season ever needs rebuilding from scratch, repeat step 2. It asks you to type
`REBUILD 2027` and wipes 2027 only.

