import { closeSync, openSync, writeSync } from 'node:fs'

type ZipEntry = {
  name: string
  crc: number
  size: number
  offset: number
}

const CRC_TABLE = (() => {
  const table = new Uint32Array(256)
  for (let index = 0; index < 256; index += 1) {
    let value = index
    for (let bit = 0; bit < 8; bit += 1) {
      value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1
    }
    table[index] = value >>> 0
  }
  return table
})()

function crc32(buffer: Buffer) {
  let crc = 0xffffffff
  for (const byte of buffer) {
    crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8)
  }
  return (crc ^ 0xffffffff) >>> 0
}

function dosDateTime(date: Date) {
  const time =
    (date.getHours() << 11) |
    (date.getMinutes() << 5) |
    (Math.floor(date.getSeconds() / 2) & 0x1f)
  const day =
    (((date.getFullYear() - 1980) & 0x7f) << 9) |
    ((date.getMonth() + 1) << 5) |
    date.getDate()
  return { time, day }
}

/**
 * Minimal single-pass ZIP writer using the "store" method. Media files are
 * already compressed, so skipping deflate keeps archive generation cheap.
 */
export class ZipBuilder {
  private readonly fd: number
  private offset = 0
  private readonly entries: Array<ZipEntry> = []

  constructor(path: string) {
    this.fd = openSync(path, 'w')
  }

  addBuffer(rawName: string, buffer: Buffer, modifiedAt = new Date()) {
    const nameBuffer = Buffer.from(rawName, 'utf8')
    const crc = crc32(buffer)
    const { time, day } = dosDateTime(modifiedAt)

    const header = Buffer.alloc(30)
    header.writeUInt32LE(0x04034b50, 0)
    header.writeUInt16LE(20, 4)
    header.writeUInt16LE(0x0800, 6)
    header.writeUInt16LE(0, 8)
    header.writeUInt16LE(time, 10)
    header.writeUInt16LE(day, 12)
    header.writeUInt32LE(crc, 14)
    header.writeUInt32LE(buffer.byteLength, 18)
    header.writeUInt32LE(buffer.byteLength, 22)
    header.writeUInt16LE(nameBuffer.byteLength, 26)
    header.writeUInt16LE(0, 28)

    const offset = this.offset
    this.write(header)
    this.write(nameBuffer)
    this.write(buffer)

    this.entries.push({
      name: rawName,
      crc,
      size: buffer.byteLength,
      offset,
    })
  }

  private write(chunk: Buffer) {
    let written = 0
    while (written < chunk.byteLength) {
      written += writeSync(this.fd, chunk, written)
    }
    this.offset += chunk.byteLength
  }

  close() {
    const centralStart = this.offset

    for (const entry of this.entries) {
      const nameBuffer = Buffer.from(entry.name, 'utf8')
      const { time, day } = dosDateTime(new Date())

      const record = Buffer.alloc(46)
      record.writeUInt32LE(0x02014b50, 0)
      record.writeUInt16LE(0x031e, 4)
      record.writeUInt16LE(20, 6)
      record.writeUInt16LE(0x0800, 8)
      record.writeUInt16LE(0, 10)
      record.writeUInt16LE(time, 12)
      record.writeUInt16LE(day, 14)
      record.writeUInt32LE(entry.crc, 16)
      record.writeUInt32LE(entry.size, 20)
      record.writeUInt32LE(entry.size, 24)
      record.writeUInt16LE(nameBuffer.byteLength, 28)
      record.writeUInt16LE(0, 30)
      record.writeUInt16LE(0, 32)
      record.writeUInt16LE(0, 34)
      record.writeUInt16LE(0, 36)
      record.writeUInt32LE(0o644 << 16, 38)
      record.writeUInt32LE(entry.offset, 42)

      this.write(record)
      this.write(nameBuffer)
    }

    const centralSize = this.offset - centralStart
    const end = Buffer.alloc(22)
    end.writeUInt32LE(0x06054b50, 0)
    end.writeUInt16LE(0, 4)
    end.writeUInt16LE(0, 6)
    end.writeUInt16LE(this.entries.length, 8)
    end.writeUInt16LE(this.entries.length, 10)
    end.writeUInt32LE(centralSize, 12)
    end.writeUInt32LE(centralStart, 16)
    end.writeUInt16LE(0, 20)
    this.write(end)

    closeSync(this.fd)
    return { files: this.entries.length, bytes: this.offset }
  }
}

export function uniqueZipName(used: Set<string>, desired: string) {
  const sanitized = desired.replaceAll('\\', '/').replace(/^\/+/, '')
  if (!used.has(sanitized)) {
    used.add(sanitized)
    return sanitized
  }

  const dot = sanitized.lastIndexOf('.')
  const stem = dot > 0 ? sanitized.slice(0, dot) : sanitized
  const extension = dot > 0 ? sanitized.slice(dot) : ''
  let counter = 2
  let candidate = `${stem}-${counter}${extension}`
  while (used.has(candidate)) {
    counter += 1
    candidate = `${stem}-${counter}${extension}`
  }
  used.add(candidate)
  return candidate
}
