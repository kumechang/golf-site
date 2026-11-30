// 使い方: node scripts/places/check-diff-gone.mjs <差分CSV> [--out=結果JSON] [--delay=2000]
// 運営者の調査の「差分CSV」（区分=新しい／無くなった）のうち、「無くなった」URLで、いま掲載しているもの
// （data/places/places.json・details.json・data/events/municipal.json）と重なるものを、実際に開いて確かめる。
// 「無くなった」は、取得側で見つからなくなっただけのこともある（ボット対策、ページの作り替え）ので、開いてから決める:
//   404/410 → 載せなくする候補  ／  200 で「グラウンド・ゴルフ」の記載が無い → 載せなくする候補  ／  200 で記載あり・202（ボット対策で空）→ 残す
// 同じホストには間隔をあけて1件ずつ。TLS検証は外さず、User-Agent は名乗る。結果は人が見て決める（自動では消さない）。
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseCsv } from './lib.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const args = process.argv.slice(2);
const flag = (k, d) => args.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const csvPath = args.find((a) => !a.startsWith('--'));
if (!csvPath) { console.error('使い方: node scripts/places/check-diff-gone.mjs <差分CSV>'); process.exit(1); }
const out = flag('out', null), delay = Number(flag('delay', 2000));
const rd = (p) => JSON.parse(readFileSync(join(root, p), 'utf8'));
const gone = parseCsv(readFileSync(csvPath, 'utf8')).filter((r) => r['区分'] === '無くなった');
const pub = new Map();
const add = (u, what) => pub.set(u, [...(pub.get(u) ?? []), what]);
for (const p of rd('data/places/places.json').places) add(p.source_url, `place:${p.kind}:${p.name ?? ''}:${p.municipality}`);
for (const d of rd('data/places/details.json').details) add(d.source_url, `detail:${d.name}:${d.municipality}`);
for (const e of rd('data/events/municipal.json').events) add(e.source_url, `event:${e.id}:${e.name}:${e.start ?? ''}`);
const urls = [...new Set(gone.map((r) => r['URL']).filter((u) => pub.has(u)))];
console.error(`「無くなった」${gone.length}行のうち、掲載中のURLと重なるのは ${urls.length}件`);
const byHost = new Map();
for (const u of urls) { const h = new URL(u).hostname; byHost.set(h, [...(byHost.get(h) ?? []), u]); }
const UA = 'GroundGolfNaviBot/1.0 (+https://ground-golf-navi.com/about/)';
const dec = async (res) => { const buf = new Uint8Array(await res.arrayBuffer()); const head = new TextDecoder('latin1').decode(buf.slice(0, 4000)); const cs = (res.headers.get('content-type')?.match(/charset=([\w-]+)/i)?.[1] ?? head.match(/<meta[^>]+charset=["']?([\w-]+)/i)?.[1] ?? 'utf-8').toLowerCase(); try { return new TextDecoder(/shift_?jis|sjis|windows-31j|cp932/.test(cs) ? 'shift_jis' : cs).decode(buf); } catch { return new TextDecoder().decode(buf); } };
const GG = /グラウンド.{0,3}ゴルフ|グランド.{0,3}ゴルフ|ＧＧ/;
const res = {};
await Promise.all([...byHost.values()].map(async (list) => {
  for (const u of list) {
    try {
      const r = await fetch(u, { redirect: 'follow', signal: AbortSignal.timeout(30000), headers: { 'user-agent': UA } });
      const ct = r.headers.get('content-type') ?? '';
      const t = /text|html/.test(ct) ? (await dec(r)).replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ').replace(/<[^>]+>/g, ' ').normalize('NFKC') : (r.body?.cancel().catch(() => {}), '');
      res[u] = { status: r.status, hasGG: GG.test(t), len: t.length, pdf: /pdf/i.test(ct) };
    } catch (e) { res[u] = { status: 0, note: String(e.cause?.code ?? e.message).slice(0, 40) }; }
    await new Promise((r) => setTimeout(r, delay));
  }
}));
const verdict = (r) => (r.status === 404 || r.status === 410 ? '外す候補（404）' : r.status === 200 && r.len > 300 && !r.hasGG && !r.pdf ? '外す候補（記載なし）' : r.status === 200 || r.status === 202 ? '残す' : '再確認（' + (r.status || r.note) + '）');
const list = urls.map((u) => ({ url: u, ...res[u], verdict: verdict(res[u]), published: pub.get(u) }));
if (out) writeFileSync(out, JSON.stringify(list, null, 2) + '\n');
const tally = {};
for (const x of list) tally[x.verdict] = (tally[x.verdict] ?? 0) + 1;
console.log(tally);
for (const x of list.filter((x) => x.verdict !== '残す')) console.log(x.verdict, x.url.replace('https://', '').slice(0, 80), '\n    ', x.published.slice(0, 3).join(' | '));
