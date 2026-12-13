'use strict';

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

require('./src/db'); // opens the database and runs the schema + first-run seed

const { createServer, resolveUser, cleanupSessions } = require('./src/http');
const { subscribe, clients } = require('./src/events');
const { run } = require('./src/db');

// Register every API route.
for (const file of fs.readdirSync(path.join(__dirname, 'src', 'routes')).sort()) {
  if (file.endsWith('.js')) require(path.join(__dirname, 'src', 'routes', file));
}

const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || '0.0.0.0';
const handler = createServer();

const server = http.createServer((req, res) => {
  const pathname = (req.url || '').split('?')[0];
  if (pathname === '/api/events' && req.method === 'GET') {
    const user = resolveUser(req);
    if (!user) {
      res.writeHead(401, { 'Content-Type': 'application/json; charset=utf-8' });
      return res.end(JSON.stringify({ error: { code: 'unauthorized', message: 'Please sign in to continue.', details: null } }));
    }
    req._user = user;
    return subscribe(req, res);
  }
  return handler(req, res);
});

/** Tokens left over from earlier days can never be served: close them out. */
function closeStaleTokens() {
  try {
    run(`UPDATE tokens SET status='cancelled', completed_at=datetime('now'), updated_at=datetime('now')
         WHERE status IN ('waiting','called','serving') AND issued_date < date('now')`);
    cleanupSessions();
  } catch (err) {
    console.error('[maintenance]', err.message);
  }
}
closeStaleTokens();
const maintenance = setInterval(closeStaleTokens, 60 * 60 * 1000);
maintenance.unref();

server.listen(PORT, HOST, () => {
  console.log(`QUEUELESS is running on http://localhost:${PORT}`);
});

function shutdown() {
  console.log('\nShutting down…');
  for (const client of clients) { try { client.res.end(); } catch { /* ignore */ } }
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 2000).unref();
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
