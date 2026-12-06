'use strict';
const $ = id => document.getElementById(id);
const KEY = 'deskbot', FIELDS = ['host', 'port', 'user', 'pass', 'id'];
let link = null, server = 'off', robot = false, waiting = 0;

function load() { try { return JSON.parse(localStorage.getItem(KEY)); } catch { return null; } }

function show() {
  const ready = server === 'on' && robot;
  $('state').textContent = server === 'denied' ? 'Utente o password non accettati' : server === 'connecting' ? 'Mi collego…'
    : server === 'off' ? 'Non collegato' : robot ? 'Il robot è acceso e ti ascolta' : 'Il robot è spento o senza rete';
  const look = server === 'denied' ? 'confused' : server === 'connecting' ? 'search' : server === 'off' ? 'off' : robot ? 'on' : 'sleep';
  $('face').dataset.look = look; $('state').dataset.look = look;
  document.querySelectorAll('#send, #presets button').forEach(b => { b.disabled = !ready; });
  typing();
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
    ack: ok => { if (!waiting) return; clearTimeout(waiting); waiting = 0; result(ok ? 'Arrivato ✓' : 'Il robot non può mostrarlo adesso', ok ? 'good' : 'bad'); if (ok) mood('happy', 2200); },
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
  if (text && !$('send').disabled && send({ type: 'text', text, dur: Number($('dur').value) })) { $('text').value = ''; fly($('send'), text); typing(); }
});
$('text').addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); $('write').requestSubmit(); } });

for (const p of PRESETS) {
  const b = document.createElement('button'), i = document.createElement('img');
  b.type = 'button'; b.className = 'p' + p.id;
  i.src = `icons/preset-${p.id}.svg`; i.alt = '';
  b.append(i, p.text);
  b.addEventListener('click', () => { if (send({ type: 'preset', id: p.id })) fly(b, p.text); });
  $('presets').append(b);
}

// --- Solo aspetto: espressioni del display, anteprima, contatore, messaggio che vola ---
function mood(name, ms) {
  $('face').classList.add(name);
  setTimeout(() => $('face').classList.remove(name), ms);
}
function typing() {
  const t = $('text').value;
  $('count').textContent = t.length + ' / 160';
  $('preview').textContent = t;
  $('face').classList.toggle('typing', t.trim() !== '' && !$('send').disabled);
}
function fly(from, label) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const a = from.getBoundingClientRect(), d = $('face').getBoundingClientRect(), f = document.createElement('div');
  f.className = 'fly';
  f.textContent = label.length > 18 ? label.slice(0, 18) + '…' : label;
  f.style.left = (a.left + 10) + 'px'; f.style.top = a.top + 'px';
  f.style.setProperty('--dx', (d.left + d.width / 2 - a.left - 40) + 'px');
  f.style.setProperty('--dy', (d.top + d.height / 2 - a.top) + 'px');
  document.body.append(f);
  f.getBoundingClientRect();                       // fissa la posizione di partenza prima di farlo volare
  f.classList.add('go');
  setTimeout(() => f.remove(), 800);
}
$('text').addEventListener('input', typing);
$('face').addEventListener('click', () => { if ($('face').dataset.look === 'on' && !$('face').classList.contains('typing')) mood('wink', 450); });
show();
const saved = load();
if (saved && saved.host) start(saved); else openSetup();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js');
