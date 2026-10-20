# Zer0Pass — Signaling Relay (`zer0pass-server`)

> Lightweight, Zero-Log, Ephemeral WebSocket Signaling Daemon built with Node.js and `ws`.

For full monorepo documentation, see the [Root README.md](../README.md).

---

## ⚡ Architecture & Ephemeral State

The signaling server operates purely as an in-memory rendezvous relay:
- **Zero Log:** No file logging, no database, no storage.
- **In-Memory Sessions:** Rooms are held in a `Map<roomId, Set<WebSocket>>` in Node.js RAM.
- **Max 2 Peers:** Enforces strict 1-on-1 rooms (`peers.size >= 2 -> ROOM_FULL`).
- **Heartbeat & Pruning:** 30-second heartbeat intervals to prune zombie connections and empty rooms.
- **Zero Binary Data Touch:** The server only relays JSON signaling payloads (`SDP_OFFER`, `SDP_ANSWER`, `ICE_CANDIDATE`). It never encounters file chunks or chat data.

---

## 🚀 Execution & Configuration

### Start Server
```bash
node server.js
```

### Environment Variables

| Variable | Default | Description |
| :--- | :--- | :--- |
| `PORT` | `8888` | Port for the WebSocket listener |
| `HOST` | `0.0.0.0` | IP interface to bind |

### Testing
```bash
# Verify process boot
node -e "require('./server.js')"
```
