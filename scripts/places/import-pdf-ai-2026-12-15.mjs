// 使い方: node scripts/places/import-pdf-ai-2026-12-15.mjs [--report=<除いた行の理由を書き出すJSON>]
// 2026-12-15に受け取った「AIが自治体の資料（PDFと、HTMLの案内ページ）を読んで取り出したCSV」の取り込み。
//   data/places/pdf-ai/2026-12-15-facilities.csv（施設）／2026-12-15-events.csv（イベント）。団体は import-groups.mjs（2026-12-15-all.csv）。
// 前回までと違い、行を1つずつ選ぶのではなく、次の基準で機械的に選ぶ。基準に合わない行は理由つきで除き、--report で全件を書き出す。何度実行しても同じ結果になる。
//  施設: 元の資料が https／信頼度が low でない／グラウンド・ゴルフの記載（根拠の欄）がある／名前が載せられる形（places.ts の検査に通る）／同じ市区町村にすでに似た名前が無い。
//        住所は、番地や地内の記載があるものだけ。電話は、施設の番号か、窓口の課の番号（窓口の番号には印を付ける）。
//  イベント: 元の資料が https／信頼度が low でない／日付が確定している（日付不明を除く）／開催が1年以内かこれから／曜日の記載があれば日付と合う／
//        会場が書かれている／名前にグラウンド・ゴルフが入る（複数競技の催し・その他は除く）。年のない日付は、AIが補った年が年度と合うものだけ。
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseCsv } from './lib.mjs';
import { coreKey, hash8, tidyEventName, tidyVenue, tidyOrganizer, tidyTarget, tidyFee, tidyContact, parseDeadline } from '../events/municipal-lib.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const NOW = process.env.IMPORT_NOW ?? '2026-12-15T00:00:00Z';
const TODAY = NOW.slice(0, 10);
const reportPath = process.argv.find((a) => a.startsWith('--report='))?.slice(9);
const rd = (p) => JSON.parse(readFileSync(join(root, p), 'utf8'));
const csv = (p) => parseCsv(readFileSync(join(root, p), 'utf8'));
const norm = (s) => s.normalize('NFKC');
const places = rd('data/places/places.json'), details = rd('data/places/details.json'), events = rd('data/events/municipal.json');
const placeOv = rd('data/places/overrides.json'), eventOv = rd('data/events/municipal-overrides.json');
const prefOf = new Map(places.places.map((p) => [p.municipality_code.slice(0, 2), p.prefecture]));
const pref = (code) => prefOf.get(code.slice(0, 2));
const report = [];
const skip = (kind, reason, r, name) => report.push({ kind, reason, municipality: r.municipality_name, name, url: r.pdf_url });
const GG = /グラウンド[・･]?ゴルフ|グランド[・･]?ゴルフ|グラウンドゴルフ|ＧＧ|GG/;
const ymdPlus = (iso, days) => new Date(Date.parse(iso + 'T00:00:00Z') + days * 86400e3).toISOString().slice(0, 10);
const MIN_START = ymdPlus(TODAY, -365);
const excludedUrls = new Set((placeOv.overrides ?? []).filter((o) => o.exclude).map((o) => o.source_url));
// 名前や一覧への降格の指定（overrides）が付いた元ページは、そのURLの全部の施設に効くので、足さない
const renamedUrls = new Set((placeOv.overrides ?? []).filter((o) => o.name || o.as_listing).map((o) => o.source_url));

// ── 施設 ──────────────────────────────────────────────
const muniOf = new Map(places.places.map((p) => [p.municipality_code, p.municipality]));
const facRows = csv('data/places/pdf-ai/2026-12-15-facilities.csv');
for (const r of facRows) muniOf.set(r.municipality_code, r.municipality_name);
const simp = (s, code) => { let t = norm(s).replace(/[\s・･\-()]/g, '').replace(/グランド/g, 'グラウンド').replace(/グラウンドゴルフ場|グラウンドゴルフ/g, 'GG'); const m = muniOf.get(code); if (m) t = t.split(m).join('').split(m.replace(/[市区町村]$/, '')).join(''); return t; };
const existingNames = new Map();
const addName = (code, n) => existingNames.set(code, [...(existingNames.get(code) ?? []), simp(n, code)]);
for (const p of places.places) if (p.kind === 'facility') addName(p.municipality_code, p.name);
for (const d of details.details) addName(d.municipality_code, d.name);
const similar = (code, name) => { const parts = [name, ...(norm(name).match(/[（(]([^（）()]+)[)）]/g) ?? []).map((x) => x.slice(1, -1))].map((x) => simp(x, code)); return (existingNames.get(code) ?? []).some((b) => parts.some((a) => a.length >= 3 && b.length >= 3 && (a === b || a.includes(b) || b.includes(a)))); };
const NAME_LINT = [
  /[\p{Extended_Pictographic}]/u, /\d{4}[-/年]\d{1,2}|令和\d|平成\d/, /別ウ[ィイ]ンドウ|PDF|ページへ|詳細ページ|はこちら/,
  /できます|ください|申請|申込|お知らせ|ルール|マナー|について/, /[（(][^）)]*(課|係|室)[）)]/, /令和|年度|学級|周年|動画|Q&A|ナイター|無料|有料|開放|\.\.|_$|[(（][^)）]*$/,
];
const BAD_NAME = /駐車場|臨時|仮設|会議室|受付|事務所|一覧|スケジュール|予約|料金|使用料|減免|条例|規則|ゴルブ|\sG$/;
const PHONE = /(0\d{1,4})[-(（]?(\d{1,4})[-)）]?(\d{3,4})/;
const phoneOf = (s) => { const m = norm(s ?? '').match(PHONE); return m ? `${m[1]}-${m[2]}-${m[3]}` : null; };
const haveUrlName = new Set(places.places.map((p) => `${p.source_url}|${p.name}`));
const haveName = new Set(places.places.filter((p) => p.kind === 'facility').map((p) => `${p.municipality_code}|${p.name}`));
const haveDetail = new Set(details.details.map((d) => `${d.municipality_code}|${norm(d.name).replace(/\s+/g, '')}`));
let addF = 0, dupF = 0, addD = 0, skipF = 0;
for (const r of facRows) {
  const code = r.municipality_code, muni = r.municipality_name, url = r.pdf_url;
  if (!pref(code)) { skip('施設', '都道府県が分からない', r, r.facility_name); skipF++; continue; }
  if (!/^https:\/\//.test(url)) { skip('施設', '資料が http', r, r.facility_name); skipF++; continue; }
  if (r.confidence === 'low') { skip('施設', '信頼度が低い', r, r.facility_name); skipF++; continue; }
  if (!GG.test(r.gg_evidence + ' ' + r.usage_note)) { skip('施設', 'グラウンド・ゴルフの記載が無い', r, r.facility_name); skipF++; continue; }
  let name = norm(r.facility_name).replace(/[（(]施設概要[)）]$/, '').replace(new RegExp('[（(][^（）()]*' + muni + '[^（）()]*[)）]$'), '').replace(new RegExp('^' + muni + '\\s+'), '').replace(/[（(](グラウンド[・]?ゴルフ場)[)）]$/, '$1').replace(/\s+/g, ' ').trim();
  if (!name || name.length > 40 || BAD_NAME.test(name) || NAME_LINT.some((re) => re.test(name))) { skip('施設', '名前が載せられない形: ' + name, r, name); skipF++; continue; }
  if (excludedUrls.has(url)) { skip('施設', '除外している資料', r, name); skipF++; continue; }
  if (renamedUrls.has(url)) { skip('施設', '名前の指定（overrides）がある資料', r, name); skipF++; continue; }
  if (haveUrlName.has(`${url}|${name}`) || haveName.has(`${code}|${name}`) || similar(code, name)) { dupF++; skip('施設', 'すでにある', r, name); continue; }
  places.places.push({ kind: 'facility', name, prefecture: pref(code), municipality: muni, municipality_code: code, source_url: url, surveyed_at: NOW, flags: [] });
  haveName.add(`${code}|${name}`); haveUrlName.add(`${url}|${name}`); addName(code, name); addF++;
  let address = norm(r.address ?? '').replace(/\s+/g, ' ').trim().replace(/[（(][^）)]*$/, '').trim();
  if (address && !/[0-9]|地内|地先|番地/.test(address)) address = '';
  if (address && !/[都道府県]/.test(address.slice(0, 5))) address = pref(code) + (/^[^\d]{1,5}[市区町村郡]/.test(address) || address.includes(muni) ? '' : muni) + address;
  if (address.length > 80 || /[@＠]|https?:/.test(address)) address = '';
  const own = phoneOf(r.phone), inq = phoneOf(r.inquiry_phone);
  const phone = own ?? inq, contact = !own && Boolean(inq);
  if ((address || phone) && !haveDetail.has(`${code}|${norm(name).replace(/\s+/g, '')}`)) {
    details.details.push({ municipality_code: code, municipality: muni, prefecture: pref(code), name, address: address || null, phone: phone ?? null, phone_is_contact: contact, source_kind: 'municipal', source_url: url, fetched_at: NOW }); addD++;
  }
}
places.places.sort((a, b) => a.municipality_code.localeCompare(b.municipality_code) || (a.name ?? '￿').localeCompare(b.name ?? '￿'));

// ── イベント ─────────────────────────────────────────
const KIND_OK = new Set(['大会', '教室', '体験会', '交流会']);
const weekdayOk = (text, iso) => { const m = norm(text).match(/[（(]([月火水木金土日])[)）]?|([月火水木金土日])曜/); const w = m?.[1] ?? m?.[2]; if (!w) return true; return '日月火水木金土'[new Date(iso + 'T00:00:00Z').getUTCDay()] === w; };
const haveId = new Set(events.events.map((e) => e.id));
const haveKey = new Set(events.events.map((e) => `${e.municipality_code}|${coreKey(e.name)}|${e.start ?? ''}`));
const haveDay = new Set(events.events.filter((e) => e.venue).map((e) => `${e.municipality_code}|${e.start ?? ''}|${coreKey(e.venue)}`));
let addE = 0, dupE = 0, skipE = 0;
for (const r of csv('data/places/pdf-ai/2026-12-15-events.csv')) {
  const code = r.municipality_code, muni = r.municipality_name, url = r.pdf_url;
  const no = (reason) => { skip('イベント', reason, r, r.event_name); skipE++; };
  if (!pref(code)) { no('都道府県が分からない'); continue; }
  if (!/^https:\/\//.test(url)) { no('資料が http'); continue; }
  if (r.confidence === 'low') { no('信頼度が低い'); continue; }
  if (!KIND_OK.has(r.event_kind) && !GG.test(r.event_name)) { no('種類が ' + r.event_kind + ' で、名前にグラウンド・ゴルフが無い'); continue; }
  if (!GG.test(r.event_name)) { no('名前にグラウンド・ゴルフが無い'); continue; }
  if (r.period === '日付不明' || !/^\d{4}-\d{2}-\d{2}$/.test(r.date_start)) { no('日付が確定していない'); continue; }
  const start = r.date_start, end = /^\d{4}-\d{2}-\d{2}$/.test(r.date_end) && r.date_end >= start ? r.date_end : start;
  if (end < MIN_START) { no('開催が1年以上前'); continue; }
  if (Date.parse(end) - Date.parse(start) > 62 * 86400e3) { no('期間が長すぎる'); continue; }
  if (!weekdayOk(r.date_text, start)) { no('曜日が合わない: ' + r.date_text); continue; }
  const yr = Number(start.slice(0, 4)), mo = Number(start.slice(5, 7)), fy = Number(r.fiscal_year);
  if (fy && !(yr === fy || (mo <= 3 && yr === fy + 1))) { no(`年が年度と合わない: ${start} / ${r.fiscal_year}年度`); continue; }
  if (excludedUrls.has(url)) { no('除外している資料'); continue; }
  const venue = tidyVenue(r.venue);
  if (!venue) { no('会場が書かれていない'); continue; }
  if (/各会場|[市町村]内各/.test(venue)) { no('会場が特定できない: ' + venue); continue; }
  const vm = venue.match(/^(?:[^\s]{2,4}[都道府県])?([^\s\d]{1,6}[市区町村])/);
  if (vm && !muni.includes(vm[1].replace(/[市区町村]$/, '')) && !vm[1].includes(muni.replace(/[市区町村]$/, ''))) { no('会場が別の市区町村: ' + venue); continue; }
  if (/コーナー|実施報告|報告\)|報告）/.test(r.event_name)) { no('複数の催しの一部、または報告の名前: ' + r.event_name); continue; }
  const t = tidyEventName(r.event_name);
  const name = (t.name || r.event_name).replace(/[（(]/g, '（').replace(/[)）]/g, '）').replace(new RegExp('（' + muni + '）', 'g'), '').trim();
  if (!name || name.length > 60) { no('名前が長すぎる'); continue; }
  const id = `M-${hash8(`${url}|${coreKey(name)}|${start}`)}`;
  if (id in eventOv.exclude) { no('除外している（overrides）'); continue; }
  if (haveId.has(id) || haveKey.has(`${code}|${coreKey(name)}|${start}`) || haveDay.has(`${code}|${start}|${coreKey(venue)}`)) { dupE++; skip('イベント', 'すでにある', r, name); continue; }
  const contact = tidyContact(r.contact_dept, r.contact_phone);
  const cancelled = t.cancelled || /中止/.test(r.note + r.event_name);
  events.events.push({
    id, prefecture: pref(code), municipality_code: code, municipality: muni, name, kind: 'gg', start, end, date_kind: (Date.parse(end) - Date.parse(start)) / 86400e3 > 10 ? 'range' : 'exact',
    venue, organizer: tidyOrganizer(r.organizer) || null, target: tidyTarget(r.target) || null, fee: tidyFee(r.fee) || null, deadline: parseDeadline(r.deadline, start),
    contact_dept: contact.dept, contact_phone: contact.phone, cancelled, postponed: t.postponed, finished_note: end < TODAY, source_url: url, extracted_at: NOW,
  });
  haveKey.add(`${code}|${coreKey(name)}|${start}`); haveDay.add(`${code}|${start}|${coreKey(venue)}`); addE++;
}
// ── 取り込んだあとの確認（verify-sources.mjs --since=2026-12-15、元のHTMLページと照合）で外すもの
const DROP_EVENT_IDS = {
  'M-f7ee2c81': '府中市の集い（12/2）。すでに載せている個別ページの同じ催しと重なる（月が変わると消えるカレンダーのページ）',
  'M-dbdb1253': '府中市の集い（12/16）。同上',
  'M-3e3841be': '府中市の集い（12/23）。同上',
};
for (const [id, why] of Object.entries(DROP_EVENT_IDS)) if (!(id in eventOv.exclude)) eventOv.exclude[id] = why;
events.events = events.events.filter((e) => !(e.id in DROP_EVENT_IDS));
for (const d of details.details) if (d.municipality === '岩国市' && d.source_url === 'https://www.city.iwakuni.lg.jp/soshiki/19/2729.html' && ['0827-32-7411', '0827-75-2056'].includes(d.phone)) { d.phone = null; d.phone_is_contact = false; } // 元のページに番号が見当たらない
details.details = details.details.filter((d) => d.address || d.phone);
events.source_extracted_to = NOW;
const w = (p, o) => writeFileSync(join(root, p), JSON.stringify(o, null, 2) + '\n');
w('data/places/places.json', places); w('data/places/details.json', details); w('data/events/municipal.json', events); w('data/events/municipal-overrides.json', eventOv);
if (reportPath) writeFileSync(reportPath, JSON.stringify(report, null, 1));
const why = {};
for (const x of report) why[`${x.kind}: ${x.reason.replace(/[:：].*$/, '')}`] = (why[`${x.kind}: ${x.reason.replace(/[:：].*$/, '')}`] ?? 0) + 1;
console.log({ 施設追加: addF, 施設重複: dupF, 施設見送り: skipF, 住所電話追加: addD, イベント追加: addE, イベント重複: dupE, イベント見送り: skipE });
console.log(why);
