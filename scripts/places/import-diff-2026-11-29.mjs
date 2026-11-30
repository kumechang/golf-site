// 使い方: node scripts/places/import-diff-2026-11-29.mjs
// 2026-11-29に受け取った、新しいクロールの「差分」CSV（data/places/pdf-ai/2026-11-29-diff.csv。区分=新しい／無くなった。形式は 2026-11-21 の差分と同じ）の取り込み。
// 差分CSVには会場・主催・費用の列がないので、行を1つずつ見て、元のページを開いて確かめたものだけを、下の表に書いた。何度実行しても同じ結果になる。
//  ・載せなくする: 掲載中の元ページを実際に開いて、404だったもの（check-diff-gone.mjs で確認。2026-11-30）。ページが移動しただけのものは、新しいURLに差し替える
//  ・載せる: 施設（元のページに「グラウンド・ゴルフ」の記載があるもの）、日付と会場が元のページに書かれているイベント
//  ・載せない: PDF、団体・その他のページ、計画書・備品貸出などの施設ではないページ、http のページ、開催から1年以上前のもの
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseCsv } from './lib.mjs';
import { coreKey, hash8 } from '../events/municipal-lib.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const NOW = process.env.IMPORT_NOW ?? '2026-11-30T00:00:00Z';
const rd = (p) => JSON.parse(readFileSync(join(root, p), 'utf8'));
const rows = parseCsv(readFileSync(join(root, 'data/places/pdf-ai/2026-11-29-diff.csv'), 'utf8')).filter((r) => r['区分'] === '新しい');
const places = rd('data/places/places.json'), details = rd('data/places/details.json'), events = rd('data/events/municipal.json');
const placeOv = rd('data/places/overrides.json'), eventOv = rd('data/events/municipal-overrides.json');
const norm = (s) => s.normalize('NFKC');
const prefOf = new Map(places.places.map((p) => [p.municipality_code.slice(0, 2), p.prefecture]));
const pref = (code) => prefOf.get(code.slice(0, 2)) ?? (console.error('都道府県が分かりません: ' + code), process.exit(1));
const find = (muni, prefix, itemRe = /場所|施設の詳細|イベントの詳細/) => {
  const r = rows.find((x) => x['自治体名'] === muni && x['名称'].startsWith(prefix) && itemRe.test(x['項目']));
  if (!r) { console.error(`CSVに行がありません: ${muni} ${prefix}`); process.exit(1); }
  return r;
};

// ── 1) 元のページが移動したので、新しいURLに差し替える（旧URL→新URL。同じ施設・同じ内容。新URLに記載があることを確認済み）
const MOVED = {
  'https://www.city.kumagaya.lg.jp/shisetsu/sports/tonesou.html': 'https://www.city.kumagaya.lg.jp/shisei/shisetsu/1003437/1008956/1003456.html',
  'https://www.city.kumagaya.lg.jp/shisetsu/sports/konansogokoen.html': 'https://www.city.kumagaya.lg.jp/shisei/shisetsu/1003437/1008956/1003457.html',
  'https://www.city.kumagaya.lg.jp/kumagaya-sc/facility-map/index.html': 'https://www.city.kumagaya.lg.jp/kumagaya/1005730.html',
};
let moved = 0;
for (const list of [places.places, details.details]) for (const x of list) if (MOVED[x.source_url]) { x.source_url = MOVED[x.source_url]; moved++; }

// ── 2) 元のページが404のイベントは載せない（過去のイベントで、新しいページも見つからない）
const DROP_EVENT_IDS = {
  'M-48ccd0c6': '熊谷市スポレクフェスティバル（2025-11-29）。元のページが削除された（404、2026-11-30に確認）',
  'M-b933b181': '目黒区のグラウンド・ゴルフ教室（11/27）。元のページもPDFも削除された（404、2026-11-30に確認）',
  'M-fcbd2af9': '板橋区のシニア大会（10/20）。元のページが削除され、新しいページは日付のない一覧（404、2026-11-30に確認）',
  'M-99b15a44': '岩倉市の市民大会（11/15）。元のページが削除された（404、2026-11-30に確認）',
  'M-7b3b5257': '与謝野町の野田川グラウンド・ゴルフ大会（11/23）。元のページが削除された（404、2026-11-30に確認）',
  'M-5b96d730': '吉川市の第11回大会（11/22）。元のページが削除された（404）。同じ大会は、別の資料の行で残っている',
  'M-e0055cb1': '中央市のグラウンド・ゴルフ大会（日付なし）。元のページが削除された（404、2026-11-30に確認）',
};
let dropE = 0;
for (const [id, why] of Object.entries(DROP_EVENT_IDS)) if (!(id in eventOv.exclude)) { eventOv.exclude[id] = why; dropE++; }
const beforeE = events.events.length;
events.events = events.events.filter((e) => !(e.id in DROP_EVENT_IDS));

// ── 3) 施設を足す（[市区町村名, 行の名前の先頭, 載せる名前, 詳細]）。元のページに「グラウンド・ゴルフ」の記載があるもの
const F = (muni, prefix, name, detail = null) => ({ muni, prefix, name, detail });
const FACILITIES = [
  F('郡山市', '白岩運動広場', '白岩運動広場'), F('郡山市', '多田野運動広場', '多田野運動広場'), F('郡山市', '三穂田スポーツ広場', '三穂田スポーツ広場'),
  F('郡山市', '逢瀬スポーツ広場', '逢瀬スポーツ広場'), F('郡山市', '片平スポーツ広場', '片平スポーツ広場'), F('郡山市', '喜久田スポーツ広場', '喜久田スポーツ広場'),
  F('郡山市', '日和田スポーツ広場', '日和田スポーツ広場'), F('郡山市', '富久山スポーツ広場', '富久山スポーツ広場'), F('郡山市', '湖南スポーツ広場', '湖南スポーツ広場'),
  F('郡山市', '田村スポーツ広場', '田村スポーツ広場'),
  F('甲斐市', 'やはた公園', 'やはた公園'), F('甲斐市', '鳥ヶ池芝生公園', '鳥ヶ池芝生公園'), F('甲斐市', '中下条公園', '中下条公園'),
  F('都城市', '中郷市民広場', '中郷市民広場'), F('田村市', '施設案内', '田村市運動公園'),
  F('町田市', '芹ヶ谷公園', '芹ヶ谷公園', { address: '東京都町田市原町田5-16' }),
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
for (const f of FACILITIES) {
  const r = find(f.muni, f.prefix), code = r['自治体コード'], url = r['URL'];
  if (!/^https:\/\//.test(url)) { console.log('http なので載せない:', f.muni, f.name); continue; }
  if (haveUrlName.has(`${url}|${f.name}`) || similar(code, f.name)) { dupF++; console.log('すでにある（施設）:', f.muni, f.name); continue; }
  places.places.push({ kind: 'facility', name: f.name, prefecture: pref(code), municipality: f.muni, municipality_code: code, source_url: url, surveyed_at: NOW, flags: [] });
  haveUrlName.add(`${url}|${f.name}`); addName(code, f.name); addF++;
  if (f.detail && !haveDetail.has(`${code}|${norm(f.name).replace(/\s+/g, '')}`)) { details.details.push({ municipality_code: code, municipality: f.muni, prefecture: pref(code), name: f.name, address: f.detail.address ?? null, phone: f.detail.phone ?? null, phone_is_contact: false, source_kind: 'municipal', source_url: url, fetched_at: NOW }); addD++; }
}
places.places.sort((a, b) => a.municipality_code.localeCompare(b.municipality_code) || (a.name ?? '￿').localeCompare(b.name ?? '￿'));

// ── 4) イベントを足す（元のページに書かれた日付・会場・参加費・問い合わせ先）
const EVENTS = [
  { muni: '富津市', prefix: '第39回富津市新春グラウンド・ゴルフ大会', name: '第39回富津市新春グラウンド・ゴルフ大会', start: '2027-01-10', venue: '市民ふれあい公園 多目的広場', organizer: null, target: '一般の部・小学生の部（4年生以上）', fee: '一般・高校生700円、小中学生は無料', contact_dept: '生涯学習課スポーツ振興係', contact_phone: '0439-80-1344' },
  { muni: '湯梨浜町', prefix: '第39回グラウンド・ゴルフ発祥地大会', name: '第39回グラウンド・ゴルフ発祥地大会', start: '2027-06-12', end: '2027-06-13', venue: 'グラウンドゴルフのふる里公園「潮風の丘とまり」', organizer: null, target: '定員672人（4人×168チーム。応募が多いときは抽選）', fee: '1人3,000円', deadline: '2027-02-12', contact_dept: null, contact_phone: null },
  { muni: '鹿屋市', prefix: '南日本新聞社杯グラウンド・ゴルフ鹿屋大会', name: '南日本新聞社杯グラウンド・ゴルフ鹿屋大会', start: '2026-11-24', venue: 'かのやグラウンド・ゴルフ場', organizer: null, target: null, fee: null, contact_dept: 'スポーツ振興課スポーツ振興係', contact_phone: '0994-31-1139', finished_note: true },
  { muni: '名古屋市', prefix: '第35回瑞穂区グラウンド・ゴルフ大会', name: '第35回瑞穂区グラウンド・ゴルフ大会', start: '2026-05-12', venue: 'パロマ瑞穂北陸上競技場', organizer: null, target: null, fee: null, contact_dept: null, contact_phone: null, finished_note: true },
];
const haveId = new Set(events.events.map((e) => e.id));
const haveKey = new Set(events.events.map((e) => `${e.municipality_code}|${coreKey(e.name)}|${e.start ?? ''}`));
const haveDay = new Set(events.events.map((e) => `${e.municipality_code}|${e.start ?? ''}`));
let addE = 0, dupE = 0;
for (const e of EVENTS) {
  const r = find(e.muni, e.prefix, /イベントの詳細/), code = r['自治体コード'], url = r['URL'];
  const id = `M-${hash8(`${url}|${coreKey(e.name)}|${e.start}`)}`;
  if (haveId.has(id) || haveKey.has(`${code}|${coreKey(e.name)}|${e.start}`) || haveDay.has(`${code}|${e.start}`)) { dupE++; console.log('すでにある（イベント）:', e.muni, e.name, e.start); continue; }
  const end = e.end ?? e.start;
  events.events.push({ id, prefecture: pref(code), municipality_code: code, municipality: e.muni, name: e.name, kind: 'gg', start: e.start, end, date_kind: (Date.parse(end) - Date.parse(e.start)) / 86400e3 > 10 ? 'range' : 'exact', venue: e.venue, organizer: e.organizer, target: e.target, fee: e.fee, deadline: e.deadline ?? null, contact_dept: e.contact_dept, contact_phone: e.contact_phone, cancelled: false, postponed: false, finished_note: Boolean(e.finished_note), source_url: url, extracted_at: NOW });
  haveKey.add(`${code}|${coreKey(e.name)}|${e.start}`); haveDay.add(`${code}|${e.start}`); addE++;
}
events.source_extracted_to = NOW;
const w = (p, o) => writeFileSync(join(root, p), JSON.stringify(o, null, 2) + '\n');
w('data/places/places.json', places); w('data/places/details.json', details); w('data/events/municipal.json', events);
w('data/places/overrides.json', placeOv); w('data/events/municipal-overrides.json', eventOv);
console.log({ URL差し替え: moved, 載せなくしたイベント: dropE, イベント数: `${beforeE}→${events.events.length}`, 施設追加: addF, 施設重複: dupF, 住所追加: addD, イベント追加: addE, イベント重複: dupE });
