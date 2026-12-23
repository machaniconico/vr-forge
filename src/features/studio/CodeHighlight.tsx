const keywords = /\b(?:class|struct|public|private|protected|internal|using|namespace|static|void|bool|int|float[234]?|half[234]?|double|string|const|auto|return|if|else|for|foreach|while|new|try|catch|throw|break|continue|in|out|inout|var|let|function|export|import|from|as|def|pass|with|yield|except|raise|elif|not|and|or|None|True|False|true|false|null|include|define|pragma|Shader|SubShader|Pass|Properties|HLSLPROGRAM|ENDHLSL)\b/
const strings = /"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'/
const numbers = /(?<![\w.])-?(?:0[xX][\da-fA-F]+|\d+(?:\.\d*)?(?:[eE][+-]?\d+)?)(?:[fFuUlL]+)?\b/
// The combined regex uses `m`, so an unterminated block must stop at absolute EOF.
const slashComments = /\/\/[^\n]*|\/\*[\s\S]*?(?:\*\/|(?![\s\S]))/
const hashComments = /#[^\n]*/
const iniComments = /^[ \t]*[;#][^\n]*/
const section = /^[ \t]*\[[^\]\n]+\]/
const properties = /\b[A-Za-z_][\w.]*\s*(?==)/
const jsonKeys = /"(?:\\.|[^"\\\n])*"(?=\s*:)/

function patternsFor(language: string) {
  const common = { string: strings, number: numbers }
  if (language === 'ini') return { comment: iniComments, section, property: properties, ...common, keyword: keywords }
  if (language === 'json') return { property: jsonKeys, ...common, keyword: /\b(?:true|false|null)\b/ }
  return { comment: language === 'python' || language === 'gdscript' ? hashComments : slashComments, ...common, keyword: keywords }
}

const isMarkdown = (language: string) => language === 'md' || language === 'markdown'

export function highlightTokens(code: string, language: string) {
  if (isMarkdown(language)) return [{ text: code, kind: undefined }]
  const entries = Object.entries(patternsFor(language))
  const regex = new RegExp(entries.map(([name, pattern]) => `(?<${name}>${pattern.source})`).join('|'), 'gm')
  const pieces: { text: string; kind?: string }[] = []
  let end = 0
  for (const match of code.matchAll(regex)) {
    if (match.index > end) pieces.push({ text: code.slice(end, match.index) })
    pieces.push({ text: match[0], kind: Object.keys(match.groups!).find((key) => match.groups![key] !== undefined) })
    end = match.index + match[0].length
  }
  if (end < code.length) pieces.push({ text: code.slice(end) })
  return pieces
}

export function CodeHighlight({ code, language, label = 'シンタックス付きコードプレビュー' }: {
  code: string
  language: string
  label?: string
}) {
  return <pre className="code-highlight num" data-markdown={isMarkdown(language)} tabIndex={0} aria-label={label}><code>
    {highlightTokens(code, language).map(({ text, kind }, i) => kind ? <span key={i} className={'syntax-' + kind}>{text}</span> : text)}
  </code></pre>
}
