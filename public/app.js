import { openEvent, isDemo } from './store.js';

const LOCS = [
  { id: 'triage', label: 'Triage' },
  { id: 'er', label: 'ER' },
  { id: 'or', label: 'OR' },
  { id: 'postop', label: 'Post-op' },
  { id: 'icu', label: 'ICU' },
  { id: 'burn', label: 'Burn (ETT)' },   // id เดิม 'burn' = Burn unit (ETT)
  { id: 'burn2', label: 'Burn (non-ETT)' },
  { id: 'ward', label: 'Ward' },
  { id: 'dc', label: 'D/C' },
  { id: 'dead', label: 'Dead' },
];
const LOC = Object.fromEntries(LOCS.map((l) => [l.id, l]));
const KINDS = { MI: 'MI', nonMI: 'non-MI', refer: 'Refer' };
const kindOf = (p) => p.kind || 'MI';
const TRI = { 1: 'แดง', 2: 'เหลือง', 3: 'เขียว', 4: 'ดำ' };
const STATUS = {
  online: 'ออนไลน์', offline: 'ออฟไลน์ – sync เมื่อมีเน็ต', pending: 'กำลัง sync…',
  demo: 'DEMO (เครื่องนี้เท่านั้น)', error: 'เชื่อมต่อไม่ได้',
};

const $ = (s, el = document) => el.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pad = (n) => String(n).padStart(2, '0');
const toInput = (ms) => { const d = new Date(ms); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; };
// "HH:MM" -> timestamp บนวันเดียวกับ ref; ถ้าได้เวลาอนาคตเกิน 1 ชม. ถือว่าเป็นเมื่อวาน (ข้ามเที่ยงคืน)
const fromInput = (v, ref = Date.now()) => {
  const m = /^(\d{1,2}):(\d{2})/.exec(v || '');
  if (!m) return NaN;
  const d = new Date(ref);
  d.setHours(+m[1], +m[2], 0, 0);
  let t = d.getTime();
  if (t - Date.now() > 3600000) t -= 86400000;
  return t;
};
const hhmm = (ms) => new Date(ms).toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' });
const ago = (ms) => {
  const m = Math.max(0, Math.floor((Date.now() - ms) / 60000));
  return m < 60 ? `${m} นาที` : `${Math.floor(m / 60)} ชม. ${m % 60} น.`;
};
const cmpNo = (a, b) => String(a).localeCompare(String(b), undefined, { numeric: true });
const sexAge = (p) => [p.sex === 'M' ? 'ชาย' : p.sex === 'F' ? 'หญิง' : '', p.age !== '' && p.age != null ? `${p.age} ปี` : ''].filter(Boolean).join(' · ') || '—';

const isDead = (p) => p.loc === 'dead';
const wentOR = (p) => p.moves.some((m, i) => i > 0 && m.to === 'or');
const seenER = (p) => p.loc !== 'triage'; // ยังอยู่ Triage = ยังไม่ตรวจ, ที่อื่น = ตรวจแล้ว
// จุดที่เสียชีวิต = จุดก่อนย้ายเข้า Dead (แก้ได้)
const deathLoc = (p) => p.deadLoc || [...p.moves].reverse().find((m) => m.to === 'dead')?.from || 'triage';
const pchip = (p, extra = '') => `<button class="pchip t${p.triage}" data-no="${esc(p.no)}">${esc(p.no)}${extra}</button>`;
const countBy = (ps, fn) => {
  const m = {};
  ps.forEach((p) => { const k = fn(p); m[k] = (m[k] || 0) + 1; });
  return LOCS.filter((l) => m[l.id]).map((l) => `<span><b>${m[l.id]}</b> ${l.label}</span>`).join('') || '<span class="muted">—</span>';
};

const CAP_LOCS = ['or', 'postop', 'icu', 'burn', 'burn2'];
// เหตุการณ์ที่คนไข้มาจาก (เลือกใน sheet คนไข้ ว่างได้)
const INCIDENTS = ['งานบอล', 'งานรำลึก', 'งานเฟส', 'รถใต้ดิน'];
let logs = []; // บันทึกเหตุการณ์ [{id, at, text, createdAt}]
// เหตุการณ์สำคัญ (ปุ่มลัดใน Log event) → สถานะแผนที่ tab บน และหน้า RMC
const KEY_EVENTS = [['notify', 'รับแจ้งเหตุ'], ['hsg', 'จัดตั้ง HCG'], ['green', 'Green alert'], ['yellow', 'Yellow alert'], ['red', 'Red alert'], ['close', 'ปิดแผน']];
// ไล่ตามเวลา: ปิดแผน = รีเซ็ต; หลังปิดแล้วกด alert/HSG ใหม่ = เปิดแผนใหม่ (ต้องตรงกับ rmc.js)
function planStatus(list) {
  const ev = list.filter((e) => e.type).sort((a, b) => (a.at - b.at) || (a.createdAt - b.createdAt));
  let st = null;
  for (const e of ev) {
    if (e.type === 'close') st = { closed: true, at: e.at };
    else {
      if (!st || st.closed) st = { notify: false, hsg: false, alert: null };
      if (e.type === 'notify') st.notify = true;
      else if (e.type === 'hsg') st.hsg = true;
      else st.alert = e.type;
    }
  }
  return st;
}
function planChips(st) {
  if (!st) return '';
  if (st.closed) return '<span class="pchipst closed">ปิดแผน</span>';
  return [st.hsg ? '<span class="pchipst hsg">HCG ✓</span>' : st.notify ? '<span class="pchipst notify">รับแจ้งเหตุ</span>' : '',
    st.alert ? `<span class="pchipst a-${st.alert}">${st.alert[0].toUpperCase() + st.alert.slice(1)} alert</span>` : ''].join('');
}
let logAt = null; // เวลาในฟอร์ม log ที่ผู้ใช้แก้ (null = now)
const WARDS = ['Ortho', 'GenSx', 'VasSx', 'CVT', 'NeuroSx', 'Plastic', 'UroSx', 'PedSx', 'OB-Gyn', 'ENT', 'Eye', 'Med', 'Ped'];
const wkey = (w) => 'ward_' + w; // key ใน settings/capacity
let wardView = null; // วอร์ดที่กดเข้าไปดูใน tab Ward
const locLabel = (p) => (p.loc === 'ward' && p.ward ? `Ward · ${p.ward}` : LOC[p.loc]?.label);
const moveLabel = (m) => m.ward || LOC[m.to]?.label || m.to;
let cap = {}; // { or: 4, icu: 6 } แชร์ทุกเครื่องผ่าน settings/capacity
// used = คนไข้เดิม (นอนอยู่ก่อน drill, ใส่เอง) + คนไข้ drill ในจุดนั้น
// resv = ผู้ป่วยที่จองเตียงจุดนี้ไว้ (ยังไม่ได้ย้ายเข้า): หักจากเตียงว่างด้วย
function capOf(key, ps, resv = []) {
  const max = Number(cap[key]) || 0;
  const pre = Number(cap['pre_' + key]) || 0;
  const used = pre + ps.length;
  return { key, max, pre, drill: ps.length, used, nres: resv.length, resv, free: max - used - resv.length, ps };
}
const hasResv = (p, id) => !!p.resv?.[id] && p.loc !== id;
const resvOf = (p) => CAP_LOCS.filter((id) => hasResv(p, id));
const usedSplit = (c) => [c.pre ? `เดิม <b>${c.pre}</b>` : '', c.drill ? kindSplit(c.ps) : ''].filter(Boolean).join(' · ');
const capInfo = (id, all) => capOf(id, all.filter((p) => p.loc === id), all.filter((p) => hasResv(p, id)));
const wardInfo = (w, all) => capOf(wkey(w), all.filter((p) => p.loc === 'ward' && p.ward === w));
// "MI 2 · non-MI 1" (Refer แสดงเมื่อมี)
const kindSplit = (ps) => Object.entries(KINDS)
  .map(([k, l]) => [l, ps.filter((p) => kindOf(p) === k).length])
  .filter(([l, n], i) => i < 2 || n).map(([l, n]) => `${l} <b>${n}</b>`).join(' · ');
const freeText = (c) => (c.free > 0 ? `ว่าง ${c.free}` : c.free === 0 ? 'เต็ม' : `เกิน ${-c.free}`);
const freeCls = (c) => (c.free > 0 ? 'ok' : c.free === 0 ? 'full' : 'over');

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
    store = await openEvent(pin, onData, onStatus, (v) => { cap = v || {}; render(); fillCap(); showHosp(); },
      (l) => { logs = l; render(); });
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
    const c = CAP_LOCS.includes(l.id) ? capInfo(l.id, all) : null;
    if (c && c.max) {
      return `<button class="tab ${tab === l.id ? 'on' : ''}" data-tab="${l.id}">
        <span class="n">${ps.length}</span><span class="l">${l.label}</span><span class="cap ${freeCls(c)}">${freeText(c)}${c.nres ? ` · จอง ${c.nres}` : ''}</span></button>`;
    }
    return `<button class="tab ${tab === l.id ? 'on' : ''}" data-tab="${l.id}">
      <span class="n">${ps.length}</span><span class="l">${l.label}</span><span class="dots">${ps.length <= 20 ? dots : ''}</span></button>`;
  });
  tabs.push(`<button class="tab ${tab === 'sum' ? 'on' : ''}" data-tab="sum"><span class="n">${all.length}</span><span class="l">สรุป</span><span class="dots"></span></button>`);
  tabs.push(`<button class="tab logtab ${tab === 'log' ? 'on' : ''}" data-tab="log"><span class="n">${logs.length}</span><span class="l">Log event</span><span class="dots"></span></button>`);
  $('#plan-hdr').innerHTML = planChips(planStatus(logs)); // สถานะแผนที่หัวจอ ต่อจากชื่อ รพ.
  $('#tabs').innerHTML = tabs.join('');

  if (tab === 'log') return renderLog();
  if (tab === 'sum') { renderSummary(all); return fitSummary(); }
  if (tab === 'ward') return renderWard(all);

  // ล่าสุดที่เข้ามาในจุดนี้อยู่บนสุด (แก้ง่าย), เก่าอยู่ล่าง
  const ps = all.filter((p) => p.loc === tab)
    .sort((a, b) => (b.locAt - a.locAt) || cmpNo(b.no, a.no));
  const bar = CAP_LOCS.includes(tab) ? capBar(tab, LOC[tab].label, capInfo(tab, all))
    : (ps.length ? `<div class="kindbar">${kindSplit(ps)}</div>` : '');
  const rs = CAP_LOCS.includes(tab) ? all.filter((p) => hasResv(p, tab)).sort((a, b) => a.resv[tab] - b.resv[tab]) : [];
  const resvSec = rs.length ? `<div class="sec resv">จองไว้ ${rs.length} <span class="muted small">— ยังไม่ได้ย้ายเข้า · แตะเพื่อย้ายหรือยกเลิกจอง</span></div><div class="grid resvgrid">${rs.map(card).join('')}</div><div class="sec">อยู่ใน ${LOC[tab].label} ${ps.length}</div>` : '';
  $('#main').innerHTML = bar + resvSec + (ps.length
    ? `<div class="grid">${ps.map(card).join('')}</div>`
    : `<div class="empty">ไม่มีผู้ป่วยใน ${LOC[tab].label}</div>`);
}

const newestFirst = (a, b) => (b.locAt - a.locAt) || cmpNo(b.no, a.no);
const cards = (ps, empty) => (ps.length ? `<div class="grid">${ps.map(card).join('')}</div>` : `<div class="empty">${empty}</div>`);

function renderWard(all) {
  const inWard = all.filter((p) => p.loc === 'ward');
  if (wardView) {
    const c = wardInfo(wardView, all);
    $('#main').innerHTML = `<div class="wardhead"><button class="btn" data-wback>‹ ทุกวอร์ด</button><h2>${esc(wardView)}</h2></div>`
      + capBar(wkey(wardView), wardView, c) + cards([...c.ps].sort(newestFirst), `ไม่มีผู้ป่วยใน ${esc(wardView)}`);
    return;
  }
  const boxes = WARDS.map((w) => {
    const c = wardInfo(w, all);
    return `<button class="wbox ${c.used ? 'has' : ''}" data-ward="${esc(w)}">
      <div class="wn">${esc(w)}</div>
      <div class="wc">${c.used}<small>/${c.max || '–'}</small></div>
      ${c.pre ? `<div class="wpre">เดิม ${c.pre} · drill ${c.drill}</div>` : ''}
      <div class="wf ${c.max ? freeCls(c) : ''}">${c.max ? freeText(c) : '&nbsp;'}</div></button>`;
  }).join('');
  const un = inWard.filter((p) => !p.ward).sort(newestFirst);
  $('#main').innerHTML = (inWard.length ? `<div class="kindbar">${kindSplit(inWard)}</div>` : '')
    + `<div class="wgrid">${boxes}</div>
    <div class="sec">ยังไม่ระบุวอร์ด <b>${un.length}</b> <span class="muted small">— แตะคนไข้เพื่อเลือกวอร์ด</span></div>`
    + cards(un, 'ไม่มีผู้ป่วยรอระบุวอร์ด');
}

function stepper(key, label, val, title) {
  const a = `data-cap="${esc(key)}" data-label="${esc(label)}"`;
  return `<span class="stepper"><span class="muted">${title}</span>
    <button class="btn" ${a} data-d="-1" aria-label="ลด">−</button>
    <button class="btn capval" ${a} data-set>${val}</button>
    <button class="btn" ${a} data-d="1" aria-label="เพิ่ม">＋</button></span>`;
}
function capBar(id, label, c) {
  return `<div class="capbar">
    <div class="capnum ${c.max ? freeCls(c) : ''}">${c.max ? freeText(c) : 'ยังไม่ตั้งจำนวนเตียง'}</div>
    <div class="muted">ใช้ ${c.used}${c.max ? ` / ${c.max}` : ''} เตียง${c.used ? ` (${usedSplit(c)})` : ''}${c.nres ? ` · <span class="resv">จอง ${c.nres}</span>` : ''}</div>
    <div class="spacer"></div>
    ${stepper('pre_' + id, label + ' คนไข้เดิม', c.pre, 'คนไข้เดิม')}
    ${stepper(id, label + ' max เตียง', c.max, 'Max เตียง')}
  </div>`;
}

function card(p) {
  const rv = resvOf(p);
  const sub = [p.incident && `<span class="ibadge">${esc(p.incident)}</span>`, p.dx && `Dx: ${esc(p.dx)}`, isDead(p) && `เสียชีวิตที่ ${LOC[deathLoc(p)]?.label}`].filter(Boolean).join('  ');
  const rb = rv.length ? `<span class="rbadge">จอง ${rv.map((id) => LOC[id].label).join(', ')}</span> ` : '';
  const here = tab !== p.loc ? `<span class="muted">@ ${esc(locLabel(p))}</span> ` : '';
  return `<button class="card" data-no="${esc(p.no)}">
    <div class="no t${p.triage}">${esc(p.no)}</div>
    <div class="body"><div class="meta">${here}${kindOf(p) !== 'MI' ? `<span class="kbadge">${KINDS[kindOf(p)]}</span> ` : ''}${esc(sexAge(p))}</div><div class="dx">${rb}${sub || (rb ? '' : '&nbsp;')}</div></div>
    <div class="time"><b>${ago(p.locAt)}</b>ตั้งแต่ ${hhmm(p.locAt)}</div>
  </button>`;
}

function renderSummary(everyone) {
  // ยอดหลักนับเฉพาะ MI; เตียงว่างนับทุกคน; non-MI/Refer แยกไว้ด้านล่าง
  const all = everyone.filter((p) => kindOf(p) === 'MI');
  const others = Object.entries(KINDS).filter(([k]) => k !== 'MI')
    .map(([k, l]) => ({ l, ps: everyone.filter((p) => kindOf(p) === k).sort((a, b) => (a.triage - b.triage) || cmpNo(a.no, b.no)) }));
  const cell = (n) => `<td class="${n ? '' : 'z'}">${n}</td>`;
  const rows = LOCS.map((l) => {
    const ps = all.filter((p) => p.loc === l.id);
    const oth = others.map(({ ps: o }) => o.filter((p) => p.loc === l.id).length);
    return `<tr><td>${l.label}</td>${[1, 2, 3, 4].map((t) => cell(ps.filter((p) => p.triage == t).length)).join('')}<td><b>${ps.length}</b></td>${oth.map((n) => `<td class="oth ${n ? '' : 'z'}">${n}</td>`).join('')}</tr>`;
  }).join('');
  const tot = [1, 2, 3, 4].map((t) => all.filter((p) => p.triage == t).length);
  const bySev = (a, b) => (a.triage - b.triage) || cmpNo(a.no, b.no);
  const orPs = everyone.filter(wentOR).sort(bySev); // OR แยก MI / non-MI จึงนับทุกประเภท
  const deadPs = everyone.filter(isDead).sort(bySev);
  const tiles = [1, 2, 3, 4].map((t) => {
    const ps = all.filter((p) => p.triage == t);
    const seen = ps.filter(seenER).length;
    return `<div class="tile t${t}"><div class="tl">${TRI[t]}</div><div class="tv">${ps.length}</div>
      ${t < 4 ? `<div class="ts">ตรวจแล้ว <b>${seen}</b> · รอ <b>${ps.length - seen}</b></div>` : '<div class="ts">&nbsp;</div>'}</div>`;
  }).join('');
  $('#main').innerHTML = `<div class="tiles">${tiles}<div class="tile tot"><div class="tl">ทั้งหมด (MI)</div><div class="tv">${all.length}</div><div class="ts">ตรวจแล้ว <b>${all.filter(seenER).length}</b> · รอ <b>${all.length - all.filter(seenER).length}</b></div></div></div>
  <div class="sum-wrap"><div class="summary"><table>
    <thead><tr><th>จุด</th>${[1, 2, 3, 4].map((t) => `<th class="t${t}">${TRI[t]}</th>`).join('')}<th class="nw">รวม MI</th>${others.map(({ l }) => `<th class="oth nw">${l}</th>`).join('')}</tr></thead>
    <tbody>${rows}</tbody>
    <tfoot><tr><td>รวม</td>${tot.map((n) => `<td>${n}</td>`).join('')}<td>${all.length}</td>${others.map(({ ps: o }) => `<td class="oth">${o.length}</td>`).join('')}</tr></tfoot>
  </table></div>
  <div class="stats">
    <div class="stat">
      <div class="k">เตียงว่าง</div>
      ${CAP_LOCS.map((id) => { const c = capInfo(id, everyone); return `<div class="bedrow"><b>${LOC[id].label}</b>
        <span class="capnum ${c.max ? freeCls(c) : ''}">${c.max ? freeText(c) : '—'}</span>
        <span class="muted">${c.max ? `ใช้ ${c.used}/${c.max}` : (c.used ? `ใช้ ${c.used} · ` : '') + 'ตั้ง max ใน tab ' + LOC[id].label}</span></div>
        ${c.used || c.nres ? `<div class="muted small bedsplit">${[usedSplit(c), c.nres ? `<span class="resv">จอง <b>${c.nres}</b></span>` : ''].filter(Boolean).join(' · ')}</div>` : ''}`; }).join('')}
      ${(() => {
        const ws = WARDS.map((w) => [w, wardInfo(w, everyone)]).filter(([, c]) => c.used || c.max);
        const un = everyone.filter((p) => p.loc === 'ward' && !p.ward).length;
        return ws.length || un ? `<div class="wmini">${ws.map(([w, c]) => `<span class="${c.max ? freeCls(c) : ''}">${esc(w)} <b>${c.used}</b>${c.max ? '/' + c.max : ''}</span>`).join('')}${un ? `<span>ไม่ระบุ <b>${un}</b></span>` : ''}</div>` : '';
      })()}
    </div>
    <div class="stat">
      <div class="k">ผ่าน OR (สะสม)</div>
      <div class="v">${orPs.length}</div>
      <div class="by">${kindSplit(orPs)}</div>
      <div class="by"><span class="muted">ตอนนี้อยู่:</span>${countBy(orPs, (p) => p.loc)}</div>
      <div class="pchips">${orPs.map((p) => pchip(p, ` <small>${kindOf(p) !== 'MI' ? KINDS[kindOf(p)] + ' ' : ''}→ ${LOC[p.loc]?.label}</small>`)).join('')}</div>
    </div>

  </div>
  <div class="others">
    <div class="stat">
      <div class="k">เสียชีวิต</div>
      <div class="v">${deadPs.length}</div>
      <div class="by">${kindSplit(deadPs)}</div>
      <div class="by"><span class="muted">เสียชีวิตที่:</span>${countBy(deadPs, deathLoc)}</div>
      <div class="pchips">${deadPs.map((p) => pchip(p, ` <small>${kindOf(p) !== 'MI' ? KINDS[kindOf(p)] + ' ' : ''}@ ${LOC[deathLoc(p)]?.label}</small>`)).join('')}</div>
    </div>
    <div class="k">เคสอื่น (ไม่นับในยอด MI ด้านบน)</div>
    <div class="others-grid">${others.map(({ l, ps }) => `<div class="stat">
      <div class="k">${l} <span class="vin">${ps.length}</span></div>
      <div class="by"><span class="muted">ตอนนี้อยู่:</span>${countBy(ps, (p) => p.loc)}</div>
      <div class="pchips">${ps.map((p) => pchip(p, ` <small>→ ${LOC[p.loc]?.label}</small>`)).join('')}</div>
    </div>`).join('')}</div>
  </div></div>`;
}

// จอกว้าง: ให้หน้าสรุปพอดีจอ คอลัมน์ไหนยาวเกินเลื่อนในคอลัมน์เอง
function fitSummary() {
  const w = document.querySelector('.sum-wrap');
  if (!w) return;
  if (innerWidth < 1000) { w.style.height = ''; return; }
  w.style.height = Math.max(240, innerHeight - w.getBoundingClientRect().top - window.scrollY - 18) + 'px';
}
addEventListener('resize', fitSummary);

$('#tabs').addEventListener('click', (e) => {
  const b = e.target.closest('[data-tab]');
  if (b) { tab = b.dataset.tab; wardView = null; render(); }
});
$('#main').addEventListener('click', (e) => {
  const k = e.target.closest('[data-cap]');
  if (k) {
    const id = k.dataset.cap;
    let v = Number(cap[id]) || 0;
    if (k.hasAttribute('data-set')) {
      const s = prompt(`${k.dataset.label}`, v);
      if (s === null) return;
      v = parseInt(s, 10);
      if (!Number.isFinite(v)) return;
    } else v += Number(k.dataset.d);
    v = Math.max(0, v);
    cap = { ...cap, [id]: v };
    render();
    save(store.saveSettings({ [id]: v }));
    return;
  }
  const wb = e.target.closest('[data-ward]');
  if (wb) { wardView = wb.dataset.ward; render(); scrollTo(0, 0); return; }
  if (e.target.closest('[data-wback]')) { wardView = null; render(); return; }
  const c = e.target.closest('.card, .pchip');
  if (c) openDetail(c.dataset.no);
});
setInterval(() => { if (!document.hidden && tab !== 'sum' && tab !== 'log') render(); }, 30000);

/* ---------------- log event ---------------- */
function renderLog() {
  // ไม่ redraw ขณะพิมพ์ในหน้า log
  if ($('#main').contains(document.activeElement) && document.activeElement.matches('input, textarea')) return;
  const list = [...logs].sort((a, b) => (b.at - a.at) || (b.createdAt - a.createdAt));
  const st = planStatus(logs);
  $('#main').innerHTML = `<div class="kevs">${KEY_EVENTS.map(([k, l]) => `<button class="kev k-${k}" data-kev="${k}">${l}</button>`).join('')}
      <span class="kev-note muted small">แตะ = บันทึกเหตุการณ์ด้วยเวลาในช่องด้านล่าง · สถานะตอนนี้: ${planChips(st) || '—'}</span></div>
    <form id="log-form" class="logform">
      <input id="log-at" type="time" value="${toInput(logAt ?? Date.now())}">
      <button type="button" class="btn ghost" id="log-now">Now</button>
      <textarea id="log-text" rows="2" placeholder="พิมพ์เหตุการณ์ที่เกิด เช่น ประกาศ MRMI, เปิด OR ห้อง 2, Heli ลงจอด"></textarea>
      <button class="btn primary" type="submit">＋ บันทึก</button>
    </form>
    <div class="loghead"><b>เหตุการณ์ ${list.length}</b><span class="spacer"></span>${list.length ? '<button class="btn ghost" id="log-export">Export เหตุการณ์</button>' : ''}</div>
    ${list.length ? `<div class="loglist">${list.map((e) => `<div class="logrow" data-log="${esc(e.id)}">
      <input type="time" class="lt" value="${toInput(e.at)}">
      <textarea class="lx" rows="1">${esc(e.text)}</textarea>
      <button class="btn ghost ld" aria-label="ลบ">ลบ</button></div>`).join('')}</div>`
      : '<div class="empty">ยังไม่มีเหตุการณ์</div>'}`;
}
$('#main').addEventListener('submit', (e) => {
  if (e.target.id !== 'log-form') return;
  e.preventDefault();
  const text = $('#log-text').value.trim();
  if (!text) return $('#log-text').focus();
  addLog(text);
});
function addLog(text, type) {
  const now = Date.now();
  const at = logAt ? fromInput($('#log-at').value) : now;
  const entry = { id: now.toString(36) + Math.random().toString(36).slice(2, 6), at, text, createdAt: now };
  if (type) entry.type = type;
  logs = [...logs, entry];
  logAt = null;
  document.activeElement?.blur();
  renderLog();
  render();
  save(store.addLog(entry));
  if (type) toast(`บันทึก: ${text} ${toInput(at)}`);
}
$('#main').addEventListener('change', (e) => {
  const t = e.target;
  if (t.id === 'log-at') { logAt = t.value ? 1 : null; return; }
  const row = t.closest('[data-log]');
  if (!row) return;
  const id = row.dataset.log, old = logs.find((x) => x.id === id);
  if (!old) return;
  if (t.matches('.lt') && t.value) save(store.updateLog(id, { at: fromInput(t.value, old.at) }));
  if (t.matches('.lx')) save(store.updateLog(id, { text: t.value.trim() }));
});
$('#main').addEventListener('click', (e) => {
  const kv = e.target.closest('[data-kev]');
  if (kv) {
    const [k, l] = KEY_EVENTS.find(([x]) => x === kv.dataset.kev);
    if (k === 'close' && !confirm('บันทึก "ปิดแผน"?')) return;
    return addLog(l, k);
  }
  if (e.target.id === 'log-now') { logAt = null; $('#log-at').value = toInput(Date.now()); return; }
  if (e.target.id === 'log-export') return exportEvents();
  const d = e.target.closest('.ld');
  if (d) {
    const id = d.closest('[data-log]').dataset.log;
    if (confirm('ลบเหตุการณ์นี้?')) save(store.removeLog(id));
  }
});
$('#main').addEventListener('focusout', () => { if (tab === 'log') setTimeout(() => { if (!$('#main').contains(document.activeElement)) renderLog(); }, 0); });

/* ---------------- hospital capability (หัวข้อตาม MRMI course, Table III) ---------------- */
const capDlg = $('#cap-dlg');
const SPECIALTIES = ['Gen Surgery', 'Vasc Surg', 'Cardiac Surg', 'Neurosurg', 'Plastic/hand', 'Pediatr surg', 'Ort Surgery',
  'Urology', 'Gyn/Obst', 'Otolaryngol', 'Ophtalm', 'Internal med', 'Pulm Med', 'Nephrol', 'Neurol', 'Rheumatol',
  'Pediatr Med', 'Infection', 'Psychiatry', 'Anesthesiology', 'Emerg Med'];
const COLS = ['wards', 'beds', 'sp', 'res', 'inh', 'home'];
const SECTIONS = [
  ['ed', 'Emergency department'], ['or', 'OR'], ['postop', 'Postoperative ward'], ['icu', 'ICU'],
  ['burn', 'Burn Care Unit'], ['rad', 'Radiology'], ['heli', 'Helicopters'], ['preh', 'Prehospital teams'],
  ['other', 'Other resources'],
];
const hosp = () => cap.hospital || {};
// แถวแผนก: แก้ชื่อ เพิ่ม ลบได้ทุกแถว; รายชื่อ Table III เป็นแค่ค่าเริ่มต้น
function capRows() {
  const h = hosp();
  if (Array.isArray(h.rows)) return h.rows;
  // ข้อมูลรูปแบบเดิม (table = เฉพาะแถวที่กรอก + แถว custom)
  const saved = Array.isArray(h.table) ? h.table : [];
  const byName = Object.fromEntries(saved.filter((r) => !r.custom).map((r) => [r.name, r]));
  return [...SPECIALTIES.map((n) => ({ ...byName[n], name: n })), ...saved.filter((r) => r.custom).map(({ custom, ...r }) => r)];
}
function renderCap() {
  const h = hosp();
  const cell = (r, k) => `<td><input data-k="${k}" value="${esc(r[k] || '')}" autocomplete="off"></td>`;
  $('#cap-body').innerHTML = `
    <div class="caphead">
      <label>Hospital<input name="hname" value="${esc(h.name || '')}" autocomplete="off"></label>
      <label>Total beds<input name="htotal" value="${esc(h.total || '')}" autocomplete="off"></label>
    </div>
    <div class="captable-wrap"><table class="captable">
      <thead>
        <tr><th rowspan="2">Specialty</th><th rowspan="2">Wards</th><th rowspan="2">Beds</th><th colspan="2">Doctors total</th><th colspan="2">Doctors on call</th><th rowspan="2"></th></tr>
        <tr><th>Specialists</th><th>Residents</th><th>In hospital</th><th>At home</th></tr>
      </thead>
      <tbody>${capRows().map((r) => `<tr data-row>
        <td><input data-k="name" class="spname" value="${esc(r.name || '')}" placeholder="ชื่อแผนก" autocomplete="off"></td>
        ${COLS.map((k) => cell(r, k)).join('')}
        <td><button type="button" class="btn ghost" data-delrow aria-label="ลบแผนก">×</button></td></tr>`).join('')}</tbody>
    </table></div>
    <button type="button" class="btn ghost" data-addrow>＋ เพิ่มแผนก</button>
    ${SECTIONS.map(([k, l]) => `<label class="field">${l}<textarea name="s_${k}" rows="2">${esc(h.sec?.[k] || '')}</textarea></label>`).join('')}`;
}
function collectCap() {
  const f = $('#cap-form');
  const rows = [...f.querySelectorAll('[data-row]')].map((tr) => {
    const r = {};
    tr.querySelectorAll('input[data-k]').forEach((i) => { const v = i.value.trim(); if (v) r[i.dataset.k] = v; });
    return r;
  });
  return {
    name: f.elements.hname.value.trim(), total: f.elements.htotal.value.trim(), rows, table: null,
    sec: Object.fromEntries(SECTIONS.map(([k]) => [k, f.elements['s_' + k].value.trim()])),
  };
}
let lastCap = '';
// ชื่อ รพ. ต่อท้าย PIN ที่หัวจอ
function showHosp() { const n = cap.hospital?.name || ''; $('#hosp-label').textContent = n ? ` · ${n}` : ''; }
function saveCap() {
  const v = collectCap();
  lastCap = JSON.stringify(v);
  cap = { ...cap, hospital: v };
  showHosp();
  save(store.saveSettings({ hospital: v }));
}
// ข้อมูลจากเครื่องอื่น: วาดใหม่เมื่อไม่ได้พิมพ์อยู่
function fillCap() {
  if (!capDlg.open || JSON.stringify(cap.hospital || {}) === lastCap) return; // echo ของที่เพิ่งบันทึกเอง
  if (document.activeElement?.closest?.('#cap-form') && document.activeElement.matches('input, textarea')) return;
  renderCap();
}
$('#btn-cap').onclick = () => { renderCap(); capDlg.showModal(); };
capDlg.addEventListener('click', (e) => {
  if (e.target === capDlg || e.target.closest('[data-close]')) return capDlg.close();
  if (e.target.closest('[data-addrow]')) {
    saveCap();
    cap.hospital.rows.push({});
    renderCap();
    [...$('#cap-form').querySelectorAll('.spname')].pop()?.focus();
    return;
  }
  const d = e.target.closest('[data-delrow]');
  if (d) {
    const n = d.closest('tr').querySelector('.spname').value.trim();
    if (!confirm(`ลบแผนก ${n || '(ไม่มีชื่อ)'} ออกจากตาราง?`)) return;
    d.closest('tr').remove(); saveCap(); toast('ลบแผนกแล้ว');
  }
});
$('#cap-form').addEventListener('change', () => { saveCap(); toast('บันทึกศักยภาพ รพ. แล้ว'); });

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
$('#reg-inc').insertAdjacentHTML('beforeend', INCIDENTS.map((x) => `<option>${x}</option>`).join(''));
$('#fab').onclick = () => {
  regForm.reset();
  regForm.querySelectorAll('.seg button').forEach((b) => b.classList.remove('on'));
  regForm.querySelector('.seg[data-name="kind"] [data-v="MI"]').classList.add('on');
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
    no, kind: segVal(regForm, 'kind') || 'MI', sex: segVal(regForm, 'sex'), age: regForm.age.value.trim(), triage,
    loc: 'triage', locAt: at, dx: '', incident: regForm.incident.value || null,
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
let pickTo = null; // ปลายทางที่เลือกไว้ (ต้องกดปุ่ม "ย้าย" อีกครั้ง กันมือโดน)

function openDetail(no) {
  openNo = no;
  moveAt = null;
  pickTo = null;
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
      <div class="info"><div class="loc">${esc(locLabel(p))} · ${ago(p.locAt)}</div><div class="muted">${KINDS[kindOf(p)]} · ${esc(sexAge(p))}</div></div>
      <button class="btn ghost" data-close>ปิด</button>
    </div>

    <div class="field">ย้ายไป
      <div class="locs">${LOCS.map((l) => `<button data-pick="${l.id}" class="${p.loc === l.id ? 'cur' : ''} ${l.id === 'dead' ? 'dead' : ''} ${pickTo === l.id ? 'pick' : ''}" ${p.loc === l.id ? 'disabled' : ''}>${l.label}</button>`).join('')}
        <button id="move-go" class="go" ${pickTo && pickTo !== p.loc ? '' : 'disabled'}>${pickTo && pickTo !== p.loc ? `ย้าย → ${LOC[pickTo].label}` : 'ย้าย'}</button></div>
      ${p.loc === 'ward' ? `<label class="row wardsel">วอร์ด
        <select id="ward-sel"><option value="">— ไม่ระบุ (Ward) —</option>${WARDS.map((w) => `<option ${p.ward === w ? 'selected' : ''}>${esc(w)}</option>`).join('')}</select>
      </label>` : ''}
      ${isDead(p) ? `<label class="row small">เสียชีวิตที่
        <select id="dead-loc">${LOCS.filter((l) => !['dead', 'dc'].includes(l.id)).map((l) => `<option value="${l.id}" ${deathLoc(p) === l.id ? 'selected' : ''}>${l.label}</option>`).join('')}</select>
      </label>` : ''}
      <span class="row small muted">เวลาย้าย:
        <input id="move-at" type="time" value="${toInput(moveAt ?? Date.now())}" style="max-width:160px">
        ${moveAt ? '<button class="btn ghost" id="move-now">Now</button>' : '<span>(อัตโนมัติ = ตอนกด, แตะเพื่อแก้)</span>'}
      </span>
    </div>

    <div class="field">จองเตียง <span class="muted small">(แตะเพื่อจอง/ยกเลิก · ย้ายเข้าจริงแล้วการจองหายเอง · ไป Ward, D/C, Dead = ยกเลิกทั้งหมด)</span>
      <div class="locs resvbtns">${CAP_LOCS.map((id) => `<button data-resv="${id}" class="${hasResv(p, id) ? 'on' : ''}" ${p.loc === id || ['dead', 'dc'].includes(p.loc) ? 'disabled' : ''}>${hasResv(p, id) ? '✓ จอง ' : ''}${LOC[id].label}${hasResv(p, id) ? ` <small>${hhmm(p.resv[id])}</small>` : ''}</button>`).join('')}</div>
    </div>

    <label class="field">เหตุการณ์ <select id="inc-sel"><option value="">— ยังไม่เลือก —</option>${INCIDENTS.map((x) => `<option ${p.incident === x ? 'selected' : ''}>${x}</option>`).join('')}${p.incident && !INCIDENTS.includes(p.incident) ? `<option selected>${esc(p.incident)}</option>` : ''}</select></label>
    <label class="field">Dx <input id="dx" value="${esc(p.dx)}" placeholder="เติมทีหลังได้" autocomplete="off"></label>

    <details>
      <summary>แก้ข้อมูล / Re-triage / ประเภท</summary>
      <div class="sheet" style="padding:10px 0 0">
        <div class="seg" data-name="kind">${Object.entries(KINDS).map(([v, l]) => `<button data-kind="${v}" class="${kindOf(p) === v ? 'on' : ''}">${l}</button>`).join('')}</div>
        <div class="seg triage" data-name="triage">${[1, 2, 3, 4].map((t) => `<button data-tri="${t}" class="t${t} ${p.triage == t ? 'on' : ''}">${TRI[t]}</button>`).join('')}</div>
        <div class="seg" data-name="sex">${[['M', 'ชาย'], ['F', 'หญิง']].map(([v, l]) => `<button data-sex="${v}" class="${p.sex === v ? 'on' : ''}">${l}</button>`).join('')}</div>
        <label class="field">อายุ <input id="age" inputmode="numeric" value="${esc(p.age)}" autocomplete="off"></label>
      </div>
    </details>

    <details>
      <summary>Timeline (${p.moves.length}) – แตะเวลาเพื่อแก้</summary>
      <div class="timeline" style="padding-top:8px">
        ${p.moves.map((m, i) => `<div class="ev"><span>${i === 0 ? 'มาถึง' : '→ ' + esc(moveLabel(m))}</span>
          <input type="time" data-mi="${i}" value="${toInput(m.at)}"></div>`).join('')}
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
  if (t.dataset.pick) {
    pickTo = pickTo === t.dataset.pick ? null : t.dataset.pick; // แตะซ้ำ = ยกเลิกเลือก
    renderDetail();
  } else if (t.id === 'move-go') {
    if (!pickTo || pickTo === p.loc) return;
    const at = moveAt ?? Date.now();
    const to = pickTo;
    pickTo = null;
    const patch = { loc: to, locAt: at };
    if (to === 'dead') { patch.deadLoc = p.loc; patch.deadAt = at; }
    else if (isDead(p)) { patch.deadLoc = null; patch.deadAt = null; }
    if (p.ward) patch.ward = null;
    if (p.resv && Object.keys(p.resv).length) {
      const r = { ...p.resv };
      delete r[to];
      // ย้ายเข้าจริง = ใช้การจองนั้นแล้ว; ไป Ward / D/C / Dead = ยกเลิกการจองทั้งหมด
      patch.resv = ['ward', 'dc', 'dead'].includes(to) ? {} : r;
    }
    save(store.move(p.no, { from: p.loc, to, at }, patch));
    detDlg.close();
    toast(`#${p.no} → ${LOC[to].label}`);
  } else if (t.dataset.resv) {
    const id = t.dataset.resv, r = { ...(p.resv || {}) };
    if (r[id]) delete r[id]; else r[id] = Date.now();
    save(store.update(p.no, { resv: r }));
    toast(r[id] ? `#${p.no} จอง ${LOC[id].label}` : `#${p.no} ยกเลิกจอง ${LOC[id].label}`);
  } else if (t.dataset.tri) {
    save(store.update(p.no, { triage: Number(t.dataset.tri) }));
  } else if (t.dataset.kind) {
    save(store.update(p.no, { kind: t.dataset.kind }));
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
  else if (t.id === 'inc-sel') save(store.update(p.no, { incident: t.value || null }));
  else if (t.id === 'dead-loc') save(store.update(p.no, { deadLoc: t.value }));
  else if (t.id === 'ward-sel') {
    const w = t.value || null;
    if (w) {
      const at = moveAt ?? Date.now();
      save(store.move(p.no, { from: 'ward', to: 'ward', ward: w, at }, { ward: w, locAt: at }));
      detDlg.close();
      toast(`#${p.no} → ${w}`);
    } else save(store.update(p.no, { ward: null }));
  }
  else if (t.id === 'age') save(store.update(p.no, { age: t.value.trim() }));
  else if (t.id === 'move-at') moveAt = fromInput(t.value) || null;
  else if (t.dataset.mi != null) {
    const at = fromInput(t.value, p.moves[t.dataset.mi].at);
    if (!at) return;
    const moves = p.moves.map((m, i) => (i == t.dataset.mi ? { ...m, at } : m));
    save(store.update(p.no, { moves, locAt: moves[moves.length - 1].at }));
  }
});

/* ---------------- export ---------------- */
$('#btn-export').onclick = exportLog;
const csvCell = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
function download(name, rows) {
  const csv = '\ufeff' + rows.map((r) => r.map(csvCell).join(',')).join('\r\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
const hm = (ms) => (ms ? toInput(ms) : '');
// 1 แถว/เคส: สี, มากี่โมง, เข้า-ออก ER, ไปไหนมาบ้าง
function exportLog() {
  const head = ['No', 'ประเภท', 'เหตุการณ์', 'สี', 'เพศ', 'อายุ', 'Dx', 'มาถึง', 'เข้า ER', 'ออก ER', 'ผ่าน OR', 'ตอนนี้อยู่', 'วอร์ด', 'เสียชีวิตที่', 'เส้นทาง'];
  const rows = Object.values(patients).sort((a, b) => cmpNo(a.no, b.no)).map((p) => {
    const iEr = p.moves.findIndex((m, i) => i > 0 && m.to === 'er');
    const route = p.moves.map((m) => `${moveLabel(m)} ${hm(m.at)}`).join(' → ');
    const lastWard = [...p.moves].reverse().find((m) => m.ward)?.ward || '';
    return [p.no, KINDS[kindOf(p)], p.incident || '', TRI[p.triage], p.sex, p.age, p.dx, hm(p.moves[0]?.at),
      iEr > 0 ? hm(p.moves[iEr].at) : '', iEr > 0 ? hm(p.moves[iEr + 1]?.at) : '',
      wentOR(p) ? 'Y' : '', LOC[p.loc]?.label, lastWard, isDead(p) ? LOC[deathLoc(p)]?.label : '', route];
  });
  const d = new Date();
  download(`mrmi-log-${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}.csv`, [head, ...rows]);
  toast(`Export ${rows.length} เคส`);
}

function exportEvents() {
  const rows = [...logs].sort((a, b) => a.at - b.at).map((e) => [hm(e.at), e.text]);
  const d = new Date();
  download(`mrmi-events-${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}.csv`, [['เวลา', 'เหตุการณ์'], ...rows]);
  toast(`Export ${rows.length} เหตุการณ์`);
}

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
// Enter ในช่องตาราง = ไปช่องถัดไป ไม่ปิดหน้าต่าง
$('#cap-form').addEventListener('submit', (e) => e.preventDefault());

/* ---------------- Menu: ออก / Clear (ยืนยัน 2 ชั้น) ---------------- */
const menu = $('#menu');
const setMenu = (open) => { menu.hidden = !open; $('#btn-menu').setAttribute('aria-expanded', open); };
$('#btn-menu').onclick = (e) => { e.stopPropagation(); setMenu(menu.hidden); };
document.addEventListener('click', (e) => { if (!menu.hidden && !e.target.closest('.menu-wrap')) setMenu(false); });
menu.addEventListener('click', () => setMenu(false));

// ขั้น 1: confirm, ขั้น 2: พิมพ์ PIN ให้ตรง
function confirmTwice(what) {
  const pin = localStorage.getItem('mrmi-pin') || '';
  if (!confirm(`${what}\n\nPIN ${pin} · กู้คืนไม่ได้ · ทุกเครื่องที่ใช้ PIN นี้จะเห็นข้อมูลหายด้วย\nแนะนำกด Export log เก็บไว้ก่อน\n\nกด OK เพื่อไปขั้นยืนยัน`)) return false;
  const typed = prompt(`ยืนยันอีกครั้ง: พิมพ์ PIN "${pin}" เพื่อ${what}`);
  if (typed === null) return false;
  if (typed.trim() !== pin) { alert('PIN ไม่ตรง — ไม่ได้ลบอะไร'); return false; }
  return true;
}
function afterClear(msg) {
  openNo = null;
  if ($('#det-dlg').open) $('#det-dlg').close();
  if ($('#cap-dlg').open) $('#cap-dlg').close();
  toast(msg);
}
$('#btn-clear').onclick = async () => {
  const n = Object.keys(patients).length;
  if (!n) return toast('ไม่มีข้อมูลผู้ป่วยให้ลบ');
  if (!confirmTwice(`ลบผู้ป่วยทั้งหมด ${n} คน`)) return;
  try { await store.clearPatients(); afterClear(`ลบผู้ป่วยทั้งหมด ${n} คนแล้ว`); }
  catch (err) { console.error(err); toast('ลบไม่สำเร็จ: ' + (err.code || err.message)); }
};
$('#btn-clear-all').onclick = async () => {
  const n = Object.keys(patients).length;
  if (!confirmTwice(`ลบข้อมูลทั้งหมด (ผู้ป่วย ${n} คน, Log event ${logs.length} รายการ, จำนวนเตียง, ศักยภาพ รพ.)`)) return;
  try {
    await store.clearAll();
    cap = {}; logs = []; lastCap = '';
    showHosp(); render();
    afterClear('ลบข้อมูลทั้งหมดของ PIN นี้แล้ว');
  } catch (err) { console.error(err); toast('ลบไม่สำเร็จ: ' + (err.code || err.message)); }
};

// ให้แถบ tab ติดใต้หัวจอพอดี (หัวจอสูงขึ้นเมื่อมีสถานะแผนบนมือถือ)
new ResizeObserver(([e]) => document.documentElement.style.setProperty('--hdr-h', e.target.offsetHeight + 'px')).observe($('header.top'));
