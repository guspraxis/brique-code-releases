// The mock-ups an AI shows (asks.js), on an address of this PC that cannot be guessed. A mock-up is one page that holds
// everything: it reaches neither the web, nor Brique, nor the project.
const fs = require('fs');
const http = require('http');
const crypto = require('crypto');

const POLICY = "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src data: blob:; font-src data:; media-src data:; form-action 'none'; base-uri 'none'; sandbox allow-scripts";

class Maquettes {
  constructor() {
    this.pages = new Map(); // key -> file
    this.ready = null;
  }

  listen() {
    this.ready ||= new Promise((resolve, reject) => {
      const server = http.createServer((req, res) => {
        const file = /^127\.0\.0\.1:\d+$/.test(req.headers.host || '') && this.pages.get(req.url.slice(1));
        fs.readFile(file || '', (err, data) => {
          if (!file || err) { res.writeHead(404).end(); return; }
          res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Content-Security-Policy': POLICY, 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer', 'X-Content-Type-Options': 'nosniff' }).end(data);
        });
      });
      server.on('error', (err) => { this.ready = null; reject(err); });
      server.listen(0, '127.0.0.1', () => { server.unref(); resolve(server); });
    });
    return this.ready;
  }

  async url(file) {
    const { port } = (await this.listen()).address();
    let key = [...this.pages].find(([, f]) => f === file)?.[0];
    if (!key) this.pages.set(key = crypto.randomBytes(24).toString('hex'), file);
    return `http://127.0.0.1:${port}/${key}`;
  }

  async close() { (await this.ready)?.close(); }
}

module.exports = { Maquettes, POLICY };
