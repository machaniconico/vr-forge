export function safeName(input: string) {
  const name = input.normalize('NFKC').replace(/[^a-zA-Z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 48)
  if (!name) return 'ForgeXR'
  return /^(?:\d|(?:con|aux|prn|nul|com\d|lpt\d)$)/i.test(name) ? 'XR_' + name : name
}
