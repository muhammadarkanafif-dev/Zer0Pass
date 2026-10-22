/**
 * ZER0PASS // WEBRTC SIGNALING SERVER
 * Architecture : WebSocket (ws) – Pure Relay, Zero-Log, Ephemeral
 * Transport    : ws://localhost:8080
 * Max peers    : 2 per room
 *
 * Signaling contract (see 01-PRD.md § 7):
 *   IN  → CREATE_ROOM, JOIN_ROOM, SDP_OFFER, SDP_ANSWER, ICE_CANDIDATE
 *   OUT ← PEER_JOINED, SDP_OFFER, SDP_ANSWER, ICE_CANDIDATE, ERROR
 */

'use strict';

const { WebSocketServer, WebSocket } = require('ws');

// ─────────────────────────────────────────────
//  Ephemeral Memory State (RAM only – never persisted)
//  rooms: Map<roomId: string, Set<WebSocket>>
//  graceTimeouts: Map<roomId: string, NodeJS.Timeout>
// ─────────────────────────────────────────────
const rooms = new Map();
const graceTimeouts = new Map();
const roomRejoinDebounce = new Map();
const GRACE_PERIOD_MS = 90_000; // 90 seconds reconnect window

// ─────────────────────────────────────────────
//  Anti-Brute-Force Rate Limiter (Pure RAM)
//  rateLimits: Map<ip: string, failedTimestamps: number[]>
// ─────────────────────────────────────────────
const rateLimits = new Map();
const RATE_LIMIT_WINDOW_MS = 60_000; // 60 seconds
const MAX_FAILED_ATTEMPTS = 8;        // max 8 failures per IP / window

function isRateLimited(ip) {
  if (!ip) return false;
  const now = Date.now();
  const attempts = rateLimits.get(ip);
  if (!attempts) return false;
  const recent = attempts.filter((ts) => now - ts < RATE_LIMIT_WINDOW_MS);
  if (recent.length === 0) {
    rateLimits.delete(ip);
    return false;
  }
  rateLimits.set(ip, recent);
  return recent.length >= MAX_FAILED_ATTEMPTS;
}

function recordFailedAttempt(ip) {
  if (!ip) return;
  const now = Date.now();
  const attempts = rateLimits.get(ip) || [];
  const recent = attempts.filter((ts) => now - ts < RATE_LIMIT_WINDOW_MS);
  recent.push(now);
  rateLimits.set(ip, recent);
}

const PORT = process.env.PORT ? parseInt(process.env.PORT, 10) : 8888;
const HOST = process.env.HOST || '0.0.0.0';
const HEARTBEAT_INTERVAL_MS = 30_000;

// ─────────────────────────────────────────────
//  Helper: safe JSON send (drop silently if socket not OPEN)
// ─────────────────────────────────────────────
function safeSend(ws, payload) {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

// ─────────────────────────────────────────────
//  Helper: relay payload to the OTHER peer in the same room
// ─────────────────────────────────────────────
function relayToPartner(ws, roomId, payload) {
  const peers = rooms.get(roomId);
  if (!peers) return;
  for (const peer of peers) {
    if (peer !== ws && peer.readyState === WebSocket.OPEN) {
      peer.send(JSON.stringify(payload));
    }
  }
}

// ─────────────────────────────────────────────
//  Cleanup: remove a peer from its room
//  isDeliberate: true on LEAVE_ROOM (immediate purge), false on unexpected drop (90s grace)
// ─────────────────────────────────────────────
function cleanupPeer(ws, isDeliberate = false) {
  const roomId = ws._zer0passRoomId;
  if (!roomId) return;

  const peers = rooms.get(roomId);
  if (!peers) {
    ws._zer0passRoomId = null;
    return;
  }

  peers.delete(ws);
  ws._zer0passRoomId = null;

  if (isDeliberate) {
    // Deliberate exit: clear grace timer and purge room immediately
    if (graceTimeouts.has(roomId)) {
      clearTimeout(graceTimeouts.get(roomId));
      graceTimeouts.delete(roomId);
    }

    for (const partner of peers) {
      safeSend(partner, {
        type: 'PEER_DISCONNECTED',
        code: 'PEER_DISCONNECTED',
        message: 'Remote peer terminated the connection.',
      });
      partner._zer0passRoomId = null;
    }
    rooms.delete(roomId);
    roomRejoinDebounce.delete(roomId);
    return;
  }

  // Unexpected disconnect (signal drop): start 90s grace period for auto-resume
  if (graceTimeouts.has(roomId)) {
    clearTimeout(graceTimeouts.get(roomId));
  }

  const timeout = setTimeout(() => {
    graceTimeouts.delete(roomId);
    const currentPeers = rooms.get(roomId);
    if (currentPeers) {
      for (const partner of currentPeers) {
        safeSend(partner, {
          type: 'PEER_DISCONNECTED',
          code: 'GRACE_PERIOD_EXPIRED',
          message: 'Remote peer did not reconnect within 90-second grace period.',
        });
        partner._zer0passRoomId = null;
      }
      rooms.delete(roomId);
      roomRejoinDebounce.delete(roomId);
    }
  }, GRACE_PERIOD_MS);

  graceTimeouts.set(roomId, timeout);

  // Notify surviving partner to pause and await auto-reconnect
  for (const partner of peers) {
    safeSend(partner, {
      type: 'PEER_CONNECTION_INTERRUPTED',
      code: 'PEER_CONNECTION_INTERRUPTED',
      roomId,
      message: 'Remote peer connection interrupted. Awaiting auto-reconnect grace period (90s)...',
    });
  }
}

// ─────────────────────────────────────────────
//  Message Router
// ─────────────────────────────────────────────
function handleMessage(ws, raw) {
  let msg;
  try {
    msg = JSON.parse(raw);
  } catch {
    // Malformed payload – drop silently, do NOT crash
    return;
  }

  const { type, roomId } = msg;

  switch (type) {
    // ── CREATE_ROOM ────────────────────────────────────────
    case 'CREATE_ROOM': {
      if (!roomId) return;

      // Clean up previous room if this socket already belonged to one
      if (ws._zer0passRoomId) {
        cleanupPeer(ws, true);
      }

      // If a stale room with the same ID exists (e.g. refresh race),
      // clean it up first so memory is never leaked.
      if (rooms.has(roomId)) {
        if (graceTimeouts.has(roomId)) {
          clearTimeout(graceTimeouts.get(roomId));
          graceTimeouts.delete(roomId);
        }
        const stale = rooms.get(roomId);
        for (const peer of stale) {
          if (peer !== ws) {
            safeSend(peer, {
              type: 'ERROR',
              code: 'PEER_DISCONNECTED',
              message: 'Remote peer terminated the connection.',
            });
            peer._zer0passRoomId = null;
          }
        }
        rooms.delete(roomId);
      }

      const peers = new Set();
      peers.add(ws);
      rooms.set(roomId, peers);
      ws._zer0passRoomId = roomId;
      ws._zer0passRole = 'TRANSMITTER';
      // No broadcast; client already knows its own token
      break;
    }

    // ── JOIN_ROOM ──────────────────────────────────────────
    case 'JOIN_ROOM': {
      if (!roomId) return;
      const ip = ws._remoteAddress || '127.0.0.1';

      if (isRateLimited(ip)) {
        safeSend(ws, {
          type: 'ERROR',
          code: 'RATE_LIMITED',
          message: 'Too many failed attempts. Wait 60s.',
        });
        return;
      }

      if (!rooms.has(roomId)) {
        recordFailedAttempt(ip);
        safeSend(ws, {
          type: 'ERROR',
          code: 'ROOM_NOT_FOUND',
          message: 'Target room token does not exist.',
        });
        return;
      }

      const peers = rooms.get(roomId);

      if (peers.size >= 2) {
        recordFailedAttempt(ip);
        safeSend(ws, {
          type: 'ERROR',
          code: 'ROOM_FULL',
          message: 'Room has reached maximum capacity (2 peers).',
        });
        return;
      }

      // Valid join – admit second peer
      peers.add(ws);
      ws._zer0passRoomId = roomId;
      ws._zer0passRole = 'RECEIVER';

      // Notify BOTH peers to begin WebRTC handshake
      for (const peer of peers) {
        safeSend(peer, { type: 'PEER_JOINED', roomId });
      }
      break;
    }

    // ── REJOIN_ROOM (Zero-Touch Auto-Reconnect) ─────────────
    case 'REJOIN_ROOM': {
      if (!roomId) return;
      const ip = ws._remoteAddress || '127.0.0.1';

      if (isRateLimited(ip)) {
        safeSend(ws, {
          type: 'ERROR',
          code: 'RATE_LIMITED',
          message: 'Too many failed attempts. Wait 60s.',
        });
        return;
      }

      const peers = rooms.get(roomId);
      if (!peers) {
        safeSend(ws, {
          type: 'ERROR',
          code: 'ROOM_NOT_FOUND',
          message: 'Target room token has expired or does not exist.',
        });
        return;
      }

      // Cancel grace period countdown
      if (graceTimeouts.has(roomId)) {
        clearTimeout(graceTimeouts.get(roomId));
        graceTimeouts.delete(roomId);
      }

      // Evict dead or closing sockets
      for (const p of peers) {
        if (p !== ws && p.readyState !== 1) { // 1 = OPEN
          peers.delete(p);
          p._zer0passRoomId = null;
        }
      }

      // If room still has 2 peers and ws is not one of them, evict the stale socket matching role or oldest
      if (peers.size >= 2 && !peers.has(ws)) {
        let evicted = false;
        if (msg.role) {
          for (const p of peers) {
            if (p._zer0passRole === msg.role) {
              peers.delete(p);
              p._zer0passRoomId = null;
              try { p.close(); } catch {}
              evicted = true;
              break;
            }
          }
        }
        if (!evicted) {
          const iter = peers.values();
          const first = iter.next().value;
          if (first) {
            peers.delete(first);
            first._zer0passRoomId = null;
            try { first.close(); } catch {}
          }
        }
      }

      peers.add(ws);
      ws._zer0passRoomId = roomId;
      if (msg.role) {
        ws._zer0passRole = msg.role;
      }

      safeSend(ws, { type: 'REJOIN_SUCCESS', roomId });

      // Notify BOTH peers that link is restored so WebRTC renegotiation begins (debounced to avoid ping-pong storms)
      if (peers.size >= 2) {
        const now = Date.now();
        const lastRejoin = roomRejoinDebounce.get(roomId) || 0;
        if (now - lastRejoin > 1000) {
          roomRejoinDebounce.set(roomId, now);
          for (const peer of peers) {
            safeSend(peer, { type: 'PEER_REJOINED', roomId, initiatorRole: 'host' });
          }
        }
      }
      break;
    }

    // ── PING / PONG (Application-Level Heartbeat) ──────────
    case 'PING': {
      safeSend(ws, { type: 'PONG', timestamp: Date.now() });
      break;
    }

    // ── SDP_OFFER / SDP_ANSWER / ICE_CANDIDATE (pure relay) ──
    case 'SDP_OFFER':
    case 'SDP_ANSWER':
    case 'ICE_CANDIDATE': {
      if (!roomId) return;
      relayToPartner(ws, roomId, msg);
      break;
    }

    // ── LEAVE_ROOM ─────────────────────────────────────────
    case 'LEAVE_ROOM': {
      if (!ws._zer0passRoomId && roomId) {
        ws._zer0passRoomId = roomId;
      }
      cleanupPeer(ws, true); // true = deliberate exit
      break;
    }

    // ── Unknown message type – drop silently ──────────────
    default:
      break;
  }
}

// ─────────────────────────────────────────────
//  WebSocket Server
// ─────────────────────────────────────────────
const wss = new WebSocketServer({ port: PORT, host: HOST });

wss.on('connection', (ws, req) => {
  // Per-connection heartbeat & IP tracking
  ws._zer0passRoomId = null; // set when peer joins/creates a room
  ws._remoteAddress = (req && req.socket && req.socket.remoteAddress) || '127.0.0.1';
  ws._isAlive = true;

  ws.on('pong', () => {
    ws._isAlive = true;
  });

  ws.on('message', (data) => {
    handleMessage(ws, data.toString());
  });

  ws.on('close', () => {
    cleanupPeer(ws);
  });

  ws.on('error', () => {
    // Surface connection errors gracefully; cleanup fires via 'close'
    cleanupPeer(ws);
  });
});

// ─────────────────────────────────────────────
//  Heartbeat – ping all clients every 30 s
//  Terminates zombie connections that never respond
// ─────────────────────────────────────────────
const heartbeat = setInterval(() => {
  wss.clients.forEach((ws) => {
    if (ws._isAlive === false) {
      cleanupPeer(ws);
      ws.terminate();
      return;
    }
    ws._isAlive = false;
    ws.ping();
  });

  // Prune expired rate limit entries to prevent memory leaks (Zero-Log RAM hygiene)
  const now = Date.now();
  for (const [ip, attempts] of rateLimits.entries()) {
    const recent = attempts.filter((ts) => now - ts < RATE_LIMIT_WINDOW_MS);
    if (recent.length === 0) {
      rateLimits.delete(ip);
    } else {
      rateLimits.set(ip, recent);
    }
  }
}, HEARTBEAT_INTERVAL_MS);

wss.on('close', () => {
  clearInterval(heartbeat);
});

// ─────────────────────────────────────────────
//  Zero-Log Boot Message (single static line only)
// ─────────────────────────────────────────────
console.log(
  `[ZER0PASS_SIGNALING] Tactical Relay Online on ws://${HOST}:${PORT} (Zero-Log Mode)`
);
