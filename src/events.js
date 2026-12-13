'use strict';

const clients = new Set();

function subscribe(req, res) {
  res.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no'
  });
  res.write(': queueless stream connected\n\n');

  const client = { res, orgId: req._user ? req._user.org_id : null, role: req._user ? req._user.role : null };
  clients.add(client);

  const heartbeat = setInterval(() => {
    try { res.write(': keep-alive\n\n'); } catch { /* client gone */ }
  }, 25000);

  const cleanup = () => {
    clearInterval(heartbeat);
    clients.delete(client);
  };
  req.on('close', cleanup);
  req.on('error', cleanup);
}

function broadcast(event, payload = {}, orgId = null) {
  const message = `event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`;
  for (const client of clients) {
    if (orgId !== null && client.orgId !== null && client.orgId !== orgId && client.role !== 'super_admin') continue;
    try { client.res.write(message); } catch { clients.delete(client); }
  }
}

module.exports = { subscribe, broadcast, clients };
