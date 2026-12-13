import type { GeneratorId } from '../core/generators'
import type { DeepLink, PresetValue } from './curriculum'
import type { LessonId } from './curriculumIndex'

export interface PracticeProject {
  id: string
  title: string
  requirements: readonly string[]
  initialConditions: readonly string[]
  steps: readonly { label: string; link: DeepLink }[]
  acceptanceCriteria: readonly string[]
  interviewQuestions: readonly string[]
}

type Params = Readonly<Record<string, PresetValue>>
type Conditions = readonly [string, string]
function project(
  id: string, title: string, lesson: LessonId,
  calculator: Params, lab: Params, generatorId: GeneratorId, studio: Params,
  requirements: Conditions, initialConditions: Conditions, acceptanceCriteria: Conditions, interviewQuestions: Conditions,
): PracticeProject {
  return {
    id, title, requirements, initialConditions, acceptanceCriteria, interviewQuestions,
    steps: [
      { label: '理論と失敗事例を読む', link: { targetTab: 'academy', presetParams: { lesson } } },
      { label: '条件を計算し、比較値を保存', link: { targetTab: 'calculators', presetParams: calculator } },
      { label: '実験を再現し、スナップショットを保存', link: { targetTab: 'lab', presetParams: lab } },
      { label: 'テンプレートを修正し、作品として保存', link: { targetTab: 'studio', presetParams: { panel: 'code', generatorId, ...studio } } },
      { label: '作品に比較値とスナップショットを添付', link: { targetTab: 'portfolio', presetParams: { panel: 'artifacts' } } },
    ],
  }
}

export const PROJECTS: readonly PracticeProject[] = [
  project('readable-ui', '片眼 PPD から空間 UI の文字サイズを決める', 'optics-1',
    { panel: 'optics', width: 2000, fovHorizontal: 100, renderScale: 1 }, { sceneId: 'stereo', distanceM: 1, ipdMm: 64 },
    'urp-vr-shader', {},
    ['片眼水平の画素と FOV を使って 2 機種相当の可読性を比較する。', '眼別マクロを使った文字サンプルを用意し、中央と周辺の見え方を記録する。'],
    ['片眼幅 2,000 px、FOV 100° と 90°。', '距離 1 m、IPD 64 mm。表示する文字の角度を固定。'],
    ['水平平均を 20 と約 22.22 px/° と算出し、中央のピーク値と区別する。', '両眼のキャプチャと、背景・文字サイズ・装着条件を説明する資料を添付する。'],
    ['平均 PPD が高くても周辺字幕が読めないのはなぜか？', '視野角の定義が合わない機種をどう比較するか？']),
  project('latency-budget', '表示遅延の 1 フレーム分を切り分ける', 'optics-4',
    { panel: 'optics', hz: 90, queuedFrames: 1 }, { sceneId: 'stereo', distanceM: 2, ipdMm: 64 },
    'openxr-cpp', {},
    ['追跡採取からスキャンアウトまでの工程図を作る。', 'OpenXR の予測時刻と計測用のイベント時刻を記録する設計を示す。'],
    ['90 Hz、キュー 0 / 1 フレーム。', '実機なしでは計算結果のみ。描画時間とコンポジタ時間は固定。'],
    ['1 フレーム差が約 11.11 ms と説明できる。', '単純モデルと高速度カメラでの観測位置、無線経路の有無を作品に記載する。'],
    ['p95 が同じなのに MTP が違うことはあるか？', 'アプリログだけで見えない区間をどう測るか？']),
  project('basis-roundtrip', 'OpenXR → Unreal の変換を三軸で監査する', 'spatial-1',
    { panel: 'coordinates', from: 'openxr', x: 0, y: 0, z: -1, unrealCentimeters: true },
    { sceneId: 'coordinates', from: 'openxr', to: 'unreal', unrealCentimeters: true }, 'openxr-cpp', {},
    ['座標変換を境界のアダプターへ集約し、位置と回転を別試験にする。', '左右非対称の目印で winding と法線の変化を確認する。'],
    ['OpenXR (0, 0, −1) m、上方向 (0, 1, 0)。', 'Unreal の単位 cm、姿勢は yaw 90° のケースも実施。'],
    ['前方を (100, 0, 0) cm に変換し、往復の絶対誤差を 0.001 m 以下にする。', '三軸と 90° 姿勢のテスト結果を添付する。'],
    ['位置と回転をどの式で変換するか？', '反射時に頂点の順序を確認する理由は？']),
  project('stable-two-hand', '両手持ち小道具の持ち替えと壁接触を試験する', 'pipeline-2',
    { panel: 'coordinates', yaw: 90, pitch: 60 }, { sceneId: 'coordinates', hierarchy: true, interpolation: 0.5, yaw: 90 },
    'unity-xri', { xriVariant: 'physics-hand' },
    ['q と −q を含む補間ケースを作り、持ち替え時の連続性を確認する。', '追跡ターゲットと動的 Rigidbody を分離し、FixedUpdate の速度制限を設定する。'],
    ['固定 50 Hz、壁厚 2 cm、追跡復帰時に位置が 30 cm 飛ぶ模擬入力。', '掴み姿勢は Hand ローカルに保持。'],
    ['q/−q の中間姿勢で不要な回転が出ず、同一条件 100 回の壁貫通が 0 件。', '失敗入力、速度上限、CCD 設定、Lab の姿勢キャプチャを添付する。'],
    ['復帰時の大きな位置差をどう処理するか？', '体感追従と衝突安定性をどの指標で比較するか？']),
  project('tile-fog', '海面フォグのコピーとオーバードローを減らす', 'graphics-2',
    { panel: 'frame-budget', hz: 90, gpuMs: 14.2, msaa: true }, { sceneId: 'gpu', overdraw: 4, hz: 90, auto: false },
    'urp-vr-shader', {},
    ['MSAA と透明枚数の影響を別々に計測する。', '不透明材質に距離霧を統合し、元の画面コピーと比較する。'],
    ['Quest 3 相当、90 Hz、描画倍率 1.0。', '透明レイヤー 4 と 1、経路 120 秒、再現区間の画面占有率を揃える。'],
    ['Lab で 4 → 1 の推定差を記録し、実機でキャプチャできる場合は帯域と GPU p95 を別記する。', '左右眼の見た目と比較時の条件を同じ作品に添付する。'],
    ['CPU の提出改善と GPU の帯域改善をどの順で切り分けるか？', 'コピーを消せない場合にどのパス配置を試すか？']),
  project('stereo-regression', '右眼の誤サンプリングを回帰テストにする', 'graphics-3',
    { panel: 'frame-budget', hz: 90, msaa: true }, { sceneId: 'stereo', distanceM: 2, ipdMm: 64 },
    'urp-vr-shader', {},
    ['片眼別の色と UV パターンで配列の読み出しを検証する。', '右眼の欠けがマクロ不足か MSAA 設定か判定できる比較表を作る。'],
    ['Unity 6 / URP / OpenXR、Single-Pass と Multi-Pass。', 'MSAA 1x と 4x、左右で異なる試験色を使用。'],
    ['8 条件すべてで左右の期待色と輪郭を確認する。', '修正差分と片眼表示の証拠、描画方式ごとの予算を添付する。'],
    ['Vertex と Fragment が異なる眼を参照したらどのログで分かるか？', 'MSAA がポリゴン外の透明境界に効きづらい理由は？']),
  project('frame-recovery', 'AppSW の代償まで含めて採否を決める', 'graphics-4',
    { panel: 'frame-budget', hz: 90, gpuMs: 16, asw: true, ffr: 'high' }, { sceneId: 'gpu', hz: 90, asw: true, overdraw: 4, auto: false },
    'urp-vr-shader', {},
    ['native と AppSW を比較し、材質の深度と速度を書ける設計を示す。', '画質の欠けが許容不可の場合のフォールバックを記録する。'],
    ['表示 90 Hz、アプリ GPU 16 ms を起点とする。', '透明物、近接オブジェクト、遮蔽解除を同じ順で比較。'],
    ['アプリ 45 FPS と表示 90 Hz の差を説明し、深度・ベクタ・生描画の比較図を添付する。', '採用条件に実描画 p95、合成率、輪郭の品質を含める。'],
    ['どのような材質が再投影を壊しやすいか？', '熱安定後にアプリ p95 が 23 ms なら何を見直すか？']),
  project('asset-handoff', 'Blender → UE5.5 のアセット受け渡しを監査する', 'pipeline-3',
    { panel: 'coordinates', from: 'blender', x: 1, y: 0, z: 0, unrealCentimeters: true },
    { sceneId: 'coordinates', from: 'blender', to: 'unreal', unrealCentimeters: true }, 'blender-bridge', {},
    ['読み取り専用の監査を修正し、負スケール・UV2・LOD を観測する。', 'UE 取り込み時の実寸と、ライトを焼いた結果を記録する。'],
    ['1 m キューブ、誤って負スケールを持つメッシュ、重複 UV2、欠落 LOD を用意。', 'UE5.5、ライトマップ解像度 128 px。'],
    ['1 m → 100 cm が二重換算されず、意図的な 3 種の不良をすべて報告する。', '監査 JSON、対象バージョン、座標 Lab の結果を添付する。'],
    ['作成側と取り込み側の検査責務をどう分けるか？', 'UV2 の有無だけでは足りない理由は？']),
  project('comfortable-turn', '停止できる座位移動と旋回を設計する', 'ux-2',
    { panel: 'comfort', locomotion: 'smooth', rotation: 'snap', speedMps: 2 },
    { sceneId: 'locomotion', rotation: 'snap', vignettePercent: 50 }, 'unity-xri', { xriVariant: 'comfort-vignette' },
    ['スナップ旋回の再武装と移動時だけのビネットを実装する。', '座位、左右利き手、テレポート、停止経路を試験する。'],
    ['旋回 30°、ビネット 0 / 50%、速度 2 m/s。', 'フレーム時間と遅延は第一比較で固定。'],
    ['10 回のスティック保持で複数発火が 0 回。停止時にビネットが解除される。', '操作一覧と離脱時の扱いを添付。スコアの推定と観測結果を区別する。'],
    ['強いビネットが困る場面は？', '不快感を出した比較で試行をどう中止するか？']),
  project('osc-delivery', 'OSC の鮮度と描画の遅延を分けて測る', 'career-4',
    { panel: 'optics', hz: 90, queuedFrames: 1 }, { sceneId: 'gpu', hz: 90, auto: false }, 'vrchat-osc', {},
    ['模擬 Float 値の送信を速度制限し、受信の穴と型違いを再現する。', 'アバター OSC、外部機器、Udon の入出力が通る経路を提示する。'],
    ['ローカルループバック、60 Hz 入力、損失 2%、TTL 250 ms の設計。', 'センサーは模擬値。OS と VRChat 相当の起動条件を記録する。'],
    ['送受区間 p95 と停止までの上限を測り、古いパケットで出力が復帰しないことを確認。', '型定義、結果ログ、描画側と独立であることの資料を添付する。'],
    ['UDP の再送で悪化する例は？', 'ハプティクスの物理遅延と OSC の配送時間をどう分けて測るか？']),
]

export const projectLink = (id: string): DeepLink => ({ targetTab: 'academy', presetParams: { panel: 'projects', project: id } })
