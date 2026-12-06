// 使い方: node scripts/places/import-diff-2026-12-06.mjs
// 2026-12-06に受け取った、新しいクロールの「差分」CSV（data/places/pdf-ai/2026-12-06-diff.csv。区分=新しい／無くなった）の取り込み。
// 手順は、2026-11-29 の取り込みと同じ:
//  ・「無くなった」: 掲載中のURLを実際に開いて確かめた（check-diff-gone.mjs、2026-12-06）。404のもの、開けても記載が無いものを載せなくする。503（一時的）は残す
//  ・「新しい」: 元のページを1件ずつ開いて確かめた結果が data/places/pdf-ai/2026-12-06-checked/{events,places}.json（調査担当の確認結果。会場・日付・住所・電話は元のページから）。
//    そのうち、下の表で選んだものだけを載せる。何度実行しても同じ結果になる。
//  ・載せない: PDF、団体・その他のページ、http のページ、カレンダーのトップ（月が変わると記載が消える）、複数の競技のうちの1種目のイベント、
//    会場または年が書かれていないもの、曜日が合わないもの、開催が1年以上前のもの
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { coreKey, hash8 } from '../events/municipal-lib.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const NOW = process.env.IMPORT_NOW ?? '2026-12-06T00:00:00Z';
const TODAY = NOW.slice(0, 10);
const rd = (p) => JSON.parse(readFileSync(join(root, p), 'utf8'));
const checkedEv = new Map(rd('data/places/pdf-ai/2026-12-06-checked/events.json').map((o) => [o.idx, o]));
const checkedPl = new Map(rd('data/places/pdf-ai/2026-12-06-checked/places.json').map((o) => [o.idx, o]));
const places = rd('data/places/places.json'), details = rd('data/places/details.json'), events = rd('data/events/municipal.json');
const placeOv = rd('data/places/overrides.json'), eventOv = rd('data/events/municipal-overrides.json');
const norm = (s) => s.normalize('NFKC');
const prefOf = new Map(places.places.map((p) => [p.municipality_code.slice(0, 2), p.prefecture]));
const pref = (code) => prefOf.get(code.slice(0, 2)) ?? (console.error('都道府県が分かりません: ' + code), process.exit(1));

// ── 1) 載せなくする
const DROP_PLACE_URLS = {
  'https://www.city.fuchu.tokyo.jp/bunka/bunkacenter/oshitate/index.html': 'グラウンド・ゴルフの記載が無くなった（押立文化センターのページ）',
  'https://www.city.fukuyama.hiroshima.jp/koho-detail02/koho-202611/410930.html': '元のページが削除された（404）。大会名の行で、施設ではなかった',
  'https://www.city.nagasaki.lg.jp/page/1677.html': 'グラウンド・ゴルフの記載が無くなった',
  'https://www.city.hashimoto.lg.jp/material/files/group/64/R8_sports_youkou.pdf': '元のPDFが削除された（404）',
};
const DROP_EVENT_IDS = {
  'M-5c8b3432': '徳島市のスポ・レクフェスティバル（10/11）。元のPDFが削除された（404、2026-12-06に確認）',
  'M-697280cc': 'もろやまスポーツフェスタ（10/4）。元のページが削除された（404、2026-12-06に確認）',
  'M-e92ebc6d': '府中市押立文化センターの大会（10/17）。元のページが削除された（404、2026-12-06に確認）',
  'M-f95d4ce8': '草津市のなごみ杯（11/6）。元のPDFが削除された（404、2026-12-06に確認）',
  'M-371de48f': '日野町の大会（11/19）。元のPDFが削除された（404、2026-12-06に確認）',
  'M-52f956b9': '日野町の大会（11/7）。元のPDFが削除された（404、2026-12-06に確認）',
  'M-7b607744': '橋本市の親子大会（11/21）。元のページが削除された（404、2026-12-06に確認）',
  'M-c1791c8a': '唐津市七山地区の体育祭（10/11）。元のページが削除された（404、2026-12-06に確認）',
  'M-06923227': '小林市の記念大会（11/13）。元のページが削除された（404、2026-12-06に確認）',
  'M-556287a7': '大山町の大会（10/25）。元のページが削除された（404、2026-12-06に確認）',
  'M-ded85371': '栃木市民スポーツフェスティバル（11/29）。元のページが削除された（404、2026-12-06に確認）',
  'M-bdce0823': '宮崎県障がい者スポーツ大会（2027/5/9）。元のページが削除された（404）。移転先は見つからなかった',
  'M-157762db': '嬉野市の地域行事カレンダー。ページにグラウンド・ゴルフの記載が無くなった（2026-12-06に確認）',
};
const addOv = (list, o) => { if (!list.some((x) => x.source_url === o.source_url)) { list.push(o); return true; } return false; };
let dropP = 0, dropE = 0;
for (const url of Object.keys(DROP_PLACE_URLS)) if (addOv(placeOv.overrides, { source_url: url, exclude: true })) dropP++;
for (const [id, why] of Object.entries(DROP_EVENT_IDS)) if (!(id in eventOv.exclude)) { eventOv.exclude[id] = why; dropE++; }
const beforeE = events.events.length;
events.events = events.events.filter((e) => !(e.id in DROP_EVENT_IDS));

// ── 2) 施設を足す。[確認結果の種類, idx, 電話が担当課のものか]。名前・住所・電話・元のページは確認結果から
const FAC = [
  ['pl', 1, false], ['pl', 3, false], ['pl', 5, false], ['pl', 6, false], ['pl', 12, false], ['pl', 18, false],
  ['pl', 21, true], ['pl', 22, true], ['pl', 23, true], ['pl', 24, false], ['pl', 27, false],
  ['pl', 28, true], ['pl', 29, true], ['pl', 30, true], ['pl', 31, true], ['pl', 32, true], ['pl', 33, true],
  ['pl', 40, true],
  ['ev', 35, false], // もりやまエコパーク（環境センター見学の案内ページに、公園内のグラウンド・ゴルフ場の記載）
];
const muniOf = new Map(places.places.map((p) => [p.municipality_code, p.municipality]));
const simp = (s, code) => { let t = norm(s).replace(/[\s・･\-()]/g, '').replace(/グランド/g, 'グラウンド'); const m = muniOf.get(code); if (m) t = t.split(m).join('').split(m.replace(/[市区町村]$/, '')).join(''); return t; };
const existing = new Map();
const addName = (code, n) => existing.set(code, [...(existing.get(code) ?? []), simp(n, code)]);
for (const p of places.places) if (p.kind === 'facility') addName(p.municipality_code, p.name);
for (const d of details.details) addName(d.municipality_code, d.name);
const similar = (code, name) => { const a = simp(name, code); return (existing.get(code) ?? []).some((b) => a.length >= 3 && b.length >= 3 && (a === b || a.includes(b) || b.includes(a))); };
const haveUrlName = new Set(places.places.map((p) => `${p.source_url}|${p.name}`));
const haveDetail = new Set(details.details.map((d) => `${d.municipality_code}|${norm(d.name).replace(/\s+/g, '')}`));
let addF = 0, dupF = 0, addD = 0;
for (const [kind, idx, phoneIsContact] of FAC) {
  const o = (kind === 'pl' ? checkedPl : checkedEv).get(idx);
  if (!o || o.decision !== 'add') { console.error('確認結果がありません: ' + kind + idx); process.exit(1); }
  const code = o.code, url = o.final_url, name = norm(o.name).replace(/[Ａ-Ｚ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0));
  if (!/^https:\/\//.test(url)) { console.log('http なので載せない:', o.muni, name); continue; }
  if (haveUrlName.has(`${url}|${name}`) || similar(code, name)) { dupF++; console.log('すでにある（施設）:', o.muni, name); continue; }
  places.places.push({ kind: 'facility', name, prefecture: pref(code), municipality: o.muni, municipality_code: code, source_url: url, surveyed_at: NOW, flags: [] });
  haveUrlName.add(`${url}|${name}`); addName(code, name); addF++;
  const address = o.address ? o.address.replace(/^〒\d{3}-\d{4}\s*/, '') : null;
  if ((address || o.phone) && !haveDetail.has(`${code}|${norm(name).replace(/\s+/g, '')}`)) {
    const full = address && !address.startsWith(pref(code)) && !/^(東京|大阪|京都|北海道)/.test(address) ? pref(code) + address : address;
    details.details.push({ municipality_code: code, municipality: o.muni, prefecture: pref(code), name, address: full, phone: o.phone ?? null, phone_is_contact: Boolean(o.phone && phoneIsContact), source_kind: 'municipal', source_url: url, fetched_at: NOW }); addD++;
  }
}
places.places.sort((a, b) => a.municipality_code.localeCompare(b.municipality_code) || (a.name ?? '￿').localeCompare(b.name ?? '￿'));

// ── 3) イベントを足す（確認結果の idx。同じ大会の重複行は片方だけ）
const EV_IDX = [52, 81, 95, 68, 87, 97, 136, 138, 141, 142, 147, 148, 149, 150, 155, 163];
const haveId = new Set(events.events.map((e) => e.id));
const haveKey = new Set(events.events.map((e) => `${e.municipality_code}|${coreKey(e.name)}|${e.start ?? ''}`));
const haveDay = new Set(events.events.filter((e) => e.venue).map((e) => `${e.municipality_code}|${e.start ?? ''}|${coreKey(e.venue)}`));
let addE = 0, dupE = 0;
for (const idx of EV_IDX) {
  const o = checkedEv.get(idx);
  if (!o || o.decision !== 'add') { console.error('確認結果がありません: ev' + idx); process.exit(1); }
  const code = o.code, url = o.final_url;
  if (!/^https:\/\//.test(url)) { console.log('http なので載せない:', o.muni, o.name); continue; }
  const id = `M-${hash8(`${url}|${coreKey(o.name)}|${o.start}`)}`;
  if (haveId.has(id) || haveKey.has(`${code}|${coreKey(o.name)}|${o.start}`) || haveDay.has(`${code}|${o.start}|${coreKey(o.venue)}`)) { dupE++; console.log('すでにある（イベント）:', o.muni, o.name, o.start); continue; }
  const end = o.end ?? o.start;
  events.events.push({ id, prefecture: pref(code), municipality_code: code, municipality: o.muni, name: o.name, kind: 'gg', start: o.start, end, date_kind: (Date.parse(end) - Date.parse(o.start)) / 86400e3 > 10 ? 'range' : 'exact', venue: o.venue, organizer: o.organizer ?? null, target: o.target ?? null, fee: o.fee ?? null, deadline: o.deadline ?? null, contact_dept: o.contact_dept ?? null, contact_phone: o.contact_phone ?? null, cancelled: Boolean(o.cancelled), postponed: false, finished_note: end < TODAY, source_url: url, extracted_at: NOW });
  haveKey.add(`${code}|${coreKey(o.name)}|${o.start}`); haveDay.add(`${code}|${o.start}|${coreKey(o.venue)}`); addE++;
}
events.source_extracted_to = NOW;
const w = (p, o) => writeFileSync(join(root, p), JSON.stringify(o, null, 2) + '\n');
w('data/places/places.json', places); w('data/places/details.json', details); w('data/events/municipal.json', events);
w('data/places/overrides.json', placeOv); w('data/events/municipal-overrides.json', eventOv);
console.log({ 載せなくした施設: dropP, 載せなくしたイベント: dropE, イベント数: `${beforeE}→${events.events.length}`, 施設追加: addF, 施設重複: dupF, 住所追加: addD, イベント追加: addE, イベント重複: dupE });
