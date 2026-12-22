// 使い方: node scripts/places/phone-desks.mjs
// 「問い合わせ先」の電話番号（担当の窓口の番号）について、元のHTMLページに書かれた窓口の名前（◯◯課・事務局・協会など）を読み取り、
// data/places/phone-desks.json（キーは「元ページのURL|電話番号」）に書く。画面の電話ボタンに「どこにかけるか」を出すのに使う。
// 名前が番号の近くに書かれていないもの、PDF、開けないページは書かない（推測しない）。個人の名前は取らない。
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const rd = (p) => JSON.parse(readFileSync(join(root, p), 'utf8'));
const out = join(root, 'data/places/phone-desks.json');
const details = rd('data/places/details.json').details.filter((d) => d.phone && /^https:\/\//.test(d.source_url) && !/\.pdf($|\?)/i.test(d.source_url));
const count = new Map();
for (const d of details) count.set(`${d.municipality_code}|${d.phone}`, (count.get(`${d.municipality_code}|${d.phone}`) ?? 0) + 1);
// 窓口の番号と分かっているものと、同じ市区町村で2件以上が同じ番号のもの
const targets = details.filter((d) => d.phone_is_contact || count.get(`${d.municipality_code}|${d.phone}`) >= 2);
const byUrl = new Map();
for (const d of targets) byUrl.set(d.source_url, [...(byUrl.get(d.source_url) ?? []), d.phone]);

const NAME = /[一-龠々ァ-ヶーA-Za-z&・×]{1,18}?(?:課|係|事務局|協会|公社|事業団|財団|管理事務所|支所|教育委員会)/g;
const BAD = /問|合|ページ|電話|番号|所在|住所|申込|申し込|利用|担当者|会議|お知らせ|詳し|ください|グラウンド・?ゴルフ協会|ゴルフ協会/;
export function deskName(before) {
  const all = [...before.matchAll(NAME)].map((m) => m[0]);
  const pick = [...all].reverse().find((n) => n.endsWith('課')) ?? all.at(-1);
  if (!pick) return null;
  let n = pick.replace(/^(?:このページに関する|お問い合わせ先?|お問合せ先?|問い合わせ先?|問合せ先?|担当課?|電話|TEL)+/i, '');
  n = n.replace(/^.*(?:部|局(?!ス)|庁舎)(?=.{2,}(?:課|係|事務局)$)/, '').replace(/^.*(?:市役所|町役場|村役場|区役所)/, '');
  n = n.replace(/^[町村](?=社会|教育|生涯)/, '').replace(/^[・×先]+/, '').replace(/^.*・{2,}/, '').replace(/^(?:公益|一般)?(?:財団|社団)?法人/, '');
  // 途中で切れたもの（「スポー ツ振興課」など）や、部署の名前ではないものは使わない
  if (n.length < 3 || n.length > 16 || BAD.test(n) || /^[ツーァィゥェォッャュョ会]/.test(n) || /関係$|^(?:振興|推進|整備|管理)課$/.test(n)) return null;
  return n;
}
const UA = 'GroundGolfNaviBot/1.0 (+https://ground-golf-navi.com/about/)';
const decode = (buf, type) => {
  const head = new TextDecoder('latin1').decode(buf.slice(0, 4000));
  const cs = (type?.match(/charset=([\w-]+)/i)?.[1] ?? head.match(/charset=["']?([\w-]+)/i)?.[1] ?? 'utf-8').toLowerCase();
  try { return new TextDecoder(/shift_?jis|sjis|windows-31j|cp932/.test(cs) ? 'shift_jis' : cs).decode(buf); } catch { return new TextDecoder().decode(buf); }
};
const textOf = (h) => h.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/&nbsp;|&#160;/g, ' ').normalize('NFKC').replace(/[‐‑–—―−]/g, '-').replace(/\s+/g, ' ');

const desks = existsSync(out) ? rd('data/places/phone-desks.json').desks : {};
const byHost = new Map();
for (const u of byUrl.keys()) if (byUrl.get(u).some((p) => !(`${u}|${p}` in desks))) byHost.set(new URL(u).hostname, [...(byHost.get(new URL(u).hostname) ?? []), u]);
const queue = [...byHost.values()];
console.error(`取得するURL ${queue.reduce((s, q) => s + q.length, 0)}件 / ホスト ${queue.length}`);
await Promise.all(Array.from({ length: 12 }, async () => {
  for (let list; (list = queue.shift());) {
    for (const u of list) {
      try {
        const res = await fetch(u, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(20000) });
        if (res.ok) {
          const t = textOf(decode(new Uint8Array(await res.arrayBuffer()), res.headers.get('content-type')));
          for (const phone of new Set(byUrl.get(u))) {
            const i = t.indexOf(phone);
            const n = i < 0 ? null : deskName(t.slice(Math.max(0, i - 110), i));
            if (n) desks[`${u}|${phone}`] = n;
          }
        }
      } catch { /* 開けないページは書かない */ }
      await new Promise((r) => setTimeout(r, 2000));
    }
  }
}));
writeFileSync(out, JSON.stringify({ checked_at: new Date().toISOString().slice(0, 10), desks: Object.fromEntries(Object.entries(desks).sort()) }, null, 2) + '\n');
console.log({ 対象の番号: targets.length, 名前が取れた: targets.filter((d) => desks[`${d.source_url}|${d.phone}`]).length });
