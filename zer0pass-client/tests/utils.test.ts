import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import {
  createCrc32State,
  updateCrc32,
  finalizeCrc32,
  isPotentiallyDangerousFile,
} from '../src/utils/integrity'
import {
  sanitizeZipPath,
  getDosDateTime,
  createUncompressedFolderBundle,
} from '../src/utils/folderArchive'
import {
  normalizeRoomToken,
  isValidRoomToken,
  encodeMultiplexedChunkPrecomputed,
  decodeMultiplexedChunk,
  calculateTransferProgress,
  formatBytes,
} from '../src/utils/protocol'

describe('Zer0Pass Client Utils — Integrity & CRC32', () => {
  test('CRC32 of empty buffer is 00000000', () => {
    const state = createCrc32State()
    const hash = finalizeCrc32(state)
    assert.equal(hash, '00000000')
  })

  test('CRC32 matches standard IEEE 802.3 vector for "123456789"', () => {
    const input = new TextEncoder().encode('123456789')
    const state = updateCrc32(createCrc32State(), input)
    assert.equal(finalizeCrc32(state), 'CBF43926')
  })

  test('Incremental chunked CRC32 matches single-pass hash', () => {
    const part1 = new TextEncoder().encode('1234')
    const part2 = new TextEncoder().encode('56789')
    let state = createCrc32State()
    state = updateCrc32(state, part1)
    state = updateCrc32(state, part2)
    assert.equal(finalizeCrc32(state), 'CBF43926')
  })

  test('Dangerous executable extensions are flagged and safe extensions allowed', () => {
    for (const file of ['payload.exe', 'SCRIPT.BAT', 'setup.msi', 'dropper.apk', 'run.ps1', 'init.sh']) {
      assert.equal(isPotentiallyDangerousFile(file), true, `${file} must be flagged`)
    }
    for (const file of ['photo.jpg', 'report.pdf', 'notes.txt', 'archive.zip', '', 'noext', 'trailingdot.']) {
      assert.equal(isPotentiallyDangerousFile(file), false, `${file} must be allowed`)
    }
  })
})

describe('Zer0Pass Client Utils — Protocol, Framing & Validation', () => {
  test('Room token normalization and validation', () => {
    assert.equal(normalizeRoomToken('1234'), 'ZP-1234')
    assert.equal(normalizeRoomToken('  zp-9876 '), 'ZP-9876')
    assert.equal(isValidRoomToken('4321'), true)
    assert.equal(isValidRoomToken('ZP-0001'), true)
    assert.equal(isValidRoomToken('ZP-123'), false)
    assert.equal(isValidRoomToken('ZP-ABCD'), false)
    assert.equal(isValidRoomToken(''), false)
  })

  test('Multiplexed binary chunk round-trip and malformed guard', () => {
    const transferId = 'file-abc-123'
    const idBytes = new TextEncoder().encode(transferId)
    const payload = new Uint8Array([10, 20, 30, 40, 255])

    const encoded = encodeMultiplexedChunkPrecomputed(idBytes, payload)
    const decoded = decodeMultiplexedChunk(encoded.buffer as ArrayBuffer)

    assert.ok(decoded !== null)
    assert.equal(decoded.transferId, transferId)
    assert.deepEqual(Array.from(decoded.payload), [10, 20, 30, 40, 255])

    // Malformed / truncated frames return null
    assert.equal(decodeMultiplexedChunk(new ArrayBuffer(0)), null)
    assert.equal(decodeMultiplexedChunk(new ArrayBuffer(1)), null)
    assert.equal(decodeMultiplexedChunk(new Uint8Array([0, 65]).buffer), null)
    assert.equal(decodeMultiplexedChunk(new Uint8Array([10, 65, 66]).buffer), null)
  })

  test('Progress calculation handles 0-byte files without NaN', () => {
    assert.equal(calculateTransferProgress(0, 0), 100)
    assert.equal(calculateTransferProgress(0, 0, 99), 99)
    assert.equal(calculateTransferProgress(50, 100), 50)
    assert.equal(calculateTransferProgress(150, 100), 100)
  })

  test('formatBytes formats B, KB, and MB accurately', () => {
    assert.equal(formatBytes(0), '0 B')
    assert.equal(formatBytes(512), '512 B')
    assert.equal(formatBytes(1536), '1.5 KB')
    assert.equal(formatBytes(2 * 1024 * 1024), '2.00 MB')
  })
})

describe('Zer0Pass Client Utils — RAW Folder Bundle & ZIP STORE', () => {
  test('sanitizeZipPath strips Android prefixes, backslashes, and illegal characters', () => {
    assert.equal(sanitizeZipPath('primary:DCIM\\Camera\\IMG:01?.jpg'), 'DCIM/Camera/IMG_01_.jpg')
    assert.equal(sanitizeZipPath('/leading///slashes/doc . '), 'leading/slashes/doc')
    assert.equal(sanitizeZipPath(''), 'file')
  })

  test('getDosDateTime never produces 0x0000 and handles pre-1980 timestamps', () => {
    const old = getDosDateTime(new Date('1970-01-01T00:00:00Z'))
    assert.notEqual(old.dosTime, 0)
    assert.notEqual(old.dosDate, 0)

    const valid = getDosDateTime(new Date('2026-11-25T14:30:00Z'))
    assert.notEqual(valid.dosTime, 0)
    assert.notEqual(valid.dosDate, 0)
  })

  test('createUncompressedFolderBundle produces valid STORE ZIP and deduplicates paths', async () => {
    const f1 = new File([new TextEncoder().encode('hello')], 'photo.txt', { type: 'text/plain', lastModified: 1700000000000 })
    const f2 = new File([new Uint8Array(0)], 'photo.txt', { type: 'text/plain', lastModified: 1700000000000 })

    const bundle = await createUncompressedFolderBundle('Trip Photos', [
      { file: f1, relativePath: 'Trip Photos/photo.txt' },
      { file: f2, relativePath: 'Trip Photos/photo.txt' },
    ])

    assert.equal(bundle.fileCount, 2)
    assert.equal(bundle.folderName, 'Trip Photos')
    assert.equal(bundle.bundleFile.name, 'Zer0Pass_RAW_Bundle.zip')

    const bytes = new Uint8Array(await bundle.bundleFile.arrayBuffer())
    const view = new DataView(bytes.buffer)
    // First local file header signature 0x04034b50
    assert.equal(view.getUint32(0, true), 0x04034b50)
    // Compression method 0 (STORE) at offset 8
    assert.equal(view.getUint16(8, true), 0)
    // End of Central Directory signature 0x06054b50 at tail - 22
    assert.equal(view.getUint32(bytes.length - 22, true), 0x06054b50)
    assert.equal(view.getUint16(bytes.length - 12, true), 2) // 2 entries total
  })
})
