'use strict';
// Collegamento con il robot. La pagina usa solo send() e close(): per passare a WebRTC si cambia solo questo file.
// on.server(stato): 'connecting' | 'on' | 'off' | 'denied'    on.robot(true/false)    on.ack(true/false)
function createLink(cfg, on) {
  const scheme = ['localhost', '127.0.0.1'].includes(cfg.host) ? 'ws' : 'wss';      // in chiaro solo per le prove sullo stesso computer
  const base = `deskbot/${cfg.id}/`;
  on.server('connecting');
  const client = mqtt.connect(`${scheme}://${cfg.host}:${cfg.port}/mqtt`, {
    username: cfg.user, password: cfg.pass, clean: true, keepalive: 45, reconnectPeriod: 5000, connectTimeout: 12000,
    timerVariant: 'native',                                                          // niente worker esterni: rispetta la CSP
    clientId: 'web-' + Array.from(crypto.getRandomValues(new Uint8Array(6)), b => b.toString(16).padStart(2, '0')).join(''),
  });
  client.on('connect', () => {
    on.server('on');
    client.subscribe(base + 'status', { qos: 1 }, (err, granted) => { if (err || granted.some(g => g.qos > 2)) on.server('denied'); });
  });
  client.on('close', () => { if (!client.disconnecting) on.server('off'); });
  client.on('error', e => { if ([4, 5, 134, 135].includes(e.code)) { client.end(true); on.server('denied'); } });
  client.on('message', (topic, data) => {
    let m;
    try { m = JSON.parse(data.toString()); } catch { return; }
    if (m && m.type === 'status') on.robot(m.online === true);
    else if (m && m.type === 'ack') on.ack(m.ok === true);
  });
  return {
    send: payload => { if (!client.connected) return false; client.publish(base + 'cmd', JSON.stringify(payload), { qos: 1 }); return true; },
    close: () => client.end(true),
  };
}
