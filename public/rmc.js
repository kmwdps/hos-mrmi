// หน้า RMC: เปิดหลาย PIN พร้อมกันแบบดูอย่างเดียว (ไม่มี UI แก้ข้อมูล)
// หมายเหตุ: กติกาการนับ (MI only, ตรวจแล้ว, เตียง = เดิม + drill) ต้องตรงกับ app.js
import { openEvent, isDemo } from './store.js';

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pad = (n) => String(n).padStart(2, '0');
const hm = (ms) => { const d = new Date(ms); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; };

const LOCS = [
  ['triage', 'Triage'], ['er', 'ER'], ['or', 'OR'], ['postop', 'Post-op'], ['icu', 'ICU'],
  ['burn', 'Burn (ETT)'], ['burn2', 'Burn (non-ETT)'], ['ward', 'Ward'], ['dc', 'D/C'], ['dead', 'Dead'],
];
const LABEL = Object.fromEntries(LOCS);
const CAP_LOCS = ['or', 'postop', 'icu', 'burn', 'burn2'];
const WARDS = ['Ortho', 'GenSx', 'VasSx', 'CVT', 'NeuroSx', 'Plastic', 'UroSx', 'PedSx', 'OB-Gyn', 'ENT', 'Eye', 'Med', 'Ped'];
const TRI = [[1, 'แดง'], [2, 'เหลือง'], [3, 'เขียว'], [4, 'ดำ']];
// สถานะแผนจาก Log event (ต้องตรงกับ planStatus ใน app.js)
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
  if (!st) return '<span class="muted small">ยังไม่มีสถานะแผน</span>';
  if (st.closed) return '<span class="pchipst closed">ปิดแผน</span>';
  return [st.hsg ? '<span class="pchipst hsg">HCG ✓</span>' : st.notify ? '<span class="pchipst notify">รับแจ้งเหตุ</span>' : '',
    st.alert ? `<span class="pchipst a-${st.alert}">${st.alert[0].toUpperCase() + st.alert.slice(1)} alert</span>` : ''].join(' ');
}
const kindOf = (p) => p.kind || 'MI';
const isMI = (p) => kindOf(p) === 'MI';
const seen = (p) => p.loc !== 'triage';
const wentOR = (p) => (p.moves || []).some((m, i) => i > 0 && m.to === 'or');
const capOf = (cap, key, ps, nres = 0) => {
  const max = Number(cap[key]) || 0, pre = Number(cap['pre_' + key]) || 0, used = pre + ps.length;
  return { max, pre, drill: ps.length, used, nres, free: max - used - nres };
};
const freeText = (c) => (!c.max ? '—' : c.free > 0 ? `ว่าง ${c.free}` : c.free === 0 ? 'เต็ม' : `เกิน ${-c.free}`);
const freeCls = (c) => (!c.max ? '' : c.free > 0 ? 'ok' : c.free === 0 ? 'full' : 'over');

/* ---------- setup ---------- */
const KEY = 'mrmi-rmc-pins';
let pins = JSON.parse(localStorage.getItem(KEY) || '[]');
function drawPins() {
  const list = pins.length ? pins : ['', '', ''];
  $('#pin-list').innerHTML = list.map((p, i) => `<div class="row pinrow">
    <input class="rpin" value="${esc(p)}" placeholder="PIN รพ. ${i + 1}" autocomplete="off" inputmode="text">
    <button type="button" class="btn ghost" data-del="${i}" aria-label="ลบ">×</button></div>`).join('');
}
const readPins = () => [...document.querySelectorAll('.rpin')].map((i) => i.value.trim());
$('#add-pin').onclick = () => { pins = [...readPins(), '']; drawPins(); document.querySelectorAll('.rpin')[pins.length - 1].focus(); };
$('#pin-list').addEventListener('click', (e) => {
  const d = e.target.closest('[data-del]');
  if (d) { pins = readPins().filter((_, i) => i !== Number(d.dataset.del)); drawPins(); }
});
$('#setup-form').addEventListener('submit', (e) => {
  e.preventDefault();
  pins = [...new Set(readPins().filter((p) => p.length >= 4))];
  if (!pins.length) return alert('ใส่ PIN อย่างน้อย 1 ตัว (4 ตัวอักษรขึ้นไป)');
  localStorage.setItem(KEY, JSON.stringify(pins));
  start();
});
$('#btn-edit').onclick = () => location.reload();
drawPins();

/* ---------- board ---------- */
const H = {}; // pin -> { patients, cap, logs, status }
async function start() {
  $('#setup').hidden = true;
  $('#board').hidden = false;
  for (const pin of pins) {
    H[pin] = { patients: [], cap: {}, logs: [], status: '…' };
    // ไม่ต้องเก็บ store: หน้านี้ไม่เรียก create/update/remove เลย
    openEvent(pin,
      (ps) => { H[pin].patients = ps; draw(); },
      (st) => { H[pin].status = st; draw(); },
      (c) => { H[pin].cap = c || {}; draw(); },
      (l) => { H[pin].logs = l || []; draw(); },
    ).catch((err) => { console.error(err); H[pin].status = 'error'; draw(); });
  }
  draw();
  setInterval(() => { $('#clock').textContent = hm(Date.now()); }, 10000);
  $('#clock').textContent = hm(Date.now());
}

let raf;
const draw = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(render); };

const STATUS = { online: ['ออนไลน์', 'on'], offline: ['ออฟไลน์', 'off'], pending: ['กำลังส่ง', 'off'], demo: ['DEMO', 'demo'], error: ['เชื่อมต่อไม่ได้', 'err'] };

function render() {
  // รวมทุก รพ. (MI)
  const allMI = pins.flatMap((p) => H[p].patients.filter(isMI));
  const allOther = pins.flatMap((p) => H[p].patients.filter((x) => !isMI(x)));
  $('#totals').innerHTML = `<div class="rt-l">รวม ${pins.length} รพ. (MI)</div>
    ${TRI.map(([t, l]) => `<div class="rt t${t}"><span>${l}</span><b>${allMI.filter((p) => p.triage == t).length}</b></div>`).join('')}
    <div class="rt tot"><span>ทั้งหมด</span><b>${allMI.length}</b></div>
    <div class="rt oth"><span>non-MI / Refer</span><b>${allOther.length}</b></div>`;

  $('#cols').innerHTML = pins.map((pin) => col(pin, H[pin])).join('');
  if ($('#hc-dlg').open) renderHC();
}

/* ---------- ศักยภาพ รพ. (ดูอย่างเดียว) ---------- */
const SPECIALTIES = ['Gen Surgery', 'Vasc Surg', 'Cardiac Surg', 'Neurosurg', 'Plastic/hand', 'Pediatr surg', 'Ort Surgery',
  'Urology', 'Gyn/Obst', 'Otolaryngol', 'Ophtalm', 'Internal med', 'Pulm Med', 'Nephrol', 'Neurol', 'Rheumatol',
  'Pediatr Med', 'Infection', 'Psychiatry', 'Anesthesiology', 'Emerg Med'];
const COLS = ['wards', 'beds', 'sp', 'res', 'inh', 'home'];
const SECTIONS = [['ed', 'Emergency department'], ['or', 'OR'], ['postop', 'Postoperative ward'], ['icu', 'ICU'],
  ['burn', 'Burn Care Unit'], ['rad', 'Radiology'], ['heli', 'Helicopters'], ['preh', 'Prehospital teams'], ['other', 'Other resources']];
// ต้องตรงกับ capRows() ใน app.js
function hcRows(h) {
  if (Array.isArray(h.rows)) return h.rows;
  const saved = Array.isArray(h.table) ? h.table : [];
  const byName = Object.fromEntries(saved.filter((r) => !r.custom).map((r) => [r.name, r]));
  return [...SPECIALTIES.map((n) => ({ ...byName[n], name: n })), ...saved.filter((r) => r.custom)];
}
let hcPin = null;
function renderHC() {
  const h = H[hcPin]?.cap.hospital || {};
  $('#hc-title').textContent = `ศักยภาพ ${h.name || 'PIN ' + hcPin}`;
  const rows = hcRows(h).filter((r) => r.name && COLS.some((k) => r[k]));
  const secs = SECTIONS.filter(([k]) => h.sec?.[k]);
  $('#hc-body').innerHTML = `
    ${h.total ? `<div class="hc-total">Total beds <b>${esc(h.total)}</b></div>` : ''}
    ${rows.length ? `<div class="captable-wrap"><table class="captable ro">
      <thead>
        <tr><th rowspan="2">Specialty</th><th rowspan="2">Wards</th><th rowspan="2">Beds</th><th colspan="2">Doctors total</th><th colspan="2">Doctors on call</th></tr>
        <tr><th>Specialists</th><th>Residents</th><th>In hospital</th><th>At home</th></tr>
      </thead>
      <tbody>${rows.map((r) => `<tr><td>${esc(r.name)}</td>${COLS.map((k) => `<td class="c">${esc(r[k] || '–')}</td>`).join('')}</tr>`).join('')}</tbody>
    </table></div>` : ''}
    ${secs.map(([k, l]) => `<div class="hc-sec"><b>${l}</b><div>${esc(h.sec[k]).replace(/\n/g, '<br>')}</div></div>`).join('')}
    ${!rows.length && !secs.length && !h.total ? '<div class="empty">รพ. นี้ยังไม่ได้กรอกศักยภาพ</div>' : '<p class="muted small">แสดงเฉพาะหัวข้อที่กรอกแล้ว · อัปเดตอัตโนมัติ</p>'}`;
}
$('#cols').addEventListener('click', (e) => {
  const b = e.target.closest('[data-hc]');
  if (!b) return;
  hcPin = b.dataset.hc;
  renderHC();
  $('#hc-dlg').showModal();
});
$('#hc-close').onclick = () => $('#hc-dlg').close();
$('#hc-dlg').addEventListener('click', (e) => { if (e.target === $('#hc-dlg')) $('#hc-dlg').close(); });

function col(pin, h) {
  const all = h.patients;
  const mi = all.filter(isMI);
  const name = h.cap.hospital?.name;
  const [stText, stCls] = STATUS[h.status] || [h.status, ''];
  const tiles = TRI.map(([t, l]) => {
    const ps = mi.filter((p) => p.triage == t);
    const s = ps.filter(seen).length;
    return `<div class="rtile t${t}"><div class="rl">${l}</div><div class="rv">${ps.length}</div>${t < 4 ? `<div class="rs">ตรวจ ${s} · รอ ${ps.length - s}</div>` : '<div class="rs">&nbsp;</div>'}</div>`;
  }).join('');
  const rows = LOCS.map(([id, l]) => {
    const ps = all.filter((p) => p.loc === id);
    if (!ps.length) return '';
    const m = ps.filter(isMI).length;
    return `<tr><td>${l}</td><td class="n">${m}</td><td class="n o">${ps.length - m || ''}</td>
      <td class="dots">${TRI.map(([t]) => ps.filter((p) => isMI(p) && p.triage == t).map(() => `<i class="t${t}"></i>`).join('')).join('')}</td></tr>`;
  }).join('');
  const beds = CAP_LOCS.map((id) => {
    const c = capOf(h.cap, id, all.filter((p) => p.loc === id), all.filter((p) => p.resv?.[id] && p.loc !== id).length);
    return `<div class="rbed"><span>${LABEL[id]}</span><b class="${freeCls(c)}">${freeText(c)}</b><small>${c.max ? `${c.used}/${c.max}` : ''}${c.nres ? ` <span class="resv">จอง ${c.nres}</span>` : ''}</small></div>`;
  }).join('');
  const wards = WARDS.map((w) => [w, capOf(h.cap, 'ward_' + w, all.filter((p) => p.loc === 'ward' && p.ward === w))])
    .filter(([, c]) => c.max || c.drill)
    .map(([w, c]) => `<span class="${freeCls(c)}">${esc(w)} <b>${freeText(c)}</b></span>`).join('');
  const dead = all.filter((p) => p.loc === 'dead');
  const orAll = all.filter(wentOR);
  const logs = [...h.logs].sort((a, b) => b.at - a.at).slice(0, 5);

  return `<section class="rcol">
    <div class="rhead"><div><div class="rname">${esc(name || 'PIN ' + pin)}</div>${name ? `<div class="muted small">PIN ${esc(pin)}</div>` : ''}</div>
      <div class="rhr"><span class="rst ${stCls}">${stText}</span><button class="btn ghost rcap" data-hc="${esc(pin)}">ศักยภาพ รพ.</button></div></div>
    <div class="rplan">${planChips(planStatus(h.logs))}</div>
    <div class="rtiles">${tiles}</div>
    <div class="rline"><span>MI <b>${mi.length}</b></span><span>non-MI/Refer <b>${all.length - mi.length}</b></span><span>ผ่าน OR <b>${orAll.length}</b></span><span>เสียชีวิต <b>${dead.length}</b></span></div>
    <div class="rsec">ตอนนี้อยู่ที่</div>
    ${rows ? `<table class="rtab"><thead><tr><th></th><th>MI</th><th>อื่น</th><th></th></tr></thead><tbody>${rows}</tbody></table>` : '<div class="muted small">ยังไม่มีผู้ป่วย</div>'}
    <div class="rsec">เตียงว่าง</div>
    <div class="rbeds">${beds}</div>
    ${wards ? `<div class="rwards">${wards}</div>` : ''}
    <div class="rsec">Log event ล่าสุด</div>
    ${logs.length ? `<div class="rlogs">${logs.map((e) => `<div><b>${hm(e.at)}</b> ${esc(e.text)}</div>`).join('')}</div>` : '<div class="muted small">—</div>'}
  </section>`;
}

if (isDemo) document.title += ' (DEMO)';
