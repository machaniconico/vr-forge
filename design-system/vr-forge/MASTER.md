# VR Forge Design System v2「焼き入れ / Tempered」

このファイルが正本です。ページ固有の規則は `pages/<page>.md` が上書きします。
色の表は `src/styles/tokens.css` と `pnpm verify:ui` が照合します。片方だけを変えないでください。

## Design Read と 3 つのダイアル

> Reading this as: 就職準備の進捗を司る計器盤型デスクトップツール for VR/XR エンジニア志望の日本語話者(毎日数十分から数時間使う), with a 精密計器と鍛造の熱 vibe, leaning toward 独自トークンの暗色インストルメントパネル(Tailwind v4 `@theme`).

| 面 | DESIGN_VARIANCE | MOTION_INTENSITY | VISUAL_DENSITY |
|---|---|---|---|
| 全体の基準 | 6 | 4 | 7 |
| Dashboard | 8 | 6 | 6 |
| 作業面(Calculators / Studio / Portfolio 編集) | 4 | 2 | 8 |

題材は製品名の Forge です。鉄が冷えた黒から白熱へ変わる温度の色を、進捗の手応えに使います。
題材由来の細部は「焼き色ゲージ」の 1 つだけに絞ります。

## 色

| トークン | 値 | 役割 |
|---|---|---|
| `--color-surface-0` | `#07080A` | S0 虚空。3D ステージ、入力欄の窪み |
| `--color-surface-1` | `#0D0F12` | S1 地。アプリの地、ナビ、トップバー |
| `--color-surface-2` | `#15181D` | S2 盤。パネル、ボタンの地 |
| `--color-surface-3` | `#1E2229` | S3 浮き。ダイアログ、トースト、hover、選択 |
| `--color-foreground` | `#F2F4F7` | 本文、主要数値 |
| `--color-muted-foreground` | `#AEB5C0` | ラベル、補助 |
| `--color-text-tertiary` | `#8D96A5` | 最弱の文字。これより弱い文字は禁止 |
| `--color-border` | `#262B33` | 装飾の区切り。意味を持たせない |
| `--color-border-strong` | `#768091` | 入力欄と操作部品の境界 |
| `--color-accent` | `#FF8A3D` | 主操作、現在地、選択 |
| `--color-accent-hover` | `#FFA15F` | 主操作の hover |
| `--color-accent-pressed` | `#F07A2E` | 主操作の pressed |
| `--color-on-accent` | `#1A0E05` | accent の上の文字。白は禁止 |
| `--color-success` | `#3DD68C` | 完了、目標内 |
| `--color-warning` | `#F5C518` | 注意、目標外、推定値 |
| `--color-destructive` | `#FF6F91` | 破壊的操作、失敗 |
| `--color-temper-d` | `#768091` | 焼き色 D 冷鉄 |
| `--color-temper-c` | `#D2601F` | 焼き色 C 鈍赤 |
| `--color-temper-b` | `#FF8A3D` | 焼き色 B 橙 |
| `--color-temper-a` | `#FFC078` | 焼き色 A 淡黄 |
| `--color-temper-s` | `#FFF1DC` | 焼き色 S 白熱 |

旧名の `--color-background` / `--color-card` / `--color-muted` は S1 / S2 / S3 の別名です。Phase 2 の終わりに削除します。

規則:

- アクセントは 1 色。塗りの主操作は 1 画面に 1 つ(`.primary`)。
- 状態色は必ず形(アイコン)と文言を伴う。`accent` を状態表示に使わない。
- 破壊的操作は塗らず、枠線 + アイコン + 動詞(`.destructive`)。
- 文字は全サーフェス上で 4.5:1 以上、境界と図形は 3:1 以上。
- コンポーネントに生の hex を書かない。3D とキャンバスは CSS 変数を読むか `sceneColors.ts` を使う。

## サーフェス深度

暗色 UI なので、高さは影の濃さではなく面の明るさで示します。

| 層 | 表現 |
|---|---|
| S0 | 平面。方眼と光源を置けるのはここだけ |
| S1 | 平面、影なし |
| S2 | `--color-border` の枠 + 上辺 1px のスペキュラ + 深度影(`--shadow-panel`) |
| S3 | `--color-border-strong` の枠 + `--shadow-float` + 背面スクリム(ぼかし 12px 以下) |

パネルの入れ子は 1 段まで。S2 の中に S2 の見た目を重ねません。

角丸は 3 値に固定します: 4px(チップ、入力)、8px(操作部品、パネル)、12px(S3、ヒーローステージ)。ピル形は使いません。

## タイポグラフィ

| 役割 | 書体 | サイズ / 行送り |
|---|---|---|
| Display 数字 | IBM Plex Sans JP 600、`tabular-nums` | 72 / 1.0(1280 幅未満または高さ 800 未満は 56) |
| 見出し 1 | IBM Plex Sans JP 600 | 28 / 1.3。1 画面に 1 つ(トップバーのワークスペース名) |
| 見出し 2 | IBM Plex Sans JP 600 | 16 / 1.4 |
| UI 本文 | IBM Plex Sans JP 400 | 14 / 1.5 |
| 読み物本文 | IBM Plex Sans JP 400 | 16 / 1.8、行長 40 字以内(`.reading`) |
| ラベル | IBM Plex Sans JP 500 | 12。12px 未満は禁止 |
| 数値、コード、キー | JetBrains Mono | 単位は数値より小さく分ける |

欧文ディスプレイ書体(Archivo / Barlow 候補)の比較は未実施です。決まるまで Plex を使います。
書体は `@fontsource` で同梱し、CDN を使いません。

## 演出予算

| 演出 | 許可する場所 | 上限 |
|---|---|---|
| 光源(放射状の明るみ) | Dashboard ヒーローの S0 | 1 画面に 1 つ |
| 方眼 | S0 のみ | 作業パネルには入れない |
| 背景ぼかし | S3 のスクリム | 12px 以下 |
| グラデーション | ヒーローの光源のみ | 文字と枠に使わない |

画面の数値はすべて `core/` の計算かネイティブ計測に由来させます。偽のライブ値を出しません。

## モーション

| トークン | 値 | 用途 |
|---|---|---|
| `--dur-fast` | 120ms | 押下、色変化 |
| `--dur-base` | 180ms | ダイアログ、トースト |
| `--dur-slow` | 240ms | シート(AI Engine Hub) |
| `--dur-scene` | 600ms | ヒーロー初回演出の上限 |
| `--ease-out` | `cubic-bezier(0.23, 1, 0.32, 1)` | 出現、退出 |
| `--ease-in-out` | `cubic-bezier(0.77, 0, 0.175, 1)` | 画面内の移動 |
| `--ease-drawer` | `cubic-bezier(0.32, 0.72, 0, 1)` | シート |

- ワークスペース切替(Ctrl+1..6、ナビ)とコマンドパレットは動かさない。
- 出現は `scale(0.95)` + 不透明度から。ゼロ倍率からの出現は禁止。
- `transition` は対象プロパティを列挙する(一括指定は禁止)。
- hover は `(hover: hover) and (pointer: fine)` の中で色だけを変える。
- `prefers-reduced-motion` では移動、拡縮、周回を止める。
- 5 秒を超えて続く動きには停止手段を置く。

## 共通部品

| 部品 | 場所 | 要点 |
|---|---|---|
| TemperGauge | `components/instruments/` | 焼き色 5 段の刻印。Rank の文字を併記。`role="meter"` |
| ArcGauge | 同上 | 件数の円弧。中央に `n/m` |
| NumericReadout | 同上 | ラベル、数値、単位を分離。推定は但し書き |
| StatusIndicator | 同上 | 形(丸 / 輪 / 菱 / 三角)+ 文言 |
| ConfirmDialog | `components/ui/` | `role="alertdialog"`。操作名は動詞で明示 |
| CommandPalette | 同上 | Ctrl+K。矢印 / Enter / Esc。閉じるとフォーカスを戻す |

## 合否(納品前)

1. `pnpm typecheck` / `pnpm test` / `pnpm verify:ui` / `pnpm build` / `pnpm verify:bundle` が通る。
2. キーボードだけで主要操作を完了でき、フォーカス位置が常に見える(白 2px + 外側 S0 の二重リング)。
3. 画面内にダッシュ記号(長いもの)、見出しの言い直しの補助文、同格の 3 枚カード、飾りの時刻やバージョン表示がない。
4. ヒーロー 3D が無くても(読込前、WebGL 失敗、reduced-motion)同じ数値が読める。
