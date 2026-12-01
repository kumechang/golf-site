// 予定表のイベントを、検索エンジン向けの構造化データ（schema.org の Event）にする。
// 守ること（Google の構造化データのガイドラインと、当サイトの方針）:
//  ・画面に出ている内容だけを入れる（名前・日程・場所・主催・参加費）。画面に無いことは入れない。作り上げない。
//  ・これから開かれる（終了日が今日以降の）、中止・延期でないイベントだけ。会場の名前が分からないもの、期間が長いもの（11日以上）は入れない。
//  ・申込や参加の可否は、元のページで確認する、という扱い（offers は、参加費が「無料」または「◯円」の1つの金額に読み取れるときだけ）。
export interface EventLdInput {
  name: string;
  start: string | null;
  end: string | null;
  venue: string | null;
  municipality: string | null;
  prefecture: string;
  organizer: string | null;
  fee: string | null;
  cancelled?: boolean;
  postponed?: boolean;
  /** このイベントが載っているページ（当サイトのページ）の絶対URL（#アンカー付き） */
  pageUrl: string;
  /** 元の情報が載っていたページ */
  sourceUrl: string;
}

const MAX_DAYS = 10;

function offerOf(fee: string | null, url: string) {
  if (!fee) return undefined;
  const t = fee.normalize('NFKC').replace(/\s+/g, '');
  if (/^(参加)?無料$/.test(t) || /^(1人)?無料$/.test(t)) return { '@type': 'Offer', price: 0, priceCurrency: 'JPY', url };
  const m = t.match(/^(?:1人|一人|参加費)?([\d,]+)円$/);
  if (m) return { '@type': 'Offer', price: Number(m[1].replace(/,/g, '')), priceCurrency: 'JPY', url };
  return undefined;
}

export function eventLd(e: EventLdInput, today: string) {
  if (!e.start || !e.venue || e.cancelled || e.postponed) return null;
  const end = e.end ?? e.start;
  if (end < today) return null;
  if ((Date.parse(end) - Date.parse(e.start)) / 86400e3 > MAX_DAYS) return null;
  const offers = offerOf(e.fee, e.pageUrl);
  return {
    '@context': 'https://schema.org',
    '@type': 'Event',
    name: e.name,
    startDate: e.start,
    ...(end !== e.start ? { endDate: end } : {}),
    eventStatus: 'https://schema.org/EventScheduled',
    eventAttendanceMode: 'https://schema.org/OfflineEventAttendanceMode',
    location: {
      '@type': 'Place',
      name: e.venue,
      address: { '@type': 'PostalAddress', addressCountry: 'JP', addressRegion: e.prefecture, ...(e.municipality ? { addressLocality: e.municipality } : {}) },
    },
    ...(e.organizer ? { organizer: { '@type': 'Organization', name: e.organizer } } : {}),
    ...(offers ? { offers } : {}),
    url: e.pageUrl,
    sameAs: e.sourceUrl,
  };
}
