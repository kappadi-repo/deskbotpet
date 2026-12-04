'use strict';
const $ = id => document.getElementById(id);
const KEY = 'deskbot', FIELDS = ['host', 'port', 'user', 'pass', 'id'];
let link = null, server = 'off', robot = false, waiting = 0;

function load() { try { return JSON.parse(localStorage.getItem(KEY)); } catch { return null; } }

function show() {
  const ready = server === 'on' && robot;
  $('state').textContent = server === 'denied' ? 'Utente o password non accettati' : server === 'connecting' ? 'Mi collego…'
    : server === 'off' ? 'Non collegato' : robot ? 'Il robot è acceso e ti ascolta' : 'Il robot è spento o senza rete';
  $('face').className = ready ? 'on' : 'off';
  document.querySelectorAll('#send, #presets button').forEach(b => { b.disabled = !ready; });
}

function result(text, kind) { $('result').textContent = text; $('result').className = kind || ''; }

function send(payload) {
  if (!link || !link.send(payload)) { result('Non inviato: manca il collegamento', 'bad'); return false; }
  clearTimeout(waiting);
  result('Invio…');
  waiting = setTimeout(() => { waiting = 0; result('Nessuna conferma dal robot', 'bad'); }, 8000);
  return true;
}

function start(cfg) {
  if (link) link.close();
  robot = false;
  $('setup').hidden = true; $('chat').hidden = false;
  link = createLink(cfg, {
    server: s => { server = s; if (s !== 'on') robot = false; show(); },
    robot: on => { robot = on; show(); },
    ack: ok => { if (!waiting) return; clearTimeout(waiting); waiting = 0; result(ok ? 'Arrivato ✓' : 'Il robot non può mostrarlo adesso', ok ? 'good' : 'bad'); },
  });
}

function openSetup() {
  const cfg = load() || {};
  FIELDS.forEach(f => { if (cfg[f]) $(f).value = cfg[f]; });
  $('forget').hidden = !cfg.host;
  $('chat').hidden = true; $('setup').hidden = false;
}

$('openSetup').addEventListener('click', () => { if ($('setup').hidden) openSetup(); else if (link) { $('setup').hidden = true; $('chat').hidden = false; } });
$('config').addEventListener('submit', e => {
  e.preventDefault();
  const cfg = Object.fromEntries(FIELDS.map(f => [f, f === 'pass' ? $(f).value : $(f).value.trim()]));
  cfg.host = cfg.host.replace(/^[a-z]+:\/\//, '').replace(/[:/].*$/, '');
  localStorage.setItem(KEY, JSON.stringify(cfg));
  start(cfg);
});
$('forget').addEventListener('click', () => {
  localStorage.removeItem(KEY);
  if (link) link.close();
  location.reload();
});
$('write').addEventListener('submit', e => {
  e.preventDefault();
  const text = $('text').value.trim();
  if (text && !$('send').disabled && send({ type: 'text', text, dur: Number($('dur').value) })) $('text').value = '';
});
$('text').addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); $('write').requestSubmit(); } });

for (const p of PRESETS) {
  const b = document.createElement('button'), i = document.createElement('span');
  b.type = 'button'; i.textContent = p.icon;
  b.append(i, p.text);
  b.addEventListener('click', () => send({ type: 'preset', id: p.id }));
  $('presets').append(b);
}
show();
const saved = load();
if (saved && saved.host) start(saved); else openSetup();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js');
