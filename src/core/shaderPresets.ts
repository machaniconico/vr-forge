const vertex = `varying vec2 vUv;
varying vec3 vNormal;
varying vec3 vView;
void main() {
  vUv = uv;
  vNormal = normalMatrix * normal;
  vec4 view = modelViewMatrix * vec4(position, 1.0);
  vView = -view.xyz;
  gl_Position = projectionMatrix * view;
}`

const common = `uniform float uTime;
uniform float uIntensity;
uniform float uRadius;
varying vec2 vUv;
varying vec3 vNormal;
varying vec3 vView;
float grid(vec2 p) {
  vec2 d = abs(fract(p * 12.0) - 0.5);
  return smoothstep(0.43, 0.49, max(d.x, d.y));
}
void main() {
  vec2 p = vUv - 0.5;
  float r = length(p);
`

function preset(id: string, name: string, description: string, uIntensity: number, uRadius: number, body: string) {
  return { id, name, description, vertex, fragment: common + body + '\n}', uniforms: { uTime: 0, uIntensity, uRadius } }
}

export const shaderPresets = [
  preset('stereo-uv', 'Single-Pass Stereo', '横並びの UV を左右に分割します。青が左眼、橙が右眼です。平面で境界を確認できます。', 0.8, 0.3,
    `  vec2 eye = vec2(fract(vUv.x * 2.0), vUv.y);
  vec3 tint = mix(vec3(0.1, 0.75, 1.0), vec3(1.0, 0.48, 0.1), step(0.5, vUv.x));
  float ring = abs(length(eye - 0.5) - uRadius - 0.02 * sin(uTime));
  gl_FragColor = vec4(tint * (0.45 + grid(eye) * uIntensity) + 1.0 - smoothstep(0.005, 0.02, ring), 1.0);`),
  preset('foveated', 'Fixed Foveated Rendering', '中央から外周に向かって格子の解像度と明るさを段階的に下げる領域マスクです。', 0.85, 0.2,
    `  float level = step(uRadius, r) + step(uRadius + 0.13, r) + step(uRadius + 0.24, r);
  float detail = grid(p * exp2(1.0 - level) + vec2(uTime * 0.01, 0.0));
  gl_FragColor = vec4(vec3(0.25, 0.92, 0.82) * (0.55 + detail) * (1.0 - level * uIntensity * 0.3), 1.0);`),
  preset('vignette', 'Dynamic Vignette', '移動速度の変化を周期的に模擬し、周辺視野を暗くします。半径と暗さを調整できます。', 1, 0.32,
    `  float edge = uRadius + 0.08 * sin(uTime * 1.8);
  float mask = smoothstep(edge, edge + 0.16, r);
  vec3 base = vec3(vUv, 0.8) + 0.4 * grid(vUv);
  gl_FragColor = vec4(base * (1.0 - mask * uIntensity), 1.0);`),
  preset('chromatic', 'Chromatic Aberration', 'レンズ周辺で赤と青のサンプル位置をずらし、色収差を再現します。', 0.7, 0.12,
    `  vec2 shift = p * max(r - uRadius, 0.0) * uIntensity * (0.11 + 0.04 * sin(uTime));
  gl_FragColor = vec4(0.12 + vec3(grid(p + shift), grid(p), grid(p - shift)), 1.0);`),
  preset('rim-overdraw', 'Rim Lighting / Overdraw', '視線と法線の角度から輪郭を強調します。加算合成で重なりが明るくなります。', 0.75, 0.35,
    `  float rim = 1.0 - abs(dot(normalize(vNormal), normalize(vView)));
  float glow = pow(max(rim, 0.0), 1.0 + uRadius * 8.0) * (0.8 + 0.2 * sin(uTime));
  gl_FragColor = vec4(vec3(0.06, 0.13, 0.24) + vec3(1.0, 0.45, 0.08) * glow, uIntensity);`),
]

export function parseGlslErrors(log: string) {
  return log.split(/\r?\n/).flatMap(text => {
    const match = text.match(/^\s*(?:ERROR:\s*)?\d+:(\d+)(?:\(\d+\))?\s*:\s*(.*)$/i)
      ?? text.match(/^\s*\d+\((\d+)\)\s*:\s*(error.*)$/i)
    if (!match || /^warning/i.test(match[2])) return []
    const line = Number(match[1])
    return Number.isSafeInteger(line) && line > 0 ? [{ line, message: match[2].trim() }] : []
  })
}
