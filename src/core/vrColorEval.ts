import { clamp } from './spatialMath'

export const VR_DISPLAYS = {
  'fast-lcd': { name: 'Fast-LCD', peak: 100, black: 0.12 },
  'mini-led': { name: 'Mini-LED', peak: 150, black: 0.03 },
  'micro-oled': { name: 'Micro-OLED', peak: 180, black: 0.0005 },
} as const
export type DisplayTech = keyof typeof VR_DISPLAYS
export type ToneMapper = 'none' | 'reinhard' | 'aces-filmic' | 'agx'
type Risk = 'low' | 'medium' | 'high'

export interface VrColorInput {
  displayTech: DisplayTech
  toneMapper: ToneMapper
  exposureEv: number
  blackLift8bit: number
  gamma: number
  sceneDynamicRangeEv: number
}

export const VR_COLOR_PRESETS = [
  { id: 'quest', name: 'Quest 3 Fast-LCD 標準', input: {
    displayTech: 'fast-lcd', toneMapper: 'reinhard', exposureEv: 0, blackLift8bit: 0, gamma: 2.2, sceneDynamicRangeEv: 8,
  } },
  { id: 'horror', name: 'Micro-OLED 暗所ホラー', input: {
    displayTech: 'micro-oled', toneMapper: 'agx', exposureEv: -0.5, blackLift8bit: 5, gamma: 2.2, sceneDynamicRangeEv: 10,
  } },
  { id: 'outdoor', name: 'HDR 屋外 ACES Filmic', input: {
    displayTech: 'mini-led', toneMapper: 'aces-filmic', exposureEv: -1, blackLift8bit: 0, gamma: 2.2, sceneDynamicRangeEv: 14,
  } },
] satisfies { id: string; name: string; input: VrColorInput }[]

const bounded = (value: number, min: number, max: number, fallback: number) =>
  clamp(Number.isNaN(value) ? fallback : value, min, max)

function normalize(input: VrColorInput): VrColorInput {
  return {
    ...input,
    exposureEv: bounded(input.exposureEv, -3, 3, 0),
    blackLift8bit: Math.round(bounded(input.blackLift8bit, 0, 16, 0)),
    gamma: bounded(input.gamma, 1.8, 2.6, 2.2),
    sceneDynamicRangeEv: bounded(input.sceneDynamicRangeEv, 6, 16, 8),
  }
}

export function applyToneMapChannel(linearValue: number, mapper: ToneMapper): number {
  const x = bounded(linearValue, 0, 1e12, 0)
  switch (mapper) {
    case 'none': return clamp(x, 0, 1)
    case 'reinhard': return x / (1 + x)
    case 'aces-filmic': return clamp(x * (2.51 * x + 0.03) / (x * (2.43 * x + 0.59) + 0.14), 0, 1)
    case 'agx': {
      // AgX の対数露出域を滑らかな S 字で近似（色域変換は含まない）。
      const t = clamp((Math.log2(x) + 12.47393) / 16.5, 0, 1)
      if (t >= 1) return 1
      const s = 15.5 * t ** 6 - 40.14 * t ** 5 + 31.96 * t ** 4 - 6.868 * t ** 3 + 0.4298 * t ** 2 + 0.1191 * t - 0.00232
      return clamp(s / 0.99858, 0, 1) ** 2.2
    }
  }
}

export function evaluateVrColor(input: VrColorInput) {
  const { displayTech, toneMapper, exposureEv, blackLift8bit, sceneDynamicRangeEv } = normalize(input)
  const { peak, black } = VR_DISPLAYS[displayTech]
  const oled = displayTech === 'micro-oled'
  const blackSmearRisk: Risk = !oled || blackLift8bit >= 4 ? 'low' : blackLift8bit === 0 ? 'high' : 'medium'
  // 露出を上げるほどハイライトの余裕が減る。実画像の飽和率ではなく設定からの目安。
  const highlightClippingRisk: Risk = toneMapper === 'none' || (sceneDynamicRangeEv >= 12 && exposureEv >= 2)
    ? 'high' : sceneDynamicRangeEv + exposureEv >= 13 ? 'medium' : 'low'
  const risks = [blackSmearRisk, highlightClippingRisk]
  const status: 'optimal' | 'caution' | 'risk' = risks.includes('high') ? 'risk' : risks.includes('medium') ? 'caution' : 'optimal'
  const advice: string[] = []
  if (oled) {
    if (blackSmearRisk !== 'low') advice.push('Black Smear を抑えるため、暗部リフトを 4 / 255 以上にして頭を振り、黒い輪郭の残像を確認してください。')
    advice.push('暗い均一面を実機で見て、視線を動かしても同じ位置に残る輝度ムラ（Mura）を確認してください。')
  }
  if (displayTech === 'mini-led') advice.push('暗い背景に白い字幕を置き、ローカルディミングによるハローを確認してください。')
  if (toneMapper === 'none') advice.push('ACES Filmic または AgX で高輝度域を圧縮し、白飛びを抑えてください。')
  else if (highlightClippingRisk !== 'low') advice.push('露出を下げて、ハイライトの階調が戻るか比較してください。')
  if (blackLift8bit > 0) advice.push('黒浮きを避けるため、暗部の段差を見分けられる範囲でリフトを最小限にしてください。')
  if (!advice.length) advice.push('暗部の段差と明部の階調が両方見えるか、実機で確認してください。')
  return { contrastRatio: peak / black, blackLevelNits: black, blackSmearRisk, highlightClippingRisk,
    recommendedBlackLift8bit: oled ? 4 : 0, status, advice }
}

// Canvas と SVG に同一の伝達関数を使う。リフトは符号値、パネルの黒は輝度域で合成する。
export function createDisplayTransform(input: VrColorInput) {
  const { displayTech, toneMapper, exposureEv, blackLift8bit, gamma } = normalize(input)
  const { black, peak } = VR_DISPLAYS[displayTech]
  const floor = black / peak
  const lift = blackLift8bit / 255
  const exposure = 2 ** exposureEv
  return (linear: number) => {
    const mapped = applyToneMapChannel(linear * exposure, toneMapper)
    const code = lift + (1 - lift) * mapped ** (1 / gamma)
    return (floor + (1 - floor) * code ** 2.2) ** (1 / 2.2)
  }
}

export function sampleToneCurve(input: VrColorInput, steps = 128) {
  const count = Math.round(bounded(steps, 2, 1024, 128))
  const range = normalize(input).sceneDynamicRangeEv
  const transform = createDisplayTransform(input)
  return Array.from({ length: count + 1 }, (_, index) => {
    const x = index / count
    return { x, y: transform(0.18 * 2 ** ((x - 0.5) * range)) }
  })
}
