import { expect, it } from 'vitest'
import { loadAuditModel } from './modelAuditScene'

function glb(json: string) {
  const chunk = new TextEncoder().encode(json.padEnd(Math.ceil(json.length / 4) * 4))
  const data = new ArrayBuffer(20 + chunk.length)
  const header = new DataView(data)
  header.setUint32(0, 0x46546c67, true)
  header.setUint32(4, 2, true)
  header.setUint32(8, data.byteLength, true)
  header.setUint32(12, chunk.length, true)
  header.setUint32(16, 0x4e4f534a, true)
  new Uint8Array(data, 20).set(chunk)
  return new File([data], 'model.glb')
}

it.each(['null', '1', 'true', '"webm"', '[]'])('rejects a non-object JSON root (%s) with a Japanese error', async json => {
  await expect(loadAuditModel(glb(json))).rejects.toThrow('GLB の JSON チャンクにはオブジェクトを指定してください。')
})

it.each([
  ['buffers', 1, 'オブジェクト'],
  ['buffers', [null], 'オブジェクト'],
  ['images', null, 'オブジェクト'],
  ['images', ['image.png'], 'オブジェクト'],
  ['extensionsRequired', 1, '文字列'],
  ['extensionsRequired', [{}], '文字列'],
  ['extensionsUsed', { length: 1 }, '文字列'],
  ['nodes', {}, 'オブジェクト'],
])('validates the %s array (%j)', async (field, value, entryType) => {
  const file = glb(JSON.stringify({ asset: { version: '2.0' }, [field]: value }))
  await expect(loadAuditModel(file)).rejects.toThrow(`GLB の ${field} は${entryType}の配列で指定してください。`)
})

it('reports malformed JSON and a malformed asset object in Japanese', async () => {
  await expect(loadAuditModel(glb('{'))).rejects.toThrow('GLB の JSON チャンクを読み取れませんでした。')
  await expect(loadAuditModel(glb('{"asset": null}'))).rejects.toThrow('GLB の asset.version は文字列で指定してください。')
})
