import { openEvent, isDemo } from './store.js';

const LOCS = [
  { id: 'triage', label: 'Triage' },
  { id: 'er', label: 'ER' },
  { id: 'or', label: 'OR' },
  { id: 'icu', label: 'ICU' },
  { id: 'ward', label: 'Ward' },
  { id: 'forensic', label: 'Forensic' },
  { id: 'dc', label: 'D/C' },
];
const LOC = Object.fromEntries(LOCS.map((l) => [l.id, l]));
const TRI = { 1: 'แดง', 2: 'เหลือง', 3: 'เขียว', 4: 'ดำ' };
const DISPO = ['Admit Ward', 'Admit ICU', 'OR', 'Refer', 'D/C', 'Dead', 'Forensic'];
const STATUS = {
  online: 'ออนไลน์', offline: 'ออฟไลน์ – sync เมื่อมีเน็ต', pending: 'กำลัง sync…',
  demo: 'DEMO (เครื่องนี้เท่านั้น)', error: 'เชื่อมต่อไม่ได้',
};

const $ = (s, el = document) => el.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const toInput = (ms) => { const d = new Date(ms); return new Date(ms - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16); };
const fromInput = (v) => (v ? new Date(v).getTime() : NaN);
const hhmm = (ms) => new Date(ms).toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' });
const ago = (ms) => {
  const m = Math.max(0, Math.floor((Date.now() - ms) / 60000));
  return m < 60 ? `${m} นาที` : `${Math.floor(m / 60)} ชม. ${m % 60} น.`;
};
const cmpNo = (a, b) => String(a).localeCompare(String(b), undefined, { numeric: true });
const sexAge = (p) => [p.sex === 'M' ? 'ชาย' : p.sex === 'F' ? 'หญิง' : '', p.age !== '' && p.age != null ? `${p.age} ปี` : ''].filter(Boolean).join(' · ') || '—';

const DEAD_RE = /dead|เสียชีวิต|ตาย/i;
const isDead = (p) => DEAD_RE.test(p.dispo || '');
const wentOR = (p) => p.moves.some((m, i) => i > 0 && m.to === 'or');
// จุดที่เสียชีวิต: บันทึกตอนกด Dead; ถ้าไม่มี ใช้จุดล่าสุดที่ไม่ใช่ Forensic/D/C
const deathLoc = (p) => p.deadLoc || [...p.moves].reverse().find((m) => !['forensic', 'dc'].includes(m.to))?.to || p.loc;
function dispoPatch(p, v) {
  const patch = { dispo: v };
  const dead = DEAD_RE.test(v);
  if (dead && !isDead(p)) {
    patch.deadLoc = ['forensic', 'dc'].includes(p.loc) ? deathLoc({ ...p, deadLoc: null }) : p.loc;
    patch.deadAt = Date.now();
  } else if (!dead && isDead(p)) {
    patch.deadLoc = null;
    patch.deadAt = null;
  }
  return patch;
}
const pchip = (p, extra = '') => `<button class="pchip t${p.triage}" data-no="${esc(p.no)}">${esc(p.no)}${extra}</button>`;
const countBy = (ps, fn) => {
  const m = {};
  ps.forEach((p) => { const k = fn(p); m[k] = (m[k] || 0) + 1; });
  return LOCS.filter((l) => m[l.id]).map((l) => `<span><b>${m[l.id]}</b> ${l.label}</span>`).join('') || '<span class="muted">—</span>';
};

let store = null;
let patients = {};
let tab = 'triage';
let openNo = null;

/* ---------------- PIN ---------------- */
const pinInput = $('#pin-input');
pinInput.value = localStorage.getItem('mrmi-pin') || '';
$('#demo-note').hidden = !isDemo;
$('#pin-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const pin = pinInput.value.trim();
  if (pin.length < 4) return;
  localStorage.setItem('mrmi-pin', pin);
  $('#pin-screen').hidden = true;
  $('#app').hidden = false;
  $('#event-label').textContent = `· PIN ${pin}`;
  try {
    store = await openEvent(pin, onData, onStatus);
  } catch (err) {
    console.error(err);
    onStatus('error');
  }
});
$('#btn-exit').onclick = () => { if (confirm('ออกจาก drill นี้?')) location.reload(); };

function onStatus(s) {
  const el = $('#status');
  el.className = 'status ' + s;
  el.textContent = STATUS[s] || s;
}
function onData(list) {
  patients = Object.fromEntries(list.map((p) => [String(p.no), p]));
  render();
  if (openNo && $('#det-dlg').open) {
    const typing = document.activeElement?.matches?.('#det input');
    if (!patients[openNo]) $('#det-dlg').close();
    else if (!typing) renderDetail(); // ไม่ redraw ขณะพิมพ์ กันเคอร์เซอร์หลุด
  }
}

/* ---------------- render ---------------- */
function render() {
  const all = Object.values(patients);
  const tabs = LOCS.map((l) => {
    const ps = all.filter((p) => p.loc === l.id);
    const dots = [1, 2, 3, 4].map((t) => ps.filter((p) => p.triage == t).map(() => `<i class="t${t}"></i>`).join('')).join('');
    return `<button class="tab ${tab === l.id ? 'on' : ''}" data-tab="${l.id}">
      <span class="n">${ps.length}</span><span class="l">${l.label}</span><span class="dots">${ps.length <= 20 ? dots : ''}</span></button>`;
  });
  tabs.push(`<button class="tab ${tab === 'sum' ? 'on' : ''}" data-tab="sum"><span class="n">${all.length}</span><span class="l">สรุป</span><span class="dots"></span></button>`);
  $('#tabs').innerHTML = tabs.join('');

  if (tab === 'sum') return renderSummary(all);

  const ps = all.filter((p) => p.loc === tab)
    .sort((a, b) => (a.triage - b.triage) || (a.locAt - b.locAt) || cmpNo(a.no, b.no));
  $('#main').innerHTML = ps.length
    ? `<div class="grid">${ps.map(card).join('')}</div>`
    : `<div class="empty">ไม่มีผู้ป่วยใน ${LOC[tab].label}</div>`;
}

function card(p) {
  const sub = [p.dx && `Dx: ${esc(p.dx)}`, p.dispo && `→ ${esc(p.dispo)}`].filter(Boolean).join('  ');
  return `<button class="card" data-no="${esc(p.no)}">
    <div class="no t${p.triage}">${esc(p.no)}</div>
    <div class="body"><div class="meta">${esc(sexAge(p))}</div><div class="dx">${sub || '&nbsp;'}</div></div>
    <div class="time"><b>${ago(p.locAt)}</b>ตั้งแต่ ${hhmm(p.locAt)}</div>
  </button>`;
}

function renderSummary(all) {
  const cell = (n) => `<td class="${n ? '' : 'z'}">${n}</td>`;
  const rows = LOCS.map((l) => {
    const ps = all.filter((p) => p.loc === l.id);
    return `<tr><td>${l.label}</td>${[1, 2, 3, 4].map((t) => cell(ps.filter((p) => p.triage == t).length)).join('')}<td><b>${ps.length}</b></td></tr>`;
  }).join('');
  const tot = [1, 2, 3, 4].map((t) => all.filter((p) => p.triage == t).length);
  const bySev = (a, b) => (a.triage - b.triage) || cmpNo(a.no, b.no);
  const orPs = all.filter(wentOR).sort(bySev);
  const deadPs = all.filter(isDead).sort(bySev);
  $('#main').innerHTML = `<div class="sum-wrap"><div class="summary"><table>
    <thead><tr><th>จุด</th>${[1, 2, 3, 4].map((t) => `<th class="t${t}">${TRI[t]}</th>`).join('')}<th>รวม</th></tr></thead>
    <tbody>${rows}</tbody>
    <tfoot><tr><td>รวม</td>${tot.map((n) => `<td>${n}</td>`).join('')}<td>${all.length}</td></tr></tfoot>
  </table></div>
  <div class="stats">
    <div class="stat">
      <div class="k">ผ่าน OR (สะสม)</div>
      <div class="v">${orPs.length}</div>
      <div class="by"><span class="muted">ตอนนี้อยู่:</span>${countBy(orPs, (p) => p.loc)}</div>
      <div class="pchips">${orPs.map((p) => pchip(p, ` <small>→ ${LOC[p.loc]?.label}</small>`)).join('')}</div>
    </div>
    <div class="stat">
      <div class="k">เสียชีวิต</div>
      <div class="v">${deadPs.length}</div>
      <div class="by"><span class="muted">เสียชีวิตที่:</span>${countBy(deadPs, deathLoc)}</div>
      <div class="pchips">${deadPs.map((p) => pchip(p, ` <small>@ ${LOC[deathLoc(p)]?.label}</small>`)).join('')}</div>
    </div>
  </div></div>`;
}

$('#tabs').addEventListener('click', (e) => {
  const b = e.target.closest('[data-tab]');
  if (b) { tab = b.dataset.tab; render(); }
});
$('#main').addEventListener('click', (e) => {
  const c = e.target.closest('.card, .pchip');
  if (c) openDetail(c.dataset.no);
});
setInterval(() => { if (!document.hidden && tab !== 'sum') render(); }, 30000);

/* ---------------- segmented controls ---------------- */
document.addEventListener('click', (e) => {
  const b = e.target.closest('.seg button');
  if (b && !b.closest('#det')) {
    b.parentElement.querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b));
  }
  const n = e.target.closest('[data-now]');
  if (n) n.closest('form, .sheet').querySelector(`[name="${n.dataset.now}"]`).value = toInput(Date.now());
  const c = e.target.closest('[data-close]');
  if (c) c.closest('dialog').close();
});
const segVal = (form, name) => form.querySelector(`.seg[data-name="${name}"] button.on`)?.dataset.v ?? '';

/* ---------------- register ---------------- */
const regDlg = $('#reg-dlg');
const regForm = $('#reg-form');
$('#fab').onclick = () => {
  regForm.reset();
  regForm.querySelectorAll('.seg button').forEach((b) => b.classList.remove('on'));
  const nums = Object.keys(patients).map(Number).filter(Number.isFinite);
  regForm.no.value = nums.length ? Math.max(...nums) + 1 : 1;
  regForm.at.value = toInput(Date.now());
  $('#reg-dup').hidden = true;
  regDlg.showModal();
  regForm.no.select();
};
regForm.no.addEventListener('input', () => { $('#reg-dup').hidden = !patients[regForm.no.value.trim()]; });
regForm.addEventListener('submit', (e) => {
  e.preventDefault();
  const no = regForm.no.value.trim().replace(/[\/.#$\[\]]/g, '-');
  const triage = Number(segVal(regForm, 'triage'));
  if (!no) return toast('ใส่ No.');
  if (patients[no]) return toast(`No. ${no} มีอยู่แล้ว`);
  if (!triage) return toast('เลือก Triage');
  const at = fromInput(regForm.at.value) || Date.now();
  const p = {
    no, sex: segVal(regForm, 'sex'), age: regForm.age.value.trim(), triage,
    loc: 'triage', locAt: at, dx: '', dispo: '',
    moves: [{ to: 'triage', at }], createdAt: Date.now(), updatedAt: Date.now(),
  };
  save(store.create(p));
  regDlg.close();
  tab = 'triage';
  toast(`#${no} → Triage`);
});

/* ---------------- detail ---------------- */
const detDlg = $('#det-dlg');
let moveAt = null; // เวลาที่จะใช้ตอนย้าย (default = ตอนกด)

function openDetail(no) {
  openNo = no;
  moveAt = null;
  renderDetail();
  detDlg.showModal();
}
detDlg.addEventListener('close', () => { openNo = null; });

function renderDetail() {
  const p = patients[openNo];
  if (!p) return;
  const el = $('#det');
  el.innerHTML = `
    <div class="det-head">
      <div class="no t${p.triage}">${esc(p.no)}</div>
      <div class="info"><div class="loc">${LOC[p.loc]?.label} · ${ago(p.locAt)}</div><div class="muted">${esc(sexAge(p))}</div></div>
      <button class="btn ghost" data-close>ปิด</button>
    </div>

    <div class="field">ย้ายไป
      <div class="locs">${LOCS.map((l) => `<button data-move="${l.id}" class="${p.loc === l.id ? 'cur' : ''}" ${p.loc === l.id ? 'disabled' : ''}>${l.label}</button>`).join('')}</div>
      <span class="row small muted">เวลาย้าย:
        <input id="move-at" type="datetime-local" value="${toInput(moveAt ?? Date.now())}" style="max-width:240px">
        ${moveAt ? '<button class="btn ghost" id="move-now">Now</button>' : '<span>(อัตโนมัติ = ตอนกด, แตะเพื่อแก้)</span>'}
      </span>
    </div>

    <label class="field">Dx <input id="dx" value="${esc(p.dx)}" placeholder="เติมทีหลังได้" autocomplete="off"></label>

    <div class="field">Disposition
      <div class="chips">${DISPO.map((d) => `<button data-dispo="${esc(d)}" class="${p.dispo === d ? 'on' : ''}">${esc(d)}</button>`).join('')}</div>
      <input id="dispo" value="${esc(p.dispo)}" placeholder="หรือพิมพ์เอง" autocomplete="off">
      ${isDead(p) ? `<label class="row small">เสียชีวิตที่
        <select id="dead-loc">${LOCS.filter((l) => !['forensic', 'dc'].includes(l.id)).map((l) => `<option value="${l.id}" ${deathLoc(p) === l.id ? 'selected' : ''}>${l.label}</option>`).join('')}</select>
      </label>` : ''}
    </div>

    <details>
      <summary>แก้ข้อมูล / Re-triage</summary>
      <div class="sheet" style="padding:10px 0 0">
        <div class="seg triage" data-name="triage">${[1, 2, 3, 4].map((t) => `<button data-tri="${t}" class="t${t} ${p.triage == t ? 'on' : ''}">${TRI[t]}</button>`).join('')}</div>
        <div class="seg" data-name="sex">${[['M', 'ชาย'], ['F', 'หญิง']].map(([v, l]) => `<button data-sex="${v}" class="${p.sex === v ? 'on' : ''}">${l}</button>`).join('')}</div>
        <label class="field">อายุ <input id="age" inputmode="numeric" value="${esc(p.age)}" autocomplete="off"></label>
      </div>
    </details>

    <details>
      <summary>Timeline (${p.moves.length}) – แตะเวลาเพื่อแก้</summary>
      <div class="timeline" style="padding-top:8px">
        ${p.moves.map((m, i) => `<div class="ev"><span>${i === 0 ? 'มาถึง' : '→ ' + (LOC[m.to]?.label || m.to)}</span>
          <input type="datetime-local" data-mi="${i}" value="${toInput(m.at)}"></div>`).join('')}
      </div>
    </details>

    <button class="btn danger" id="del">ลบผู้ป่วยนี้ (ลงผิด)</button>
  `;
}

const detEl = $('#det');
detEl.addEventListener('click', (e) => {
  const p = patients[openNo];
  if (!p) return;
  const t = e.target.closest('button');
  if (!t) return;
  if (t.dataset.move) {
    const at = moveAt ?? Date.now();
    save(store.move(p.no, { from: p.loc, to: t.dataset.move, at }, { loc: t.dataset.move, locAt: at }));
    detDlg.close();
    toast(`#${p.no} → ${LOC[t.dataset.move].label}`);
  } else if (t.dataset.dispo) {
    const v = p.dispo === t.dataset.dispo ? '' : t.dataset.dispo;
    save(store.update(p.no, dispoPatch(p, v)));
  } else if (t.dataset.tri) {
    save(store.update(p.no, { triage: Number(t.dataset.tri) }));
  } else if (t.dataset.sex) {
    save(store.update(p.no, { sex: t.dataset.sex }));
  } else if (t.id === 'move-now') {
    moveAt = null; renderDetail();
  } else if (t.id === 'del') {
    if (confirm(`ลบ #${p.no}? (ย้อนกลับไม่ได้)`)) { save(store.remove(p.no)); detDlg.close(); }
  }
});
detEl.addEventListener('change', (e) => {
  const p = patients[openNo];
  if (!p) return;
  const t = e.target;
  if (t.id === 'dx') save(store.update(p.no, { dx: t.value.trim() }));
  else if (t.id === 'dispo') save(store.update(p.no, dispoPatch(p, t.value.trim())));
  else if (t.id === 'dead-loc') save(store.update(p.no, { deadLoc: t.value }));
  else if (t.id === 'age') save(store.update(p.no, { age: t.value.trim() }));
  else if (t.id === 'move-at') moveAt = fromInput(t.value) || null;
  else if (t.dataset.mi != null) {
    const at = fromInput(t.value);
    if (!at) return;
    const moves = p.moves.map((m, i) => (i == t.dataset.mi ? { ...m, at } : m));
    save(store.update(p.no, { moves, locAt: moves[moves.length - 1].at }));
  }
});

/* ---------------- export ---------------- */
const expDlg = $('#exp-dlg');
$('#btn-export').onclick = () => expDlg.showModal();
const iso = (ms) => (ms ? toInput(ms).replace('T', ' ') : '');
const csvCell = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
function download(name, rows) {
  const csv = '\ufeff' + rows.map((r) => r.map(csvCell).join(',')).join('\r\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
const stamp = () => toInput(Date.now()).replace(/[-:T]/g, '').slice(0, 12);
const sorted = () => Object.values(patients).sort((a, b) => cmpNo(a.no, b.no));
$('#exp-patients').onclick = () => {
  const head = ['no', 'sex', 'age', 'triage', 'triage_color', 'current_location', 'dx', 'disposition', 'went_or', 'dead', 'death_location', 'arrival',
    ...LOCS.filter((l) => l.id !== 'triage').map((l) => `first_${l.id}`)];
  const rows = sorted().map((p) => {
    const first = (id) => p.moves.find((m, i) => i > 0 && m.to === id)?.at;
    return [p.no, p.sex, p.age, p.triage, TRI[p.triage], LOC[p.loc]?.label, p.dx, p.dispo, wentOR(p) ? 1 : 0, isDead(p) ? 1 : 0, isDead(p) ? LOC[deathLoc(p)]?.label : '', iso(p.moves[0]?.at),
      ...LOCS.filter((l) => l.id !== 'triage').map((l) => iso(first(l.id)))];
  });
  download(`mrmi-patients-${stamp()}.csv`, [head, ...rows]);
};
$('#exp-moves').onclick = () => {
  const rows = [];
  sorted().forEach((p) => p.moves.forEach((m, i) =>
    rows.push([p.no, p.triage, i === 0 ? 'arrival' : (LOC[m.from]?.label || ''), LOC[m.to]?.label, iso(m.at)])));
  download(`mrmi-moves-${stamp()}.csv`, [['no', 'triage', 'from', 'to', 'time'], ...rows]);
};

/* ---------------- utils ---------------- */
function save(promise) {
  Promise.resolve(promise).catch((err) => { console.error(err); toast('บันทึกไม่สำเร็จ: ' + (err.code || err.message)); });
}
let toastTimer;
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (t.hidden = true), 2200);
}
