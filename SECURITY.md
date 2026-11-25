# Security Policy

## Supported Versions

| Version | Supported |
|---------|-----------|
| 2.x     | Yes       |
| 1.x     | No        |

## Threat Model

Zer0Pass is a local-network / LAN file transfer application. Its security model
is based on the following design constraints:

- **Zero cloud storage.** No data is ever written to disk on a server. All
  transferred bytes live exclusively in volatile RAM (browser `ArrayBuffer`) and
  are automatically released when the tab is closed or the session is terminated.
- **End-to-end encryption.** WebRTC DataChannels use DTLS-SRTP. All payloads
  between browser peers are encrypted at the transport layer with ephemeral keys
  that are not visible to the signaling server.
- **Signaling server is a blind relay.** The Node.js signaling server (`zer0pass-server`)
  only routes opaque JSON control messages (SDP, ICE candidates, file-control signals).
  It never sees the file contents, chat text, or decryption keys.
- **CRC32 integrity check.** Every transferred file is verified bit-by-bit by a
  CRC32 checksum computed independently by both sender and receiver.
- **NAT traversal.** Zer0Pass relies on STUN (Google public STUN + Cloudflare STUN)
  for NAT traversal. For symmetric NAT topologies (mobile carrier NAT, some
  corporate networks), a TURN relay may be required. No TURN server is bundled;
  users in such environments must configure their own.

## Known Limitations

1. **HTTP (non-HTTPS) deployments.** When served over plain HTTP on a LAN IP
   (e.g., `http://192.168.x.x`), the browser `Clipboard API` is unavailable.
   Zer0Pass falls back to `document.execCommand('copy')`, which is deprecated
   but functional on modern browsers in non-secure contexts.
2. **STUN-only NAT traversal.** Some mobile carriers and corporate firewalls
   use symmetric NAT that STUN alone cannot traverse. In those environments a
   TURN relay server is required, which is not provided by default.
3. **CRC32 is a checksum, not a cryptographic hash.** CRC32 detects accidental
   data corruption with very high probability. It does not provide collision
   resistance against an adversary who can modify bytes in-transit. DTLS
   provides the cryptographic integrity guarantee; CRC32 provides end-to-end
   application-layer data fidelity verification.

## Responsible Disclosure

If you discover a security vulnerability in Zer0Pass, please report it
privately by opening a GitHub Security Advisory on the repository. Do not file
a public issue for security-sensitive findings.

Please include:
- A clear description of the vulnerability.
- Steps to reproduce or a proof-of-concept.
- The potential impact.
- Any suggested mitigations.

We aim to acknowledge valid reports within 72 hours and issue a fix within 14
days for critical vulnerabilities.
