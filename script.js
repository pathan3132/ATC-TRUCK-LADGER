const API_URL = 'https://script.google.com/macros/s/AKfycbyt33CsF4JOI7-EfZi9IxfcdMs6w8bdLySnZjmDnOdSOo0xFFLGaQbSuA48Q5QbvSQ/exec';

let ME = JSON.parse(localStorage.getItem('atc_me') || 'null');
let D = { Vehicles: [], Trips: [], Receipts: [], Expenses: [] };
let CUR = { p: 'home' }, FM = null, pending = 0, Q = Promise.resolve();

const $ = s => document.querySelector(s);
const n = v => Number(v) || 0;
const sum = (a, k) => a.reduce((s, x) => s + n(x[k]), 0);
const inr = v => '₹' + n(v).toLocaleString('en-IN');
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const fd = s => { const [y, m, d] = String(s).split('-'); return m ? `${d} ${MON[m - 1]} ${y}` : s; };
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const msg = (t, err) => {
  let m = $('#msg');
  if (!m) { m = document.createElement('span'); m.id = 'msg'; (document.querySelector('header') || document.body).appendChild(m); }
  m.textContent = t; m.className = err ? 'err' : '';
};
const byDate = a => [...a].sort((x, y) => (x.Date < y.Date ? 1 : -1));
const newId = () => 'I' + Date.now() + Math.floor(Math.random() * 1000);
const cacheD = () => localStorage.setItem('atc_D', JSON.stringify(D));

function normalize() {   // make every Date a plain yyyy-mm-dd string
  ['Trips', 'Receipts', 'Expenses'].forEach(s => D[s].forEach(r => {
    if (r.Date && !/^\d{4}-\d\d-\d\d$/.test(r.Date)) {
      const d = new Date(r.Date);
      if (!isNaN(d)) r.Date = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    }
  }));
}

// ---------- field definitions: [key, label, type, required, options] ----------
const F = {
  Vehicles: { t: 'Vehicle', f: [['VehicleNo', 'Vehicle number', 'text', 1], ['EngineNo', 'Engine number'], ['ChassisNo', 'Chassis number'], ['OwnerName', 'Owner name', 'text', 1], ['OwnerContact', 'Owner contact', 'tel']] },
  Trips: { t: 'Trip', f: [['Date', 'Date', 'date', 1], ['VehicleID', 'Vehicle', 'vehicle', 1], ['Party', 'Party name', 'text', 1], ['From', 'From', 'text', 1], ['To', 'To', 'text', 1], ['Freight', 'Freight amount (₹)', 'number', 1]] },
  Expenses: { f: [['Date', 'Date', 'date', 1], ['Type', 'Expense type', 'select', 1, ['Diesel', 'FASTag', 'Driver Payment', 'Driver Bhatta', 'Repair', 'Other']], ['Amount', 'Amount (₹)', 'number', 1], ['Remark', 'Remark (optional)']] },
  Receipts: { f: [['Date', 'Date', 'date', 1], ['Amount', 'Amount received (₹)', 'number', 1], ['Mode', 'Mode', 'select', 1, ['Cash', 'UPI', 'Bank Transfer', 'Cheque']]] }
};

function field([k, l, t, r, o], v) {
  const rq = r ? ' required' : '';
  if (t === 'vehicle') o = D.Vehicles.map(x => [x.ID, x.VehicleNo + ' - ' + x.OwnerName]);
  if (t === 'select' || t === 'vehicle') return `<label>${l}<select name="${k}"${rq}>${t === 'vehicle' ? '<option value="">Select vehicle</option>' : ''}${o.map(x => { const [a, b] = Array.isArray(x) ? x : [x, x]; return `<option value="${esc(a)}"${a === v ? ' selected' : ''}>${esc(b)}</option>`; }).join('')}</select></label>`;
  return `<label>${l}<input name="${k}" type="${t || 'text'}" value="${esc(v)}"${rq}${t === 'number' ? ' inputmode="decimal" min="0" step="any"' : ''}></label>`;
}
const fields = (sheet, row = {}) => F[sheet].f.map(f => field(f, row[f[0]] ?? (f[0] === 'Date' ? today() : ''))).join('');

// ---------- data: instant UI, background sync ----------
async function api(action, extra = {}) {
  const res = await fetch(API_URL, { method: 'POST', body: JSON.stringify({ action, token: ME && ME.token, ...extra }) });
  const j = await res.json();
  if (!j.ok) throw new Error(j.error);
  return j;
}
function fail(err) {
  if (err.message === 'AUTH') return showLogin('Session expired. Please sign in again.');
  msg(err.message === 'Failed to fetch' ? 'No internet. Last change was not saved.' : err.message, true);
}
function rerender() { try { R[CUR.p](CUR.a); } catch (e) { go('home'); } }

function sync(action, payload, undo) {
  pending++; msg('Saving...'); cacheD();
  Q = Q.then(() => api(action, payload)).then(() => {
    if (!--pending) { msg('Saved'); setTimeout(() => { if (!pending) msg(''); }, 1200); }
  }).catch(err => { pending--; undo(); cacheD(); if (CUR.p !== 'form') rerender(); fail(err); });
}
function save(sheet, id, data) {
  if (id) {
    const r = D[sheet].find(x => x.ID === id), old = { ...r };
    Object.assign(r, data);
    sync('update', { sheet, id, data }, () => Object.assign(r, old));
  } else {
    const row = { ID: newId(), ...data };
    D[sheet].push(row);
    sync('add', { sheet, data: row }, () => { D[sheet] = D[sheet].filter(x => x !== row); });
  }
}
function del(sheet, id) {
  const snap = { [sheet]: D[sheet] };
  D[sheet] = D[sheet].filter(x => x.ID !== id);
  if (sheet === 'Trips') {
    snap.Receipts = D.Receipts; snap.Expenses = D.Expenses;
    D.Receipts = D.Receipts.filter(x => x.TripID !== id); D.Expenses = D.Expenses.filter(x => x.TripID !== id);
  }
  sync('delete', { sheet, id }, () => Object.assign(D, snap));
}
function calc(t) {
  const R = D.Receipts.filter(x => x.TripID === t.ID), E = D.Expenses.filter(x => x.TripID === t.ID);
  const rec = sum(R, 'Amount'), spent = sum(E, 'Amount');
  return { R, E, rec, spent, due: n(t.Freight) - rec, profit: n(t.Freight) - spent };
}
const pl = v => `${v >= 0 ? 'Profit' : 'Loss'} ${inr(Math.abs(v))}`;

// ---------- screens ----------
function tripCard(t) {
  const c = calc(t);
  return `<button class="card tap" data-act="open" data-id="${t.ID}"><div class="top"><span class="vno">${esc(t.VehicleNo)}</span><b>${inr(t.Freight)}</b></div><div>${esc(t.From)} to ${esc(t.To)}</div><small>${esc(t.Party)} | ${fd(t.Date)}</small>
  <div class="chips"><span class="chip ${c.due > 0 ? 'bad' : 'ok'}">${c.due > 0 ? 'Due ' + inr(c.due) : 'Settled'}</span><span class="chip ${c.profit >= 0 ? 'ok' : 'bad'}">${pl(c.profit)}</span></div></button>`;
}

function rHome() {
  const m = today().slice(0, 7), mt = D.Trips.filter(t => String(t.Date).startsWith(m)), mc = mt.map(calc);
  const due = D.Trips.reduce((s, t) => s + Math.max(calc(t).due, 0), 0), mp = mc.reduce((s, c) => s + c.profit, 0);
  $('#home').innerHTML = `<div class="bar"><button class="btn a" data-act="add" data-s="Trips">+ New Trip</button><button class="btn" data-act="add" data-s="Vehicles">+ Add Vehicle</button></div>
  <div class="stats">
    <div><small>Due from parties</small><b class="red">${inr(due)}</b></div>
    <div><small>Vehicles</small><b>${D.Vehicles.length}</b></div>
    <div><small>Freight this month</small><b>${inr(sum(mt, 'Freight'))}</b></div>
    <div><small>Expenses this month</small><b>${inr(mc.reduce((s, c) => s + c.spent, 0))}</b></div>
  </div>
  <div class="card" style="margin-top:8px"><small>${mp >= 0 ? 'Profit' : 'Loss'} this month</small><b class="${mp >= 0 ? 'green' : 'red'}" style="font-size:1.3rem">${inr(Math.abs(mp))}</b></div>
  <h2>Recent trips</h2>${D.Trips.length ? byDate(D.Trips).slice(0, 8).map(tripCard).join('') : '<p class="empty">No trips yet. Tap "New Trip" to start.</p>'}`;
}

function rVehicles() {
  $('#vehicles').innerHTML = `<div class="bar"><button class="btn a" data-act="add" data-s="Vehicles">+ Add Vehicle</button></div>` +
    (D.Vehicles.length ? D.Vehicles.map(v => `<div class="card"><div class="top"><span class="vno">${esc(v.VehicleNo)}</span><small>${D.Trips.filter(t => t.VehicleID === v.ID).length} trips</small></div>
    <small style="margin-top:6px">Engine: ${esc(v.EngineNo) || '-'} | Chassis: ${esc(v.ChassisNo) || '-'}</small>
    <div>Owner: <b>${esc(v.OwnerName)}</b> ${v.OwnerContact ? `<a href="tel:${esc(v.OwnerContact)}">${esc(v.OwnerContact)}</a>` : ''}</div>
    <div class="acts"><button class="btn o" data-act="edit" data-s="Vehicles" data-id="${v.ID}">Edit</button><button class="btn o d" data-act="del" data-s="Vehicles" data-id="${v.ID}">Delete</button></div></div>`).join('') : '<p class="empty">No vehicles yet.</p>');
}

function rTrips() {
  $('#trips').innerHTML = `<div class="bar"><button class="btn a" data-act="add" data-s="Trips">+ New Trip</button></div>` +
    (D.Trips.length ? byDate(D.Trips).map(tripCard).join('') : '<p class="empty">No trips yet.</p>');
}

function rTrip(id) {
  const t = D.Trips.find(x => x.ID === id);
  if (!t) return go('trips');
  const c = calc(t);
  const list = (s, rows, line) => rows.length ? byDate(rows).map(r => `<div class="card entry"><div>${line(r)}</div><button class="x" data-act="del" data-s="${s}" data-id="${r.ID}" aria-label="Delete">✕</button></div>`).join('') : '<p class="empty">No entries yet.</p>';
  $('#trip').innerHTML = `<div class="bar"><button class="btn o" data-go="trips">Back</button><button class="btn o" data-act="edit" data-s="Trips" data-id="${t.ID}">Edit trip</button><button class="btn o d" data-act="del" data-s="Trips" data-id="${t.ID}">Delete</button></div>
  <span class="vno">${esc(t.VehicleNo)}</span>
  <h2 style="margin-top:8px">${esc(t.From)} to ${esc(t.To)}</h2><small class="sub">${esc(t.Party)} | ${fd(t.Date)}</small>
  <div class="sum" style="margin-top:12px">
    <div class="r"><span>Freight</span><b>${inr(t.Freight)}</b></div>
    <div class="r"><span>Received from party</span><span>${inr(c.rec)}</span></div>
    <div class="r"><span>Balance due from party</span><b>${inr(c.due)}</b></div>
    <div class="r"><span>Total expenses</span><span>${inr(c.spent)}</span></div>
    <div class="r big"><span>${c.profit >= 0 ? 'Profit' : 'Loss'}</span><span>${inr(Math.abs(c.profit))}</span></div>
  </div>
  <h2>Add expense</h2>
  <form class="card tf" data-sheet="Expenses" data-trip="${t.ID}">${fields('Expenses')}<button>Save expense</button></form>
  <h2>Expenses</h2>${list('Expenses', c.E, r => `<b>${inr(r.Amount)}</b> ${esc(r.Type)}<small>${fd(r.Date)} ${esc(r.Remark)}</small>`)}
  <h2>Add payment received from party</h2>
  <form class="card tf" data-sheet="Receipts" data-trip="${t.ID}">${fields('Receipts')}<button>Save payment</button></form>
  <h2>Payments received</h2>${list('Receipts', c.R, r => `<b>${inr(r.Amount)}</b> ${esc(r.Mode)}<small>${fd(r.Date)}</small>`)}`;
}

function rForm() {
  const { sheet, id } = FM, row = id ? D[sheet].find(x => x.ID === id) : {};
  if (sheet === 'Trips' && !D.Vehicles.length) { $('#formv').innerHTML = '<h2>Add a vehicle first</h2><p class="empty">A trip needs a vehicle.</p><div class="bar"><button class="btn a" data-act="add" data-s="Vehicles">Add vehicle</button></div>'; return; }
  $('#formv').innerHTML = `<h2>${id ? 'Edit' : 'New'} ${F[sheet].t.toLowerCase()}</h2><form class="card" id="ff">${fields(sheet, row)}<button>Save</button><button type="button" class="btn o" data-act="back" style="margin-top:8px;width:100%">Cancel</button></form>`;
}

// ---------- navigation ----------
const R = { home: rHome, vehicles: rVehicles, trips: rTrips, trip: rTrip, form: rForm };
function go(p, a) {
  CUR = { p, a };
  document.querySelectorAll('.page').forEach(x => x.hidden = x.id !== (p === 'form' ? 'formv' : p));
  const tab = p === 'trip' ? 'trips' : p === 'form' ? FM.nav : p;
  document.querySelectorAll('nav button').forEach(b => b.classList.toggle('on', b.dataset.go === tab));
  window.scrollTo(0, 0);
  R[p](a);
}
function openForm(sheet, id) {
  const from = CUR.p === 'form' ? { p: 'home' } : { ...CUR };
  FM = { sheet, id, back: from, nav: from.p === 'trip' ? 'trips' : from.p };
  go('form');
}

document.addEventListener('click', e => {
  const b = e.target.closest('[data-act],[data-go]');
  if (!b) return;
  if (b.dataset.go) return go(b.dataset.go);
  const { act, s, id } = b.dataset;
  if (act === 'open') go('trip', id);
  else if (act === 'add') openForm(s);
  else if (act === 'edit') openForm(s, id);
  else if (act === 'back') go(FM.back.p, FM.back.a);
  else if (act === 'del') {
    if (!confirm((s === 'Trips' ? 'All its expenses and payments will be deleted too. ' : '') + 'Delete this entry?')) return;
    del(s, id);
    s === 'Trips' ? go('trips') : rerender();
  }
});

document.addEventListener('submit', e => {
  const f = e.target;
  if (f.id === 'lf') return;
  e.preventDefault();
  const data = Object.fromEntries(new FormData(f));
  if (f.classList.contains('tf')) {            // inline entry on the trip page
    data.TripID = f.dataset.trip;
    save(f.dataset.sheet, null, data);
    return rTrip(CUR.a);
  }
  const { sheet, id } = FM;                      // vehicle / trip form
  if (sheet === 'Vehicles') {
    ['VehicleNo', 'EngineNo', 'ChassisNo'].forEach(k => data[k] = (data[k] || '').toUpperCase().trim());
    if (D.Vehicles.some(v => v.VehicleNo === data.VehicleNo && v.ID !== id)) return msg('This vehicle number already exists', true);
  }
  if (sheet === 'Trips') data.VehicleNo = D.Vehicles.find(v => v.ID === data.VehicleID).VehicleNo;
  save(sheet, id, data);
  go(FM.back.p, FM.back.a);
});

// ---------- login ----------
function showLogin(err) {
  ME = null; localStorage.removeItem('atc_me'); localStorage.removeItem('atc_D');
  $('#app').hidden = true; $('#login').hidden = false; $('#lerr').textContent = err || '';
}
$('#lf').addEventListener('submit', async e => {
  e.preventDefault();
  const btn = e.target.querySelector('button'), f = Object.fromEntries(new FormData(e.target));
  btn.disabled = true; btn.textContent = 'Signing in...'; $('#lerr').textContent = '';
  try {
    const j = await api('login', f);
    ME = { token: j.token, name: j.name };
    localStorage.setItem('atc_me', JSON.stringify(ME));
    e.target.reset(); start();
  } catch (err) { $('#lerr').textContent = err.message === 'Failed to fetch' ? 'Check your internet connection' : err.message; }
  btn.disabled = false; btn.textContent = 'Sign in';
});
$('#logout').onclick = () => { api('logout').catch(() => {}); showLogin(); };

async function start() {
  $('#login').hidden = true; $('#app').hidden = false;
  const c = localStorage.getItem('atc_D');
  if (c) { try { D = JSON.parse(c); go('home'); msg('Updating...'); } catch (e) {} } else msg('Loading...');
  try {
    const d = (await api('getAll')).data;
    if (pending) return;                           // unsynced local changes win
    D = d; normalize(); cacheD(); msg('');
    const typing = document.activeElement && document.activeElement.closest && document.activeElement.closest('form');
    if (!c) go('home'); else if (CUR.p !== 'form' && !typing) rerender();
  } catch (err) { fail(err); }
}

// ---------- PWA ----------
let promptEv;
window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); promptEv = e; $('#install').hidden = false; });
$('#install').onclick = async () => { if (promptEv) { promptEv.prompt(); promptEv = null; $('#install').hidden = true; } };
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js');

if (ME) start(); else showLogin();
