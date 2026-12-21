import { inflateRawSync } from 'node:zlib'

export function readZip(buffer: Buffer): Map<string, Buffer> {
  const files = new Map<string, Buffer>()
  let offset = 0
  while (offset + 30 <= buffer.length && buffer.readUInt32LE(offset) === 0x04034b50) {
    const flags = buffer.readUInt16LE(offset + 6)
    if ((flags & 0x08) !== 0) throw new Error('data descriptor not supported by test reader')
    const method = buffer.readUInt16LE(offset + 8)
    const compressedSize = buffer.readUInt32LE(offset + 18)
    const nameLength = buffer.readUInt16LE(offset + 26)
    const extraLength = buffer.readUInt16LE(offset + 28)
    const name = buffer.subarray(offset + 30, offset + 30 + nameLength).toString('utf8')
    const dataStart = offset + 30 + nameLength + extraLength
    const compressed = buffer.subarray(dataStart, dataStart + compressedSize)
    if (method === 0) files.set(name, Buffer.from(compressed))
    else if (method === 8) files.set(name, inflateRawSync(compressed))
    else throw new Error(`unsupported zip method: ${method}`)
    offset = dataStart + compressedSize
  }
  return files
}
