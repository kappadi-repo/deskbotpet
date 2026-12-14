'use strict';
// Walkie-talkie col robot: vocale dal telefono (registrato qui, fatto sentire dal robot e cancellato)
// e vocale dal robot (ascoltato qui una volta e cancellato). Niente viene salvato sul telefono.
// Usa un collegamento suo al server, come brani.js: link.js e app.js restano come sono.
// Protocollo in DeskBotPet/vocale.h. Audio: IMA ADPCM 4 bit, 16 kHz, mono (come i brani del robot).
(() => {
  const CHUNK = 4096, WINDOW = 4, RATE = 16000, MAX_S = 20;      // MAX_S: come VOCALE_IN_MAX in vocale.h (160 KB = 20 s)
  const $ = id => document.getElementById(id);
  const say = (text, kind) => { $('vocaleState').textContent = text; $('vocaleState').className = kind || ''; };
  let cfg = null;
  try { cfg = JSON.parse(localStorage.getItem('deskbot')); } catch { }
  if (!cfg || !cfg.host || !window.mqtt) return;

  const base = `deskbot/${cfg.id}/`;
  const scheme = ['localhost', '127.0.0.1'].includes(cfg.host) ? 'ws' : 'wss';
  const client = mqtt.connect(`${scheme}://${cfg.host}:${cfg.port}/mqtt`, {
    username: cfg.user, password: cfg.pass, clean: true, keepalive: 45, reconnectPeriod: 5000, connectTimeout: 12000,
    timerVariant: 'native',
    clientId: 'vocale-' + Array.from(crypto.getRandomValues(new Uint8Array(6)), b => b.toString(16).padStart(2, '0')).join(''),
  });
  const send = m => { if (client.connected) client.publish(base + 'cmd', JSON.stringify(m), { qos: 1 }); return client.connected; };

  // ---- IMA ADPCM: lo stesso del robot (nibble basso prima, si parte da 0) ----
  const STEP = [7, 8, 9, 10, 11, 12, 13, 14, 16, 17, 19, 21, 23, 25, 28, 31, 34, 37, 41, 45, 50, 55, 60, 66, 73, 80, 88, 97, 107, 118, 130, 143, 157, 173, 190, 209, 230, 253, 279, 307, 337,
    371, 408, 449, 494, 544, 598, 658, 724, 796, 876, 963, 1060, 1166, 1282, 1411, 1552, 1707, 1878, 2066, 2272, 2499, 2749, 3024, 3327, 3660, 4026, 4428, 4871, 5358, 5894, 6484, 7132, 7845, 8630, 9493,
    10442, 11487, 12635, 13899, 15289, 16818, 18500, 20350, 22385, 24623, 27086, 29794, 32767];
  const MOVE = [-1, -1, -1, -1, 2, 4, 6, 8];
  function encode(pcm) {                               // Float32 -1..1 -> byte ADPCM
    const out = new Uint8Array(Math.ceil(pcm.length / 2));
    let pred = 0, ix = 0;
    for (let i = 0; i < pcm.length; i++) {
      const s = Math.max(-32768, Math.min(32767, Math.round(pcm[i] * 32767)));
      const st = STEP[ix]; let diff = s - pred, code = 0, dq = st >> 3;
      if (diff < 0) { code = 8; diff = -diff; }
      if (diff >= st) { code |= 4; diff -= st; dq += st; }
      if (diff >= st >> 1) { code |= 2; diff -= st >> 1; dq += st >> 1; }
      if (diff >= st >> 2) { code |= 1; dq += st >> 2; }
      pred = Math.max(-32768, Math.min(32767, pred + (code & 8 ? -dq : dq)));
      ix = Math.max(0, Math.min(88, ix + MOVE[code & 7]));
      if (i & 1) out[i >> 1] |= code << 4; else out[i >> 1] = code;
    }
    return out;
  }
  function decode(d) {                                 // byte ADPCM -> Float32
    const pcm = new Float32Array(d.length * 2);
    let pred = 0, ix = 0;
    for (let i = 0; i < pcm.length; i++) {
      const c = i & 1 ? d[i >> 1] >> 4 : d[i >> 1] & 15, st = STEP[ix];
      let dq = st >> 3;
      if (c & 4) dq += st; if (c & 2) dq += st >> 1; if (c & 1) dq += st >> 2;
      pred = Math.max(-32768, Math.min(32767, pred + (c & 8 ? -dq : dq)));
      ix = Math.max(0, Math.min(88, ix + MOVE[c & 7]));
      pcm[i] = pred / 32768;
    }
    return pcm;
  }

  // ---- Telefono -> robot: registra, converte a 16 kHz, manda a pezzi (byte 0 = 3, offset, dati) ----
  let rec = null, up = null;
  async function toRobotAudio(blob) {
    const ctx = new AudioContext();
    try {
      const buf = await ctx.decodeAudioData(await blob.arrayBuffer());
      const n = Math.min(Math.ceil(buf.duration * RATE), MAX_S * RATE);
      const off = new OfflineAudioContext(1, n, RATE);
      const src = off.createBufferSource(); src.buffer = buf; src.connect(off.destination); src.start();
      const pcm = (await off.startRendering()).getChannelData(0);
      let peak = 0.01; for (const v of pcm) peak = Math.max(peak, Math.abs(v));
      const g = Math.min(8, 0.9 / peak); for (let i = 0; i < pcm.length; i++) pcm[i] *= g;   // volume pieno, come i brani
      return encode(pcm);
    } finally { ctx.close(); }
  }
  async function startRec() {
    let stream;
    try { stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } }); }
    catch { return say('Il telefono non ha dato il permesso del microfono', 'bad'); }
    const chunks = [], mr = new MediaRecorder(stream);
    rec = { mr, stream, timer: setTimeout(stopRec, MAX_S * 1000) };
    mr.ondataavailable = e => { if (e.data.size) chunks.push(e.data); };
    mr.onstop = async () => {
      stream.getTracks().forEach(t => t.stop());
      $('vocaleRec').textContent = '🎤 Registra';
      try { upload(await toRobotAudio(new Blob(chunks, { type: mr.mimeType }))); }
      catch { say('Non sono riuscito a preparare il vocale', 'bad'); }
      chunks.length = 0;                                 // niente resta sul telefono
    };
    mr.start();
    $('vocaleRec').textContent = '■ Invia';
    say('Registro… tocca Invia quando hai finito');
  }
  function stopRec() { if (!rec) return; clearTimeout(rec.timer); const r = rec; rec = null; if (r.mr.state !== 'inactive') r.mr.stop(); }

  const piece = off => {
    const d = up.data.subarray(off, off + CHUNK), m = new Uint8Array(5 + d.length);
    m[0] = 3; new DataView(m.buffer).setUint32(1, off, true); m.set(d, 5);
    client.publish(base + 'cmd', m, { qos: 1 });
  };
  const pump = () => { while (up.sent < up.data.length && up.sent < up.next + WINDOW * CHUNK) { piece(up.sent); up.sent = Math.min(up.sent + CHUNK, up.data.length); } };
  function finish(text, kind) { if (!up) return; clearTimeout(up.timer); up = null; $('vocaleBar').hidden = true; $('vocaleRec').disabled = false; say(text, kind); }
  function watch() {
    clearTimeout(up.timer);
    up.timer = setTimeout(() => {
      if (!up) return;
      if (++up.stalls > 3) { send({ type: 'vocale_abort' }); return finish('Il robot non risponde', 'bad'); }
      if (up.next < 0) send({ type: 'vocale_begin', size: up.data.length }); else { up.sent = up.next; pump(); }
      watch();
    }, 8000);
  }
  function upload(data) {
    if (!client.connected) return say('Server non collegato', 'bad');
    up = { data, next: -1, sent: 0, stalls: 0, timer: 0 };
    $('vocaleRec').disabled = true; $('vocaleBar').value = 0; $('vocaleBar').hidden = false;
    say('Invio…'); send({ type: 'vocale_begin', size: data.length }); watch();
  }
  function onVocale(m) {
    if (m.err) return up ? finish('Il robot ha rifiutato: ' + m.err, 'bad') : say(m.err, 'bad');
    if (!up) return;
    if (m.done) return finish('Il robot lo sta facendo sentire ✓', 'good');
    if (typeof m.next !== 'number') return;
    if (m.next <= up.next && up.sent > m.next) up.sent = m.next;
    up.next = Math.max(up.next, m.next); up.stalls = 0;
    $('vocaleBar').value = up.next / up.data.length;
    pump(); watch();
  }

  // ---- Robot -> telefono: pezzi (byte 0 = 4, offset, dati), si sente una volta e si cancella ----
  let inc = null, ready = null;
  function fromRobot(m) {
    if (m.ascolto) return say('Il robot ti ascolta: parla vicino a lui, poi toccalo per inviare');
    if (m.err) return say('Vocale dal robot: ' + m.err, 'bad');
    if (typeof m.size === 'number') { inc = { data: new Uint8Array(m.size), got: 0 }; return say('Arriva un vocale dal robot…'); }
    if (m.done && inc) { ready = inc.data.subarray(0, inc.got); inc = null; $('vocalePlay').hidden = false; say('Vocale dal robot pronto', 'good'); }
  }
  function robotPiece(d) {
    if (!inc || d.length < 5) return;
    const off = new DataView(d.buffer, d.byteOffset, d.byteLength).getUint32(1, true), k = d.length - 5;
    if (off + k > inc.data.length) return;
    inc.data.set(d.subarray(5), off); inc.got = Math.max(inc.got, off + k);
  }
  $('vocalePlay').addEventListener('click', () => {
    if (!ready) return;
    const pcm = decode(ready); ready = null;              // cancellato: si sente una volta sola
    $('vocalePlay').hidden = true;
    const ctx = new AudioContext(), b = ctx.createBuffer(1, pcm.length, RATE);
    b.copyToChannel(pcm, 0);
    const src = ctx.createBufferSource(); src.buffer = b; src.connect(ctx.destination);
    src.onended = () => { ctx.close(); say('Vocale ascoltato e cancellato'); };
    src.start();
  });

  $('vocaleRec').addEventListener('click', () => { if (rec) stopRec(); else if (!up) startRec(); });
  $('vocaleAsk').addEventListener('click', () => { if (send({ type: 'vocale_ascolta' })) say('Chiedo al robot di ascoltarti…'); else say('Server non collegato', 'bad'); });

  client.on('connect', () => client.subscribe(base + 'status', { qos: 1 }));
  client.on('message', (topic, data) => {
    if (data.length >= 5 && data[0] === 4) return robotPiece(data);
    let m;
    try { m = JSON.parse(data.toString()); } catch { return; }
    if (!m) return;
    if (m.type === 'vocale') onVocale(m);
    else if (m.type === 'vocale_robot') fromRobot(m);
  });
  if (!navigator.mediaDevices || !window.MediaRecorder) { $('vocaleRec').disabled = true; say('Questo browser non può registrare: puoi solo ascoltare il robot'); }
  $('vocale').hidden = false;
})();
