# LLMO（AI検索への備え）の状況（2026-12-04）

## すでにある土台
- `robots.txt`: 全クローラー許可。AI向けの禁止はしていない。
- 構造化データ: Article・FAQPage・BreadcrumbList・Organization・WebSite・Event（12/1）。
- 出典（元ページのURL）と更新日（datePublished / dateModified）、運営者情報（`/about/`）。

## 追加したもの
- `/llms.txt`（`src/pages/llms.txt.ts`）: サイトの構成から自動で作る案内ファイル。カテゴリの説明と、記事のタイトル・説明文を並べるだけ（文章は新しく書かない）。記事を足せば自動で増える。
- 注意: 主要なAI検索が `llms.txt` を読むと公表している例は見当たらない。効果は未確認で、置くだけの低コストの備えとして扱う。

## 追加したもの（2026-12-04 続き）
- FAQ を7記事に追加（what-to-bring・how-to-choose-a-ball・how-to-score・vs-gateball-parkgolf・fouls-and-manners・how-to-choose-a-club に3問ずつ、basic-rules に2問）。答えは各記事の本文にある事実だけで作り、根拠の一節を確認した。画面の FAQ と FAQPage の構造化データは同じ内容。FAQ が無い記事は残っていない（1問だけだった basic-rules も含めて、全記事に2問以上）。

## 未着手（運営者の判断・専門担当を通す）
- 記事の author が Organization のまま（書き手・監修者が見えない）。
- 外部の言及（他サイトからのリンク・引用）。引用されやすさは検索と同じく外からの言及に左右される。運営者の作業。
- AI検索からの流入の測定（Search Console には出ない）。
