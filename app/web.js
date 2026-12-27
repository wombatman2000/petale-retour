'use strict';
/* Version web de Pétale (iPhone, navigateur) : remplace la passerelle Android.
   - données dans le stockage du navigateur ;
   - clé Enable Banking gardée sur l'appareil, requêtes signées ici (WebCrypto) ;
   - les appels passent par un petit relais (Cloudflare) car le navigateur ne peut pas joindre l'API directement.
   Sur Android, window.Android existe déjà : ce fichier ne fait rien. */
(function () {
  if (window.Android) return;
  window.__petaleWeb = true;
  const LS = { data: 'petale', key: 'petale-eb-key', relay: 'petale-relay', ret: 'petale-bank-return' };
  const DEFAULT_RELAY = 'https://petale-relais.charlotteniquet17.workers.dev';
  const results = {};
  let pendingImport = '', pendingReturn = '';

  const enc = s => new TextEncoder().encode(s);
  const b64url = bytes => { let s = ''; const b = new Uint8Array(bytes); for (let i = 0; i < b.length; i++) s += String.fromCharCode(b[i]); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); };
  function der(tag, content) {
    const n = content.length;
    const len = n < 128 ? [n] : n < 256 ? [0x81, n] : n < 65536 ? [0x82, n >> 8, n & 255] : [0x83, n >> 16, (n >> 8) & 255, n & 255];
    const out = new Uint8Array(1 + len.length + n);
    out[0] = tag; out.set(len, 1); out.set(content, 1 + len.length);
    return out;
  }
  function pemToPkcs8(pem) {
    const pkcs1 = /BEGIN RSA PRIVATE KEY/.test(pem);
    const raw = atob(pem.replace(/-----[A-Z ]+-----/g, '').replace(/\s+/g, ''));
    let bytes = new Uint8Array(raw.length);
    for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
    if (pkcs1) {
      const head = new Uint8Array([0x02, 0x01, 0x00, 0x30, 0x0d, 0x06, 0x09, 0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 0x01, 0x01, 0x01, 0x05, 0x00]);
      const oct = der(0x04, bytes);
      const body = new Uint8Array(head.length + oct.length); body.set(head); body.set(oct, head.length);
      bytes = der(0x30, body);
    }
    return bytes.buffer;
  }
  const importKey = pem => crypto.subtle.importKey('pkcs8', pemToPkcs8(pem), { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']);
  async function jwt(appId) {
    const key = await importKey(localStorage.getItem(LS.key) || '');
    const now = Math.floor(Date.now() / 1000);
    const unsigned = b64url(enc(JSON.stringify({ typ: 'JWT', alg: 'RS256', kid: appId }))) + '.' +
      b64url(enc(JSON.stringify({ iss: 'enablebanking.com', aud: 'api.enablebanking.com', iat: now, exp: now + 3600 })));
    const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, enc(unsigned));
    return unsigned + '.' + b64url(sig);
  }
  function pickFile(accept, cb) {
    const i = document.createElement('input');
    i.type = 'file'; i.accept = accept; i.style.display = 'none';
    document.body.appendChild(i);
    i.onchange = () => { const f = i.files[0]; i.remove(); if (!f) return; const r = new FileReader(); r.onload = () => cb(String(r.result)); r.readAsText(f); };
    i.click();
  }
  const relayUrl = () => (localStorage.getItem(LS.relay) || DEFAULT_RELAY).trim().replace(/\/+$/, '');

  window.Android = {
    load: () => localStorage.getItem(LS.data) || '',
    save: j => { try { localStorage.setItem(LS.data, j); return true; } catch (e) { return false; } },
    exportData: (json, name) => {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
      a.download = name; document.body.appendChild(a); a.click(); a.remove();
    },
    importData: () => pickFile('.json,application/json', t => { pendingImport = t; window.onImportReady && window.onImportReady(); }),
    takeImport: () => { const s = pendingImport; pendingImport = ''; return s; },
    toast: t => window.toast && window.toast(t),
    bankHasKey: () => !!localStorage.getItem(LS.key),
    bankImportKey: () => pickFile('', async t => {
      let ok = false;
      try { await importKey(t); localStorage.setItem(LS.key, t); ok = true; } catch (e) { ok = false; }
      window.onBankKey && window.onBankKey(ok);
    }),
    bankRequest: (id, method, path, body, appId) => {
      (async () => {
        let status = 0, text = '';
        try {
          const relay = relayUrl();
          if (!relay) throw new Error('relais non configuré (Réglages › Banque › Relais)');
          const r = await fetch(relay + path, {
            method,
            headers: { Authorization: 'Bearer ' + await jwt(appId), 'Content-Type': 'application/json', Accept: 'application/json' },
            body: body || undefined,
          });
          status = r.status; text = await r.text();
        } catch (e) { status = 0; text = JSON.stringify({ message: String((e && e.message) || e) }); }
        results[id] = text;
        window.bankDone && window.bankDone(id, status);
      })();
    },
    bankTake: id => { const s = results[id] || ''; delete results[id]; return s; },
    takeBankReturn: () => {
      const s = pendingReturn || localStorage.getItem(LS.ret) || '';
      pendingReturn = ''; localStorage.removeItem(LS.ret);
      return s;
    },
    openUrl: url => {
      const w = window.open(url, '_blank');
      if (!w) location.href = url;
      setTimeout(() => window.bankAskCode && window.bankAskCode(), 700);
    },
  };
  window.petaleWeb = {
    setReturn: q => { pendingReturn = 'petale://auth?' + q; },
    relay: relayUrl,
    setRelay: v => localStorage.setItem(LS.relay, String(v || '').trim()),
  };
  // Retour de la banque dans le même navigateur : la page de retour dépose le code ici.
  const pickUp = () => { if (localStorage.getItem(LS.ret) && window.onBankReturn) window.onBankReturn(); };
  window.addEventListener('storage', e => { if (e.key === LS.ret && e.newValue) pickUp(); });
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') pickUp(); });
  // Fonctionne aussi hors connexion une fois ouverte une première fois.
  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
})();
