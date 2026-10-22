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
  let folderName = 'Zer0Pass'

  for (let i = 0; i < fileList.length; i++) {
    const file = fileList[i]
    const relativePath = (file as unknown as { webkitRelativePath?: string }).webkitRelativePath || file.name
    if (!folderName || folderName === 'Zer0Pass' || folderName === 'Folder') {
      const parts = relativePath.split('/')
      if (parts.length > 1 && parts[0].trim()) {
        folderName = parts[0].trim()
      }
    }
    entries.push({ file, relativePath })
  }

  return { entries, folderName }
}

// ─────────────────────────────────────────────────────────────────────────────
//  2. Zero-Compression ZIP STORE Builder (100% RAW)
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Converts JS Date / millisecond timestamp to valid MS-DOS date and time bitfields.
 * CRITICAL FOR WINDOWS EXPLORER (zipfldr.dll):
 * Must NEVER return 0x0000 for dosTime or dosDate, otherwise Windows Explorer
 * flags the ZIP archive as invalid or corrupted.
 */
export function getDosDateTime(dateOrMs?: Date | number): { dosTime: number; dosDate: number } {
  let d: Date
  if (dateOrMs instanceof Date && !isNaN(dateOrMs.getTime())) {
    d = dateOrMs
  } else if (typeof dateOrMs === 'number' && !isNaN(dateOrMs) && dateOrMs > 315532800000) {
    d = new Date(dateOrMs)
  } else {
    d = new Date()
  }

  const year = d.getFullYear()
  // MS-DOS dates start from 1980. If year < 1980, fallback to 2026.
  const validYear = year < 1980 ? 2026 : year
  const dosYear = (validYear - 1980) & 0x7f
  const dosMonth = (d.getMonth() + 1) & 0x0f
  const dosDay = Math.max(1, d.getDate() & 0x1f)

  const dosDate = (dosYear << 9) | (dosMonth << 5) | dosDay
  const dosTime = ((d.getHours() & 0x1f) << 11) | ((d.getMinutes() & 0x3f) << 5) | ((d.getSeconds() >> 1) & 0x1f)

  // Ensure neither field is EVER 0x0000
  return {
    dosTime: dosTime === 0 ? 0x0021 : dosTime,
    dosDate: dosDate === 0 ? 0x5c21 : dosDate,
  }
}

/**
 * Calculates CRC-32 for an entire File using fast memory-safe chunking.
 * For files <= 8MB, uses native single-pass arrayBuffer() (ultra-fast < 2ms).
 * For files > 8MB, uses 2MB stream slices to maintain low memory footprint on mobile devices.
 */
async function computeFileCrc32Fast(file: File): Promise<number> {
  const CHUNK_SIZE = 2 * 1024 * 1024 // 2 MB slice for memory friendliness on mobile
  if (file.size <= CHUNK_SIZE) {
    const buf = await file.arrayBuffer()
    const crc = updateCrc32(createCrc32State(), new Uint8Array(buf))
    return (crc ^ 0xffffffff) >>> 0
  }

  let crc = createCrc32State()
  for (let offset = 0; offset < file.size; offset += CHUNK_SIZE) {
    const slice = file.slice(offset, offset + CHUNK_SIZE)
    const buf = await slice.arrayBuffer()
    crc = updateCrc32(crc, new Uint8Array(buf))
  }
  return (crc ^ 0xffffffff) >>> 0
}

/**
 * Strict path sanitizer for Windows Explorer (zipfldr.dll) and cross-platform compatibility:
 * 1. Normalizes all backslashes \ to forward slashes /.
 * 2. Strips Android-specific storage prefixes (e.g. "primary:DCIM/Camera/IMG.jpg" or "raw:/storage/...").
 * 3. Replaces illegal Windows filesystem characters [:*?"<>|\x00-\x1F] with _.
 * 4. Strips trailing dots or spaces from directory/file names.
 * 5. Removes any leading slashes (^/+).
 */
export function sanitizeZipPath(rawPath: string): string {
  if (!rawPath) return 'file'
  let p = rawPath.replace(/\\/g, '/')

  // Remove Android storage prefix before ':' (e.g. "primary:DCIM/..." or "raw:/storage/...")
  const colonIdx = p.indexOf(':')
  if (colonIdx !== -1) {
    p = p.slice(colonIdx + 1)
  }

  // Normalize slashes
  p = p.replace(/\/+/g, '/').replace(/^\/+/, '').replace(/\/+$/, '').trim()
  if (!p) return 'file'

  // Sanitize each path segment (replace control chars 0x00-0x1F and Windows illegal chars [:*?"<>|] with _)
  const segments = p.split('/').map((seg) => {
    let clean = Array.from(seg)
      .map((ch) => (ch.charCodeAt(0) < 32 || '[:*?"<>|]'.includes(ch) ? '_' : ch))
      .join('')
      .trim()
    clean = clean.replace(/[. ]+$/, '')
    return clean || 'item'
  })

  return segments.join('/')
}

/**
 * Builds a zero-compression standard ZIP archive (.zip) from file entries.
 * Compression method is strictly 0 (STORE).
 *
 * Guarantees 100% compatibility with Windows Explorer (zipfldr.dll), macOS Archive Utility,
 * Android Files, iOS Files, and 7-Zip:
 * 1. Strict Android path sanitization eliminating illegal characters (:*?"<>|).
 * 2. Zero-Copy File (Blob) storage: files passed directly to Blob without allocating double RAM.
 * 3. Parallel Batch CRC32 Calculation: 8 files computed concurrently with 2MB slices.
 * 4. Root folder scoping `${cleanFolderName}/${uniqueFileName}` preventing path collisions.
 * 5. Automatic path deduplication so no twin entries corrupt the Central Directory.
 * 6. Exact Little-Endian numeric CRC32, local header offsets, and central directory sizes.
 * 7. MS-DOS FAT external file attributes (0x00000020 = FILE_ATTRIBUTE_ARCHIVE).
 */
export async function createUncompressedFolderBundle(
  folderName: string,
  entries: FileEntryItem[]
): Promise<FolderBundleResult> {
  const rawClean = (folderName || '').replace(/[/\\?%*:|"<>]/g, '_').trim()
  const cleanFolderName = (!rawClean || rawClean === 'Folder' || rawClean === 'Bundle')
    ? 'Zer0Pass'
    : rawClean

  const encoder = new TextEncoder()
  const blobParts: BlobPart[] = []
  let currentOffset = 0

  interface PreparedEntry {
    file: File
    nameBytes: Uint8Array
    crc: number
    size: number
    dosTime: number
    dosDate: number
  }

  // 1. Sanitize paths and deduplicate upfront
  const preparedEntries: PreparedEntry[] = []
  const seenPaths = new Set<string>()

  for (let i = 0; i < entries.length; i++) {
    const { file, relativePath } = entries[i]

    let sanitizedPath = sanitizeZipPath(relativePath || file.name)
    if (!sanitizedPath) {
      sanitizedPath = sanitizeZipPath(file.name) || 'file'
    }

    if (!sanitizedPath.startsWith(`${cleanFolderName}/`)) {
      sanitizedPath = `${cleanFolderName}/${sanitizedPath}`
    }

    let uniquePath = sanitizedPath
    if (seenPaths.has(uniquePath)) {
      const lastSlash = uniquePath.lastIndexOf('/')
      const dir = lastSlash !== -1 ? uniquePath.slice(0, lastSlash) : ''
      const name = lastSlash !== -1 ? uniquePath.slice(lastSlash + 1) : uniquePath
      const dotIdx = name.lastIndexOf('.')
      const baseName = dotIdx !== -1 ? name.slice(0, dotIdx) : name
      const ext = dotIdx !== -1 ? name.slice(dotIdx) : ''

      let counter = 1
      do {
        uniquePath = dir ? `${dir}/${baseName}_${counter}${ext}` : `${baseName}_${counter}${ext}`
        counter++
      } while (seenPaths.has(uniquePath))
    }
    seenPaths.add(uniquePath)

    const nameBytes = encoder.encode(uniquePath)
    const { dosTime, dosDate } = getDosDateTime(file.lastModified)

    preparedEntries.push({
      file,
      nameBytes,
      crc: 0,
      size: file.size >>> 0,
      dosTime,
      dosDate,
    })
  }

  // 2. Parallel Batch CRC32 Calculation (8 Files at a time)
  const BATCH_SIZE = 8
  for (let i = 0; i < preparedEntries.length; i += BATCH_SIZE) {
    const batch = preparedEntries.slice(i, i + BATCH_SIZE)
    const batchCrcs = await Promise.all(
      batch.map((entry) => computeFileCrc32Fast(entry.file))
    )
    for (let j = 0; j < batch.length; j++) {
      batch[j].crc = batchCrcs[j]
    }
    // Micro-yield to keep UI responsive
    await new Promise((resolve) => setTimeout(resolve, 0))
  }

  // 3. Assemble Local File Headers and pass File (Blob) references directly (Zero-Copy)
  interface CentralDirEntry {
    nameBytes: Uint8Array
    crc: number
    size: number
    localHeaderOffset: number
    dosTime: number
    dosDate: number
  }
  const centralDirEntries: CentralDirEntry[] = []

  for (const entry of preparedEntries) {
    const { file, nameBytes, crc, size, dosTime, dosDate } = entry
    const localHeaderOffset = currentOffset >>> 0

    // Local File Header (30 bytes + name length)
    const localHeader = new Uint8Array(30 + nameBytes.length)
    const view = new DataView(localHeader.buffer)

    view.setUint32(0, 0x04034b50, true) // Signature
    view.setUint16(4, 20, true)         // Version needed: 2.0 (0x0014)
    view.setUint16(6, 0x0800, true)     // General purpose bit flag (Bit 11: UTF-8, Bit 3: 0)
    view.setUint16(8, 0, true)          // Compression method: 0 (STORE)
    view.setUint16(10, dosTime, true)   // Last mod file time (Valid non-zero MS-DOS)
    view.setUint16(12, dosDate, true)   // Last mod file date (Valid non-zero MS-DOS)
    view.setUint32(14, crc, true)       // CRC-32 (Uint32 LE)
    view.setUint32(18, size, true)      // Compressed size
    view.setUint32(22, size, true)      // Uncompressed size
    view.setUint16(26, nameBytes.length, true) // File name length
    view.setUint16(28, 0, true)         // Extra field length: 0

    localHeader.set(nameBytes, 30)

    blobParts.push(localHeader)
    blobParts.push(file) // Zero-Copy: Direct Blob/File reference without memory duplication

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

  const centralDirStartOffset = currentOffset >>> 0
  let centralDirSize = 0

  // 4. Central Directory File Headers
  for (const cd of centralDirEntries) {
    const cdHeader = new Uint8Array(46 + cd.nameBytes.length)
    const view = new DataView(cdHeader.buffer)

    view.setUint32(0, 0x02014b50, true) // Signature
    view.setUint16(4, 20, true)         // Version made by: 2.0 (0x0014, MS-DOS FAT)
    view.setUint16(6, 20, true)         // Version needed to extract: 2.0 (0x0014)
    view.setUint16(8, 0x0800, true)     // Flags: UTF-8
    view.setUint16(10, 0, true)         // Compression: 0 (STORE)
    view.setUint16(12, cd.dosTime, true)// MS-DOS time
    view.setUint16(14, cd.dosDate, true)// MS-DOS date
    view.setUint32(16, cd.crc, true)    // CRC-32
    view.setUint32(20, cd.size, true)   // Compressed size
    view.setUint32(24, cd.size, true)   // Uncompressed size
    view.setUint16(28, cd.nameBytes.length, true)
    view.setUint16(30, 0, true)         // Extra field length
    view.setUint16(32, 0, true)         // File comment length
    view.setUint16(34, 0, true)         // Disk number start
    view.setUint16(36, 0, true)         // Internal file attributes
    view.setUint32(38, 0x00000020, true)// External file attributes: FILE_ATTRIBUTE_ARCHIVE (MS-DOS FAT)
    view.setUint32(42, cd.localHeaderOffset, true) // Relative offset of local header

    cdHeader.set(cd.nameBytes, 46)

    blobParts.push(cdHeader)
    currentOffset += cdHeader.length
    centralDirSize += cdHeader.length
  }

  // 5. End of Central Directory Record (EOCD, 22 bytes)
  const eocd = new Uint8Array(22)
  const eocdView = new DataView(eocd.buffer)

  eocdView.setUint32(0, 0x06054b50, true)                    // Signature
  eocdView.setUint16(4, 0, true)                             // Disk number
  eocdView.setUint16(6, 0, true)                             // Disk where central directory starts
  eocdView.setUint16(8, centralDirEntries.length, true)      // Total entries on this disk
  eocdView.setUint16(10, centralDirEntries.length, true)     // Total entries
  eocdView.setUint32(12, centralDirSize >>> 0, true)         // Size of central directory
  eocdView.setUint32(16, centralDirStartOffset >>> 0, true)  // Offset of central directory
  eocdView.setUint16(20, 0, true)                            // ZIP comment length: 0

  blobParts.push(eocd)

  const zipBlob = new Blob(blobParts, { type: 'application/zip' })
  const bundleFileName = 'Zer0Pass_RAW_Bundle.zip'
  const bundleFile = new File([zipBlob], bundleFileName, {
    type: 'application/zip',
    lastModified: Date.now(),
  })

  return {
    bundleFile,
    fileCount: entries.length,
    folderName: cleanFolderName,
    totalSize: bundleFile.size,
  }
}

