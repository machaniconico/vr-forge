// JSON quoting also escapes C# quotes, backslashes and ASCII controls.
// Escape additional C# line terminators which JSON permits verbatim.
export const quoteCSharp = (s: string) => JSON.stringify(s).replace(/[\u0085\u2028\u2029]/g,
  c => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'))
