# VR Forge

VR 開発会社への就職レベル到達と、学んだ知識・制作した VR ツールのポートフォリオ提出を一貫支援するデスクトップアプリ（Tauri v2 + React 19 + TypeScript + Three.js + Rust）。

## DevKit の使い方

Dashboard のランチャーから6つのワークスペースへ移動できます。どの画面でも `Ctrl+K` でコマンドパレットを開き、`Scaffold`、`VMC`、`Logcat`、`OpenXR 診断`、`VAC` を検索して Enter で対象タブを開けます。

- **プロジェクト生成**（Tool Studio）では Unity 6（URP・OpenXR・XRI）、Unreal Engine 5（OpenXR）、Godot 4（OpenXR）、WebXR（Three.js・A-Frame）の雛形とセットアップ手順を生成します。ZIP でダウンロードでき、デスクトップ版ではフォルダにも書き出せます。
- **ローカルプロジェクト監査**（Calculators）では Godot の OpenXR・XR シェーダー設定と Unity Android の頭部トラッキング設定を確認できます。推奨パッチは差分を確認して適用し、直前の変更は `.vr-forge-backups/` からロールバックできます。
- **3D Lab** では GLSL を編集してシェーダーを試し、GLB / VRM のボーン割り当てや VRM の Spring Bone を解析できます。WebXR のローカル配信では USB 接続した HMD に ADB ポート転送でシーンやモデルを表示できます。LAN 公開は任意です。
- **仮想入力 / VMC**（Tool Studio）では HMD・腰・両手の仮想 6DoF 入力を使った VMC と、コントローラー入力を使った VRChat OSC を試せます。手動入力とシナリオ再生でメッセージを確認し、単発送信・ループ送信やモック応答をテストできます。

ローカル監査・パッチ、WebXR 配信、UDP 送信・モック応答、実機操作、OpenXR 診断にはデスクトップ版が必要です。Quest / Android XR の実機操作には Android SDK Platform-Tools と端末側の USB デバッグ許可も必要です。

## Phase 6〜9 の追加機能

- **Devices → 実機と APK** ではワイヤレス ADB 接続、APK の 1 クリックデプロイ、起動と Logcat の自動開始、scrcpy による画面ミラーリングができます。起動にはパッケージ名を指定し、ミラーリングには scrcpy を PATH に追加してください。
- **Devices → 性能とチューニング** では Quest の更新頻度などを調整し、実機の FPS やフレーム時間をライブグラフで確認できます。端末を切り替える前に Profiler CSV を保存してください。
- **Tool Studio → Action Map** では OpenXR のアクションとコントローラー入力の割り当てを編集し、互換性を確認して Unity 用の `.inputactions` などを書き出せます。
- **3D Lab** では GLB / VRM の埋め込みテクスチャを縮小し、軽量化したモデルを別ファイルに書き出せます。変換前後の容量やメモリ使用量の目安を比較できます。
- **Calculators → 空間 UI 可読性** は `Ctrl+K` → `VAC` で開けます。手元 HUD、作業パネル、シアター UI、ワールド看板から選び、距離や文字サイズを調整します。選択中の HMD の平均 PPD から文字の実効ピクセル数を推定し、視角と合わせて可読性を判定します。推奨最小サイズを適用し、輻輳調節矛盾（VAC）の距離図で快適範囲（1.2〜3 m）を確認できます。

## 主な機能（7 ワークスペース）
1. **Dashboard**: 6 軸スキルレーダー、就職準備度スコア、ポートフォリオ提出チェックリスト。
2. **Calculators**: 光学 PPD/FOV 計算機、フレームバジェット & GPU/VRChat 最適化監査（Blender/Unity/Unreal 監査 JSON 読込・Markdown レポート出力）、IPD/VR 酔い診断、4 座標系（OpenXR / Unity / Unreal / Blender）変換、空間 UI 可読性・VAC チェッカー、プロファイラ CSV 比較、GLB / VRM 監査記録。
3. **3D Lab**: Three.js の基本4シーン（Stereo Frustum / 4 座標系 & Quaternion / Locomotion & Vignette / GPU Profiler & Overdraw）、計器オーバーレイ（`H`）、高解像度 PNG 撮影（`Ctrl+Shift+S`）と作品添付。
4. **Tool Studio**: Rust 実 UDP OSC 送受信テスター（Pause・アドレス絞込対応）＆ 8 種の実務コード/連携ブリッジ生成器（Unity XRI / Unity Editor Bridge / UdonSharp / URP VR Shader / OpenXR C++ / Blender Python Add-on / Unreal Engine VR Audit & `DefaultEngine.ini` / VRChat OSC）。
5. **Devices**（`Ctrl+5`）で Meta Quest / Android XR の接続確認、APK 管理、Logcat の絞り込みと保存、スクリーンショットの作品添付、MP4 録画ができます。PCVR の OpenXR 診断ではランタイム候補と API レイヤーを確認できます。
6. **Academy**: 6 トラック 24 レッスン、基礎クイズ 24 問、技術面接・実務トラブル演習 12 問、専門用語集 112 語(超入門 / 基礎 / 現場の難易度とやさしいひとこと解説付き)。「入門・機材ガイド」は HTML をかじった程度の初学者向けの Level 0〜4(コピーして動く A-Frame サンプル付き)と、VR 機材のハードウェア開発を扱う H-1〜H-3(6 大サブシステム、BOM 構成比の公開推定、EVT / DVT / PVT の試作ゲート)の 8 モジュールで、用語は単語辞書、検証は Calculators / 3D Lab / Tool Studio へ 1 クリックで移れます。用語はどの画面からでも「単語辞書」(Ctrl+Shift+D)で開けます。
7. **Portfolio Studio**: STAR・Before/After 数値・自作範囲編集、外部 PNG/WebP 添付、3D Lab 条件復元、ライブプレビュー＆ 3 形式提出出力（スタンドアロン HTML + PDF 印刷 / GitHub リポジトリ一式 / STAR Markdown）。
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
cargo test --manifest-path src-tauri/Cargo.toml
```

> WSL2 / Linux で `.deb` や `.AppImage` バンドルを作成する場合のみ `sudo apt install librsvg2-dev` が必要です。
