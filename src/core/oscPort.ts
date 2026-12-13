export const LISTEN_PORT_MIN = 1024
export const LISTEN_PORT_MAX = 65535
export const LISTEN_PORT_ERROR = `待受ポートは ${LISTEN_PORT_MIN}〜${LISTEN_PORT_MAX} の整数で指定してください`

/** 待受ポートの入力値。空欄や 0 は OS の動的割り当てになり表示と食い違うため null を返す */
export function parseListenPort(value: string | number): number | null {
  // 文字列は ASCII 数字だけを受ける。Number() は '65535.000000000001' を 65535 に丸めるため先に形を検証する
  if (typeof value === 'string' && !/^[0-9]+$/.test(value)) return null
  const port = typeof value === 'string' ? Number.parseInt(value, 10) : value
  return Number.isInteger(port) && port >= LISTEN_PORT_MIN && port <= LISTEN_PORT_MAX ? port : null
}
