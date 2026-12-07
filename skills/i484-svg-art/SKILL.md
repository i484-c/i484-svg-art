---
name: i484-svg-art
description: Generate editorial-quality, stroke-free geometric SVG art (mid-century / risograph two-tone flat planes) that works both standalone and theme-reactive via CSS variables, verified with structural lint and Playwright visual QA. Use for slide visuals, website hero illustrations, OGP/article covers, README banners, app empty states, or distilling reference landscape/architecture photos into clean vector art.
---

# i484-svg-art

輪郭線に頼らない面構成と 2〜3 トーンの陰影、限定 5〜6 色の調和パレットで、AI-slop を排したエディトリアル品質の純 SVG アートを安定出力するためのスキルです。

出力される `.svg` は呼び出し先プロジェクトにランタイム依存を持ち込まず、単独（`<img>` / PDF）でもインライン `<svg>`（親の CSS 変数に追従）でも破綻なく動作します。デザインツール向けには焼き込み版（`--bake`）、SNS の OGP（`og:image`）向けには PNG 書き出し（`export-png.mjs`）を使います。

---

## 得意・不得意の判断基準

このスタイルには明確な得意領域と限界があります。制作前に必ず判定してください。

- 得意（Sweet Spot）
  - 都市スカイライン、橋、建築、塔、灯台、孤立した自然ランドマーク（岩山・山並み）、抽象建築・幾何学オブジェ
  - 広い空・余白（画面の 30% 以上）と、明確なシルエットが映える構図
- 不得意（別手段または大胆な再構成を推奨）
  - 人物・動物・写実的な表現、複雑な有機的テクスチャ（石積み・葉の群れ）が魅力の本体になっている題材
  - 同色の建物が画面 80% 以上を埋め尽くす望遠・超密集風景
- 苦手題材が来た場合の対処（Recovery Playbook）
  1. 葉群・花・枝などの有機的反復要素は丸雲や多角形モザイクに潰さず、「大スケール・クロップ 2 トーン法」（象徴的な 1 単位を中心線で 2 トーン分割して大きく描き、枝に沿って画面端から断ち切りつつ空の抜けを残す）でリカバーする。
  2. 超密集風景・雑多な空撮は象徴モチーフ 1〜4 点へ大胆に引き算し、30〜45% の空・水平線の抜けを再設計する。
  3. 写実や人物が必須なら無理に SVG 化せず、画像生成や写真素材の利用を案内する。

---

## モード別優先順位（Precedence Hierarchy）

制作モードによって制約の優先順位が異なります。相反する要件が出た場合は以下の順で解決します。

| モード | 最優先（1） | 次点（2） | 3 番目（3） |
|---|---|---|---|
| **新規作画モード**（スライド・ヒーロー・空状態） | 余白 30〜45%・Safe Area 確保 | 標準 4 パレット互換 | シェイプ数目安（55〜100） |
| **参照写真変換モード**（Reference-to-SVG） | Strict Crop Fidelity（4 辺・視点・比率厳守） | Photo-Derived Palette 忠実再現 | 空 30% ルール免除（`--photo` 時） |
| **構図再設計モード**（超密集街並み等の Recovery #2） | 象徴モチーフ 1〜4 点への大胆な引き算 | 余白 30〜45%・強いシルエット | Strict Crop Fidelity を明示解除 |

---

## 制作ワークフロー（5 ステップ）

### Step 1: 要件・プリセット・構図設計
着手前に以下を確定します。
1. 出力先とサイズプリセット（[references/token-contract.md](references/token-contract.md)）
   - `16:9`（`1280×720`：スライド／Web ヒーロー）
   - `ogp`（`1200×630`：記事アイキャッチ／OGP）
   - `banner`（`1280×400`：README／セクション帯）
   - `square`（`800×800`：アプリ空状態／カード）
   - またはカスタム `viewBox`
2. スタイルとパレット
   - v1 標準スタイルは `editorial-geo`（[references/styles/editorial-geo.md](references/styles/editorial-geo.md)）
   - 標準 4 パレット（`warm-ivory` / `deep-teal` / `pale-pink` / `slate-blue`）、色付き影インキ（`--art-shade-ink`）を使う拡張 3 パレット（`risograph` / `twilight` / `midnight`）、または呼び出し側の配色トークン（[references/palettes.md](references/palettes.md)）
3. 着地パターンの選定
   - すべての絵に水面反射を入れない。題材に応じて「大地の段丘」「段々建築」「海面への落ち影」「水面リフレクション」から自然な着地を選ぶ。

### Step 2: 参照画像からの変換（Reference-to-SVG モード）
元写真・参考画像が与えられた場合は、まず `prep-ref.mjs` で座標グリッド・OKLab 減色ポスター・Sobel 輪郭のガイドシートを生成して確認し、**元写真の構図・カメラ視点・トリミング（クロップ）を厳守** して変換します。画角を変えたい場合は事前に画像生成 AI 等で別アングルを用意する前提とし、SVG 化フェーズでカメラを後ろへ引いたり正面立面図へ平坦化したりしないでください。

```bash
# 元写真の比率のままマスター用ガイドを生成（長辺 1280 に正規化）
node <skill-dir>/scripts/prep-ref.mjs --photo path/to/ref.jpg --out .ref-guide

# 出力プリセットが決まっている場合（--fit cover | source | extend）
node <skill-dir>/scripts/prep-ref.mjs --photo path/to/ref.jpg --preset 16:9 --fit cover --out .ref-guide
```

1. **ガイドシートと 4 辺境界チェック（Strict Crop Fidelity）**：`.ref-guide/ref-guide-sheet.png`・`ref-guide.json`（地平線候補・色面積比・4 辺の切れ方）・`ref-palette.json`（元写真の OKLab 抽出色から自動生成した `--art-*` トークン＋`--art-shade-ink`）を確認し、元写真の「上端・下端・左端・右端」に何が接しているかをそのまま `viewBox` の 4 辺へ写す。
   - **写っていないものを描き足さない**：元写真にない水面・運河・地面・建物の足元・乗り物・切れている屋根の先端などを、ランドマークの記憶や連想で補完しない。
   - **画面端の断ち切り（Bleed Crop）をそのまま維持する**：端で切れている要素を枠内に収め直すためにカメラを引かず、`viewBox` の端ぴったりまたは外側へ座標を伸ばして断ち切る。
   - **縦横比が異なる場合の分離**：既定では元写真と同じ比率でマスター SVG を描き、出力先（OGP / 16:9 / banner 等）への切り抜きは Step 5 の `crop-svg.mjs` で `viewBox` のみ書き換える（`--fit extend` による平坦な空・地面だけの延長はユーザーが明示した場合のみ許可）。
2. カメラ視点とパースの固定：ローアングル（煽り）・俯瞰・斜めパース・前景の重なり・左右の重心を元写真どおりに決める。
3. ノイズの引き算と L0〜L4 構造面の作り込み：電線・人物・雑多な小窓・壁の汚れ・細かい葉といったノイズは捨てつつ、`editorial-geo.md` の L0〜L4 段階表に沿って空（L0）と主役（L3〜L4）・前景の「密と疎のコントラスト」を作る（目安：90〜180 shapes）。建築など複数パーツが連結する主役は、**パーツ間の抜け・宙浮きを防ぐため最背面に連続ベースシルエットを 1 枚先に敷く**。
4. 光源方向の統一と 2 トーン分割：右または左のどちらか一方に光源を固定し、すべての立体を「明面＋影面」に分割する（煽り構図では軒裏・下面の影面を大きく見せる）。
5. トークン再マッピング（数値候補×視覚判断）：元の色数を 5〜6 色のセマンティックトークン（`--art-bg`, `--art-light`, `--art-1`〜`--art-5`）へ割り当てる。`ref-palette.json` は OKLab 統計から出した **初期候補** として扱い、昼／夜の明るさやモチーフ別の色対応（例：面積の広い芝生が主役建築の `--art-2` を奪っていないか）は必ず視覚で確認・補正してから採用する。

### Step 2.5: 座標・光源・レイヤー設計メモ（Blueprint）
いきなり SVG XML を書き始めず、着手前に以下 4 点をメモ（または思考内）で確定させます。
1. **光源方向と明暗面マッピング**：左／右のどちらから光が当たるかを 1 方向に固定し、全立体の明面・影面トークンを割り当てる（全幅影面を先に敷き、明面を重ねて 0px シームを防ぐ）。
2. **`horizonY` 基準のパース傾き符号**：`y < horizonY` にある屋根・軒線は消失点へ向かって下がり、`y > horizonY` にある基壇・水面線は消失点へ向かって上がる。
3. **80/40 グリッド読取座標と 4 辺 Bleed**：`ref-guide-sheet.png` から主役の頂点・地平線・4 辺断ち切り座標を読み取る。
4. **8 層固定の Z-order `<g>` 構造**：`L0 空` → `L1 遠景・山並み` → `L1b 水面・反射` → `L2 連続ベースシルエット` → `L2b 主役立体（影→明）` → `L3 建築リズム（アーチ・リブ・落ち影）` → `L4 前景・着地` → `.art-grain`。

### Step 3: 雛形生成とマスター SVG の執筆
まず `new-art.mjs` で規約準拠の雛形（ルート属性・`--_art-*-shade` の `@supports` ブロック・印刷安全な紙グレイン）を生成してから、プレースホルダー部分を作品本体へ書き換えます。

```bash
# プリセットから作成
node <skill-dir>/scripts/new-art.mjs --preset 16:9 --ns hero --out path/to/art.svg

# 参照ガイド（ref-guide.json）から元写真比率と Photo-Derived Palette をそのまま取り込む場合
node <skill-dir>/scripts/new-art.mjs --guide .ref-guide/ref-guide.json --ns msm --out path/to/art.svg
# またはカスタム viewBox と ref-palette.json を個別指定
node <skill-dir>/scripts/new-art.mjs --viewbox 1280x960 --palette .ref-guide/ref-palette.json --ns msm --out path/to/art.svg
```

[references/styles/editorial-geo.md](references/styles/editorial-geo.md) と [references/token-contract.md](references/token-contract.md) に従い、純粋な `.svg` を仕上げます。
- 許可要素：`svg`, `defs`, `style`, `g`, `rect`, `polygon`, `path`, `circle`, `ellipse`, `line`, `use`, `clipPath`, `mask`, `linearGradient`, `radialGradient`, `stop`, `filter`, `feTurbulence`, `feColorMatrix`, `title`, `desc` のみを使用する（`text`, `script`, `image`, `foreignObject`, `on*` 属性, `@import`, 外部 `href` は禁止）。
- ベース色は `var(--art-N, #HEX)`、影色は `var(--art-N-shade, var(--_art-N-shade, #HEX))` で記述する。
- ID には作品固有のプレフィックス（例：`sky-`, `arch-`）を付け、紙グレインは `.art-grain` クラスと `@media print { .art-grain { display: none; } }` を維持する。

### Step 4: 構造リントと Playwright 視覚 QA ループ
生成した SVG は必ず構造リントと実ブラウザ PNG レンダリングで目視検品します。以下のコマンドはこのスキル（`SKILL.md`）があるディレクトリを `<skill-dir>` として、呼び出し側プロジェクトのルートからそのまま実行できます。

```bash
# 1. 構造リント（元写真比率などカスタム viewBox は --custom を付与）
node <skill-dir>/scripts/lint-svg.mjs --custom path/to/art.svg

# 2. Playwright で 4 パレット比較シート・320px サムネ・@media print をレンダリング
node <skill-dir>/scripts/render-qa.mjs --out .qa-output path/to/art.svg
# 拡張パレットを含めて検証する場合
node <skill-dir>/scripts/render-qa.mjs --out .qa-output --palettes risograph,twilight,midnight,warm-ivory path/to/art.svg

# 参照写真がある場合は元写真＋1 パレット比較＋オーバーレイ・差分ヒートマップ（--fit は prep-ref と揃える）
node <skill-dir>/scripts/render-qa.mjs --out .qa-output --photo path/to/ref.jpg --fit source --single --strict-vision path/to/art.svg

# 実利用プレビュー（Web ヒーロー Desktop/Mobile・OGP・16:9 スライド見出し重ね）
node <skill-dir>/scripts/render-qa.mjs --out .qa-output --single --context path/to/art.svg
```

> `render-qa.mjs` は、環境変数 `PLAYWRIGHT_MODULE` → スキル自身 → 呼び出し元カレントディレクトリ（`process.cwd()`）→ `npm root -g` の順で Playwright を自動探索します。見つからない場合は `npm install -D playwright-chromium && npx playwright install chromium` を実行してください。

#### 定量ゲート（`qa-report.json`）と反復終了条件（最大 3 回）
- `lint.pass === true`（ERROR 0・意図しない WARN 0）
- `negativeSpaceRatio >= 0.30`（新規作画時）／`sliverGapCount === 0`（背面重ね化で隙間を解消）
- `--photo` 時：`missingMassRegions.length === 0`（検出時は連続ベースシルエットを拡張）、`edgeBoundary` 4 辺一致、`topDiffHints` 上位セルを優先修正。
- 修正ループは最大 3 反復までとし、収束しない場合は構図方針をユーザーへ相談する。

生成された `*-sheet.png` と `thumbnails-check.png` を目視確認し、以下の **5 軸の視覚 QA 基準** で厳格に判定します（1 つでも FAIL があれば不合格として修正し再レンダリングします）。

1. Proportion（シルエット・比率）：元モチーフ固有の高さ・反り曲線・プロポーションが保たれているか（寸胴な記号・ピクトグラム化していないか）
2. 2-Tone Depth（立体感）：一貫光源の明面＋影面（＋必要に応じた落ち影・奥面）で立体として読めるか
3. Craft（非クリップアート性）：ベタ面の安易な抜き型（トラスの雑な穴抜き等）・スタンプ羅列・ローポリ三角モザイク・丸玉がないか
4. Composition（構図とクロップ忠実度）：新規作画（スライド／ヒーロー用途）では 30% 以上の余白と自然な着地が成立しているか。参照画像変換では元写真の 4 辺クロップ・カメラ視点・パースが維持され、写っていない水面・足元・全景を記憶で描き足していないか
5. Color Discipline（配色規律）：レイヤーごとの色相分離と明暗コントラストが破綻せず、320px サムネ縮小でも 0.5 秒で構造が読めるか

### Step 5: 配布形態に応じた書き出し
- インライン `<svg>` / モダン Web：マスター SVG をそのまま使用します（親の `--art-*` 変数に追従し、`<img>` でもフォールバック色で完結します）。
- 出力先のアスペクト比へ切り抜き（マスター SVG を描き直さず `viewBox` のみ調整）

```bash
node <skill-dir>/scripts/crop-svg.mjs --in art.svg --out art.ogp.svg --preset ogp --fit cover --focus 0.5,0.4
```

- デザインツール配布・印刷用（完全 HEX 焼き込み / ID 衝突回避 / グレイン除去 / 写真由来パレット適用）

```bash
node <skill-dir>/scripts/bake-svg.mjs --in art.svg --out art.baked.svg --palette deep-teal --bake --ns hero --strip-grain
# 元写真の色味をそのまま活かす場合（prep-ref.mjs が出力した ref-palette.json を指定。--bake なしでテーマ追従も維持可能）
node <skill-dir>/scripts/bake-svg.mjs --in art.svg --out art.photo-colors.svg --palette .ref-guide/ref-palette.json
```

- OGP（`og:image`）や SNS 配布用の PNG 書き出し（主要 SNS は SVG を受け付けないため PNG を書き出します）

```bash
node <skill-dir>/scripts/export-png.mjs --in art.svg --out ogp.png --preset ogp --palette warm-ivory --scale 2
# グレインを省く場合: --no-grain
```

---

## 参照ドキュメント

- v1 スタイル造形文法・AI-slop 禁止リスト：[references/styles/editorial-geo.md](references/styles/editorial-geo.md)
- CSS 変数トークン契約・影色互換・プリセット・印刷安全：[references/token-contract.md](references/token-contract.md)
- 標準 4＋拡張 3 パレット定義と配色カスタマイズ：[references/palettes.md](references/palettes.md)
