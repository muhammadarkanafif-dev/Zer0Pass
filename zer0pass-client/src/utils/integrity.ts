/**
 * ZER0PASS // STREAMING INTEGRITY VERIFIER (CRC32 & THREAT INSPECTION)
 *
 * Implements pure TypeScript incremental CRC-32 (IEEE 802.3 standard).
 * Designed for 100% memory safety, ultra-low CPU footprint, and zero reliance
 * on crypto.subtle (functional on LAN HTTP, secure contexts, and mobile web).
 */

// IEEE 802.3 polynomial: 0xEDB88320
const CRC32_TABLE = new Uint32Array(256)

// Pre-compute lookup table at module initialization
for (let i = 0; i < 256; i++) {
  let c = i
  for (let j = 0; j < 8; j++) {
    c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1)
  }
  CRC32_TABLE[i] = c >>> 0
}

/**
 * Initializes a new CRC-32 calculation state.
 * Returns standard initial XOR mask (0xFFFFFFFF).
 */
export function createCrc32State(): number {
  return 0xffffffff
}

/**
 * Feeds a binary chunk (Uint8Array) into the rolling CRC-32 state.
 * Zero heap allocation, pure bitwise table lookup.
 */
export function updateCrc32(currentCrc: number, chunk: Uint8Array): number {
  let crc = currentCrc
  const len = chunk.length
  for (let i = 0; i < len; i++) {
    const byte = chunk[i]
    crc = (crc >>> 8) ^ CRC32_TABLE[(crc ^ byte) & 0xff]
  }
  return crc
}

/**
 * Finalizes the CRC-32 calculation and returns an 8-character uppercase Hex string.
 * Example output: "A9F4021B"
 */
export function finalizeCrc32(currentCrc: number): string {
  const finalVal = (currentCrc ^ 0xffffffff) >>> 0
  return finalVal.toString(16).toUpperCase().padStart(8, '0')
}

/**
 * Known executable or high-risk script extensions requiring manual user quarantine/consent.
 */
const DANGEROUS_EXTENSIONS = new Set([
  'exe',
  'bat',
  'cmd',
  'msi',
  'scr',
  'ps1',
  'vbs',
  'apk',
  'sh',
  'dmg',
])

/**
 * Detects whether a file carries an executable or potentially hazardous script extension.
 */
export function isPotentiallyDangerousFile(fileName: string): boolean {
  if (!fileName) return false
  const cleanName = fileName.trim().toLowerCase()
  const lastDot = cleanName.lastIndexOf('.')
  if (lastDot === -1 || lastDot === cleanName.length - 1) return false
  const ext = cleanName.slice(lastDot + 1)
  return DANGEROUS_EXTENSIONS.has(ext)
}
