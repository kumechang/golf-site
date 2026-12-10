// 使い方: node scripts/places/fix-2026-12-10.mjs
// 2026-12-10 の全数点検（check-links.mjs・verify-sources.mjs）の結果を反映する。何度実行しても同じ結果になる。
//  ・外部リンク404（元のPDFが削除された）: そのPDFだけを元にしていたイベント6件と、団体1件を載せなくする
//  ・別のホストへ移動（甲府市）: 新しいURLに差し替える（新しいページにグラウンド・ゴルフの記載があることを確認済み）
//  ・元のページに電話番号・住所が見当たらなくなったもの（verify-sources.mjs）: 確認できないので、その項目を載せない（施設名・元のページは残す）
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const rd = (p) => JSON.parse(readFileSync(join(root, p), 'utf8'));
const w = (p, o) => writeFileSync(join(root, p), JSON.stringify(o, null, 2) + '\n');
const places = rd('data/places/places.json'), details = rd('data/places/details.json'), events = rd('data/events/municipal.json');
const eventOv = rd('data/events/municipal-overrides.json'), groups = rd('data/places/groups.json');

// ── 1) 元のPDFが削除された（404、2026-12-10に確認）
const DROP_EVENT_IDS = {
  'M-7b762603': '安城市の月例会（11/4）。元のPDF（11月の行事予定）が削除された（404、2026-12-10に確認）',
  'M-faabc00f': '安城選手権（11/19）。元のPDF（11月の行事予定）が削除された（404、2026-12-10に確認）',
  'M-a0d3688b': '郵友グラウンド・ゴルフ大会（11/20）。元のPDF（11月の行事予定）が削除された（404、2026-12-10に確認）',
  'M-167a4a3e': '碧信杯（10/21）。元のPDF（10月の行事予定）が削除された（404、2026-12-10に確認）',
  'M-f6922cc7': '奥州市民スポーツ祭（6/13）。元のPDFが削除された（404、2026-12-10に確認）',
  'M-6000d8e7': '昭島市民スポーツ大会（9/30）。元のPDFが削除された（404、2026-12-10に確認）',
};
let dropE = 0;
for (const [id, why] of Object.entries(DROP_EVENT_IDS)) if (!(id in eventOv.exclude)) { eventOv.exclude[id] = why; dropE++; }
const beforeE = events.events.length;
events.events = events.events.filter((e) => !(e.id in DROP_EVENT_IDS));
const beforeG = groups.groups.length;
groups.groups = groups.groups.filter((g) => g.id !== 'G-11225-018'); // 高倉グラウンドゴルフ愛好会（入間市）。元のPDFが削除された（404）

// ── 2) 甲府市のページが移動した
const MOVED = { 'https://www.city.kofu.yamanashi.jp/sports/shisetsu/sports/nakamitisupo-tu.html': 'https://www.city.kofu.lg.jp/k097/p006444.html' };
let moved = 0;
for (const list of [places.places, details.details]) for (const x of list) if (MOVED[x.source_url]) { x.source_url = MOVED[x.source_url]; moved++; }

// ── 3) 元のページで確認できなくなった電話番号・住所を載せない（[市区町村, 施設名, 項目]）
const BLANK = [
  ['黒石市', '黒石運動公園', 'phone'], ['由利本荘市', 'ナイスアリーナ(由利本荘アリーナ)', 'phone'], ['郡山市', '中田スポーツ広場', 'phone'],
  ['郡山市', '丸守少年運動広場', 'phone'], ['郡山市', '安積スポーツ広場', 'phone'], ['三鷹市', '井口グラウンド', 'phone'],
  ['府中市', '小柳町運動広場', 'phone'], ['茅ヶ崎市', '円蔵スポーツ広場', 'phone'], ['茅ヶ崎市', '堤スポーツ広場', 'phone'],
  ['豊川市', 'かわしんビクトリースタジアム(豊川公園野球場)', 'phone'],
  ['盛岡市', '志波城古代公園', 'address'], ['由利本荘市', 'ナイスアリーナ(由利本荘アリーナ)', 'address'], ['天童市', '天童市スポーツセンター', 'address'],
  ['墨田区', '竪川親水公園 グランドゴルフ場', 'address'], ['津島市', '東公園グラウンド', 'address'], ['玉名市', '天水グラウンド', 'address'],
  ['玉名市', '横島グラウンド', 'address'], ['奄美市', 'あやまる岬多目的広場(グラウンドゴルフ場)', 'address'],
];
let blanked = 0;
for (const [muni, name, field] of BLANK) {
  const d = details.details.find((x) => x.municipality === muni && x.name === name);
  if (d && d[field]) { d[field] = null; if (field === 'phone') d.phone_is_contact = false; blanked++; }
}
// 住所も電話番号も無くなった詳細は、載せる情報が無いので消す（places.ts が、空の詳細ではビルドを止める）
const beforeD = details.details.length;
details.details = details.details.filter((d) => d.address || d.phone);
console.log('空になった詳細を消した:', beforeD - details.details.length);
w('data/places/places.json', places); w('data/places/details.json', details); w('data/events/municipal.json', events);
w('data/events/municipal-overrides.json', eventOv); w('data/places/groups.json', groups);
console.log({ 載せなくしたイベント: dropE, イベント数: `${beforeE}→${events.events.length}`, 団体: `${beforeG}→${groups.groups.length}`, URL差し替え: moved, 載せなくした項目: blanked });
