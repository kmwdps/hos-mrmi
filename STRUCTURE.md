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
| hospital capability | `settings/capacity.hospital` = `{name, total, table:[{name, wards, beds, sp, res, inh, home, custom?}], sec:{ed, or, postop, icu, burn, rad, heli, preh, other}}`; headings copied from MRMI Provider Course Table III (Major City University Hospital) and its section list up to "Other resources"; values blank for each hospital to fill; arrays so whole-object saves replace cleanly |
| clear all patients | button at the bottom of the "ศักยภาพ รพ." dialog; confirm() then prompt() that must equal the PIN; `store.clearPatients()` batch-deletes `events/{PIN}/patients/*`; capability, bed settings and event log are kept |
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
