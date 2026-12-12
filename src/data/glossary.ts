import type { TrackId } from './curriculum'

export interface GlossaryEntry { term: string; category: TrackId; definition: string; aliases?: string }
const terms: Record<TrackId, readonly (readonly [string, string, string?])[]> = {
  optics: [
    ['FOV', '視野に入る角度範囲。水平、垂直、対角、両眼合成のどれかを表記する。', '視野角'],
    ['PPD', '視角 1 度あたりのピクセル数。レンズ位置によって変動する。', 'pixels per degree'],
    ['IPD', '左右の瞳孔中心間の距離。頭部サイズと仮想カメラの間隔を比較する。', '瞳孔間距離'],
    ['輻輳', '近い対象に視線を合わせる際に両眼が内側へ向く動き。', 'vergence'],
    ['調節', '眼が水晶体の屈折力を変えて焦点距離を合わせること。', 'accommodation'],
    ['VAC', '仮想物体への輻輳距離と表示光学系の焦点距離の不一致。', '輻輳調節矛盾'],
    ['アイボックス', '像を十分に見られる眼の位置の範囲。', 'eyebox'],
    ['アイレリーフ', 'レンズや接眼部から適切な眼の位置までの距離。', 'eye relief'],
    ['Motion-to-Photon', '頭部や入力の動きが画面の発光として反映されるまでの時間。', 'MTP 遅延'],
    ['レンズ歪み補正', 'レンズで生じる幾何学的な歪みを打ち消す表示前の画像変換。', 'distortion'],
  ],
  spatial: [
    ['右手系', 'X と Y の外積が Z を向く向き付け。OpenXR と Blender が採用する。', 'RH'],
    ['左手系', '右手系と軸の向き付けが反対の座標系。Unity と Unreal が採用する。', 'LH'],
    ['基底変換', '同じ空間量を別の軸の組み合わせで表すこと。', 'basis'],
    ['Euler 角', '軸の順番を決めて 3 回の角度で姿勢を表す方法。', 'オイラー'],
    ['クォータニオン', '4 成分で回転を表す方法。単位クォータニオンでは反対符号も同じ回転。', 'quat 四元数'],
    ['Axis-Angle', '単位回転軸と回転角の組で表す方法。', '軸角'],
    ['SLERP', '単位クォータニオンを球面上で補間し一定の角速度を得る方法。', '球面線形補間'],
    ['ジンバルロック', 'Euler の中間軸が特異角に達して独立した回転軸が一つ失われる状態。', 'gimbal lock'],
    ['ローカル空間', '親やオブジェクトの原点と基底を基準とする座標空間。', 'local space'],
    ['ポーズ', '位置と向きの組。XR の視点や手の状態の表現に使う。', 'pose'],
  ],
  graphics: [
    ['Tile-Based GPU', '画面を小領域に分けてオンチップメモリを活用する描画方式。', 'タイルベース'],
    ['Immediate-Mode GPU', 'タイル単位で描画を完結させる方式と対比される従来型の描画方式。実機には混合設計もある。', '即時モード'],
    ['オーバードロー', '同じ画素位置で複数の面を重ねて処理すること。', 'overdraw'],
    ['ドローコール', 'CPU が描画のセットアップと描画命令を GPU 側へ提出する単位。', 'draw call'],
    ['MSAA', '画素内の複数のカバレッジサンプルを用いるエッジのアンチエイリアス。'],
    ['FFR', '視野の周辺部のシェーディング密度を固定パターンで下げる技術。', '固定フォービエーション'],
    ['ASW', '過去の描画結果などを使い、アプリ未描画の時刻のフレームを補う技術。', 'Asynchronous Spacewarp'],
    ['Single-Pass Instanced', '左右眼をインスタンスとして扱い、描画提出をまとめる方式。', 'SPI'],
    ['Mobile Multi-View', '対応するモバイル環境で複数のビューの描画をまとめる方式。', 'multiview'],
    ['フレームバジェット', '表示目標から計算した 1 フレームの時間上限。90 Hz の場合は約 11.11 ms。', 'frame budget'],
    ['コンポジタ', 'アプリの描画レイヤーを統合し、補正して HMD に提示するランタイムの工程。'],
    ['p95', '値を小さい順に並べた際に 95 パーセントが収まる境界。周期的な負荷の比較に使う。', 'パーセンタイル'],
  ],
  pipeline: [
    ['OpenXR', 'アプリケーションから XR ランタイムへ接続する Khronos の標準 API。'],
    ['XR ランタイム', '追跡、入力、提示タイミングを仲介する実行環境。', 'runtime'],
    ['Interaction Profile', 'コントローラー種別ごとの入力と出力パスの定義。'],
    ['Action Set', 'ゲームプレイや UI など文脈別に有効化できる入力 Action の集合。'],
    ['Swapchain', 'アプリとコンポジタの間で描画画像を交代で扱う画像集合。'],
    ['XRI', 'Unity の XR Interaction Toolkit。選択、掴み、移動などの実装を支援する。'],
    ['URP', 'Unity Universal Render Pipeline。対象プラットフォームごとに描画機能を調整できる。'],
    ['UV2', '追加の UV チャネル。ライトマップ用では重複と余白を確認する。'],
    ['UdonSharp', 'VRChat の Udon 処理を C# に近い構文で記述する仕組み。'],
    ['OSC', 'アドレスと型付き引数で制御値を送り合う Open Sound Control。VRChat では UDP を用いる。'],
    ['Forward Shading', 'ジオメトリ描画中に照明計算を行うレンダリング方式。対応パスでは MSAA が使える。'],
  ],
  ux: [
    ['感覚不一致', '映像が示す移動や加速と前庭などの感覚が一致しない状態。', 'sensory conflict'],
    ['オプティックフロー', '観察者の移動や回転に伴う視野内の見かけの運動。', 'optic flow'],
    ['ビネット', '視野周辺を暗くして移動時の視覚刺激を抑える設定。', 'vignette'],
    ['スナップターン', '一定角度だけ段階的に向きを変える旋回操作。', 'snap turn'],
    ['テレポート', '目的地点を指定して途中の連続移動を省く方式。', 'teleport'],
    ['ルームスケール', '実際に歩ける空間内の物理移動を仮想空間に反映する方式。'],
    ['プレイ境界', '物理的な障害物に近づくリスクを知らせるためランタイムが扱う境界。', 'guardian chaperone'],
    ['到達範囲', '無理なく両手を伸ばして操作できる範囲。座位や利き手も含めて検証する。'],
    ['SSQ', 'シミュレータ酔いの症状を記録する Simulator Sickness Questionnaire。'],
  ],
  career: [
    ['STAR', '状況と課題、アプローチ、結果を整理する面接の枠組み。VR Forge では結果に加えて学びを記録する。'],
    ['ベンチマーク', '固定した条件と手順で測定し、変更前後を比較するための試験。'],
    ['プロファイリング', 'CPU、GPU、メモリ、ネットワークなどの測定でボトルネックを探す作業。'],
    ['再現手順', '第三者が同じ条件で事象や成果を確認できるように記録した操作手順。'],
    ['スキルマトリクス', '複数の能力領域の習得状況を比較する対応表。'],
    ['既知の制約', '未検証の機種、対応外機能、再現を妨げる依存条件などの一覧。'],
    ['アセット帰属', '外部素材の出典、著作者、ライセンス、変更点を明示すること。', 'attribution クレジット'],
    ['A/B 比較', '同じ試験条件で変数を一つ変え、結果の差を測る方法。'],
  ],
}

export const GLOSSARY: readonly GlossaryEntry[] = (Object.keys(terms) as TrackId[]).flatMap((category) =>
  terms[category].map(([term, definition, aliases]) => ({ term, category, definition, aliases })))

export function searchGlossary(query: string, category?: TrackId) {
  const normalize = (part: string) => part.normalize('NFKC').toLowerCase()
  const keywords = normalize(query).trim().split(/\s+/).filter(Boolean)
  return GLOSSARY.filter((entry) => {
    if (category && entry.category !== category) return false
    const searchable = normalize(`${entry.term} ${entry.aliases ?? ''} ${entry.definition}`)
    return keywords.every((word) => searchable.includes(word))
  })
}
