'use strict';
/* Synchro bancaire (Enable Banking).
   - Seules les opérations comptabilisées (statut BOOK) sont prises en compte, jamais les « à venir » de la banque.
   - Une opération de la banque qui correspond à une opération de Pétale (même compte, même sens, même montant,
     dates proches) la coche « passée sur le compte ».
   - Une opération sans correspondance est ajoutée en rouge, « à valider ».
   - Chaque opération de la banque garde son identifiant : elle n'est jamais ajoutée deux fois. */

const BANK_APP_ID = 'cf440e98-bfbf-4118-9aec-cac1dc07b328';
const BANK_REDIRECT = 'https://wombatman2000.github.io/petale-retour/';
const BANK_WINDOW = 6;           // écart de dates toléré entre la saisie et la banque (jours)
const BANK_THROTTLE = 30 * 60e3; // synchro automatique au plus toutes les 30 minutes

function bankState() {
  if (!S.bank || typeof S.bank !== 'object') S.bank = {};
  const B = S.bank;
  if (B.appId == null) B.appId = window.__petaleWeb ? '' : BANK_APP_ID;   // sur iPhone : l'application Enable Banking de la personne
  if (!Array.isArray(B.sessions)) B.sessions = [];
  if (!B.seen || typeof B.seen !== 'object') B.seen = {};
  if (!B.since) bankSetSince(B, todayS());
  if (!Array.isArray(B.popote)) B.popote = [];
  return B;
}
/** Date de départ de la synchro : rien d'antérieur n'est pris en compte. */
function bankSetSince(B, date) {
  const prev = B.since;
  B.since = date;
  // Retire les opérations ajoutées par la banque (non validées) d'avant cette date.
  S.tx = S.tx.filter(t => !(t.toValidate && t.bank && t.date < date));
  // Si la date recule, les opérations de la banque ignorées jusqu'ici pourront être reprises.
  if (prev && date < prev) {
    const known = new Set();
    for (const t of S.tx) if (t.bank) for (const k of Object.values(t.bank)) known.add(k);
    for (const [k, d] of Object.entries(B.seen)) if (d >= date && !known.has(k)) delete B.seen[k];
    B.lastSync = null;
  }
}
const bankAvailable = () => !!(bridge && bridge.bankRequest);
const bankHasKey = () => { try { return !!(bridge && bridge.bankHasKey && bridge.bankHasKey()); } catch (e) { return false; } };
const bankExpired = s => !!s.validUntil && new Date(s.validUntil).getTime() < Date.now();

// ------------------------------------------------------------------ Appels à l'API
const bankWaiters = {};
let bankSeq = 0;
window.bankDone = (id, status) => {
  const w = bankWaiters[id]; if (!w) return;
  delete bankWaiters[id];
  const text = bridge.bankTake(id);
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch (e) { data = null; }
  w({ status, data, text });
};
function bankApi(method, path, body) {
  return new Promise(res => {
    if (!bankAvailable()) return res({ status: 0, data: null, text: 'Disponible seulement dans l’appli' });
    const id = 'b' + (++bankSeq) + '_' + Date.now().toString(36);
    bankWaiters[id] = res;
    bridge.bankRequest(id, method, path, body ? JSON.stringify(body) : '', bankState().appId);
  });
}
function bankErr(r) {
  const d = r.data || {};
  return d.message || d.detail || d.error || (r.status ? 'erreur ' + r.status : 'pas de connexion internet');
}

// ------------------------------------------------------------------ Clé
function bankAskKey() {
  if (!bankAvailable()) return toast('Disponible seulement dans l’appli');
  bridge.bankImportKey();
}
window.onBankKey = ok => {
  toast(ok ? 'Clé importée' : 'Ce fichier n’est pas une clé valide (.pem)');
  if (stack.length) { closeAll(); openSettings(); } else render();
};

// ------------------------------------------------------------------ Connexion à une banque
function bankPickBank() {
  if (!bankState().appId) { toast('Indique d’abord l’identifiant de ton application Enable Banking'); return bankAppIdSheet(); }
  if (window.__petaleWeb && !petaleWeb.relay()) { toast('Indique d’abord l’adresse du relais'); return bankRelaySheet(); }
  if (!bankHasKey()) { toast('Importe d’abord ta clé Enable Banking'); return bankAskKey(); }
  let list = null, q = '';
  pushSheet(function draw(el) {
    const rows = (list || []).filter(a => !q || a.name.toLowerCase().includes(q.toLowerCase())).slice(0, 60);
    el.innerHTML = `<h3><span>Choisir ta banque</span><button class="icon-btn flat" data-k="close">✕</button></h3>
      <input class="search" id="k-q" type="search" placeholder="🔍 Fortuneo, Boursorama…" value="${esc(q)}">
      <div class="list" id="k-list">${list == null ? '<div class="empty">Chargement des banques…</div>'
        : rows.length ? rows.map(a => `<div class="settings-row" data-k="pick" data-n="${esc(a.name)}"><span>${a.logo ? `<img src="${esc(a.logo)}" alt="" style="width:22px;height:22px;object-fit:contain;vertical-align:-5px;margin-right:8px">` : '🏦 '}${esc(a.name)}</span><span class="r">›</span></div>`).join('')
        : '<div class="empty">Aucune banque trouvée.</div>'}</div>`;
    const input = $('#k-q', el);
    input.addEventListener('input', () => { q = input.value; const pos = input.selectionStart; draw(el); const i = $('#k-q', el); i.focus(); i.setSelectionRange(pos, pos); });
    el.onclick = e => {
      const b = e.target.closest('[data-k]'); if (!b) return;
      if (b.dataset.k === 'close') return popSheet();
      if (b.dataset.k === 'pick') { const a = list.find(x => x.name === b.dataset.n); popSheet(); bankConnect(a); }
    };
    if (list == null && !draw.loading) {
      draw.loading = true;
      bankApi('GET', '/aspsps?country=FR').then(r => {
        if (r.status !== 200 || !r.data) { toast('Liste des banques indisponible : ' + bankErr(r)); list = []; }
        else list = (r.data.aspsps || []).filter(a => !a.psu_types || a.psu_types.includes('personal')).sort((x, y) => x.name.localeCompare(y.name));
        if (el.isConnected) draw(el);
      });
    }
  });
}
async function bankConnect(aspsp) {
  if (!aspsp) return bankPickBank();
  if (!bankHasKey()) { toast('Importe d’abord ta clé Enable Banking'); return bankAskKey(); }
  const B = bankState();
  const secs = Math.min(aspsp.maximum_consent_validity || 90 * 86400, 180 * 86400);
  const until = new Date(Date.now() + secs * 1000 - 3600e3).toISOString();
  const state = uid();
  B.pendingAuth = { state, aspsp: { name: aspsp.name, country: aspsp.country || 'FR' } };
  save();
  toast('Ouverture de ' + aspsp.name + '…');
  const r = await bankApi('POST', '/auth', { access: { valid_until: until }, aspsp: B.pendingAuth.aspsp, state, redirect_url: BANK_REDIRECT, psu_type: 'personal' });
  if (r.status !== 200 || !r.data || !r.data.url) return toast('Connexion impossible : ' + bankErr(r));
  bridge.openUrl(r.data.url);
}
/** Retour de la banque (petale://auth?code=…&state=…). */
window.onBankReturn = async () => {
  const raw = bridge && bridge.takeBankReturn ? bridge.takeBankReturn() : '';
  if (!raw) return;
  const q = new URLSearchParams(raw.split('?')[1] || '');
  const B = bankState();
  if (q.get('error')) return toast('Connexion annulée : ' + (q.get('error_description') || q.get('error')));
  const code = q.get('code');
  if (!code) return;
  if (B.pendingAuth && q.get('state') && q.get('state') !== B.pendingAuth.state) return toast('Retour de banque inattendu, recommence la connexion');
  if (code === B.lastCode) return;          // code déjà utilisé (collé et repris automatiquement)
  B.lastCode = code;
  toast('Connexion à la banque…');
  const r = await bankApi('POST', '/sessions', { code });
  if (r.status !== 200 || !r.data) return toast('Échec de la connexion : ' + bankErr(r));
  const d = r.data;
  const aspsp = (B.pendingAuth || {}).aspsp || d.aspsp || { name: 'Banque', country: 'FR' };
  // Un renouvellement remplace l'ancien accès à la même banque, en gardant le choix des comptes.
  const old = B.sessions.find(s => s.aspsp && s.aspsp.name === aspsp.name);
  const accounts = (d.accounts || []).map(a => {
    const iban = (a.account_id || {}).iban || '';
    const prev = old && old.accounts.find(x => iban && x.iban === iban);
    return { uid: a.uid, iban, label: a.details || a.product || a.name || 'Compte', acc: prev ? prev.acc : null };
  });
  if (old) B.sessions = B.sessions.filter(s => s !== old);
  const sess = { id: d.session_id, aspsp: { name: aspsp.name, country: aspsp.country || 'FR' }, validUntil: (d.access || {}).valid_until || null, accounts };
  B.sessions.push(sess);
  B.pendingAuth = null;
  save();
  if (accounts.length && accounts.every(a => a.acc)) { render(); toast(aspsp.name + ' reconnectée'); bankSync(true); }
  else bankMapAccounts(sess, true);
};

/** Associer chaque compte bancaire à un compte de Pétale. */
function bankMapAccounts(sess, thenSync) {
  const guess = a => {
    if (a.acc) return a.acc;
    const joint = /joint|commun/i.test(a.label);
    const m = S.accounts.find(x => joint ? /commun|joint/i.test(x.name) : /perso|courant/i.test(x.name));
    return (m || (joint ? null : S.accounts[0]) || {}).id || '';
  };
  const choice = sess.accounts.map(guess);
  pushSheet(el => {
    el.innerHTML = `<h3><span>${esc(sess.aspsp.name)} : tes comptes</span><button class="icon-btn flat" data-m="close">✕</button></h3>
      <div class="note">Pour chaque compte de la banque, choisis le compte de Pétale à tenir à jour. S’il manque un compte (par exemple le compte commun), crée-le d’abord dans Réglages › Comptes.</div>
      ${sess.accounts.map((a, i) => `<div class="field"><label>${esc(a.label)}${a.iban ? ' · …' + esc(a.iban.slice(-4)) : ''}</label>
        <select class="inp" data-i="${i}"><option value="">Ne pas suivre</option>${S.accounts.map(x => `<option value="${x.id}" ${x.id === choice[i] ? 'selected' : ''}>${x.emoji} ${esc(x.name)}</option>`).join('')}</select></div>`).join('')}
      <button class="btn" data-m="save">Enregistrer${thenSync ? ' et synchroniser' : ''}</button>`;
    el.onclick = e => {
      const b = e.target.closest('[data-m]'); if (!b) return;
      if (b.dataset.m === 'close') return popSheet();
      $$('select[data-i]', el).forEach(s => { sess.accounts[+s.dataset.i].acc = s.value || null; });
      const used = sess.accounts.filter(a => a.acc).map(a => a.acc);
      if (new Set(used).size !== used.length) return toast('Deux comptes de la banque ne peuvent pas aller dans le même compte');
      save(); closeAll(); render();
      if (thenSync) bankSync(true);
    };
  });
}

// ------------------------------------------------------------------ Lecture des opérations
function bankTitle(s) {
  if (!/[a-z]/.test(s)) s = s.toLowerCase().replace(/(^|[\s\-'/])([a-zà-ÿ])/g, (m, a, b) => a + b.toUpperCase());
  return s;
}
function bankClean(raw) {
  let s = ' ' + String(raw || '').replace(/\s+/g, ' ') + ' ';
  s = s.replace(/\b(PAIEMENT|PAIEMT|PAIE|CARTE|CB|ACHAT|PRLV|PRELEVEMENT|PRÉLÈVEMENT|SEPA|VIR|VIREMENT|INST|INSTANTANE|RECU|REÇU|EMIS|ÉMIS|FACTURE|FACT|EUR|X\d{3,4}|\d{6,})\b/gi, ' ');
  s = s.replace(/\b\d{1,2}[\/.]\d{1,2}([\/.]\d{2,4})?\b/g, ' ');
  s = s.replace(/\s+/g, ' ').trim().replace(/^[-:/ ]+|[-:/ ]+$/g, '');
  return bankTitle(s).slice(0, 60);
}
function bankLine(x, a) {
  if ((x.status || 'BOOK') !== 'BOOK') return null;               // pas les opérations « à venir »
  const date = x.booking_date || x.value_date || x.transaction_date;
  if (!date) return null;
  const rawAmt = parseFloat(String((x.transaction_amount || {}).amount || '0').replace(',', '.'));
  const amount = Math.round(Math.abs(rawAmt) * 100);
  if (!amount) return null;
  const dir = x.credit_debit_indicator === 'CRDT' ? 'in' : x.credit_debit_indicator === 'DBIT' ? 'out' : rawAmt < 0 ? 'out' : 'in';
  const party = dir === 'out' ? (x.creditor || {}).name : (x.debtor || {}).name;
  const info = (x.remittance_information || []).join(' ');
  const label = bankClean(party || info) || bankClean(info) || (dir === 'out' ? 'Dépense' : 'Revenu');
  const ref = x.entry_reference || x.transaction_id || [date, dir, amount, info].join('|');
  return { id: (a.iban || a.uid) + '|' + ref, acc: a.acc, date: date.slice(0, 10), amount, dir, label, party: party || '', raw: (party ? party + ' · ' : '') + info };
}

const BANK_STOP = new Set(['paiement', 'carte', 'achat', 'prlv', 'sepa', 'virement', 'facture', 'europe', 'france', 'paris', 'mensuel', 'mensuelle', 'avec', 'pour', 'dans', 'chez']);
function bankTokens(s) {
  return String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').split(/[^a-z0-9]+/).filter(w => w.length >= 4 && !BANK_STOP.has(w) && !/^\d+$/.test(w));
}
const bankSimilar = (a, b) => { const tb = new Set(bankTokens(b)); return bankTokens(a).some(w => tb.has(w)); };
function bankGuessCat(label, kind) {
  const recent = S.tx.filter(t => t.kind === kind && t.cat && t.note && !t.toValidate).sort((x, y) => y.date.localeCompare(x.date));
  const hit = recent.find(t => bankSimilar(label, t.note));
  if (hit && cat(hit.cat) && !cat(hit.cat).archived) return hit.cat;
  return (S.categories.find(c => c.kind === kind && !c.archived) || {}).id || null;
}

// ------------------------------------------------------------------ Rapprochement
function bankFits(t, l) {
  if (t.kind === 'expense') return l.dir === 'out' && t.acc === l.acc;
  if (t.kind === 'income') return l.dir === 'in' && t.acc === l.acc;
  if (t.kind === 'transfer') return (l.dir === 'out' && t.acc === l.acc) || (l.dir === 'in' && t.to === l.acc);
  return false;
}
const bankGap = (a, b) => Math.abs(dayNum(a) - dayNum(b));
function bankLink(t, l) {
  t.bank = Object.assign({}, t.bank || {}, { [l.dir]: l.id });
  t.cleared = true;
}
/** Cherche l'opération de Pétale correspondant à une ligne de la banque. */
function bankFindMatch(l) {
  const free = t => !(t.bank && t.bank[l.dir]) && bankFits(t, l) && bankGap(t.date, l.date) <= BANK_WINDOW;
  const best = list => list.sort((a, b) => bankGap(a.date, l.date) - bankGap(b.date, l.date) || (a.toValidate ? 1 : 0) - (b.toValidate ? 1 : 0))[0];
  // 1. Même montant : saisie manuelle, échéance déjà passée, opération prévue à une date proche.
  let t = best(S.tx.filter(x => free(x) && x.amount === l.amount));
  if (t) { bankLink(t, l); return t; }
  // 2. Échéance prévue d'une récurrence, débitée un peu avant ou après sa date.
  const near = itemsBetween(addDays(l.date, -BANK_WINDOW), addDays(l.date, BANK_WINDOW)).filter(v => v.virtual && bankFits(v, l));
  let v = best(near.filter(x => x.amount === l.amount)) || best(near.filter(x => bankSimilar(l.raw + ' ' + l.label, x.note)));
  if (v) {
    const r = S.rules.find(x => x.id === v.rule);
    if (r) {
      (r.skips = r.skips || []).push(v.date);
      t = { id: uid(), kind: v.kind, amount: l.amount, cat: v.cat, acc: v.acc, to: v.to || null, date: l.date, note: v.note, rule: r.id, cleared: true };
      S.tx.push(t); bankLink(t, l); return t;
    }
  }
  // 3. Échéance passée d'une récurrence dont le montant a changé (même libellé) : on prend le montant réel.
  t = best(S.tx.filter(x => free(x) && x.rule && !x.cleared && bankSimilar(l.raw + ' ' + l.label, x.note)));
  if (t) { t.amount = l.amount; bankLink(t, l); return t; }
  return null;
}
function bankReconcile(lines) {
  const B = bankState();
  const res = { cleared: 0, added: 0 };
  const known = new Set();
  for (const t of S.tx) if (t.bank) for (const k of Object.values(t.bank)) known.add(k);
  const fresh = [];
  const seenNow = new Set();
  for (const l of lines.sort((a, b) => a.date.localeCompare(b.date))) {
    if (B.seen[l.id] || known.has(l.id) || seenNow.has(l.id)) continue;   // jamais deux fois la même opération
    if (l.date < B.since) continue;                                         // avant la date de départ : ignorée
    seenNow.add(l.id);
    fresh.push(l);
  }
  const rest = [];
  for (const l of fresh) {
    B.seen[l.id] = l.date;
    if (bankFindMatch(l)) res.cleared++; else rest.push(l);
  }
  // Virement entre deux de tes comptes : une sortie et une entrée du même montant, à quelques jours d'écart.
  const paired = new Set();
  for (const o of rest) {
    if (o.dir !== 'out' || paired.has(o)) continue;
    const i = rest.find(x => !paired.has(x) && x.dir === 'in' && x.acc !== o.acc && x.amount === o.amount && bankGap(x.date, o.date) <= 3);
    if (!i) continue;
    paired.add(o); paired.add(i);
    S.tx.push({ id: uid(), kind: 'transfer', amount: o.amount, cat: null, acc: o.acc, to: i.acc, date: o.date, note: 'Virement', rule: null, cleared: true, toValidate: true, bankLabel: o.raw, bank: { out: o.id, in: i.id } });
    res.added++;
  }
  for (const l of rest) {
    if (paired.has(l)) continue;
    const kind = l.dir === 'out' ? 'expense' : 'income';
    S.tx.push({ id: uid(), kind, amount: l.amount, cat: bankGuessCat(l.raw + ' ' + l.label, kind), acc: l.acc, to: null, date: l.date, note: l.label, rule: null, cleared: true, toValidate: true, bankLabel: l.raw, bankParty: l.party, bank: { [l.dir]: l.id } });
    res.added++;
  }
  return res;
}
/** Saisie manuelle d'une opération déjà ajoutée par la banque : on fusionne au lieu de doubler. */
function bankMergeManual(nt) {
  if (nt.kind === 'transfer') return null;
  const dir = nt.kind === 'expense' ? 'out' : 'in';
  const c = S.tx.filter(t => t.toValidate && t.bank && t.bank[dir] && t.kind === nt.kind && t.acc === nt.acc && t.amount === nt.amount && bankGap(t.date, nt.date) <= BANK_WINDOW)
    .sort((a, b) => bankGap(a.date, nt.date) - bankGap(b.date, nt.date))[0];
  if (!c) return null;
  Object.assign(c, { cat: nt.cat, note: nt.note || c.note, date: nt.date, toValidate: false, cleared: true });
  return c;
}

// ------------------------------------------------------------------ Synchro
let bankBusy = false;
async function bankSync(manual) {
  const B = bankState();
  if (bankBusy || !bankAvailable()) { if (manual && !bankAvailable()) toast('Disponible seulement dans l’appli'); return; }
  if (!bankHasKey()) { if (manual) toast('Importe d’abord ta clé Enable Banking'); return; }
  if (!manual && Date.now() - (B.lastSyncAt || 0) < BANK_THROTTLE) return;
  const sessions = B.sessions.filter(s => !bankExpired(s) && s.accounts.some(a => a.acc));
  if (!sessions.length) { if (manual) toast(B.sessions.length ? 'Accès à la banque expiré : renouvelle-le' : 'Aucun compte bancaire relié'); return; }
  bankBusy = true;
  if (manual) toast('Synchronisation avec la banque…');
  const t = todayS();
  let from = B.lastSync ? addDays(B.lastSync, -10) : B.since;
  if (from < B.since) from = B.since;
  const lines = [];
  let failed = '';
  for (const s of sessions) {
    for (const a of s.accounts) {
      if (!a.acc || !acc(a.acc)) continue;
      let key = null, guard = 0;
      do {
        const r = await bankApi('GET', `/accounts/${encodeURIComponent(a.uid)}/transactions?date_from=${from}` + (key ? '&continuation_key=' + encodeURIComponent(key) : ''));
        if (r.status !== 200 || !r.data) { failed = s.aspsp.name + ' : ' + bankErr(r); if (r.status === 401 || r.status === 403) s.problem = true; break; }
        s.problem = false;
        for (const x of r.data.transactions || []) { const l = bankLine(x, a); if (l) lines.push(l); }
        key = r.data.continuation_key || null;
      } while (key && ++guard < 30);
    }
  }
  const res = bankReconcile(lines);
  B.lastSyncAt = Date.now();
  if (!failed) B.lastSync = t;
  for (const [k, d] of Object.entries(B.seen)) if (d < addDays(t, -150)) delete B.seen[k];
  save();
  bankBusy = false;
  if (!stack.length) render();
  if (failed) toast('Synchro incomplète — ' + failed);
  else if (manual || res.added || res.cleared) toast(`Banque : ${res.cleared} pointée${res.cleared > 1 ? 's' : ''}, ${res.added} à valider`);
}

// ------------------------------------------------------------------ Popote
/** Nom qui identifie l'expéditeur ou le bénéficiaire d'une opération venue de la banque. */
function bankPopoteName(t) {
  const party = t.bankParty || (t.bankLabel && t.bankLabel.includes(' · ') ? t.bankLabel.split(' · ')[0] : '') || t.note || '';
  return party.trim();
}
const bankPopoteKey = t => bankPopoteName(t).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
/** Opération venue de la banque, d'un nom déjà marqué « popote » : à proposer, jamais écartée seule. */
const bankIsPopoteGuess = t => !!(t.toValidate && t.kind !== 'transfer' && bankPopoteKey(t) && bankState().popote.some(p => p.key === bankPopoteKey(t)));
/** Ne pas compter cette opération et retenir son nom pour les prochaines fois. */
function bankMarkPopote(t) {
  const B = bankState();
  const key = bankPopoteKey(t);
  if (key && !B.popote.some(p => p.key === key)) B.popote.push({ key, name: bankPopoteName(t) });
  S.tx = S.tx.filter(x => x !== t);      // l'opération de la banque reste connue : elle ne reviendra pas
}

// ------------------------------------------------------------------ Affichage
const bankToValidate = () => S.tx.filter(t => t.toValidate);
function bankHomeCards() {
  const B = bankState();
  let h = '';
  const n = bankToValidate().length, np = bankToValidate().filter(bankIsPopoteGuess).length;
  if (n) h += `<div class="card bank-alert" data-act="bank-review"><div class="bank-alert-t">🏦 ${n} opération${n > 1 ? 's' : ''} ajoutée${n > 1 ? 's' : ''} depuis ta banque</div>
    <div class="small">Vérifie la catégorie et valide-les : elles restent en rouge en attendant.${np ? ` Dont ${np} qui ressemble${np > 1 ? 'nt' : ''} à la popote.` : ''}</div></div>`;
  for (const s of B.sessions) {
    const days = s.validUntil ? Math.floor((new Date(s.validUntil).getTime() - Date.now()) / 864e5) : 999;
    if (days <= 10 || s.problem) {
      h += `<div class="card note-warn"><div><b>⚠️ ${esc(s.aspsp.name)}</b> : ${bankExpired(s) ? 'l’accès a expiré, la synchro est arrêtée.' : s.problem ? 'la banque refuse l’accès.' : `l’accès expire dans ${days} jour${days > 1 ? 's' : ''}.`}</div>
        <button class="btn" style="margin-top:10px" data-act="bank-renew" data-n="${esc(s.aspsp.name)}">Renouveler l’accès</button></div>`;
    }
  }
  return h;
}
function bankSettingsHTML() {
  const B = bankState();
  const last = B.lastSyncAt ? new Date(B.lastSyncAt) : null;
  const lastTxt = last ? `${fmtDay(ds(last)).toLowerCase()} à ${pad(last.getHours())}:${pad(last.getMinutes())}` : 'jamais';
  return `<div class="section-title">Banque</div><div class="list">
    <div class="settings-row" data-s="bank-appid"><span>🪪 Application Enable Banking</span><span class="r">${B.appId ? '…' + esc(B.appId.slice(-6)) : 'à indiquer'} ›</span></div>
    ${window.__petaleWeb ? `<div class="settings-row" data-s="bank-relay"><span>🔁 Relais</span><span class="r">${petaleWeb.relay() ? 'configuré ✓' : 'à indiquer'} ›</span></div>` : ''}
    <div class="settings-row" data-s="bank-key"><span>🔑 Clé Enable Banking</span><span class="r">${bankHasKey() ? 'importée ✓' : 'à importer'} ›</span></div>
    ${B.sessions.map(s => `<div class="settings-row" data-s="bank-sess" data-id="${esc(s.id)}"><span>🏦 ${esc(s.aspsp.name)}<br><span class="small muted">${s.accounts.filter(a => a.acc).map(a => esc(accName(a.acc))).join(', ') || 'aucun compte suivi'}</span></span><span class="r">${bankExpired(s) ? '<span class="out">expiré</span>' : s.validUntil ? 'jusqu’au ' + fmtShort(s.validUntil.slice(0, 10)) : ''} ›</span></div>`).join('')}
    <div class="settings-row" data-s="bank-add"><span style="color:var(--accent);font-weight:600">＋ Connecter une banque</span></div>
    ${B.popote.length ? `<div class="settings-row" data-s="bank-popote"><span>🍻 Noms liés à la popote</span><span class="r">${B.popote.length} ›</span></div>` : ''}
    ${B.sessions.length ? `<div class="settings-row" data-s="bank-since"><span>📅 Synchroniser à partir du</span><span class="r">${fmtShort(B.since)} ›</span></div>` : ''}
    ${B.sessions.length ? `<div class="settings-row" data-s="bank-sync"><span>🔄 Synchroniser maintenant</span><span class="r">${esc(lastTxt)}</span></div>` : ''}
  </div>`;
}
function bankSettingsClick(s, b) {
  if (s === 'bank-key') { bankAskKey(); return true; }
  if (s === 'bank-add') { bankPickBank(); return true; }
  if (s === 'bank-sync') { closeAll(); bankSync(true); return true; }
  if (s === 'bank-sess') { bankSessionSheet(b.dataset.id); return true; }
  if (s === 'bank-since') { bankSinceSheet(); return true; }
  if (s === 'bank-popote') { bankPopoteSheet(); return true; }
  if (s === 'bank-appid') { bankAppIdSheet(); return true; }
  if (s === 'bank-relay') { bankRelaySheet(); return true; }
  return false;
}
function bankSessionSheet(id) {
  const B = bankState();
  const s = B.sessions.find(x => x.id === id); if (!s) return;
  pushSheet(el => {
    el.innerHTML = `<h3><span>🏦 ${esc(s.aspsp.name)}</span><button class="icon-btn flat" data-q="close">✕</button></h3>
      <div class="note">${bankExpired(s) ? 'L’accès a expiré : renouvelle-le pour reprendre la synchro.' : s.validUntil ? `Accès valable jusqu’au <b>${fmtShort(s.validUntil.slice(0, 10))}</b>. Il faudra ensuite le renouveler (obligation légale).` : ''}</div>
      <div class="list" style="margin-bottom:14px">${s.accounts.map(a => `<div class="settings-row"><span>${esc(a.label)}${a.iban ? ' · …' + esc(a.iban.slice(-4)) : ''}</span><span class="r">${a.acc ? esc(accName(a.acc)) : 'non suivi'}</span></div>`).join('')}</div>
      <button class="btn ghost" data-q="map">Choisir les comptes suivis</button>
      <button class="btn ghost" data-q="renew">Renouveler l’accès</button>
      <button class="btn danger" data-q="remove">Déconnecter cette banque</button>`;
    el.onclick = async e => {
      const b = e.target.closest('[data-q]'); if (!b) return;
      const x = b.dataset.q;
      if (x === 'close') return popSheet();
      if (x === 'map') return bankMapAccounts(s, false);
      if (x === 'renew') { popSheet(); return bankRenew(s.aspsp.name); }
      if (x === 'remove' && await ask(`Déconnecter ${s.aspsp.name} ? Les opérations déjà reçues restent dans Pétale.`, 'Déconnecter')) {
        bankApi('DELETE', '/sessions/' + encodeURIComponent(s.id));
        B.sessions = B.sessions.filter(y => y !== s);
        save(); popSheet(); render(); toast('Banque déconnectée');
      }
    };
  });
}
function bankTextSheet(title, help, value, placeholder, onSave) {
  pushSheet(el => {
    el.innerHTML = `<h3><span>${title}</span><button class="icon-btn flat" data-t="close">✕</button></h3>
      <div class="note">${help}</div>
      <div class="field"><input class="inp" id="t-v" value="${esc(value || '')}" placeholder="${esc(placeholder)}" autocapitalize="off" autocorrect="off" spellcheck="false"></div>
      <button class="btn" data-t="save">Enregistrer</button>`;
    el.onclick = e => {
      const b = e.target.closest('[data-t]'); if (!b) return;
      if (b.dataset.t === 'close') return popSheet();
      if (onSave($('#t-v', el).value.trim()) !== false) { save(); closeAll(); openSettings(); }
    };
  });
}
function bankAppIdSheet() {
  const B = bankState();
  bankTextSheet('Application Enable Banking', 'L’identifiant affiché dans le portail Enable Banking, sous le nom de ton application (forme xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx). Il n’est pas secret.', B.appId, 'cf440e98-…', v => {
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v)) { toast('Identifiant incomplet ou mal recopié'); return false; }
    B.appId = v.toLowerCase(); toast('Application enregistrée');
  });
}
function bankRelaySheet() {
  bankTextSheet('Relais', 'L’adresse du relais Cloudflare qui transmet les demandes à Enable Banking (elle finit par workers.dev).', petaleWeb.relay(), 'https://petale-relais.xxx.workers.dev', v => {
    if (!/^https:\/\/[^\s/]+/.test(v)) { toast('Adresse invalide (elle commence par https://)'); return false; }
    petaleWeb.setRelay(v); toast('Relais enregistré');
  });
}
/** Sur iPhone : la banque ne peut pas rouvrir l'appli, on colle le code affiché par la page de retour. */
function bankAskCode() {
  if (!bankState().pendingAuth) return;
  closeAll();
  pushSheet(el => {
    el.innerHTML = `<h3><span>Retour de la banque</span><button class="icon-btn flat" data-c="close">✕</button></h3>
      <div class="note">Connecte-toi sur le site de ta banque qui vient de s’ouvrir. À la fin, une page 🌸 affiche un <b>code</b> : copie-le, reviens ici et colle-le.</div>
      <div class="field"><input class="inp" id="c-code" placeholder="Colle le code ici" autocapitalize="off" autocorrect="off" spellcheck="false"></div>
      <button class="btn" data-c="ok">Continuer</button>`;
    el.onclick = e => {
      const b = e.target.closest('[data-c]'); if (!b) return;
      if (b.dataset.c === 'close') return popSheet();
      let v = $('#c-code', el).value.trim();
      if (!v) return toast('Colle le code affiché après la connexion');
      if (v.includes('code=')) v = v.slice(v.indexOf('?') + 1);
      else v = 'code=' + encodeURIComponent(v);
      petaleWeb.setReturn(v);
      popSheet();
      window.onBankReturn();
    };
  });
}
window.bankAskCode = bankAskCode;
function bankPopoteSheet() {
  const B = bankState();
  pushSheet(function draw(el) {
    el.innerHTML = `<h3><span>🍻 Noms liés à la popote</span><button class="icon-btn flat" data-o="close">✕</button></h3>
      <div class="note">Les opérations de ces personnes ou organismes arrivent avec l’étiquette « popote ? ». Rien n’est écarté sans ton accord. Retire un nom pour qu’il ne soit plus signalé.</div>
      <div class="list">${B.popote.length ? B.popote.map((p, i) => `<div class="settings-row"><span>${esc(p.name)}</span><button class="chip" data-o="del" data-i="${i}">Retirer</button></div>`).join('') : '<div class="empty">Aucun nom pour l’instant.</div>'}</div>`;
    el.onclick = e => {
      const b = e.target.closest('[data-o]'); if (!b) return;
      if (b.dataset.o === 'close') return popSheet();
      B.popote.splice(+b.dataset.i, 1); save(); render(); draw(el);
    };
  });
}
function bankSinceSheet() {
  const B = bankState();
  pushSheet(el => {
    el.innerHTML = `<h3><span>Départ de la synchro</span><button class="icon-btn flat" data-d="close">✕</button></h3>
      <div class="note">Seules les opérations de la banque à partir de cette date sont prises en compte. Si tu avances la date, les opérations ajoutées par la banque et pas encore validées d’avant cette date sont retirées.</div>
      <div class="field"><label>À partir du</label><input class="inp" type="date" id="d-since" value="${B.since}" max="${todayS()}"></div>
      <button class="btn" data-d="save">Enregistrer</button>`;
    el.onclick = e => {
      const b = e.target.closest('[data-d]'); if (!b) return;
      if (b.dataset.d === 'close') return popSheet();
      const v = $('#d-since', el).value;
      if (!v) return toast('Choisis une date');
      bankSetSince(B, v > todayS() ? todayS() : v);
      save(); popSheet(); if (stack.length) { closeAll(); openSettings(); } render();
      toast('Synchro à partir du ' + fmtShort(B.since));
      bankSync(true);
    };
  });
}
function bankRenew(name) {
  const s = bankState().sessions.find(x => x.aspsp.name === name);
  bankConnect(s ? { name: s.aspsp.name, country: s.aspsp.country, maximum_consent_validity: 180 * 86400 } : null);
}
function bankAction(act, a) {
  if (act === 'bank-review') { UI.tab = 'ops'; UI.opsMode = 'list'; UI.opsFilter = 'tovalidate'; UI.opsQuery = ''; render(); view.scrollTop = 0; return true; }
  if (act === 'bank-renew') { bankRenew(a.dataset.n); return true; }
  if (act === 'validate-all') {
    const list = bankToValidate().filter(t => !bankIsPopoteGuess(t));
    ask(`Valider les ${list.length} opérations ajoutées depuis la banque, avec leur catégorie actuelle ?${list.length < bankToValidate().length ? ' Les « popote ? » ne sont pas concernées.' : ''}`, 'Tout valider').then(ok => {
      if (!ok) return;
      for (const t of list) t.toValidate = false;
      save(); render(); toast('Opérations validées');
    });
    return true;
  }
  if (act === 'popote-all') {
    const list = bankToValidate().filter(bankIsPopoteGuess);
    ask(`Ne pas compter les ${list.length} opération${list.length > 1 ? 's' : ''} « popote ? » ?`, 'Ignorer').then(ok => {
      if (!ok) return;
      for (const t of list) bankMarkPopote(t);
      save(); render(); toast('Popote ignorée');
    });
    return true;
  }
  return false;
}

// ------------------------------------------------------------------ Démarrage
bankState();
render();
window.onBankReturn();
setTimeout(() => bankSync(false), 1500);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') setTimeout(() => bankSync(false), 800); });
