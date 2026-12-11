'use strict';
// Brani sul robot: elenco, caricamento di un file .dbp (preparato sul PC con tools/brani/converti.ps1), Suona, Ferma, Cancella.
// Usa un collegamento suo al server, con i dati che app.js ha salvato su questo telefono: link.js e app.js restano come sono.
// Protocollo in DeskBotPet/brani.h. Separato dall'aggiornamento del firmware (ota.js, spento).
(() => {
  const CHUNK = 4096, WINDOW = 4;                    // CHUNK uguale a BRANO_CHUNK in brani.h
  const $ = id => document.getElementById(id);
  const say = (text, kind) => { $('braniState').textContent = text; $('braniState').className = kind || ''; };
  let cfg = null;
  try { cfg = JSON.parse(localStorage.getItem('deskbot')); } catch { }
  if (!cfg || !cfg.host || !window.mqtt) return;

  const base = `deskbot/${cfg.id}/`;
  const scheme = ['localhost', '127.0.0.1'].includes(cfg.host) ? 'ws' : 'wss';
  const client = mqtt.connect(`${scheme}://${cfg.host}:${cfg.port}/mqtt`, {
    username: cfg.user, password: cfg.pass, clean: true, keepalive: 45, reconnectPeriod: 5000, connectTimeout: 12000,
    timerVariant: 'native',
    clientId: 'brani-' + Array.from(crypto.getRandomValues(new Uint8Array(6)), b => b.toString(16).padStart(2, '0')).join(''),
  });
  const send = m => { if (client.connected) client.publish(base + 'cmd', JSON.stringify(m), { qos: 1 }); };
  const ask = () => send({ type: 'brani_list' });
  let names = [], up = null;                         // up = caricamento in corso

  // ---- Elenco ----
  const time = kb => { const s = Math.round(kb * 1024 / 8000); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
  // Conferma con doppio tocco (niente finestre del browser: nelle app installate e nel browser integrato non vanno bene).
  // Primo tocco: il pulsante chiede conferma per 4 s; secondo tocco: si procede.
  function sure(b, ask) {
    if (b.dataset.armed) { clearTimeout(+b.dataset.armed); delete b.dataset.armed; b.textContent = b.dataset.label; return true; }
    b.dataset.label = b.textContent; b.textContent = ask;
    b.dataset.armed = setTimeout(() => { delete b.dataset.armed; b.textContent = b.dataset.label; }, 4000);
    return false;
  }
  function button(text, on) { const b = document.createElement('button'); b.type = 'button'; b.textContent = text; b.addEventListener('click', on); return b; }
  function render(m) {
    const ul = $('braniList'); ul.replaceChildren();
    names = m.list.map(b => (b.suo ? 'suoi/' : 'miei/') + b.n);
    const mine = m.list.filter(b => !b.suo);                // i brani delle modalita' (Boost...) non si mostrano: li usa il robot da solo
    for (const b of mine) {
      const li = document.createElement('li');
      const t = document.createElement('span');
      t.textContent = `${b.t} · ${time(b.kb)}${b.suo ? ' · della modalità' : ''}`;
      li.append(t);
      if (m.suona === b.n) li.append(button('■ Ferma', () => send({ type: 'brano_stop' })));
      else li.append(button('▶ Suona', () => { say('Avvio…'); send({ type: 'brano_play', name: b.n, suo: b.suo ? 1 : 0 }); }));
      if (!b.suo) li.append(button('Cancella', e => { if (sure(e.currentTarget, 'Sicuro? Tocca di nuovo')) send({ type: 'brano_del', name: b.n }); }));
      ul.append(li);
    }
    if (!mine.length) { const li = document.createElement('li'); li.textContent = 'Nessun brano caricato'; ul.append(li); }
    if (!up) say(`Spazio per i tuoi brani: usati ${Math.round(m.usati_kb / 1024 * 10) / 10} MB di ${m.max_kb / 1024} MB`);
  }

  // ---- Caricamento a pezzi: byte 0 = 1, offset (4 byte), dati ----
  function finish(text, kind) {
    if (!up) return;
    clearTimeout(up.timer); if (up.lock) up.lock.release();
    up = null; $('branoGo').disabled = false; $('branoBar').hidden = true;
    say(text, kind); ask();
  }
  const piece = off => {
    const d = up.data.subarray(off, off + CHUNK), m = new Uint8Array(5 + d.length);
    m[0] = 1; new DataView(m.buffer).setUint32(1, off, true); m.set(d, 5);
    client.publish(base + 'cmd', m, { qos: 1 });
  };
  const pump = () => { while (up.sent < up.data.length && up.sent < up.next + WINDOW * CHUNK) { piece(up.sent); up.sent = Math.min(up.sent + CHUNK, up.data.length); } };
  const begin = () => send({ type: 'brano_begin', name: up.name, size: up.data.length, suo: up.suo ? 1 : 0 });
  function watch() {                                 // nessuna risposta per 10 s: rimanda da dove e' arrivato
    clearTimeout(up.timer);
    up.timer = setTimeout(() => {
      if (!up) return;
      if (++up.stalls > 5) { send({ type: 'brano_abort' }); return finish('Il robot non risponde: caricamento interrotto', 'bad'); }
      if (up.next < 0) begin(); else { up.sent = up.next; pump(); }
      watch();
    }, 10000);
  }
  function onBrano(m) {
    if (m.play) return say(`Suona: ${m.play}`, 'good'), ask();
    if (m.stop) return say('Fermato'), ask();
    if (up && m.done) return finish(up.suo ? 'Caricato ✓ Il robot lo userà dal prossimo riavvio' : 'Caricato ✓', 'good');
    if (m.err) return up ? finish('Il robot ha rifiutato: ' + m.err, 'bad') : say(m.err, 'bad');
    if (!up || typeof m.next !== 'number') return;
    if (m.next <= up.next && up.sent > m.next) up.sent = m.next;   // risposta senza progresso: manca un pezzo
    up.next = Math.max(up.next, m.next); up.stalls = 0;
    $('branoBar').value = up.next / up.data.length;
    say(`Invio… ${Math.floor(up.next * 100 / up.data.length)}%`);
    pump(); watch();
  }

  $('branoGo').addEventListener('click', async e => {
    const go = e.currentTarget;
    const f = $('branoFile').files[0];
    if (!f) return say('Scegli prima un file .dbp', 'bad');
    const data = new Uint8Array(await f.arrayBuffer());
    const v = new DataView(data.buffer);
    if (data.length < 65 || new TextDecoder().decode(data.subarray(0, 4)) !== 'DBPB' || data[4] !== 1 || v.getUint32(12, true) + 64 !== data.length)
      return say('Questo non è un brano per il robot (.dbp)', 'bad');
    const name = f.name.replace(/\.dbp$/i, '').toLowerCase().replace(/[^a-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 30);
    if (!name) return say('Nome del file non valido', 'bad');
    const suo = $('branoSuo').checked;
    const exists = names.includes((suo ? 'suoi/' : 'miei/') + name);
    if ((exists || suo) && !sure(go, exists ? `"${name}" c'è già: tocca per sostituirlo` : 'Brano di una modalità: tocca di nuovo')) return;
    if (!client.connected) return say('Server non collegato', 'bad');
    up = { data, name, suo, next: -1, sent: 0, stalls: 0, timer: 0, lock: null };
    if (navigator.wakeLock) navigator.wakeLock.request('screen').then(l => { if (up) up.lock = l; else l.release(); }, () => {});
    $('branoGo').disabled = true; $('branoBar').value = 0; $('branoBar').hidden = false;
    say('Avvio…'); begin(); watch();
  });
  $('braniRefresh').addEventListener('click', ask);

  client.on('connect', () => client.subscribe(base + 'status', { qos: 1 }, err => { if (!err) ask(); }));
  client.on('message', (topic, data) => {
    let m;
    try { m = JSON.parse(data.toString()); } catch { return; }
    if (!m) return;
    if (m.type === 'status' && m.online) ask();
    else if (m.type === 'brani' && Array.isArray(m.list)) render(m);
    else if (m.type === 'brano') onBrano(m);
  });
  $('brani').hidden = false;
})();
