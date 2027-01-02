# 変更履歴

## [1.9.0]

- **Phase 95 | 3D Lab 第 9 シーン「Passthrough Depth & Anchor」**　仮想ターゲット距離・実物遮蔽面距離・Hard / Soft / Off の深度モード・深度ノイズ・アンカードリフト・許容範囲リング（10 / 20 mm）を 3 視点で比較可視化し、遮蔽状態・境界推定誤差・アンカー安定性・再ローカライズリスクをリアルタイムで算出するシミュレーターを追加しました。
- **Phase 96 | 実機ライブ性能の自動停止計測・タイミング診断・XR CI 連携**　`DevicePerfPanel` に 15 / 30 / 60 秒の自動停止タイマーと残り秒数表示を追加しました。P50 / P95 / P99・ジッター・最大連続超過バースト・開始時点からの温度変化（現在・最大上昇）を自動診断ストリップにまとめ、XR 回帰 CI 向けの `metrics.json` 保存と Markdown 診断出力に対応しました。
- **Phase 97 | Helium High 視覚監査ポリッシュと v1.9.0 リリース準備**　実機ライブ性能の温度変化（開始比・最大上昇）の表記統一、KPI 2 行目の「メモリ / 合計 (MB)」のベースライン整列、診断箇条書きの区切りを反映し、Helium High 視覚監査（`VISUAL_VERDICT: PASS`）・Astra クロスチェック・全検証・Windows NSIS ビルドを確認しました。

## [1.8.0]

- **Phase 91 | 共有レビュー用スナップショット差分比較**　Dashboard にワークスペースの準備度・チェックリスト・スキル・作品カバレッジを JSON で書き出し・読み込みし、ベースラインと現在値（または 2 つの共有スナップショット）を項目別に差分比較・Markdown 出力できるパネルを追加しました。
- **Phase 92 | Unity / Unreal 向け CI ベンチマーク回帰ゲート生成強化**　XR 回帰 CI ジェネレータにベースライン比較回帰ゲート（GPU 悪化上限 %・VRAM 増加上限 MB・FPS 低下上限 %、`Decimal` 厳密比較）、`$GITHUB_STEP_SUMMARY` への Markdown 判定表出力、および `artifacts/baseline.sample.json` 同梱生成を追加しました。
- **Phase 93 | Portfolio 複数アーティファクト横断比較マトリクス**　Portfolio Studio に複数作品の区分・対象機種・6 軸根拠カバレッジ・STAR 進捗・代表指標 Before→After 差分・警告数・提出状態を横並び比較し、Markdown 表としてコピー・保存できるマトリクスを追加しました。
- **Phase 94 | Helium High 視覚監査ポリッシュと v1.8.0 リリース準備**　スナップショット比較の日本語ファイル選択ボタン化、XR 回帰 CI の 2 列しきい値入力とサマリー同期、Portfolio 比較マトリクスの列幅・`nowrap`・矢印改行防止を反映し、Helium High 視覚監査（`VISUAL_VERDICT: PASS`）と全検証・NSIS ビルドを確認しました。

## [1.7.0]

- **Phase 87 | 全 7 ワークスペース自動ブラウザ Smoke E2E**　ローカル一時 HTTP サーバーと `agent-browser` CLI で全 7 ワークスペースを自動巡回し、空画面・ErrorBoundary・ページエラー・コンソールエラーを検知する `pnpm verify:e2e` と 22 件の CI ユニットテストを追加しました。
- **Phase 88 | 視覚監査 Low 項目 5 件の UI ポリッシュ**　Dashboard の `ArcGauge` 0% トラック視認性、Profiler グラフの `ms` 軸ラベル配置、バッテリー・熱設計の `°C` 表記と入力間隔、OpenXR 手動チェックリストのチェックボックス枠線・無効ボタン表示、および Studio マテリアル監査の修正後予測グリッドを改善しました。
- **Phase 89 | バンドルチャンク分割最適化と 350 KiB 上限ガード**　Rolldown の `codeSplitting` グループを最適化して `StudioView`（415 kB → 134 kB）・`CalculatorsView`（461 kB → 186 kB）を大幅に軽量化し、`scripts/verify-bundle.mjs` に非 `three` チャンク 350 KiB 上限ガードを追加しました。
- **Phase 90 | Helium High 視覚監査と v1.7.0 リリース準備**　分割ビルドおよびポリッシュ後の主要画面を Helium High で視覚監査（`VISUAL_VERDICT: PASS`）し、全検証・実機 E2E・Windows NSIS ビルドを確認しました。

## [1.6.0]

- **Phase 83 | Studio マテリアル・Shader 一括監査と Unity Editor 自動修正生成**　Tool Studio の VRChat・Unity 素材に 14 番目のモード「マテリアル・Shader 一括監査」を追加し、Quest / PCVR 別の VRAM・SetPass・キーワード膨張リスク診断、Android PlatformSettings を保護した Unity Editor C# 自動修正スクリプト生成、および Markdown レポート出力に対応しました。
- **Phase 84 | Devices 実機・OpenXR 接続ヘルスチェックと診断レポート**　OpenXR 診断に目標ランタイム・接続方式・5 項目の手動チェックリスト・Implicit API Layer 過多警告・優先度付き切り分け手順を統合し、Markdown / JSON 形式での診断レポート書き出しに対応しました。
- **Phase 85 | Academy 実務トラブルシュート実践課題の拡充**　プロファイル読解・バグ修正・ホワイトボード設計を各 6 問から 9 問（計 +9 問）へ拡充し、GC スパイク、Udon 同期帯域・所有権、Quest シェーダーフォールバック、OpenXR 競合切り分け、長時間熱設計の実務シナリオを追加しました。
- **Phase 86 | Helium High 視覚監査とアクセシビリティ改善**　Studio マテリアル監査の 2 カラム化と下部ステータスバー重複解消、OpenXR 診断の 2 列整理、Academy バーチャート数値の 12 列整列、およびチェックボックス枠線・無効ボタン・Portfolio 取り込みボタンのアクセシビリティを改善しました。

## [1.5.0]

- **Phase 79 | プロファイラ比較の自動診断・連続超過分析・作品添付**　プロファイラ CSV 比較に 72 / 80 / 90 / 120 Hz 対応、連続予算超過・ジッター（P99 - P50）に基づく自動診断、Markdown 比較レポートコピー、および Portfolio 作品への直接ベンチマーク添付を追加しました。
- **Phase 80 | 3D Lab Overdraw & FFR 比較シーン**　3D Lab に 8 つ目のシーン「Overdraw & FFR」を追加し、透過レイヤーのオーバードローヒートマップ、Fixed Foveated Rendering ゾーン、Single-Pass Instanced と Multi-Pass のステレオ描画コストを可視化できるようにしました。
- **Phase 81 | スタンドアロン HMD バッテリー・熱設計・帯域試算**　Calculators に「バッテリー・熱設計」パネルを追加し、Quest 3 / Quest 3S / PICO 4 Ultra / Apple Vision Pro プリセットと解像度・Hz・無線ビットレート・環境温度から駆動時間・熱余力・スロットリングリスクを試算し、Markdown 出力とベンチマーク保存に対応しました。
- **Phase 82 | Helium High 視覚監査の反映**　3D Lab 右パネルのセレクト配置を縦積みに整えてラベル改行と項目切れを解消し、プロファイラ比較の軸目盛り追加・読込済みバー圧縮、バッテリー・熱設計の 2×2 プリセット整列と縦収まりを改善しました。

## [1.4.0]

- **Phase 75 | ポートフォリオ出力への比較・差分・面接 Q&A 統合**　スタンドアロン HTML と GitHub バンドル出力に、4 列目の数値差分サマリー、JS 不要の並べて比較ビュー、面接 Q&A セクションおよび `INTERVIEW_QA.md` を統合しました。
- **Phase 76 | 模擬面接シミュレーター**　Academy の演習・技術面接に 6 つ目のサブタブ「模擬面接」を追加し、作品選択・職種切替・1 分/3 分ピッチタイマー・想定 Q&A 回答メモ・5 項目の自己評価ルーブリック・履歴保存・Markdown 出力に対応しました。
- **Phase 77 | ダッシュボード作品別の提出根拠カバレッジ診断**　自作作品ごとの Before/After 数値・3D 撮影画像・担当範囲・再現手順・STAR 記述・模擬面接の 6 軸カバレッジを自動診断し、不足項目へ 1 クリックで遷移できるパネルを追加しました。
- **Phase 78 | Helium High 視覚監査の反映**　模擬面接のコンテナ幅拡張・セレクトと職種トグルの整列・ピッチ説明重複の解消、Portfolio 左カラム取り込みボタンへの見出し付与と 3 列整列、Dashboard カバレッジゲージの視認性を改善しました。

## [1.3.0]

- **Phase 71 | 3D Lab アバター身長・ライティング比較シーン**　3D Lab に 7 つ目のシーン「Avatar Scale & Light」を追加し、基準身長 1.65 m・ドア枠・テーブルとのスケール比較、一人称アイレベル確認、4 種のライティング環境と光量判定に対応しました。
- **Phase 72 | Portfolio 並べて比較・数値差分サマリー**　Portfolio Studio の Before / After 画像比較に「並べて比較」モードを追加し、登録済み指標の事実ベースの差分テーブル（Before / After / 変化量・変化率）を表示できるようにしました。
- **Phase 73 | 面接 Q&A・技術解説ジェネレータ**　作品情報と関連ベンチマークから、職種別（グラフィックス・クライアント・テクニカルアート）の想定 Q&A 5 問、1 分ピッチ、3 分ウォークスルーを自動生成し、Markdown コピー・.md 書き出し・AI 添削連携に対応しました。
- **Phase 74 | Helium High 視覚監査の反映**　3D Lab のテーブル・基準アバター・実アバター・ドア枠・身長ルーラーの配置と視認性を改善し、Portfolio 添付カードの数値・英単語の途中改行を解消しました。

## [1.2.0]

- **Phase 67 | Rust Unity 静的解析拡張**　ローカル Unity プロジェクトの （AnimatorController）と （Avatar / Prefab）を読み取り専用で静的解析し、Write Defaults 混在やコンポーネント数を検出します。
- **Phase 68 | Quest 互換性監査 UI 統合・レポート出力**　Animator・Prefab の静的監査結果と 512 KiB 部分解析の注意を Quest 監査に統合し、Markdown / JSON 保存と Animator・MA 監査へのディープリンクを追加しました。
- **Phase 69 | 実機ライブ性能・Portfolio / Profiler 連携**　目標リフレッシュレート（72 / 80 / 90 / 120 Hz）に対する P95 フレーム時間と予算超過率を算出し、サンプル計測デモ、Markdown コピー、Portfolio ベンチマーク保存、Profiler 比較への連携を追加しました。
- **Phase 70 | Helium High 視覚監査の反映**　実機性能タブの初期表示を整理し、SVG スケール非依存の 12px 目盛・プロット外目標ラベルとコンパクトな監査ヘッダーに改善しました。

## [1.1.0]

- **Phase 63 | Udon PlayerData 永続化**　永続化スキーマを設計し、100 KiB の容量を診断できます。データ保護に対応した UdonSharp（U#）と Unity Editor 用 C# を生成できます。
- **Phase 64 | Shader Fallback・LOD 予算**　PC / Quest の最適化前後と距離別の負荷をシミュレーションできます。`Material.GetTag` と Quest 許可シェーダーの完全一致による監査を行う Unity Editor 用 C# を生成できます。
- **Phase 65 | Animator・Modular Avatar 構造監査**　Write Defaults（WD）の混在と 256 bit の同期予算を確認できます。コントローラー間の WD 混在を監査する Unity Editor 用 C# を生成できます。
- **Phase 66 | Helium High 視覚監査の反映**　2 カラムの入力ラベルを整列し、注意アイコンを併記して判定を確認しやすくしました。

## [1.0.0]

- **Phase 59 | Academy ＆ Portfolio Studio 拡充**　専門用語を 12 語追加して計 136 語とし、`Ctrl+K` から用語を検索できるようにしました。Portfolio Studio に STAR テンプレート 4 種を追加し、計 8 種に拡充しました。
- **Phase 60 | Calculators と Studio の操作改善**　Calculators の 21 タブにカテゴリフィルタとクイック検索を追加しました。VRChat・Unity 素材の 12 モードはカテゴリで切り替えられ、mode ディープリンクに対応します。
- **Phase 61 | Helium High 視覚監査の反映**　Studio のモード選択を折り返し表示し、主要ボタンを `.primary` に統一しました。Portfolio のテンプレートを初期状態で折りたたみ、2 行の全文表示とプレビューの暗色読み込みに対応しました。

## [0.10.0]

- **Phase 55 | VRC Constraint・追従ギミック設計**　追従元や軸ロック、ワールド固定を設定し、PC / Quest の推定ランクと同期ビットを確認できます。Unity 用の設定を ZIP または `.unitypackage` で保存できます。
- **Phase 56 | VRChat オーディオ・ボイス空間設計**　ボイスの距離減衰をグラフで確認し、音源や圧縮設定を変えたときの RAM と CPU 負荷を PC / Quest 向けに比較できます。
- **Phase 57 | アバター・ワールドのメモリ・DL容量予算**　テクスチャやメッシュ、音声、ライトマップから VRAM と推定ダウンロード容量を算出し、最適化前後を比較できます。Unity Editor 用の監査スクリプトとレポートを書き出せます。
- **Phase 58 | Helium High 視覚監査の反映**　Constraint のランクと同期ビット使用率を見やすくし、距離減衰グラフに凡例を追加しました。オーディオの予算メーターと容量の前後比較表を改善しました。

## [0.9.0]

- **Phase 51 | VRChat FX 表情・ハンドサイン**　左右のジェスチャーに表情を割り当て、同期ビットを確認できます。OSC で表情を試し、Unity 用素材を ZIP または `.unitypackage` で保存できます。
- **Phase 52 | Udon 同期帯域**　チャンネルの同期方式や人数ごとの帯域を試算し、ペイロード上限と最適化前後の削減量を確認できます。UdonSharp テンプレートと改善レポートを書き出せます。
- **Phase 53 | AudioLink・PP 負荷**　PC / Quest 向けに GPU 時間と VRAM を試算し、Quest 向けのフォールバックを適用した場合の負荷を比較できます。Unity Editor 用の監査スクリプトとレポートを書き出せます。
- **Phase 54 | Helium High 視覚監査の反映**　同期ビットのメーターと入力ラベルを見やすくし、人数別の帯域判定を色分けしました。削減量のゼロ表記と負荷内訳の小数桁を揃えました。

## [0.8.0]

- **Phase 47 | VRChat Contact 設計**　Receiver・Sender・PhysBone Collider を設定し、PC / Quest の推定ランクと同期ビットを確認できます。Unity 用のセットアップ素材を書き出せます。
- **Phase 48 | 描画・Occlusion 予算**　VRChat ワールドの描画負荷を PC / Quest 向けに試算し、バッチングや Occlusion による SetPass・Batches・GPU 時間の変化を比較できます。
- **Phase 49 | VRChat 公開プリフライト**　アバターとワールドの容量、Quest 互換性、SDK 設定を公開前に確認し、結果を Markdown または JSON で保存できます。
- **Phase 50 | Helium High 視覚監査の反映**　Contact のプリセット名とラベルを短くし、同期ビットをメーターの直上に表示します。描画予算の削減値を強調し、公開プリフライトでは状態別の件数と選択中のフィルターを表示します。対処方法は注意・不合格の項目に表示します。

## [0.7.0]

- **Phase 43 | VRChat 衣装・マテリアル切替ビルダー**　衣装、マテリアル、小物の切替を設定し、同期パラメータの予算を確認できます。VRChat SDK3 と Modular Avatar に対応し、Unity 用素材を ZIP または `.unitypackage` で保存できます。
- **Phase 44 | VRChat OSC ライブダッシュボード**　アバター JSON を読み込み、名前・アドレス・型で絞り込んだパラメータをライブ操作できます。設定値はスナップショットとして保存・適用でき、JSON の入出力にも対応します。
- **Phase 45 | 3D Lab のビフォー・アフター監査**　2 つの GLB / VRM 監査結果の差分を確認し、比較結果をポートフォリオのベンチマークや Markdown レポートに保存できます。
- **Phase 46 | Studio と Quest 監査の改善**　Studio の「VRChat・Unity 素材」9 モードを横スクロールできる 1 行にまとめました。PhysBone 予算の KPI バーに使用率と色分けを追加し、Quest 互換性監査の Unity 組み込みシェーダー対応表を拡充しました。

## [v0.6.0]

- **Phase 39 | VRChat UdonSharp (U#) ワールドギミック生成**　6 種のテンプレートから U# スクリプト、`UdonSharpProgramAsset` の接続ガイド、Unity Editor 用セットアップスクリプトを生成します。`.unitypackage` の保存と Unity プロジェクトへの直接配置に対応します。
- **Phase 40 | VRChat PhysBone・ボーン最適化シミュレーター**　PC / Quest のランク上限と、チェーンごとの衝突チェック数・Transform 数の予算を確認できます。Unity Editor 用セットアップスクリプトを生成し、`.unitypackage` で書き出せます。
- **Phase 41 | Unity プロジェクトのアセットスキャンと Quest 互換性監査**　Rust の読み取り専用スキャナーで `Assets/` と `Packages/` のシェーダー、テクスチャ、オーディオ、メッシュを調べます。Unity Editor 用パッチで元画像を保持したまま Android 向け ASTC とミップマップを設定できます。パッチの直接配置はバックアップとロールバックに対応します。
- **Phase 42 | GitHub Actions の Windows リリース**　ポータブル EXE と NSIS セットアップ EXE の両方をビルド・検証して GitHub Releases に公開します。両方の SHA-256 を 2 行の `SHA256SUMS.txt` にまとめます。
- **修正**　`vrchatAvatarGimmick.ts` が生成する Unity Editor スクリプトで、VRChat SDK3 の `VRCPhysBone` に `bone.immobile` を設定するようにしました。

## [v0.5.1]

- Windows CI で `ai.rs` のキャンセルテストが安定するよう、テスト用プロセスを `cmd.exe` で起動するようにしました。
- **Phase 38** のビジュアル QA で、Phase 34〜36 のライティング予算の表示、3D Lab のモデル選択、シェーダープリセットの操作とプレビューを改善しました。

## [v0.5.0]

- **Phase 29** でアバターギミックから OSC テスターにライブパッドを開けるようになりました。トグル・ラジアル・衣装切替と全リセットに対応し、手動送信欄にもアドレスと引数を反映します。Web 版では UDP 送信なしで操作を確認できます。
- **Phase 30** で Quest 向けの DrawCall 削減を支援するテクスチャアトラスを追加しました。画像を 1 枚にまとめ、Unity 用の UV 座標を出力し、3D Lab で試着できます。
- **Phase 31** でデスクトップ版から Unity プロジェクトへ素材を直接配置できるようになりました。変更のプレビュー、SHA-256 による整合性確認、バックアップからのロールバックに対応します。
- **Phase 32（Helium High）** で通知を右下に移し、OSC のポート入力とログ操作を整理しました。アトラスの各枠を 2 段に分け、UV 表の小数点を揃え、Unity の配置先を枠で囲みました。
- **Phase 33** で GitHub Actions にフロントエンドと Rust の CI を追加し、バージョンタグから Windows ポータブル EXE と SHA-256 チェックサムを GitHub Releases に公開できるようにしました。
- **Phase 34** で Calculators に「ライティング予算」を追加しました。VRChat ワールドのライトマップ VRAM・配信容量・照明負荷を PC / Quest 向けに試算し、Markdown と Unity 用の設定スクリプトを書き出せます。
- **Phase 35** で 3D Lab の GLB / VRM 監査に BlendShape 表情プリセットとリップシンク用 Viseme の充足状況を追加しました。調整した表情を VRChat FX 用の JSON または `.unitypackage` に保存できます。
- **Phase 36** で「VRChat・Unity 素材」に lilToon・Poiyomi・VRChat Mobile Toon Lit のシェーダープリセット作成を追加しました。球体プレビューと Quest 互換性の確認に対応し、ZIP または `.unitypackage` に書き出せます。
- **Phase 37** で `pnpm build:win:nsis` を追加しました。ポータブル EXE と、日本語・英語を選べる現在のユーザー向け NSIS インストーラーを生成します。

## [v0.4.0]

- **Phase 28** で 3D プロップのプレビューに明るさの下限、輪郭線、床のグリッドを追加しました。Yaw と Pitch の間隔を広げ、三角形数・頂点数・容量を区切って表示します。
- 全 5 モードで「.unitypackage 保存」を強調しました。アバター診断では概要と比較表の PC・Quest ランクを色分けし、削減項目がある場合はプランを最初から展開します。最初のプリセット名を「BOOTH 衣装フル装備」に短縮しました。

- **Phase 27** で Tool Studio の GLB プロップ、PBR 3 枚組、MatCap、Toon ランプを 3D Lab の「GLB / VRM 監査」で直接試着できるようになりました。ワイヤーフレーム表示を切り替えられ、モデルの交換時と画面を閉じたときに GPU リソースを解放します。

- **Phase 26** で Tool Studio →「VRChat・Unity 素材」に「アバターランク診断・最適化」を追加しました。GLB / VRM の読み込みと手入力に対応し、PC・Quest の推定ランクを 11 項目で比較できます。
- 目標に応じた削減計画、診断 JSON、選択したアバターの描画構成を確認して画像のインポート設定を調整する Unity Editor 用 C# を、個別・ZIP・`.unitypackage` で保存できます。

- **Phase 25** で Tool Studio →「VRChat・Unity 素材」の全 4 モードに「.unitypackage 保存」を追加しました。デスクトップ版では保存ダイアログ、Web 版ではダウンロードを利用できます。
- テクスチャの用途別設定と Android 向け ASTC 6×6 設定を `.meta` に含め、UnityEditor を使うスクリプトを `Editor/` に配置します。素材のパスから GUID を生成するため、再出力しても参照を維持できます。

テスト構成はフロントエンド 66 ファイル・837 テストと Rust 104 テストです。

## [v0.3.0]

- **Phase 24** で Tool Studio に「VRChat・Unity 素材」を追加しました。テクスチャ・アイコン、アバターギミック、ワールド・Unity 素材、3D プロップ GLB の 4 モードを利用できます（`Ctrl+K` で `studio:vrchat-assets`）。
- デスクトップ版ではネイティブの保存ダイアログで `.glb` の保存先を選べます。Web 版は引き続きブラウザーでダウンロードできます。
- 3D プロップの初期表示を上面が見える斜め上からの視点（ピッチ 18°）に変更し、スライダーのレールとつまみをダークテーマに合わせました。

テスト構成はフロントエンド 64 ファイル・763 テストと Rust 102 テストです。

## [v0.2.0]

Phase 14〜23 と Stage 1〜3 を収録。テスト構成はフロントエンド 60 ファイル・715 テストと Rust 98 テストです。

### 追加

- **Phase 14〜17** では Calculators に「MR プレイエリア」、Tool Studio に「ハンドトラッキング」、3D Lab に「テクスチャ圧縮・VRAM」、Devices に「クラッシュ解析」を追加。MR の安全設計、OpenXR 26 関節のジェスチャー設計、テクスチャ圧縮と VRAM の試算、匿名化したクラッシュレポートの出力に対応しました。
- **Phase 18〜20** では Calculators に「フォービエーション」、3D Lab に「VR カラー・OLED」、Tool Studio に「XR 回帰 CI」を追加。視線追跡を使った描画負荷の推定、黒レベル・Black Smear・HDR トーンマッピングの比較、GitHub Actions 用の XR 予算検証バンドル生成に対応しました。
- **Stage 2 | Academy ＆ Portfolio Studio** では Phase 14〜20 の専門用語 12 語と対応ツールへのリンクを追加し、用語集を計 124 語に拡充。MR 安全設計、ハンドトラッキング、テクスチャ圧縮、XR 回帰 CI の STAR テンプレート 4 種と、提出前のテンプレート未記入検出を追加しました。
- **Stage 3 | Phase 21「ボトルネック診断」**（Calculators）は CPU / GPU、VRAM、メモリ帯域、サーマル、遅延・再投影から原因候補の上位 3 件と優先対策を提示します。対策から関連ツールを開き、診断レポートを Markdown で出力できます。`Ctrl+K` で `bottleneck-wizard` を検索します。
- **Stage 3 | Phase 22「HMD 比較・移植」**（Calculators）は 15 種の HMD プロファイルから最大 6 台を横並びで比較し、移植元と移植先の差分、推定難易度、優先順のチェックリストを Markdown に出力できます。`Ctrl+K` で `hmd-porting` を検索します。
- **Stage 3 | Phase 23「XR シナリオ」**（Tool Studio）は 6DoF、ハンドジェスチャー、OSC、予算アサーションを使った決定論的リプレイと回帰テスト用のシナリオを作成できます。4 トラックの SVG タイムラインと JSON / Node.js / Unity C# 出力に対応しました。`Ctrl+K` で `studio:xr-scenario` を検索します。

### 変更

- **Track 1 | ビジュアル QA** で、Phase 14〜17 のタブの横スクロール表示、ファイル選択ボタンの日本語ラベル、空状態の案内を改善しました。
- **Stage 1 | 最終ビジュアル QA** で、Phase 14〜20 のパネルを調整し、フォービエーションの判定結果や XR 回帰 CI の出力パネルを見やすくしました。
- **Track 2 | ビルド** で、Vite 8 のチャンク分割により初期エントリを 150 kB 未満に縮小しました。`pnpm build:win` で Windows ポータブル EXE を生成できます。
- **Track 3 | Rust のローカル監査と実機ログ** では Unity・Unreal・Godot の XR 設定監査とパッチ適用を拡充し、接続中の Android XR 実機から直近の Logcat 500 行をクラッシュ解析へ 1 クリックで取り込めるようにしました。

## [v0.1.0]

### 追加

- **Phase 1〜5** の初回リリース。Devices の ADB 操作・Logcat・OpenXR 診断、4 エンジン向けプロジェクト雛形とローカル監査、3D Lab の WebXR プレビュー・GLSL 編集・GLB / VRM 監査、仮想 6DoF / VMC / VRChat OSC、Dashboard ランチャーと `Ctrl+K` のコマンドパレットを収録しました。
- **Phase 6〜9** ではワイヤレス ADB・APK デプロイ・実機性能計測、OpenXR Action Map、GLB / VRM のテクスチャ軽量化、空間 UI 可読性と VAC のチェックを追加しました。
- **Phase 10〜13** ではストア審査プリフライト、空間オーディオ・ハプティクス、ADB ファイル管理、マルチプレイヤー VR のネットコード帯域・同期遅延の試算を追加しました。
