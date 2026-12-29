"""Turns an OpenStreetMap extract of Dolní Břežany and a height grid into src/render/brezanyData.ts and src/sim/brezanyRelief.ts.

    curl -o town.osm 'https://api.openstreetmap.org/api/0.6/map?bbox=14.440,49.954,14.474,49.974'
    python3 -I tools/town.py town.osm heights.json .

heights.json: {x0, z0, step, nx, h: [metres above sea level, row by row]}, sampled from EU-DEM. Places are in metres
from 49.9633 N 14.4581 E, x east and z south.
"""
import json, math, sys, xml.etree.ElementTree as ET

LAT, LON = 49.9633, 14.4581
KX, KZ = 111320 * math.cos(math.radians(LAT)), 111200
BOX = (-630, 495, -1025, 300)
WIDTH = {'secondary': 7, 'tertiary': 7, 'residential': 6, 'living_street': 5.5, 'unclassified': 6, 'service': 4, 'cycleway': 3, 'footway': 2, 'path': 1.6}
FLAT = {'garage', 'garages', 'industrial', 'warehouse', 'commercial', 'retail', 'service', 'parking', 'civic', 'school', 'hospital', 'roof', 'supermarket', 'fire_station', 'office', 'carport'}
# Modelled by hand in src/render/brezany.ts
MODELLED = {'370850323', '398876104', '327731620', '512819793', '277978287', '398875758'}
HALL = (318, -118)

root = ET.parse(sys.argv[1]).getroot()
grid = json.load(open(sys.argv[2]))
nodes = {n.get('id'): ((float(n.get('lon')) - LON) * KX, (LAT - float(n.get('lat'))) * KZ) for n in root.iter('node')}
ways = {}
for w in root.iter('way'):
    pts = [nodes[n.get('ref')] for n in w.findall('nd') if n.get('ref') in nodes]
    if len(pts) > 1:
        ways[w.get('id')] = ({t.get('k'): t.get('v') for t in w.iter('tag')}, pts)
for r in root.iter('relation'):
    tags = {t.get('k'): t.get('v') for t in r.iter('tag')}
    if tags.get('type') == 'multipolygon':
        for m in r.iter('member'):
            if m.get('role') == 'outer' and m.get('ref') in ways:
                ways[m.get('ref')] = ({**tags, **ways[m.get('ref')][0]}, ways[m.get('ref')][1])

inside = lambda x, z: BOX[0] < x < BOX[1] and BOX[2] < z < BOX[3]
area = lambda p: sum(a[0] * b[1] - b[0] * a[1] for a, b in zip(p, p[1:] + p[:1])) / 2


def simplify(p, tol):
    if len(p) < 3:
        return p
    (ax, az), (bx, bz) = p[0], p[-1]
    n = math.hypot(bx - ax, bz - az)
    d = [abs((bx - ax) * (az - z) - (ax - x) * (bz - az)) / n if n > 1e-6 else math.hypot(x - ax, z - az) for x, z in p]
    i = max(range(len(p)), key=d.__getitem__)
    return [p[0], p[-1]] if d[i] < tol else simplify(p[:i + 1], tol)[:-1] + simplify(p[i:], tol)


def rect(p):
    best = None
    for a, b in zip(p, p[1:] + p[:1]):
        n = math.hypot(b[0] - a[0], b[1] - a[1])
        if n < 0.5:
            continue
        c, s = (b[0] - a[0]) / n, (b[1] - a[1]) / n
        u, v = [x * c + z * s for x, z in p], [z * c - x * s for x, z in p]
        w, d = max(u) - min(u), max(v) - min(v)
        if not best or w * d < best[0]:
            mu, mv = (max(u) + min(u)) / 2, (max(v) + min(v)) / 2
            best = (w * d, mu * c - mv * s, mu * s + mv * c, math.atan2(-s, c), w, d)
    size, x, z, turn, w, d = best
    return size, x, z, (turn if w >= d else turn + math.pi / 2), max(w, d), min(w, d)


fmt = lambda v: ('%.1f' % v).rstrip('0').rstrip('.').replace('-0', '0') if abs(v) < 0.05 else ('%.1f' % v).rstrip('0').rstrip('.')
flatten = lambda p: ' '.join(f'{fmt(x)} {fmt(z)}' for x, z in p)
houses, blocks, streets, ponds, woods, parks, fields = [], [], [], [], [], [], []
for wid, (t, p) in ways.items():
    if 'building' in t:
        ring = p[:-1] if p[0] == p[-1] else p
        if len(ring) < 3 or wid in MODELLED:
            continue
        size, x, z, turn, w, d = rect(ring)
        if not inside(x, z) or abs(area(ring)) < 14 or math.dist((x, z), HALL) < 12:
            continue
        kind, share = t['building'], abs(area(ring)) / size
        floors = max(1, int(float(t.get('building:levels') or (1 if kind in ('garage', 'garages') or size < 60 else 2))))
        flat = int(kind in FLAT or t.get('roof:shape') == 'flat' or d > 17)
        if share > 0.72 and size < 700:
            houses.append(' '.join([fmt(x), fmt(z), str(round(math.degrees(turn)) % 180), fmt(w * share ** 0.5), fmt(d * share ** 0.5), str(floors), str(flat)]))
        else:
            ring = simplify(ring + ring[:1], 0.6)[:-1]
            if len(ring) > 2:
                blocks.append(f'{floors} {flatten(ring if area(ring) > 0 else ring[::-1])}')
        continue
    road = t.get('highway')
    if road in WIDTH and t.get('area') != 'yes' and any(inside(*q) for q in p):
        streets.append(f'{WIDTH[road]} {flatten(simplify(p, 0.7))}')
    if p[0] != p[-1] or not any(inside(*q) for q in p):
        continue
    kind = t.get('natural') or t.get('landuse') or t.get('leisure')
    to = {'water': ponds, 'wood': woods, 'forest': woods, 'scrub': woods, 'park': parks, 'village_green': parks, 'farmland': fields, 'pitch': parks}.get(kind)
    if to is not None and abs(area(p)) > (300 if to is ponds else 100):
        ring = simplify(p[:len(p) // 2], 2)[:-1] + simplify(p[len(p) // 2 - 1:], 2)[:-1]
        to.append(flatten([(min(max(x, -900), 900), min(max(z, -1300), 800)) for x, z in ring]))

text = lambda name, note, rows: f'/** {note} */\nexport const {name} = `\n' + '\n'.join(rows) + '\n`;\n'
out = sys.argv[3]
open(f'{out}/src/render/brezanyData.ts', 'w').write(
    '// Made by tools/town.py from OpenStreetMap. © OpenStreetMap contributors, ODbL 1.0, https://www.openstreetmap.org/copyright\n'
    '// Metres from 49.9633 N 14.4581 E, x east and z south.\n\n'
    + text('HOUSES', 'Each row: x z turn(degrees) width depth floors flat-roofed', houses)
    + text('BLOCKS', 'Buildings that are not a plain rectangle. Each row: floors, then the corners', blocks)
    + text('STREETS', 'Each row: width, then the points', streets)
    + text('PONDS', 'Each row: the corners', ponds) + text('WOODS', 'Each row: the corners', woods)
    + text('PARKS', 'Each row: the corners', parks) + text('FIELDS', 'Each row: the corners', fields))
rows = [grid['h'][i:i + grid['nx']] for i in range(0, len(grid['h']), grid['nx'])]
open(f'{out}/src/sim/brezanyRelief.ts', 'w').write(
    '// Made by tools/town.py. Metres above sea level from EU-DEM (Copernicus), every `step` metres of the town.\n'
    f'export const RELIEF = {{\n  x0: {grid["x0"]}, z0: {grid["z0"]}, step: {grid["step"]},\n  rows: [\n'
    + '\n'.join('    [' + ', '.join(fmt(h) for h in row) + '],' for row in rows) + '\n  ],\n};\n')
print(len(houses), 'houses', len(blocks), 'blocks', len(streets), 'streets', len(ponds), 'ponds', len(woods), 'woods', len(parks), 'parks', len(fields), 'fields')
