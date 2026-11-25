'use strict';

/**
 * ZER0PASS SIGNALING SERVER — Security & Integration Test Suite
 * Runtime: Node.js built-in test runner (node --test)
 * Zero external test framework dependencies.
 */

const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { WebSocket } = require('ws');
const {
  createSignalingServer,
  parseAllowedOrigins,
  isOriginAllowed,
  rooms,
  rateLimits,
  socketMsgCounters,
  graceTimeouts,
} = require('../server.js');

// ── Buffered WebSocket Client Helpers (race-free message queueing) ────────────

function waitForMessage(ws, timeoutMs = 3000) {
  if (ws._msgQueue && ws._msgQueue.length > 0) {
    return Promise.resolve(ws._msgQueue.shift());
  }
  return new Promise((resolve, reject) => {
    const entry = {
      resolve: (msg) => {
        clearTimeout(timer);
        resolve(msg);
      },
    };
    const timer = setTimeout(() => {
      const idx = ws._msgWaiters.indexOf(entry);
      if (idx !== -1) ws._msgWaiters.splice(idx, 1);
      reject(new Error(`No message received within ${timeoutMs}ms`));
    }, timeoutMs);
    ws._msgWaiters.push(entry);
  });
}

async function waitForType(ws, expectedType, timeoutMs = 3000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const remaining = Math.max(50, deadline - Date.now());
    const msg = await waitForMessage(ws, remaining);
    if (msg.type === expectedType) return msg;
  }
  throw new Error(`Did not receive message of type "${expectedType}" within ${timeoutMs}ms`);
}

function expectNoMessage(ws, windowMs = 250) {
  if (ws._msgQueue && ws._msgQueue.length > 0) {
    return Promise.resolve(false);
  }
  return new Promise((resolve) => {
    const entry = {
      resolve: () => {
        clearTimeout(timer);
        resolve(false);
      },
    };
    const timer = setTimeout(() => {
      const idx = ws._msgWaiters.indexOf(entry);
      if (idx !== -1) ws._msgWaiters.splice(idx, 1);
      resolve(true);
    }, windowMs);
    ws._msgWaiters.push(entry);
  });
}

function connectClient(port, options = {}) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}`, options);
    ws._msgQueue = [];
    ws._msgWaiters = [];

    ws.on('message', (data) => {
      const parsed = JSON.parse(data.toString());
      if (ws._msgWaiters.length > 0) {
        const waiter = ws._msgWaiters.shift();
        waiter.resolve(parsed);
      } else {
        ws._msgQueue.push(parsed);
      }
    });

    ws.once('open', () => resolve(ws));
    ws.once('error', reject);
  });
}

function sendJson(ws, obj) {
  ws.send(JSON.stringify(obj));
}

function closeAll(...clients) {
  for (const c of clients) {
    if (!c) continue;
    try { c.terminate(); } catch { /* ignore */ }
  }
}

function clearServerState() {
  for (const timer of graceTimeouts.values()) clearTimeout(timer);
  graceTimeouts.clear();
  rooms.clear();
  rateLimits.clear();
  socketMsgCounters.clear();
}

// ── Unit Tests: CSWSH Origin Guard ────────────────────────────────────────────

describe('Zer0Pass Signaling Server — Origin Guard Unit Tests', () => {
  test('Allows localhost, 127.0.0.1, and RFC1918 LAN origins regardless of ALLOWED_ORIGINS', () => {
    const strictSet = parseAllowedOrigins('https://zer0pass.example.com');
    assert.equal(isOriginAllowed('', strictSet), true);
    assert.equal(isOriginAllowed('http://localhost:5173', strictSet), true);
    assert.equal(isOriginAllowed('https://127.0.0.1:8443', strictSet), true);
    assert.equal(isOriginAllowed('http://192.168.1.42:5173', strictSet), true);
    assert.equal(isOriginAllowed('http://10.0.0.5:5173', strictSet), true);
    assert.equal(isOriginAllowed('http://172.16.4.2:5173', strictSet), true);
    assert.equal(isOriginAllowed('https://zer0pass.example.com', strictSet), true);
    assert.equal(isOriginAllowed('https://evil.example.net', strictSet), false);
  });
});

// ── Integration Tests: Real WebSocket Server ──────────────────────────────────

describe('Zer0Pass Signaling Server — Security Integration', () => {
  let wss;
  let port;

  before(async () => {
    clearServerState();
    wss = createSignalingServer({ port: 0, host: '127.0.0.1' });
    await new Promise((resolve, reject) => {
      wss.once('listening', () => {
        port = wss.address().port;
        resolve();
      });
      wss.once('error', reject);
    });
  });

  after(async () => {
    if (wss) {
      for (const client of wss.clients) {
        try { client.terminate(); } catch { /* ignore */ }
      }
      await new Promise((resolve) => wss.close(resolve));
    }
    clearServerState();
  });

  test('Room isolation: messages stay inside their room', async () => {
    const clientA1 = await connectClient(port);
    const clientA2 = await connectClient(port);
    const clientB1 = await connectClient(port);

    try {
      await waitForType(clientA1, 'SERVER_INFO');
      await waitForType(clientA2, 'SERVER_INFO');
      await waitForType(clientB1, 'SERVER_INFO');

      sendJson(clientA1, { type: 'CREATE_ROOM', roomId: 'ZP-1001', peerId: 'a1', deviceName: 'TestA1', deviceType: 'desktop' });
      await waitForType(clientA1, 'PEER_LIST');

      sendJson(clientA2, { type: 'JOIN_ROOM', roomId: 'ZP-1001', peerId: 'a2', deviceName: 'TestA2', deviceType: 'mobile' });
      await waitForType(clientA2, 'PEER_JOINED');
      await waitForType(clientA1, 'PEER_JOINED');

      sendJson(clientB1, { type: 'CREATE_ROOM', roomId: 'ZP-1002', peerId: 'b1', deviceName: 'TestB1', deviceType: 'desktop' });
      await waitForType(clientB1, 'PEER_LIST');

      // Room A broadcasts chat relay
      sendJson(clientA1, {
        type: 'SIGNAL_CHAT_RELAY',
        roomId: 'ZP-1001',
        fromPeerId: 'a1',
        text: 'secret-room-a-message',
      });

      const receivedByA2 = await waitForType(clientA2, 'SIGNAL_CHAT_RELAY', 1500);
      assert.equal(receivedByA2.text, 'secret-room-a-message');

      // Cross-room spoofing attempt from Room B into Room A must be dropped
      sendJson(clientB1, {
        type: 'SIGNAL_CHAT_RELAY',
        roomId: 'ZP-1001',
        fromPeerId: 'b1',
        text: 'hijack-attempt',
      });

      const [noLeakToB1, noSpoofIntoA1] = await Promise.all([
        expectNoMessage(clientB1, 250),
        expectNoMessage(clientA1, 250),
      ]);

      assert.ok(noLeakToB1, 'Room A message must not leak to Room B client');
      assert.ok(noSpoofIntoA1, 'Room B client must not inject messages into Room A');
    } finally {
      closeAll(clientA1, clientA2, clientB1);
    }
  });

  test('Malformed and non-object JSON payloads are silently rejected — server stays alive', async () => {
    const client = await connectClient(port);
    try {
      await waitForType(client, 'SERVER_INFO');

      client.send('{ this is not valid json !!!');
      client.send('null');
      client.send('123');
      client.send('[]');
      client.send('');

      sendJson(client, { type: 'PING' });
      const pong = await waitForType(client, 'PONG', 2000);
      assert.equal(pong.type, 'PONG', 'Server must respond to PING after malformed/null messages');
    } finally {
      closeAll(client);
    }
  });

  test('Oversized payload (>256 KB) is blocked without crashing server', async () => {
    const attacker = await connectClient(port);
    let healthy;
    try {
      await waitForType(attacker, 'SERVER_INFO');

      const closedPromise = new Promise((resolve) => {
        attacker.once('close', (code) => resolve(code));
        attacker.once('error', () => resolve('error'));
      });

      const bigPayload = JSON.stringify({
        type: 'SIGNAL_CHAT_RELAY',
        roomId: 'ZP-9999',
        text: 'x'.repeat(300 * 1024),
      });
      attacker.send(bigPayload);

      const outcome = await closedPromise;
      assert.ok(outcome === 1009 || outcome === 1006 || outcome === 'error', 'Oversized frame should be rejected');

      healthy = await connectClient(port);
      await waitForType(healthy, 'SERVER_INFO');
      sendJson(healthy, { type: 'PING' });
      const pong = await waitForType(healthy, 'PONG', 2000);
      assert.equal(pong.type, 'PONG', 'Server must stay alive after rejecting oversized payload');
    } finally {
      closeAll(attacker, healthy);
    }
  });

  test('Rate limiter blocks IP after repeated failed JOIN_ROOM attempts', async () => {
    rateLimits.clear();
    const client = await connectClient(port);
    try {
      await waitForType(client, 'SERVER_INFO');

      const MAX_FAILED = 8;
      let rateLimitHit = false;

      for (let i = 0; i <= MAX_FAILED + 2; i++) {
        sendJson(client, { type: 'JOIN_ROOM', roomId: `ZP-9${i}${i}${i}`, peerId: `rl-${i}` });
        const resp = await waitForType(client, 'ERROR', 2000);
        if (resp.code === 'RATE_LIMITED') {
          rateLimitHit = true;
          break;
        }
      }

      assert.ok(rateLimitHit, 'Rate limiter must trigger after repeated failed JOIN attempts');
    } finally {
      closeAll(client);
      rateLimits.clear();
    }
  });

  test('PEER_DISCONNECTED is sent to remaining room members when a peer drops', async () => {
    const host = await connectClient(port);
    const guest = await connectClient(port);

    try {
      await waitForType(host, 'SERVER_INFO');
      await waitForType(guest, 'SERVER_INFO');

      sendJson(host, { type: 'CREATE_ROOM', roomId: 'ZP-5001', peerId: 'h1', deviceName: 'Host', deviceType: 'desktop' });
      await waitForType(host, 'PEER_LIST');

      sendJson(guest, { type: 'JOIN_ROOM', roomId: 'ZP-5001', peerId: 'g1', deviceName: 'Guest', deviceType: 'mobile' });
      await waitForType(guest, 'PEER_JOINED');
      await waitForType(host, 'PEER_JOINED');

      guest.terminate();

      const notification = await waitForType(host, 'PEER_DISCONNECTED', 3000);
      assert.equal(notification.type, 'PEER_DISCONNECTED', 'Host must receive PEER_DISCONNECTED when guest drops');
      assert.equal(notification.peerId, 'g1', 'Notification must carry the correct peerId');
    } finally {
      closeAll(host, guest);
    }
  });

  test('Empty room can be left cleanly without crashing server', async () => {
    const client = await connectClient(port);
    try {
      await waitForType(client, 'SERVER_INFO');

      sendJson(client, { type: 'CREATE_ROOM', roomId: 'ZP-6001', peerId: 'lone', deviceName: 'Lone', deviceType: 'desktop' });
      await waitForType(client, 'PEER_LIST');

      sendJson(client, { type: 'LEAVE_ROOM', roomId: 'ZP-6001', peerId: 'lone' });

      await new Promise((resolve) => setTimeout(resolve, 100));
      sendJson(client, { type: 'PING' });
      const pong = await waitForType(client, 'PONG', 2000);
      assert.equal(pong.type, 'PONG', 'Server must still respond after room is emptied');
    } finally {
      closeAll(client);
    }
  });

  test('Foreign origin rejected with 403 when ALLOWED_ORIGINS is configured on server', async () => {
    const restrictedWss = createSignalingServer({
      port: 0,
      host: '127.0.0.1',
      allowedOrigins: 'https://trusted.zer0pass.example',
    });

    const restrictedPort = await new Promise((resolve, reject) => {
      restrictedWss.once('listening', () => resolve(restrictedWss.address().port));
      restrictedWss.once('error', reject);
    });

    let statusCode = null;
    await new Promise((resolve) => {
      const ws = new WebSocket(`ws://127.0.0.1:${restrictedPort}`, {
        headers: { origin: 'https://evil-site.example.com' },
      });
      ws.on('unexpected-response', (_req, res) => {
        statusCode = res.statusCode;
        resolve();
      });
      ws.on('open', () => {
        ws.close();
        resolve();
      });
      ws.on('error', () => resolve());
    });

    for (const c of restrictedWss.clients) {
      try { c.terminate(); } catch { /* ignore */ }
    }
    await new Promise((resolve) => restrictedWss.close(resolve));
    assert.equal(statusCode, 403, 'Foreign origin must be rejected with HTTP 403');
  });
});
