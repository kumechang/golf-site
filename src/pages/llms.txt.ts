import type { APIRoute } from 'astro';
import { getCollection } from 'astro:content';
import { categories } from '../data/categories';

// AI向けのサイト案内（llms.txt）。サイトの構成から自動で作る。文章は新しく書かず、
// 既存のカテゴリ説明と記事のタイトル・説明文を並べるだけ。記事を足せば自動で増える。
export const GET: APIRoute = async ({ site }) => {
  const abs = (path: string) => new URL(path, site).toString();
  const articles = await getCollection('articles');
  const lines: string[] = [
    '# グラウンドゴルフ入門ナビ',
    '',
    '> グラウンドゴルフ（グランドゴルフ）をこれから始める方、ご家族の道具選びを手伝いたい方へ。ルール・始め方・道具選びをやさしく解説する入門情報サイトです。',
    '',
    '個人が運営しています。運営者情報と情報の集め方は次のページにあります。',
    '',
    `- [サイトについて／運営者情報](${abs('/about/')})`,
    '',
  ];
  for (const cat of categories) {
    lines.push(`## ${cat.name}`, '', cat.metaDescription, '', `- [${cat.metaTitle}](${abs(`/${cat.slug}/`)})`);
    const inCat = articles.filter((a) => a.data.category === cat.slug).sort((a, b) => a.data.order - b.data.order);
    for (const a of inCat) lines.push(`- [${a.data.title}](${abs(`/${cat.slug}/${a.id}/`)}): ${a.data.description}`);
    lines.push('');
  }
  lines.push(
    '## 大会の予定',
    '',
    `- [グラウンドゴルフの大会予定表｜県ごとに探す](${abs('/community/events/')}): 各自治体などの元ページへのリンクつき。都道府県ごとのページがあります。`,
    ''
  );
  return new Response(lines.join('\n'), { headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
};
