export type WorkspaceTab = 'dashboard' | 'calculators' | 'lab' | 'studio' | 'devices' | 'academy' | 'portfolio'
export type PresetValue = string | number | boolean
export interface DeepLink {
  targetTab: WorkspaceTab
  presetParams: Readonly<Record<string, PresetValue>>
}
export interface Track { id: string; title: string; shortTitle: string }
export const TRACKS = [
  { id: 'optics', title: '光学・知覚', shortTitle: '光学' },
  { id: 'spatial', title: '3D 空間数学・4 座標系', shortTitle: '空間数学' },
  { id: 'graphics', title: 'VR グラフィックスと Tile-Based GPU 最適化', shortTitle: 'GPU' },
  { id: 'pipeline', title: 'OpenXR・Unity・Unreal・Blender 実装パイプライン', shortTitle: '実装' },
  { id: 'ux', title: 'VR UX と酔い対策', shortTitle: 'VR UX' },
  { id: 'career', title: 'VR 企業への就職・技術面接・ポートフォリオ', shortTitle: '就職実践' },
] as const satisfies readonly Track[]
export type TrackId = typeof TRACKS[number]['id']

export type LessonId = `${TrackId}-${1 | 2 | 3 | 4}`

export interface LessonSummary {
  id: LessonId
  trackId: TrackId
  title: string
  objective: string
  body: string
  exercise: string
  deepLink: DeepLink
}

function lesson(trackId: TrackId, number: 1 | 2 | 3 | 4, title: string, objective: string, body: string,
  exercise: string, targetTab: WorkspaceTab, presetParams: DeepLink['presetParams']): LessonSummary {
  const id: LessonId = `${trackId}-${number}`
  return { id, trackId, title, objective, body, exercise, deepLink: { targetTab, presetParams } }
}

export const LESSON_INDEX: readonly LessonSummary[] = [
  lesson('optics', 1, '解像度・FOV・PPD', 'H/V の平均 PPD を算出する',
    '片眼幅を片眼水平 FOV で割ると水平の平均 PPD を求められる。左右合成 FOV を混ぜると比較を誤る。レンズ歪みや視野位置で局所 PPD は変化するため、中央の実測 PPD と区別して報告する。',
    '片眼 2000 px、水平 100 度で計算し、FOV を 90 度に変更した結果を比較する。', 'calculators', { panel: 'optics', width: 2000, fovHorizontal: 100 }),
  lesson('optics', 2, 'レンダースケールと帯域', '解像度倍率から描画負荷の変化を説明する',
    '線形 1.2 倍は両軸を拡大し、ピクセル数は約 1.44 倍になる。ランタイム推奨サイズには歪み補正の余裕があり、パネル画素数と一致しない場合がある。',
    '1.0 と 1.2 の解像度と両眼 MPix/s を比較する。', 'calculators', { panel: 'optics', renderScale: 1.2 }),
  lesson('optics', 3, 'IPD と知覚スケール', '眼間距離と輻輳角の関係を説明する',
    '物理 IPD と仮想カメラ間隔がずれると世界の大きさの判断に影響する。両眼が見る中心軸上の点の輻輳角は 2 atan(IPD / (2 × 距離))。HMD の焦点距離は別の光学パラメータ。',
    '視距離 1 m で IPD を 60 mm と 70 mm に変えて輻輳角を比較する。', 'lab', { sceneId: 'stereo', distanceM: 1, ipdMm: 64 }),
  lesson('optics', 4, 'Motion-to-Photon', '遅延を工程に分解して見積もる',
    'トラッキング、CPU、GPU、コンポジタ、キュー、走査、画素応答の時間を個別に扱う。無線 PCVR では符号化・転送・復号が追加される。体感の比較には計測方法と描画条件も添える。',
    '90 Hz でキューを 1 フレーム増やし、推定遅延の差を記録する。', 'calculators', { panel: 'optics', hz: 90, queuedFrames: 1 }),
  lesson('spatial', 1, '4 座標系の基底', '前方・上方・手系・単位を変換する',
    'OpenXR は右手 Y-up で -Z 前方、Unity は左手 Y-up で +Z 前方、Unreal は左手 Z-up で +X 前方、Blender は右手 Z-up で +Y 前方。Unreal の cm 換算は位置に適用する。',
    'OpenXR の前方 1 m を全座標系へ変換し、元の座標へ戻す。', 'lab', { sceneId: 'coordinates', from: 'openxr', to: 'unreal', unrealCentimeters: true }),
  lesson('spatial', 2, 'Euler・Quat・Axis-Angle', '回転順序とジンバルロックを説明する',
    'Euler 表現は軸順に依存し、Y-X-Z では pitch が ±90 度に近づくと yaw と roll の分離が難しい。クォータニオンには表現の特異点がないが、Euler へ戻すと特異点が現れる。',
    'pitch 84 度と 89 度の警告状態を見比べ、姿勢と角度表示の差を言葉にする。', 'calculators', { panel: 'coordinates', pitch: 89 }),
  lesson('spatial', 3, 'SLERP と二重被覆', '最短経路の回転補間を実装する',
    '正規化した q と -q は同じ姿勢。内積が負なら片方の符号を反転してから補間する。角度差が非常に小さい場合は正規化線形補間で安定した値を得られる。',
    '符号反転した同一姿勢と 90 度回転の中点を比較する。', 'lab', { sceneId: 'coordinates', interpolation: 0.5 }),
  lesson('spatial', 4, 'Tracking から Grabbed まで', '親子の姿勢を順に合成する',
    '親の回転で子のオフセットを回し、その後で親の位置を加える。回転の積は順序を入れ替えると一般に異なる。トラッキング原点の再設定や掴み直しでは、どの空間でオフセットを保持したかが重要。',
    'Head を 90 度回し、Hand と Grabbed のワールド位置の変化を追う。', 'lab', { sceneId: 'coordinates', hierarchy: true, yaw: 90 }),
  lesson('graphics', 1, 'フレーム予算とボトルネック', 'Hz を ms に変換して p95 を比較する',
    '90 Hz の 1 フレームは約 11.11 ms。CPU と GPU は並走することがあり、各 p95 とコンポジタ落ちを並べて原因を絞る。平均 FPS が高くても周期的なスパイクは体験に出る。',
    '72 Hz と 90 Hz の予算を比較し、GPU p95 12 ms の影響を説明する。', 'calculators', { panel: 'frame-budget', hz: 90, gpuMs: 12 }),
  lesson('graphics', 2, 'Tile-Based GPU とオーバードロー', '透過レイヤーのコストを観測する',
    'タイルベース GPU は画面を分割してタイルメモリを活用する。透過は背面の色が必要なため重ねるほどシェーディングと帯域を消費する。GPU カウンターと解像度変更で負荷の傾向を比較する。',
    'オーバードローを 1 倍から 4 倍へ変え、画面占有率を揃えて計測する。', 'lab', { sceneId: 'gpu', overdraw: 4 }),
  lesson('graphics', 3, 'Single-Pass と MSAA 4x', '両眼描画とアンチエイリアスを検証する',
    'Single-Pass Instanced は CPU 側の描画提出を節約できる。MSAA は主に幾何エッジを滑らかにする。両眼で正しく描画されることを確認し、MSAA 1x と 4x の実機差を記録する。',
    'URP シェーダーの頂点とフラグメントで stereo マクロが使われる箇所を確認する。', 'studio', { panel: 'code', generatorId: 'urp-vr-shader' }),
  lesson('graphics', 4, 'FFR・ASW・熱安定性', '画質と実描画 Hz のトレードオフを判断する',
    'FFR は周辺部のシェーディング密度を落とす。ASW を使うと表示 Hz とアプリ描画 Hz が異なる場合があり、合成フレームには残像や変形が出る場合がある。熱が安定した後の p95 も測定する。',
    'FFR を off と high で比較し、ASW 時はアプリと表示の Hz を併記する。', 'calculators', { panel: 'frame-budget', ffr: 'high', asw: true }),
  lesson('pipeline', 1, 'OpenXR セッションと Action', '入力とフレームループの責務を説明する',
    'Action は動作の意味を表し、Interaction Profile でデバイスの入力パスへ結び付ける。READY でセッションを開始し、wait、begin、end の順にフレームを処理する。表示すべきでないフレームはレイヤーなしで終了する。',
    'Simple Controller の grip 以外の入力パスを確認し、左右の select を同じ grab Action に割り当てる。', 'studio', { panel: 'code', generatorId: 'openxr-cpp' }),
  lesson('pipeline', 2, 'Unity XRI と物理ハンド', '見た目と物理更新を分離する',
    'トラッキング姿勢を Rigidbody が追う場合、FixedUpdate で速度を制限して急激な衝突を抑える。XRGrabInteractable の Movement Type は接触の実在感と追従遅延を比較して選ぶ。',
    'Physics Hand と Grab のテンプレートで Rigidbody の役割を比較する。', 'studio', { panel: 'code', generatorId: 'unity-xri', xriVariant: 'physics-hand' }),
  lesson('pipeline', 3, 'Blender から Unreal へのアセット受け渡し', 'FBX のスケール・ルート・ライトマップを監査する',
    'Blender の未適用・非一様・負スケール、Armature のルート名、cm 換算の二重適用、UV2 の有無を確認する。UV2 が存在しても重複や余白は別途検証する。',
    '監査アドオンを確認し、1 m の基準モデルが UE 上で 100 cm になるか検証する。', 'studio', { panel: 'code', generatorId: 'blender-bridge' }),
  lesson('pipeline', 4, 'Unreal のモバイルと PCVR 設定', 'ターゲット別に描画パスを選んで検証する',
    'Quest では Mobile Forward、Mobile Multi-View、Mobile HDR と MSAA の組合せを確認する。PCVR では Forward Shading と Instanced Stereo の組合せを計測する。設定ファイルの値に加え端末側の実効設定を記録する。',
    'Quest と PCVR の DefaultEngine.ini を比較し、実機で確認する CVar を列挙する。', 'studio', { panel: 'code', generatorId: 'unreal-vr-bridge' }),
  lesson('ux', 1, '感覚不一致と移動方式', '酔いの要因を移動と描画に分ける',
    '視覚が加速を示す一方で前庭感覚が静止を示すことがある。テレポートと連続移動を選べるようにし、頭部追従の遅延とフレーム落ちを独立して点検する。',
    '連続移動とテレポートを同一フレーム時間で診断し、優先度の違いを調べる。', 'calculators', { panel: 'comfort', locomotion: 'smooth', speedMps: 2.2 }),
  lesson('ux', 2, '旋回とビネット', '利用者が調整できる対策を設計する',
    'スナップターンは追加の視覚回転を短くし、ビネットは移動時の周辺オプティックフローを減らす。強いビネットは周辺認識を妨げるため、設定で強度と有効化を選べるようにする。',
    '旋回方式とビネット量を変え、同じ速度で見え方を比較する。', 'lab', { sceneId: 'locomotion', rotation: 'snap', vignettePercent: 50 }),
  lesson('ux', 3, 'VR ユーザビリティ試験', '安全とアクセシビリティを含む試験を設計する',
    '座位・立位、利き手、到達範囲、停止方法を確認する。事前に中止条件を共有し、疲労や不快感を記録する。試験結果には参加者数、機種、試行時間、入力モードを添える。',
    '停止操作と利き手切替を含む 3 項目の試験計画を添付する。', 'portfolio', { panel: 'artifacts', category: 'ux' }),
  lesson('ux', 4, '酔いの再現と改善の優先順位', 'フレーム落ちと人工移動を切り分ける',
    '同じ経路・速度・機種でフレーム時間を測り、次に描画条件を固定して移動方式を比較する。スコアは設計時の目安として使い、同意を得たユーザー試験で判断する。',
    '遅延を 20 ms と 40 ms に設定し、改善リストが変わる理由を説明する。', 'calculators', { panel: 'comfort', motionToPhotonMs: 40 }),
  lesson('career', 1, 'XR 職種と検証可能なスキル', '志望職種に対応する証拠を選ぶ',
    '2025〜2026 年向けの応募では、職種募集要項と作品の検証記録を対応付ける。クライアント開発なら入力とフレーム時間、技術アートならアセットパイプライン、ソーシャル VR なら同期と端末差を示す。',
    '志望職種を一つ選び、必要な検証の不足をチェックリストで探す。', 'dashboard', { panel: 'checklist' }),
  lesson('career', 2, 'STAR と本人の担当範囲', '再現性のある作品説明を書く',
    '課題、アプローチ、結果、学びを分けて書く。自作範囲・外部アセット・チームの担当を明記し、結果には測定機種と条件を添える。',
    'サンプルの STAR を読み、同じ形式で自分の技術判断と計測値を記録する。', 'portfolio', { panel: 'star' }),
  lesson('career', 3, '技術面接の比較実験', '仮説を一つずつ検証する説明を行う',
    'GPU p95 上昇なら、解像度と透過のどちらか一つを切り替える。計測条件と期待結果を先に説明し、仮説が外れた場合の次の切り分けも準備する。',
    'フレーム時間の Before/After と再現手順をベンチマークに保存する。', 'calculators', { panel: 'frame-budget', hz: 72 }),
  lesson('career', 4, '提出リポジトリとデモ', '第三者が再現できる提出物に整える',
    'README に起動手順、対応機種、既知の制約、数値の比較、本人の担当とライセンスを明記する。デモを短くし、技術判断と実機結果が確認できる位置に添付する。',
    '提出用プレビューを開き、第三者がリンクと手順だけで検証できるか確認する。', 'portfolio', { panel: 'export', format: 'github' }),
]
