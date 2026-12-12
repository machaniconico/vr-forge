export const normalizeDashes = (text: string) => text.replace(/[\u2014\u2015]/g, '-')

export function escapeHtml(text: string) {
  return normalizeDashes(text).replace(/[&<>"']/g, (character) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[character]!)
}

export function markdownText(text: string) {
  return escapeHtml(normalizeDashes(text).replace(/\r\n?|\n/g, ' ').replace(/[\\`*_{}\[\]()#+.!|~=-]/g, '\\$&'))
}

export function markdownCode(code: string, language = '') {
  let longestRun = 2
  for (const match of code.matchAll(/`+/g)) longestRun = Math.max(longestRun, match[0].length)
  const fence = '`'.repeat(longestRun + 1)
  return `${fence}${/^[\w+-]+$/.test(language) ? language : ''}\n${normalizeDashes(code)}\n${fence}`
}
