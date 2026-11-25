/**
 * ZER0PASS // PROTOCOL, BINARY FRAMING & VALIDATION HELPERS
 *
 * Pure TypeScript helpers shared between App.tsx and automated unit tests.
 */

export const ROOM_TOKEN_REGEX = /^ZP-\d{4}$/

const textDecoder = new TextDecoder()

/**
 * Normalizes a 4-digit PIN or "ZP-XXXX" string into uppercase "ZP-XXXX" form.
 */
export function normalizeRoomToken(raw: string): string {
  const trimmed = raw.trim().toUpperCase()
  if (/^\d{4}$/.test(trimmed)) {
    return `ZP-${trimmed}`
  }
  return trimmed
}

/**
 * Checks whether a normalized or raw token matches the canonical ZP-XXXX format.
 */
export function isValidRoomToken(raw: string): boolean {
  return ROOM_TOKEN_REGEX.test(normalizeRoomToken(raw))
}

/**
 * Encodes a binary chunk with its transferId length prefix for DataChannel multiplexing.
 */
export function encodeMultiplexedChunkPrecomputed(idBytes: Uint8Array, payload: Uint8Array): Uint8Array {
  const totalLen = 1 + idBytes.length + payload.length
  const packet = new Uint8Array(totalLen)
  packet[0] = idBytes.length
  packet.set(idBytes, 1)
  packet.set(payload, 1 + idBytes.length)
  return packet
}

/**
 * Decodes a multiplexed binary chunk received over RTCDataChannel.
 * Returns null when the frame is truncated or malformed.
 */
export function decodeMultiplexedChunk(buffer: ArrayBuffer): { transferId: string; payload: Uint8Array } | null {
  if (buffer.byteLength < 2) return null
  const view = new Uint8Array(buffer)
  const idLen = view[0]
  if (idLen === 0 || buffer.byteLength < 1 + idLen) return null
  const idBytes = view.subarray(1, 1 + idLen)
  const transferId = textDecoder.decode(idBytes)
  const payload = view.subarray(1 + idLen)
  return { transferId, payload }
}

/**
 * Safely computes percentage progress [0..100] and prevents NaN on 0-byte files.
 */
export function calculateTransferProgress(transferredBytes: number, totalBytes: number, maxCap = 100): number {
  if (totalBytes <= 0) {
    return maxCap
  }
  const pct = Math.round((transferredBytes / totalBytes) * 100)
  return Math.max(0, Math.min(maxCap, pct))
}

/**
 * Formats a byte count into human-readable B / KB / MB units.
 */
export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`
}
