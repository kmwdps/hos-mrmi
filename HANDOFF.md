# Handoff — MRMI Patient Tracking (hos-mrmi)

_Last updated: 2026-12-22_

MRMI = Mass casualty / Major incident drill (hospital disaster drill). This webapp tracks each patient by the number on their drill card as they move between hospital points, in realtime, on iPads, phones and computers. A first live drill with about 3 hospitals and 30–40 devices is planned for 2026-12-23, 09:30–14:00 (Thai time).

## Current Status
- **Done and checked on the live site** (https://hos-mrmi.web.app, test PIN `000000test`, data cleaned up afterwards):
  - PIN login, register, realtime Firestore sync. Data survives a reload.
  - OR bed capacity setting.
  - Log event tab: add, then reload shows the entry, then delete.
  - Clear Patient Data and Clear All Data.
  - RMC page reading 2 PINs at once.
  - Bed reservation: book, then move in, and the booking clears.
  - Key-event buttons with the plan status shown in both the main app and RMC.
- **Done but checked in local demo mode only** (browser with iPad 1180×820 and phone 375×812 viewports):
  - **Points (tabs):** Triage, ER, OR, Post-op, ICU, Burn unit, Ward (13 sub-wards), D/C, Dead. Then the Summary tab and the Log event tab.
  - **Register:** type MI / non-MI / Refer, No., sex, age, triage colour, arrival time.
  - **Patient sheet:**
    - Two-step move: tap a destination, then press "ย้าย → X".
    - Editable move time.
    - Ward sub-ward dropdown.
    - Bed booking (OR / Post-op / ICU / Burn).
    - Dx, re-triage, editable timeline, delete.
  - **Lists:** newest arrival to a point is shown top-left.
  - **Beds:** OR, Post-op, ICU, Burn and each sub-ward each have max beds plus existing (pre-drill) patients. Free beds = max − existing − drill patients − bookings.
  - **Summary:** fits one screen on iPad landscape and desktop, with MI / non-MI splits everywhere. The free-bed label column is wide enough for "Burn unit" (it used to overlap the number).
  - **Hospital capability dialog ("ศักยภาพ รพ."):**
    - Specialty table based on MRMI Provider Course Table III. Every row can be renamed, added or deleted.
    - Text sections from Emergency department to Other resources.
    - The hospital name also shows in the header after the PIN.
  - **Plan status:** key-event buttons in Log event: รับแจ้งเหตุ, จัดตั้ง HCG, Green / Yellow / Red alert, ปิดแผน. The status ("HCG ✓" plus alert level, or "ปิดแผน") shows in the header after the hospital name. On phones it sits on a second header line.
  - **Header Menu:** ออก (exit), Clear Patient Data, Clear All Data. Both clears need an OK and then typing the PIN.
  - **Exports:** Export log (one row per case) and Export เหตุการณ์ (events) as CSV.
  - **RMC page** (`/rmc.html`):
    - Read-only board for several PINs with cross-hospital totals.
    - Per-hospital plan status, beds and bookings.
    - Read-only capability view.
- **In progress / pending:** none.
- **Not verified:**
  - Physical iPads or phones.
  - Many devices syncing at once.
  - Offline-then-reconnect.
  - CSV download on iPad.
  - Load under real drill traffic.
- **Blocked / waiting on:** none. The user checked Firebase usage on 2026-12-22 evening and the free plan looks sufficient, so Blaze is not needed for now (see Key Decisions).

## Where Things Are
- **Code / repo:** https://github.com/kmwdps/hos-mrmi, branch `main`. Local copy at `/Users/kmw/Documents/app-coding/hos-mrmi`.
- **Live:**
  - Main app: https://hos-mrmi.web.app
  - RMC page: https://hos-mrmi.web.app/rmc.html
  - Firebase project id `hos-mrmi`, Spark (free) plan.
  - Firestore region `asia-southeast1` (Singapore). It cannot be changed.
- **Credentials and secrets:**
  - **Firebase web config:** `public/firebase-config.js`. Not a secret: access is controlled by `firestore.rules`.
  - **Firebase CLI login:** belongs to the Google account that owns the project. Run `firebase login` if `firebase login:list` shows none.
  - **GitHub push:**
    - Uses SSH key `~/.ssh/id_ed25519_kmwdps` through host alias `github-kmwdps` in `~/.ssh/config`.
    - The remote is `git@github-kmwdps:kmwdps/hos-mrmi.git`.
    - The key is registered on the kmwdps GitHub account as "Mac hos-mrmi".
- **Other docs:**
  - `STRUCTURE.md`: files, data model, every derived rule.
  - `README.md`: usage and setup, in Thai. Not updated since the first version.
- **Source material:** the capability headings come from the user's file "MRMI Provider Course.pdf", pages 12–13, Major City section. The file is not in the repo.

## Key Decisions & Why
- **Static single-page app + Firebase Firestore, no build step.**
  - Reason: realtime sync, offline cache, free hosting, no server to run.
  - Rejected: a laptop LAN server, which someone would have to run during the drill. The user's DigitalOcean droplet was also discussed. Moving to it would mean self-hosting a database such as PocketBase, rewriting only `public/store.js`, and maintaining the server ourselves. Deferred: only worth it for regular multi-hospital use.
- **PIN = Firestore path segment** (`events/{PIN}/...`), with anonymous auth.
  - Reason: the user wanted PIN-only access.
  - Rules block listing events, so a PIN must be known to read its data. Anyone with the PIN can read and write that event.
  - Each hospital uses its own PIN.
- **No names or HN (hospital number) stored.** Only card No., sex, age and Dx. Reason: minimise exposure under the Thai data protection law (PDPA).
- **"Examined" = current point ≠ Triage.** The user's rule.
- **Summary colour tiles and the point table count MI only.** Beds, cumulative OR, deaths and every point tab show an MI / non-MI split. Reason: drill metrics should reflect the incident while non-MI cases stay visible.
- **Ward sub-wards and "existing patients" counts.** Reason: real beds are partly occupied before a drill.
- **Bed bookings count against free beds.**
  - A booking is used up when the patient arrives at that point.
  - All bookings are dropped on a move to Ward, D/C or Dead. The user's rule: leaving OR for Ward means ICU or Burn is no longer needed.
- **Two-step move (pick, then press "ย้าย").** Reason: the user reported accidental moves from a single tap.
- **Hospital capability is free text in `settings/capacity.hospital`.**
  - Headings come from the course's Table III. Rows are fully editable. Values are blank for each hospital to fill in.
  - Primary care, Ambulances, regional Helicopters, Rescue, Police and Military were left out at the user's request.
- **Plan status is derived from typed log entries.**
  - The entry type is one of notify, hsg, green, yellow, red, close. `planStatus()` replays them by time.
  - ปิดแผน resets the status. A later alert or HCG reopens it.
  - Reason: it keeps a single source of truth (the event log), and deleting a mistaken entry fixes the status.
  - The internal type key for the HCG event is still `hsg`: the label was renamed from HSG to HCG after it shipped, and the key was kept so existing entries still work.
- **RMC is a separate read-only page.**
  - Reason: built the night before a live drill, so it must not risk the main app.
  - Read-only is by UI only. Enforcing it would need separate view and edit codes plus new rules. Deferred.
- **Clear actions need two confirmations** (OK, then type the PIN). They live in the header Menu.
- **Times are shown and entered as HH:MM only.** Stored as epoch ms. A time more than 1 hour in the future is treated as the previous day.
- **Stay on the free Spark plan for the 2026-12-23 drill.**
  - Reason: Firebase console → Usage on 2026-12-22 evening, about 4 hours into the quota day that covers the drill, showed 3.2k of 50k reads, 549 of 20k writes and 25 of 20k deletes. That leaves ~46.8k reads against an estimated 30–35k for the drill.
  - Rejected for now: Blaze (pay-as-you-go). It keeps the same free amounts and bills only beyond them, but needs a card. The user can switch any time in the console. Set a budget alert if so, which warns only and does not cap spending.
- **Firestore region Singapore** (the user's choice over Bangkok). Gemini and Analytics are disabled on the project.

## Watch Out / Do Not
- **Free-plan (Spark) quotas are daily:** 50,000 reads, 20,000 writes, 20,000 deletes.
  - The daily reset is midnight US Pacific time. In December that is **15:00 Thai time**, so the whole 2026-12-23 drill (09:30–14:00) falls in one quota day. That day started at 15:00 on 2026-12-22.
  - Every write is read once by every device open on that PIN, and RMC screens count on every PIN they watch.
  - Writes count 1 per saved change: register, move, Dx, re-triage, a booking, a log entry, each ＋/− tap on a bed count, each capability field. Deletes are counted separately. Estimate for the drill: ~1,000–1,400 writes for 200 patients, under ~2,000 in all.
  - Each write is then read once by every device open on that PIN, so reads, not writes, run out first.
  - Set bed counts by typing the number instead of tapping ＋ many times, and do it before the drill starts.
  - Hosting downloads are 10 GB per month (not per day); 8.7 MB was used by 2026-12-22.
  - My estimate for 3 PINs × ~13 devices × <200 patients is ~30–35k reads. This is an estimate, not measured.
  - If the quota is exceeded, devices keep working locally but stop syncing until the reset.
  - Mitigations: one PIN per hospital, and watch Firebase console → Firestore → Usage during the drill. Or switch to Blaze, which needs the user to add a card.
- **Duplicated logic in `public/rmc.js`:** counting rules, `capOf`, `hcRows`, `planStatus`. Keep them in sync with `public/app.js`.
- **Local testing:**
  - With the real config, local runs hit live Firestore. Use a copy of `public/` with `apiKey: "YOUR_API_KEY"` for DEMO mode (localStorage, single device).
  - macOS blocks the preview tool's server from reading `~/Documents`, so serve that copy from a scratch folder.
  - The browser caches JS between local reloads: force a refetch (`fetch(f, {cache: 'reload'})`) or the old code runs.
- **Firestore rules:** `firebase deploy --only hosting` does **not** deploy rules. Run a full `firebase deploy` after editing `firestore.rules`. The console rules editor does not accept typing.
- **Home-screen iPad app:** it may keep old JS. Close and reopen it after a deploy.
- **Old PINs' data stays forever.** It is small: about 0.5 MB per 200-patient drill, against 1 GB free. It can be deleted:
  - per PIN, with Menu → Clear All Data,
  - in the console under Firestore → `events`,
  - or all at once with `firebase firestore:delete events --recursive --project hos-mrmi`, which is irreversible and must not be run during a drill.
- `public/.gitkeep` is a harmless leftover from the GitHub web upload.

## Next Steps
1. **Before 09:30 on 2026-12-23:**
   - Open the app on one real iPad and one phone with a test PIN. Register on one and check the other updates.
   - Close and reopen any home-screen copies so they load the latest JS.
2. **During the drill:** one person watches Firestore Usage hourly. If reads pass ~25k by 11:30, ask view-only devices to close.
3. **After the drill:**
   - Every hospital exports the log and events.
   - Then optionally run Clear All Data per PIN.
4. **Later, only if wanted:**
   - Real view-only codes for RMC (Firestore rules).
   - Capability shown on the summary page and in exports.
   - Update `README.md`.
   - Consider Blaze or self-hosting if the app becomes routine.

---

## Session Log (newest first)

### 2026-12-22 (evening) — Pre-drill features: beds, wards, RMC, events, safety
**Did:**
- **Summary:** fits one screen on iPad landscape and desktop. Every point is split MI / non-MI. Lists show the newest arrival first.
- **Ward:** 13 sub-wards with max beds and existing-patient counts. Existing-patient counts were also added to OR and ICU.
- **New points:** Post-op and Burn unit, which work like ICU.
- **Log event tab:** new Firestore subcollection `log`, with a rules deploy. Key-event buttons drive the plan status (HCG ✓ / alert level / ปิดแผน) in the header after the hospital name.
- **Hospital capability dialog:** headings taken from the course PDF, Table III and its sections. All rows are editable. The hospital name shows in the header.
- **RMC page:** `rmc.html` for several PINs, read-only, with a capability view. `store.js` now initialises Firebase once (`initFirebase`) so several PINs can be open at the same time.
- **Header Menu:** exit, Clear Patient Data, Clear All Data, each with two-step confirmation.
- **Bed booking:** for OR, Post-op, ICU and Burn unit.
- **Two-step patient move.**
- **Late fixes:** HSG renamed to HCG (the user's correction); plan status moved from the tab row to the header after the hospital name; free-bed label column widened on the summary.
- **Quota check:** reviewed the Firebase usage screenshot with the user; staying on Spark.

**Decisions & why:** recorded in Key Decisions above.

**Notes:**
- Live-site checks are listed in Current Status. Everything else was checked in demo mode only.
- Quota numbers are my estimates. They have not been measured.

### 2026-12-22 — Built, deployed and iterated the MRMI tracking app
**Did:**
- Built the app (`public/`), with Firebase Hosting + Firestore + anonymous auth.
- Created the Firebase project `hos-mrmi` through the console in Chrome.
- Uploaded the first commit to GitHub through the web UI, because the machine had no credentials for kmwdps. Then created an SSH key for kmwdps and switched to git push.
- Installed `firebase-tools` 16.0.1 globally with npm (no Homebrew on this machine). Deployed rules and hosting.
- Iterations requested by the user, in order:
  1. Cumulative OR count and death location.
  2. Removed Forensic and disposition.
  3. Colour tiles with examined counts. Examined was first "ever in ER", then changed to "not in Triage".
  4. HH:MM-only times and a single Export log.
  5. OR/ICU capacity.
  6. MI / non-MI / Refer type.
  7. Summary counts MI only.
  8. Mobile layout.

**Decisions & why:**
- See Key Decisions above. All were made with the user in chat on 2026-12-22.

**Notes:**
- Every feature was checked in a desktop browser with emulated iPad (1180×820) and phone (375×812) viewports. None was checked on a physical device.
