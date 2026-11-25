# Zer0Pass — Signaling Relay (`zer0pass-server`)

> Lightweight, Zero-Log, Ephemeral WebSocket Signaling Relay built with Node.js and `ws`.

For full monorepo documentation, see the [Root README.md](../README.md).

---

## Architecture & Ephemeral State

The signaling server operates purely as an in-memory rendezvous relay:
- **Zero Log:** No file logging, no database, no persistent disk storage.
- **In-Memory Sessions:** Rooms are held in `Map<roomId, Set<WebSocket>>` in Node.js RAM and purged when empty.
- **Multi-Peer Mesh:** Supports up to 8 peers per room (`MAX_ROOM_PEERS = 8`) with strict room ownership verification.
- **Security Hardening:** CSWSH origin guard (`ALLOWED_ORIGINS`), 256 KB `maxPayload` cap, per-IP brute-force rate limiter, per-socket flood limiter with TTL sweep, and `SIGTERM`/`SIGINT` graceful shutdown.
- **Heartbeat & Pruning:** 30-second WebSocket ping intervals to prune dead sockets and expired rate-limit entries.
- **Zero Binary Data Touch:** File chunks flow over DTLS-encrypted peer-to-peer WebRTC DataChannels, never through the signaling server.

---

## Execution & Configuration

### Start Server
```bash
npm install
node server.js
```

### Environment Variables

Copy `.env.example` to `.env` for custom deployment configuration:

| Variable | Default | Description |
| :--- | :--- | :--- |
| `PORT` | `8888` | Port for the WebSocket listener |
| `HOST` | `0.0.0.0` | IP interface to bind |
| `ALLOWED_ORIGINS` | `(empty)` | Comma-separated allowed browser origins (localhost & RFC1918 LAN always permitted) |

### Verification & Tests
```bash
# Syntax check
node --check server.js

# Run security & integration test suite (node --test)
npm test
```
