# VR Forge v1.5.0

VR 開発会社への就職レベル到達と、学んだ知識・制作した VR ツールのポートフォリオ提出を一貫支援するデスクトップアプリ（Tauri v2 + React 19 + TypeScript + Three.js + Rust）。

## DevKit の使い方

Dashboard のランチャーから 6 つのワークスペースへ移動できます。どの画面でも `Ctrl+K` でコマンドパレットを開き、`Scaffold`、`VMC`、`Logcat`、`OpenXR 診断`、`VAC`、`netcode-budget` を検索して Enter で対象タブを開けます。

- **プロジェクト生成**（Tool Studio）では Unity 6（URP・OpenXR・XRI）、Unreal Engine 5（OpenXR）、Godot 4（OpenXR）、WebXR（Three.js・A-Frame）の雛形とセットアップ手順を生成します。ZIP でダウンロードでき、デスクトップ版ではフォルダにも書き出せます。
- **ローカルプロジェクト監査**（Calculators）では Unity・Unreal・Godot の XR プロジェクト設定を確認できます。推奨パッチは差分を確認して適用し、直前の変更は `.vr-forge-backups/` からロールバックできます。
- **3D Lab** では GLSL を編集してシェーダーを試し、GLB / VRM のボーン割り当てや VRM の Spring Bone を解析できます。WebXR のローカル配信では USB 接続した HMD に ADB ポート転送でシーンやモデルを表示できます。LAN 公開は任意です。
- **仮想入力 / VMC**（Tool Studio）では HMD・腰・両手の仮想 6DoF 入力を使った VMC と、コントローラー入力を使った VRChat OSC を試せます。手動入力とシナリオ再生でメッセージを確認し、単発送信・ループ送信やモック応答をテストできます。

ローカル監査・パッチ、WebXR 配信、UDP 送信・モック応答、実機操作、OpenXR 診断にはデスクトップ版が必要です。Quest / Android XR の実機操作には Android SDK Platform-Tools と端末側の USB デバッグ許可も必要です。

## Phase 6〜9 の追加機能

- **Devices → 実機と APK** ではワイヤレス ADB 接続、APK の 1 クリックデプロイ、起動と Logcat の自動開始、scrcpy による画面ミラーリングができます。起動にはパッケージ名を指定し、ミラーリングには scrcpy を PATH に追加してください。
- **Devices → 性能とチューニング** では Quest の更新頻度などを調整し、実機の FPS やフレーム時間をライブグラフで確認できます。端末を切り替える前に Profiler CSV を保存してください。
- **Tool Studio → Action Map** では OpenXR のアクションとコントローラー入力の割り当てを編集し、互換性を確認して Unity 用の `.inputactions` などを書き出せます。
- **3D Lab** では GLB / VRM の埋め込みテクスチャを縮小し、軽量化したモデルを別ファイルに書き出せます。変換前後の容量やメモリ使用量の目安を比較できます。
- **Calculators → 空間 UI 可読性** は `Ctrl+K` → `VAC` で開けます。手元 HUD、作業パネル、シアター UI、ワールド看板から選び、距離や文字サイズを調整します。選択中の HMD の平均 PPD から文字の実効ピクセル数を推定し、視角と合わせて可読性を判定します。推奨最小サイズを適用し、輻輳調節矛盾（VAC）の距離図で快適範囲（1.2〜3 m）を確認できます。

## Phase 10〜13 の追加機能

- **Phase 10 | Calculators → ストア審査プリフライト** で Meta・SteamVR・VRChat 向けの提出前チェックを行えます。デスクトップ版では APK を選択して静的解析できます。Web 版でもチェックリストの手動確認と Markdown レポートの保存ができます。
- **Phase 11 | Tool Studio → 音響・触覚** では、音源の位置を変えながら HRTF による空間オーディオを 3D 試聴できます。「ハプティクス」に切り替えると振動波形を編集し、生成したコードをコピーまたは保存できます。
- **Phase 12 | Devices → ファイル管理** はデスクトップ版の実機ファイルエクスプローラです。ADB 接続した端末の `/sdcard/` 以下を開き、ファイルを PC に保存（Pull）したり、PC から表示中のフォルダに送信（Push）したりできます。
- **Phase 13 | Calculators → ネットコード帯域** はマルチプレイヤー VR の帯域と同期遅延を試算します。`Ctrl+K` で `netcode-budget` を検索し、40 人のソーシャルワールド、8 人の協力ゲーム、20 人の遠隔会議、2 人の低遅延対戦から選びます。人数、更新頻度、トラッキング点数、圧縮方式、音声、同時話者数、RTT、ジッターを変えて、端末の上り・下り、サーバー総下り、推奨補間バッファ、体感モーション遅延を比較できます。

## Phase 14〜17 の追加機能

- **Phase 14 | Calculators → MR プレイエリア** では部屋寸法・家具占有率・身長・パススルー設定・室内照度から Guardian 安全距離・残りアプリ GPU 予算・MR UI コントラスト比を算出し、2D 俯瞰図と Unity / Unreal / Godot / WebXR の MR セットアップコードを出力できます。
- **Phase 15 | Tool Studio → ハンドトラッキング** では OpenXR `XR_EXT_hand_tracking` 26 関節の骨格 SVG ビューア上でピンチ距離・5 指カール・掌向き・ノイズ振幅・ヒステリシス（Enter/Exit）を検証し、4 エンジン向けジェスチャー判定コードを出力できます。
- **Phase 16 | 3D Lab → テクスチャ圧縮・VRAM** では ASTC（4×4/6×6/8×8）・BC7・BC1・ETC2・RGBA8/16F のブロック切り上げ VRAM と帯域を Quest 2 / Quest 3 / PCVR 予算で比較し、画像劣化プレビューと `toktx` / `astcenc` / `basisu` / Unity `AssetPostprocessor` スクリプトを生成できます。
- **Phase 17 | Devices → クラッシュ解析** では Logcat（`-v time` / `threadtime` / UTF-16LE BOM 対応）から Native シグナル・Java/Kotlin 例外・ANR・OOM・OpenXR エラー・GPU Watchdog を分類し、シリアル・パス・メール・IP を匿名化した Markdown 再現レポートを出力できます。Desktop 版では接続中の実機から直近 500 行を 1 クリック取得でき、Web 版でもサンプルや外部ログで試せます。

## Phase 18〜20 ＆ v0.2.0 の追加機能

- **Phase 18 | Calculators → フォービエーション** では固定フォービエーション（FFR）と視線追跡フォービエーション（ETFR）のシェーディング削減率・推定 GPU 時間短縮・サッカード追従遅延リスクを 2D 視野リング図で比較し、Unity / Unreal / Godot 4 / OpenXR C++ 設定を出力できます。
- **Phase 19 | 3D Lab → VR カラー・OLED** では Fast-LCD / Mini-LED / Micro-OLED の黒レベル・コントラスト・Black Smear 対策暗部リフトと None / Reinhard / ACES Filmic / AgX トーンマッパーを Canvas リアルタイム比較およびトーンカーブ SVG で評価できます。
- **Phase 20 | Tool Studio → XR 回帰 CI** では目標 FPS・GPU/APK/VRAM 予算・ABI 条件から、GitHub Actions ワークフロー（`.github/workflows/xr-preflight-ci.yml`）・ゼロ依存 Python 検証スクリプト（`scripts/check_xr_budget.py`）・設定 JSON を一括生成して ZIP 保存できます。
- **エンジン監査拡充 ＆ ビルド最適化（v0.2.0）**: Unity（IL2CPP / ARM64 / Linear）・Unreal（Instanced Stereo / MobileHDR / Passthrough）・Godot（Foveation / VRS / VSync）のローカル監査＆安全パッチを拡充し、Vite 8 チャンク分割で初期エントリを 140 kB 台へ軽量化しました。Windows ポータブル EXE は `pnpm build:win`（`scripts/build-win.sh`）で 1 コマンド生成できます。

### ネットコードの試算条件

グラフは 2〜80 人での端末ごとの下り帯域を示します。全員が他の全員の動作を受信し、1 ティックの集約ペイロードが 1200 B を超えると分割し、各パケットに 40 B を加算します。音声は上りに自分の発話分、下りに同時話者分を加算します。体感遅延は RTT の半分と補間バッファ（1 ティック分の時間とジッターの 2 倍の合計をミリ秒単位で切り上げ）の合計です。

判定は設計用の目安です。MTU 超過、端末下り 1000 kbps 以上、サーバー総下り 50 Mbps 以上、体感遅延 100 ms 以上のいずれかで「注意」とします。端末下り 3000 kbps 以上、サーバー総下り 150 Mbps 以上、体感遅延 180 ms 以上のいずれかで「過負荷」を優先します。

## Phase 21〜32 ＆ Academy / Portfolio 拡充

- **Phase 21 | Calculators → ボトルネック診断** では CPU / GPU のフレーム時間、VRAM、メモリ帯域、サーマル、遅延・再投影から原因候補の上位 3 件と優先対策を提示します。対策から関連ツールを 1 クリックで開き、診断レポートを Markdown で出力できます。`Ctrl+K` の検索語は `bottleneck-wizard` です。
- **Phase 22 | Calculators → HMD 比較・移植** では 15 種の HMD プロファイルから最大 6 台を選び、仕様をマトリクスで横並びに比較できます。移植元から移植先への差分、推定難易度、優先順のチェックリストを確認し、移植計画を Markdown で出力できます。`Ctrl+K` の検索語は `hmd-porting` です。
- **Phase 23 | Tool Studio → XR シナリオ** では 6DoF、ハンドジェスチャー、OSC、予算アサーションを組み合わせた決定論的リプレイシナリオを編集できます。4 トラックの SVG タイムラインでイベントを確認し、JSON / Node.js / Unity C# で出力できます。`Ctrl+K` の検索語は `studio:xr-scenario` です。
- **Phase 24 | Tool Studio → VRChat・Unity 素材** では MatCap・Toon ランプ・Expression アイコン・Emission マスク・シームレス PBR（Albedo / Normal / Roughness）の PNG 生成、VRChat アバターギミック／PhysBone／256 bit 予算検証、VRChat（UdonSharp）＆ Unity 6 URP（XRI 3.x / HLSL Stereo シェーダー）切替対応のワールド素材パック、5 種の簡易 3D プロップ GLB＋Unity Prefab セットアップ C# を一括生成できます。`Ctrl+K` の検索語は `studio:vrchat-assets` です。
- **Phase 32 | Helium High の表示改善**　通知は右下に表示されます。OSC の送信・待受ポートを横に並べ、ログ操作を右側にまとめました。アトラスの名前と画像は上下に分け、UV 表は小数点以下 4 桁で表示します。JSON と C# の出力精度は変わりません。
- **Phase 31 | Unity プロジェクトへの直接配置**　デスクトップ版の「VRChat・Unity 素材」で Unity プロジェクトを選び、「Unity へ直接配置」で新規・上書き・変更なしの一覧を確認してから配置できます。配置前のバックアップと SHA-256 による整合性確認に対応し、「直前の配置をロールバック」で元に戻せます。
- **Phase 30 | テクスチャアトラス**　「VRChat・Unity 素材」で画像を 2×2 または 4×4 にまとめ、Quest 向けの DrawCall 削減見込みを確認できます。PNG と Unity 用の UV 情報を書き出す前に「3D Lab で試着」で仕上がりを確認できます。
- **Phase 29 | アバターギミックのライブテスト**　Tool Studio → VRChat・Unity 素材 → モード 2 で「OSC ライブテストへ送る」を押すと、OSC テスターに現在の設定が開きます。VRChat 側で OSC を有効にして、Host と送信 Port（初期値 `127.0.0.1:9000`）を確認してください。トグル・発光量・衣装番号を操作すると、デスクトップ版は `/avatar/parameters/<パラメータ名>` に即時送信します。Web 版は引数とログのプレビューのみです。「初期値へ全リセット」は全項目の初期値を送信し、「クリア」は送信せずにパッドを閉じます。パッドとギミックの編集内容はセッション内だけで保持します。
- **Phase 28 | 表示と操作の改善**　3D プロップの輪郭と床のグリッドで暗い素材の形状を確認できます。アバター診断では PC・Quest のランクを色分けし、削減項目があるときはプランを開いた状態で表示します。
- **Phase 27 | 3D Lab で試着**　「VRChat・Unity 素材」のテクスチャ、ワールド素材、3D プロップから試着ボタンを押すと、ファイルを保存せずに「GLB / VRM 監査」で WebGL プレビューが開きます。GLB は生成した形状を表示し、PBR 3 枚組・MatCap・Toon ランプは球体に適用します。素材試着時の統計は表示用の球体を含みます。「ワイヤーフレーム表示」で三角形の分割を確認できます。試着データは `workspace.json` に保存されません。
- **Phase 26 | アバターランク診断・最適化** は Tool Studio →「VRChat・Unity 素材」の第 5 モードです。64 MiB 以下の GLB / VRM または 4 種のプリセットから、PC・Quest の推定ランクと目標までの削減量を確認できます。11 項目の簡易診断で、PhysBone は揺れ物から、画像メモリは埋め込み PNG / JPEG から、ダウンロード容量は入力ファイルのサイズから推定します。実測値は手入力でき、最終判定は VRChat SDK で確認してください。
  - 優先順の計画（Markdown）、診断結果（JSON）、Unity Editor 用 C# を個別・ZIP・`.unitypackage` で保存できます。Unity でルートを選び、`Tools/VR Forge/Avatar Optimizer` から診断します。設定を適用すると共有テクスチャの Max Size と Android の ASTC 6×6 設定が変わります。元画像は保持されます。
- **Phase 25 | Unity パッケージの直接出力** では「VRChat・Unity 素材」の全 6 モードから「.unitypackage 保存」で素材と設定をまとめて書き出せます。デスクトップ版では保存先を選択でき（上限 16 MiB）、Web 版ではブラウザーからダウンロードできます。Unity にインポートすると、素材は `Assets/VRForge/` 内の種類別フォルダーに、エディター専用 C# は各素材の `Editor/` に入ります。同じパスの素材は再出力時も同じ GUID を使います。
- **Academy ＆ Portfolio Studio 拡充** では Phase 14〜20 の専門用語 12 語を追加し、用語集は計 124 語になりました。追加用語から対応ツールを直接開けます。Portfolio Studio では MR 安全設計、ハンドトラッキング、テクスチャ圧縮、XR 回帰 CI の 4 種の STAR テンプレートを使え、提出前チェックで概要と STAR 欄の未記入箇所を検出します。

## Phase 33〜37 の追加機能

- **Phase 33 | GitHub Actions CI と Windows 自動リリース**　フロントエンドと Linux / Windows の Rust を検証する CI と、バージョンタグによる Windows 自動リリースを導入しました。
- **Phase 34 | Calculators → ライティング予算**　VRChat ワールドのライトマップ VRAM、配信容量、照明負荷を PC / Quest 向けに試算します。結果を Markdown に保存し、Unity 用の設定スクリプトを C# または `.unitypackage` で書き出せます。コマンドパレットの検索語は `world-lighting-budget` です。
- **Phase 35 | 3D Lab → GLB / VRM 監査**　BlendShape の表情プリセットを試し、リップシンク用 Viseme の充足状況を確認できます。調整した表情を FX スロットに記録し、VRChat 向けに JSON または `.unitypackage` で保存できます。
- **Phase 36 | Tool Studio → VRChat・Unity 素材 → シェーダープリセット**　lilToon・Poiyomi・VRChat Mobile Toon Lit の設定を編集し、球体プレビューと Quest 互換性を確認できます。プリセットは ZIP または `.unitypackage`、プレビューは PNG で保存できます。
- **Phase 37 | Windows NSIS インストーラー**　`pnpm build:win:nsis` で、現在のユーザー向けにインストールする日本語・英語の言語選択付きセットアップを生成できます。

## Phase 39〜42 の追加機能

- **Phase 39 | Tool Studio → VRChat・Unity 素材 → UdonSharp (U#)**　ミラーやテレポートなど 6 種のワールドギミックを生成できます。`UdonSharpProgramAsset` の接続ガイドと Unity Editor 用セットアップスクリプトが付き、`.unitypackage` の保存や Unity プロジェクトへの直接配置ができます。
- **Phase 40 | Calculators → PhysBone 予算**　ボーンチェーンごとの対象 Transform 数と衝突判定数を試算し、PC / Quest のランク上限と比較できます。Unity Editor 用セットアップスクリプトは C# または `.unitypackage` で保存できます。
- **Phase 41 | Calculators → Quest 互換性監査**　デスクトップ版では Unity プロジェクトの `Assets/` と `Packages/` を Rust で読み取り専用スキャンし、シェーダー、テクスチャ、オーディオ、メッシュの確認箇所を表示します。Unity Editor 用パッチで元画像を保持したまま Android 向け ASTC 6×6 とミップマップを設定できます。直接配置したパッチは配置前の状態に戻せます。
- **Phase 42 | GitHub Actions の Windows リリース**　バージョンタグをプッシュすると、ポータブル EXE と NSIS セットアップ EXE をビルド・検証して GitHub Releases に公開します。`SHA256SUMS.txt` には両方の SHA-256 が 1 行ずつ入ります。

## Phase 43〜46 の追加機能

- **Phase 43 | Tool Studio → VRChat・Unity 素材 → 衣装・マテリアル切替**　衣装やマテリアル、小物の切替を設定し、Modular Avatar または VRChat SDK3 向けに書き出せます。
- **Phase 44 | Tool Studio → OSC テスター**　VRChat アバター JSON からパラメータを読み込んでライブ操作し、値の組み合わせをスナップショットとして保存・適用できます。
- **Phase 45 | 3D Lab → GLB / VRM 監査**　最適化前後のモデルを比較し、差分をポートフォリオのベンチマークや Markdown レポートに保存できます。
- **Phase 46 | 表示と Quest 互換性監査**　Studio の「VRChat・Unity 素材」9 モードを横スクロール式の 1 行にまとめました。PhysBone 予算は KPI バーの色と使用率で確認でき、Quest 互換性監査はより多くの Unity 組み込みシェーダーを識別します。

## Phase 47〜50 の追加機能

- **Phase 47 | Tool Studio → VRChat・Unity 素材 → Contact 設計**　Receiver・Sender・PhysBone Collider を設定し、PC / Quest の推定ランクと同期ビットを確認できます。Unity 用の設定を ZIP または `.unitypackage` で保存できます。
- **Phase 48 | Calculators → 描画・Occlusion 予算**　VRChat ワールドの SetPass・Batches・GPU 時間を PC / Quest 向けに試算し、バッチングや Occlusion を適用する前後の削減量を比較できます。
- **Phase 49 | Calculators → VRChat 公開プリフライト**　アバターとワールドの容量、Quest 互換性、SDK 設定を公開前に確認できます。結果は合格・注意・不合格で絞り込め、Markdown または JSON で保存できます。

## Phase 51〜54 の追加機能

- **Phase 51 | Tool Studio → VRChat・Unity 素材 → 表情・ハンドサイン**　左右のジェスチャーに表情を割り当て、同期ビットを確認できます。`GestureLeft` / `GestureRight` は VRChat 仕様で読み取り専用です。OSC テストにはネットワーク非同期のローカル Int パラメータ `VRForge_FxTest`（0 bit）を使います。`0` でジェスチャー追従に戻り、`1` から順に各表情スロットを表示します。
- **Phase 52 | Calculators → Udon 同期帯域**　チャンネルの同期方式、型、更新頻度を設定し、人数別の送受信帯域、ペイロード上限、最適化前後の削減量を確認できます。UdonSharp テンプレートと Markdown レポートを保存できます。
- **Phase 53 | Calculators → AudioLink・PP 負荷**　AudioLink や Bloom などの設定から GPU 時間と VRAM を PC / Quest 向けに試算し、Quest 向けのフォールバックを適用した場合の負荷を比較できます。Unity Editor 用の監査スクリプトと Markdown レポートを保存できます。

## Phase 55〜58 の追加機能

- **Phase 55 | Tool Studio → VRChat・Unity 素材 → VRC Constraint**　追従元や軸ロック、ワールド固定を設定し、PC / Quest の推定ランクと同期ビットを確認できます。Modular Avatar または VRChat SDK3 向けの設定を ZIP または `.unitypackage` で保存できます。
- **Phase 56 | Calculators → オーディオ・ボイス**　Near / Far 距離を設定してボイスの減衰を確認し、音源や圧縮設定から PC / Quest の RAM と CPU 負荷を試算できます。Unity Editor 用の監査スクリプト、UdonSharp テンプレート、Markdown レポートを保存できます。
- **Phase 57 | Calculators → メモリ・DL容量**　アバターやワールドの VRAM と推定ダウンロード容量を PC / Quest 向けに試算し、圧縮や解像度を調整した前後の容量を比較できます。Unity Editor 用の監査スクリプトと Markdown / JSON レポートを保存できます。
- **Phase 58 | Helium High 視覚監査の反映**　同期ビットの使用率、距離減衰グラフの凡例、最適化前後の容量差を確認しやすくしました。

## Phase 59〜61 の追加機能

- **Phase 59 | Academy ＆ Portfolio Studio 拡充**　専門用語を 12 語追加して計 136 語とし、`Ctrl+K` から用語を検索できるようにしました。Portfolio Studio に STAR テンプレート 4 種を追加し、計 8 種に拡充しました。
- **Phase 60 | Calculators と Studio の操作改善**　Calculators の 21 タブにカテゴリフィルタとクイック検索を追加しました。VRChat・Unity 素材の 12 モードはカテゴリで切り替えられ、mode ディープリンクに対応します。
- **Phase 61 | Helium High 視覚監査の反映**　Studio のモード選択を折り返し表示し、主要ボタンを `.primary` に統一しました。Portfolio のテンプレートを初期状態で折りたたみ、2 行の全文表示とプレビューの暗色読み込みに対応しました。

## Phase 63〜66 の追加機能

- **Phase 63 | Udon PlayerData 永続化**　永続化スキーマを設計し、100 KiB の容量を診断できます。データ保護に対応した UdonSharp（U#）と Unity Editor 用 C# を生成できます。
- **Phase 64 | Shader Fallback・LOD 予算**　PC / Quest の最適化前後と距離別の負荷をシミュレーションできます。`Material.GetTag` と Quest 許可シェーダーの完全一致による監査を行う Unity Editor 用 C# を生成できます。
- **Phase 65 | Animator・Modular Avatar 構造監査**　Write Defaults（WD）の混在と 256 bit の同期予算を確認できます。コントローラー間の WD 混在を監査する Unity Editor 用 C# を生成できます。
- **Phase 66 | Helium High 視覚監査の反映**　2 カラムの入力ラベルを整列し、注意アイコンを併記して判定を確認しやすくしました。

## 主な機能（7 ワークスペース）

1. **Dashboard**: 6 軸スキルレーダー、就職準備度スコア、ポートフォリオ提出チェックリスト。
2. **Calculators**: 光学 PPD/FOV 計算機、フレームバジェット & GPU/VRChat 最適化監査（Blender/Unity/Unreal 監査 JSON 読込・Markdown レポート出力）、IPD/VR 酔い診断、4 座標系（OpenXR / Unity / Unreal / Blender）変換、空間 UI 可読性・VAC チェッカー、ネットコード帯域、プロファイラ CSV 比較、GLB / VRM 監査記録、ストア審査プリフライト、ボトルネック診断、HMD 比較・移植。
3. **3D Lab**: Three.js の基本4シーン（Stereo Frustum / 4 座標系 & Quaternion / Locomotion & Vignette / GPU Profiler & Overdraw）、計器オーバーレイ（`H`）、高解像度 PNG 撮影（`Ctrl+Shift+S`）と作品添付。
4. **Tool Studio**: Rust 実 UDP OSC 送受信テスター（Pause・アドレス絞込対応）、8 種の実務コード/連携ブリッジ生成器（Unity XRI / Unity Editor Bridge / UdonSharp / URP VR Shader / OpenXR C++ / Blender Python Add-on / Unreal Engine VR Audit & `DefaultEngine.ini` / VRChat OSC）、XR 回帰 CI、XR シナリオ（入力リプレイ・回帰シナリオ出力）。
5. **Devices**（`Ctrl+5`）で Meta Quest / Android XR の接続確認、APK 管理、Logcat の絞り込みと保存、スクリーンショットの作品添付、MP4 録画ができます。PCVR の OpenXR 診断ではランタイム候補と API レイヤーを確認できます。
6. **Academy**: 6 トラック 24 レッスン、基礎クイズ 24 問、技術面接・実務トラブル演習 12 問、専門用語集 136 語（超入門 / 基礎 / 現場の難易度とやさしいひとこと解説付き）。「入門・機材ガイド」は初学者向けの Level 0〜4（コピーして動く A-Frame サンプル付き）と VR 機材開発を扱う H-1〜H-3（6 大サブシステム、BOM 構成比の公開推定、EVT / DVT / PVT の試作ゲート）の 8 モジュールです。単語辞書はどの画面からでも `Ctrl+Shift+D` で開け、対応用語から関連ツールへ直接移動できます。
7. **Portfolio Studio**: STAR テンプレート 8 種と未記入検出、STAR・Before/After 数値・自作範囲編集、外部 PNG/WebP 添付、3D Lab 条件復元、ライブプレビュー＆ 3 形式提出出力（スタンドアロン HTML + PDF 印刷 / GitHub リポジトリ一式 / STAR Markdown）。
- **AI Engine Hub**: Local LLM（Ollama / LM Studio / llama.cpp）および Cloud CLI（Codex / Claude Code / Gemini / Grok）への統一接続（面接添削・コードレビュー・STAR 推敲）。

## 開発・ビルドコマンド

```bash
pnpm install
pnpm dev              # Web プレビュー (http://localhost:1420)
pnpm tauri dev        # Tauri v2 デスクトップ起動
pnpm typecheck        # TypeScript 型チェック
pnpm test             # Vitest 単体テスト
pnpm build            # Frontend 本番ビルド
pnpm verify:ui        # UI トークン・コントラストの検証
pnpm verify:bundle    # ビルド後のバンドル検証
pnpm build:win        # Windows ポータブル EXE
pnpm build:win:nsis   # Windows ポータブル EXE と NSIS インストーラー
cargo test --lib --locked --manifest-path src-tauri/Cargo.toml
node scripts/check-release-version.mjs v1.5.0
node --test tests/ci/workflows.test.mjs tests/ci/release-version.test.mjs
```

Windows 用のビルドは WSL2 から Windows 版 Cargo と cargo-tauri を使います。`pnpm build:win` は `VR Forge.exe` を `dist-win/` と配置先にコピーします。`pnpm build:win:nsis` は同じ 2 箇所に `*-setup.exe` もコピーします。配置先は `WIN_DEPLOY_DIR` または `--deploy-dir` で指定できます。

> WSL2 / Linux で `.deb` や `.AppImage` バンドルを作成する場合のみ `sudo apt install librsvg2-dev` が必要です。
