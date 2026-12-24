// A small MCP service for the tests: signs in in the browser (OAuth) or takes a key, has notes that can be read, added, deleted.
const http = require('http');
const crypto = require('crypto');

function start({ auth = true, key = null, registers = true, port = 0 } = {}) {
  const seen = { calls: [], registered: 0, refreshed: 0, verifiers: new Map() };
  const tokens = new Set(key ? [key] : []);
  const codes = new Map();
  let base = '';
  const TOOLS = [
    { name: 'list_notes', description: 'Les notes', inputSchema: { type: 'object', properties: {} }, annotations: { readOnlyHint: true } },
    { name: 'add_note', description: 'Ajoute une note', inputSchema: { type: 'object', properties: { text: { type: 'string' } }, required: ['text'] } },
    { name: 'delete_note', description: 'Efface une note', inputSchema: { type: 'object', properties: { text: { type: 'string' } }, required: ['text'] } },
  ];
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (d) => { body += d; });
    req.on('end', () => {
      const url = new URL(req.url, base);
      const json = (code, data, more = {}) => res.writeHead(code, { 'Content-Type': 'application/json', ...more }).end(data === null ? '' : JSON.stringify(data));
      if (url.pathname.startsWith('/.well-known/oauth-protected-resource')) return json(200, { resource: `${base}/mcp`, authorization_servers: [base] });
      if (url.pathname.startsWith('/.well-known/')) return json(200, { issuer: base, authorization_endpoint: `${base}/authorize`, token_endpoint: `${base}/token`, registration_endpoint: `${base}/register`, response_types_supported: ['code'], grant_types_supported: ['authorization_code', 'refresh_token'], code_challenge_methods_supported: ['S256'], token_endpoint_auth_methods_supported: ['none'] });
      if (url.pathname === '/register') {
        if (!registers) return json(403, { error: 'invalid_client_metadata' });
        seen.registered++;
        return json(201, { ...JSON.parse(body), client_id: `c${seen.registered}` });
      }
      if (url.pathname === '/authorize') {
        const q = url.searchParams;
        const code = crypto.randomBytes(8).toString('hex');
        codes.set(code, q.get('code_challenge'));
        const to = new URL(q.get('redirect_uri'));
        to.searchParams.set('code', code);
        to.searchParams.set('state', q.get('state'));
        return res.writeHead(302, { Location: String(to) }).end();
      }
      if (url.pathname === '/token') {
        const q = new URLSearchParams(body);
        if (q.get('grant_type') === 'refresh_token') seen.refreshed++;
        else if (codes.get(q.get('code')) !== crypto.createHash('sha256').update(q.get('code_verifier') || '').digest('base64url')) return json(400, { error: 'invalid_grant' });
        const token = crypto.randomBytes(8).toString('hex');
        tokens.add(token);
        return json(200, { access_token: token, token_type: 'Bearer', expires_in: 3600, refresh_token: 'r' });
      }
      if (url.pathname !== '/mcp') return json(404, {});
      if (auth && !tokens.has(String(req.headers.authorization || '').replace(/^Bearer /, ''))) return json(401, { error: 'invalid_token' }, { 'WWW-Authenticate': `Bearer resource_metadata="${base}/.well-known/oauth-protected-resource/mcp"` });
      if (req.method !== 'POST') return res.writeHead(405).end();
      const { id, method, params } = JSON.parse(body);
      if (id === undefined) return res.writeHead(202).end();
      const answer = (result) => json(200, { jsonrpc: '2.0', id, result });
      if (method === 'initialize') return answer({ protocolVersion: params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: 'Notes', version: '1' } });
      if (method === 'tools/list') return answer({ tools: TOOLS });
      if (method === 'tools/call') {
        seen.calls.push([params.name, params.arguments]);
        return answer({ content: [{ type: 'text', text: `${params.name} ${JSON.stringify(params.arguments || {})}` }] });
      }
      return json(200, { jsonrpc: '2.0', id, error: { code: -32601, message: 'inconnu' } });
    });
  });
  return new Promise((resolve) => {
    server.listen(port, '127.0.0.1', () => {
      base = `http://127.0.0.1:${server.address().port}`;
      resolve({ url: `${base}/mcp`, seen, forget: () => tokens.clear(), stop: () => { server.close(); server.closeAllConnections(); } });
    });
  });
}

module.exports = { start };
if (require.main === module) start({ auth: false, port: Number(process.argv[2]) });
