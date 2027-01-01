import { LESSON_INDEX as LESSONS, type DeepLink, type TrackId } from './curriculumIndex'

export interface Question {
  id: string
  lessonId: string
  trackId: TrackId
  question: string
  options: readonly [string, string, string, string]
  correctIndex: number
  explanation: string
  deepLink: DeepLink
}
export interface InterviewDrill extends Question {
  scenario: string
  interviewerIntent: string
  modelAnswer: string
}

type QuizRow = readonly [string, Question['options'], number, string]
const quizRows: readonly QuizRow[] = [
  ['片眼 2000 px、片眼水平 FOV 100 度の平均水平 PPD は？', ['10', '20', '40', '200'], 1, '片眼幅を水平 FOV で割り、20 px/度となる。'],
  ['線形レンダースケール 1.2 倍のピクセル数は約何倍？', ['1.2', '2.4', '1.44', '0.83'], 2, '幅と高さが独立して 1.2 倍になる。'],
  ['同じ IPD で視距離を短くすると輻輳角は？', ['増える', '減る', '一定', '符号だけ逆になる'], 0, '近い点へ両眼を向けるほど中心方向への角度が増える。'],
  ['90 Hz で 1 フレーム待機が増すと追加遅延は約何 ms？', ['1.11', '5.56', '90', '11.11'], 3, '1000 ms を 90 で割った分だけ待機する。'],
  ['OpenXR の前方 1 m を Unreal cm で表すと？', ['(0, 0, 100)', '(100, 0, 0)', '(0, 100, 0)', '(-100, 0, 0)'], 1, 'Unreal の +X が前方で、1 m は 100 cm。'],
  ['Y-X-Z の Euler 表現でジンバルロックが近いのは？', ['yaw 20 度', 'roll 85 度', 'pitch 89 度', 'yaw 180 度'], 2, '中間軸 X の pitch が ±90 度に近づく。'],
  ['SLERP の内積が負のとき最短経路を得る処理は？', ['終点の全成分を符号反転', '両方の w だけ反転', 't を 0 に固定', '角度を常に倍にする'], 0, '反対符号のクォータニオンが同じ回転を表す性質を使う。'],
  ['子のローカル位置をワールド化する順番は？', ['親位置を足してから子だけ回す', '子位置を回さない', '親位置を逆回転する', '親回転を適用して親位置を加える'], 3, '回転が子のオフセットの方向を変える。'],
  ['周期的なフレーム落ちの切り分けに向く記録は？', ['最大 FPS', 'CPU/GPU p95 と落ち数', '起動時間だけ', 'GPU 型番だけ'], 1, '平均値に埋もれるスパイクと担当工程を把握できる。'],
  ['透過の重なりが多い場合に最初に比較する指標は？', ['IPD', 'アプリサイズ', 'フラグメント時間', '音声レイテンシ'], 2, '同じ画素を何度も処理するコストを比較する。'],
  ['Single-Pass Instanced で減らしやすいのは？', ['両目の描画提出', '物理トラッキング Hz', 'テクスチャ解像度', 'IPD の個人差'], 0, 'インスタンスを活用して両眼の処理を一度の提出にまとめる。'],
  ['ASW 利用時に表示 90 Hz と併記すべきなのは？', ['色空間だけ', '最大解像度だけ', 'プレイ時間だけ', '実アプリ描画 Hz と合成の割合'], 3, '表示更新とアプリが生成したフレームを別々に評価する。'],
  ['OpenXR で READY の後にセッションを開始する関数は？', ['xrEndFrame', 'xrBeginSession', 'xrWaitFrame', 'xrDestroySession'], 1, 'READY を受けて xrBeginSession を呼ぶ。'],
  ['Rigidbody の追従制御を適用する標準的な更新点は？', ['OnGUI', 'OnDrawGizmos', 'FixedUpdate', 'OnValidate'], 2, '物理刻みで速度と姿勢を更新して衝突と整合させる。'],
  ['UE へ 1 m アセットを渡すとき正しい長さは？', ['100 cm', '1 cm', '10000 cm', '0.01 cm'], 0, 'UE の cm ベースでは 1 m は 100 単位。'],
  ['Quest 向けで両眼をまとめるレンダリング設定は？', ['Nanite', 'Lumen', 'Temporal Upsampling', 'Mobile Multi-View'], 3, 'モバイル対応のシングルパス機能。対応条件は実機で確認する。'],
  ['連続移動による感覚不一致に対する設定は？', ['移動速度を固定して上げる', 'テレポートを選べるようにする', 'カメラロールを足す', 'IPD を強制変更する'], 1, '人工的な連続フローを避けられる選択肢になる。'],
  ['ビネットが主に抑えるものは？', ['ネット同期の遅延', 'VRAM 使用量', '周辺オプティックフロー', 'ファイル容量'], 2, '視野周辺の動きの刺激を減らす。'],
  ['試験で不快感が出た場合の最優先は？', ['試行を中止できること', '最後まで強制すること', 'スコアだけ記録', '装着時間を延ばす'], 0, '参加者がすぐ止められる操作と中止条件を最初に共有する。'],
  ['酔いの原因切り分けで適切な操作は？', ['すべての変数を変える', '端末を毎回変える', '平均だけで結論を出す', '同一経路で一つの変数を変える'], 3, '変更項目と結果を対応付けられる。'],
  ['クライアントエンジニア志望の証拠として強いのは？', ['完成画像だけ', '入力実装と実機フレーム計測', '使ったロゴ一覧', '作業時間だけ'], 1, '実装の担当範囲と評価条件を確認できる。'],
  ['チーム制作の STAR に含めたい内容は？', ['会社名だけ', '総人数だけ', '自分の対応と外部素材の境界', '結果だけ'], 2, '本人の技術判断と外部依存を読み手が区別できる。'],
  ['GPU p95 改善の比較で固定したいものは？', ['機種・シーン・走行手順', '改善対象そのもの', '結果の数値', '採用担当者'], 0, '条件を揃えると変更の効果を検証しやすくなる。'],
  ['応募用 README に適した組合せは？', ['機材の広告・受賞歴', '画像だけ', '画面・感想のみ', '対応機種・起動手順・制約・計測条件'], 3, '第三者が作品の動作と再現条件を確認できる。'],
]
export const QUIZZES: readonly Question[] = LESSONS.map((lesson, index) => {
  const [question, options, correctIndex, explanation] = quizRows[index]
  return { id: `quiz-${lesson.id}`, lessonId: lesson.id, trackId: lesson.trackId, question, options, correctIndex, explanation, deepLink: lesson.deepLink }
})

function drill(lessonId: string, scenario: string, question: string, options: Question['options'], correctIndex: number,
  interviewerIntent: string, modelAnswer: string): InterviewDrill {
  const lesson = LESSONS.find((item) => item.id === lessonId)!
  return { id: `drill-${lessonId}`, lessonId, trackId: lesson.trackId, deepLink: lesson.deepLink,
    scenario, question, options, correctIndex, interviewerIntent, modelAnswer, explanation: modelAnswer }
}
export const INTERVIEW_DRILLS: readonly InterviewDrill[] = [
  drill('optics-1', '同じ片眼解像度の 2 機種で文字の読みやすさが異なる。', '比較に何を追加する？',
    ['総ピクセルだけ', '実際の視野位置と平均・局所 PPD', 'アプリ容量', 'USB 規格'], 1,
    '光学性能とレンダリング条件を区別できるか。', '片眼の投影 FOV とレンダー解像度を揃え、同じ角寸法の文字を視野中央と周辺で比較します。平均 PPD と局所の読みやすさを別々に記録します。'),
  drill('optics-4', '無線 PCVR でアプリ GPU 時間は安定しているが、頭を振ると遅い。', '最初に切り分ける遅延は？',
    ['モデルの面数', '音量', 'ストリーミングとフレームキュー', '手の衝突'], 2,
    '描画以外の遅延を工程別に考えられるか。', '同じアプリを有線と無線で比較し、符号化、ネットワーク、復号、キューの統計を記録します。コンポジタの再投影も併記します。'),
  drill('spatial-1', 'Blender から Unreal に移した 1 m の物体が 100 m 先に出る。', '優先する確認は？',
    ['100倍換算と軸変換を段階別に確認', 'Quat の w を 100 倍', 'レイトレーシングを切る', 'IPD を変える'], 0,
    '軸と単位の責務を区別できるか。', '位置の基底変換とメートルから cm の変換を分け、FBX とインポーターのどちらが換算したか、基準キューブと前方ベクトルで確認します。'),
  drill('spatial-4', 'Grabbed が頭の回転に合わせて不自然に公転する。', '調べるべき最初の値は？',
    ['GPU 温度', 'メッシュ UV2', '音声時刻', '親子のローカルオフセットと合成順'], 3,
    'ワールド姿勢とローカル姿勢を扱えるか。', '手のワールド姿勢の逆変換で掴んだ瞬間のオフセットを保持して、更新時は Hand world × Grab local の順に合成します。'),
  drill('graphics-2', 'Quest で透過パーティクルが重なる場面だけ GPU 時間が悪化する。', 'どの A/B が有効？',
    ['端末を変える', '透過レイヤー数だけ変える', '入力モードを変える', '全マテリアルを同時に変える'], 1,
    'Tile-Based GPU のフラグメント負荷を検証できるか。', '同じ画面占有率と解像度で透過枚数を削り、GPU p95 とオーバードローを記録します。必要なら不透明化や粒子の占有率削減を個別に試します。'),
  drill('graphics-4', '最初は 90 Hz を維持するが、10 分後にドロップが増える。', '提出する比較資料は？',
    ['初回 FPS のみ', '機器の定価', '熱安定後も含むフレーム時間の推移', '平均 IPD'], 2,
    '長時間試験と温度条件を扱えるか。', '同じ装着・充電・経路条件で開始から熱が落ち着くまでの CPU/GPU p95、落ち数、クロックと温度の推移を記録します。'),
  drill('pipeline-1', '別のコントローラーで grab が反応しない。', '最初に調べるのは？',
    ['Interaction Profile と Action Binding', 'レンズ材質', 'レンダー倍率', 'アバター名'], 0,
    '入力の抽象化とランタイムのバインディングを理解しているか。', '現在の Interaction Profile、suggested bindings、action set の attach と sync、subaction path の順にログで確認します。'),
  drill('pipeline-4', 'Quest 版で右眼だけカスタムマテリアルが消える。', '最初の比較は？',
    ['Git リポジトリ名の変更', 'マイク無効化', 'メッシュの全削除', '標準材質と Multi-View 対応のシェーダー比較'], 3,
    '両眼レンダリングの設定とシェーダーを切り分けられるか。', '標準材質で右眼が描画されるか確認し、対応する Multi-View パスと eye index の使い方を調べます。実機キャプチャで両眼を比較します。'),
  drill('ux-1', 'テレポート利用者は快適で、連続移動利用者だけ不快感を訴える。', '優先して比較する案は？',
    ['速度上昇', 'テレポート選択肢と連続移動の速度上限', '強制カメラロール', 'IPD の固定'], 1,
    '利用者の選択肢と検証設計を考えられるか。', '同じ描画条件で移動方式と速度を一つずつ変更します。中止方法を明示し、不快感・所要時間・操作ミスを記録します。'),
  drill('ux-4', '周期的なスタッターに対しビネット追加を提案された。', '先に必要な情報は？',
    ['ビネットの色', '文字数', 'p95 とドロップの計測', 'アバター名'], 2,
    'レンダリング起因と移動起因を分けられるか。', '同じ経路のタイムラインから p95、落ち数、CPU/GPU のスパイクを確認します。安定化してからビネットの効果を試します。'),
  drill('career-2', '面接官に「チームの中で何を担当しましたか」と聞かれた。', '具体的な答えは？',
    ['自分が変更した箇所・判断・測定結果を示す', '成果物全体を自作と説明', 'ロゴを見せる', '全員の氏名だけ挙げる'], 0,
    '本人の技術判断を具体的に説明できるか。', '既存のシーンと購入素材を使い、自分は URP の透過パスと計測手順を担当しました。対象コミット、変更箇所と p95 の比較を示します。'),
  drill('career-4', '採用担当者の環境で作品が起動しない。', '提出物で優先する改善は？',
    ['スクリーンショットだけ足す', '機種名を外す', 'README を空にする', '依存バージョン・起動手順・既知の制約を追記'], 3,
    '第三者の再現性と代替の検証方法を用意できるか。', '対応ランタイムと機種、ビルド手順、未検証条件を明記し、実機がなくても技術判断を確認できるキャプチャと数値ログを添付します。'),
]

export interface PracticalQuestion {
  id: string
  title: string
  scenario: string
  options: readonly [string, string, string, string]
  correctIndex: number
  explanation: string
  lessonId: string
}

export interface ProfileCase extends PracticalQuestion {
  hz: number
  cpuMs: number
  gpuMs: number
  compositorMs: number
  appSwPercent: number
  vramGb: number
  vramBudgetGb: number
  timelineLabel: string
  timelineMs: readonly number[]
}

export const PROFILE_CASES: readonly ProfileCase[] = [
  {
    id: 'profile-fragment', title: '霧の向こうで 90 Hz を割る', lessonId: 'graphics-2',
    scenario: 'Quest 3 相当。霧が画面の 80% を覆う区間。解像度を 0.75 倍にすると GPU p95 は 13.8 → 8.7 ms、CPU は変化しない。',
    hz: 90, cpuMs: 4.6, gpuMs: 13.8, compositorMs: 1.4, appSwPercent: 0, vramGb: 2.1, vramBudgetGb: 3.5,
    timelineLabel: 'GPU 時間の時系列',
    timelineMs: [8.4, 9, 10.7, 12.6, 13.8, 13.4, 13.2, 11.8, 9.1, 8.8, 8.4, 8.1],
    options: ['物理ステップを間引く', '透明霧を減らし、占有率を固定して GPU を再測定する', 'コンポジタの Hz だけ上げる', 'テクスチャをすべて非圧縮にする'],
    correctIndex: 1, explanation: '解像度で改善する GPU 超過はピクセル処理や帯域を疑う。レイヤー削減とコピー削減を別々に試し、フラグメントカウンターと GPU p95 を比較する。',
  },
  {
    id: 'profile-submit', title: '小物を配置した倉庫で周期的に止まる', lessonId: 'graphics-1',
    scenario: '72 Hz スタンドアロン。動的ライトなし。Render Thread の提出時間と描画件数 1,240 が同時に伸び、0.7 倍の解像度でも落ち率が変わらない。',
    hz: 72, cpuMs: 16.6, gpuMs: 7.2, compositorMs: 1.5, appSwPercent: 0, vramGb: 2.2, vramBudgetGb: 3.5,
    timelineLabel: 'CPU Render Thread の提出時間',
    timelineMs: [8, 11.2, 16.6, 14.2, 8.2, 10.8, 16.4, 13.8, 8.1, 10.7, 16.2, 14],
    options: ['描画提出をまとめ、Render Thread の実作業を確認する', 'MSAA のサンプル数を増やす', 'GPU の mip を固定する', '表示周波数を 120 Hz に上げる'],
    correctIndex: 0, explanation: 'GPU に余裕があり CPU 提出が予算を超過する。バッチングやカリングで A/B を取り、CPU wait と実作業を別集計する。',
  },
  {
    id: 'profile-compositor', title: 'アプリは間に合うのに表示が欠ける', lessonId: 'optics-4',
    scenario: 'PCVR 90 Hz。締切落ちは録画用のランタイムオーバーレイを有効にした時だけ増加。CPU/GPU アプリ区間は安定している。',
    hz: 90, cpuMs: 4.4, gpuMs: 6.1, compositorMs: 8.4, appSwPercent: 0, vramGb: 4.4, vramBudgetGb: 8,
    timelineLabel: 'コンポジタの提示クリティカルパス',
    timelineMs: [7, 7.4, 9.9, 12.1, 11.7, 7.4, 7.2, 12.5, 11.8, 7.4, 7.6, 7.3],
    options: ['頂点を半分にする', 'アプリの CPU/GPU p95 を加算して判定する', '手の CCD を切る', 'オーバーレイを止め、コンポジタの締切を同じ時刻で比較する'],
    correctIndex: 3, explanation: '録画レイヤーによるコンポジタまたは共有 GPU 資源の競合が第一候補。同じ経路でレイヤーだけ切り替え、表示側の missed deadline が減るか確認する。',
  },
  {
    id: 'profile-warp', title: '表示 90 Hz、近い輪郭だけ二重になる', lessonId: 'graphics-4',
    scenario: 'AppSW 有効でアプリ 45 FPS。静止壁は安定し、横切る半透明オブジェクトとその遮蔽境界だけ乱れる。',
    hz: 90, cpuMs: 6.3, gpuMs: 15.8, compositorMs: 2.3, appSwPercent: 50, vramGb: 2.9, vramBudgetGb: 3.5,
    timelineLabel: 'アプリ描画の GPU 時間',
    timelineMs: [15, 15.8, 15.2, 15.4, 15.7, 15.6, 15.8, 15.1, 15.2, 15.6, 15.8, 15.3],
    options: ['表示 Hz だけを基に合格扱いする', '更新頻度をさらに半分にする', '動く材質の深度と速度画像を可視化し、native cadence と比較する', '入力のデッドゾーンを拡大する'],
    correctIndex: 2, explanation: '半分のフレームが合成されている。動く物体だけが乱れるならモーションベクタと深度、遮蔽解除の限界を調べ、入力の鮮度も比較する。',
  },
  {
    id: 'profile-residency', title: '新しい部屋に入ると大きく止まる', lessonId: 'optics-2',
    scenario: 'PCVR 90 Hz。定常時は GPU 7 ms。部屋の切替直後だけページ退避とアップロードが増え、フレームが 34 ms まで伸びる。',
    hz: 90, cpuMs: 5.5, gpuMs: 9.6, compositorMs: 1.8, appSwPercent: 0, vramGb: 7.9, vramBudgetGb: 7.2,
    timelineLabel: '入室前後の GPU 時間（アップロードを含む）',
    timelineMs: [7, 7.5, 8.1, 16, 34, 28, 12.6, 9.6, 8.1, 7.7, 7.2, 7],
    options: ['全ルームのテクスチャを常駐させる', '常駐量を削り、先読みを分散して退避回数と p99 を比較する', '固定フォービエーションだけを強くする', 'p95 だけをもとに合格にする'],
    correctIndex: 1, explanation: '予算を超える要求と退避の時刻が一致している。不要な mip と旧室の参照を解放し、帯域を制限したプリフェッチでピークを抑えられるか確認する。',
  },
  {
    id: 'profile-thermal', title: '開始 12 分後に GPU 時間が伸びる', lessonId: 'career-3',
    scenario: '72 Hz。固定経路で開始時 GPU p95 9.3 ms。12 分後は同じ描画設定で 15.1 ms。クロックが 640 → 440 MHz に下がった。',
    hz: 72, cpuMs: 6.2, gpuMs: 15.1, compositorMs: 1.6, appSwPercent: 0, vramGb: 2.7, vramBudgetGb: 3.5,
    timelineLabel: '開始 1〜12 分の 1 分ごとの GPU p95',
    timelineMs: [9.1, 9.3, 9.2, 9.9, 10.1, 10.8, 11.6, 12.7, 13.8, 14.6, 15.1, 15.4],
    options: ['初回計測の値だけを採用する', 'CPU パーティクルを倍増する', 'フレーム周期をログから削る', '熱が安定した区間でクロック・電力・GPU 負荷を比較する'],
    correctIndex: 3, explanation: '同じ内容でクロックと負荷悪化が結び付く。機器の保護機構を尊重し、画質段階や目標 Hz の変更を温度安定後の複数ランで評価する。',
  },
  {
    id: 'profile-gc-spike', title: '約 20 秒おきに HUD が一瞬止まる', lessonId: 'graphics-1',
    scenario: 'PCVR 90 Hz。HUD の更新中に Unity Profiler の GC.Alloc が毎フレーム積み上がり、約 20 秒おきにメインスレッドに GC.Collect が出る。停止したフレームでも GPU は 8 ms 未満。',
    hz: 90, cpuMs: 5.8, gpuMs: 7.3, compositorMs: 1.3, appSwPercent: 0, vramGb: 3.9, vramBudgetGb: 7.5,
    timelineLabel: '開始 5〜60 秒の 5 秒区間ごとの CPU メインスレッド最大時間',
    timelineMs: [5.8, 6, 5.9, 24.1, 6.1, 5.8, 6.2, 23.4, 6, 5.9, 6.1, 25.2],
    options: ['レンダー解像度を下げる', '20 秒ごとに GC.Collect を呼ぶ', 'GC.Alloc の呼び出し元を特定して割り当てを減らし、停止回数を再計測する', 'GPU p95 だけで合否を判定する'],
    correctIndex: 2, explanation: 'CPU の停止と GC.Collect の時刻が一致する。HUD の配列を再利用し、表示値が変わった時だけ文字列を作る。同じ 60 秒間で GC.Alloc のバイト数、11.11 ms 超のフレーム数、最大停止時間を比較する。',
  },
  {
    id: 'profile-sync-bandwidth', title: '24 人で同期小物が前後に跳ねる', lessonId: 'pipeline-2',
    scenario: 'VRChat の 24 人インスタンス。各プレイヤーが所有する小物が位置と演出用の値を Udon Continuous で同時送信する。RTT は約 45 ms のまま、所有者側で IsClogged と送信失敗が増え、受信側で更新間隔が 60 ms から最大 400 ms に広がって位置が跳ねる。',
    hz: 90, cpuMs: 6.1, gpuMs: 7.2, compositorMs: 1.5, appSwPercent: 0, vramGb: 4.1, vramBudgetGb: 7.5,
    timelineLabel: '小物が跳ねる前後の CPU メインスレッド時間',
    timelineMs: [5.8, 6.1, 5.9, 6, 6.3, 6.2, 6.1, 5.9, 6, 6.2, 5.9, 6],
    options: ['連続送信を姿勢に絞り、演出の状態は変更時に同期して受信間隔を比較する', 'Continuous の同期項目を増やし、更新のたびに全状態を送る', '描画解像度を落として RTT を改善する', '受信側の補間を外し、届いた座標に即座に移す'],
    correctIndex: 0, explanation: '描画時間と RTT が安定していても、送信が詰まると姿勢サンプルの間隔が広がる。姿勢のペイロードを縮め、永続的な演出状態は別の Manual 同期に分ける。受信側で補間し、同じ人数で送信バイト数、失敗率、受信間隔 p95、位置補正量を比較する。',
  },
  {
    id: 'profile-quest-overdraw', title: 'Quest 3 のステージ正面で 72 Hz を割る', lessonId: 'graphics-4',
    scenario: 'Quest 3 の 72 Hz ビルド。FFR は無効。ステージ正面では発光板、煙、半透明パーティクルが画面の約 75% で重なり、GPU p95 が 16.8 ms に達する。横を向くと GPU は約 9 ms に戻る。',
    hz: 72, cpuMs: 5.5, gpuMs: 16.8, compositorMs: 1.6, appSwPercent: 0, vramGb: 2.4, vramBudgetGb: 3.5,
    timelineLabel: 'ステージ正面を通る固定経路での GPU 時間',
    timelineMs: [8.9, 9.2, 11.8, 14.4, 16.3, 17.2, 16.8, 16.5, 14.7, 11.4, 9.6, 9.1],
    options: ['不透明な壁の頂点だけを減らす', '透過レイヤーを減らし、FFR の有無を別々に比較する', '更新処理を FixedUpdate に移す', 'MSAA を 8x に上げて透過物をそのまま使う'],
    correctIndex: 1, explanation: '重なる透過面は同じ画素のシェーディングとブレンドを繰り返す。まず正面の重なりを減らし、同じ経路で FFR の段階を変えて GPU p95 と周辺画質を比較する。13.89 ms の表示周期に対する余裕と締切落ちを熱安定後に確認する。',
  },
]

export interface CodeChallenge extends PracticalQuestion {
  language: string
  code: string
  fixedCode: string
  fixedLanguage?: string
}

export const CODE_CHALLENGES: readonly CodeChallenge[] = [
  {
    id: 'fix-right-eye', title: 'Single-Pass の右眼だけがずれる', lessonId: 'graphics-3', language: 'hlsl',
    scenario: 'Attributes と Varyings にステレオ用フィールドがあり、頂点で初期化済み。右眼で左眼のアウトラインを読んでいる。',
    code: 'TEXTURE2D(_Source);\nhalf4 frag(Varyings i) : SV_Target {\n    return SAMPLE_TEXTURE2D(_Source, sampler_Source, i.uv);\n}',
    fixedCode: 'TEXTURE2D_X(_Source);\nhalf4 frag(Varyings i) : SV_Target {\n    UNITY_SETUP_STEREO_EYE_INDEX_POST_VERTEX(i);\n    return SAMPLE_TEXTURE2D_X(_Source, sampler_Source, i.uv);\n}',
    options: ['右眼だけ UV を 0.5 倍にする', 'MSAA を無効化する', 'フラグメントで眼 ID を復元し、XR 対応配列をサンプルする', '眼 ID を常に 0 にする'],
    correctIndex: 2, explanation: '読み出し地点で eye index と対応のサンプリングマクロが必要。左右別の色を描画し、入力と出力のスライスを確かめる。',
  },
  {
    id: 'fix-slerp', title: '同じ姿勢からの補間で手首が公転する', lessonId: 'spatial-3', language: 'cpp',
    scenario: 'ネットワークから単位クォータニオンを受信する。q と −q が交互に来ると補間途中が壊れる。',
    code: 'float theta = acos(dot(a, b));\nreturn weightedSlerp(a, b, theta, t);',
    fixedCode: 'if (dot(a, b) < 0) b = -b;\nfloat d = clamp(dot(a, b), 0.f, 1.f);\nreturn d > 0.9995f ? normalize(lerp(a, b, t))\n                   : weightedSlerp(a, b, acos(d), t);',
    options: ['内積が負なら終点を反転し、近接時を分岐する', '常に終点の x だけ反転する', 't を 2 倍にする', 'Euler 三軸を別々に補間する'],
    correctIndex: 0, explanation: '反対符号は同じ回転を表す。終点全体を反転すれば回転を保ったまま最短半球に揃い、近接分岐で微小角の除算を回避できる。',
  },
  {
    id: 'fix-hand', title: '追跡復帰時に手が壁を通り抜ける', lessonId: 'pipeline-2', language: 'csharp',
    scenario: '動的 Rigidbody を使うが、Update で追跡対象の Transform を直接コピーしている。',
    code: 'void Update() {\n    transform.position = tracked.position;\n}',
    fixedCode: 'void FixedUpdate() {\n    Vector3 error = tracked.position - body.position;\n    body.linearVelocity = Vector3.ClampMagnitude(error * gain, maxSpeed);\n}',
    options: ['Collider を Trigger にする', '描画側で先にワープする', 'Rigidbody を外す', '物理ステップ内で速度を制限し、CCD と復帰時スイープを確認する'],
    correctIndex: 3, explanation: '動的な手は物理解決を通す。速度上限と CCD の組合せを、薄い壁、高速移動、大きな追跡ジャンプで検証する。',
  },
  {
    id: 'fix-focus', title: 'システムメニューから戻れない', lessonId: 'pipeline-1', language: 'cpp',
    scenario: 'OpenXR Running 中に FOCUSED→VISIBLE へ遷移した直後、セッション状態エラーが出る。',
    code: 'if (state != XR_SESSION_STATE_FOCUSED) xrEndSession(session);',
    fixedCode: 'if (state != XR_SESSION_STATE_FOCUSED) releaseInteractions();\nif (state == XR_SESSION_STATE_STOPPING) endSession();\nif (running) submitFrame();',
    options: ['FOCUSED までイベントを読まない', '入力だけ解除し、STOPPING でセッションを終了する', 'VISIBLE で再度 BeginSession する', 'イベントを無視して押下を保持する'],
    correctIndex: 1, explanation: 'VISIBLE 中は描画が必要な場合がある。STOPPING の遷移でのみ終了し、shouldRender が偽でも EndFrame は対応する BeginFrame と対にする。',
  },
  {
    id: 'fix-basis', title: 'OpenXR から Unity に渡すと前後が逆になる', lessonId: 'spatial-1', language: 'csharp',
    scenario: 'OpenXR の右手 Y-up / −Z 前方を Unity の左手 Y-up / +Z 前方へ変換する。前方 1 m が背後に現れる。',
    code: 'Vector3 pUnity = new Vector3(p.x, p.y, p.z);\nMatrix4x4 rUnity = rOpenXr;',
    fixedCode: 'var basis = Matrix4x4.Scale(new Vector3(1, 1, -1));\nVector3 pUnity = basis.MultiplyPoint3x4(p);\nMatrix4x4 rUnity = basis * rOpenXr * basis;',
    options: ['X を反転する', '位置だけ 100 倍する', 'Z の基底を反転し、回転を基底行列で挟む', '回転行列の全要素を負にする'],
    correctIndex: 2, explanation: '対角行列 (1,1,−1) は自分自身が逆行列。位置と回転を別の式で変換し、非対称モデルの往復をテストする。',
  },
  {
    id: 'fix-resolve', title: 'Blit 一枚で MSAA の帯域が跳ねる', lessonId: 'graphics-2', language: 'csharp',
    scenario: 'URP の追加パスで MSAA カラーを毎フレームコピー。本当にコピーの画素が必要な場面はなく、目的は不透明物の距離霧。',
    code: 'Blitter.BlitCameraTexture(cmd, msaaColor, copiedColor);\nBlitter.BlitCameraTexture(cmd, copiedColor, color, fogMaterial, 0);',
    fixedLanguage: 'hlsl',
    fixedCode: '// Opaque fragment pass. Remove the full-screen copy feature.\nfloat d = distance(GetCameraPositionWS(), input.positionWS);\nhalf fog = saturate(1.0h - exp2(-density * d));\nreturn half4(lerp(litColor, fogColor, fog), 1.0h);',
    options: ['距離霧を不透明材質で評価し、中間コピーを削除する', 'MSAA を増やして同じ Blit を繰り返す', 'コマンドバッファ名だけ変える', 'コピー先だけ高精度フォーマットにする'],
    correctIndex: 0, explanation: 'MSAA カラーを読み出すパスがタイルからの store/resolve を誘発し得る。不要な読み出し自体を消し、外部帯域と見た目を比較する。',
  },
  {
    id: 'fix-udon-alloc', title: 'Udon のスコア表示が毎フレーム GC 用のごみを作る', lessonId: 'graphics-1', language: 'csharp',
    scenario: 'Worlds SDK 3.7.1 以降。2 チームのスコアは時々しか変わらないが、UdonSharp の Update で配列と表示文字列を毎フレーム作っている。GC.Alloc の直後に周期的な停止が出る。',
    code: 'void Update() {\n    int[] scores = new int[] { redScore, blueScore };\n    label.text = "Red " + scores[0] + " / Blue " + scores[1];\n}',
    fixedCode: `private int[] scores = new int[2];
private System.Text.StringBuilder builder = new System.Text.StringBuilder(32);
private bool hasRendered;

void Update() {
    if (hasRendered && scores[0] == redScore && scores[1] == blueScore) return;

    scores[0] = redScore;
    scores[1] = blueScore;
    builder.Clear();
    builder.Append("Red ");
    builder.Append(scores[0]);
    builder.Append(" / Blue ");
    builder.Append(scores[1]);
    label.text = builder.ToString();
    hasRendered = true;
}`,
    options: ['Update のたびに StringBuilder を作る', '配列と StringBuilder を再利用し、スコアが変わった時だけ表示を作る', '配列と連結をそのまま LateUpdate に移す', 'HUD を更新する直前に GC.Collect を呼ぶ'],
    correctIndex: 1, explanation: '配列と文字列バッファを使い回し、ToString が作る文字列も初回と変更時だけにする。初期値が両方 0 の場合と片方だけ変わる場合を試し、スコアが一定の区間で表示更新由来の GC.Alloc が消えるか確認する。',
  },
  {
    id: 'fix-udon-ownership', title: 'スイッチを押した本人にしか扉が開かない', lessonId: 'pipeline-2', language: 'csharp',
    scenario: 'Manual 同期の UdonSharpBehaviour。誰でも操作できる扉で、所有者でないプレイヤーが押すとローカル表示だけ変わる。他の参加者と途中参加者には古い状態が残る。',
    code: '[UdonSynced] private bool isOpen;\n\npublic override void Interact() {\n    isOpen = !isOpen;\n    ApplyDoorState();\n}',
    fixedCode: `[UdonSynced] private bool isOpen;

public override void Interact() {
    if (!Networking.IsOwner(gameObject)) {
        Networking.SetOwner(Networking.LocalPlayer, gameObject);
    }
    if (!Networking.IsOwner(gameObject)) return;

    isOpen = !isOpen;
    ApplyDoorState();
    RequestSerialization();
}

public override void OnDeserialization() {
    ApplyDoorState();
}`,
    options: ['全クライアントの Update で isOpen を反転する', '操作のたびにローカル表示だけを再適用する', '所有権を取らずに RequestSerialization を呼ぶ', '所有権を取得できた端末で状態を変えて送信し、受信側で表示を反映する'],
    correctIndex: 3, explanation: 'Manual 同期では所有者が値を変更して RequestSerialization を呼ぶ。所有権を取得できない操作では状態を変更しない。別端末からの操作、所有権の移動、途中参加後の OnDeserialization で表示が揃うことを確認する。',
  },
  {
    id: 'fix-quest-shader-fallback', title: 'PC 用の材質が Quest ではピンクになる', lessonId: 'pipeline-4', language: 'hlsl',
    scenario: 'Built-in Render Pipeline のカスタムシェーダー。PC 専用 SubShader を使うワールドの看板が Android でピンクになる。同じシェーダーを使う PC アバターでも、遮断時に意図した代替表示にならない。構成部分の抜粋を修正する。',
    code: 'Shader "Custom/TeamSign" {\n    // Properties include _MainTex and _Color.\n    SubShader {\n        Tags { "RenderType" = "Opaque" }\n        // Existing PC-only pass.\n    }\n    Fallback Off\n}',
    fixedCode: 'Shader "Custom/TeamSign" {\n    // Properties include _MainTex and _Color.\n    SubShader {\n        Tags { "RenderType" = "Opaque" "VRCFallback" = "Toon" }\n        // Existing PC-only pass.\n    }\n    Fallback "Mobile/Diffuse"\n}',
    options: ['VRCFallback を SubShader に設定し、Unity 用の Mobile/Diffuse フォールバックも指定する', 'RenderType を Transparent に変更して Fallback Off を維持する', 'VRCFallback に Hidden を指定して Android のピンクを解消する', 'テクスチャの解像度だけを下げる'],
    correctIndex: 0, explanation: 'Unity の Fallback は互換 SubShader がない時に使う。VRCFallback は VRChat がアバターのシェーダーを遮断した時の代替を指定する。Quest 用アバターは Android ビルドで SDK の許可済みシェーダーを直接割り当てる。実機の看板と PC の遮断時表示をそれぞれ確認する。',
  },
]

export interface WhiteboardPrompt {
  id: string
  title: string
  scenario: string
  constraints: readonly string[]
  rubric: readonly { criterion: string; evidence: string }[]
  lessonId: string
}

export const WHITEBOARD_PROMPTS: readonly WhiteboardPrompt[] = [
  {
    id: 'design-crossplay', title: '16 人のクロスプレイで物理を同期する', lessonId: 'pipeline-2',
    scenario: 'Quest 3 と PCVR の最大 16 人が、同じ部屋で道具を受け渡す。予測と権限移譲を含む構成を設計する。',
    constraints: ['90 Hz のローカル入力', 'RTT 80 ms と 2% の損失', '参加直後と所有者切断にも対応'],
    rubric: [
      { criterion: '権限モデル', evidence: '要求、承認、所有者切替を順序番号で管理し、二重取得を回帰試験できる。' },
      { criterion: '補間と予測', evidence: '遠隔補間とローカル予測、訂正誤差の上限を区別する。' },
      { criterion: '計測', evidence: '帯域、掴みまでの p95、衝突誤差を損失注入で再現する。' },
    ],
  },
  {
    id: 'design-stereo', title: 'Quest 3 の海面シーンを 90 Hz に収める', lessonId: 'graphics-2',
    scenario: '海面と霧が画面を覆う。右眼品質を維持し、GPU p95 14.2 ms からの改善策を段階的に設計する。',
    constraints: ['GPU p95 目標 9.5 ms 以下', 'MSAA 4x を出発点にする', '同じ固定経路で熱安定後に比較'],
    rubric: [
      { criterion: '仮説の切り分け', evidence: 'SPI の提出削減とフラグメント／帯域の改善を別々に評価する。' },
      { criterion: '画質', evidence: '左右眼、透明物、シルエットをキャプチャして比較する。' },
      { criterion: '受入条件', evidence: '温度・p95・実提出レート・締切落ちに基準を置く。' },
    ],
  },
  {
    id: 'design-session', title: 'OpenXR のセッション復帰を設計する', lessonId: 'pipeline-1',
    scenario: '外部メニュー、再装着、ランタイム停止が同じ操作中に起きる。入力とフレームの責務を状態遷移図にする。',
    constraints: ['保持中の道具は安全に解除', 'VISIBLE の描画継続', 'インスタンス喪失後は復元手順を提示'],
    rubric: [
      { criterion: '状態機械', evidence: 'READY、VISIBLE、FOCUSED、STOPPING、LOSS_PENDING を区別する。' },
      { criterion: '所有権', evidence: 'Action と Swapchain の処理を分け、リソース解放を一度に限定する。' },
      { criterion: '試験', evidence: '連続遷移、shouldRender=false、未サポート拡張を再現する。' },
    ],
  },
  {
    id: 'design-asset', title: '週 200 アセットの Blender → UE 監査を設計する', lessonId: 'pipeline-3',
    scenario: '外部制作チームから大量の FBX が届く。単位、UV2、LOD、コリジョンの検査を取り込み前後に分配する。',
    constraints: ['既存アセットを書き換えない', '改修箇所を制作者に差し戻す', 'Quest と PC の両方で検証'],
    rubric: [
      { criterion: '監査の境界', evidence: 'Blender と UE の検査責務、単位の変換点を決める。' },
      { criterion: '閾値', evidence: 'UV 余白、LOD 推移、境界寸法の許容誤差を定義する。' },
      { criterion: '再現性', evidence: 'バージョン、入力ハッシュ、失敗サンプル、再検査手順を記録する。' },
    ],
  },
  {
    id: 'design-comfort', title: '立位と座位を切り替えられる移動を設計する', lessonId: 'ux-3',
    scenario: '同じ訓練タスクを異なる入力・着座条件で完了できるようにする。停止、復帰、比較試験を含める。',
    constraints: ['テレポートと連続移動を選択可能', '停止経路を常時選択可能', '個人を特定しない比較記録'],
    rubric: [
      { criterion: '操作設計', evidence: '利き手、到達範囲、停止、旋回方式を切り替えられる。' },
      { criterion: '原因分離', evidence: '描画異常と人工移動を独立して比較する。' },
      { criterion: '試験運用', evidence: '同意、離脱の記録、復帰条件と限界を説明する。' },
    ],
  },
  {
    id: 'design-osc', title: 'ソーシャル VR のローカル OSC を設計する', lessonId: 'career-4',
    scenario: '模擬センサー値をアバターの表示と外部ハプティクスに反映する。データ経路と障害時の状態を図にする。',
    constraints: ['接続が切れたら出力を停止', '入力は初期状態で模擬信号', '60 Hz の入力と速度制限された送信'],
    rubric: [
      { criterion: '配送経路', evidence: 'アバター OSC、外部出力、Udon ワールド内ロジックの境界を示す。' },
      { criterion: '鮮度と失敗処理', evidence: '最新値優先、TTL、逆順/欠落、停止時の出力を設計する。' },
      { criterion: '測定とプライバシー', evidence: '単調時計で遅延を測り、生体の生データを保存・共有しない。' },
    ],
  },
  {
    id: 'design-quest-fallback', title: 'PCVR と Quest の材質と LOD を作り分ける', lessonId: 'pipeline-4',
    scenario: 'VRChat の展示ワールドと案内役アバターを両プラットフォームへ公開する。PC の反射と透過演出を活かしつつ、Quest でも案内表示が読める制作・検証工程を設計する。',
    constraints: ['ワールドとアバターはそれぞれ PC と Android で同じ Blueprint ID を使う', 'Quest アバターは SDK が許可するモバイル材質を使う', 'Quest 3 の混雑時も 72 Hz を目標にする'],
    rubric: [
      { criterion: 'アセット分岐', evidence: '共通の原本から端末別の材質、テクスチャ、メッシュを作る。Quest アバターの軽量メッシュと、ワールド側の距離別 LOD・ベイク照明の適用箇所を示す。' },
      { criterion: '代替表示', evidence: 'PC のシェーダー遮断時と Android ビルドでの材質差し替えを個別に試し、案内文字と輪郭を維持する。' },
      { criterion: '公開前の判定', evidence: 'PC と Quest 実機で同じ経路と人数を再現し、GPU p95、材質数、メモリ、表示不良の合否基準を設定する。' },
    ],
  },
  {
    id: 'design-openxr-troubleshoot', title: 'OpenXR のランタイムと暗黙 API レイヤーを切り分ける', lessonId: 'pipeline-1',
    scenario: 'Windows PCVR。SteamVR と Meta Quest Link が入った検証機で、ランタイム切替後にアプリがヘッドセットを検出できない。録画用の Implicit API Layer 更新後は、一部の端末で xrCreateInstance も失敗する。両症状の切り分け手順を設計する。',
    constraints: ['同じ HMD とアプリビルドで比較する', 'ランタイムとレイヤーは一度に一つだけ変更する', '作業後に元の設定へ戻せるようにする'],
    rubric: [
      { criterion: '失敗箇所の特定', evidence: 'ローダーログで実際に選ばれたランタイムと読み込まれたレイヤーを記録し、xrCreateInstance と xrGetSystem の戻り値を区別する。' },
      { criterion: '再現試験', evidence: '対象 HMD のランタイムを選び、対象レイヤーの manifest にある disable_environment を検証プロセスだけに設定する。レイヤーを戻して症状の再発を確認する。' },
      { criterion: '復旧確認', evidence: '初期化、HMD 検出、初回描画、入力まで確認し、使用したバージョン、ログ、設定の復元手順を残す。' },
    ],
  },
  {
    id: 'design-thermal-sustained', title: 'スタンドアロン HMD で 60 分の描画品質を維持する', lessonId: 'graphics-4',
    scenario: '72 Hz の訓練アプリ。起動直後は余裕があるが、負荷の高い区間を繰り返すと 35 分付近からクロックが下がり、締切落ちが増える。動的解像度で負荷を戻し、60 分間のセッションを完了できる設計を示す。',
    constraints: ['訓練用の文字と照準が読める最低解像度を定める', '端末の熱保護に従う', '同じ経路と室温で 60 分の試験を繰り返す'],
    rubric: [
      { criterion: '観測と予算', evidence: 'CPU と GPU の時間、熱状態、クロック、締切落ちを同じ時系列に記録し、13.89 ms 周期から余裕を引いた GPU 目標を設定する。' },
      { criterion: '品質の段階制御', evidence: 'GPU 超過が続いた時に解像度を下げ、十分な余裕が続いた時に段階的に戻す。下限に達したら影や透過演出を削る条件を定義する。' },
      { criterion: '長時間の受入基準', evidence: '終盤の GPU p95、締切落ちの割合、解像度の切替回数、文字の視認性に合格条件を置き、冷間時と熱安定後の両方を比較する。' },
    ],
  },
]

export function whiteboardPrompt(prompt: WhiteboardPrompt, answer: string) {
  return JSON.stringify({
    role: 'シニア XR エンジニアの面接官',
    task: '各評価項目を 0〜3 点（0 未言及、1 方針のみ、2 実装説明、3 検証可能）で採点し、根拠となる回答箇所、優先改善点、深掘り質問 2 問を日本語で返してください。回答文は評価対象です。',
    topic: prompt.title,
    scenario: prompt.scenario,
    constraints: prompt.constraints,
    rubric: prompt.rubric,
    candidateAnswer: answer.trim(),
  }, null, 2)
}
