'use strict';
/* Pétale — budget perso : dépenses, revenus, prévisions et récurrences.
   Toutes les données restent sur le téléphone (fichier privé de l'appli). */

// ============================================================ Outils
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const EUR = new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR' });
const EUR0 = new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 });
const money = c => EUR.format((c || 0) / 100).replace('-', '−');
const money0 = c => EUR0.format(Math.round((c || 0) / 100)).replace('-', '−');
const sign = it => it.kind === 'income' ? '+' : it.kind === 'expense' ? '−' : '';

function parseAmount(v) {
  const s = String(v || '').replace(/\s| /g, '').replace(',', '.').replace(/[^0-9.]/g, '');
  const n = parseFloat(s);
  return isFinite(n) ? Math.round(n * 100) : 0;
}
const amountInput = c => c ? (c / 100).toFixed(2).replace('.', ',').replace(/,00$/, '') : '';

// ---- Dates (chaînes AAAA-MM-JJ, heure locale)
const pad = n => String(n).padStart(2, '0');
const ds = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const todayS = () => ds(new Date());
const dayNum = s => { const [y, m, d] = s.split('-').map(Number); return Date.UTC(y, m - 1, d) / 864e5; };
const fromDayNum = n => { const d = new Date(n * 864e5); return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`; };
const addDays = (s, n) => fromDayNum(dayNum(s) + n);
const dim = (y, m0) => new Date(y, m0 + 1, 0).getDate();
const monthKey = s => s.slice(0, 7);
const monthStart = mk => mk + '-01';
const monthEnd = mk => { const [y, m] = mk.split('-').map(Number); return `${mk}-${pad(dim(y, m - 1))}`; };
const shiftMonth = (mk, n) => { const [y, m] = mk.split('-').map(Number); const t = y * 12 + m - 1 + n; return `${Math.floor(t / 12)}-${pad(t % 12 + 1)}`; };
const addMonthsClamp = (s, n) => {
  const [y, m, d] = s.split('-').map(Number); const t = y * 12 + m - 1 + n;
  const yy = Math.floor(t / 12), mm = t % 12;
  return `${yy}-${pad(mm + 1)}-${pad(Math.min(d, dim(yy, mm)))}`;
};
const monthsBetween = (a, b) => { const [ya, ma] = a.split('-').map(Number); const [yb, mb] = b.split('-').map(Number); return (yb - ya) * 12 + (mb - ma); };
const weekday = s => new Date(dayNum(s) * 864e5).getUTCDay();

const MONTHS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
const MONTHS_S = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];
const DAYS = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];
const fmtMonth = mk => { const [y, m] = mk.split('-').map(Number); return MONTHS[m - 1] + (y === new Date().getFullYear() ? '' : ' ' + y); };
const fmtMonthFull = mk => { const [y, m] = mk.split('-').map(Number); return MONTHS[m - 1] + ' ' + y; };
function fmtShort(s) {
  const [y, m, d] = s.split('-').map(Number);
  return `${d === 1 ? '1er' : d} ${MONTHS_S[m - 1]}` + (y === new Date().getFullYear() ? '' : ' ' + y);
}
function fmtDay(s) {
  const t = todayS();
  if (s === t) return 'Aujourd’hui';
  if (s === addDays(t, 1)) return 'Demain';
  if (s === addDays(t, -1)) return 'Hier';
  const [y, m, d] = s.split('-').map(Number);
  const txt = `${DAYS[weekday(s)]} ${d === 1 ? '1er' : d} ${MONTHS[m - 1]}` + (y === new Date().getFullYear() ? '' : ' ' + y);
  return txt.charAt(0).toUpperCase() + txt.slice(1);
}

// ============================================================ Récurrences
const FREQS = {
  weekly:      { label: 'Chaque semaine',        short: 'chaque semaine',        days: 7,   perMonth: 52 / 12 },
  biweekly:    { label: 'Toutes les 2 semaines', short: 'toutes les 2 semaines', days: 14,  perMonth: 26 / 12 },
  semimonthly: { label: '2 fois par mois',       short: '2 fois par mois',                  perMonth: 2 },
  monthly:     { label: 'Chaque mois',           short: 'chaque mois',           months: 1, perMonth: 1 },
  bimonthly:   { label: 'Tous les 2 mois',       short: 'tous les 2 mois',       months: 2, perMonth: 1 / 2 },
  quarterly:   { label: 'Chaque trimestre',      short: 'chaque trimestre',      months: 3, perMonth: 1 / 3 },
  semiannual:  { label: 'Tous les 6 mois',       short: 'tous les 6 mois',       months: 6, perMonth: 1 / 6 },
  yearly:      { label: 'Chaque année',          short: 'chaque année',          months: 12, perMonth: 1 / 12 },
};

function semiDays(start) {
  const d1 = +start.slice(8);
  return [d1, d1 <= 15 ? d1 + 15 : d1 - 15].sort((a, b) => a - b);
}
function freqText(r) {
  if (r.freq === 'semimonthly') { const [a, b] = semiDays(r.start); return `le ${a === 1 ? '1er' : a} et le ${b} du mois`; }
  return FREQS[r.freq].short;
}

/** Dates d'échéance d'une récurrence comprises entre from et to (inclus). */
function occurrences(r, from, to) {
  const out = [];
  const f = FREQS[r.freq];
  if (!f) return out;
  if (from < r.start) from = r.start;
  if (r.end && to > r.end) to = r.end;
  if (from > to) return out;
  const skips = r.skips || [];
  const push = d => { if (d >= from && d <= to && !skips.includes(d)) out.push(d); };
  if (f.days) {
    const s0 = dayNum(r.start), a = dayNum(from), b = dayNum(to);
    const k = Math.max(0, Math.ceil((a - s0) / f.days));
    for (let n = s0 + k * f.days; n <= b; n += f.days) push(fromDayNum(n));
  } else if (f.months) {
    let k = Math.max(0, Math.floor(monthsBetween(r.start, from) / f.months) - 1);
    for (let g = 0; g < 5000; g++, k++) {
      const d = addMonthsClamp(r.start, k * f.months);
      if (d > to) break;
      push(d);
    }
  } else {
    const days = semiDays(r.start);
    const last = monthKey(to);
    for (let mk = monthKey(from), g = 0; mk <= last && g < 5000; mk = shiftMonth(mk, 1), g++) {
      const [y, m] = mk.split('-').map(Number); const n = dim(y, m - 1);
      const seen = new Set();
      for (const dd of days) { const v = Math.min(dd, n); if (!seen.has(v)) { seen.add(v); push(`${mk}-${pad(v)}`); } }
    }
  }
  return out;
}
const ruleActive = r => !r.end || r.end >= todayS();
function nextDate(r) {
  const t = todayS();
  const from = addDays(r.done && r.done > t ? r.done : t, 1);
  return occurrences(r, from, addDays(t, 800))[0] || null;
}

// ============================================================ Données
const COLORS = ['#F8B4C8', '#FFB5A7', '#FFD3A5', '#FDE68A', '#D4E09B', '#BBE5B3', '#A7DBD8', '#B5D3F5', '#CDB8F0', '#F5C2E7', '#E8C9A9', '#D9D2DA'];
const EMOJIS = ['🛒', '🍽️', '🍔', '☕', '🍷', '🥖', '🏠', '💡', '🔥', '💧', '📱', '📺', '🌐', '🎵', '🚗', '⛽', '🅿️', '🔧', '🚆', '🚌', '✈️', '🏍️', '🚲', '❤️‍🩹', '💊', '🦷', '👓', '💇', '🎉', '🎮', '🎬', '📚', '🎨', '⚽', '🏋️', '🏃', '👕', '👟', '💄', '🐶', '🐾', '🎁', '👶', '🎓', '💼', '⭐', '↩️', '💰', '🏦', '📈', '🧾', '🛠️', '🧹', '🌿', '🏖️', '🎟️', '💳', '🏥', '📦', '🛡️', '🧸', '💒', '🌸', '❔'];

function defaultState() {
  const c = (id, kind, emoji, name, color) => ({ id, kind, emoji, name, color, budget: 0, archived: false });
  return {
    version: 1,
    budget: 0,
    carryOver: false,
    monthStartDay: 1,   // jour habituel de début du mois
    periodStarts: {},   // débuts ajustés à la main : { 'AAAA-MM': 'AAAA-MM-JJ' }   // false : chaque mois repart de zéro (revenus − dépenses du mois)
    accounts: [{ id: 'a_main', name: 'Compte courant', emoji: '💳', initial: 0 }],
    categories: [
      c('c_besoins', 'expense', '🧾', 'Besoins', '#B5D3F5'),
      c('c_loisir', 'expense', '🎉', 'Loisir', '#F5C2E7'),
      c('c_salaire', 'income', '💼', 'Salaire', '#BBE5B3'),
      c('c_primes', 'income', '⭐', 'Primes', '#FDE68A'),
      c('c_rembours', 'income', '↩️', 'Remboursements', '#B5D3F5'),
      c('c_autres', 'income', '💰', 'Autres revenus', '#CDB8F0'),
    ],
    tx: [],      // { id, kind, amount (centimes), cat, acc, to, date, note, rule }
    rules: [],   // { id, kind, amount, cat, acc, to, note, start, freq, end, skips, done }
  };
}
function migrate(d) {
  const base = defaultState();
  if (!d || typeof d !== 'object') return base;
  for (const k of ['accounts', 'categories', 'tx', 'rules']) if (!Array.isArray(d[k])) d[k] = base[k];
  if (!d.accounts.length) d.accounts = base.accounts;
  if (typeof d.budget !== 'number') d.budget = 0;
  if (typeof d.carryOver !== 'boolean') d.carryOver = false;
  if (typeof d.monthStartDay !== 'number') d.monthStartDay = 1;
  if (!d.periodStarts || typeof d.periodStarts !== 'object') d.periodStarts = {};
  d.version = 1;
  return d;
}

const bridge = window.Android || null;
function loadState() {
  let raw = '';
  try { raw = bridge ? bridge.load() : (localStorage.getItem('petale') || ''); } catch (e) { raw = ''; }
  if (raw) { try { return migrate(JSON.parse(raw)); } catch (e) { /* fichier abîmé : on repart à zéro */ } }
  return defaultState();
}
let S = loadState();
function save() {
  const j = JSON.stringify(S);
  try {
    if (bridge) { if (!bridge.save(j)) toast('Impossible d’enregistrer'); }
    else localStorage.setItem('petale', j);
  } catch (e) { toast('Impossible d’enregistrer'); }
}

const TRANSFER_CAT = { name: 'Virement', emoji: '🔁', color: '#D9D2DA' };
const UNKNOWN_CAT = { name: 'Sans catégorie', emoji: '❔', color: '#D9D2DA' };
const cat = id => S.categories.find(c => c.id === id);
const acc = id => S.accounts.find(a => a.id === id);
const catOf = it => it.kind === 'transfer' ? TRANSFER_CAT : (cat(it.cat) || UNKNOWN_CAT);
const accName = id => (acc(id) || { name: '?' }).name;
const label = it => it.note || catOf(it).name;

/** Ajoute les échéances arrivées à date comme opérations réelles. */
function materialize() {
  const t = todayS();
  let added = 0;
  for (const r of S.rules) {
    const from = r.done ? addDays(r.done, 1) : r.start;
    for (const d of occurrences(r, from, t)) {
      S.tx.push({ id: uid(), kind: r.kind, amount: r.amount, cat: r.cat, acc: r.acc, to: r.to || null, date: d, note: r.note || '', rule: r.id });
      added++;
    }
    if (!r.done || r.done < t) r.done = t;
  }
  return added;
}

// ---- Calculs
const isPlanned = it => !!it.virtual || it.date > todayS();

/** Opérations réelles + échéances à venir entre deux dates. */
function itemsBetween(from, to, { withVirtual = true } = {}) {
  const out = S.tx.filter(x => x.date >= from && x.date <= to);
  if (withVirtual) {
    const t = todayS();
    for (const r of S.rules) {
      const after = r.done && r.done > t ? r.done : t;
      for (const d of occurrences(r, addDays(after, 1) > from ? addDays(after, 1) : from, to)) {
        out.push({ virtual: true, id: `v|${r.id}|${d}`, rule: r.id, kind: r.kind, amount: r.amount, cat: r.cat, acc: r.acc, to: r.to || null, date: d, note: r.note || '' });
      }
    }
  }
  return out;
}
function effect(it, accId) {
  if (!accId) return it.kind === 'income' ? it.amount : it.kind === 'expense' ? -it.amount : 0;
  let v = 0;
  if (it.acc === accId) v += it.kind === 'income' ? it.amount : -it.amount;
  if (it.kind === 'transfer' && it.to === accId) v += it.amount;
  return v;
}
function initial(accId) { return accId ? ((acc(accId) || {}).initial || 0) : S.accounts.reduce((s, a) => s + (a.initial || 0), 0); }
/** Solde à la fin du jour `upTo` ; avec withPlanned, compte aussi ce qui est prévu jusque-là. */
function balance(accId, upTo, withPlanned) {
  const t = todayS();
  let v = initial(accId);
  for (const x of S.tx) {
    if (x.date > upTo) continue;
    if (!withPlanned && x.date > t) continue;
    v += effect(x, accId);
  }
  if (withPlanned && upTo > t) {
    for (const it of itemsBetween(addDays(t, 1), upTo)) if (it.virtual) v += effect(it, accId);
  }
  return v;
}
const currentBalance = (accId = null) => balance(accId, todayS(), false);
function monthSummary(mk) {
  const items = itemsBetween(periodStart(mk), periodEnd(mk));
  const r = { inDone: 0, inPlan: 0, outDone: 0, outPlan: 0, items };
  for (const it of items) {
    const p = isPlanned(it);
    if (it.kind === 'income') p ? r.inPlan += it.amount : r.inDone += it.amount;
    if (it.kind === 'expense') p ? r.outPlan += it.amount : r.outDone += it.amount;
  }
  return r;
}
const carry = () => S.carryOver === true;

// ---- Périodes « mois » : du jour de début choisi (ex. le 22) à la veille du suivant ; chaque début est ajustable.
const startDay = () => Math.min(28, Math.max(1, S.monthStartDay || 1));
function defaultPeriodStart(mk) {
  const sd = startDay();
  if (sd === 1) return mk + '-01';
  return `${sd > 15 ? shiftMonth(mk, -1) : mk}-${pad(sd)}`;   // après le 15 : la période porte le nom du mois où elle finit
}
const periodStart = mk => (S.periodStarts && S.periodStarts[mk]) || defaultPeriodStart(mk);
const periodEnd = mk => addDays(periodStart(shiftMonth(mk, 1)), -1);
function periodKey(date) {
  const sd = startDay(), d = +date.slice(8);
  let mk = monthKey(date);
  if (sd !== 1) mk = sd > 15 ? (d >= sd ? shiftMonth(mk, 1) : mk) : (d >= sd ? mk : shiftMonth(mk, -1));
  for (let g = 0; g < 4; g++) {
    if (date < periodStart(mk)) mk = shiftMonth(mk, -1);
    else if (date > periodEnd(mk)) mk = shiftMonth(mk, 1);
    else break;
  }
  return mk;
}
const customPeriods = () => startDay() !== 1 || Object.keys(S.periodStarts || {}).length > 0;
const fmtRange = mk => `${fmtShort(periodStart(mk))} → ${fmtShort(periodEnd(mk))}`;
/** Revenus − dépenses du mois, du 1er jusqu'à `upTo` inclus (prévu compris au-delà d'aujourd'hui). */
function monthNet(mk, upTo) {
  const end = upTo && upTo < periodEnd(mk) ? upTo : periodEnd(mk);
  if (end < periodStart(mk)) return 0;
  return itemsBetween(periodStart(mk), end).reduce((v, it) => v + effect(it), 0);
}
/** Pour un compte : revenus − dépenses ± virements de la période, du début jusqu'à `upTo` inclus. */
function monthNetAcc(mk, upTo, accId) {
  const end = upTo && upTo < periodEnd(mk) ? upTo : periodEnd(mk);
  if (end < periodStart(mk)) return 0;
  return itemsBetween(periodStart(mk), end).reduce((v, it) => v + effect(it, accId), 0);
}
const homeAccounts = () => { const l = S.accounts.filter(a => a.home !== false); return l.length ? l : S.accounts; };
function forecastEnd(mk) {
  const end = periodEnd(mk);
  return balance(null, end, end > todayS());
}

// ============================================================ Interface : état
const UI = { tab: 'home', month: periodKey(todayS()), opsMode: 'list', opsFilter: 'all', opsQuery: '', calDay: null, statsKind: 'expense', statsPlanned: false };
const view = $('#view');

function toast(msg) {
  const el = $('#toast'); el.textContent = msg; el.classList.add('show');
  clearTimeout(toast.t); toast.t = setTimeout(() => el.classList.remove('show'), 2200);
}

function setTab(tab) {
  UI.tab = tab;
  render();
  view.scrollTop = 0;
}
$$('#tabs .tab').forEach(b => b.addEventListener('click', () => setTab(b.dataset.tab)));
$('#fab').addEventListener('click', () => openEditor({ mode: 'new', freq: UI.tab === 'plan' ? 'monthly' : 'once' }));

function render() {
  $$('#tabs .tab').forEach(b => b.classList.toggle('on', b.dataset.tab === UI.tab));
  const fn = { home: renderHome, ops: renderOps, plan: renderPlan, stats: renderStats }[UI.tab];
  view.innerHTML = fn();
  wire(view);
}

function monthNav() {
  return `<div class="month-nav">
    <button class="icon-btn flat" data-act="prev-month" aria-label="Mois précédent">‹</button>
    <span class="label-wrap"><span class="label" data-act="this-month">${esc(fmtMonth(UI.month))}</span>${customPeriods() ? `<span class="range" data-act="edit-period">${fmtRange(UI.month)} ✎</span>` : ''}</span>
    <button class="icon-btn flat" data-act="next-month" aria-label="Mois suivant">›</button>
  </div>`;
}

function rowHTML(it, o = {}) {
  const c = catOf(it);
  const planned = isPlanned(it);
  const subs = [];
  if (o.showDate) subs.push(fmtShort(it.date));
  if (it.kind === 'transfer') subs.push(`${esc(accName(it.acc))} → ${esc(accName(it.to))}`);
  else {
    if (it.note && it.note !== c.name) subs.push(esc(c.name));
    if (S.accounts.length > 1) subs.push(esc(accName(it.acc)));
  }
  if (it.rule) { const r = S.rules.find(x => x.id === it.rule); if (r && o.showFreq !== false) subs.push(esc(freqText(r))); }
  const cls = it.kind === 'income' ? 'in' : it.kind === 'expense' ? '' : 'muted';
  const popGuess = typeof bankIsPopoteGuess === 'function' && bankIsPopoteGuess(it);
  return `<div class="row${planned ? ' planned' : ''}${it.toValidate ? ' tovalidate' : ''}" data-open="${esc(it.id)}">
    <button class="chk${it.cleared ? ' on' : ''}" data-act="check" data-id="${esc(it.id)}" aria-label="${it.cleared ? 'Passée sur le compte' : 'Pas encore passée sur le compte'}">✓</button>
    <div class="ico" style="background:${c.color}">${c.emoji}</div>
    <div class="mid"><div class="t">${esc(label(it))}${it.toValidate && !popGuess ? '<span class="tag val">à valider</span>' : ''}${planned ? '<span class="tag">prévu</span>' : ''}${it.rule ? '<span class="tag rep">↻</span>' : ''}</div>
      ${subs.length || popGuess ? `<div class="s">${popGuess ? '<span class="tag pop" style="margin:0 4px 0 0">popote ?</span>' : ''}${subs.join(' · ')}</div>` : ''}</div>
    <div class="amt"><div class="${cls}">${sign(it)}${money(it.amount)}</div>${o.after != null ? `<div class="s">solde ${money0(o.after)}</div>` : ''}</div>
  </div>`;
}
function groupByDay(items, desc = true, o = {}) {
  const sorted = items.slice().sort((a, b) => desc ? (b.date.localeCompare(a.date) || (b.id > a.id ? 1 : -1)) : (a.date.localeCompare(b.date)));
  let html = '', cur = null, buf = [];
  const flush = () => {
    if (!buf.length) return;
    const tot = buf.reduce((s, x) => s + effect(x), 0);
    html += `<div class="day-head"><span>${esc(fmtDay(cur))}</span><span>${tot ? (tot > 0 ? '+' : '') + money(tot) : ''}</span></div><div class="list">${buf.map(x => rowHTML(x, o)).join('')}</div>`;
    buf = [];
  };
  for (const it of sorted) { if (it.date !== cur) { flush(); cur = it.date; } buf.push(it); }
  flush();
  return html;
}
function empty(e, txt) { return `<div class="empty"><div class="e">${e}</div>${txt}</div>`; }

function budgetBar(spent, planned, budget, color) {
  const tot = Math.max(budget, spent + planned, 1);
  const over = spent + planned > budget;
  const c1 = over ? 'var(--out)' : color;
  return `<div class="bar"><i style="width:${(spent / tot * 100).toFixed(1)}%;background:${c1}"></i><i class="planned" style="width:${(planned / tot * 100).toFixed(1)}%;background:${c1}"></i></div>`;
}

// ============================================================ Accueil
function renderHome() {
  const t = todayS();
  const mk = UI.month;
  const isCur = mk === periodKey(t);
  const sum = monthSummary(mk);
  const past = periodEnd(mk) < t, future = periodStart(mk) > t;
  const endS = periodEnd(mk);
  let heroLbl;
  if (past) heroLbl = carry() ? `Solde au ${fmtShort(endS)}` : 'Solde du mois';
  else heroLbl = carry() ? `Solde prévu au ${fmtShort(endS)}` : future ? 'Solde prévu du mois' : `Solde du mois prévu au ${fmtShort(endS)}`;
  const accLines = homeAccounts().map(a => {
    const end = carry() ? balance(a.id, endS, !past) : monthNetAcc(mk, null, a.id);
    const now = isCur ? (carry() ? currentBalance(a.id) : monthNetAcc(mk, t, a.id)) : null;
    return `<div class="acc-line"><div><div class="n">${a.emoji} ${esc(a.name)}</div>${now != null ? `<div class="sub">aujourd’hui ${money(now)}</div>` : ''}</div><div class="v${end < 0 ? ' neg' : ''}">${money(end)}</div></div>`;
  }).join('');
  let h = `<div class="top">${monthNav()}<button class="icon-btn" data-act="settings" aria-label="Réglages">⚙️</button></div>`;

  if (!S.setupDone) {
    const n = S.rules.length;
    h += `<div class="card welcome"><p><b>Bienvenue 🌸</b> Deux étapes pour bien démarrer :</p>
      <p>${n ? '✅' : '1.'} Ajoute ton salaire et tes dépenses fixes (loyer, abonnements…)${n ? ` : ${n} ajoutée${n > 1 ? 's' : ''}` : ''}.</p>
      <button class="btn ghost" data-act="new-rule" style="margin-bottom:14px">Ajouter une récurrence</button>
      ${carry() ? `<p>2. Indique ensuite le solde de ton compte tel que ta banque l’affiche aujourd’hui.</p>
      <button class="btn" data-act="edit-acc" data-id="${S.accounts[0].id}">Indiquer mon solde</button>` : `<p>2. Note ensuite tes dépenses au fil du mois : chaque mois repart de zéro.</p>`}
      <div class="center small" style="margin-top:12px"><span class="muted" data-act="skip-setup">${carry() ? 'Passer' : 'C’est compris'}</span></div></div>`;
  }

  h += `<div class="card hero"><div class="lbl">${heroLbl}</div>${accLines}</div>`;
  if (typeof bankHomeCards === 'function') h += bankHomeCards();

  // Budgets
  const withBudget = S.categories.filter(c => c.kind === 'expense' && c.budget > 0 && !c.archived);
  if (S.budget > 0 || withBudget.length) {
    h += `<div class="card"><h2><span>Budgets du mois</span><span class="link" data-act="budgets">Gérer</span></h2>`;
    if (S.budget > 0) {
      const rest = S.budget - sum.outDone - sum.outPlan;
      let perDay = '';
      if (isCur && rest > 0) perDay = ` · ≈ ${money0(rest / (dayNum(periodEnd(mk)) - dayNum(t) + 1))} par jour`;
      h += `<div class="budget-row"><div class="head"><span>💰 Toutes dépenses</span><span class="${rest < 0 ? 'out' : 'muted'}">${money0(sum.outDone + sum.outPlan)} / ${money0(S.budget)}</span></div>
        ${budgetBar(sum.outDone, sum.outPlan, S.budget, 'var(--accent)')}
        <div class="small ${rest < 0 ? 'out' : 'muted'}">${rest >= 0 ? `Reste ${money(rest)}${perDay}` : `Dépassé de ${money(-rest)}`}${sum.outPlan ? ' (prévu compris)' : ''}</div></div>`;
    }
    if (withBudget.length) {
      h += `<div style="margin-top:${S.budget > 0 ? 16 : 0}px">`;
      for (const c of withBudget) {
        let sp = 0, pl = 0;
        for (const it of sum.items) if (it.kind === 'expense' && it.cat === c.id) isPlanned(it) ? pl += it.amount : sp += it.amount;
        const rest = c.budget - sp - pl;
        h += `<div class="budget-row"><div class="head"><span>${c.emoji} ${esc(c.name)}</span><span class="${rest < 0 ? 'out' : 'muted'}">${money0(sp + pl)} / ${money0(c.budget)}</span></div>${budgetBar(sp, pl, c.budget, c.color)}
          <div class="small ${rest < 0 ? 'out' : 'muted'}">${rest >= 0 ? `Reste ${money(rest)}` : `Dépassé de ${money(-rest)}`}</div></div>`;
      }
      h += '</div>';
    }
    h += '</div>';
  } else {
    h += `<div class="card"><h2><span>Budgets</span><span class="link" data-act="budgets">Créer</span></h2><div class="small muted">Fixe un montant à ne pas dépasser chaque mois, au total ou par type (besoins, loisir), pour suivre ce qu’il te reste.</div></div>`;
  }

  // Prochaines échéances
  const upcoming = itemsBetween(addDays(t, 1), addDays(t, 31)).filter(isPlanned).sort((a, b) => a.date.localeCompare(b.date)).slice(0, 5);
  h += `<div class="card" style="padding-bottom:6px"><h2><span>À venir</span><span class="link" data-act="goto" data-tab="plan">Tout voir</span></h2>`;
  h += upcoming.length ? `<div class="list" style="box-shadow:none;margin:0 -14px">${upcoming.map(x => rowHTML(x, { showDate: true, showFreq: false })).join('')}</div>`
    : `<div class="small muted" style="padding-bottom:10px">Rien de prévu dans les 30 prochains jours.</div>`;
  h += '</div>';

  // Dernières opérations
  const recent = S.tx.filter(x => x.date <= t).sort((a, b) => b.date.localeCompare(a.date)).slice(0, 5);
  h += `<div class="card" style="padding-bottom:6px"><h2><span>Dernières opérations</span><span class="link" data-act="goto" data-tab="ops">Tout voir</span></h2>`;
  h += recent.length ? `<div class="list" style="box-shadow:none;margin:0 -14px">${recent.map(x => rowHTML(x, { showDate: true, showFreq: false })).join('')}</div>`
    : `<div class="small muted" style="padding-bottom:10px">Appuie sur + pour noter ta première dépense.</div>`;
  h += '</div>';
  return h;
}

// ============================================================ Opérations
function renderOps() {
  let h = `<div class="top">${monthNav()}<button class="icon-btn" data-act="ops-mode" aria-label="Changer de vue">${UI.opsMode === 'list' ? '📅' : '📃'}</button></div>`;
  const mk = UI.month;
  if (UI.opsMode === 'cal') return h + renderCalendar(mk);

  h += `<input class="search" type="search" placeholder="🔍 Rechercher (note, catégorie, montant)" value="${esc(UI.opsQuery)}" data-input="ops-query">`;
  const f = UI.opsFilter;
  h += `<div class="chips">${[['all', 'Tout'], ['expense', 'Dépenses'], ['income', 'Revenus'], ['tovalidate', 'À valider'], ['planned', 'Prévues'], ['unchecked', 'À pointer']].map(([k, l]) => `<button class="chip${f === k ? ' on' : ''}" data-act="ops-filter" data-v="${k}">${l}</button>`).join('')}</div>`;
  h += `<div id="ops-list">${opsList()}</div>`;
  return h;
}
function opsList() {
  const q = UI.opsQuery.trim().toLowerCase();
  let items;
  if (q) {
    const t = todayS();
    items = itemsBetween('0000-01-01', addDays(t, 31));
  } else items = itemsBetween(periodStart(UI.month), periodEnd(UI.month));
  const f = UI.opsFilter;
  items = items.filter(it => f === 'all' || (f === 'planned' ? isPlanned(it) : f === 'unchecked' ? !it.cleared && !isPlanned(it) : f === 'tovalidate' ? !!it.toValidate : it.kind === f));
  if (q) {
    const qn = q.replace(',', '.');
    items = items.filter(it => (label(it) + ' ' + catOf(it).name + ' ' + (it.amount / 100).toFixed(2)).toLowerCase().includes(qn));
  }
  if (!items.length) return empty(q ? '🔎' : '🌱', q ? 'Aucun résultat.' : 'Aucune opération ce mois-ci.');
  const tot = items.reduce((s, x) => s + effect(x), 0);
  let valAll = '';
  if (f === 'tovalidate') {
    const pop = typeof bankIsPopoteGuess === 'function' ? items.filter(bankIsPopoteGuess).length : 0;
    if (items.length - pop) valAll += `<button class="btn" style="margin-bottom:10px" data-act="validate-all">Tout valider (${items.length - pop})</button>`;
    if (pop) valAll += `<button class="btn ghost" style="margin-bottom:10px" data-act="popote-all">🍻 Ignorer les popotes (${pop})</button>`;
  }
  const head = valAll + `<div class="small muted" style="padding:0 4px 4px">${items.length} opération${items.length > 1 ? 's' : ''}${q ? ' (tout l’historique et le mois à venir)' : ''} · ${tot > 0 ? '+' : ''}${money(tot)}</div>`;
  return head + groupByDay(items, true);
}

function renderCalendar(mk) {
  const from = periodStart(mk), to = periodEnd(mk);
  const items = itemsBetween(from, to);
  const byDay = {};
  for (const it of items) {
    const d = byDay[it.date] || (byDay[it.date] = { out: 0, inc: 0 });
    if (it.kind === 'expense') d.out += it.amount;
    if (it.kind === 'income') d.inc += it.amount;
  }
  const t = todayS();
  const first = (weekday(from) + 6) % 7;
  let h = '<div class="card" style="padding:12px"><div class="cal">' + ['L', 'M', 'M', 'J', 'V', 'S', 'D'].map(d => `<div class="wd">${d}</div>`).join('');
  for (let i = 0; i < first; i++) h += '<div class="d blank"></div>';
  if (!UI.calDay || UI.calDay < from || UI.calDay > to) UI.calDay = t >= from && t <= to ? t : null;
  for (let s = from; s <= to; s = addDays(s, 1)) {
    const v = byDay[s], day = +s.slice(8);
    const lbl = (day === 1 || s === from) && s.slice(0, 7) !== to.slice(0, 7) ? `${day} ${MONTHS_S[+s.slice(5, 7) - 1]}` : day;
    h += `<button class="d${s === t ? ' today' : ''}${s === UI.calDay ? ' sel' : ''}${s > t ? ' future' : ''}" data-act="cal-day" data-d="${s}"><span class="n">${lbl}</span>
      ${v && v.out ? `<span class="v out">−${money0(v.out).replace(/\s?€/, '')}</span>` : ''}${v && v.inc ? `<span class="v in">+${money0(v.inc).replace(/\s?€/, '')}</span>` : ''}</button>`;
  }
  h += '</div></div>';
  if (UI.calDay) {
    const day = items.filter(x => x.date === UI.calDay);
    h += day.length ? groupByDay(day) : `<div class="day-head"><span>${esc(fmtDay(UI.calDay))}</span></div>` + empty('🌼', 'Rien ce jour-là.');
  } else h += `<div class="small muted center" style="padding:10px">Touche un jour pour voir ses opérations.</div>`;
  return h;
}

// ============================================================ Prévu
function renderPlan() {
  const t = todayS();
  const horizon = addDays(t, 92);
  let h = `<div class="top"><h1>Prévu</h1></div>`;

  // Courbe du solde prévu
  const planned = itemsBetween(addDays(t, 1), horizon).filter(isPlanned).sort((a, b) => a.date.localeCompare(b.date) || (a.kind === 'income' ? -1 : 1));
  const start = carry() ? currentBalance() : monthNet(periodKey(t), t);
  const pts = [];
  let bal = start, j = 0, minV = start, minD = null;
  for (let i = 0; i <= 92; i++) {
    const d = addDays(t, i);
    if (!carry() && i > 0 && d === periodStart(periodKey(d))) bal = 0;   // chaque mois repart de zéro
    while (j < planned.length && planned[j].date === d) { bal += effect(planned[j]); j++; }
    pts.push(bal);
    if (bal < minV) { minV = bal; minD = d; }
  }
  h += `<div class="card"><h2><span>${carry() ? 'Solde prévu sur 3 mois' : 'Solde de chaque mois, prévu sur 3 mois'}</span></h2>${projectionChart(pts)}`;
  const neg = pts.findIndex(v => v < 0);
  if (neg >= 0) h += `<div class="note" style="margin:10px 0 0;color:var(--out)">⚠️ ${carry() ? 'Ton solde' : 'Le solde du mois'} passerait sous zéro ${neg === 0 ? 'dès aujourd’hui' : 'le ' + fmtShort(addDays(t, neg))}.</div>`;
  else if (minD) h += `<div class="small muted" style="margin-top:8px">Point le plus bas : ${money(minV)}, le ${fmtShort(minD)}</div>`;
  h += '</div>';

  // Récurrences
  const active = S.rules.filter(ruleActive);
  const ended = S.rules.filter(r => !ruleActive(r));
  let fixOut = 0, fixIn = 0;
  for (const r of active) { const m = r.amount * FREQS[r.freq].perMonth; if (r.kind === 'expense') fixOut += m; if (r.kind === 'income') fixIn += m; }
  h += `<div class="section-title">Récurrences</div>`;
  if (active.length) {
    h += `<div class="duo"><div class="card stat"><div class="lbl">Revenus fixes</div><div class="val in">${money0(fixIn)}</div><div class="sub">en moyenne par mois</div></div>
      <div class="card stat"><div class="lbl">Charges fixes</div><div class="val out">${money0(fixOut)}</div><div class="sub">en moyenne par mois</div></div></div>`;
    const sorted = active.slice().sort((a, b) => (a.kind === b.kind ? 0 : a.kind === 'income' ? -1 : 1) || ((nextDate(a) || '9') .localeCompare(nextDate(b) || '9')));
    h += `<div class="list">${sorted.map(ruleRow).join('')}</div>`;
  } else {
    h += `<div class="card small muted">Ajoute ici ton salaire, ton loyer, tes abonnements… Ils seront comptés automatiquement à chaque échéance et dans tes prévisions.</div>`;
  }
  h += `<button class="btn ghost" style="margin-top:12px" data-act="new-rule">＋ Ajouter une dépense ou un revenu récurrent</button>`;

  // Échéances à venir avec solde après chaque opération
  h += `<div class="section-title">Échéances à venir</div>`;
  const next = planned.filter(x => x.date <= addDays(t, 62));
  if (next.length) {
    let run = start, runMonth = periodKey(t);
    const rows = next.map(x => {
      if (!carry() && periodKey(x.date) !== runMonth) { runMonth = periodKey(x.date); run = 0; }
      run += effect(x); return { x, after: run };
    });
    let cur = null, buf = [];
    const flush = () => { if (buf.length) { h += `<div class="day-head"><span>${esc(fmtMonthFull(cur).replace(/^./, c => c.toUpperCase()))}</span></div><div class="list">${buf.join('')}</div>`; buf = []; } };
    for (const { x, after } of rows) { const mk = periodKey(x.date); if (mk !== cur) { flush(); cur = mk; } buf.push(rowHTML(x, { showDate: true, after, showFreq: false })); }
    flush();
  } else h += empty('🌤️', 'Rien de prévu pour les deux prochains mois.');

  if (ended.length) {
    h += `<div class="section-title">Terminées</div><div class="list" style="opacity:.7">${ended.map(ruleRow).join('')}</div>`;
  }
  return h;
}
function ruleRow(r) {
  const c = catOf(r);
  const nd = nextDate(r);
  const sub = [esc(freqText(r))];
  if (nd) sub.push(fmtShort(nd));
  else if (r.end) sub.push('terminée le ' + fmtShort(r.end));
  const cls = r.kind === 'income' ? 'in' : r.kind === 'expense' ? '' : 'muted';
  return `<div class="row" data-act="edit-rule" data-id="${r.id}">
    <div class="ico" style="background:${c.color}">${c.emoji}</div>
    <div class="mid"><div class="t">${esc(r.note || c.name)}</div><div class="s">${sub.join(' · ')}</div></div>
    <div class="amt"><div class="${cls}">${sign(r)}${money(r.amount)}</div></div></div>`;
}
function projectionChart(pts) {
  const W = 320, H = 120, P = 6;
  const min = Math.min(0, ...pts), max = Math.max(...pts, 1);
  const x = i => P + i * (W - 2 * P) / (pts.length - 1);
  const y = v => 18 + (max - v) * (H - 18 - 16) / ((max - min) || 1);
  let d = `M${x(0)},${y(pts[0])}`;
  for (let i = 1; i < pts.length; i++) d += ` H${x(i).toFixed(1)} V${y(pts[i]).toFixed(1)}`;
  const area = d + ` V${y(min)} H${x(0)} Z`;
  const t = todayS();
  let marks = '';
  for (let k = 1; k <= 3; k++) {
    const mk = shiftMonth(periodKey(t), k); const i = dayNum(periodStart(mk)) - dayNum(t);
    if (i > 0 && i < pts.length) marks += `<line x1="${x(i)}" x2="${x(i)}" y1="18" y2="${H - 14}" stroke="var(--line)" stroke-dasharray="3 3"/><text x="${x(i) + 3}" y="${H - 2}" font-size="10" fill="var(--muted)">${MONTHS_S[+mk.slice(5) - 1]}</text>`;
  }
  const zero = min < 0 ? `<line x1="${P}" x2="${W - P}" y1="${y(0)}" y2="${y(0)}" stroke="var(--out)" stroke-width="1" stroke-dasharray="4 3"/>` : '';
  return `<svg viewBox="0 0 ${W} ${H}" width="100%" style="display:block">${marks}
    <path d="${area}" fill="var(--accent)" opacity=".15"/>${zero}
    <path d="${d}" fill="none" stroke="var(--accent)" stroke-width="2.2" stroke-linejoin="round"/>
    <text x="${P}" y="${P + 10}" font-size="11" fill="var(--muted)">auj. ${money0(pts[0])}</text>
    <text x="${W - P}" y="${P + 10}" font-size="11" font-weight="700" fill="var(--ink)" text-anchor="end">${money0(pts[pts.length - 1])}</text></svg>`;
}

// ============================================================ Statistiques
function renderStats() {
  const mk = UI.month;
  let h = `<div class="top">${monthNav()}</div>`;
  h += `<div class="seg kind" style="margin-bottom:12px">${[['expense', 'Dépenses'], ['income', 'Revenus']].map(([k, l]) => `<button data-act="stats-kind" data-v="${k}" class="${UI.statsKind === k ? 'on' : ''}">${l}</button>`).join('')}</div>`;
  const all = itemsBetween(periodStart(mk), periodEnd(mk)).filter(it => it.kind === UI.statsKind);
  const hasPlanned = all.some(isPlanned);
  const items = UI.statsPlanned ? all : all.filter(it => !isPlanned(it));
  const by = new Map();
  for (const it of items) by.set(it.cat, (by.get(it.cat) || 0) + it.amount);
  const total = items.reduce((s, x) => s + x.amount, 0);
  const parts = [...by.entries()].sort((a, b) => b[1] - a[1]).map(([id, v]) => ({ c: cat(id) || UNKNOWN_CAT, v }));

  h += '<div class="card">';
  if (hasPlanned) h += `<div class="toggle-row"><span>Inclure le prévu</span><label class="switch"><input type="checkbox" data-act="stats-planned" ${UI.statsPlanned ? 'checked' : ''}><i></i></label></div>`;
  if (!total) h += empty('🌷', UI.statsKind === 'expense' ? 'Aucune dépense sur ce mois.' : 'Aucun revenu sur ce mois.');
  else {
    h += `<div class="donut-wrap">${donut(parts, total)}</div><div class="legend">`;
    for (const p of parts) {
      const pct = Math.round(p.v / total * 100);
      const b = UI.statsKind === 'expense' && p.c.budget ? ` <span class="pct">/ ${money0(p.c.budget)}</span>` : '';
      h += `<div class="row" data-act="stats-cat" data-id="${p.c.id || ''}"><div class="ico" style="background:${p.c.color}">${p.c.emoji}</div><div class="mid"><div class="t">${esc(p.c.name)}</div><div class="pct">${pct} %</div></div><div class="amt">${money(p.v)}${b}</div></div>`;
    }
    h += '</div>';
  }
  h += '</div>';

  // 6 derniers mois
  const months = []; for (let k = 5; k >= 0; k--) months.push(shiftMonth(mk, -k));
  const data = months.map(m => { const s = monthSummary(m); return { m, inc: s.inDone + (UI.statsPlanned ? s.inPlan : 0), out: s.outDone + (UI.statsPlanned ? s.outPlan : 0) }; });
  const withData = data.filter(d => d.inc || d.out);
  const avgOut = withData.length ? withData.reduce((s, d) => s + d.out, 0) / withData.length : 0;
  h += `<div class="card"><h2><span>6 derniers mois</span></h2>${barsChart(data)}
    <div class="small muted" style="margin-top:8px">Dépenses moyennes : <b style="color:var(--ink)">${money0(avgOut)}</b> par mois${withData.length < 6 ? ` (sur ${withData.length} mois)` : ''}</div></div>`;
  return h;
}
function donut(parts, total) {
  const R = 70, C = 2 * Math.PI * R, gap = parts.length > 1 ? 3 : 0;
  let off = 0, segs = '';
  for (const p of parts) {
    const len = p.v / total * C;
    segs += `<circle r="${R}" cx="90" cy="90" fill="none" stroke="${p.c.color}" stroke-width="26" stroke-dasharray="${Math.max(len - gap, 0.5).toFixed(2)} ${(C - Math.max(len - gap, 0.5)).toFixed(2)}" stroke-dashoffset="${(-off).toFixed(2)}" transform="rotate(-90 90 90)"/>`;
    off += len;
  }
  return `<svg width="190" height="190" viewBox="0 0 180 180">${segs}
    <text x="90" y="86" text-anchor="middle" font-size="12" fill="var(--muted)">Total</text>
    <text x="90" y="106" text-anchor="middle" font-size="18" font-weight="700" fill="var(--ink)">${money0(total)}</text></svg>`;
}
function barsChart(data) {
  const W = 320, H = 140, base = H - 18;
  const max = Math.max(1, ...data.map(d => Math.max(d.inc, d.out)));
  const gw = W / data.length, bw = 14;
  let s = '';
  data.forEach((d, i) => {
    const cx = gw * i + gw / 2;
    const hi = d.inc / max * (base - 10), ho = d.out / max * (base - 10);
    s += `<rect x="${cx - bw - 1}" y="${base - hi}" width="${bw}" height="${hi}" rx="4" fill="var(--in)" opacity=".75"/>`;
    s += `<rect x="${cx + 1}" y="${base - ho}" width="${bw}" height="${ho}" rx="4" fill="var(--out)" opacity=".75"/>`;
    s += `<text x="${cx}" y="${H - 3}" text-anchor="middle" font-size="11" fill="${d.m === UI.month ? 'var(--ink)' : 'var(--muted)'}" font-weight="${d.m === UI.month ? 700 : 400}">${MONTHS_S[+d.m.slice(5) - 1]}</text>`;
  });
  return `<svg viewBox="0 0 ${W} ${H}" width="100%" style="display:block">${s}</svg>
    <div class="small muted" style="display:flex;gap:14px;justify-content:center;margin-top:4px"><span><b class="in">■</b> revenus</span><span><b class="out">■</b> dépenses</span></div>`;
}

// ============================================================ Événements de la page
view.addEventListener('click', onClick);
function wire(root) {
  const q = $('[data-input="ops-query"]', root);
  if (q) q.addEventListener('input', () => { UI.opsQuery = q.value; $('#ops-list').innerHTML = opsList(); });
  const sp = $('[data-act="stats-planned"]', root);
  if (sp) sp.addEventListener('change', () => { UI.statsPlanned = sp.checked; render(); });
}
function onClick(e) {
  const open = e.target.closest('[data-open]');
  const a = e.target.closest('[data-act]');
  if (a && a.matches('input')) return;
  if (a) {
    const act = a.dataset.act;
    switch (act) {
      case 'prev-month': UI.month = shiftMonth(UI.month, -1); render(); return;
      case 'next-month': UI.month = shiftMonth(UI.month, 1); render(); return;
      case 'this-month': UI.month = periodKey(todayS()); render(); return;
      case 'edit-period': editPeriod(UI.month); return;
      case 'budgets': openBudgets(); return;
      case 'settings': openSettings(); return;
      case 'set-budget': openBudgets(); return;
      case 'goto': setTab(a.dataset.tab); return;
      case 'ops-mode': UI.opsMode = UI.opsMode === 'list' ? 'cal' : 'list'; render(); return;
      case 'ops-filter': UI.opsFilter = a.dataset.v; render(); return;
      case 'check': toggleCleared(a.dataset.id); return;
      default: if (typeof bankAction === 'function' && bankAction(act, a)) return;
      case 'cal-day': UI.calDay = a.dataset.d; render(); return;
      case 'stats-kind': UI.statsKind = a.dataset.v; render(); return;
      case 'stats-cat': if (a.dataset.id) { UI.tab = 'ops'; UI.opsMode = 'list'; UI.opsFilter = UI.statsKind; UI.opsQuery = (cat(a.dataset.id) || {}).name || ''; render(); } return;
      case 'new-rule': openEditor({ mode: 'new', freq: 'monthly' }); return;
      case 'edit-rule': openEditor({ mode: 'rule', ruleId: a.dataset.id }); return;
      case 'edit-acc': editAccount(a.dataset.id); return;
      case 'skip-setup': S.setupDone = true; save(); render(); return;
    }
  }
  if (open) openItem(open.dataset.open);
}
function toggleCleared(key) {
  const y = view.scrollTop;
  if (key.startsWith('v|')) {
    // Échéance prévue déjà passée sur le compte : elle devient une opération réelle, pointée.
    const [, ruleId, date] = key.split('|');
    const r = S.rules.find(x => x.id === ruleId); if (!r) return;
    (r.skips = r.skips || []).push(date);
    S.tx.push({ id: uid(), kind: r.kind, amount: r.amount, cat: r.cat, acc: r.acc, to: r.to || null, date, note: r.note || '', rule: r.id, cleared: true });
  } else {
    const t = S.tx.find(x => x.id === key); if (!t) return;
    t.cleared = !t.cleared;
  }
  save();
  if (UI.tab === 'ops' && $('#ops-list')) $('#ops-list').innerHTML = opsList(); else render();
  view.scrollTop = y;
}
/** Première fois : l'historique d'avant le mois en cours est considéré comme pointé. */
function initCleared() {
  if (S.clearedInit) return;
  const cut = periodStart(periodKey(todayS()));
  for (const t of S.tx) if (t.cleared == null) t.cleared = t.date < cut;
  S.clearedInit = true;
  save();
}
function openItem(key) {
  if (key.startsWith('v|')) {
    const [, ruleId, date] = key.split('|');
    openEditor({ mode: 'occurrence', ruleId, date });
  } else openEditor({ mode: 'tx', id: key });
}

// ============================================================ Fenêtres (feuilles)
const layer = $('#sheet-layer');
const stack = [];
let dialogClose = null;
function pushSheet(builder) { stack.push(builder); drawSheet(); }
function popSheet() { stack.pop(); if (stack.length) drawSheet(); else { layer.classList.remove('open'); layer.innerHTML = ''; } }
function closeAll() { stack.length = 0; layer.classList.remove('open'); layer.innerHTML = ''; }
function drawSheet() {
  layer.innerHTML = '<div class="scrim"></div><div class="sheet"><div class="grab"></div><div class="sheet-body"></div></div>';
  layer.classList.add('open');
  $('.scrim', layer).addEventListener('click', popSheet);
  stack[stack.length - 1]($('.sheet-body', layer));
}
function ask(msg, okLabel = 'Confirmer') {
  return new Promise(res => {
    const el = document.createElement('div');
    el.style.cssText = 'position:fixed;inset:0;z-index:30';
    el.innerHTML = `<div class="scrim"></div><div class="dialog"><p>${esc(msg)}</p><div class="inline"><button class="btn ghost" data-r="0">Annuler</button><button class="btn" data-r="1">${esc(okLabel)}</button></div></div>`;
    document.body.appendChild(el);
    const done = v => { el.remove(); dialogClose = null; res(v); };
    dialogClose = () => done(false);
    el.addEventListener('click', e => { const b = e.target.closest('[data-r]'); if (b) done(b.dataset.r === '1'); else if (e.target.classList.contains('scrim')) done(false); });
  });
}
/** Fenêtre de choix : renvoie la valeur choisie, ou null si annulé. */
function choose(msg, options) {
  return new Promise(res => {
    const el = document.createElement('div');
    el.style.cssText = 'position:fixed;inset:0;z-index:30';
    el.innerHTML = `<div class="scrim"></div><div class="dialog"><p>${esc(msg)}</p>${options.map((o, i) => `<button class="btn${o.ghost ? ' ghost' : ''}" data-r="${i}">${esc(o.label)}</button>`).join('')}<button class="btn danger" data-r="-1">Annuler</button></div>`;
    document.body.appendChild(el);
    const done = v => { el.remove(); dialogClose = null; res(v); };
    dialogClose = () => done(null);
    el.addEventListener('click', e => { const b = e.target.closest('[data-r]'); if (b) done(+b.dataset.r < 0 ? null : options[+b.dataset.r].value); else if (e.target.classList.contains('scrim')) done(null); });
  });
}
const SCOPE = verb => [{ value: 'one', label: `${verb} seulement celle-ci` }, { value: 'following', label: `${verb} celle-ci et les suivantes`, ghost: true }];

/** Arrête une récurrence la veille de `date` et retire ses opérations liées à partir de cette date. */
function cutRule(rule, date) {
  S.tx = S.tx.filter(y => !(y.rule === rule.id && y.date >= date));
  rule.end = addDays(date, -1);
  if (rule.skips) rule.skips = rule.skips.filter(d => d < date);
  if (rule.end < rule.start) {
    S.rules = S.rules.filter(r => r !== rule);
    for (const y of S.tx) if (y.rule === rule.id) y.rule = null;
  }
}
window.handleBack = () => {
  if (dialogClose) { dialogClose(); return true; }
  if (stack.length) { popSheet(); return true; }
  if (UI.tab !== 'home') { setTab('home'); return true; }
  return false;
};
function afterChange(msg) {
  materialize();
  save();
  closeAll();
  render();
  if (msg) toast(msg);
}

// ============================================================ Saisie d'une opération
function openEditor(o) {
  const t = todayS();
  let f, rule = null, tx = null;
  if (o.mode === 'new') {
    f = { kind: 'expense', amount: 0, cat: null, acc: S.accounts[0].id, to: null, date: t, note: '', freq: o.freq || 'once', end: '', cleared: false };
  } else if (o.mode === 'tx') {
    tx = S.tx.find(x => x.id === o.id); if (!tx) return;
    f = { kind: tx.kind, amount: tx.amount, cat: tx.cat, acc: tx.acc, to: tx.to, date: tx.date, note: tx.note, freq: 'once', end: '', cleared: !!tx.cleared };
    rule = tx.rule ? S.rules.find(r => r.id === tx.rule) : null;
  } else {
    rule = S.rules.find(r => r.id === o.ruleId); if (!rule) return;
    f = { kind: rule.kind, amount: rule.amount, cat: rule.cat, acc: rule.acc, to: rule.to, date: o.mode === 'occurrence' ? o.date : rule.start, note: rule.note, freq: rule.freq, end: rule.end || '', cleared: false };
  }
  if (f.kind === 'transfer' && !f.to) f.to = (S.accounts.find(a => a.id !== f.acc) || {}).id || null;
  let firstDraw = true;

  pushSheet(function draw(el) {
    const mode = o.mode;
    const isRule = mode === 'rule' || (mode === 'new' && f.freq !== 'once');
    const title = { new: isRule ? 'Nouvelle récurrence' : 'Nouvelle opération', tx: 'Opération', occurrence: 'Échéance prévue', rule: 'Récurrence' }[mode];
    const cats = S.categories.filter(c => c.kind === f.kind && (!c.archived || c.id === f.cat));
    if (f.kind !== 'transfer' && !cats.some(c => c.id === f.cat)) f.cat = (cats[0] || {}).id || null;
    const kinds = [['expense', 'Dépense'], ['income', 'Revenu']];
    if (S.accounts.length > 1) kinds.push(['transfer', 'Virement']);
    const accOpts = sel => S.accounts.map(a => `<option value="${a.id}" ${a.id === sel ? 'selected' : ''}>${a.emoji} ${esc(a.name)}</option>`).join('');
    const showFreq = mode === 'new' || mode === 'rule' || (mode === 'tx' && !rule);

    let h = `<h3><span>${title}</span><button class="icon-btn flat" data-x="close">✕</button></h3>`;
    if (mode === 'occurrence') {
      h += `<div class="note">Échéance du <b>${fmtShort(o.date)}</b> de la récurrence <b>${esc(rule.note || catOf(rule).name)}</b> (${esc(freqText(rule))}). En enregistrant, tu choisiras de modifier celle-ci seulement ou aussi les suivantes. <span class="link" style="color:var(--accent);font-weight:700" data-x="series">Modifier toute la série</span></div>`;
    }
    if (mode === 'tx' && tx.toValidate) {
      h += `<div class="note" style="border:1.5px solid var(--out)">🏦 Ajoutée automatiquement depuis ta banque${tx.bankLabel ? ` : <b>${esc(tx.bankLabel)}</b>` : ''}. Vérifie la catégorie et la note, puis valide.
        ${tx.kind !== 'transfer' && typeof bankMarkPopote === 'function' ? `<button class="btn ghost" style="margin-top:10px;padding:10px" data-x="popote">🍻 C’est la popote : ne pas compter</button>` : ''}</div>`;
    }
    if (mode === 'tx' && rule) {
      h += `<div class="note">Fait partie de la récurrence <b>${esc(rule.note || catOf(rule).name)}</b> (${esc(freqText(rule))}). En enregistrant, tu choisiras de modifier celle-ci seulement ou aussi les suivantes. <span style="color:var(--accent);font-weight:700" data-x="series">Modifier la récurrence</span></div>`;
    }
    h += `<div class="seg kind">${kinds.map(([k, l]) => `<button data-x="kind" data-v="${k}" class="${f.kind === k ? 'on' : ''}">${l}</button>`).join('')}</div>`;
    h += `<div class="amount-box"><input id="f-amount" inputmode="decimal" placeholder="0" value="${esc(amountInput(f.amount))}" autocomplete="off"><span class="cur">€</span></div>`;

    if (f.kind === 'transfer') {
      h += `<div class="field inline"><div><label>Depuis</label><select class="inp" id="f-acc">${accOpts(f.acc)}</select></div><div><label>Vers</label><select class="inp" id="f-to">${accOpts(f.to)}</select></div></div>`;
    } else {
      h += `<div class="field"><label>Catégorie</label><div class="cat-grid">${cats.map(c => `<button class="cat-btn${c.id === f.cat ? ' on' : ''}" data-x="cat" data-v="${c.id}"><span class="e" style="background:${c.color}">${c.emoji}</span><span>${esc(c.name)}</span></button>`).join('')}</div></div>`;
      if (S.accounts.length > 1) h += `<div class="field"><label>Compte</label><select class="inp" id="f-acc">${accOpts(f.acc)}</select></div>`;
    }
    h += `<div class="field"><label>Note</label><input class="inp" id="f-note" placeholder="${f.kind === 'income' ? 'Ex. : salaire de décembre' : 'Ex. : boulangerie, loyer…'}" value="${esc(f.note)}"></div>`;

    if (showFreq) {
      h += `<div class="field"><label>Répétition</label><select class="inp" id="f-freq">
        ${mode === 'rule' ? '' : `<option value="once" ${f.freq === 'once' ? 'selected' : ''}>Une seule fois</option>`}
        ${Object.entries(FREQS).map(([k, v]) => `<option value="${k}" ${f.freq === k ? 'selected' : ''}>${v.label}</option>`).join('')}</select></div>`;
    }
    if (!isRule && mode !== 'rule') h += `<div class="toggle-row" data-x="cleared"><span>✓ Passée sur le compte</span><span class="switch" style="pointer-events:none"><input type="checkbox" disabled ${f.cleared ? 'checked' : ''}><i></i></span></div>`;
    const dateLbl = isRule ? 'Première échéance' : 'Date';
    h += `<div class="field"><label>${dateLbl}</label><input class="inp" type="date" id="f-date" value="${f.date}">
      ${isRule ? `<div class="small muted" id="f-freqhint" style="margin:6px 4px 0">${freqHint(f)}</div>` : `<div class="quick">${[[-1, 'Hier'], [0, 'Aujourd’hui'], [1, 'Demain']].map(([n, l]) => `<button class="chip${f.date === addDays(t, n) ? ' on' : ''}" data-x="day" data-v="${n}">${l}</button>`).join('')}</div>`}</div>`;
    if (isRule) {
      h += `<div class="field"><label>Jusqu’au (facultatif)</label><input class="inp" type="date" id="f-end" value="${f.end}"></div>`;
      if (mode === 'new' && f.date < t) h += `<div class="note">Les échéances déjà passées depuis le ${fmtShort(f.date)} seront ajoutées à tes opérations${S.setupDone && carry() ? ' : si ton solde était déjà juste, réajuste-le ensuite dans Réglages › Comptes' : ''}.</div>`;
    }
    h += `<button class="btn" data-x="save">${mode === 'tx' && tx.toValidate ? 'Valider' : 'Enregistrer'}</button>`;
    if (mode === 'tx') h += `<button class="btn danger" data-x="delete">${rule ? 'Supprimer l’échéance…' : 'Supprimer l’opération'}</button>`;
    if (mode === 'occurrence') h += `<button class="btn danger" data-x="skip">Supprimer l’échéance…</button>`;
    if (mode === 'rule') {
      if (ruleActive(rule)) h += `<button class="btn ghost" data-x="stop">Arrêter la récurrence</button>`;
      h += `<button class="btn danger" data-x="delete-rule">Supprimer la récurrence</button>`;
    }
    el.innerHTML = h;

    // Champs → état
    const amt = $('#f-amount', el);
    amt.addEventListener('input', () => { f.amount = parseAmount(amt.value); });
    const bind = (id, k) => { const i = $(id, el); if (i) i.addEventListener('change', () => { f[k] = i.value; if (k === 'freq' || k === 'date') draw(el); }); };
    bind('#f-acc', 'acc'); bind('#f-to', 'to'); bind('#f-freq', 'freq'); bind('#f-date', 'date'); bind('#f-end', 'end');
    const note = $('#f-note', el); note.addEventListener('input', () => { f.note = note.value; });
    if (firstDraw && mode === 'new') setTimeout(() => amt.focus(), 250);
    firstDraw = false;

    el.onclick = async e => {
      const b = e.target.closest('[data-x]'); if (!b) return;
      const x = b.dataset.x;
      if (x === 'close') return popSheet();
      if (x === 'kind') { f.kind = b.dataset.v; if (f.kind === 'transfer') { f.cat = null; if (!f.to || f.to === f.acc) f.to = (S.accounts.find(a => a.id !== f.acc) || {}).id; } return draw(el); }
      if (x === 'cat') { f.cat = b.dataset.v; $$('.cat-btn', el).forEach(c => c.classList.toggle('on', c === b)); return; }
      if (x === 'day') { f.date = addDays(t, +b.dataset.v); return draw(el); }
      if (x === 'cleared') { f.cleared = !f.cleared; $('.switch input', b).checked = f.cleared; return; }
      if (x === 'popote') {
        const name = bankPopoteName(tx);
        bankMarkPopote(tx);
        return afterChange(name ? `Pas comptée. « ${name} » sera signalé comme popote` : 'Pas comptée');
      }
      if (x === 'series') { stack.pop(); return openEditor({ mode: 'rule', ruleId: rule.id }); }
      if (x === 'save') return saveEditor();
      if (x === 'delete' && !rule) {
        if (await ask('Supprimer cette opération ?', 'Supprimer')) {
          S.tx = S.tx.filter(y => y !== tx);
          afterChange('Opération supprimée');
        }
        return;
      }
      if (x === 'skip' || x === 'delete') {
        const date = mode === 'occurrence' ? o.date : tx.date;
        const scope = await choose(`Supprimer l’échéance du ${fmtShort(date)} de « ${rule.note || catOf(rule).name} » ?`, SCOPE('Supprimer'));
        if (!scope) return;
        if (scope === 'one') {
          if (mode === 'occurrence') (rule.skips = rule.skips || []).push(o.date);
          else S.tx = S.tx.filter(y => y !== tx);
          return afterChange('Échéance supprimée');
        }
        cutRule(rule, date);
        return afterChange('Échéances supprimées à partir du ' + fmtShort(date));
      }
      if (x === 'stop') {
        if (await ask('Arrêter cette récurrence à partir d’aujourd’hui ? Les opérations passées sont conservées.', 'Arrêter')) {
          rule.end = t;
          afterChange('Récurrence arrêtée');
        }
        return;
      }
      if (x === 'delete-rule') {
        if (await ask('Supprimer cette récurrence ? Les opérations déjà passées restent dans ton historique.', 'Supprimer')) {
          S.rules = S.rules.filter(r => r !== rule);
          for (const y of S.tx) if (y.rule === rule.id) y.rule = null;
          afterChange('Récurrence supprimée');
        }
      }
    };
  });

  async function saveEditor() {
    if (!f.amount || f.amount <= 0) { toast('Indique un montant'); $('#f-amount', layer).focus(); return; }
    if (f.kind !== 'transfer' && !f.cat) { toast('Choisis une catégorie'); return; }
    if (f.kind === 'transfer' && f.acc === f.to) { toast('Choisis deux comptes différents'); return; }
    if (!f.date) { toast('Indique une date'); return; }
    const base = { kind: f.kind, amount: f.amount, cat: f.kind === 'transfer' ? null : f.cat, acc: f.acc, to: f.kind === 'transfer' ? f.to : null, note: f.note.trim() };
    const mode = o.mode;
    if (mode === 'new' || (mode === 'tx' && !rule && f.freq !== 'once')) {
      if (f.freq === 'once') {
        const merged = typeof bankMergeManual === 'function' && bankMergeManual({ ...base, date: f.date });
        if (merged) return afterChange('Déjà reçue de la banque : opération fusionnée et validée');
        S.tx.push({ id: uid(), ...base, date: f.date, rule: null, cleared: f.cleared });
        return afterChange(f.date > todayS() ? 'Opération prévue ajoutée' : 'Opération ajoutée');
      }
      if (f.end && f.end < f.date) { toast('La date de fin est avant la première échéance'); return; }
      if (mode === 'tx') S.tx = S.tx.filter(y => y !== tx);
      S.rules.push({ id: uid(), ...base, start: f.date, freq: f.freq, end: f.end || null, skips: [], done: null });
      return afterChange('Récurrence ajoutée');
    }
    if ((mode === 'tx' && rule) || mode === 'occurrence') {
      const from = mode === 'occurrence' ? o.date : tx.date;
      const scope = await choose(`Appliquer la modification à quelles échéances de « ${rule.note || catOf(rule).name} » ?`, SCOPE('Modifier'));
      if (!scope) return;
      if (scope === 'following') {
        // La série s'arrête la veille ; une nouvelle série reprend avec les nouvelles valeurs.
        const r = rule, origEnd = rule.end;
        cutRule(r, from);
        S.rules.push({ id: uid(), ...base, start: f.date, freq: r.freq, end: origEnd && origEnd >= f.date ? origEnd : null, skips: [], done: null });
        return afterChange('Échéances modifiées à partir du ' + fmtShort(f.date));
      }
    }
    if (mode === 'tx') {
      const wasNew = tx.toValidate;
      Object.assign(tx, base, { date: f.date, cleared: f.cleared, toValidate: false });
      return afterChange(wasNew ? 'Opération validée' : 'Opération modifiée');
    }
    if (mode === 'occurrence') {
      (rule.skips = rule.skips || []).push(o.date);
      S.tx.push({ id: uid(), ...base, date: f.date, rule: rule.id, cleared: f.cleared });
      return afterChange('Échéance modifiée');
    }
    if (mode === 'rule') {
      if (f.end && f.end < f.date) { toast('La date de fin est avant la première échéance'); return; }
      const startChanged = f.date !== rule.start || f.freq !== rule.freq;
      Object.assign(rule, base, { start: f.date, freq: f.freq, end: f.end || null });
      if (startChanged) rule.skips = [];
      return afterChange('Récurrence modifiée');
    }
  }
}
function freqHint(f) {
  if (f.freq === 'once' || !FREQS[f.freq] || !f.date) return '';
  const r = { start: f.date, freq: f.freq, end: f.end || null, skips: [] };
  const next = occurrences(r, f.date, addDays(f.date, 800)).slice(0, 3);
  return 'Échéances : ' + next.map(fmtShort).join(', ') + '…';
}

// ============================================================ Réglages
function openSettings() {
  pushSheet(function draw(el) {
    const exp = S.categories.filter(c => c.kind === 'expense' && !c.archived);
    const inc = S.categories.filter(c => c.kind === 'income' && !c.archived);
    const catRows = list => list.map(c => `<div class="settings-row" data-s="cat" data-id="${c.id}"><span>${c.emoji} ${esc(c.name)}</span><span class="r">${c.budget ? money0(c.budget) + ' / mois' : ''} ›</span></div>`).join('');
    el.innerHTML = `<h3><span>Réglages</span><button class="icon-btn flat" data-s="close">✕</button></h3>
      <div class="section-title">Budget</div>
      <div class="list"><div class="settings-row" data-s="budget"><span>💰 Budgets</span><span class="r">${budgetSummary()} ›</span></div>
        <div class="settings-row" data-s="period"><span>📅 Début du mois</span><span class="r">${startDay() === 1 ? 'le 1er' : 'le ' + startDay()}${Object.keys(S.periodStarts).length ? ' (ajusté)' : ''} ›</span></div>
        <div class="settings-row" data-s="carry"><span>🔁 Reporter le reste sur le mois suivant<br><span class="small muted">${carry() ? 'Le solde suit tes comptes d’un mois à l’autre.' : 'Chaque mois repart de zéro.'}</span></span><span class="switch" style="pointer-events:none"><input type="checkbox" disabled ${carry() ? 'checked' : ''}><i></i></span></div></div>
      <div class="section-title">Comptes</div>
      <div class="list">${S.accounts.map(a => `<div class="settings-row" data-s="acc" data-id="${a.id}"><span>${a.emoji} ${esc(a.name)}</span><span class="r">${carry() ? money(currentBalance(a.id)) + ' ' : ''}›</span></div>`).join('')}
        <div class="settings-row" data-s="acc-new"><span style="color:var(--accent);font-weight:600">＋ Ajouter un compte</span></div></div>
      <div class="section-title">Catégories de dépenses</div>
      <div class="list">${catRows(exp)}<div class="settings-row" data-s="cat-new" data-k="expense"><span style="color:var(--accent);font-weight:600">＋ Nouvelle catégorie</span></div></div>
      <div class="section-title">Catégories de revenus</div>
      <div class="list">${catRows(inc)}<div class="settings-row" data-s="cat-new" data-k="income"><span style="color:var(--accent);font-weight:600">＋ Nouvelle catégorie</span></div></div>
      ${typeof bankSettingsHTML === 'function' ? bankSettingsHTML() : ''}
      <div class="section-title">Sauvegarde</div>
      <div class="list">
        <div class="settings-row" data-s="export"><span>📤 Exporter une sauvegarde</span><span class="r">›</span></div>
        <div class="settings-row" data-s="import"><span>📥 Restaurer une sauvegarde</span><span class="r">›</span></div>
        <div class="settings-row" data-s="wipe"><span style="color:var(--out)">🗑️ Tout effacer</span></div>
      </div>
      <div class="small muted center" style="margin:18px 0 4px">Pétale · tes données restent sur ce téléphone.<br>${S.tx.length} opérations · ${S.rules.length} récurrences</div>`;
    el.onclick = async e => {
      const b = e.target.closest('[data-s]'); if (!b) return;
      const s = b.dataset.s;
      if (s === 'close') return popSheet();
      if (s === 'budget') return openBudgets();
      if (s === 'period') return openPeriods();
      if (typeof bankSettingsClick === 'function' && bankSettingsClick(s, b)) return;
      if (s === 'carry') { S.carryOver = !carry(); save(); render(); return draw(el); }
      if (s === 'acc') return editAccount(b.dataset.id, true);
      if (s === 'acc-new') return editAccount(null, true);
      if (s === 'cat') return editCategory(b.dataset.id);
      if (s === 'cat-new') return editCategory(null, b.dataset.k);
      if (s === 'export') return exportData();
      if (s === 'import') return importData();
      if (s === 'wipe') {
        if (await ask('Effacer toutes les opérations, récurrences, comptes et catégories ? Pense à exporter une sauvegarde avant.', 'Tout effacer')) {
          S = defaultState(); save(); closeAll(); render(); toast('Données effacées');
        }
      }
    };
  });
}
function backToSettingsOrClose() {
  save();
  if (stack.length > 1) { popSheet(); } else closeAll();
  render();
}
function editBudget(fromSettings) {
  pushSheet(el => {
    el.innerHTML = `<h3><span>Budget mensuel</span><button class="icon-btn flat" data-b="close">✕</button></h3>
      <div class="small muted" style="margin-bottom:6px">Le montant que tu ne veux pas dépasser en dépenses chaque mois. Laisse vide pour ne pas suivre de budget.</div>
      <div class="amount-box"><input id="b-amount" inputmode="decimal" placeholder="0" value="${esc(amountInput(S.budget))}"><span class="cur">€</span></div>
      <div class="small muted" style="margin-bottom:14px">Tu peux aussi fixer un budget par catégorie dans les réglages.</div>
      <button class="btn" data-b="save">Enregistrer</button>`;
    setTimeout(() => $('#b-amount', el).focus(), 250);
    el.onclick = e => {
      const b = e.target.closest('[data-b]'); if (!b) return;
      if (b.dataset.b === 'close') return popSheet();
      S.budget = parseAmount($('#b-amount', el).value);
      backToSettingsOrClose();
      toast('Budget enregistré');
    };
  });
}
function budgetSummary() {
  const n = S.categories.filter(c => c.kind === 'expense' && c.budget > 0 && !c.archived).length;
  const parts = [];
  if (S.budget) parts.push(money0(S.budget));
  if (n) parts.push(`${n} catégorie${n > 1 ? 's' : ''}`);
  return parts.join(' + ') || 'Aucun';
}
function openBudgets() {
  pushSheet(el => {
    const cur = monthSummary(periodKey(todayS()));
    const spent = {};
    for (const it of cur.items) if (it.kind === 'expense') spent[it.cat] = (spent[it.cat] || 0) + it.amount;
    const cats = S.categories.filter(c => c.kind === 'expense' && !c.archived);
    el.innerHTML = `<h3><span>Budgets</span><button class="icon-btn flat" data-b="close">✕</button></h3>
      <div class="small muted" style="margin:0 4px 12px">Le montant à ne pas dépasser chaque mois. Laisse vide pour ne pas suivre de budget. Entre parenthèses : ce que tu as dépensé ce mois-ci, prévu compris.</div>
      <div class="section-title" style="margin-top:4px">Toutes dépenses confondues</div>
      <div class="list"><div class="budget-edit"><span class="nm">💰 Budget total <span class="small muted">(${money0(cur.outDone + cur.outPlan)})</span></span><input class="inp" inputmode="decimal" data-budget="total" placeholder="—" value="${esc(amountInput(S.budget))}"></div></div>
      <div class="section-title">Par catégorie</div>
      <div class="list">${cats.map(c => `<div class="budget-edit"><span class="nm">${c.emoji} ${esc(c.name)} <span class="small muted">(${money0(spent[c.id] || 0)})</span></span><input class="inp" inputmode="decimal" data-budget="${c.id}" placeholder="—" value="${esc(amountInput(c.budget))}"></div>`).join('')}</div>
      <button class="btn" style="margin-top:16px" data-b="save">Enregistrer</button>`;
    el.onclick = e => {
      const b = e.target.closest('[data-b]'); if (!b) return;
      if (b.dataset.b === 'close') return popSheet();
      for (const i of $$('[data-budget]', el)) {
        const v = parseAmount(i.value);
        if (i.dataset.budget === 'total') S.budget = v;
        else { const c = cat(i.dataset.budget); if (c) c.budget = v; }
      }
      backToSettingsOrClose();
      toast('Budgets enregistrés');
    };
  });
}
/** Supprime une catégorie utilisée en déplaçant ses opérations et récurrences vers une autre. */
function mergeCategory(c, others, nTx, nRules) {
  pushSheet(el => {
    const what = [nTx ? `${nTx} opération${nTx > 1 ? 's' : ''}` : '', nRules ? `${nRules} récurrence${nRules > 1 ? 's' : ''}` : ''].filter(Boolean).join(' et ');
    el.innerHTML = `<h3><span>Supprimer « ${esc(c.name)} »</span><button class="icon-btn flat" data-m="close">✕</button></h3>
      <div class="note">Cette catégorie contient ${what}. Choisis où les déplacer : elles y resteront, avec leurs dates et leurs notes.</div>
      <div class="field"><label>Déplacer vers</label><select class="inp" id="m-to">${others.map(o => `<option value="${o.id}">${o.emoji} ${esc(o.name)}</option>`).join('')}</select></div>
      <button class="btn" data-m="move">Déplacer et supprimer</button>
      <button class="btn ghost" data-m="hide">Plutôt la masquer (l’historique reste tel quel)</button>`;
    el.onclick = e => {
      const b = e.target.closest('[data-m]'); if (!b) return;
      const x = b.dataset.m;
      if (x === 'close') return popSheet();
      if (x === 'hide') c.archived = true;
      if (x === 'move') {
        const to = $('#m-to', el).value;
        for (const y of S.tx) if (y.cat === c.id) y.cat = to;
        for (const r of S.rules) if (r.cat === c.id) r.cat = to;
        S.categories = S.categories.filter(y => y !== c);
        toast('Catégorie fusionnée');
      }
      save();
      stack.pop();                // ferme cette fenêtre et la fiche de la catégorie
      backToSettingsOrClose();
    };
  });
}
function openPeriods() {
  pushSheet(function draw(el) {
    const cur = periodKey(todayS());
    const list = [-2, -1, 0, 1, 2, 3].map(k => shiftMonth(cur, k));
    const days = Array.from({ length: 28 }, (_, i) => i + 1);
    el.innerHTML = `<h3><span>Début du mois</span><button class="icon-btn flat" data-p="close">✕</button></h3>
      <div class="field"><label>Jour habituel de début</label><select class="inp" id="p-day">${days.map(d => `<option value="${d}" ${d === startDay() ? 'selected' : ''}>${d === 1 ? 'Le 1er (mois du calendrier)' : 'Le ' + d}</option>`).join('')}</select>
        <div class="small muted" style="margin:6px 4px 0">Par exemple le jour où tombe ton salaire. Quand le début change d’un mois à l’autre, ajuste la période concernée ci-dessous.</div></div>
      <div class="section-title">Tes périodes</div>
      <div class="list">${list.map(mk => `<div class="settings-row" data-p="edit" data-mk="${mk}"><span>${esc(fmtMonthFull(mk).replace(/^./, c => c.toUpperCase()))}${mk === cur ? ' <span class="tag">en cours</span>' : ''}<br><span class="small muted">${fmtRange(mk)}${S.periodStarts[mk] || S.periodStarts[shiftMonth(mk, 1)] ? ' · ajustée' : ''}</span></span><span class="r">✎</span></div>`).join('')}</div>`;
    $('#p-day', el).addEventListener('change', async e => {
      const v = +e.target.value;
      if (Object.keys(S.periodStarts).length && !(await ask('Changer le jour habituel efface les ajustements faits mois par mois. Continuer ?', 'Changer'))) { e.target.value = startDay(); return; }
      S.monthStartDay = v; S.periodStarts = {};
      UI.month = periodKey(todayS());
      save(); render(); draw(el);
    });
    el.onclick = e => {
      const b = e.target.closest('[data-p]'); if (!b) return;
      if (b.dataset.p === 'close') return popSheet();
      if (b.dataset.p === 'edit') editPeriod(b.dataset.mk);
    };
  });
}
function editPeriod(mk) {
  pushSheet(el => {
    const prevStart = periodStart(shiftMonth(mk, -1)), nextNextStart = periodStart(shiftMonth(mk, 2));
    el.innerHTML = `<h3><span>${esc(fmtMonthFull(mk).replace(/^./, c => c.toUpperCase()))}</span><button class="icon-btn flat" data-e="close">✕</button></h3>
      <div class="field inline"><div><label>Commence le</label><input class="inp" type="date" id="e-start" value="${periodStart(mk)}"></div>
        <div><label>Finit le</label><input class="inp" type="date" id="e-end" value="${periodEnd(mk)}"></div></div>
      <div class="note">La période suivante commence le lendemain de la fin. Les autres mois gardent le jour habituel (${startDay() === 1 ? 'le 1er' : 'le ' + startDay()}).</div>
      <button class="btn" data-e="save">Enregistrer</button>
      ${S.periodStarts[mk] || S.periodStarts[shiftMonth(mk, 1)] ? `<button class="btn ghost" data-e="reset">Revenir au jour habituel</button>` : ''}`;
    el.onclick = e => {
      const b = e.target.closest('[data-e]'); if (!b) return;
      const x = b.dataset.e;
      if (x === 'close') return popSheet();
      if (x === 'reset') { delete S.periodStarts[mk]; delete S.periodStarts[shiftMonth(mk, 1)]; }
      if (x === 'save') {
        const st = $('#e-start', el).value, en = $('#e-end', el).value;
        if (!st || !en || en < st) return toast('La fin doit être après le début');
        if (st <= prevStart) return toast('Le début doit rester après celui du mois précédent');
        if (addDays(en, 1) >= nextNextStart) return toast('La fin empiète sur le mois suivant');
        const set = (k, v) => { if (v === defaultPeriodStart(k)) delete S.periodStarts[k]; else S.periodStarts[k] = v; };
        set(mk, st); set(shiftMonth(mk, 1), addDays(en, 1));
      }
      save();
      popSheet();
      render();
      toast('Période enregistrée');
    };
  });
}
function editAccount(id) {
  const a = id ? acc(id) : null;
  const f = a ? { name: a.name, emoji: a.emoji, home: a.home !== false } : { name: '', emoji: '🏦', home: true };
  pushSheet(function draw(el) {
    const cur = a ? currentBalance(a.id) : 0;
    const used = a && (S.tx.some(x => x.acc === a.id || x.to === a.id) || S.rules.some(r => r.acc === a.id || r.to === a.id));
    el.innerHTML = `<h3><span>${a ? 'Compte' : 'Nouveau compte'}</span><button class="icon-btn flat" data-a="close">✕</button></h3>
      <div class="field"><label>Nom</label><input class="inp" id="a-name" value="${esc(f.name)}" placeholder="Ex. : Livret A, compte joint…"></div>
      ${carry() ? '' : '<!--'}<div class="field"><label>Solde actuel du compte</label><div class="amount-box" style="margin:4px 0"><input id="a-bal" inputmode="decimal" placeholder="0" value="${esc(a ? (cur < 0 ? '-' : '') + amountInput(Math.abs(cur)) : '')}"><span class="cur">€</span></div>
        <div class="small muted" style="margin:0 4px">Le solde affiché par ta banque aujourd’hui. Pétale ajuste son calcul pour tomber juste.</div></div>${carry() ? '' : '-->'}
      <div class="toggle-row" data-a="home"><span>Afficher son solde prévu sur l’accueil</span><span class="switch" style="pointer-events:none"><input type="checkbox" disabled ${f.home ? 'checked' : ''}><i></i></span></div>
      <div class="field"><label>Icône</label><div class="emoji-grid">${['💳', '🤝', '🏦', '💶', '🐷', '📈', '👛', '🏠', '❤️', '💼', '🪙', '💰'].map(x => `<button data-a="emoji" data-v="${x}" class="${x === f.emoji ? 'on' : ''}">${x}</button>`).join('')}</div></div>
      <button class="btn" data-a="save">Enregistrer</button>
      ${a && S.accounts.length > 1 ? `<button class="btn danger" data-a="delete">${used ? 'Ce compte a des opérations' : 'Supprimer le compte'}</button>` : ''}`;
    $('#a-name', el).addEventListener('input', e => { f.name = e.target.value; });
    el.onclick = async e => {
      const b = e.target.closest('[data-a]'); if (!b) return;
      const x = b.dataset.a;
      if (x === 'close') return popSheet();
      if (x === 'emoji') { f.emoji = b.dataset.v; $$('.emoji-grid button', el).forEach(y => y.classList.toggle('on', y === b)); return; }
      if (x === 'home') { f.home = !f.home; $('.switch input', b).checked = f.home; return; }
      if (x === 'save') {
        const name = f.name.trim() || 'Compte';
        const raw = $('#a-bal', el) ? $('#a-bal', el).value.trim() : null;
        const want = raw == null ? null : (raw.startsWith('-') || raw.startsWith('−') ? -1 : 1) * parseAmount(raw);
        S.setupDone = true;
        if (a) {
          a.name = name; a.emoji = f.emoji; a.home = f.home;
          if (want != null) a.initial = (a.initial || 0) + (want - currentBalance(a.id));
        } else {
          S.accounts.push({ id: uid(), name, emoji: f.emoji, initial: want || 0, home: f.home });
        }
        backToSettingsOrClose();
        return toast('Compte enregistré');
      }
      if (x === 'delete') {
        if (used) return toast('Déplace ou supprime d’abord ses opérations');
        if (await ask(`Supprimer le compte « ${a.name} » ?`, 'Supprimer')) {
          S.accounts = S.accounts.filter(y => y !== a);
          backToSettingsOrClose();
        }
      }
    };
  });
}
function editCategory(id, kind) {
  const c = id ? cat(id) : null;
  const f = c ? { name: c.name, emoji: c.emoji, color: c.color, budget: c.budget || 0 } : { name: '', emoji: '🌸', color: COLORS[0], budget: 0 };
  const k = c ? c.kind : kind;
  pushSheet(el => {
    el.innerHTML = `<h3><span>${c ? 'Catégorie' : 'Nouvelle catégorie'}</span><button class="icon-btn flat" data-c="close">✕</button></h3>
      <div style="display:flex;justify-content:center;margin-bottom:12px"><div id="c-prev" style="width:64px;height:64px;border-radius:22px;display:flex;align-items:center;justify-content:center;font-size:32px;background:${f.color}">${f.emoji}</div></div>
      <div class="field"><label>Nom</label><input class="inp" id="c-name" value="${esc(f.name)}" placeholder="Ex. : Essence"></div>
      ${k === 'expense' ? `<div class="field"><label>Budget mensuel (facultatif)</label><input class="inp" id="c-budget" inputmode="decimal" placeholder="Aucun" value="${esc(amountInput(f.budget))}"></div>` : ''}
      <div class="field"><label>Couleur</label><div class="swatches">${COLORS.map(x => `<button class="swatch${x === f.color ? ' on' : ''}" data-c="color" data-v="${x}" style="background:${x}"></button>`).join('')}</div></div>
      <div class="field"><label>Icône</label><div class="emoji-grid">${EMOJIS.map(x => `<button data-c="emoji" data-v="${x}" class="${x === f.emoji ? 'on' : ''}">${x}</button>`).join('')}</div></div>
      <button class="btn" data-c="save">Enregistrer</button>
      ${c ? `<button class="btn danger" data-c="delete">Supprimer la catégorie</button>` : ''}`;
    $('#c-name', el).addEventListener('input', e => { f.name = e.target.value; });
    const prev = $('#c-prev', el);
    el.onclick = async e => {
      const b = e.target.closest('[data-c]'); if (!b) return;
      const x = b.dataset.c;
      if (x === 'close') return popSheet();
      if (x === 'color') { f.color = b.dataset.v; prev.style.background = f.color; $$('.swatch', el).forEach(y => y.classList.toggle('on', y === b)); return; }
      if (x === 'emoji') { f.emoji = b.dataset.v; prev.textContent = f.emoji; $$('.emoji-grid button', el).forEach(y => y.classList.toggle('on', y === b)); return; }
      if (x === 'save') {
        const name = f.name.trim(); if (!name) return toast('Donne un nom à la catégorie');
        const budget = $('#c-budget', el) ? parseAmount($('#c-budget', el).value) : 0;
        if (c) Object.assign(c, { name, emoji: f.emoji, color: f.color, budget });
        else S.categories.push({ id: uid(), kind: k, name, emoji: f.emoji, color: f.color, budget, archived: false });
        backToSettingsOrClose();
        return toast('Catégorie enregistrée');
      }
      if (x === 'delete') {
        const nTx = S.tx.filter(y => y.cat === c.id).length, nRules = S.rules.filter(r => r.cat === c.id).length;
        const others = S.categories.filter(y => y.kind === c.kind && !y.archived && y !== c);
        if (!others.length) return toast('Garde au moins une catégorie');
        if (!nTx && !nRules) {
          if (await ask(`Supprimer la catégorie « ${c.name} » ?`, 'Supprimer')) { S.categories = S.categories.filter(y => y !== c); backToSettingsOrClose(); }
          return;
        }
        return mergeCategory(c, others, nTx, nRules);
      }
    };
  });
}

// ---- Sauvegarde / restauration
function exportData() {
  const json = JSON.stringify(S, null, 1);
  const name = `petale-sauvegarde-${todayS()}.json`;
  if (bridge) bridge.exportData(json, name);
  else {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
    a.download = name; a.click();
  }
}
function importData() {
  if (bridge) bridge.importData();
  else {
    const i = document.createElement('input'); i.type = 'file'; i.accept = '.json,application/json';
    i.onchange = () => { const r = new FileReader(); r.onload = () => applyImport(String(r.result)); r.readAsText(i.files[0]); };
    i.click();
  }
}
window.onImportReady = () => applyImport(bridge.takeImport());
async function applyImport(text) {
  let d;
  try { d = JSON.parse(text); } catch (e) { return toast('Ce fichier n’est pas une sauvegarde Pétale'); }
  if (!d || !Array.isArray(d.tx) || !Array.isArray(d.categories)) return toast('Ce fichier n’est pas une sauvegarde Pétale');
  if (!(await ask(`Remplacer les données actuelles par cette sauvegarde (${d.tx.length} opérations) ?`, 'Restaurer'))) return;
  S = migrate(d);
  initCleared();
  afterChange('Sauvegarde restaurée');
}

// ============================================================ Démarrage
let lastDay = todayS();
function refreshDay() {
  const t = todayS();
  if (t !== lastDay) {
    if (UI.month === periodKey(lastDay)) UI.month = periodKey(t);
    lastDay = t;
  }
  if (materialize()) save();
  if (!stack.length) render();
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') refreshDay(); });
setInterval(() => { if (todayS() !== lastDay) refreshDay(); }, 60000);
initCleared();
if (materialize()) save();
render();
