export function readGlbJson(data: Uint8Array) {
  const header = new DataView(data.buffer, data.byteOffset, data.byteLength)
  if (header.byteLength < 20 || header.getUint32(0, true) !== 0x46546c67 || header.getUint32(4, true) !== 2 ||
    header.getUint32(8, true) !== header.byteLength || header.getUint32(16, true) !== 0x4e4f534a ||
    header.getUint32(12, true) % 4 || header.getUint32(12, true) > header.byteLength - 20) throw new Error('GLB 2.0 / VRM のファイルヘッダーが無効です。')
  let metadata: unknown
  try {
    metadata = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(
      data.subarray(20, 20 + header.getUint32(12, true)),
    ))
  } catch {
    throw new Error('GLB の JSON チャンクを読み取れませんでした。')
  }
  return { metadata, binHeader: 20 + header.getUint32(12, true), header }
}
