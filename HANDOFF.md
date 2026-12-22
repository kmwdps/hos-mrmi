# Handoff — MRMI Patient Tracking (hos-mrmi)

_Last updated: 2026-12-22_

MRMI = Mass casualty / Major incident drill (hospital disaster drill). This webapp tracks each patient by the number on their drill card as they move between hospital points, in realtime, on iPads (and phones).

## Current Status
- Done (verified on the live site 2026-12-22):
  - Webapp live at https://hos-mrmi.web.app. PIN login, register, realtime Firestore sync. Register → write → reload → data still there → delete was tested end to end.
  - Shared OR/ICU bed capacity saves and survives a reload. The new `settings` Firestore rule was tested.
- Done (verified in local demo mode only, not on the live site):
  - Points (tabs): Triage, ER, OR, ICU, Ward, D/C, Dead.
  - Register form: type MI / non-MI / Refer (default MI), No. (auto next number), sex, age, triage colour (red/yellow/green/black), arrival time (defaults to now, editable, HH:MM only).
  - Patient sheet: "ย้ายไป" (move to) buttons with editable move time, Dx, re-triage/type/sex/age edit, editable timeline, delete.
  - Moving to Dead records the previous point as the death location. It can be edited in the sheet.
  - Summary tab:
    - Colour tiles with "ตรวจแล้ว / รอ" (examined / waiting). Examined means the patient is no longer in Triage.
    - Point × colour table.
    - Free OR/ICU beds. These count all patient types.
    - Cumulative "passed OR" card and "died at" card.
    - All of the above count **MI only**, except beds. non-MI and Refer are listed in a separate section at the bottom.
  - OR/ICU tabs: max-bed stepper, free/full/over indicator in the tab and the view.
  - Export log: one CSV, one row per case: type, colour, sex, age, Dx, arrival, ER in, ER out, passed OR, current point, death point, route with times.
  - Mobile layout (≤600px): no horizontal overflow at 375px width.
- In progress / pending: none.
- Not verified:
  - Real iPad/iPhone use. Testing was done only in a desktop browser with iPad/phone viewport sizes.
  - Several devices syncing at the same time.
  - Offline behaviour. It relies on the Firestore offline cache and has not been exercised.
  - CSV download on iPad. It should land in Files → Downloads.
- Blocked / waiting on: none.

## Where Things Are
- Code / repo: https://github.com/kmwdps/hos-mrmi (branch `main`). Local copy: `/Users/kmw/Documents/app-coding/hos-mrmi`.
- Live / deployed at: https://hos-mrmi.web.app. Firebase project id `hos-mrmi`, Spark (free) plan. Firestore region `asia-southeast1` (Singapore), which cannot be changed.
- Credentials & secrets:
  - Firebase web config is in `public/firebase-config.js`. It is not a secret: access is controlled by `firestore.rules`.
  - Firebase CLI login belongs to the Google account that owns the project. Run `firebase login` if `firebase login:list` shows none.
  - GitHub push uses SSH key `~/.ssh/id_ed25519_kmwdps` through host alias `github-kmwdps` in `~/.ssh/config`. The remote is `git@github-kmwdps:kmwdps/hos-mrmi.git`. The key is registered in the kmwdps GitHub account as "Mac hos-mrmi".
- Other docs: `README.md` (usage and setup, Thai), `STRUCTURE.md` (files, data model, rules).

## Key Decisions & Why
- **Static single-page app + Firebase Firestore**, no build step. Reason: realtime sync, offline cache, free hosting, no server to maintain. Rejected: a laptop LAN server (PocketBase/Node), which would work without internet but needs someone to run and maintain it during the drill.
- **PIN = Firestore path segment** (`events/{PIN}/...`) with anonymous auth. Reason: the user asked for a PIN only for drills, with no accounts. Rules block listing events, so a PIN must be known to read its data. Trade-off: anyone with the PIN can read and write that event. Use 6+ characters.
- **No names or HN (hospital number) stored.** Only the drill card No., sex, age and Dx. Reason: minimise PDPA (Thai data protection law) exposure.
- **Forensic removed. Dead is a point (tab). Disposition field removed.** Reason: the user found disposition duplicated the "move to" buttons. The death location comes from the point before Dead.
- **"Examined" = current point ≠ Triage.** Reason: the user's explicit rule. It replaced an earlier "ever entered ER" rule.
- **Ward has sub-wards with their own beds** (2026-12-22). Ward tab shows a box per sub-ward (count/max, tap to open); patients without a sub-ward stay in the Ward overview. Each sub-ward, OR and ICU also has an editable "existing patients" count, because real beds are already partly occupied before the drill; free beds = max − existing − drill patients.
- **Post-op and Burn unit work like ICU; Log event tab; hospital capability dialog** (2026-12-22). Event log is its own Firestore subcollection (`log`, rules added) so entries sync like patients; capability uses the headings of the MRMI Provider Course hospital table (Table III specialties × wards/beds/doctors/on call) plus the sections Emergency department → Other resources; Primary care, Ambulances, Helicopters (regional), Rescue, Police and Military were left out at the user's request. Values are blank: each hospital fills its own.
- **Bed reservations count against free beds** (2026-12-22). A planned case can book OR/Post-op/ICU/Burn; the booking is used up on arrival and all bookings drop on Ward, D/C or Dead (user's rule: leaving OR for Ward means ICU/Burn no longer needed).
- **RMC read-only page is a separate page, not a mode of the main app** (2026-12-22). Reason: built the night before a live drill, so it must not risk the main app; it only reads. Read-only is by UI only; real read-only would need separate view/edit codes plus Firestore rules (deferred). Each RMC screen adds reads on every PIN it watches.
- **Clear All Patient Data needs two confirmations** (2026-12-22): an OK dialog, then typing the PIN. Reason: it deletes every patient for every device on that PIN and cannot be undone. Now lives in the header Menu (moved there at the user's request, 2026-12-22) next to Clear All Data, which also wipes event log, beds and capability.
- **MI / non-MI split everywhere.** Colour tiles and the point × colour table count MI only. The table has extra non-MI and Refer columns. Beds, cumulative OR and deaths count all types with an MI / non-MI split. Every point tab shows `MI n · non-MI n`. Reason: the user asked for the drill metrics to reflect the incident while still seeing every non-MI case at each point (2026-12-22).
- **Times shown and entered as HH:MM only.** Timestamps are stored as full epoch ms. A typed time more than 1 hour in the future is treated as the previous day, to handle drills that run past midnight.
- **Firestore region Singapore.** Chosen by the user over Bangkok (`asia-southeast3`), which was offered.
- **Gemini and Google Analytics disabled** on the Firebase project. Reason: not needed. Keeps the setup minimal and private.

## Watch Out / Do Not
- Dev server: macOS blocks `python3 -m http.server` from reading `~/Documents` when launched by the preview tool. The workaround used was to copy `public/` to a scratch folder and serve it from there.
- With the real config in `public/firebase-config.js`, local runs hit live Firestore. For local demo testing, use a copy with `apiKey: "YOUR_API_KEY"`, which turns on DEMO mode (localStorage + BroadcastChannel, single device only).
- Firestore rules cannot be edited by typing in the Firebase console editor. Deploy them with `firebase deploy` (or `--only firestore`).
- `firebase deploy --only hosting` does **not** deploy rules. Run a full `firebase deploy` after changing `firestore.rules`.
- iPads using the home-screen app may cache old JS. Close and reopen the app after a deploy. Hosting sends `Cache-Control: no-cache` for js/css/html.
- `public/.gitkeep` exists only because GitHub's web upload needed it to create the first branch. It is harmless.
- Test data on live Firestore: PIN `000000test` has a capacity setting (OR = 2). It is harmless and can be deleted in the console.

## Next Steps
1. Test on real iPads and a phone with one PIN: register on one device, confirm the other sees it in about 1 second.
2. Turn Wi-Fi off on one device, make changes, turn it back on, and confirm they sync.
3. Run a dry-run drill and check that the Export log CSV opens correctly in Excel/Numbers on iPad.
4. Optional: make a QR code for https://hos-mrmi.web.app to post at each point.

---

## Session Log (newest first)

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
