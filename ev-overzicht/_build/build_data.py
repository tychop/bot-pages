#!/usr/bin/env python3
"""Bouwt data.json (en ev_data.csv) voor het EV-overzicht NL uit de opgehaalde bronbestanden.
Invoer: evdb_list.json, evdb_details.json, rdw/bev_recs.pkl, rdw_rules.py, landen.py
Uitvoer: ../data.json, ev_data.json, ev_data.csv
"""
import json, re, pickle, collections, csv, os, sys, datetime
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import rdw_rules
from landen import LANDEN, LANDNOTITIE

BASE = os.path.dirname(os.path.abspath(__file__))
SITE = os.path.abspath(os.path.join(BASE, '..'))
os.chdir(BASE)

def load_link_rules():
    p = os.path.join(BASE, 'official_links.json')
    if not os.path.exists(p):
        return []
    return json.load(open(p)).get('regels') or []

LINK_RULES = load_link_rules()

def official_links(merk, model):
    hits = []
    ml = (model or '').lower()
    for r in LINK_RULES:
        if r.get('merk') != merk:
            continue
        m = (r.get('match') or '').lower()
        if not m:
            continue
        if ml == m or ml.startswith(m):
            hits.append(r)
    if not hits:
        return None
    hits.sort(key=lambda r: len(r.get('match') or ''), reverse=True)
    r = hits[0]
    out = {}
    if r.get('model_url'):
        out['model_url'] = r['model_url']
    if r.get('configurator_url'):
        out['configurator_url'] = r['configurator_url']
    return out or None
meta = json.load(open('sources_meta.json')) if os.path.exists('sources_meta.json') else {}
EVDB_DATE = meta.get('evdb_date', '2 januari 2027')
RDW_DATE = meta.get('rdw_date', '2 januari 2027')

MAANDEN = ['januari','februari','maart','april','mei','juni','juli','augustus','september','oktober','november','december']

def num(s):
    try: return float(s)
    except: return None

def fmt(v):
    if v is None: return None
    return int(v) if float(v).is_integer() else round(float(v), 1)

def nl(v):
    v = fmt(v)
    return str(v).replace('.', ',')

# ---------- RDW ----------
recs = pickle.load(open('rdw/bev_recs.pkl', 'rb'))
idx = collections.defaultdict(list)
for r in recs:
    idx[r[1]].append(r)

def match(sels, years):
    hits = []
    for s in sels:
        for b in s['brands']:
            for r in idx.get(b, []):
                if r[6][:4] not in years: continue
                hb = r[2].upper()
                if not re.search(s['hb'], hb): continue
                if s['nothb'] and re.search(s['nothb'], hb): continue
                if s['variant'] and not re.search(s['variant'], r[4]): continue
                if s['type'] and not re.search(s['type'], r[3]): continue
                pk = num(r[8])
                if s['peak'] is not None and (pk is None or not any(abs(pk - p) < 0.05 for p in s['peak'])): continue
                w = num(r[9])
                if s['wltp'] and (w is None or not (s['wltp'][0] <= w <= s['wltp'][1])): continue
                n = num(r[7])
                if not n: continue
                hits.append(r)
    return hits

def nominal(cid):
    ru = rdw_rules.R.get(str(cid))
    if not ru or ru['unknown'] or not ru['sels']:
        return dict(value=None, note=(ru or {}).get('note') or 'Geen eenduidige RDW-koppeling.')
    years_used = ('2025', '2026', '2027')
    hits = match(ru['sels'], years_used)
    if not hits:
        years_used = ('2024',)
        hits = match(ru['sels'], years_used)
    if not hits:
        return dict(value=None, note=ru.get('note') or 'Geen passende RDW-registratie gevonden.')
    c = collections.Counter(num(h[7]) for h in hits)
    total = sum(c.values())
    kept = {k: v for k, v in c.items() if v / total >= 0.02 or v >= 3 and total < 50}
    dropped = {k: v for k, v in c.items() if k not in kept}
    vals = sorted(kept)
    # afrondingsverschillen (<= 0,5 kW) samenvoegen
    groups = []
    for v in vals:
        if groups and v - groups[-1][-1] <= 0.5: groups[-1].append(v)
        else: groups.append([v])
    hbs = sorted(set(h[2] for h in hits))
    yr = f"{min(years_used)}–{max(years_used)}" if len(years_used) > 1 else years_used[0]
    base = f"RDW Open Data: {total} registraties ({yr}) met handelsbenaming {', '.join(repr(h) for h in hbs)}"
    notes = []
    if ru.get('note'): notes.append(ru['note'])
    if len(groups) == 1:
        g = groups[0]
        best = max(g, key=lambda v: sum(kept[x] for x in g if x == v))
        if len(g) > 1:
            notes.append('RDW-waarden ' + ', '.join(nl(x) for x in g) + ' kW zijn afrondingsverschillen; meest voorkomende waarde getoond.')
        if dropped:
            notes.append('Enkele afwijkende RDW-waarden (' + ', '.join(f"{nl(k)} kW, {v}×" for k, v in sorted(dropped.items())) + ') buiten beschouwing gelaten.')
        return dict(value=fmt(best), min=fmt(best), max=fmt(best), n=total, note=' '.join(notes) or None, detail=base, hbs=hbs)
    lo, hi = vals[0], vals[-1]
    parts = ', '.join(f"{nl(k)} kW ({kept[k]}×)" for k in vals)
    notes.append(f"RDW vermeldt meerdere nominale waarden voor deze uitvoering: {parts}. Bereik getoond.")
    if dropped:
        notes.append('Enkele afwijkende RDW-waarden (' + ', '.join(f"{nl(k)} kW, {v}×" for k, v in sorted(dropped.items())) + ') buiten beschouwing gelaten.')
    srt = sum(k * kept[k] for k in vals) / sum(kept.values())
    return dict(value=None, min=fmt(lo), max=fmt(hi), sort=round(srt, 1), n=total, note=' '.join(notes), detail=base, hbs=hbs, range=True)

# ---------- EV Database ----------
lst = {x['id']: x for x in json.load(open('evdb_list.json'))}
det = json.load(open('evdb_details.json'))

def km(s):
    m = re.match(r'\s*(\d+)\s*km', s or '')
    return int(m.group(1)) if m else None

cars = []
for d in det:
    cid = d['id']
    if d['avail'] not in ('current', 'upcoming'): continue
    url = 'https://ev-database.org' + d['url']
    upcoming = d['avail'] == 'upcoming' or d['beschikbaarheid'] in ('Wordt verwacht', 'Voorbestelling')
    maand = None
    if upcoming:
        m = re.search(r'vanaf (\w+) (\d{4})', d['availtxt'])
        if m and m.group(1).lower() in MAANDEN:
            maand = f"{m.group(1).lower()} {m.group(2)}"
    status = 'verwacht' if upcoming else 'bestelbaar'
    status_label = ('Verwacht · ' + (maand or 'maand onbekend')) if upcoming else 'Nu bestelbaar'

    price = d['det_price'] or d['price']
    price = int(price) if price else None

    if d['wltp']:
        w1 = km(d['wltp']); wmin = wmax = w1
    elif d['wltp_tel']:
        wmax = km(d['wltp_tel']); wmin = km(d['wltp_teh']) or wmax
    else:
        wmin = wmax = None
    pm = re.match(r'\s*(\d+(?:[.,]\d+)?)\s*kW', d['power'] or '')
    peak = float(pm.group(1).replace(',', '.')) if pm else None
    pk = re.search(r'\((\d+) pk\)', d['power'] or '')

    nom = nominal(cid)
    if upcoming and nom.get('value') is None and not nom.get('range'):
        nom['note'] = nom.get('note') or 'Nog niet geregistreerd bij RDW.'

    land, vlag = LANDEN.get(d['brand'], (None, None))
    src_evdb = dict(naam='EV Database NL', url=url, datum=EVDB_DATE)
    car = dict(
        id=cid, merk=d['brand'], model=d['model'],
        land=land, vlag=vlag, land_notitie=LANDNOTITIE.get(d['brand']),
        status=status, status_label=status_label, verwacht_maand=maand,
        carrosserie=d.get('shape'), aandrijving=d.get('drive') or None, batterij=d.get('batt') or None,
        prijs=price,
        wltp=wmax, wltp_min=wmin, wltp_max=wmax,
        piek_kw=fmt(peak), piek_pk=int(pk.group(1)) if pk else None,
        nominaal_kw=nom.get('value'), nominaal_min=nom.get('min'), nominaal_max=nom.get('max'),
        nominaal_sort=(nom.get('value') if nom.get('value') is not None else nom.get('sort')),
        nominaal_bereik=bool(nom.get('range')),
        nominaal_notitie=nom.get('note'), nominaal_rdw=nom.get('detail'), nominaal_registraties=nom.get('n'),
        foto=f"img/{cid}.jpg",
        interieur_foto=(f"img/{cid}_int.webp" if os.path.exists(os.path.join(SITE, 'img', f'{cid}_int.webp')) else None),
        links=official_links(d['brand'], d['model']),
        evdb_url=url,
        bronnen=dict(
            prijs=src_evdb if price else None,
            wltp=src_evdb if wmax else None,
            piek=src_evdb if peak else None,
            nominaal=dict(naam='RDW Open Data – Gekentekende voertuigen brandstof (8ys7-d773), veld nominaal_continu_maximumvermogen; gekoppeld via kenteken aan Gekentekende voertuigen (m9d7-ebf2)',
                          url='https://opendata.rdw.nl/Voertuigen/Open-Data-RDW-Gekentekende_voertuigen_brandstof/8ys7-d773', datum=RDW_DATE) if (nom.get('value') is not None or nom.get('range')) else None,
        ),
    )
    cars.append(car)

cars.sort(key=lambda c: (c['merk'].lower().replace('š', 's'), c['model'].lower()))
landen = sorted(set(c['land'] for c in cars if c['land']))
out = dict(
    titel='Elektrische auto\'s Nederland 2027',
    gegenereerd=datetime.datetime.now().strftime('%Y-%m-%d %H:%M'),
    bronnen=dict(
        evdb=dict(naam='EV Database NL', url='https://ev-database.org/nl/', datum=EVDB_DATE),
        rdw=dict(naam='RDW Open Data', url='https://opendata.rdw.nl/Voertuigen/Open-Data-RDW-Gekentekende_voertuigen_brandstof/8ys7-d773', datum=RDW_DATE),
    ),
    aantal=len(cars),
    landen=landen,
    autos=cars,
)
os.makedirs(SITE, exist_ok=True)
for p in (os.path.join(SITE, 'data.json'), 'ev_data.json'):
    json.dump(out, open(p, 'w'), ensure_ascii=False, indent=1)
cols = ['id','merk','model','land','status_label','prijs','wltp_min','wltp_max','piek_kw','nominaal_kw','nominaal_min','nominaal_max','nominaal_notitie','evdb_url','foto']
with open('ev_data.csv', 'w', newline='') as f:
    w = csv.writer(f); w.writerow(cols + ['bron_prijs_wltp_piek', 'bron_nominaal'])
    for c in cars:
        w.writerow([c[k] if c[k] is not None else 'onbekend' for k in cols] + ['EV Database NL ' + c['evdb_url'] + ' (' + EVDB_DATE + ')', 'RDW Open Data 8ys7-d773 (' + RDW_DATE + ')' if c['bronnen']['nominaal'] else 'onbekend'])

print('autos', len(cars), 'verwacht', sum(c['status']=='verwacht' for c in cars))
print('prijs onbekend', sum(c['prijs'] is None for c in cars), 'wltp onbekend', sum(c['wltp'] is None for c in cars), 'piek onbekend', sum(c['piek_kw'] is None for c in cars))
print('nominaal onbekend', sum(c['nominaal_kw'] is None and not c['nominaal_bereik'] for c in cars), 'bereik', sum(c['nominaal_bereik'] for c in cars))
print('land onbekend', [c['merk'] for c in cars if not c['land']])
