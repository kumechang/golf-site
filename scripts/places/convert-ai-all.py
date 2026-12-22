#!/usr/bin/env python3
"""AIの「all」CSV（種類=施設／イベント／団体が1つの表）を、施設・イベントの型つきCSVに直す。
使い方: python3 -I scripts/places/convert-ai-all.py <all.csv> <出力の接頭辞> <以前のall.csv>...
以前のall.csvに同じ（種類・自治体コード・名称）がある行は、除く（前に検討済み）。
日付は「日付」の文章から取る。年が無い日付は、曜日が合う年が1つに決まるときだけ使う。"""
import csv, re, sys, unicodedata, datetime

URLCOL = '資料のURL(PDFまたはHTMLページ)'
WD = '月火水木金土日'

def load(p):
    return list(csv.DictReader(open(p, encoding='utf-8-sig')))

def nk(s):
    return unicodedata.normalize('NFKC', s or '')

def mk(y, m, d):
    try:
        return datetime.date(y, m, d)
    except ValueError:
        return None

def year_of(g_reiwa, g_west):
    if g_west:
        return int(g_west)
    return 2018 + (1 if g_reiwa == '元' else int(g_reiwa))

FULL = re.compile(r'(?:令和\s*(元|\d+)\s*年(?:\s*[（(]\s*20\d\d\s*年\s*[)）])?|(20\d\d)\s*(?:年|\.|/|-))(?:\s*[（(]\s*令和\s*\d+\s*年\s*[)）])?\s*(\d{1,2})\s*(?:月|\.|/|-)\s*(\d{1,2})\s*日?')
MD = re.compile(r'(\d{1,2})\s*月\s*(\d{1,2})\s*日')
WEEK = re.compile(r'[（(]\s*([月火水木金土日])(?:曜日?)?(?:・[^）)]*)?\s*[)）]|([月火水木金土日])曜日')

def parse_date(text):
    t = nk(text)
    t = re.split(r'予備|雨天|受付', t)[0]
    if re.search(r'毎週|毎月|第\s*\d|年間|各年度|定例', t):
        return None, None
    if re.search(r'日\s*(?:[（(][^）)]*[)）])?\s*[・、,]\s*(?:\d{1,2}\s*月)?\s*\d{1,2}\s*日', t):
        return None, None  # 複数の日が並ぶ
    m = FULL.search(t)
    if m:
        start = mk(year_of(m.group(1), m.group(2)), int(m.group(3)), int(m.group(4)))
        rest = t[m.end():]
    else:
        m = MD.search(t)
        if not m:
            return None, None
        rest = t[m.end():]
        w = WEEK.search(rest[:14])
        if not w:
            return None, None
        wd = w.group(1) or w.group(2)
        cands = [d for y in (2025, 2026, 2027) if (d := mk(y, int(m.group(1)), int(m.group(2))))
                 and WD[d.weekday()] == wd and datetime.date(2025, 12, 1) <= d <= datetime.date(2027, 12, 31)]
        if len(cands) != 1:
            return None, None
        start = cands[0]
    if not start:
        return None, None
    end = start
    r = re.match(r'\s*(?:[（(][^）)]*[)）])?\s*(?:から|~|〜|-|―)\s*(.*)', rest)
    if r:
        tail = r.group(1)
        f = FULL.match(tail)
        if f:
            end = mk(year_of(f.group(1), f.group(2)), int(f.group(3)), int(f.group(4))) or start
        else:
            mm = MD.match(tail)
            if mm:
                end = mk(start.year, int(mm.group(1)), int(mm.group(2))) or start
    if end < start:
        end = start
    return start.isoformat(), end.isoformat()

PHONE = re.compile(r'(0\d{1,4})-(\d{1,4})-(\d{3,4})')

def split_contact(s):
    s = nk(s).strip()
    m = PHONE.search(s)
    phone = m.group(0) if m else ''
    if re.match(r'0[789]0-', phone):
        phone = ''
    name = PHONE.sub('', s)
    name = re.sub(r'[（(][^）)]*[)）]', '', name).strip(' /・、,')
    return name, phone

def field(naiyo, label):
    m = re.search(label + r'\s*[:：]\s*([^/]+)', naiyo)
    return m.group(1).strip() if m else ''

def main():
    src, prefix, prevs = sys.argv[1], sys.argv[2], sys.argv[3:]
    rows = load(src)
    seen = {(r['種類'], r['自治体コード'], r['名称']) for p in prevs for r in load(p)}
    fresh = [r for r in rows if (r['種類'], r['自治体コード'], r['名称']) not in seen]
    fac_h = ['municipality_code', 'municipality_name', 'facility_name', 'address', 'phone', 'inquiry_dept', 'inquiry_phone', 'usage_note', 'gg_evidence', 'pdf_url', 'confidence', 'note']
    ev_h = ['municipality_code', 'municipality_name', 'event_name', 'event_kind', 'date_text', 'date_start', 'date_end', 'fiscal_year', 'period', 'venue', 'organizer', 'target', 'fee', 'entry', 'deadline', 'contact_dept', 'contact_phone', 'evidence', 'pdf_url', 'confidence', 'note']
    fw = csv.DictWriter(open(prefix + '-facilities.csv', 'w', encoding='utf-8-sig', newline=''), fac_h)
    ew = csv.DictWriter(open(prefix + '-events.csv', 'w', encoding='utf-8-sig', newline=''), ev_h)
    fw.writeheader(); ew.writeheader()
    n = {'施設': 0, 'イベント': 0}
    for r in fresh:
        base = {'municipality_code': r['自治体コード'], 'municipality_name': r['自治体名'], 'pdf_url': r[URLCOL], 'confidence': r['信頼度'], 'note': r['備考']}
        name, phone = split_contact(r['連絡先'])
        if r['種類'] == '施設':
            dept = bool(re.search(r'課|係|室|事務局|教育委員会', name))
            fw.writerow({**base, 'facility_name': r['名称'], 'address': r['場所'], 'phone': '' if dept else phone,
                         'inquiry_dept': name if dept else '', 'inquiry_phone': phone if dept else '',
                         'usage_note': r['内容'], 'gg_evidence': r['名称'] + ' ' + r['根拠']})
            n['施設'] += 1
        elif r['種類'] == 'イベント':
            nai = r['内容']
            start, end = parse_date(r['日付'])
            ew.writerow({**base, 'event_name': r['名称'], 'event_kind': nai.split(' / ')[0].strip(), 'date_text': r['日付'],
                         'date_start': start or '', 'date_end': end or '', 'fiscal_year': '', 'period': '期間内' if start else '日付不明',
                         'venue': r['場所'], 'organizer': field(nai, '主催'), 'target': field(nai, '対象'), 'fee': field(nai, '(?:参加費|料金|費用)'),
                         'entry': '', 'deadline': field(nai, '(?:締切|締め切り|申込期限)'), 'contact_dept': name, 'contact_phone': phone, 'evidence': r['根拠']})
            n['イベント'] += 1
    print('新しい行', len(fresh), n)

if __name__ == '__main__':
    main()
