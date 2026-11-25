/**
 * ZER0PASS // WEBRTC SIGNALING SERVER
 * Architecture : WebSocket (ws) – Pure Relay, Zero-Log, Ephemeral
 * Transport    : ws://0.0.0.0:8888 (configurable via HOST / PORT env)
 * Max peers    : 8 per room (Multi-Peer Mesh)
 *
 * Signaling contract:
 *   IN  -> CREATE_ROOM, JOIN_ROOM, REJOIN_ROOM, SDP_OFFER, SDP_ANSWER, ICE_CANDIDATE, SIGNAL_FILE_CONTROL, SIGNAL_CHAT_RELAY
 *   OUT <- PEER_LIST, PEER_JOINED, PEER_REJOINED, SDP_OFFER, SDP_ANSWER, ICE_CANDIDATE, PEER_DISCONNECTED, ERROR
 */

'use strict';

const { WebSocketServer, WebSocket } = require('ws');
const os = require('os');

// ─────────────────────────────────────────────
//  CSWSH Origin Guard (Cross-Site WebSocket Hijacking Prevention)
//  Reads ALLOWED_ORIGINS env var (comma-separated); always allows localhost/127.0.0.1
// ─────────────────────────────────────────────
function parseAllowedOrigins(envValue) {
  return new Set(
    (envValue || '')
      .split(',')
      .map((o) => o.trim().toLowerCase())
      .filter(Boolean)
  );
}

function isOriginAllowed(origin, allowedOriginsSet = parseAllowedOrigins(process.env.ALLOWED_ORIGINS)) {
  if (!origin) return true; // CLI tools / no-browser clients have no Origin header
  const lc = origin.toLowerCase();
  // Always permit localhost / loopback and RFC1918 LAN development contexts
  if (
    lc.startsWith('http://localhost') ||
    lc.startsWith('https://localhost') ||
    lc.startsWith('http://127.0.0.1') ||
    lc.startsWith('https://127.0.0.1') ||
    lc.startsWith('http://0.0.0.0') ||
    /^https?:\/\/192\.168\.\d+\.\d+/.test(lc) ||
    /^https?:\/\/10\.\d+\.\d+\.\d+/.test(lc) ||
    /^https?:\/\/172\.(1[6-9]|2\d|3[01])\.\d+\.\d+/.test(lc)
  ) {
    return true;
  }
  // If no explicit allow-list configured, permit all public origins too
  if (allowedOriginsSet.size === 0) return true;
  return allowedOriginsSet.has(lc);
}

// ─────────────────────────────────────────────
//  Smart LAN IP Detector (Anti-Virtual Adapter Filter)
// ─────────────────────────────────────────────
function getLanIpCandidates() {
  const interfaces = os.networkInterfaces();
  const priority1 = []; // Wi-Fi / WLAN
  const priority2 = []; // Ethernet / LAN
  const priority3 = []; // Other physical interfaces

  const virtualRegex = /vethernet|wsl|virtualbox|vmware|vbox|docker|hyper-v|loopback|pseudo|vpn|tailscale|zerotier|hamachi|bluetooth/i;
  const wifiRegex = /wi-fi|wlan|wireless/i;
  const ethRegex = /ethernet|eth|en0|lan/i;

  for (const [name, addrs] of Object.entries(interfaces)) {
    if (!addrs || virtualRegex.test(name)) continue;

    for (const addr of addrs) {
      const isIpv4 = addr.family === 'IPv4' || addr.family === 4;
      if (!isIpv4 || addr.internal) continue;

      const ip = addr.address;
      // Filter out APIPA, VirtualBox defaults, and loopback
      if (ip.startsWith('169.254.') || ip.startsWith('192.168.56.') || ip.startsWith('127.')) {
        continue;
      }

      if (wifiRegex.test(name)) {
        priority1.push(ip);
      } else if (ethRegex.test(name)) {
        priority2.push(ip);
      } else {
        priority3.push(ip);
      }
    }
  }

  const allLanIps = Array.from(new Set([...priority1, ...priority2, ...priority3]));
  const primaryLanIp = allLanIps[0] || '127.0.0.1';

  return { primaryLanIp, allLanIps };
}

// ─────────────────────────────────────────────
//  Ephemeral Memory State (RAM only – never persisted)
//  rooms: Map<roomId: string, Set<WebSocket>>
//  graceTimeouts: Map<roomId: string, NodeJS.Timeout>
// ─────────────────────────────────────────────
const rooms = new Map();
const graceTimeouts = new Map();
const roomRejoinDebounce = new Map();
const GRACE_PERIOD_MS = 90_000; // 90 seconds reconnect window
const MAX_ROOM_PEERS = 8; // Multi-peer room limit (Node Radar mesh capacity)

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
//  Helper: broadcast list of connected peers in room (Node Radar presence)
// ─────────────────────────────────────────────
function broadcastPeerList(roomId) {
  const peers = rooms.get(roomId);
  if (!peers) return;

  const peerList = [];
  for (const peer of peers) {
    if (peer.readyState === WebSocket.OPEN && peer._zer0passPeerId) {
      peerList.push({
        peerId: peer._zer0passPeerId,
        deviceName: peer._zer0passDeviceName || 'Device',
        deviceType: peer._zer0passDeviceType || 'desktop',
        role: peer._zer0passRole || 'PEER',
        isHost: peer._zer0passRole === 'TRANSMITTER',
      });
    }
  }

  const payload = {
    type: 'PEER_LIST',
    roomId,
    peers: peerList,
    total: peerList.length,
  };

  for (const peer of peers) {
    if (peer.readyState === WebSocket.OPEN) {
      safeSend(peer, payload);
    }
  }
}

// ─────────────────────────────────────────────
//  Helper: relay payload to specific target or broadcast to room
// ─────────────────────────────────────────────
function relaySignalingMessage(ws, roomId, payload) {
  const peers = rooms.get(roomId);
  if (!peers) return;

  // Strict Room Ownership: Sender must be a registered member of this exact room
  if (!roomId || ws._zer0passRoomId !== roomId || !peers.has(ws)) {
    return;
  }

  const targetPeerId = payload.targetPeerId;
  const outMsg = {
    ...payload,
    fromPeerId: payload.fromPeerId || ws._zer0passPeerId,
  };

  if (targetPeerId && targetPeerId !== 'ALL') {
    // Targeted dispatch to single peer in the same room
    for (const peer of peers) {
      if (
        peer !== ws &&
        peer._zer0passPeerId === targetPeerId &&
        peer.readyState === WebSocket.OPEN &&
        peer._zer0passRoomId === ws._zer0passRoomId
      ) {
        safeSend(peer, outMsg);
        break;
      }
    }
  } else {
    // Room-wide broadcast to all other active peers in the same room
    for (const peer of peers) {
      if (
        peer !== ws &&
        peer.readyState === WebSocket.OPEN &&
        peer._zer0passRoomId === ws._zer0passRoomId
      ) {
        safeSend(peer, outMsg);
      }
    }
  }
}

// ─────────────────────────────────────────────
//  Anti-Flood Signaling Rate Limiter (Per-Socket Pure RAM)
// ─────────────────────────────────────────────
const socketMsgCounters = new Map();
const MAX_MSG_BURST = 350; // High burst tolerance for 50+ file bundles
const MSG_BURST_WINDOW_MS = 2000;

// ─────────────────────────────────────────────
//  Cleanup: remove a peer from its room
//  isDeliberate: true on LEAVE_ROOM (immediate purge), false on unexpected drop (90s grace)
// ─────────────────────────────────────────────
function cleanupPeer(ws, isDeliberate = false) {
  socketMsgCounters.delete(ws);
  const roomId = ws._zer0passRoomId;
  const departingPeerId = ws._zer0passPeerId;
  const departingRole = ws._zer0passRole;
  if (!roomId) return;

  const peers = rooms.get(roomId);
  if (!peers) {
    ws._zer0passRoomId = null;
    return;
  }

  peers.delete(ws);
  ws._zer0passRoomId = null;

  // ── 15-Second Empty Room Grace Period (Anti-Refresh Wipe) ──
  if (peers.size === 0) {
    if (graceTimeouts.has(roomId)) {
      clearTimeout(graceTimeouts.get(roomId));
      graceTimeouts.delete(roomId);
    }
    // Arm 15-second grace countdown before purging empty room from RAM
    const timer = setTimeout(() => {
      const currentPeers = rooms.get(roomId);
      if (!currentPeers || currentPeers.size === 0) {
        rooms.delete(roomId);
        roomRejoinDebounce.delete(roomId);
        graceTimeouts.delete(roomId);
      }
    }, 15000);
    graceTimeouts.set(roomId, timer);
    return;
  }

  // ── Host Migration: If departing client was TRANSMITTER (Host), elect oldest remaining peer ──
  let newHostPeerId = null;
  if (departingRole === 'TRANSMITTER') {
    const newHost = peers.values().next().value;
    if (newHost) {
      newHost._zer0passRole = 'TRANSMITTER';
      newHostPeerId = newHost._zer0passPeerId;
    }
  }

  for (const partner of peers) {
    safeSend(partner, {
      type: 'PEER_DISCONNECTED',
      code: 'PEER_DISCONNECTED',
      peerId: departingPeerId,
      reason: isDeliberate ? 'LEFT' : 'DROPPED',
      newHostPeerId,
      message: isDeliberate ? 'Remote peer left the room.' : 'Remote peer disconnected unexpectedly.',
    });
  }
  broadcastPeerList(roomId);
}

// ─────────────────────────────────────────────
//  Message Router
// ─────────────────────────────────────────────
function handleMessage(ws, raw) {
  // Prevent RAM exhaustion: reject payloads larger than 256 KB
  if (typeof raw === 'string' && raw.length > 256 * 1024) {
    return;
  }

  let msg;
  try {
    msg = JSON.parse(raw);
  } catch {
    // Malformed payload – drop silently, do NOT crash
    return;
  }

  // Reject JSON primitives, arrays, and null (prevents TypeError on destructuring)
  if (!msg || typeof msg !== 'object' || Array.isArray(msg)) {
    return;
  }

  const { type, roomId } = msg;

  // Safe flood protection: whitelist critical WebRTC and file synchronization packets
  const isCriticalPacket =
    type === 'FILE_COMPLETE_ACK' ||
    type === 'FILE_SUCCESS_ACK' ||
    type === 'FILE_RESUME_QUERY' ||
    type === 'FILE_RESUME_REQUEST' ||
    type === 'FILE_OFFSET_ACK' ||
    type === 'SDP_OFFER' ||
    type === 'SDP_ANSWER' ||
    type === 'ICE_CANDIDATE' ||
    type === 'RENEGOTIATE_OFFER' ||
    type === 'RENEGOTIATE_ANSWER' ||
    type === 'SIGNAL_FILE_CONTROL';

  if (!isCriticalPacket) {
    const now = Date.now();
    let counter = socketMsgCounters.get(ws);
    if (!counter || now > counter.resetAt) {
      counter = { count: 1, resetAt: now + MSG_BURST_WINDOW_MS };
      socketMsgCounters.set(ws, counter);
    } else {
      counter.count++;
      if (counter.count > MAX_MSG_BURST) {
        // Drop non-critical flood packets to protect server stability
        return;
      }
    }
  }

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
      ws._zer0passPeerId = msg.peerId || ('node-' + Math.random().toString(36).slice(2, 9));
      ws._zer0passDeviceName = msg.deviceName || 'Host Node';
      ws._zer0passDeviceType = msg.deviceType || 'desktop';
      ws._zer0passRole = 'TRANSMITTER';

      broadcastPeerList(roomId);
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

      // Cancel empty room grace period countdown if active
      if (graceTimeouts.has(roomId)) {
        clearTimeout(graceTimeouts.get(roomId));
        graceTimeouts.delete(roomId);
      }

      const peers = rooms.get(roomId);

      // Guard: Cannot join room that you are already part of (Anti-Self Join)
      if (peers.has(ws)) {
        safeSend(ws, {
          type: 'ERROR',
          code: 'ALREADY_IN_ROOM',
          message: 'You are already in this room as host.',
        });
        return;
      }

      if (peers.size >= MAX_ROOM_PEERS) {
        recordFailedAttempt(ip);
        safeSend(ws, {
          type: 'ERROR',
          code: 'ROOM_FULL',
          message: `Room has reached maximum capacity (${MAX_ROOM_PEERS} peers).`,
        });
        return;
      }

      // Valid join – admit peer
      ws._zer0passRoomId = roomId;
      ws._zer0passPeerId = msg.peerId || ('node-' + Math.random().toString(36).slice(2, 9));
      ws._zer0passDeviceName = msg.deviceName || 'Peer Node';
      ws._zer0passDeviceType = msg.deviceType || 'mobile';
      ws._zer0passRole = 'RECEIVER';
      peers.add(ws);

      // Broadcast updated peer list to all members in room
      broadcastPeerList(roomId);

      // Notify peers to begin WebRTC handshake (with backward compatibility)
      for (const peer of peers) {
        safeSend(peer, {
          type: 'PEER_JOINED',
          roomId,
          peerId: ws._zer0passPeerId,
          deviceName: ws._zer0passDeviceName,
          deviceType: ws._zer0passDeviceType,
        });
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

      if (peers.size >= MAX_ROOM_PEERS && !peers.has(ws)) {
        safeSend(ws, {
          type: 'ERROR',
          code: 'ROOM_FULL',
          message: `Room has reached maximum capacity (${MAX_ROOM_PEERS} peers).`,
        });
        return;
      }

      peers.add(ws);
      ws._zer0passRoomId = roomId;
      if (msg.peerId) ws._zer0passPeerId = msg.peerId;
      if (msg.deviceName) ws._zer0passDeviceName = msg.deviceName;
      if (msg.deviceType) ws._zer0passDeviceType = msg.deviceType;
      if (msg.role) ws._zer0passRole = msg.role;

      safeSend(ws, { type: 'REJOIN_SUCCESS', roomId });
      broadcastPeerList(roomId);

      // Notify peers that link is restored
      if (peers.size >= 2) {
        const now = Date.now();
        const lastRejoin = roomRejoinDebounce.get(roomId) || 0;
        if (now - lastRejoin > 1000) {
          roomRejoinDebounce.set(roomId, now);
          for (const peer of peers) {
            safeSend(peer, {
              type: 'PEER_REJOINED',
              roomId,
              peerId: ws._zer0passPeerId,
              deviceName: ws._zer0passDeviceName,
              deviceType: ws._zer0passDeviceType,
            });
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

    // ── RENAME_PEER (Real-Time Device Alias Synchronization) ─
    case 'RENAME_PEER': {
      if (!roomId) return;
      const cleanName = typeof msg.deviceName === 'string' ? msg.deviceName.trim().slice(0, 40) : '';
      if (!cleanName) return;

      ws._zer0passDeviceName = cleanName;
      if (msg.peerId) ws._zer0passPeerId = msg.peerId;

      broadcastPeerList(roomId);
      break;
    }

    // ── SDP_OFFER / SDP_ANSWER / ICE_CANDIDATE / RENEGOTIATION / CHAT_RELAY (pure relay with targeted routing) ──
    case 'SDP_OFFER':
    case 'SDP_ANSWER':
    case 'ICE_CANDIDATE':
    case 'RENEGOTIATE_OFFER':
    case 'RENEGOTIATE_ANSWER':
    case 'SIGNAL_CHAT_RELAY':
    case 'SIGNAL_FILE_CONTROL': {
      if (!roomId) return;
      relaySignalingMessage(ws, roomId, msg);
      break;
    }

    // ── LEAVE_ROOM ─────────────────────────────────────────
    case 'LEAVE_ROOM': {
      if (!ws._zer0passRoomId && roomId) {
        ws._zer0passRoomId = roomId;
      }
      if (msg.peerId && !ws._zer0passPeerId) {
        ws._zer0passPeerId = msg.peerId;
      }
      cleanupPeer(ws, true); // true = deliberate exit
      break;
    }

    // ── GET_SERVER_INFO (Explicit client request for LAN IP candidates) ──
    case 'GET_SERVER_INFO': {
      try {
        const { primaryLanIp, allLanIps } = getLanIpCandidates();
        safeSend(ws, {
          type: 'SERVER_INFO',
          lanIp: primaryLanIp,
          lanIps: allLanIps,
          port: PORT,
        });
      } catch {
        // ignore
      }
      break;
    }

    // ── Unknown message type – drop silently ──────────────
    default:
      break;
  }
}

// ─────────────────────────────────────────────
//  WebSocket Server Factory & Lifecycle
//  maxPayload: 256 KB (matches handleMessage guard; prevents heap exhaustion)
//  verifyClient: CSWSH origin guard — rejects cross-origin browser connections
// ─────────────────────────────────────────────
function createSignalingServer(options = {}) {
  const port = options.port !== undefined ? options.port : PORT;
  const host = options.host || HOST;
  const allowedOriginsSet = options.allowedOrigins
    ? parseAllowedOrigins(options.allowedOrigins)
    : parseAllowedOrigins(process.env.ALLOWED_ORIGINS);

  const server = new WebSocketServer({
    port,
    host,
    maxPayload: 256 * 1024,
    verifyClient: ({ req }, done) => {
      const origin = req.headers['origin'] || '';
      if (isOriginAllowed(origin, allowedOriginsSet)) {
        done(true);
      } else {
        done(false, 403, 'Forbidden: Origin not allowed');
      }
    },
  });

  server.on('error', (err) => {
    if (err.code === 'EADDRINUSE') {
      console.error(
        `\n[ZER0PASS_ERROR] Port ${port} sedang digunakan oleh proses lain (EADDRINUSE).\n`
      );
    } else {
      console.error('[ZER0PASS_ERROR] WebSocketServer error:', err);
    }
    if (require.main === module) {
      process.exit(1);
    }
  });

  server.on('connection', (ws, req) => {
    // Per-connection heartbeat & IP tracking (supports X-Forwarded-For from reverse proxy)
    ws._zer0passRoomId = null;
    const forwarded = (req && req.headers && req.headers['x-forwarded-for']) || '';
    ws._remoteAddress =
      forwarded.split(',')[0].trim() || (req && req.socket && req.socket.remoteAddress) || '127.0.0.1';
    ws._isAlive = true;

    ws.on('pong', () => {
      ws._isAlive = true;
    });

    try {
      const { primaryLanIp, allLanIps } = getLanIpCandidates();
      safeSend(ws, {
        type: 'SERVER_INFO',
        lanIp: primaryLanIp,
        lanIps: allLanIps,
        port,
      });
    } catch {
      // ignore
    }

    ws.on('message', (data) => {
      handleMessage(ws, data.toString());
    });

    ws.on('close', () => {
      cleanupPeer(ws);
    });

    ws.on('error', () => {
      cleanupPeer(ws);
    });
  });

  const hb = setInterval(() => {
    server.clients.forEach((ws) => {
      if (ws._isAlive === false) {
        cleanupPeer(ws);
        ws.terminate();
        return;
      }
      ws._isAlive = false;
      ws.ping();
    });

    // Prune expired rate limit entries (Zero-Log RAM hygiene)
    const now = Date.now();
    for (const [ip, attempts] of rateLimits.entries()) {
      const recent = attempts.filter((ts) => now - ts < RATE_LIMIT_WINDOW_MS);
      if (recent.length === 0) {
        rateLimits.delete(ip);
      } else {
        rateLimits.set(ip, recent);
      }
    }

    // Prune expired per-socket burst counters
    for (const [ws, counter] of socketMsgCounters.entries()) {
      if (ws.readyState === WebSocket.CLOSED || ws.readyState === WebSocket.CLOSING) {
        socketMsgCounters.delete(ws);
      } else if (now > counter.resetAt + MSG_BURST_WINDOW_MS * 2) {
        socketMsgCounters.delete(ws);
      }
    }
  }, HEARTBEAT_INTERVAL_MS);

  if (typeof hb.unref === 'function') {
    hb.unref();
  }

  server.on('close', () => {
    clearInterval(hb);
    for (const timer of graceTimeouts.values()) {
      clearTimeout(timer);
    }
    graceTimeouts.clear();
  });

  return server;
}

if (require.main === module) {
  const wss = createSignalingServer();

  function gracefulShutdown(signal) {
    console.log(`[ZER0PASS_SIGNALING] ${signal} received. Initiating graceful shutdown...`);
    wss.close(() => {
      console.log('[ZER0PASS_SIGNALING] All connections closed. Process exiting.');
      process.exit(0);
    });
    setTimeout(() => process.exit(0), 5000).unref();
  }

  process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
  process.on('SIGINT', () => gracefulShutdown('SIGINT'));

  console.log(
    `[ZER0PASS_SIGNALING] Tactical Relay Online on ws://${HOST}:${PORT} (Zero-Log Mode)`
  );
}

module.exports = {
  createSignalingServer,
  parseAllowedOrigins,
  isOriginAllowed,
  isRateLimited,
  recordFailedAttempt,
  handleMessage,
  cleanupPeer,
  getLanIpCandidates,
  rooms,
  rateLimits,
  socketMsgCounters,
  graceTimeouts,
};
