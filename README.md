# i484-svg-art

輪郭線なしの面構成・一貫光源の 2 トーン陰影・限定 5〜6 色の調和パレットで、**エディトリアル品質の純 SVG アート** を安定出力するための Agent Skill および検証ツールキットです。

スライド（`i484-slides` 等）・Web サイトのヒーロー・記事アイキャッチ／OGP・README バナー・アプリの空状態イラストなど、プロジェクトを問わず再利用できます。

## 主な特徴

- **単独完結 × テーマ追従の両立**：すべての色にフォールバック HEX を埋め込んだ汎用 CSS 変数（`--art-bg`, `--art-light`, `--art-1`〜`--art-5`）を採用。`<img>` や PDF でも崩れず、インライン `<svg>` では親ページの配色テーマに自動追従します（デザインツールには焼き込み版 `--bake`、OGP には PNG 書き出しを使用します）。
- **印刷安全な紙グレイン**：`<feTurbulence>` による微細な紙の質感は `.art-grain`＋`@media print { .art-grain { display: none; } }` で印刷・PDF 時のラスタライズ崩れを防ぎます。
- **構造リント＆Playwright 視覚 QA**：`lint-svg.mjs` で構造・フォールバック・ID 整合を自動チェックし、`render-qa.mjs` で 4 パレット比較・320px サムネ・印刷メディアの PNG を出力して目視検品できます。
- **Reference-to-SVG（Strict Crop Fidelity＋Photo-Derived Palette）対応**：`prep-ref.mjs` で元写真比率の座標グリッド・OKLab 抽出パレット（`ref-palette.json`）を生成し、元写真の構図・4 辺クロップを保ったまま輪郭線なしの 2 トーン面構成へ変換します。

## クイックスタート

```bash
# 依存のインストール（Playwright 視覚 QA を使う場合）
npm install

# 自動テストの実行
npm test

# ギャラリー作例の構造リント
npm run lint:gallery

# Playwright 視覚 QA（4 パレット比較シート・320px サムネ・@media print 出力）
npm run qa:gallery
```

### パレット焼き込み・ID 名前空間化 CLI

```bash
# インライン用にフォールバック HEX と ID プレフィックスを更新
node skills/i484-svg-art/scripts/bake-svg.mjs --in gallery/01-colosseum.svg --out dist/hero.svg --palette deep-teal --ns hero

# 外部配布・印刷用に完全 HEX 焼き込み＆グレイン除去
node skills/i484-svg-art/scripts/bake-svg.mjs --in gallery/01-colosseum.svg --out dist/hero.print.svg --palette warm-ivory --bake --strip-grain

# OGP 用 PNG 書き出し（1200x630 / 2x = 2400x1260px）
node skills/i484-svg-art/scripts/export-png.mjs --in gallery/01-colosseum.svg --out dist/ogp.png --preset ogp --palette warm-ivory --scale 2
```

## ギャラリー作例（`gallery/`）

全 6 作品とも `prep-ref.mjs` の OKLab 抽出色から作成した Photo-Derived Palette（色付き `--art-shade-ink` を含む）をフォールバック HEX として内蔵しつつ、標準 4 パレット・拡張 3 パレット・親 CSS 変数へ自在に切り替えられます。

| ファイル | 題材 | 着地パターン |
|---|---|---|
| `01-colosseum.svg` | ローマ コロッセオ（夜景コバルト＋暖色石壁・`1280×720`） | 前景芝生・石畳広場 |
| `02-miyajima-torii.svg` | 宮島 大鳥居（瀬戸内霧グレー＋朱色・`1280×754`） | マスク付き水面リフレクション |
| `03-matterhorn-lake.svg` | マッターホルン（アルプス青＋雪渓・`960×1280`） | 湖面リフレクション（リッフェルゼー） |
| `04-eiffel-tower.svg` | エッフェル塔（黄昏コバルト＋ブロンズ・`692×1280`） | 縦長マスター＋トラス構造 |
| `05-neuschwanstein.svg` | ノイシュヴァンシュタイン城（バイエルン空＋針葉樹林・`1280×720`） | 2 トーン針葉樹林・岩棚 |
| `06-mont-saint-michel.svg` | モン・サン＝ミッシェル夕景（薄暮ラベンダー＋干潟・`1280×960`） | 干潟の鏡面リフレクション |

## 詳細ドキュメント

- スキル定義：[skills/i484-svg-art/SKILL.md](skills/i484-svg-art/SKILL.md)
- v1 スタイル造形文法（`editorial-geo`）：[skills/i484-svg-art/references/styles/editorial-geo.md](skills/i484-svg-art/references/styles/editorial-geo.md)
- CSS 変数トークン契約・プリセット：[skills/i484-svg-art/references/token-contract.md](skills/i484-svg-art/references/token-contract.md)
- 標準 4＋拡張 3 パレット定義：[skills/i484-svg-art/references/palettes.md](skills/i484-svg-art/references/palettes.md)

## License

MIT
