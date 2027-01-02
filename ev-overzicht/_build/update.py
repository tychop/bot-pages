#!/usr/bin/env python3
"""Wekelijkse update van het EV-overzicht NL.

Haalt opnieuw op:
  1. EV Database NL overzicht (https://ev-database.org/nl/) -> lijst met uitvoeringen + status
  2. EV Database detailpagina's van bestelbare/verwachte uitvoeringen -> prijs, WLTP, piekvermogen, foto
  3. RDW Open Data: m9d7-ebf2 (gekentekende voertuigen, personenauto's vanaf 2023) en
     8ys7-d773 (brandstof; elektrisch) -> nominaal continu maximumvermogen
Daarna: build_data.py -> ../data.json, ev_data.json, ev_data.csv; foto's -> ../img/<id>.webp
Interieurfoto's komen uit interior_picks.json (galerijmap -> gecontroleerd framenummer) en worden
../img/<id>_int.webp. Ontbreekt een gecontroleerd interieur, dan blijft de foto weg.

Gebruik (vanuit deze map, ev-overzicht/_build):
  python3 update.py              # alles opnieuw ophalen en bouwen
  python3 update.py --no-fetch   # alleen opnieuw bouwen uit eerder opgehaalde bestanden
  python3 update.py --skip-rdw   # RDW niet opnieuw downloaden (gebruikt rdw/*.csv)

Nieuwe uitvoeringen die nog geen koppelregel in rdw_rules.py hebben, krijgen nominaal vermogen
'onbekend' en worden gemeld in update_report.txt (handmatig een regel toevoegen).
"""
import csv, html, json, os, pickle, re, subprocess, sys, time, datetime, urllib.request

BASE = os.path.dirname(os.path.abspath(__file__))
SITE = os.path.abspath(os.path.join(BASE, '..'))
os.chdir(BASE)
UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124 Safari/537.36'
csv.field_size_limit(10**9)

def get(url, dest, tries=4, binary=True):
    for t in range(tries):
        try:
            req = urllib.request.Request(url, headers={'User-Agent': UA})
            with urllib.request.urlopen(req, timeout=600) as r:
                data = r.read()
            if len(data) < 500:
                raise IOError('te klein antwoord')
            with open(dest, 'wb') as f:
                f.write(data)
            return True
        except Exception as e:
            print('  fout bij', url, e, '- poging', t + 1)
            time.sleep(5 * (t + 1))
    return False

def text(h):
    t = re.sub(r'<script.*?</script>', '', h, flags=re.S)
    t = re.sub(r'<style.*?</style>', '', t, flags=re.S)
    t = re.sub(r'<[^>]+>', '\n', t)
    t = html.unescape(t)
    return '\n'.join(l.strip() for l in t.split('\n') if l.strip())

def fetch_evdb():
    print('EV Database overzicht ophalen...')
    os.makedirs('raw/det', exist_ok=True)
    if not get('https://ev-database.org/nl/', 'raw/evdb_list.html'):
        sys.exit('EV Database overzicht niet op te halen')
    h = open('raw/evdb_list.html', encoding='utf-8', errors='ignore').read()
    parts = h.split('<div class="list-item" data-jplist-item>')[1:]
    rows = []
    for p in parts:
        m = re.search(r'href="(/nl/auto/(\d+)/[^"]+)"', p)
        if not m: continue
        mk = re.search(r'<span class="(\S+)">([^<]*)</span>\s*<span class="model">(.*?)</span><span class="hidden">', p, re.S)
        av = re.search(r'<div class="availability (\S+)"[^>]*>(.*?)</div>', p, re.S)
        pr = re.search(r'<span class="pricefilter hidden">(\d*)</span>', p)
        img = re.search(r'<img src="([^"]+)"', p)
        model = re.sub(r'<[^>]+>', '', mk.group(3)).strip() if mk else '?'
        rows.append(dict(id=m.group(2), url=m.group(1), brand=html.unescape(mk.group(2)) if mk else '?',
                         model=html.unescape(re.sub(r'\s+', ' ', model)), avail=av.group(1) if av else '?',
                         availtxt=re.sub(r'\s+', ' ', re.sub(r'<[^>]+>', '', av.group(2))).strip() if av else '',
                         price=pr.group(1) if pr else '', img=img.group(1) if img else ''))
    if len(rows) < 100:
        sys.exit('EV Database overzicht: te weinig items gevonden (%d); structuur gewijzigd?' % len(rows))
    json.dump(rows, open('evdb_list.json', 'w'), ensure_ascii=False, indent=0)
    todo = [r for r in rows if r['avail'] in ('current', 'upcoming')]
    print('  %d uitvoeringen, waarvan %d bestelbaar/verwacht' % (len(rows), len(todo)))
    for i, r in enumerate(todo):
        p = 'raw/det/%s.html' % r['id']
        get('https://ev-database.org' + r['url'], p)
        time.sleep(0.7)
        if i % 50 == 0: print('  detailpagina', i, '/', len(todo))
    out = []
    for r in todo:
        p = 'raw/det/%s.html' % r['id']
        if not os.path.exists(p): continue
        s = text(open(p, encoding='utf-8', errors='ignore').read())
        d = dict(r)
        m = re.search(r'\nPrijs vanaf\n€\s*([\d.]+)', s); d['det_price'] = m.group(1).replace('.', '') if m else ''
        m = re.search(r'\nBeschikbaarheid\n([^\n]+)\n', s); d['beschikbaarheid'] = m.group(1) if m else ''
        m = re.search(r'\nTe bestellen sinds\n([^\n]+)\n', s); d['sinds'] = m.group(1) if m else ''
        m = re.search(r'\nTe bestellen vanaf\n([^\n]+)\n', s); d['vanaf'] = m.group(1) if m else ''
        m = re.search(r'\nTe bestellen tot\n([^\n]+)\n', s); d['tot'] = m.group(1) if m else ''
        m = re.search(r'WLTP Normering\nActieradius\n([^\n]+)\n', s); d['wltp'] = m.group(1) if m else ''
        m = re.search(r'WLTP Normering \(TEL\)\nActieradius\n([^\n]+)\n', s); d['wltp_tel'] = m.group(1) if m else ''
        m = re.search(r'WLTP Normering \(TEH\)\nActieradius\n([^\n]+)\n', s); d['wltp_teh'] = m.group(1) if m else ''
        m = re.search(r'\nTotaal Vermogen\n([^\n]+)\n', s); d['power'] = m.group(1) if m else ''
        m = re.search(r'\nAandrijving\n([^\n]+)\n', s); d['drive'] = m.group(1) if m else ''
        m = re.search(r'Capaciteit Bruikbaar\*\n([^\n]+)\n', s); d['batt'] = m.group(1) if m else ''
        out.append(d)
    json.dump(out, open('evdb_details.json', 'w'), ensure_ascii=False, indent=0)
    # foto's
    os.makedirs('img_2x', exist_ok=True)
    for d in out:
        dst = 'img_2x/%s.jpg' % d['id']
        if os.path.exists(dst) and os.path.getsize(dst) > 20000: continue
        hp = 'raw/det/%s.html' % d['id']
        m = re.search(r'(/img/auto/[^"]+?-01@2x\.jpg)', open(hp, errors='ignore').read())
        if not m:
            m = re.search(r'(/img/auto/[^"]+?-01\.jpg)', open(hp, errors='ignore').read())
        if m: get('https://ev-database.org' + m.group(1), dst)
        time.sleep(0.3)

def fetch_rdw():
    print('RDW Open Data ophalen...')
    os.makedirs('rdw', exist_ok=True)
    u1 = ('https://opendata.rdw.nl/resource/m9d7-ebf2.csv?$select=kenteken,merk,handelsbenaming,type,variant,uitvoering,'
          'datum_eerste_toelating,catalogusprijs,europese_voertuigcategorie,inrichting'
          '&$where=voertuigsoort=%27Personenauto%27%20AND%20datum_eerste_toelating%3E=%2720230101%27&$limit=5000000')
    u2 = ('https://opendata.rdw.nl/resource/8ys7-d773.csv?$select=kenteken,brandstof_volgnummer,nominaal_continu_maximumvermogen,'
          'netto_max_vermogen_elektrisch,actie_radius_enkel_elektrisch_wltp,klasse_hybride_elektrisch_voertuig'
          '&$where=brandstof_omschrijving=%27Elektriciteit%27&$limit=5000000')
    ok1 = get(u1, 'rdw/personenauto_recent.csv')
    ok2 = get(u2, 'rdw/brandstof_elektrisch.csv')
    if not (ok1 and ok2):
        print('  RDW download mislukt; bestaande bestanden worden gebruikt')
    fuel = {}
    with open('rdw/brandstof_elektrisch.csv', newline='') as f:
        for row in csv.DictReader(f):
            fuel.setdefault(row['kenteken'], []).append(row)
    recs = []
    with open('rdw/personenauto_recent.csv', newline='') as f:
        for row in csv.DictReader(f):
            fr = fuel.get(row['kenteken'])
            if not fr: continue
            x = fr[0]
            if x['klasse_hybride_elektrisch_voertuig'] in ('OVC-HEV', 'NOVC-HEV'): continue
            if len(fr) != 1: continue  # meerdere brandstoffen = geen pure EV
            recs.append((row['kenteken'], row['merk'], row['handelsbenaming'], row['type'], row['variant'], row['uitvoering'],
                         row['datum_eerste_toelating'], x['nominaal_continu_maximumvermogen'], x['netto_max_vermogen_elektrisch'],
                         x['actie_radius_enkel_elektrisch_wltp'], row['catalogusprijs']))
    pickle.dump(recs, open('rdw/bev_recs.pkl', 'wb'))
    print('  %d elektrische personenauto-registraties' % len(recs))

def gallery_folder(html):
    m = re.search(r'/img/auto/([^/"\']+)/', html or '')
    return m.group(1) if m else None

def fetch_interiors():
    """Downloadt alleen framenummers die in interior_picks.json als interieur zijn vastgelegd."""
    picks_path = 'interior_picks.json'
    if not os.path.exists(picks_path):
        print('  interior_picks.json ontbreekt; interieurfoto\'s overgeslagen')
        return
    picks = json.load(open(picks_path))
    os.makedirs('img_int', exist_ok=True)
    n = 0
    for d in json.load(open('evdb_details.json')):
        hp = 'raw/det/%s.html' % d['id']
        if not os.path.exists(hp):
            continue
        folder = gallery_folder(open(hp, encoding='utf-8', errors='ignore').read())
        frame = picks.get(folder) if folder else None
        if not frame:
            continue
        dst = 'img_int/%s.jpg' % d['id']
        if os.path.exists(dst) and os.path.getsize(dst) > 8000:
            n += 1
            continue
        urls = [
            'https://ev-database.org/img/auto/%s/%s-%02d@2x.jpg' % (folder, folder, int(frame)),
            'https://ev-database.org/img/auto/%s/%s-%02d.jpg' % (folder, folder, int(frame)),
        ]
        got = False
        for url in urls:
            if get(url, dst):
                got = True
                break
        if got:
            n += 1
        time.sleep(0.2)
    print('  interieurfoto\'s beschikbaar voor %d uitvoeringen' % n)

def make_images():
    from PIL import Image
    os.makedirs(os.path.join(SITE, 'img'), exist_ok=True)
    for d in json.load(open('evdb_details.json')):
        src = 'img_2x/%s.jpg' % d['id']
        if not os.path.exists(src): src = 'img_large/%s.jpg' % d['id']
        if not os.path.exists(src): continue
        try:
            im = Image.open(src).convert('RGB').resize((960, 540), Image.LANCZOS)
            im.save(os.path.join(SITE, 'img', '%s.webp' % d['id']), 'WEBP', quality=78, method=6)
        except Exception as e:
            print('  foto mislukt', d['id'], e)
    for d in json.load(open('evdb_details.json')):
        src = 'img_int/%s.jpg' % d['id']
        dest = os.path.join(SITE, 'img', '%s_int.webp' % d['id'])
        if not os.path.exists(src):
            # Houd een al gepubliceerde interieurfoto als de bron-jpg niet in de cache staat.
            continue
        try:
            im = Image.open(src).convert('RGB').resize((960, 540), Image.LANCZOS)
            im.save(dest, 'WEBP', quality=76, method=6)
        except Exception as e:
            print('  interieurfoto mislukt', d['id'], e)

def report():
    sys.path.insert(0, BASE)
    import rdw_rules
    d = json.load(open(os.path.join(SITE, 'data.json')))
    lines = ['Update %s' % datetime.datetime.now().strftime('%Y-%m-%d %H:%M'), 'Aantal uitvoeringen: %d' % d['aantal']]
    nieuw = [c for c in d['autos'] if c['id'] not in rdw_rules.R]
    lines.append('Uitvoeringen zonder RDW-koppelregel (nominaal = onbekend): %d' % len(nieuw))
    for c in nieuw: lines.append('  - %s %s %s (https://ev-database.org)' % (c['id'], c['merk'], c['model']))
    onb = [c for c in d['autos'] if c['nominaal_kw'] is None and not c['nominaal_bereik']]
    lines.append('Nominaal vermogen onbekend: %d' % len(onb))
    lines.append('WLTP onbekend: %d' % sum(c['wltp'] is None for c in d['autos']))
    lines.append('Verwacht in 2027: ' + ', '.join('%s %s (%s)' % (c['merk'], c['model'], c['status_label']) for c in d['autos'] if c['status'] == 'verwacht'))
    open('update_report.txt', 'w').write('\n'.join(lines) + '\n')
    print('\n'.join(lines))

if __name__ == '__main__':
    args = sys.argv[1:]
    if '--no-fetch' not in args:
        fetch_evdb()
        if '--skip-rdw' not in args:
            fetch_rdw()
        today = datetime.date.today()
        maanden = ['januari','februari','maart','april','mei','juni','juli','augustus','september','oktober','november','december']
        ds = '%d %s %d' % (today.day, maanden[today.month - 1], today.year)
        meta = json.load(open('sources_meta.json')) if os.path.exists('sources_meta.json') else {}
        meta['evdb_date'] = ds
        if '--skip-rdw' not in args: meta['rdw_date'] = ds
        json.dump(meta, open('sources_meta.json', 'w'), ensure_ascii=False)
    if os.path.exists('evdb_details.json'):
        fetch_interiors()
    make_images()
    subprocess.check_call([sys.executable, 'build_data.py'])
    report()
