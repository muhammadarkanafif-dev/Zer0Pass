/**
 * ZER0PASS // ZERO-COMPRESSION RAW FOLDER BUNDLE UTILITY
 *
 * Implements pure TypeScript folder traversal and uncompressed ZIP (STORE method)
 * packaging with zero external npm dependencies.
 *
 * Guarantees:
 * 1. Recursive directory traversal with infinite batching (bypasses browser 100-file-limit).
 * 2. 100% Bit-for-bit RAW storage (Compression Method 0 = STORE).
 * 3. Zero RAM duplication: file blobs are passed as direct Blob parts to constructor.
 * 4. Streaming CRC-32 calculation per entry via integrity.ts.
 * 5. Full compliance with PKWARE APPNOTE.TXT ZIP specification.
 */

import { createCrc32State, updateCrc32 } from './integrity'

export interface FileEntryItem {
  file: File
  relativePath: string
}

export interface FolderBundleResult {
  bundleFile: File
  fileCount: number
  folderName: string
  totalSize: number
}

// ─────────────────────────────────────────────────────────────────────────────
//  1. Recursive Directory Traversal
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Reads all entries from a FileSystemDirectoryReader in batches until exhausted.
 * This completely prevents the classic webkitGetAsEntry 100-file limit bug.
 */
async function readAllEntriesFromReader(
  reader: FileSystemDirectoryReader
): Promise<FileSystemEntry[]> {
  const allEntries: FileSystemEntry[] = []
  let readBatch = await new Promise<FileSystemEntry[]>((resolve, reject) => {
    reader.readEntries(resolve, reject)
  })

  while (readBatch.length > 0) {
    allEntries.push(...readBatch)
    readBatch = await new Promise<FileSystemEntry[]>((resolve, reject) => {
      reader.readEntries(resolve, reject)
    })
  }

  return allEntries
}

/**
 * Recursively scans a FileSystemEntry and extracts all nested files with relative paths.
 */
async function scanEntryRecursive(
  entry: FileSystemEntry,
  currentPath = ''
): Promise<FileEntryItem[]> {
  if (entry.isFile) {
    const fileEntry = entry as FileSystemFileEntry
    const file = await new Promise<File>((resolve, reject) => {
      fileEntry.file(resolve, reject)
    })
    const relativePath = currentPath ? `${currentPath}/${file.name}` : file.name
    return [{ file, relativePath }]
  }

  if (entry.isDirectory) {
    const dirEntry = entry as FileSystemDirectoryEntry
    const reader = dirEntry.createReader()
    const childEntries = await readAllEntriesFromReader(reader)
    const nextPath = currentPath ? `${currentPath}/${dirEntry.name}` : dirEntry.name

    const results: FileEntryItem[] = []
    for (const child of childEntries) {
      const nested = await scanEntryRecursive(child, nextPath)
      results.push(...nested)
    }
    return results
  }

  return []
}

/**
 * Extracts all files from a drag-and-drop DataTransferItemList.
 * Detects whether dropped items include folders and preserves relative paths.
 */
export async function extractFilesFromDataTransfer(
  items: DataTransferItemList
): Promise<{
  entries: FileEntryItem[]
  hasDirectory: boolean
  topFolderName?: string
}> {
  const entries: FileEntryItem[] = []
  let hasDirectory = false
  let topFolderName: string | undefined

  for (let i = 0; i < items.length; i++) {
    const item = items[i]
    if (item.kind !== 'file') continue

    const entry = item.webkitGetAsEntry ? item.webkitGetAsEntry() : null
    if (entry) {
      if (entry.isDirectory) {
        hasDirectory = true
        if (!topFolderName) topFolderName = entry.name
      }
      const scanned = await scanEntryRecursive(entry)
      entries.push(...scanned)
    } else {
      const file = item.getAsFile()
      if (file) {
        entries.push({ file, relativePath: file.name })
      }
    }
  }

  return { entries, hasDirectory, topFolderName }
}

/**
 * Extracts files from directory picker `<input type="file" webkitdirectory />`.
 */
export function extractFilesFromDirectoryInput(
  fileList: FileList
): { entries: FileEntryItem[]; folderName: string } {
  const entries: FileEntryItem[] = []
  let folderName = 'Folder'

  for (let i = 0; i < fileList.length; i++) {
    const file = fileList[i]
    const relativePath = (file as unknown as { webkitRelativePath?: string }).webkitRelativePath || file.name
    if (!folderName || folderName === 'Folder') {
      const parts = relativePath.split('/')
      if (parts.length > 1) folderName = parts[0]
    }
    entries.push({ file, relativePath })
  }

  return { entries, folderName }
}

// ─────────────────────────────────────────────────────────────────────────────
//  2. Zero-Compression ZIP STORE Builder (100% RAW)
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Converts JS Date / millisecond timestamp to MS-DOS date and time bitfields.
 */
function getDosDateTime(dateMs: number): { dosTime: number; dosDate: number } {
  const d = new Date(dateMs || Date.now())
  const year = d.getFullYear()
  const dosYear = year < 1980 ? 0 : year - 1980
  const dosDate = ((dosYear & 0x7f) << 9) | (((d.getMonth() + 1) & 0x0f) << 5) | (d.getDate() & 0x1f)
  const dosTime = ((d.getHours() & 0x1f) << 11) | ((d.getMinutes() & 0x3f) << 5) | ((Math.floor(d.getSeconds() / 2)) & 0x1f)
  return { dosTime, dosDate }
}

/**
 * Calculates CRC-32 for an entire File using pure streaming chunks without
 * buffering the entire file into memory at once.
 */
async function computeFileCrc32Streaming(file: File): Promise<number> {
  let crc = createCrc32State()
  const reader = file.stream().getReader()
  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    if (value) {
      crc = updateCrc32(crc, value)
    }
  }
  return (crc ^ 0xffffffff) >>> 0
}

/**
 * Builds a zero-compression standard ZIP archive (.zip) from file entries.
 * Compression method is strictly 0 (STORE).
 *
 * File contents are attached as direct Blob references in the final Blob constructor,
 * ensuring zero redundant heap memory duplication.
 */
export async function createUncompressedFolderBundle(
  folderName: string,
  entries: FileEntryItem[]
): Promise<FolderBundleResult> {
  const sanitizedFolderName = folderName.replace(/[/\\?%*:|"<>]/g, '_').trim() || 'Bundle'
  const encoder = new TextEncoder()

  const blobParts: BlobPart[] = []
  let currentOffset = 0

  interface CentralDirEntry {
    nameBytes: Uint8Array
    crc: number
    size: number
    localHeaderOffset: number
    dosTime: number
    dosDate: number
  }

  const centralDirEntries: CentralDirEntry[] = []

  for (const { file, relativePath } of entries) {
    // Normalize relative path forward slashes
    const cleanPath = relativePath.replace(/\\/g, '/').replace(/^\/+/, '')
    const nameBytes = encoder.encode(cleanPath)

    // Calculate CRC-32 streaming
    const crc = await computeFileCrc32Streaming(file)
    const size = file.size
    const { dosTime, dosDate } = getDosDateTime(file.lastModified)

    const localHeaderOffset = currentOffset

    // ── Local File Header (30 bytes + name length) ─────────────────────────
    // Signature: 0x04034b50
    const localHeader = new Uint8Array(30 + nameBytes.length)
    const view = new DataView(localHeader.buffer)

    view.setUint32(0, 0x04034b50, true) // Signature
    view.setUint16(4, 20, true)         // Version needed to extract: 2.0
    view.setUint16(6, 0x0800, true)     // General purpose bit flag (Bit 11: UTF-8)
    view.setUint16(8, 0, true)          // Compression method: 0 (STORE)
    view.setUint16(10, dosTime, true)   // Last mod file time
    view.setUint16(12, dosDate, true)   // Last mod file date
    view.setUint32(14, crc, true)       // CRC-32
    view.setUint32(18, size, true)      // Compressed size
    view.setUint32(22, size, true)      // Uncompressed size
    view.setUint16(26, nameBytes.length, true) // File name length
    view.setUint16(28, 0, true)         // Extra field length: 0

    localHeader.set(nameBytes, 30)

    blobParts.push(localHeader)
    blobParts.push(file) // Direct File reference without RAM copy

    currentOffset += localHeader.length + size

    centralDirEntries.push({
      nameBytes,
      crc,
      size,
      localHeaderOffset,
      dosTime,
      dosDate,
    })
  }

  const centralDirStartOffset = currentOffset
  let centralDirSize = 0

  // ── Central Directory File Headers ─────────────────────────────────────────
  for (const cd of centralDirEntries) {
    // Signature: 0x02014b50 (46 bytes + name length)
    const cdHeader = new Uint8Array(46 + cd.nameBytes.length)
    const view = new DataView(cdHeader.buffer)

    view.setUint32(0, 0x02014b50, true) // Signature
    view.setUint16(4, 20, true)         // Version made by: 2.0
    view.setUint16(6, 20, true)         // Version needed to extract: 2.0
    view.setUint16(8, 0x0800, true)     // Flags: UTF-8
    view.setUint16(10, 0, true)         // Compression: 0 (STORE)
    view.setUint16(12, cd.dosTime, true)
    view.setUint16(14, cd.dosDate, true)
    view.setUint32(16, cd.crc, true)
    view.setUint32(20, cd.size, true)   // Compressed size
    view.setUint32(24, cd.size, true)   // Uncompressed size
    view.setUint16(28, cd.nameBytes.length, true)
    view.setUint16(30, 0, true)         // Extra field length
    view.setUint16(32, 0, true)         // File comment length
    view.setUint16(34, 0, true)         // Disk number start
    view.setUint16(36, 0, true)         // Internal file attributes
    view.setUint32(38, 0, true)         // External file attributes
    view.setUint32(42, cd.localHeaderOffset, true) // Relative offset of local header

    cdHeader.set(cd.nameBytes, 46)

    blobParts.push(cdHeader)
    currentOffset += cdHeader.length
    centralDirSize += cdHeader.length
  }

  // ── End of Central Directory Record (EOCD, 22 bytes) ───────────────────────
  // Signature: 0x06054b50
  const eocd = new Uint8Array(22)
  const eocdView = new DataView(eocd.buffer)

  eocdView.setUint32(0, 0x06054b50, true)                    // Signature
  eocdView.setUint16(4, 0, true)                             // Disk number
  eocdView.setUint16(6, 0, true)                             // Disk where central directory starts
  eocdView.setUint16(8, centralDirEntries.length, true)      // Total entries on this disk
  eocdView.setUint16(10, centralDirEntries.length, true)     // Total entries
  eocdView.setUint32(12, centralDirSize, true)               // Size of central directory
  eocdView.setUint32(16, centralDirStartOffset, true)        // Offset of central directory
  eocdView.setUint16(20, 0, true)                            // ZIP comment length: 0

  blobParts.push(eocd)

  const zipBlob = new Blob(blobParts, { type: 'application/zip' })
  const bundleFileName = `${sanitizedFolderName}_RAW_Bundle.zip`
  const bundleFile = new File([zipBlob], bundleFileName, {
    type: 'application/zip',
    lastModified: Date.now(),
  })

  return {
    bundleFile,
    fileCount: entries.length,
    folderName: sanitizedFolderName,
    totalSize: bundleFile.size,
  }
}
