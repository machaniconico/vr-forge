import type { DeepLink, TrackId } from './curriculum'

export interface GlossaryEntry {
  id: string
  term: string
  category: TrackId
  definition: string
  aliases?: string
  whyItMatters: string
  relatedIds: readonly string[]
  deepLink: DeepLink
  sourceUrl?: string
}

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
    ['Micro-OLED', 'シリコン基板上に作る微細な有機 EL パネル。', 'OLEDoS'],
    ['Pancake Optics', '偏光と反射を利用して光路を折り畳むレンズ構成。', 'パンケーキ光学'],
    ['Birdbath Optics', 'ビームスプリッターと反射面を用いて画像を重ねる光学構成。', 'バードバス'],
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
    ['Local Floor', 'OpenXR 1.1 の床高基準を持つローカル参照空間。', 'XR_REFERENCE_SPACE_TYPE_LOCAL_FLOOR'],
    ['XR_EXT_hand_tracking', '関節ごとの手姿勢、半径、位置の有効性を取得する OpenXR 拡張。', 'ハンドトラッキング'],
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
    ['Gaussian Splatting', '異方性 Gaussian 群で場面を表現し、投影・合成して画像化する手法。', '3DGS'],
    ['Composition Layers', 'アプリが Quad や Projection などのレイヤーをコンポジタへ個別に渡す仕組み。', 'XR Composition Layer'],
    ['Application SpaceWarp', 'Meta の、アプリから深度とモーションベクタを受けて中間フレームを生成する機能。', 'AppSW XR_FB_space_warp'],
    ['Dynamic Foveated Rendering', '視線などに応じ、シェーディング密度の高い領域を動かす描画方式。', 'DFR 動的フォービエーション'],
    ['Motion Vector Reprojection', '画面やビュー内の動きベクトルを用いて別時刻の見え方を推定する方式。', 'モーションベクタ再投影'],
    ['Tile Resolve', 'タイル内の複数サンプルを単一サンプルの画像にまとめる処理。', 'MSAA resolve'],
    ['Variable Rate Shading', '領域ごとにフラグメントシェーディングの頻度を指定する手法。', 'VRS'],
    ['Foveated Streaming', '通信や符号化の画質を視野位置に応じて配分する手法。', '視線追従ストリーミング'],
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
    ['OpenXR 1.1', 'Local Floor、複数ビューの描画領域等をコアへ取り込んだ OpenXR の仕様世代。', 'Khronos 1.1'],
    ['Passthrough Depth API', '実環境の推定深度を使い実物に隠れる仮想物を処理するためのランタイム API。', 'Environment Depth XR_META_environment_depth'],
    ['Compositor Services', 'visionOS で独自の没入描画をシステムコンポジタへ提出する Apple のフレームワーク。', 'visionOS Metal LayerRenderer'],
    ['Eye Gaze Interaction', 'ランタイムが提供する視線ポーズを入力アクションへ結び付ける機能。', 'XR_EXT_eye_gaze_interaction'],
    ['Spatial Anchors', '追跡の再推定を経ても実環境の場所にコンテンツを関連付ける参照。', '空間アンカー'],
    ['Spatial Entity Framework', 'OpenXR で検出された空間要素をコンテキスト、エンティティ、スナップショットとして扱う拡張群。', 'XR_EXT_spatial_entity'],
    ['Spatial Containers', 'OpenXR でランタイムが提供する空間ウィンドウへ 2D / 3D コンテンツを表示する拡張群。', '空間ウィンドウ'],
    ['XR_EXT_spatial_image_tracking', '既知の画像を認識し、その姿勢を Spatial Entity として扱う OpenXR 拡張。', '画像追跡'],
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

const links = {
  optics: { targetTab: 'calculators', presetParams: { panel: 'optics' } },
  stereo: { targetTab: 'lab', presetParams: { sceneId: 'stereo' } },
  coordinates: { targetTab: 'lab', presetParams: { sceneId: 'coordinates' } },
  budget: { targetTab: 'calculators', presetParams: { panel: 'frame-budget' } },
  gpu: { targetTab: 'lab', presetParams: { sceneId: 'gpu' } },
  comfort: { targetTab: 'calculators', presetParams: { panel: 'comfort' } },
  locomotion: { targetTab: 'lab', presetParams: { sceneId: 'locomotion' } },
} as const satisfies Record<string, DeepLink>

const fieldNotes: Record<string, readonly [string, keyof typeof links, string, ...string[]]> = {
  "FOV": ["片眼角と両眼合成角を取り違えると機種比較と UI の余白設計が崩れる。", "optics", "PPD", "アイレリーフ"],
  "PPD": ["平均値が同じでも周辺の文字が読めないため、中央と周辺を別々に測る。", "optics", "FOV", "レンズ歪み補正"],
  "IPD": ["実眼と仮想カメラ間隔が合わないと、1 m の基準物でも大きさが違って感じられる。", "stereo", "輻輳", "アイボックス"],
  "輻輳": ["近接 UI は左右眼の視線角を大きく変える。距離と表示時間の検証が必要になる。", "stereo", "IPD", "VAC"],
  "調節": ["画面内の物体が動いても、多くの固定焦点 HMD では眼が合わせる光学距離が変わらない。", "stereo", "VAC", "輻輳"],
  "VAC": ["細かなテキストを手元へ近付ける変更は、可読性と視覚負担の両方に影響する。", "stereo", "調節", "輻輳"],
  "アイボックス": ["装着位置のずれをレンダリング解像度の問題と誤認し、端末負荷だけを上げることがある。", "stereo", "アイレリーフ", "IPD"],
  "アイレリーフ": ["眼鏡やパッド厚で同じ機種の有効 FOV が変わり、可読域や比較表に差が出る。", "stereo", "アイボックス", "FOV"],
  "Motion-to-Photon": ["同じ表示 Hz でも待ち行列や無線伝送の遅れで首振り時の応答が変わる。", "optics", "フレームバジェット", "コンポジタ"],
  "レンズ歪み補正": ["補正用の画素余裕が必要なので、実際の描画サイズをパネル解像度で代用すると帯域を誤る。", "optics", "PPD", "Swapchain"],
  "Micro-OLED": ["画素密度の高さだけでは実際の見え方は決まらない。レンズ損失と装着条件も比較する。", "optics", "PPD", "Pancake Optics"],
  "Pancake Optics": ["短い光路を実現できる一方、光効率と迷光が輝度や暗部の見え方に影響する。", "stereo", "Micro-OLED", "アイボックス"],
  "Birdbath Optics": ["光学透過型では表示の黒が現実光を遮らないため、AR の可読性を背景別に検証する。", "stereo", "FOV", "アイレリーフ"],
  "右手系": ["変換を欠くと X×Y の向きが変わり、巻き順と法線の不具合が残る。", "coordinates", "左手系", "基底変換"],
  "左手系": ["前方の符号だけ直しても回転の変換は残る。基底の三軸と姿勢を往復試験する。", "coordinates", "右手系", "基底変換"],
  "基底変換": ["位置と回転を同じ式にすると、入力の左右反転や単位変換の二重適用が起きる。", "coordinates", "ポーズ", "右手系"],
  "Euler 角": ["同じ表示角群でも軸順の違いで姿勢が変わり、アセット受け渡しで再現結果がずれる。", "coordinates", "ジンバルロック", "Axis-Angle"],
  "クォータニオン": ["ネット越しの符号差を姿勢差と誤認すると、静止した手が補間中に大きく回る。", "coordinates", "SLERP", "ポーズ"],
  "Axis-Angle": ["角速度を UI や物理に渡すとき、度とラジアン、軸の空間を取り違えやすい。", "coordinates", "クォータニオン", "Euler 角"],
  "SLERP": ["半球補正と近接分岐が無いと、符号境界と微小角で手首が跳ねる。", "coordinates", "クォータニオン", "Axis-Angle"],
  "ジンバルロック": ["pitch が特異点に近いと、ログの yaw と roll が跳ねても実姿勢は連続している場合がある。", "coordinates", "Euler 角", "クォータニオン"],
  "ローカル空間": ["掴みオフセットをワールドで保持すると、親を回しただけで道具の位置がずれる。", "coordinates", "ポーズ", "基底変換"],
  "ポーズ": ["時刻や参照空間の異なる手・頭・物体を直接比較すると、入力のずれの原因を見誤る。", "coordinates", "ローカル空間", "Local Floor"],
  "Local Floor": ["床の位置を独自の定数で足すと、座位やリセンター後にプレイヤーが二重に持ち上がる。", "coordinates", "OpenXR 1.1", "ポーズ"],
  "XR_EXT_hand_tracking": ["追跡が外れた関節を前の有効値のまま使うと、掴みが解除されない。", "coordinates", "Action Set", "ポーズ"],
  "Tile-Based GPU": ["タイル内の保持を崩す中間パスがあると、同一描画件数でも外部メモリ転送が増える。", "gpu", "Tile Resolve", "オーバードロー"],
  "Immediate-Mode GPU": ["モバイルで得た最適化結果を PCVR に移す際、帯域とドライバーの律速が変わる。", "gpu", "Tile-Based GPU", "ドローコール"],
  "オーバードロー": ["画面の大きな部分を覆う霧は少数ドローでも GPU p95 を大きく伸ばす。", "gpu", "Tile-Based GPU", "Gaussian Splatting"],
  "ドローコール": ["小さな部品が大量にある場面では、GPU より先に CPU の提出側が締切を超える。", "gpu", "Single-Pass Instanced", "プロファイリング"],
  "MSAA": ["幾何エッジは改善しても透過内部のノイズは残り、追加コピーで帯域が跳ねる場合がある。", "gpu", "Tile Resolve", "Single-Pass Instanced"],
  "FFR": ["周辺を粗くしすぎると周辺の字幕や計器が読めず、視点移動で粗さが目立つ。", "gpu", "Dynamic Foveated Rendering", "Variable Rate Shading"],
  "ASW": ["表示とアプリの更新頻度が分かれる。合成を含む FPS だけでは入力応答を判断できない。", "budget", "Application SpaceWarp", "Motion Vector Reprojection"],
  "Single-Pass Instanced": ["両眼の提出をまとめてもシェーダーの眼 ID が欠けると、右眼だけデータがずれる。", "gpu", "Mobile Multi-View", "ドローコール"],
  "Mobile Multi-View": ["設定が有効でも RHI や Device Profile で実効値が異なる。実機の提出ビュー数を確認する。", "gpu", "Single-Pass Instanced", "Forward Shading"],
  "フレームバジェット": ["周期ぎりぎりまでアプリが使うと、揺らぎやコンポジタの処理で期限を落としやすい。", "budget", "コンポジタ", "p95"],
  "コンポジタ": ["アプリ側が安定していても、他の合成レイヤーや録画との競合で表示締切が落ちる。", "budget", "Composition Layers", "Motion-to-Photon"],
  "p95": ["フレームの持続負荷に向くが、部屋切替の一瞬だけの停止には p99 やタイムラインも要る。", "budget", "フレームバジェット", "ベンチマーク"],
  "Gaussian Splatting": ["ステレオでソートと合成の負荷が増える。左右の見え方と占有率を別々に検証する。", "gpu", "オーバードロー", "フレームバジェット"],
  "Composition Layers": ["静的文字の鮮明さを維持できるが、レイヤーの順序、解像度、上限は実行環境で違う。", "optics", "コンポジタ", "Swapchain", "Spatial Containers"],
  "Application SpaceWarp": ["半速描画で実描画の時間予算を増やせるが、速度や深度が欠ける材質は遮蔽境界で崩れる。", "budget", "Motion Vector Reprojection", "ASW"],
  "Dynamic Foveated Rendering": ["視線が無効なときのフォールバックと、視線から品質変更までの遅延を設計する。", "gpu", "Eye Gaze Interaction", "FFR"],
  "Motion Vector Reprojection": ["画面外や隠れていた領域の画素は元フレームにないため、遮蔽解除に特有の変形が出る。", "budget", "Application SpaceWarp", "コンポジタ"],
  "Tile Resolve": ["アプリの中間カラー読み出しで意図しない解決と帯域転送が起きる。", "gpu", "MSAA", "Tile-Based GPU"],
  "Variable Rate Shading": ["ピクセル負荷を削れるが、提出や頂点が律速の場面では効果を期待しづらい。", "gpu", "FFR", "Dynamic Foveated Rendering"],
  "Foveated Streaming": ["転送品質を配分してもアプリのシェーディング負荷が減るとは限らず、各区間の遅延を測る。", "optics", "Dynamic Foveated Rendering", "Motion-to-Photon"],
  "OpenXR": ["機種固有機能は拡張列挙とシステムプロパティを確認し、無ければ代替入力へ切り替える。", "coordinates", "OpenXR 1.1", "XR ランタイム"],
  "XR ランタイム": ["同じ HMD でも PC と単体構成で使用可能な機能やフレーム調整が変わる。", "budget", "OpenXR", "コンポジタ"],
  "Interaction Profile": ["固定したデバイスのボタン名だけで実装すると、別機種で同じ Grab 動作が失われる。", "coordinates", "Action Set", "OpenXR"],
  "Action Set": ["フォーカスの無い状態や UI 切替で古い押下状態が残ると、復帰後に意図しない操作が出る。", "coordinates", "Interaction Profile", "XR_EXT_hand_tracking"],
  "Swapchain": ["Acquire/Wait/Release の順序やサイズを誤ると、画像再利用中の競合や片眼描画が起きる。", "optics", "Composition Layers", "OpenXR"],
  "XRI": ["掴みの移動方式は追従性と衝突の結果を変える。エディターだけで選定すると取りこぼしが出る。", "coordinates", "ポーズ", "Action Set"],
  "URP": ["追加 Renderer Feature で両眼配列や MSAA の render pass を壊す場合がある。", "gpu", "Single-Pass Instanced", "Tile Resolve"],
  "UV2": ["チャネルが存在しても島の重複があると、ライトを焼いた後に別の部品へ影が写る。", "gpu", "Forward Shading", "再現手順"],
  "UdonSharp": ["毎フレーム同期する設計やローカルの OSC とワールド同期の混同が、端末差と通信負荷を生む。", "budget", "OSC", "ベンチマーク"],
  "OSC": ["UDP は到着と順序を保証しない。連続値の鮮度とイベントの取りこぼしを分けて扱う。", "budget", "UdonSharp", "Motion-to-Photon"],
  "Forward Shading": ["シーン内ライトや透明物が増えると、フレームバジェットの中で選んだ利点が薄れる。", "gpu", "Mobile Multi-View", "MSAA"],
  "OpenXR 1.1": ["コア昇格機能と任意拡張を混ぜると、ランタイムのバージョン別フォールバックを誤る。", "coordinates", "OpenXR", "Local Floor"],
  "Passthrough Depth API": ["推定深度には遅れや穴があり、細い物体と動く物体に仮想色が漏れる。", "stereo", "Spatial Anchors", "Composition Layers"],
  "Compositor Services": ["visionOS の描画提出時刻と使用可能な情報は Apple の API 契約で決まる。", "budget", "コンポジタ", "Composition Layers"],
  "Eye Gaze Interaction": ["視線入力が使えても生の視線データや DFR が同じ経路で使えるとは限らない。", "stereo", "Dynamic Foveated Rendering", "Interaction Profile"],
  "Spatial Entity Framework": ["検出完了と有効な追跡は別。ランタイムの能力を問い合わせて、必要な要素をスナップショットから選ぶ。", "coordinates", "Spatial Anchors", "XR_EXT_spatial_image_tracking"],
  "Spatial Containers": ["すべてのランタイムが実装済みとは限らない。対応時は配置や入力の責務を OS とアプリ間で分ける。", "stereo", "Composition Layers", "OpenXR 1.1"],
  "XR_EXT_spatial_image_tracking": ["画像が見切れた場合や姿勢更新が止まった場合の表示を決め、追跡と発見を別々に計測する。", "coordinates", "Spatial Entity Framework", "ポーズ"],
  "Spatial Anchors": ["再ローカライズやアンカー未解決時に実物と仮想物の対応をどう回復するか決めておく。", "coordinates", "Local Floor", "Spatial Entity Framework", "Passthrough Depth API"],
  "感覚不一致": ["移動方式だけを変えても描画遅延が残れば不快感が続き、原因を誤認する。", "comfort", "オプティックフロー", "Motion-to-Photon"],
  "オプティックフロー": ["近い壁と周辺視界では移動刺激が強く、同じ速度でも経路によって体験が異なる。", "locomotion", "感覚不一致", "ビネット"],
  "ビネット": ["強い設定は視野周辺の障害物や操作案内を隠すため、強度と解除条件を試験する。", "locomotion", "オプティックフロー", "スナップターン"],
  "スナップターン": ["押し続けた時の連続発火を防ぎ、旋回後に利用者が方位を失わない角度を選ぶ。", "locomotion", "ビネット", "テレポート"],
  "テレポート": ["移動刺激を減らせるが、到達不可の表示や移動後の向きが曖昧だとタスクを阻害する。", "locomotion", "スナップターン", "プレイ境界"],
  "ルームスケール": ["ソフト上で届く位置でも、現実の壁と座位の操作範囲を考慮する必要がある。", "locomotion", "プレイ境界", "到達範囲"],
  "プレイ境界": ["境界の有無と形はランタイムで異なる。アプリの移動系と利用者の実際の安全確保は別に扱う。", "locomotion", "ルームスケール", "Local Floor"],
  "到達範囲": ["利き手や着座状態によって、同じ UI に手が届くかが変わる。停止操作は別経路も試す。", "locomotion", "ルームスケール", "SSQ"],
  "SSQ": ["報告に対象者数と離脱理由がなければ、完了者の平均だけで弱点を見失う。", "comfort", "感覚不一致", "A/B 比較"],
  "STAR": ["率だけを記すと、採用側が本人の技術判断や比較条件を追えない。", "budget", "ベンチマーク", "再現手順"],
  "ベンチマーク": ["条件と機材を固定していない数値は、改善判断も第三者の追試もできない。", "budget", "p95", "A/B 比較"],
  "プロファイリング": ["GPU 待ちを CPU 実作業と混ぜると、CPU 最適化へ時間を使っても締切落ちが残る。", "gpu", "ドローコール", "フレームバジェット"],
  "再現手順": ["検証経路やエンジン版の欠落で、同じ数値や不具合を採用側が確認できなくなる。", "budget", "既知の制約", "ベンチマーク"],
  "スキルマトリクス": ["技術名の自称だけでは弱点を判断できないため、各軸を再現可能な証拠と結ぶ。", "budget", "STAR", "ベンチマーク"],
  "既知の制約": ["未試験の端末や場面が明示されていると、読み手が成果の適用範囲を判断できる。", "budget", "再現手順", "アセット帰属"],
  "アセット帰属": ["外部素材と自作範囲を区別しないと、レビュー対象の技術と配布できる範囲が曖昧になる。", "gpu", "STAR", "既知の制約"],
  "A/B 比較": ["熱や経路を同時に変えると因果を説明できない。ラン順と分布を記録する。", "budget", "ベンチマーク", "p95"],
}

const sources: Partial<Record<string, string>> = {
  'OpenXR 1.1': 'https://registry.khronos.org/OpenXR/specs/1.1-khr/html/xrspec.html',
  'Spatial Entity Framework': 'https://registry.khronos.org/OpenXR/specs/1.1/man/html/XR_EXT_spatial_entity.html',
  'Spatial Containers': 'https://www.khronos.org/blog/openxr-spatial-containers',
  XR_EXT_spatial_image_tracking: 'https://registry.khronos.org/OpenXR/specs/1.1/man/html/XR_EXT_spatial_image_tracking.html',
  'Application SpaceWarp': 'https://developers.meta.com/vr/documentation/native/android/mobile-asw/',
  'Passthrough Depth API': 'https://developers.meta.com/vr/documentation/native/android/mobile-depth/',
  'Compositor Services': 'https://developer.apple.com/documentation/CompositorServices',
  'Foveated Streaming': 'https://developer.apple.com/documentation/foveatedstreaming',
}

export const GLOSSARY: readonly GlossaryEntry[] = (Object.keys(terms) as TrackId[]).flatMap((category) =>
  terms[category].map(([term, definition, aliases]) => {
    const [whyItMatters, tool, ...relatedIds] = fieldNotes[term]
    return { id: term, term, category, definition, aliases, whyItMatters, relatedIds, deepLink: links[tool], sourceUrl: sources[term] }
  }))

export function searchGlossary(query: string, category?: TrackId) {
  const normalize = (part: string) => part.normalize('NFKC').toLowerCase()
  const keywords = normalize(query).trim().split(/\s+/).filter(Boolean)
  return GLOSSARY.filter((entry) => {
    if (category && entry.category !== category) return false
    const searchable = normalize(`${entry.term} ${entry.aliases ?? ''} ${entry.definition}`)
    return keywords.every((word) => searchable.includes(word))
  })
}
