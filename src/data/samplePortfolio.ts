import { assetAudit, fogShader, oscBus, twoHandPose } from './sampleCode'
import type { Benchmark, PortfolioArtifact } from '../core/portfolioBuilder'
import type { HeadsetId } from '../core/headsets'
import type { DeepLink } from './curriculum'

export interface SampleArtifact extends PortfolioArtifact {
  tags: readonly string[]
  reproduction: readonly string[]
  labLink: DeepLink
  metrics: readonly { label: string; before: number; after: number }[]
}

type SampleInput = Omit<SampleArtifact, 'createdAt' | 'beforeMetrics' | 'afterMetrics' | 'sampleTemplateId' |
  'demoVideoUrl' | 'snapshotIds' | 'benchmarkIds' | 'isSample' | 'metrics'>

const createdAt = '2026-01-01T00:00:00.000Z'

function sample(input: SampleInput, metrics: SampleArtifact['metrics']): SampleArtifact {
  return {
    ...input, metrics, sampleTemplateId: input.id,
    beforeMetrics: Object.fromEntries(metrics.map(({ label, before }) => [label, before])),
    afterMetrics: Object.fromEntries(metrics.map(({ label, after }) => [label, after])),
    demoVideoUrl: '', snapshotIds: [input.id + '-before', input.id + '-after'], benchmarkIds: [input.id + '-benchmark'], isSample: true, createdAt,
  }
}

export const SAMPLE_ARTIFACTS: readonly SampleArtifact[] = [
  sample({
    id: 'sample-urp-stereo', title: '[Graphics / Unity URP] Quest 3 海面と透過フォグの両眼最適化',
    category: 'graphics', targetHeadset: 'Quest 3',
    tags: ['Unity 6', 'URP', 'Single-Pass Instanced', 'MSAA', 'Render Graph'],
    summary: '同じ海岸経路で両眼の水面と霧を維持し、提出とピクセル負荷を分けて改善したケーススタディ。',
    designIntent: '90 Hz でコンポジタの余裕を残しつつ、片眼の欠けと霧の境界のちらつきを防ぐ。',
    selfMadeScope: '海面シェーダーのステレオ対応、距離霧の再構成、レンダーパス調査、計測ハーネスと両眼差分図。',
    externalAssets: 'Unity URP と標準プリミティブ。空と海面の素材は手続き生成。',
    starProblem: '海面と透明霧の重なりで GPU p95 が 14.2 ms。11.11 ms の表示周期を超え、追加パスでは右眼に左眼の輪郭が出た。目標は同じ経路で GPU p95 9.5 ms 以下。',
    starApproach: '眼 ID を頂点から伝え、XR テクスチャ配列を正しいスライスで読む。霧を不透明材質内で評価し、MSAA カラーの中間コピーを除去。画素と提出の変更は個別に検証した。',
    starResult: '模擬ベンチマークで GPU p95 は 14.2 → 8.9 ms（37.3% 減）、描画提出は 168 → 115。霧の色差は左右眼を別々に確認した。',
    starLearning: 'SPI の提出効果だけでは透過によるシェーディングは減らない。透明面削減と store/resolve の除去を別のキャプチャで説明する。',
    reproduction: [
      'Unity 6 / URP / OpenXR、Quest 3 / 90 Hz / Vulkan。描画倍率 1.0 と MSAA 4x を固定。',
      '10 分ウォームアップ後、同じ 120 秒の海岸経路を A/B 各 3 回。スプレーを含む近距離の左右眼を撮影。',
      '3D Lab では overdraw 4 → 1 を比較して傾向を再現。本作の数値は教材用の模擬記録。',
    ],
    labLink: { targetTab: 'lab', presetParams: { sceneId: 'gpu', overdraw: 4, hz: 90, auto: false } },
    code: fogShader, language: 'shader',
  }, [{ label: 'GPU p95 (ms)', before: 14.2, after: 8.9 }, { label: 'Draw calls', before: 168, after: 115 }]),
  sample({
    id: 'sample-openxr-two-hand', title: '[Interaction / OpenXR & XRI] 最短弧 SLERP と両手ウェポン',
    category: 'pipeline', targetHeadset: 'Quest 3 / PCVR',
    tags: ['OpenXR', 'Unity XRI', 'SLERP', 'CCD', 'FixedUpdate'],
    summary: '両手持ちの仮想小道具で、追跡復帰、手の持ち替え、薄い壁との接触を回帰試験にした作品。',
    designIntent: '主手と補助手を入れ替えても仮想小道具を跳ねさせず、接触制約と追跡ターゲットを分離する。',
    selfMadeScope: '手ローカルのアタッチ姿勢、半球補正、速度制限付き物理追従、フォーカス喪失時の解除処理、模擬入力リプレイ。',
    externalAssets: 'Unity OpenXR、XRI、標準 Collider。小道具は無可動のプリミティブ。',
    starProblem: '左右手を切り替えると四元数の符号差で回転し、追跡が復帰した直後は壁を通過した。条件を揃えた 100 試行で壁貫通が 31 回起きる構成を用意した。',
    starApproach: '補間前に姿勢を同じ半球へ揃え、掴み姿勢を手ローカルで保持。FixedUpdate の速度上限と CCD を使い、参照空間消失時は入力解除して復帰する。',
    starResult: '模擬リプレイ 100 試行で貫通 31 → 0 件、静止ポーズの角誤差 p95 が 24 → 2.3°。接触中の追従遅れは残る。',
    starLearning: '入力の補間と物理ステップの安定性は別指標。薄い Collider、追跡復帰、フォーカス切替を独立して評価できる。',
    reproduction: [
      'Unity 6 / XRI 3.1 / OpenXR、固定更新 50 Hz、壁厚 2 cm。仮想小道具の Collider を設定。',
      '90° の旋回、q/−q の交互入力、30 cm の追跡復帰を各試行の既定時刻で実行。',
      '座標 Lab で局所姿勢と補間を確認し、物理検証は Unity 側で行う。',
    ],
    labLink: { targetTab: 'lab', presetParams: { sceneId: 'coordinates', hierarchy: true, interpolation: 0.5, yaw: 90 } },
    code: twoHandPose, language: 'csharp',
  }, [{ label: '貫通件数 / 100 試行', before: 31, after: 0 }, { label: '角度誤差 p95 (°)', before: 24, after: 2.3 }]),
  sample({
    id: 'sample-blender-ue', title: '[Tech Art / Blender → UE5.5] UV2・スケール・LOD 監査ブリッジ',
    category: 'pipeline', targetHeadset: 'Quest 3 / UE 5.5 Android',
    tags: ['Blender Python', 'FBX', 'UE5.5', 'UV2', 'LOD', 'Mobile Multi-View'],
    summary: 'メートルとセンチの整合、ライトマップ UV の余白、LOD/Collision を読み取り専用で点検する制作パイプライン。',
    designIntent: '取り込み前に修正対象を発見し、取り込み後に実寸と端末での描画を検証する。',
    selfMadeScope: 'Blender 監査スクリプト、JSON 診断、1 m の検証ジグ、Unreal の再インポート確認と描画比較。',
    externalAssets: 'Blender 標準 FBX、UE5.5 標準メッシュとエディター API。',
    starProblem: '24 FBX で単位の二重換算と UV2 の重複が見つかり、レビュー担当が全差分を手作業で調べていた。Mobile Multi-View の有効化も端末で未確認だった。',
    starApproach: '未適用スケール、第二 UV、LOD の三角形数、衝突メッシュ命名を監査。既知の重複と単位違いを含むフィクスチャで導入前後の検出結果を比較し、端末も両眼で確認した。',
    starResult: '模擬レビューの 24 件で手作業の確認時間は 36 → 8 分、未検出の不良は 7 → 0 件。Render Thread p95 は 12.7 → 8.4 ms。',
    starLearning: 'UV チャネルの存在と内容の妥当性は別。設定値、実効値、描画結果を独立したログに残す。',
    reproduction: [
      'Blender 4.5 / UE 5.5。基準キューブ 1 m、意図的な負スケール、UV2 重複、LOD 欠落を含む。',
      'UE に FBX を取り込み、100 cm、ライトマップ 128 px の余白、LOD とコリジョンを検査。',
      'Quest 3 / Mobile Forward / Vulkan / 72 Hz で同じカメラ経路を比較。座標 Lab は単位試験用。',
    ],
    labLink: { targetTab: 'lab', presetParams: { sceneId: 'coordinates', from: 'blender', to: 'unreal', unrealCentimeters: true } },
    code: assetAudit, language: 'python',
  }, [{ label: '監査時間 (分)', before: 36, after: 8 }, { label: '未検出件数', before: 7, after: 0 },
    { label: 'Render Thread p95 (ms)', before: 12.7, after: 8.4 }]),
  sample({
    id: 'sample-social-osc', title: '[Social VR / Rust OSC & UdonSharp] ハプティクスとテレメトリ連動',
    category: 'pipeline', targetHeadset: 'VRChat PCVR',
    tags: ['Rust', 'OSC', 'UdonSharp', 'UDP', 'Synthetic Telemetry', 'Haptics'],
    summary: '模擬生体信号をアバター表示とローカルの外部ハプティクスへ分配。切断時は出力を停止する。',
    designIntent: 'アバター OSC は型と送信周期を守り、ローカルハプティクスは鮮度を優先。ワールド内は Udon の同期経路を使う。',
    selfMadeScope: 'Rust の最新値優先バッファ、OSC 型検証とレート制限、無通信時の出力停止、UdonSharp のワールド内同期サンプル。',
    externalAssets: 'VRChat SDK、UdonSharp、Rust の OSC コーデック。入力は模擬信号を使用。',
    starProblem: '模擬心拍センサーのバーストを全件キューへ積むと p95 が 87 ms。送信が切れた後も古い振動出力が残ることがあった。',
    starApproach: '単調時計で入力に時刻を付け、連続値を最新値優先で送信。送信間隔を制限し、250 ms 無更新で振動を停止。アバターと Udon の責務を分けた。',
    starResult: '模擬 10,000 メッセージで入力→外部出力キューの p95 は 87 → 21 ms、期限切れ出力は 18 → 0 件。音や触覚の物理遅延は別計測。',
    starLearning: 'UDP の欠落は許容しても古い連続値の再送は遅延を増やす。ログに入力値そのものを残さず、区間時刻と送信結果で検証できる。',
    reproduction: [
      'ローカルの OSC 送信・受信を用意し、60 Hz 入力と 2% の模擬損失、250 ms の無通信を発生させる。',
      'VRChat アバターの Bool/Float 型と送受信ポートを確認。Udon のワールド同期は別のローカル試験で確認。',
      '3D Lab は描画予算を分離して見る補助。OSC の区間遅延は単調時計のログで比較する。',
    ],
    labLink: { targetTab: 'lab', presetParams: { sceneId: 'gpu', hz: 90, auto: false } },
    code: oscBus, language: 'rust',
  }, [{ label: '配送遅延 p95 (ms)', before: 87, after: 21 }, { label: '期限切れ出力件数', before: 18, after: 0 }]),
]

export const SAMPLE_ARTIFACT = SAMPLE_ARTIFACTS[0]

export function getSampleTemplate(work: PortfolioArtifact): SampleArtifact | undefined {
  if (!work.isSample) return
  if (work.sampleTemplateId) return SAMPLE_ARTIFACTS.find(({ id }) => id === work.sampleTemplateId)
  // 初期版の作品は同じ ID を使うが、添付やタグのあるケーススタディより前の見本。
  return SAMPLE_ARTIFACTS.find((sample) => work.id === `${sample.id}-phase3` ||
    (work.id === sample.id && (work.tags?.length ||
      work.snapshotIds.some((id) => sample.snapshotIds.includes(id)) ||
      work.benchmarkIds.some((id) => sample.benchmarkIds.includes(id)))))
}

export function copySampleArtifact(sample: SampleArtifact, artifacts: readonly PortfolioArtifact[]): PortfolioArtifact {
  const used = new Set(artifacts.map(({ id }) => id))
  let id = sample.id
  if (used.has(id)) id = `${sample.id}-phase3`
  for (let suffix = 2; used.has(id); suffix += 1) id = `${sample.id}-phase3-${suffix}`
  return { ...structuredClone(sample), id }
}

const sampleHeadsets: readonly HeadsetId[] = ['quest-3', 'quest-3', 'quest-3', 'valve-index']
export const SAMPLE_BENCHMARKS: readonly Benchmark[] = SAMPLE_ARTIFACTS.map((work, index) => ({
  id: work.benchmarkIds[0], title: work.title, category: work.category,
  headsetId: sampleHeadsets[index], createdAt, beforeMetrics: work.beforeMetrics, afterMetrics: work.afterMetrics,
  notes: ['教材用の模擬計測。', ...work.reproduction].join('\n'),
  source: 'simulation', inputs: { sample: true },
}))

export type PortfolioTemplate = Required<Pick<PortfolioArtifact,
  'title' | 'category' | 'summary' | 'starProblem' | 'starApproach' | 'starResult' | 'starLearning' |
  'tags' | 'reproduction'>> & {
  id: string
  targetHeadset?: string
  metrics: readonly string[]
  tools: readonly DeepLink[]
}

export const PORTFOLIO_TEMPLATES: readonly PortfolioTemplate[] = [
  {
    id: 'mr-playspace', title: 'MR パススルー ＆ プレイエリア安全設計', category: 'ux',
    summary: '［対象の部屋と操作］で、実物と仮想 UI の配置を検証する。',
    tags: ['MR', 'Passthrough', 'Guardian', 'ルームスケール'],
    starProblem: '［操作］で手が［障害物］に近づく。必要な余白を［目標値］cm とした根拠を書く。',
    starApproach: '［腕の到達距離］と［位置ずれ］を見込み、操作位置と境界警告をどう調整したかを書く。',
    starResult: '最小余白は［変更前］→［変更後］cm。余白が不足した姿勢と回数を示す。',
    starLearning: '［映像だけでは判断しにくい障害物］と、境界を取得できない場合の対応を書く。',
    metrics: ['最小余白 (cm)', '余白不足 (回)'],
    reproduction: ['部屋の寸法と障害物の位置を記録する。', 'MR プレイエリアで腕の長さと追跡誤差を固定する。', '変更前後の配置で同じ操作を模擬し、最小余白を比較する。'],
    tools: [{ targetTab: 'calculators', presetParams: { panel: 'mr-playspace' } }],
  },
  {
    id: 'hand-tracking', title: 'OpenXR 26 関節ハンドトラッキング誤検出低減', category: 'spatial',
    summary: '［操作対象］のピンチ判定を、正解を付けた手の動きで評価する。',
    tags: ['OpenXR', 'XR_EXT_hand_tracking', 'ピンチ', 'ヒステリシス'],
    starProblem: '［手の姿勢］でピンチが誤発火する。許容する誤検出率と応答時間を書く。',
    starApproach: '指先の距離に開始［ ］mm・解除［ ］mm を設定し、関節が無効な間の処理を書く。',
    starResult: '非ピンチ［ ］試行中の誤検出は［ ］→［ ］件。認識遅延の変化を添える。',
    starLearning: '［遮蔽や手の大きさ］による判定の差と、次に追加する試験を書く。',
    metrics: ['誤検出率 (%)', '認識遅延 p95 (ms)'],
    reproduction: ['左右の手でピンチと非ピンチを記録し、正解時刻を付ける。', '遮蔽を含む同一の関節列を単一のしきい値で再生する。', '開始・解除を分けて再生し、誤検出と遅延を集計する。'],
    tools: [{ targetTab: 'studio', presetParams: { panel: 'hand-tracking' } }],
  },
  {
    id: 'texture-budget', title: 'Quest 向け ASTC 圧縮 ＆ VRAM 最適化パイプライン', category: 'graphics',
    targetHeadset: 'Quest',
    summary: '［シーン］のテクスチャを用途別に圧縮し、画質と常駐容量を比較する。',
    tags: ['Quest', 'ASTC', 'VRAM', 'Mipmaps'],
    starProblem: '［対象素材］が予算を［ ］MiB 超えた。維持すべき文字や法線の細部を示す。',
    starApproach: '用途別に［ブロック寸法］を選び、インポート設定をどう統一したかを書く。',
    starResult: '常駐容量は［ ］→［ ］MiB。予算との差と、実機で劣化が見えた箇所を書く。',
    starLearning: '［見積もりと実測がずれた要因］と、圧縮設定の例外にした素材を書く。',
    metrics: ['テクスチャ常駐量 (MiB)', 'ロード時間 (ms)'],
    reproduction: ['素材の枚数・解像度・ミップ設定を固定する。', 'テクスチャ予算で ASTC のブロック寸法別に容量を見積もる。', '同一端末で各ビルドを起動し、同じ視点で容量・時間・画質を比較する。'],
    tools: [{ targetTab: 'lab', presetParams: { panel: 'texture-budget' } }],
  },
  {
    id: 'xr-ci', title: 'XR パフォーマンス回帰 CI ＆ クラッシュ解析運用', category: 'pipeline',
    summary: '［対象ビルド］の性能低下と異常終了を検出し、調査手順を標準化する。',
    tags: ['CI', 'Android', 'Tombstone', 'ベンチマーク'],
    starProblem: '［変更内容］の後に発生した性能低下と異常終了を、どの条件で検出したいかを書く。',
    starApproach: '基準ビルドからの許容差［ ］% と、終了時に保存するログ・シンボルの対応を書く。',
    starResult: 'GPU p95 は［ ］→［ ］ms。クラッシュの再現回数と修正後の再試験結果を書く。',
    starLearning: '［測定ばらつきと回帰を分ける再試験条件］と、調査に足りなかった情報を書く。',
    metrics: ['GPU p95 (ms)', 'クラッシュ件数 (件)'],
    reproduction: ['端末・表示周期・経路・試行回数をそろえて基準を測る。', 'CI で候補ビルドを同条件で測り、回帰判定を保存する。', '異常終了時は Tombstone と同じ Build ID のシンボルで発生箇所を調べ、修正後に再試験する。'],
    tools: [{ targetTab: 'studio', presetParams: { panel: 'xr-ci' } }, { targetTab: 'devices', presetParams: { panel: 'crash' } }],
  },
  {
    id: 'vrchat-avatar-opt', title: 'VRChat アバター PhysBone 最適化', category: 'pipeline',
    targetHeadset: 'VRChat Quest / PCVR',
    summary: '［対象アバター］の揺れものとテクスチャを整理し、性能ランクと描画負荷を改善する。',
    tags: ['VRChat', 'PhysBone', 'アバター', 'Quest', '最適化'],
    starProblem: '［対象アバター］が Quest 向けの性能ランクで［ランク］に留まり、揺れものとテクスチャで予算を超えていた。目標を［目標ランク］に置く。',
    starApproach: '影響ボーンとコライダーを［削減方針］で整理し、テクスチャを［解像度］へ統一。変更を［検証方法］で個別に比較した。',
    starResult: 'PhysBone の影響ボーン数は［変更前］→［変更後］、テクスチャ常駐量は［変更前］→［変更後］MiB になった。ランクは［変更後ランク］へ改善した。',
    starLearning: '見た目を保つには［残した揺れもの］の優先順位付けが必要だった。未確認の端末と［既知の制約］を記録する。',
    metrics: ['PhysBone 影響ボーン数', 'テクスチャ常駐量 (MiB)'],
    reproduction: ['アバターと衣装の組み合わせ、対象端末、VRChat SDK の版を固定する。', 'PhysBone 予算で影響ボーンとコライダー数を記録し、テクスチャ解像度を段階的に下げる。', '同じ視点と動作で変更前後の容量・ランク・見た目を比較する。'],
    tools: [{ targetTab: 'calculators', presetParams: { panel: 'physbone-budget' } }, { targetTab: 'calculators', presetParams: { panel: 'vrchat-upload-preflight' } }],
  },
  {
    id: 'vrchat-world-render', title: 'VRChat ワールド描画・ライティング最適化', category: 'graphics',
    targetHeadset: 'VRChat Quest / PCVR',
    summary: '［対象ワールド］の描画とライティングを計測し、Quest と PC の予算内へ収める。',
    tags: ['VRChat', 'World', 'DrawCall', 'ライトマップ', 'Occlusion'],
    starProblem: '［対象ワールド］で描画と影の負荷が高く、Quest の目標［目標値］を超えていた。維持する見せ場を［条件］として決める。',
    starApproach: 'ライトマップの解像度を［設定］にし、オクルージョンとバッチを［手法］で整理。ミラーと透明物を［比較条件］で検証した。',
    starResult: 'ドローコールは［変更前］→［変更後］、ライティング予算は［変更前］→［変更後］ms になった。見た目の差は［確認方法］で評価した。',
    starLearning: '削減した数値だけでなく［見せ場の維持］と［計測のばらつき］を説明する必要があった。未検証の［シーン条件］を残す。',
    metrics: ['ドローコール', 'ライティング負荷 (ms)'],
    reproduction: ['ワールドのアセット、ライト設定、対象端末と VRChat SDK の版を固定する。', '描画・Occlusion 予算とライティング予算で変更前の値を記録する。', '同じ視点と人数で変更後を測り、スクリーンショットと負荷を比較する。'],
    tools: [{ targetTab: 'calculators', presetParams: { panel: 'world-render-budget' } }, { targetTab: 'calculators', presetParams: { panel: 'world-lighting-budget' } }],
  },
  {
    id: 'vrchat-udon-audio', title: 'VRChat Udon 同期 ＆ 空間オーディオ最適化', category: 'pipeline',
    targetHeadset: 'VRChat PCVR',
    summary: '［対象ワールド］の Udon 同期と音声処理を、人数が増えても予算内に収める。',
    tags: ['VRChat', 'UdonSharp', 'UdonSynced', 'Audio', 'SpatialAudio'],
    starProblem: '［対象ワールド］で参加者［人数］人のとき同期更新と音声処理が重なり、目標［目標値］を超えていた。',
    starApproach: 'UdonSynced を［Manual か Continuous か］に分け、更新頻度を［間隔］へ制限。音源の距離減衰とボイス設定を［条件］で見直した。',
    starResult: 'Udon 同期帯域は［変更前］→［変更後］kbps、音声の処理負荷は［変更前］→［変更後］になった。遅延は［計測方法］で確認した。',
    starLearning: '同期と音声を別々に測ると［原因の切り分け］ができた。大人数での［未確認条件］を既知の制約に残す。',
    metrics: ['Udon 同期帯域 (kbps)', '音声処理負荷 (ms)'],
    reproduction: ['ワールドの Udon スクリプト、参加人数、送信間隔、音源数を固定する。', 'Udon 同期帯域とオーディオ予算で変更前の値を記録する。', '同じ人数と位置関係で変更後を測り、同期遅延と聞こえ方を比較する。'],
    tools: [{ targetTab: 'calculators', presetParams: { panel: 'udon-sync-budget' } }, { targetTab: 'calculators', presetParams: { panel: 'vrchat-audio-budget' } }],
  },
  {
    id: 'vrchat-memory-preflight', title: 'VRChat メモリ・DL 容量 ＆ 公開プリフライト', category: 'pipeline',
    targetHeadset: 'VRChat Quest / PCVR',
    summary: '［対象アセット］の常駐メモリとダウンロード容量を測り、公開前の項目を点検する。',
    tags: ['VRChat', 'VRAM', 'AssetBundle', 'Upload', 'Preflight'],
    starProblem: '［対象アセット］のメモリとダウンロード容量が［予算］を超え、公開前チェックでも［未確認項目］が残っていた。',
    starApproach: 'テクスチャとメッシュの容量を［削減方法］で整理し、AssetBundle の展開量を再計算。公開プリフライトで［確認項目］を順に検証した。',
    starResult: '常駐メモリは［変更前］→［変更後］MiB、ダウンロード容量は［変更前］→［変更後］MiB になった。未確認項目は［件数］まで減った。',
    starLearning: '配布サイズと展開後の VRAM は別物だった。［対象外の端末］と［残った制約］を公開前に明記する。',
    metrics: ['常駐メモリ (MiB)', 'ダウンロード容量 (MiB)'],
    reproduction: ['アセットの構成、圧縮設定、対象プラットフォームと SDK の版を固定する。', 'メモリ・DL 容量予算と公開プリフライトで変更前の項目を記録する。', '同じ手順でビルドし、変更後の容量とプリフライト結果を比較する。'],
    tools: [{ targetTab: 'calculators', presetParams: { panel: 'vrchat-memory-budget' } }, { targetTab: 'calculators', presetParams: { panel: 'vrchat-upload-preflight' } }],
  },
]
