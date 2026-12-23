# Structure — MRMI Patient Tracking

Plain HTML/CSS/JS (ES modules). There is no framework, no build step and no npm dependencies for the app. Firebase SDK v11.0.2 is loaded from the gstatic CDN at runtime.

## Files

```
hos-mrmi/
├── public/                 # everything served by Firebase Hosting
│   ├── index.html          # markup: PIN screen, app shell, register + detail dialogs
│   ├── style.css           # all styles; iPad-first, @media (max-width: 600px) for phones
│   ├── app.js              # UI + logic (render, register, detail sheet, summary, export)
│   ├── store.js            # data layer: Firebase or DEMO (localStorage), same API
│   ├── firebase-config.js  # Firebase web config; placeholder "YOUR_..." => DEMO mode
│   └── .gitkeep            # leftover from first GitHub web upload, harmless
├── firebase.json           # hosting (public/, no-cache headers) + firestore rules path
├── firestore.rules         # security rules
├── README.md               # Thai usage/setup guide
├── HANDOFF.md              # current status, decisions, next steps
└── STRUCTURE.md            # this file
```

`.claude/` holds local preview config and is git-ignored.

## store.js API

`openEvent(pin, onData, onStatus, onSettings)` resolves to:

| method | does |
|---|---|
| `create(p)` | write a new patient doc (id = `p.no`) |
| `update(no, patch)` | merge fields, sets `updatedAt` |
| `move(no, move, patch)` | append to `moves` (arrayUnion) and merge patch |
| `remove(no)` | delete patient |
| `saveSettings(patch)` | merge into `settings/capacity` |

Callbacks:
- `onData(patients[])` fires on every snapshot.
- `onStatus` reports `online` / `offline` / `pending` / `demo` / `error`.
- `onSettings({or, icu})`.

DEMO mode stores data in localStorage key `mrmi-demo-{PIN}` (and `-settings`). It syncs across tabs on one device through BroadcastChannel.

## Firestore data model

```
events/{PIN}/patients/{no}
  no          string   card number (also doc id; "/ . # $ [ ]" replaced by "-")
  kind        "MI" | "nonMI" | "refer"   (missing => treated as MI)
  sex         "M" | "F" | ""
  age         string   ("" = unknown)
  triage      1 | 2 | 3 | 4   (red / yellow / green / black)
  loc         "triage" | "er" | "or" | "icu" | "ward" | "dc" | "dead"
  locAt       number   epoch ms when entered current loc
  dx          string
  moves       [{ to, at, from? }]   first entry = arrival {to:"triage", at}
  deadLoc     string | null   loc before moving to "dead" (editable)
  deadAt      number | null
  createdAt, updatedAt   number epoch ms

events/{PIN}/settings/capacity
  or          number   max OR beds (0/missing = not set)
  icu         number   max ICU beds
```

## Derived values (app.js)

| name | rule |
|---|---|
| examined (`seenER`) | `loc !== "triage"` |
| passed OR (`wentOR`) | any move (after arrival) with `to === "or"` |
| dead (`isDead`) | `loc === "dead"` |
| death location (`deathLoc`) | `deadLoc`, else `from` of the last move into dead, else `"triage"` |
| free beds (`capInfo`) | `max - count(loc === id)`, counts **all** kinds |
| summary counts | colour tiles and point × colour table = **MI only**; table has extra non-MI / Refer columns per point; free beds, cumulative OR and deaths count all kinds with an MI / non-MI split; non-MI / Refer also listed at bottom |
| per-tab split | every point view shows `MI n · non-MI n` (OR/ICU inside the bed bar) |
| ward sub-wards | `p.ward` ∈ WARDS (Ortho, GenSx, VasSx, CVT, NeuroSx, Plastic, UroSx, PedSx, OB-Gyn, ENT, Eye, Med, Ped) or null; set from the detail sheet dropdown while `loc==='ward'`; picking one appends a move `{from:'ward',to:'ward',ward}`; leaving Ward clears it |
| bed capacity | settings doc keys: `or`, `postop`, `icu`, `burn`, `ward_<Name>` = max; `pre_<key>` = existing (non-drill) patients; used = pre + drill patients there; free = max − used |
| event log | `events/{PIN}/log/{id}` = `{id, at, text, createdAt}`; Log event tab adds/edits/deletes, newest first; separate CSV export |
| hospital capability | `settings/capacity.hospital` = `{name, total, rows:[{name, wards, beds, sp, res, inh, home}], sec:{ed, or, postop, icu, burn, rad, heli, preh, other}}`; rows start as the 21 Table III specialties and every row can be renamed, added or deleted; older docs with `table` are converted on read; `name` also shows after the PIN in the header |
| Menu (header, far right) | ออก; **Clear Patient Data** (`store.clearPatients()`: patients only); **Clear All Data** (`store.clearAll()`: patients + log + settings docs incl. beds and capability). Both: confirm() then prompt() that must equal the PIN (`confirmTwice`) |
| RMC page | `public/rmc.html` + `rmc.js` + `rmc.css`: read-only board for several PINs (saved in localStorage `mrmi-rmc-pins`), cross-hospital MI totals, one column per PIN. Has no edit UI but is NOT enforced by rules (anyone with a PIN can still write via the main app). Each column has a read-only "ศักยภาพ รพ." dialog showing only filled-in rows and sections. Counting rules and `hcRows()` are duplicated from app.js: keep them in sync. `store.js` initialises Firebase once (`initFirebase`) so several PINs can be open |
| bed reservation | `p.resv = {or|postop|icu|burn: bookedAt}`; toggled in the detail sheet; free beds = max − existing − drill − reserved (app and RMC); moving into a point removes that booking; moving to Ward, D/C or Dead clears all bookings; reserved patients listed at the top of the OR/Post-op/ICU/Burn tab |
| moving a patient | two steps: tap a destination (`pickTo`, highlighted; tap again to unpick), then the "ย้าย → X" button after Dead commits the move; avoids accidental moves |
| burn units | `burn` = Burn (ETT) (original id kept for existing data), `burn2` = Burn (non-ETT); both are CAP_LOCS (max, existing, bookings) |
| incident | `p.incident` ∈ INCIDENTS (งานบอล, งานรำลึก, งานเฟส, รถใต้ดิน) or empty; chosen in the register form (next to age) or later in the patient sheet, shown as a badge on the card, exported as the เหตุการณ์ column |
| plan status | key-event buttons in the Log event tab (รับแจ้งเหตุ, จัดตั้ง HCG, Green/Yellow/Red alert, ปิดแผน) add a log entry with `type` ∈ notify/hsg/green/yellow/red/close; `planStatus(logs)` replays typed entries by time: close resets, a later alert/HSG reopens; shown in the header after the hospital name (second header line on phones; `--hdr-h` keeps the sticky tabs below it) and in each RMC column. The HCG event's type key is `hsg` (label renamed after launch). `planStatus` is duplicated in rmc.js |
| list order in a tab | newest arrival to that point (`locAt` desc) on top |
| ER in / ER out (export) | time of first move into ER / time of the next move after it |

## Security rules (summary)

- Read and write are allowed only for an authenticated user (anonymous auth) on:
  - `events/{pin}/patients/{no}`
  - `events/{pin}/settings/{doc}`
- Both paths also require `pin.size() >= 4`.
- There is no rule for `events/{pin}` itself, so clients cannot list events or PINs.

## Deploy

```bash
firebase deploy                    # hosting + rules
firebase deploy --only hosting     # web files only
git push                           # remote uses SSH alias github-kmwdps
```
