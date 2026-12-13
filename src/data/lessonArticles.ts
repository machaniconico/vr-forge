import type { LessonId } from './curriculumIndex'

export interface CodeExample {
  language: string
  bad: { code: string; explanation: string }
  good: { code: string; explanation: string }
}
export interface LessonArticle {
  intro: string
  pitfall: { title: string; scenario: string; cause: string; mitigation: string }
  codeComparison: CodeExample
  formulaOrDiagram: readonly { label: string; value: string }[]
  checkPoints: readonly [string, string, string]
  references: readonly { title: string; url: string }[]
}

const openxr = { title: 'Khronos OpenXR 1.1 仕様書', url: 'https://registry.khronos.org/OpenXR/specs/1.1-khr/html/xrspec.html' }
const unity = { title: 'Unity 6 XR シェーダーの Single-Pass Instancing', url: 'https://docs.unity3d.com/6000.0/Documentation/Manual/SinglePassInstancing.html' }
const urp = { title: 'Unity URP の Render Graph', url: 'https://docs.unity3d.com/6000.0/Documentation/Manual/urp/render-graph.html' }
const meta = { title: 'Meta Horizon OS のフレーム落ちと復旧', url: 'https://developers.meta.com/vr/documentation/unity/os-missed-frames/' }
const appSw = { title: 'Meta Application SpaceWarp 開発ガイド', url: 'https://developers.meta.com/vr/documentation/native/android/mobile-asw/' }
const epic = { title: 'Epic XR Best Practices', url: 'https://dev.epicgames.com/documentation/en-us/unreal-engine/xr-best-practices-in-unreal-engine' }
const blender = { title: 'Blender FBX Import / Export', url: 'https://docs.blender.org/manual/en/latest/addons/import_export/scene_fbx.html' }
const xri = { title: 'Unity XR Interaction Toolkit 3.1', url: 'https://docs.unity3d.com/Packages/com.unity.xr.interaction.toolkit@3.1/manual/index.html' }
const access = { title: 'W3C XR Accessibility User Requirements', url: 'https://www.w3.org/TR/xaur/' }
const github = { title: 'GitHub README の公式ガイド', url: 'https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/customizing-your-repository/about-readmes' }
const vision = { title: 'Apple Vision Pro 技術仕様', url: 'https://www.apple.com/apple-vision-pro/specs/' }

function article(
  intro: string,
  [title, scenario, cause, mitigation]: readonly [string, string, string, string],
  [language, bad, problem, good, improvement]: readonly [string, string, string, string, string],
  parameters: readonly (readonly [string, string])[],
  checkPoints: LessonArticle['checkPoints'],
  ...references: LessonArticle['references']
): LessonArticle {
  return {
    intro, pitfall: { title, scenario, cause, mitigation },
    codeComparison: { language, bad: { code: bad, explanation: problem }, good: { code: good, explanation: improvement } },
    formulaOrDiagram: parameters.map(([label, value]) => ({ label, value })),
    checkPoints, references,
  }
}

export const LESSON_ARTICLES = {
  'optics-1': article(
    'ダッシュボードの文字が読みにくいとき、候補機種のパネル解像度を並べるだけでは原因を特定できません。まず片眼・同軸の視野角で公称平均を計算し、次に実機で中央と周辺の可読性を記録します。字の角度サイズを揃えると、UI と光学系の影響を分けて説明できます。',
    ['両眼合成 FOV で片眼の幅を割る', '片眼 2,000 px / 100° の機種が、合成 120° を使った表では 16.67 px/° と報告された。片眼平均は 20 px/°。', '片眼幅と左右合成角の測定範囲が異なっていた。さらに中心のピーク PPD を平均との比較に使っていた。', '視野角の出所、軸、対象眼を列に持たせる。装着位置と IPD を固定し、中央と水平方向 20° の文字チャートを別々に記録する。'],
    ['javascript', 'const ppd = eyeWidth / combinedFov;', '左右の重なりを含む角度で片眼を割っている。', 'const ppdH = eyeWidth / eyeFovH;\nconst ppdV = eyeHeight / eyeFovV;', '両軸を個別に扱い、同じ眼の画素と角度を組にする。入力は正の度数として検証する。'],
    [['水平平均', 'PPDₕ = Wₑᵧₑ / FOVₕ'], ['視野角', '片眼水平角 = atan(rightTan) − atan(leftTan)。結果を度に変換'], ['測定記録', '装着位置、視野内位置、文字サイズ（°）、解像度設定']],
    ['2,000 px / 90° と / 100° の差は？', '中央 PPD を平均値から直接求められない理由は？', '水平と対角の FOV しかない場合、比較表に何を記載する？'], openxr),
  'optics-2': article(
    'レンダースケールは GPU が処理する量を短時間で動かせるため、ピクセル負荷の切り分けに使えます。推奨ビューサイズ、実際のスワップチェーン、表示パネルの三つを記録すると、画質を変える設定がどこに作用したか追跡できます。',
    ['倍率と画素数を混同する', '1.0 → 1.2 に変更したキャプチャで総画素が 44% 増え、GPU p95 が 8.4 → 11.2 ms に上昇した。', '縦横に倍率が適用され、フラグメント処理と画像の読み書きが増えた。CPU 提出数は変化しなかった。', '動的解像度を固定して 0.8 / 1.0 / 1.2 を同じ経路で比較する。スワップチェーンの実寸とメモリ転送量も採取する。'],
    ['javascript', 'const pixelCount = width * height * scale;', '線形倍率を画素数に一度だけ掛けている。', 'const w = Math.round(width * scale);\nconst h = Math.round(height * scale);\nconst pixelCount = w * h * eyes;', '軸ごとにサイズを確定し、描画する眼数も含める。実機でのアラインメントはキャプチャで確認する。'],
    [['画素面積', 'A(s) ≈ A(1) × s²'], ['描画レート', 'MPix/s = W × H × 眼数 × Hz / 1,000,000'], ['比較条件', 'FFR、MSAA、表示 Hz、経路を固定']],
    ['線形倍率 0.8 で面積は何%になる？', 'パネルより大きい推奨ビューを要求する理由は？', '解像度を下げても GPU 時間が変わらない場合、次に何を測る？'], openxr, urp),
  'optics-3': article(
    '現実の大きさを再現するトレーニングや MR では、IPD とワールド単位のミスが奥行き判断に影響します。ランタイムの左右 View を使い、コンテンツ側は 1 m の参照物で校正します。投影の左右非対称も維持します。',
    ['左右 View を固定値で上書きする', '視距離 1 m で 60 mm と 70 mm を比較すると輻輳角は約 3.44° と 4.01°。固定 64 mm 実装では利用者ごとの View が消えた。', 'HMD の物理調整とゲーム内原点のスケール補正を一つのカメラ間隔に押し込んだ。', '予測表示時刻の View を使う。検証時は基準物と眼位置を同じ座標系で出力し、焦点距離は別に記録する。'],
    ['cpp', 'left.position.x = -0.032f;\nright.position.x = 0.032f;', '実機の View ポーズを一律の間隔に置き換えている。', 'const XrView& view = views[eye];\nrenderView(view.pose, view.fov);', 'xrLocateViews の有効フラグを確認した結果から、眼ごとの姿勢と投影範囲を渡す。'],
    [['中心軸上の輻輳角', 'θ = 2 atan(IPD / (2d))'], ['単位', '64 mm = 0.064 m'], ['観測対象', '物理 IPD、仮想 View 間隔、実物 1 m、焦点距離']],
    ['距離を 2 倍にすると輻輳角はどう変化する？', '虚像の焦点距離は IPD だけで変わる？', '片眼ごとの FOV を維持する理由は？'], openxr, vision),
  'optics-4': article(
    '視線に映像が遅れるとき、アプリのフレーム時間だけでは改善先を決められません。トラッキング採取から発光までのイベントを分解し、ランタイムのタイムスタンプと高速度カメラ計測を突き合わせます。無線ではエンコードと復号のキューも対象です。',
    ['平均 FPS だけで遅延を報告する', '同じ 90 Hz 表示でもキューが 1 フレーム増え、単純モデルの遅延が 24 → 35.11 ms になった。', '同じ更新頻度で安定していても、フレームが表示されるまでの深さが変化していた。', 'カメラと光学マーカーを同時に撮り、入力時点から所定の画面位置が変化するまでを記録する。予測や非同期工程があるため、単純合計は推定と明記する。'],
    ['javascript', 'const latencyMs = 1000 / hz;', '更新間隔だけを遅延として扱っている。', 'const estimateMs = measuredPipelineMs + queuedFrames * 1000 / hz;', '同じ工程を二重計上しないよう、キュー手前までの区間と追加待ちを分ける。'],
    [['周期', 'T = 1,000 / Hz（ms）'], ['例', '90 Hz で追加キュー 1 枚 ≈ 11.11 ms'], ['実測条件', '画面位置、カメラ fps、トラッキング入力、無線経路']],
    ['同じ FPS で遅延が異なる例を説明できる？', '無線伝送で増える工程を三つ挙げられる？', '実測と推定をどう区別して提出する？'], openxr, meta),
  'spatial-1': article(
    'データを別エンジンへ移したとき、前方だけを直すと、モデルの法線や回転が後から破綻します。まず三つの基底ベクトルと単位を表にし、回転と位置を別々に往復試験します。負の行列式を持つ基底変換ではメッシュの面向きも確認します。',
    ['位置だけ cm へ変換し忘れる', 'OpenXR の前方 1 m が UE で 1 cm に見え、掴み判定が対象の横を通過した。逆変換でも 100 倍の差が残った。', '軸マッピングと単位変換が別々の呼び出し側に散っていた。', '境界アダプターで m→cm を一度だけ適用し、前・上・右と非対称メッシュで往復試験する。回転は B R B⁻¹ を使用する。'],
    ['cpp', 'return Vec3(p.x, p.y, p.z);', '前方軸と上方軸が一致せず、メートルがセンチとして扱われる。', 'return Vec3(-p.z, p.x, p.y) * 100.0f;', 'OpenXR の前・右・上を UE の X・Y・Z に対応付ける。方向ベクトルには 100 倍を適用しない。'],
    [['位置変換', 'pUE = 100 B pXR'], ['回転変換', 'RUE = B RXR B⁻¹'], ['基準ベクトル', 'OpenXR (0, 0, −1) m → UE (100, 0, 0) cm']],
    ['OpenXR の上と右は UE の何軸？', '回転に 100 倍を適用できない理由は？', '反射で面の winding はどうなる？'], openxr, epic),
  'spatial-2': article(
    '自由に姿勢を変える手首や頭部で、Euler 角を毎フレーム読み書きすると分岐境界で跳ねることがあります。内部はクォータニオンで合成し、デバッグ表示だけで Euler 角を求めます。軸順とローカル／ワールド軸も契約に含めます。',
    ['表示角の差をそのまま速度にする', 'ログで yaw が 179° → −179°。生の引き算は −358° を返し、速度クランプが誤発火した。', '角度表示のラップと、実際の姿勢差を同じ値として扱った。pitch が 90° 付近だと Euler 分解自体も安定しない。', '相対クォータニオンから角度差を取り、必要な軸だけ符号を求める。単軸 UI では周期差分を使う。'],
    ['csharp', 'float angle = next.eulerAngles.y - prev.eulerAngles.y;', 'ラップ点や Euler の特異点で大きな差が出る。', 'float angle = Quaternion.Angle(prev, next);\nfloat degPerSecond = angle / deltaSeconds;', '姿勢差として最小角を扱う。符号付きの旋回が必要なら、定義した回転軸を使って別途求める。'],
    [['相対回転', 'qΔ = inverse(qprev) × qnext'], ['角速度の大きさ', 'ω = angle(qΔ) / Δt'], ['Euler ログ', '単位と軸順を記載']],
    ['179° → −179° の実際の角度差は？', 'クォータニオンから Euler に戻すと何が再発する？', '掛け順を変えると何が変わる？'], openxr, xri),
  'spatial-3': article(
    '同じ位置に手を置いているのに補間中だけ手首が回る場合、入力されたクォータニオンの符号を確認します。姿勢トラッカーや通信の値が符号を保つとは限りません。正規化、半球補正、近接姿勢の分岐を補間器に集約します。',
    ['同じ姿勢の符号反転で長回りする', 'q と −q の間を補間した t=0.5 で手首が 180° 反転、またはゼロ除算で無効姿勢になった。', 'SO(3) の同じ回転を S³ の別点として扱った。内積 −1 付近では sin(θ) が小さくなる。', '内積が負なら終点を反転し、1 に近いときは正規化線形補間へ切り替える。t=0/0.5/1 と符号反転入力を同時に試験する。'],
    ['cpp', 'float theta = acos(dot(a, b));\nreturn weightedSlerp(a, b, theta, t);', '反対符号とほぼ同一姿勢に対する分岐がない。', 'a = normalize(a);\nb = normalize(b);\nif (dot(a, b) < 0) b = -b;\nfloat d = clamp(dot(a, b), 0.f, 1.f);\nreturn d > 0.9995f ? normalize(lerp(a, b, t))\n                   : weightedSlerp(a, b, acos(d), t);', '非ゼロの有限な入力を前提に、同じ半球で安定した重みを計算する。weightedSlerp の重みは下記の通り。'],
    [['半球補正', 'a·b < 0 なら b ← −b'], ['球面重み', '(sin((1−t)θ) a + sin(tθ) b) / sin θ'], ['近接判定', 'a·b > 0.9995 → nlerp']],
    ['q と −q が同じ姿勢であることを試験するには？', '近接時に nlerp を使う数値上の理由は？', '通信の補間時刻と描画時刻はどこで揃える？'], openxr, xri),
  'spatial-4': article(
    '掴んだ道具が頭を回すと公転するなら、どの空間でオフセットを保存したかを辿ります。手と頭は通常、同じ Tracking 原点の兄弟です。掴み座標を手のローカルに保存すれば、リセンターのたびに物体のオフセットを作り直す必要がなくなります。',
    ['Head の変換を Hand に二重適用する', 'Head を 90° 回しただけで、静止した手から道具が 42 cm 離れた。', 'Tracking 空間の Hand に Head の回転を重ね、さらにワールド空間の掴み位置をローカル値として使用した。', '取得時に world→hand へ逆変換し、更新時に一度だけ hand→world へ戻す。再原点化の前後で relative pose を比較する。'],
    ['csharp', 'offset = objectPose.position - hand.position;\nitem.position = hand.position + hand.rotation * offset;', 'ワールド差分を手のローカル値として回している。', 'offset = hand.InverseTransformPoint(item.position);\nlocalRotation = Quaternion.Inverse(hand.rotation) * item.rotation;\nitem.SetPositionAndRotation(hand.TransformPoint(offset),\n                           hand.rotation * localRotation);', '掴んだ瞬間にローカル変換を保存する。物理所有の Rigidbody には目標姿勢として渡す。'],
    [['変換の流れ', 'Tworld,grab = Tworld,tracking × Ttracking,hand × Thand,grab'], ['初回取得', 'Thand,grab = inverse(Tworld,hand) × Tworld,grab'], ['テスト', '頭部のみ旋回、原点再設定、両手切替']],
    ['Head と Hand が兄弟ならどちらの親を使う？', '取得時に inverse が必要なのはなぜ？', 'リセンター後に保持すべき pose は？'], openxr, xri),
  'graphics-1': article(
    'フレーム落ちを直す最初の仕事は締切を落とした工程の特定です。CPU の実作業と GPU 待機を区別し、同じフレーム ID でアプリとコンポジタを照合します。p95 は持続負荷、p99 と連続落ちは短い停止の把握に使います。',
    ['CPU と GPU の p95 を足して判断する', '90 Hz で CPU 実作業 5.3 ms、GPU p95 12.0 ms。合計 17.3 ms とだけ記録し、CPU だけを短縮しても落ち率 8% は改善しなかった。', 'CPU と GPU の並列実行を無視し、GPU の締切超過を個別に見ていなかった。', '同じ区間の CPU、GPU、コンポジタと期限落ちを並べる。解像度だけ変更し、GPU に感度があるか検証する。'],
    ['javascript', 'const frameMs = p95(cpu) + p95(gpu);', '別々の分位点の和は測定されたフレーム時間ではない。', 'const budgetMs = 1000 / displayHz;\nreport({ cpuP95: p95(cpuBusy), gpuP95: p95(gpu),\n         missed: frames.filter(f => f.missedDeadline).length, budgetMs });', 'CPU 実作業と GPU を分け、締切判定にはランタイムの結果を使う。'],
    [['表示周期', '1,000 / 90 ≈ 11.11 ms'], ['集計', 'p95 は昇順の ceil(0.95 × N) 番など定義を固定'], ['測定注意', 'CPU/GPU 並走、アプリ締切、コンポジタ締切を区別']],
    ['72 Hz と 90 Hz の周期は？', 'CPU wait が長いとき CPU が原因と即断できない理由は？', 'シェーダー負荷と描画提出負荷の切り分けは？'], meta, epic),
  'graphics-2': article(
    '海面を覆う霧やパーティクルでは画面占有率を優先して調べます。GPU がタイル内に深度とカラーを保持できる条件を保つと外部メモリ転送を減らせます。透明物を重ねる描画と、途中で画像を読み戻す処理は別々に計測します。',
    ['MSAA カラーを途中で Blit する', 'Quest 3 相当、MSAA 4x の模擬キャプチャで全画面コピー追加後の GPU p95 が 9.1 → 13.9 ms。タイルの store/resolve イベントが増えた。', '後続のパスがカラーをテクスチャとして要求し、複数サンプルの解決と外部メモリへの書き出しが発生した。', 'コピーを必要とする効果を一つずつ停止し、描画パスと転送カウンターを照合する。霧が材質で評価できる場合は同じ描画で合成する。'],
    ['hlsl', 'half4 fog = SampleFullscreenCopy(uv);\nreturn lerp(sceneColor, fog, opacity);', '色コピーを要求する設計のため転送が増える。', 'half fogAmount = 1.0h - exp2(-density * viewDistance);\nreturn half4(lerp(litColor, fogColor, saturate(fogAmount)), 1.0h);', '不透明材質で距離霧を評価できる場面では追加の画面サンプルを削除できる。透明物の順序と見た目は再検証する。'],
    [['帯域の一次近似', '両眼 W×H×2 × bytes/pixel × 読み書き回数 × Hz'], ['透明負荷', '覆う画素数 × 重なるレイヤー数 × シェーダー負荷'], ['切り分け', 'コピーのみ無効 → レイヤーのみ削減 → 解像度変更']],
    ['描画回数が同じでも帯域が増えるのはなぜ？', '4x MSAA で追加コピーが高くなる条件は？', '重なる透明面と全画面コピーを別々に測るには？'], urp, epic),
  'graphics-3': article(
    '片眼が黒い、右眼だけテクスチャがずれるといった症状を MSAA の画質問題と混ぜると復旧が遅れます。まず Multi-Pass と Single-Pass を同じ材質で比較し、インスタンス ID、出力された眼インデックス、配列スライスの三段を確認します。',
    ['画面テクスチャを常に左眼から読む', '両眼ターゲットが 2 スライスのキャプチャで、右眼の輪郭を左眼から読んで約 30 px ずれた。Multi-Pass では再現しなかった。', '頂点から眼の情報を伝えず、フラグメントで通常の 2D テクスチャを読んでいた。', 'varyings に stereo フィールドを追加し、頂点入力 ID と眼インデックスを初期化する。XR 対応テクスチャ宣言とサンプラーで両スライスを確認する。'],
    ['hlsl', 'Varyings vert(Attributes v) {\n    Varyings o;\n    o.positionCS = TransformObjectToHClip(v.positionOS);\n    return o;\n}\nhalf4 frag(Varyings i) : SV_Target { return SAMPLE_TEXTURE2D(_Source, sampler_Source, i.uv); }', 'インスタンス ID、ステレオ情報、配列スライス選択が欠けている。', 'Varyings vert(Attributes v) {\n    Varyings o = (Varyings)0;\n    UNITY_SETUP_INSTANCE_ID(v);\n    UNITY_INITIALIZE_VERTEX_OUTPUT_STEREO(o);\n    o.positionCS = TransformObjectToHClip(v.positionOS);\n    o.uv = v.uv;\n    return o;\n}\nhalf4 frag(Varyings i) : SV_Target {\n    UNITY_SETUP_STEREO_EYE_INDEX_POST_VERTEX(i);\n    return SAMPLE_TEXTURE2D_X(_Source, sampler_Source, i.uv);\n}', 'Attributes に UNITY_VERTEX_INPUT_INSTANCE_ID、Varyings に UNITY_VERTEX_OUTPUT_STEREO、グローバルに TEXTURE2D_X(_Source) を宣言する。'],
    [['眼の引き渡し', 'Instance ID → 頂点出力 → Fragment の眼 ID → XR 配列サンプル'], ['検証マトリクス', '左右眼 × Multi-Pass/SPI × MSAA 1x/4x']],
    ['頂点側の眼情報とピクセル側の眼情報の受け渡しは？', 'MSAA で改善するエッジは何か？', '左右の描画を区別する試験色はどこで選択する？'], unity, urp),
  'graphics-4': article(
    'FFR は周辺のシェーディング量を、AppSW は実描画の提出頻度を変えます。どちらもアプリタイミングを改善できる一方、周辺文字や遮蔽境界の品質が変わります。冷間起動と温度安定後を分け、両方の採否を判断します。',
    ['表示 Hz をアプリ実描画 FPS として扱う', '90 Hz 表示を維持したがアプリは 45 FPS、10 分後に GPU p95 は 16.6 → 23.4 ms となり補間の乱れが増えた。', 'アプリ更新と合成表示を同じ値で集計し、熱安定後の予算超過とモーションベクタ欠けを見逃した。', '実描画 FPS、合成率、GPU 時間、クロックを同時記録する。半透明と遮蔽解除部に破綻がある場合は native cadence を優先して負荷を削る。'],
    ['javascript', 'report({ fps: displayHz });', '合成と実際のアプリ描画を区別できない。', 'report({ displayHz, appFps, synthesizedPercent, gpuP95Ms,\n         elapsedMinutes, gpuClockMHz });', '実描画、合成、熱の代理指標を時系列で突き合わせられる。'],
    [['90 Hz の周期', 'native ≈ 11.11 ms、45 FPS app ≈ 22.22 ms'], ['AppSW 入力', 'カラー、深度、モーションベクタ'], ['品質確認', '周辺文字、急旋回、透明、遮蔽境界']],
    ['FFR を強めて効果が薄い場合、何が律速か？', '回転補正と AppSW は何を補う？', '低温時と温度安定後の結果をどう比較する？'], meta, appSw),
  'pipeline-1': article(
    'ヘッドセットを外す、システム UI を表示する、再装着するといった遷移は通常操作です。入力フォーカスとセッション稼働を別の状態として扱い、グラブの解除とフレームループ継続を両立させます。',
    ['フォーカス喪失で停止や再初期化を行う', 'メニュー表示 300 ms の間に 27 回の表示周期をまたぎ、アプリ再開時に両手の保持状態が残った。', 'VISIBLE へ戻っただけでセッション終了と判断した一方、以前の Action 状態を握り続けた。', 'READY/STOPPING だけで開始・終了を行う。フォーカス外では入力を無効化し、稼働中は wait/begin/end の対を維持する。'],
    ['cpp', 'if (state != XR_SESSION_STATE_FOCUSED)\n    xrEndSession(session);', 'STOPPING 以外で不正に終了し、VISIBLE と休止を混同している。', 'if (state == XR_SESSION_STATE_READY) beginSession();\nif (state != XR_SESSION_STATE_FOCUSED) releaseInteractions();\nif (state == XR_SESSION_STATE_STOPPING) endSession();\nif (running) submitFrame();', '状態遷移イベントで開始と終了を一度だけ実行し、submitFrame 内では shouldRender が偽でもレイヤー 0 で終了する。'],
    [['フレーム', 'xrWaitFrame → xrBeginFrame → xrEndFrame'], ['入力', 'Action Set を同期し isActive を確認'], ['時刻', 'xrLocateViews は predictedDisplayTime を使う']],
    ['VISIBLE と FOCUSED の違いは？', 'shouldRender が偽のフレームをどう閉じる？', '別のコントローラーへ同じ Grab Action をどう対応付ける？'], openxr),
  'pipeline-2': article(
    '物理ハンドでは追跡ターゲットとコライダーの現在位置を分けます。ターゲットが壁の奥へ進んでも、物理ハンドは壁手前に残る必要があります。表示上の追従誤差はゴースト手などで伝え、センサーの位置は衝突解決を上書きしません。',
    ['描画更新で Rigidbody をテレポートする', '固定 50 Hz で 2 cm の壁を横切る 30 cm の入力ジャンプのうち、100 回中 31 回でコライダーが壁の反対側に出た。', '物理ステップ間で Transform を直書きし、衝突解決前に手を壁の向こうへ移した。', 'FixedUpdate で追従速度を上限付きで制御し、動的 Rigidbody の CCD と適切な Collider を使う。追跡復帰の大きな補正はスイープして合否を確認する。'],
    ['csharp', 'void Update() => transform.position = target.position;', '物理更新の間に Transform を強制して接触を壊す。', 'void FixedUpdate() {\n    Vector3 error = target.position - body.position;\n    body.linearVelocity = Vector3.ClampMagnitude(error * gain, maxSpeed);\n}', 'Unity 6 の動的 Rigidbody の位置追従例。回転と接触中の押し付け上限は別途制御し、実機で CCD を確認する。'],
    [['速度指令', 'v = clampMagnitude(kp × 位置誤差, vmax)'], ['固定更新', '50 Hz → 20 ms/step'], ['回帰検証', '壁厚、速度、追跡復帰、両手持ち、解放']],
    ['追跡 Transform と物理 Rigidbody の責務は？', 'CCD を有効にしてもテレポートを避ける理由は？', '追従遅れと接触安定性は何で測る？'], xri, openxr),
  'pipeline-3': article(
    '大量のモデルを渡すときは、書き出し前に単位、UV、LOD、コリジョンを検査して不良を入口で止めます。アーティストの修正を安全にするため、監査は読み取り専用で始め、対象名と修正候補を JSON に出します。',
    ['UV チャネル数だけで自動承認する', '二番目の UV を持つ 24 個のうち、5 個で島が重複。別の 1 m 基準モデルは二重換算で 10,000 cm になった。', 'UV2 の重複と余白を確認せず、FBX 出力とエンジンの両方で倍率を補正した。', '1 m キューブを先に UE へ通す。各 LOD のポリゴン数とバウンディング、UV2 の重複と対象解像度でのパディングを出力する。'],
    ['python', 'ok = len(obj.data.uv_layers) >= 2', '第二チャネルの存在だけを合否にしている。', 'mesh = obj.data\nif len(mesh.uv_layers) < 2:\n    issues.append((obj.name, "missing-lightmap-uv"))\nelse:\n    issues.extend(check_lightmap_uv(mesh, mesh.uv_layers[1], 128))', 'チャネルの有無と 128 px 前提の島の検査を分ける。check_lightmap_uv は重複・余白診断を返す検査関数。'],
    [['単位の基準', '1 m = 100 cm'], ['検査粒度', 'object → mesh → LOD → UV2 → collision'], ['UV', '島の重複率とライトマップ解像度での余白']],
    ['二重換算をどう検知する？', '第二 UV に許容しない重複とは？', 'LOD が揃っていても境界が跳ねるのはなぜ？'], blender, epic),
  'pipeline-4': article(
    '端末が変わると同じプロジェクトの有効な描画経路も変わります。Quest 側は Mobile Forward と Multi-View、PC 側は PC 向け Forward と Instanced Stereo をそれぞれ検証します。設定変更後は実際のパッケージで有効な CVar と左右眼の結果を保存します。',
    ['エディターの設定から実機の経路を断定する', 'PC で 90 Hz を維持した構成をモバイルへ流用すると Render Thread p95 が 7.2 → 13.5 ms。キャプチャでは両眼が別々に提出されていた。', 'ターゲット別の RHI、シェーダーの再コンパイル、Device Profile の設定上書きを確認していなかった。', 'ターゲット別の構成を作り直して再パッケージし、実機で CVar・ビュー数・MSAA・画面差分を同時に確認する。'],
    ['ini', '[/Script/Engine.RendererSettings]\nvr.InstancedStereo=True\nr.MobileHDR=True', 'PC 向けの設定をモバイルにそのまま流用している。', '[/Script/Engine.RendererSettings]\nvr.MobileMultiView=True\nr.MobileHDR=False\nr.Mobile.AntiAliasing=3\nr.MSAACount=4', 'モバイル向けの開始点。選択した UE バージョン、描画パス、RHI と端末上の実効値を確認する。'],
    [['判定軸', 'Target/Device Profile → RHI → Renderer → Stereo mode'], ['実機検証', '両眼、Render Thread p95、GPU p95、MSAA 実効値']],
    ['チェックボックスが有効でも実機で別経路になる理由は？', 'PC の Instanced Stereo と Mobile Multi-View の共通目的は？', '変更後に再パッケージする必要があるのはなぜ？'], epic, openxr),
  'ux-1': article(
    '連続移動の不快感と描画停止は別々に再現します。移動を選ぶ前に、利用者が自分で開始と停止を操作できることを確認します。頭部の生の追跡と、人工移動の速度・加速度は別の階層で制御します。',
    ['移動補間に頭部追跡も入れる', '90 Hz で頭部追従へ 3 フレーム相当の平滑化を加え、モデル上の遅延が約 33 ms 増えた。静止時の首振りでも差が出た。', '移動リグと HMD の追跡カメラに同じ平滑化を適用した。', '頭部追跡はランタイムの姿勢を保ち、オプションで人工移動の加速度だけ制御する。同じ描画条件でテレポートも比較する。'],
    ['csharp', 'head.position = Vector3.Lerp(head.position, trackedHead, 0.1f);', '物理的な頭部運動の表示を遅らせる。', 'rig.position += desiredVelocity * Time.deltaTime;\n// The XR provider drives the tracked child camera.', '人工移動を親リグに分離し、追跡は XR プロバイダーに任せる。停止入力は移動コントローラーで優先する。'],
    [['分離', '物理頭部追跡 ＋ 操作によるリグ移動'], ['比較変数', '速度、加速度、旋回、表示 Hz、落ち率'], ['検証順', '静止首振り → 同経路で移動方式比較']],
    ['静止状態でも症状が出るなら何を計測する？', '移動の開始と停止が予測可能であることをどう確認する？', '頭部とリグのどちらに移動補間を入れる？'], access, xri),
  'ux-2': article(
    '旋回を補助する設定は利用者が調整できる形にします。スナップ角が大きいと操作回数は減りますが、方向感覚を失いやすい場面があります。ビネットを移動時だけ適用すると、停止時の周辺認識を維持できます。',
    ['スティックを保持すると毎フレーム旋回する', '30° のスナップを 90 Hz で 12 フレーム連続発火させ、約 133 ms で 360° 回転した。', '入力の押下エッジと保持を区別していなかった。', 'しきい値を越えた時だけ発火し、デッドゾーンに戻ったら再武装する。左右、低速入力、解除操作を試験する。'],
    ['csharp', 'if (Mathf.Abs(x) > 0.7f) Turn(Mathf.Sign(x) * 30f);', '倒し続けている間も毎回旋回する。', 'if (Mathf.Abs(x) < 0.3f) armed = true;\nif (armed && Mathf.Abs(x) > 0.7f) {\n    Turn(Mathf.Sign(x) * snapDegrees);\n    armed = false;\n}', '再武装と作動に異なるしきい値を設け、入力ノイズで二重発火しにくくする。'],
    [['入力閾値', '作動 > 0.7、再武装 < 0.3'], ['旋回候補', '15° / 30° / 45° を操作回数と誤旋回で比較'], ['ビネット', '静止で解除、移動中の強度設定を残す']],
    ['しきい値を二種類にする理由は？', 'ビネットで減る情報と得られる利点は？', '視点方向と身体方向のどちらを移動基準にする？'], access, xri),
  'ux-3': article(
    '使いやすさ試験の成果は、参加者が中止や設定変更を自分で選べる手順と、比較できる記録にあります。座位・立位、利き手、身体で届く範囲を検証し、取りにくい操作には別経路を用意します。',
    ['途中離脱を完了者の平均で隠す', '6 人中 2 人が 4 分以内に中止。残り 4 人だけの完了時間 3.2 分を報告し、停止 UI が届かなかった事実が消えた。', '途中離脱を未観測として破棄し、座位や利き手の条件をログに残さなかった。', '同意と中止操作を先に確認し、離脱・理由・入力モードを匿名で記録する。停止や休憩の判断を自動スコアだけに委ねない。'],
    ['javascript', 'const times = trials.filter(t => t.completed).map(t => t.seconds);', '離脱とモード差が集計から消える。', 'const results = trials.map(({ mode, outcome, seconds, stopReason }) =>\n  ({ mode, outcome, seconds, stopReason }));', '完了時間と中止時点の両方を保持し、条件別の件数を提示できる。'],
    [['事前', '同意、停止経路、座位/立位、利き手'], ['観測', '完了/中止、到達失敗、操作時間、参加者数'], ['提出', '匿名の集計、既知の制約、未試験の条件']],
    ['途中離脱はどのように集計すべき？', '座位でも停止経路に到達できることをどう確かめる？', '個人データを残さず報告できる項目は？'], access),
  'ux-4': article(
    '酔いの報告を受けたときは、再現しやすい場面を短い区間に切り分けます。計測担当が先に描画と入力時系列を確認し、利用者への試験は同意と停止条件を備えた手順で行います。描画条件と移動条件を同時に変えると、改善理由を説明できなくなります。',
    ['描画品質と移動方式を同時に変更する', '元の設定で Motion-to-Photon 40 ms と連続移動、改善版で 20 ms とテレポート。どちらの変更が効いたか判別できなかった。', '比較対象が二変数以上異なり、再現経路やウォームアップも揃っていなかった。', '同じシーンで描画だけ改善した条件を作り、次に描画を固定して移動方式を比較する。少数試験は件数と限界を明示する。'],
    ['javascript', 'const candidate = { latencyMs: 20, locomotion: "teleport" };', '遅延と移動方式を同時に変える。', 'const a = { latencyMs: 40, locomotion: "smooth" };\nconst b = { ...a, latencyMs: 20 };\nconst c = { ...b, locomotion: "teleport" };', 'A/B と B/C で別の仮説を検証する。latencyMs はモデル入力であり、実機では計測値を記録する。'],
    [['試験順', '描画 A/B → 移動 B/C'], ['固定条件', '経路、照明、機種、入力、温度、試行長'], ['指標', '遅延、p95/p99、連続落ち、匿名の不快感報告']],
    ['A と C の差だけで原因を言えない理由は？', '各比較で固定する条件を三つ挙げられる？', '不快感が報告されたとき試験をどう続行・中止する？'], access, meta),
  'career-1': article(
    '採用側は技術名より、募集要項の仕事を実際に遂行できる証拠を探します。Graphics なら時間と画質、Interaction なら入力遷移や衝突、Tech Art なら作業の再現性を結びます。一つの成果にコード、手順、計測の三つがそろうと質疑で説明しやすくなります。',
    ['技術タグだけで応募の強さを判定する', '12 個の技術タグがある作品でも、応募先の 3 要件のうち、計測条件と本人のコードが結び付くのは 1 要件だけだった。', '成果物の一覧に、どの要件にどの検証証拠が対応するか記載していなかった。', '要件を一行ずつ分け、作品へのリンク、再現条件、本人の担当を記録する。空欄は次に行う実験として明示する。'],
    ['javascript', 'const ready = artifact.tags.includes("OpenXR");', '技術名の一致で検証可能性を判定する。', 'const ready = Boolean(evidence.codePath && evidence.reproduction &&\n                      evidence.measurement && evidence.ownership);', '第三者が開ける証拠と本人の責任範囲を対応付ける。'],
    [['証拠対応', '募集要件 → 判断 → 実装 → 検証記録'], ['レビュー順', '主張、再現手順、制約、本人の担当']],
    ['志望職種に必要な証拠を二つ選べる？', 'サンプルと自分の成果をどう表記する？', '一つの作品で未検証の仕事はどれ？'], github),
  'career-2': article(
    'STAR は意思決定の証拠を読み手が追うための構成です。状況と制約、担当タスク、試した変更、測定結果を分け、改善しなかった案と理由も残します。チーム成果から個人の担当を抜き出して説明できるようにします。',
    ['改善率だけを見出しにする', '「37% 改善」とだけ記載され、14.2 → 8.9 ms が GPU p95 なのか平均なのか判断できなかった。', '対象指標、分母、機種、実装担当が抜けていた。', '同じ経路・時間の Before/After と、対象機種、Hz、統計量、担当した変更を本文と同じ計測 ID に結び付ける。'],
    ['javascript', 'result = { improvement: "37%" };', '分母と意味が再構成できない。', 'result = { metric: "GPU p95 (ms)", before: 14.2, after: 8.9,\n           condition: "Quest 3 / 90 Hz / same 120 s route",\n           ownership: "fog shader and capture harness" };', '数値の解釈と再現条件を同じレコードに持たせる。'],
    [['削減率', '(14.2 − 8.9) / 14.2 ≈ 37.3%'], ['STAR', 'Situation/Task → Action → Result → Learning']],
    ['担当範囲と外部素材の帰属を説明できる？', '14.2→8.9 ms でもネイティブ 90 Hz を保証できない理由は？', '採用担当者はどの条件で追試する？'], github, meta),
  'career-3': article(
    '面接の比較実験では、観測から結論への道筋が評価されます。変更前に期待するログの差を言語化し、それが起きなかった場合の次候補を示します。ランごとのばらつきを残すと偶然の改善と区別できます。',
    ['速いランだけを採用する', 'Before 12.4 / 13.1 / 12.8 ms、After 11.6 / 13.4 / 12.5 ms。最良値だけで 0.8 ms 改善としたが熱で順序依存の差が出た。', '比較ランの順序を交互にせず、各条件の分布と測定区間を残さなかった。', '温度安定後に ABBA 等の順序で同じ区間を複数回実行し、ランごとの p95 とコンポジタ締切落ちを提示する。'],
    ['javascript', 'const gain = Math.min(...before) - Math.min(...after);', '最良ランの選択で分布と試行順が消える。', 'const comparisons = runs.map(({ variant, p95Ms, dropped, order }) =>\n  ({ variant, p95Ms, dropped, order }));', '悪化ランも含め、各条件でどれほど再現したかを評価できる。'],
    [['実験の骨格', '仮説 → 操作変数 → 予測 → 結果 → 次の仮説'], ['報告', 'ラン順、件数、温度、p95、フレーム落ち']],
    ['画面解像度を落として GPU 時間が変わらなければ次は？', '順序の偏りをどう減らす？', '外れランを除外する場合の条件は？'], meta, epic),
  'career-4': article(
    '提出物は採用側が初見の PC で再現します。依存バージョン、起動コマンド、対象機種、テストシーン、既知の制約を順に並べ、短いデモから原ログに進めるようにします。秘密情報や配布不可アセットが混ざらないことも提出前に確認します。',
    ['自分の環境だけで成功する', '5 分を想定したレビューで依存関係の解決に 18 分かかり、実行前にレビューが終了した。', 'エンジンと XR プラグインの世代、エントリーシーン、機種別の手順が揃っていなかった。', '新規ローカル環境で README の上から順に試し、確認済みのバージョンと数値のファイルを固定する。機材が無い場合は記録だけでも検証できるようにする。'],
    ['markdown', '## Demo\nOpen the project and press Play.', 'バージョンと再現入口が分からない。', '## Reproduce\n1. Open with the Unity version in ProjectVersion.txt.\n2. Load Scenes/OpticsLab and enable the target OpenXR profile.\n3. Follow captures/quest3-run.md and compare captures/before.csv with after.csv.', '依存の出所、エントリーポイント、比較用証拠までを一続きにしている。'],
    [['提出物', 'README、固定依存、記録、制約、帰属'], ['最初の確認', '新規環境での起動、リンク切れ、配布条件']],
    ['HMD がない採用担当者に何を提示する？', '何を固定して再現性を保つ？', '外部アセットを再配布できない場合の提出方法は？'], github, openxr),
} satisfies Record<LessonId, LessonArticle>
