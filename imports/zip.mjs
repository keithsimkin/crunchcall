import { deflateRawSync, inflateRawSync } from 'node:zlib'

const MAX_FILES = 100
const MAX_UNCOMPRESSED = 8 * 1024 * 1024

/** @param {Uint8Array | Buffer} bytes */
export function isZip(bytes) {
  return bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b && (bytes[2] === 0x03 || bytes[2] === 0x05 || bytes[2] === 0x07)
}

/** @param {Buffer} data */
function crc32(data) {
  let crc = ~0
  for (let i = 0; i < data.length; i += 1) {
    crc ^= data[i]
    for (let bit = 0; bit < 8; bit += 1) {
      crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1))
    }
  }
  return ~crc >>> 0
}

/**
 * @param {{ name: string, data: string | Uint8Array }[]} files
 * @param {0 | 8} method
 */
function pack(files, method) {
  const locals = []
  const centrals = []
  let offset = 0
  for (const file of files) {
    const name = Buffer.from(file.name)
    const raw = Buffer.isBuffer(file.data) ? file.data : Buffer.from(String(file.data))
    const data = method === 8 ? deflateRawSync(raw) : raw
    const crc = crc32(raw)
    const local = Buffer.alloc(30 + name.length)
    local.writeUInt32LE(0x04034b50, 0)
    local.writeUInt16LE(20, 4)
    local.writeUInt16LE(0, 8)
    local.writeUInt16LE(method, 8)
    local.writeUInt32LE(crc, 14)
    local.writeUInt32LE(data.length, 18)
    local.writeUInt32LE(raw.length, 22)
    local.writeUInt16LE(name.length, 26)
    name.copy(local, 30)
    locals.push(local, data)

    const central = Buffer.alloc(46 + name.length)
    central.writeUInt32LE(0x02014b50, 0)
    central.writeUInt16LE(20, 4)
    central.writeUInt16LE(20, 6)
    central.writeUInt16LE(method, 10)
    central.writeUInt32LE(crc, 16)
    central.writeUInt32LE(data.length, 20)
    central.writeUInt32LE(raw.length, 24)
    central.writeUInt16LE(name.length, 28)
    central.writeUInt32LE(offset, 42)
    name.copy(central, 46)
    centrals.push(central)
    offset += local.length + data.length
  }
  const centralBuf = Buffer.concat(centrals)
  const eocd = Buffer.alloc(22)
  eocd.writeUInt32LE(0x06054b50, 0)
  eocd.writeUInt16LE(files.length, 8)
  eocd.writeUInt16LE(files.length, 10)
  eocd.writeUInt32LE(centralBuf.length, 12)
  eocd.writeUInt32LE(offset, 16)
  return Buffer.concat([...locals, centralBuf, eocd])
}

/** @param {{ name: string, data: string | Uint8Array }[]} files */
export function zipStore(files) {
  return pack(files, 0)
}

/** @param {{ name: string, data: string | Uint8Array }[]} files */
export function zipDeflate(files) {
  return pack(files, 8)
}

/**
 * Best-effort ZIP reader (store + deflate). Skips directories, odd methods, and unsafe names.
 * @param {Uint8Array | Buffer} bytes
 * @returns {{ name: string, text: string }[]}
 */
export function unzipTextFiles(bytes) {
  const buf = Buffer.isBuffer(bytes) ? bytes : Buffer.from(bytes)
  if (!isZip(buf)) throw new Error('invalid_zip')
  const eocd = findEocd(buf)
  if (!eocd) throw new Error('invalid_zip')
  const count = buf.readUInt16LE(eocd + 10)
  let cursor = buf.readUInt32LE(eocd + 16)
  if (count > MAX_FILES) throw new Error('too_many_files')
  /** @type {{ name: string, text: string }[]} */
  const files = []
  let total = 0
  const limit = Math.min(count, MAX_FILES)
  for (let index = 0; index < limit; index += 1) {
    if (cursor + 46 > buf.length || buf.readUInt32LE(cursor) !== 0x02014b50) break
    const method = buf.readUInt16LE(cursor + 10)
    const compSize = buf.readUInt32LE(cursor + 20)
    const uncompSize = buf.readUInt32LE(cursor + 24)
    const nameLen = buf.readUInt16LE(cursor + 28)
    const extraLen = buf.readUInt16LE(cursor + 30)
    const commentLen = buf.readUInt16LE(cursor + 32)
    const localOff = buf.readUInt32LE(cursor + 42)
    const name = buf.subarray(cursor + 46, cursor + 46 + nameLen).toString('utf8')
    cursor += 46 + nameLen + extraLen + commentLen
    if (!safeName(name) || name.endsWith('/')) continue
    if (uncompSize > MAX_UNCOMPRESSED || compSize === 0xffffffff) continue
    const extracted = readLocal(buf, localOff, method, compSize)
    if (!extracted) continue
    total += extracted.length
    if (total > MAX_UNCOMPRESSED) throw new Error('too_large')
    files.push({ name: name.replace(/\\/g, '/'), text: extracted.toString('utf8') })
  }
  return files
}

/** @param {Buffer} buf */
function findEocd(buf) {
  const min = Math.max(0, buf.length - (22 + 65535))
  for (let offset = buf.length - 22; offset >= min; offset -= 1) {
    if (buf.readUInt32LE(offset) === 0x06054b50) return offset
  }
  return -1
}

/** @param {string} name */
function safeName(name) {
  if (!name || name.includes('\0')) return false
  const parts = name.replace(/\\/g, '/').split('/')
  return parts.every((part) => part !== '..' && part !== '')
}

/**
 * @param {Buffer} buf
 * @param {number} localOff
 * @param {number} method
 * @param {number} compSize
 */
function readLocal(buf, localOff, method, compSize) {
  if (localOff < 0 || localOff + 30 > buf.length || buf.readUInt32LE(localOff) !== 0x04034b50) return null
  const nameLen = buf.readUInt16LE(localOff + 26)
  const extraLen = buf.readUInt16LE(localOff + 28)
  const start = localOff + 30 + nameLen + extraLen
  const end = start + compSize
  if (end > buf.length) return null
  const compressed = buf.subarray(start, end)
  if (method === 0) return compressed
  if (method === 8) {
    try {
      return inflateRawSync(compressed)
    } catch {
      return null
    }
  }
  return null
}
