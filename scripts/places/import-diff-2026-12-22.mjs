// 使い方: node scripts/places/import-diff-2026-12-22.mjs
// 2026-12-22に受け取った差分CSV（data/places/pdf-ai/2026-12-22-diff*.csv）の反映。何度実行しても同じ結果になる。
//  ・「無くなった」210行: 掲載中のURLと重なる22件を開いて確認（check-diff-gone.mjs）。404の7件を載せなくする
//  ・「新しい」157行: HTMLのページを元のページで確かめて、下の表のものだけを足した。すでに載せているもの、PDF、http、
//    一覧や月替わりのカレンダー、結果の報告、日付や会場が確定できないもの、利用を遠慮するよう書かれた公園は足さない
//  ・自治体の差分・届かないサイトの一覧: 調査の失敗（robots.txtで不許可、サーバーが応答しない等）なので、掲載は変えない
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { coreKey, hash8 } from '../events/municipal-lib.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const NOW = '2026-12-22T00:00:00Z';
const rd = (p) => JSON.parse(readFileSync(join(root, p), 'utf8'));
const w = (p, o) => writeFileSync(join(root, p), JSON.stringify(o, null, 2) + '\n');
const places = rd('data/places/places.json'), details = rd('data/places/details.json'), events = rd('data/events/municipal.json'), groups = rd('data/places/groups.json');
const placeOv = rd('data/places/overrides.json'), eventOv = rd('data/events/municipal-overrides.json');

// 1) 元のページが404（2026-12-22に確認）
const DROP_PLACE_URLS = [
  'https://www.city.abiko.chiba.jp/event/taiikukan_sport/sports_riyo/tamokuteki0225.files/shiyouichiran08.pdf',
  'https://www.city.okayama.jp/shisei/cmsfiles/contents/0000046/46493/1-3keikakuzenntai.pdf',
  'https://www.city.fukuyama.hiroshima.jp/site/sports/408865.html',
];
const have = new Set(placeOv.overrides.map((o) => o.source_url));
const realPlaceUrls = new Set(places.places.map((p) => p.source_url));
for (const url of DROP_PLACE_URLS) if (realPlaceUrls.has(url) && !have.has(url)) placeOv.overrides.push({ source_url: url, exclude: true });
const DROP_EVENT_IDS = {
  'M-7b2dd5b2': '葉山町のグラウンドゴルフフレンド葉山（12/5）。元のPDFが削除された（404、2026-12-22に確認）',
  'M-548aab3b': '一関市の大会（10/25）。元のページが削除された（404、2026-12-22に確認）',
  'M-b8fdbe77': '八千代市の阿蘇公民館の講座。元のページが削除された（404、2026-12-22に確認）',
  'M-c61e3a53': '大淀町民スポーツフェスティバル（11/29）。元のページが削除された（404、2026-12-22に確認）',
};
for (const [id, why] of Object.entries(DROP_EVENT_IDS)) if (!(id in eventOv.exclude)) eventOv.exclude[id] = why;
events.events = events.events.filter((e) => !(e.id in DROP_EVENT_IDS));

// 2) 施設
const addPlace = (code, pref, muni, name, url, detail) => {
  if (places.places.some((p) => p.municipality_code === code && p.name === name)) return;
  places.places.push({ kind: 'facility', name, prefecture: pref, municipality: muni, municipality_code: code, source_url: url, surveyed_at: NOW, flags: [] });
  if (detail) details.details.push({ municipality_code: code, municipality: muni, prefecture: pref, name, address: detail.address, phone: detail.phone, phone_is_contact: false, source_kind: 'municipal', source_url: url, fetched_at: NOW });
};
addPlace('11219', '埼玉県', '上尾市', '浅間台大公園運動広場', 'https://ageoparks.com/asamadai/', null);
addPlace('46225', '鹿児島県', '姶良市', 'ビーラインフットボールセンター', 'https://ppp.seika-spc.co.jp/aira-undo/football/', { address: '鹿児島県姶良市平松2392', phone: '0995-66-4815' });
places.places.sort((a, b) => a.municipality_code.localeCompare(b.municipality_code) || (a.name ?? '￿').localeCompare(b.name ?? '￿'));

// 3) イベント（元のページに書かれた日付・会場・参加費・問い合わせ先。個人の氏名・携帯番号は載せない）
const ev = { code: '13116', url: 'https://www.city.toshima.lg.jp/136/sports/2610191003.html', name: '第106回区民グラウンド・ゴルフ新春大会', start: '2027-01-09' };
const id = `M-${hash8(`${ev.url}|${coreKey(ev.name)}|${ev.start}`)}`;
if (!events.events.some((e) => e.id === id) && !(id in eventOv.exclude)) {
  events.events.push({ id, prefecture: '東京都', municipality_code: ev.code, municipality: '豊島区', name: ev.name, kind: 'gg', start: ev.start, end: ev.start, date_kind: 'exact', venue: '総合体育場', organizer: null, target: '区内在住・在勤の方', fee: '800円', deadline: '2026-12-25', contact_dept: '生涯学習・スポーツ課スポーツ推進グループ', contact_phone: '03-4566-2764', cancelled: false, postponed: false, finished_note: false, source_url: ev.url, extracted_at: NOW });
}

// 4) 団体（市区町村の公式サイトの紹介ページ。個人の氏名・電話は載せない）
const addGroup = (code, pref, muni, name, kind, place, schedule, url, year) => {
  if (groups.groups.some((g) => g.municipality_code === code && g.name === name)) return;
  groups.groups.push({ id: `G-${code}-${String(groups.groups.length + 1).padStart(3, '0')}`, prefecture: pref, municipality: muni, municipality_code: code, name, kind, place, schedule, source_url: url, source_year: year, stale: Boolean(year), surveyed_at: NOW });
};
addGroup('11212', '埼玉県', '東松山市', '野本グラウンドゴルフ愛好会', '同好会', '野本コミュニティセンター（野本運動場）', '第1〜4土曜日 午前8時30分から正午', 'https://www.city.higashimatsuyama.lg.jp/site/circle/25953.html', null);
addGroup('12207', '千葉県', '松戸市', 'まつかぜ会', null, '六高台スポーツ広場', '火曜日午前・金曜日午後（平成30年の記載）', 'https://www.city.matsudo.chiba.jp/iryoutoshi/healthcare/kenko_ouendan/gokou.html', '平成30年');
groups.groups.sort((a, b) => a.municipality_code.localeCompare(b.municipality_code) || a.name.localeCompare(b.name, 'ja'));

w('data/places/places.json', places); w('data/places/details.json', details); w('data/events/municipal.json', events); w('data/places/groups.json', groups);
w('data/places/overrides.json', placeOv); w('data/events/municipal-overrides.json', eventOv);
console.log({ 除外する施設URL: DROP_PLACE_URLS.length, イベント数: events.events.length, 団体: groups.groups.length });
