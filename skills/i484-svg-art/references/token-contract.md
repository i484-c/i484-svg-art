# Token Contract & Compatibility Specification

`i484-svg-art` が生成する SVG は、単独完結（`<img>`・Chromium PDF）とテーマ追従（インライン `<svg>`）を 1 ファイルで両立します。非ブラウザ PDF レンダラー（WeasyPrint / librsvg 等）やデザインツール（Figma / Illustrator）へ渡す場合は CSS 変数・`color-mix()` 非対応のため必ず `bake-svg.mjs --bake` で焼き込み版を、SNS の OGP（`og:image`）へ渡す場合は `export-png.mjs` で PNG を書き出します。

---

## 1. CSS 変数トークン一覧

| トークン | 役割 | 影トークン |
|---|---|---|
| `--art-bg` | キャンバス・空の背景色 | — |
| `--art-light` | 白／オフホワイトの引き締め（橋・ハイライト・白壁） | `--art-light-shade` |
| `--art-1` | アクセント 1（ピンク／モーヴ系） | `--art-1-shade` |
| `--art-2` | アクセント 2（テラコッタ／バーントオレンジ系） | `--art-2-shade` |
| `--art-3` | アクセント 3（マスタード／オーカー系） | `--art-3-shade` |
| `--art-4` | アクセント 4（スレートブルー／海・ドーム系） | `--art-4-shade` |
| `--art-5` | アクセント 5（ティール／フォレストグリーン系） | `--art-5-shade` |
| `--art-shade-ink` | 影色の混色インキ（省略時 `#000000`）。リソグラフや夕方・夜パレットでは有彩色を指定 | — |

### 役割・明度差ベースのマルチテーマ不変条件（OKLab $L \in [0, 1]$）

| トークン | 役割 | 明背景モード（`bgL >= 0.55`） | 暗背景モード（`bgL < 0.55`） | 不変条件 |
|---|---|---|---|---|
| `--art-bg` | キャンバス／空 | `0.85 <= L <= 0.97` | `0.14 <= L <= 0.36` | 背景基準値 |
| `--art-light` | 最明ハイライト | `0.94 <= L <= 0.99` | `0.86 <= L <= 0.96` | 明背景時は空へ単独直置き禁止 |
| `--art-1` | ソフト中間・中景 | `0.68 <= L <= 0.80` | `0.62 <= L <= 0.76` | $|\Delta L(\text{bg})| \ge 0.14$ |
| `--art-2` | 主役アクセント | `0.54 <= L <= 0.68` | `0.64 <= L <= 0.78` | $|\Delta L(\text{bg})| \ge 0.18$ |
| `--art-3` | 暖色/補色アクセント | `0.72 <= L <= 0.84` | `0.74 <= L <= 0.86` | $|\Delta L(\text{bg})| \ge 0.14$ |
| `--art-4` | 遠景・水面・大気 | `0.60 <= L <= 0.74` | `0.48 <= L <= 0.62` | $|\Delta L(\text{bg})| \ge 0.12$ |
| `--art-5` | 最暗アンカー（前景/締色） | `0.36 <= L <= 0.50` | `0.06 <= L <= bgL - 0.08` | **常に `--art-bg` より暗い** |
| `--art-shade-ink` | 影インキ | `L <= 0.12` | `L <= 0.08` | 全色明暗差 $\Delta L \ge 0.08$ |

> 既定ワークフローは **マルチテーマ互換マスター** とし、`prep-ref.mjs` の `ref-palette.json`（Photo-Derived Palette）は「構図・色味の参考抽出」または「単一テーマ固定ポスター用途」として使い分けます。

---

## 2. 完全互換の記述パターン

### 属性には必ずフォールバック HEX を埋め込む
ベース色は `var(--art-N, #HEX)`、影色は二重フォールバック `var(--art-N-shade, var(--_art-N-shade, #HEX))` で記述します。

```xml
<rect x="0" y="0" width="1280" height="720" fill="var(--art-bg, #F2ECE6)" />
<rect x="404" y="218" width="42" height="322" fill="var(--art-1-shade, var(--_art-1-shade, #BC7E90))" />
<rect x="446" y="218" width="56" height="322" fill="var(--art-1, #E99DB4)" />
```
- 親ページが `--art-1-shade` を明示指定した場合は、その指定色が最優先で使われます。
- 親ページがベース色（`--art-1`）だけを上書きした場合は、内部変数 `--_art-1-shade`（`@supports` の `color-mix` 計算値）へ自動追従します。
- `<img>` や古いレンダラーでは最内側の `#HEX`（OKLCH 計算値と一致）が描画されます。

### インライン時の影色自動追従（`<defs><style>` 内）
`@supports` ブロックでは外部変数 `--art-*-shade` を直接上書きせず、内部変数 `--_art-*-shade` だけを作品固有のルートクラス（例：`.sky-root`）に設定します。混色先には `var(--art-shade-ink, #000000)` を使うことで、既定では黒暗化を保ちつつ、色付き影パレット（`risograph` / `twilight` / `midnight` 等）にも対応できます。

```xml
<style>
  @supports (color: color-mix(in oklch, red, black)) {
    .sky-root {
      --_art-light-shade: color-mix(in oklch, var(--art-light, #FAF7F2), var(--art-shade-ink, #000000) 12%);
      --_art-1-shade: color-mix(in oklch, var(--art-1, #E99DB4), var(--art-shade-ink, #000000) 15%);
      --_art-2-shade: color-mix(in oklch, var(--art-2, #DA684E), var(--art-shade-ink, #000000) 17%);
      --_art-3-shade: color-mix(in oklch, var(--art-3, #E2AE55), var(--art-shade-ink, #000000) 15%);
      --_art-4-shade: color-mix(in oklch, var(--art-4, #8EAAB9), var(--art-shade-ink, #000000) 18%);
      --_art-5-shade: color-mix(in oklch, var(--art-5, #46877B), var(--art-shade-ink, #000000) 20%);
    }
  }
  .art-grain {
    opacity: 0.045;
    mix-blend-mode: multiply;
    pointer-events: none;
  }
  @media print {
    .art-grain { display: none; }
  }
</style>
```

> 作品ごとに強い日差しや岩陰に合わせて暗化割合（例：`22%`）を調整して構いません。`bake-svg.mjs` は作品の `@supports` ブロックから割合を読み取り、ブラウザー表示と同じ OKLCH 計算値で焼き込みます。

### 呼び出し側（例：`i484-slides`）との疎結合マッピング
呼び出し側が独自の命名（`--slide-art-*` 等）を使う場合は、コンテナ側の CSS でエイリアスするだけで追従します。

```css
.slide-art-slot {
  --art-bg: var(--slide-bg);
  --art-light: var(--slide-surface);
  --art-1: var(--slide-art-1);
  --art-2: var(--slide-art-2);
  --art-3: var(--slide-art-3);
  --art-4: var(--slide-art-4);
  --art-5: var(--slide-art-5);
}
```

---

## 3. アスペクト比プリセット

| プリセット | `viewBox` | 主な用途 |
|---|---|---|
| `16:9` | `0 0 1280 720` | スライド（Slidev 16:9）、Web ヒーロー背景 |
| `ogp` | `0 0 1200 630` | OGP カード、記事アイキャッチ |
| `banner` | `0 0 1280 400` | README バナー、セクション区切り |
| `square` | `0 0 800 800` | アプリ空状態、アイコン大カット、カード |

---

## 4. ID 名前空間と印刷安全性

- **ID 衝突防止**：同一 HTML ページに複数のインライン SVG を貼ると `<clipPath id="water">` 等が衝突する。必ず作品固有の短いプレフィックス（例：`sky-water-clip`, `ggb-grain`）を付ける。`<skill-dir>/scripts/bake-svg.mjs --ns <prefix>` でも自動リネーム可能。
- **明背景前提マスター（Day）と暗背景前提マスター（Night/Dusk）の互換境界**：明背景前提の作品（例：白壁の城や明るい空の風景）を `twilight` / `midnight` 等の暗背景パレットへ切り替えても、`--art-5` は常に `--art-bg` より暗い最暗アンカーとして機能します。逆に夜景マスター（例：`01-colosseum.svg`）では、アーチ内部の暗部に `--art-3`（明背景で明るい黄になる色）ではなく `--art-5` / `--art-2-shade` を割り当てることで、明・暗どちらのパレットでも明暗関係が逆転しないように保ちます。
- **紙グレインの印刷保護**：`<feTurbulence>` は Chromium の PDF 書き出しや印刷でラスタライズ崩れ・サイズ肥大を起こしやすいため、必ず `.art-grain`＋`@media print { .art-grain { display: none; } }` を付与する。印刷専用に書き出す場合は `bake-svg.mjs --strip-grain` で要素ごと除去できる。
