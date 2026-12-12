import { generateCode } from '../core/generators'
import type { PortfolioArtifact } from '../core/portfolioBuilder'

export const SAMPLE_ARTIFACT: PortfolioArtifact = {
  id: 'sample-urp-stereo',
  title: 'Quest 3 向け URP 両眼シェーダー最適化',
  category: 'graphics',
  targetHeadset: 'Quest 3',
  summary: '透過を減らし、Single-Pass Instanced に対応させる提出例。数値は説明用のサンプル。',
  designIntent: '両眼に同じ材質が見える状態を維持しながら 72 Hz の描画余裕を確保する。',
  selfMadeScope: 'URP シェーダー、テストシーンの構成、A/B 計測手順。',
  externalAssets: 'Unity URP パッケージと標準プリミティブ。外部アート素材なし。',
  beforeMetrics: { 'GPU p95 (ms)': 14.2, 'Draw calls': 168 },
  afterMetrics: { 'GPU p95 (ms)': 10.8, 'Draw calls': 115 },
  starProblem: '透過が重なる領域で GPU p95 が 72 Hz の予算を超過した。',
  starApproach: '固定経路で計測し、オーバードローを削減した上で左右眼の表示を照合した。',
  starResult: '例では GPU p95 が 14.2 ms から 10.8 ms に減少。実測値と測定ログは応募時に差し替える。',
  starLearning: '画面占有率を統制した比較で、提出負荷とシェーディング負荷を個別に評価する。',
  code: generateCode('urp-vr-shader')[0].content,
  language: 'shader',
  demoVideoUrl: '',
  snapshotIds: [],
  benchmarkIds: [],
  isSample: true,
  createdAt: '2026-01-01T00:00:00.000Z',
}
