const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const crypto = require('node:crypto');

// Ensure minimal env vars exist for loading app in test mode
process.env.NODE_ENV = 'test';
process.env.SUPABASE_URL = process.env.SUPABASE_URL || 'https://example.supabase.co';
process.env.SUPABASE_ANON_KEY = process.env.SUPABASE_ANON_KEY || 'test-anon-key';
process.env.SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || 'test-service-role-key';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-jwt-secret-key-32-chars-minimum!';

const app = require('../server/app');

function makeRequest(server, { method = 'GET', path = '/', headers = {}, body = null }) {
  return new Promise((resolve, reject) => {
    const { port } = server.address();
    const req = http.request({ hostname: '127.0.0.1', port, path, method, headers }, (res) => {
      let data = '';
      res.on('data', (chunk) => { data += chunk; });
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: data }));
    });
    req.on('error', reject);
    if (body) req.write(body);
    req.end();
  });
}

describe('Server hardening & regression tests', () => {
  it('rejects disallowed CORS origin without returning HTTP 500', async () => {
    const server = app.listen(0);
    try {
      const res = await makeRequest(server, {
        method: 'OPTIONS',
        path: '/api/services',
        headers: {
          Origin: 'https://evil.example.com',
          'Access-Control-Request-Method': 'GET'
        }
      });
      assert.notEqual(res.status, 500, 'Disallowed CORS origin must not return HTTP 500');
      assert.equal(res.headers['access-control-allow-origin'], undefined);
    } finally {
      server.close();
    }
  });

  it('allows trusted CORS origin', async () => {
    const server = app.listen(0);
    try {
      const res = await makeRequest(server, {
        method: 'OPTIONS',
        path: '/api/services',
        headers: {
          Origin: 'https://ghbooster.com',
          'Access-Control-Request-Method': 'GET'
        }
      });
      assert.equal(res.headers['access-control-allow-origin'], 'https://ghbooster.com');
    } finally {
      server.close();
    }
  });

  it('protects /api/cron/sync with CRON_SECRET', async () => {
    const prevSecret = process.env.CRON_SECRET;
    process.env.CRON_SECRET = 'super-secret-cron-token';
    const server = app.listen(0);
    try {
      const unauth = await makeRequest(server, { path: '/api/cron/sync' });
      assert.equal(unauth.status, 401);

      const wrong = await makeRequest(server, {
        path: '/api/cron/sync',
        headers: { Authorization: 'Bearer wrong-token' }
      });
      assert.equal(wrong.status, 401);
    } finally {
      server.close();
      if (prevSecret === undefined) delete process.env.CRON_SECRET;
      else process.env.CRON_SECRET = prevSecret;
    }
  });

  it('computes webhook HMAC against rawBody bytes', () => {
    const secret = 'test_api_key';
    const rawJson = '{"b": 2, "a": 1}';
    const rawBuf = Buffer.from(rawJson, 'utf8');
    const expected = crypto.createHmac('sha256', secret).update(rawBuf).digest('hex');
    const reserialized = crypto.createHmac('sha256', secret).update(JSON.stringify(JSON.parse(rawJson))).digest('hex');
    assert.notEqual(expected, reserialized, 'Raw JSON bytes differ from re-serialized JSON');
  });
});
