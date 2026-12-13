const qualityFactors = { 低: 0.65, 中: 0.82, 高: 1 } as const
export type RenderQuality = keyof typeof qualityFactors | '自動'

export class QualityManager {
  private factor = 1
  private average = 16
  private elapsed = 0

  observe(frameMs: number) {
    this.elapsed += frameMs
    this.average += (frameMs - this.average) * 0.04
    if (this.elapsed < 1600) return
    if (this.average > 24) this.factor = this.factor === 1 ? 0.82 : 0.65
    else if (this.average < 15) this.factor = this.factor === 0.65 ? 0.82 : 1
    this.elapsed = 0
  }

  ratio(dpr: number, quality: RenderQuality, profiling: boolean) {
    return Math.min(dpr, 2) * (quality === '自動' ? (profiling ? 1 : this.factor) : qualityFactors[quality])
  }
}
