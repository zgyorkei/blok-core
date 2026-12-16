"""What a drawing's layer holds, by its name: the CAD layers a PDF keeps (its
optional content groups) or a DXF's.

Read in this order, the first that tells wins, and the words always where they
say more than a code (a UniFormat B20 layer named "railings" is railings):

  - a UniFormat element code (ASTM E1557, UniFormat II) at its start, as in
    "B1012 | Falak - tartószerkezetek" or "C1010 VÁLASZFALAK";
  - a US National CAD Standard layer name, discipline and major group, as in
    "A-WALL-PRTN", "S-COLS" or "C-ROAD";
  - words in its name, Hungarian or English: "korlát", "railing", "pillér",
    "column", "út", "road" and so on, with or without their accents and with
    underscores for spaces, as CAD layer names are written ("EPULET_SRAFF").

Words for what a reading sets aside come first, so a layer named for a
building's hatching or its labels is hatching or labels.

The roles are the building's (walls by kind, columns, railings, ceilings,
fittings and services) and a site's (buildings, roads, parking, paving, rail,
fences, planting, water, aprons, runways); annotation, dimensions, hatching,
painted markings, construction lines and grids are roles too, so the reading
can set them aside.
"""
import re
import unicodedata

# A role, and what it is, for the reports.
ROLES = {
    'wall_structural': 'load-bearing wall',
    'wall_partition': 'partition',
    'wall_exterior': 'outer wall, not load-bearing',
    'wall': 'wall',
    'column': 'column',
    'beam': 'beam',
    'slab': 'floor slab',
    'structure': 'structure',
    'foundation': 'foundation',
    'roof': 'roof',
    'window': 'window',
    'door': 'door',
    'railing': 'railing or balustrade',
    'firestop': 'fire barrier',
    'stair': 'stair',
    'lift': 'lift',
    'wall_finish': 'wall finish',
    'floor_finish': 'floor build-up or finish',
    'ceiling': 'suspended ceiling',
    'equipment': 'equipment',
    'furniture': 'furniture',
    'sanitary': 'sanitary fitting',
    'plumbing': 'plumbing',
    'drainage': 'rainwater and drainage',
    'hvac': 'heating and ventilation',
    'electrical': 'electrical',
    'fire': 'fire protection',
    'building': 'building footprint',
    'road': 'road',
    'parking': 'parking',
    'pavement': 'paving and footways',
    'rail': 'railway',
    'fence': 'fence or gate',
    'landscape': 'planting and green',
    'tree': 'trees',
    'water': 'water',
    'contour': 'contours and levels',
    'boundary': 'site boundary',
    'utility': 'site utilities',
    'apron': 'apron',
    'runway': 'runway',
    'taxiway': 'taxiway',
    'annotation': 'text and symbols',
    'dimension': 'dimensions',
    'hatch': 'hatching',
    'marking': 'painted markings',
    'construction': 'construction lines',
    'grid': 'grid and axes',
}

# UniFormat II by its code's start, the longest that matches.
UNIFORMAT = {
    'A': 'foundation',
    'B10': 'structure', 'B1010': 'slab', 'B1020': 'roof',
    'B20': 'wall_exterior', 'B2010': 'wall_exterior', 'B2020': 'window', 'B2030': 'door',
    'B30': 'roof',
    'C10': 'wall_partition', 'C1010': 'wall_partition', 'C1020': 'door', 'C1030': 'equipment',
    'C20': 'stair',
    'C30': 'wall_finish', 'C301': 'wall_finish', 'C302': 'floor_finish', 'C303': 'ceiling',
    'D10': 'lift', 'D20': 'plumbing', 'D2040': 'drainage', 'D30': 'hvac', 'D40': 'fire', 'D50': 'electrical',
    'E10': 'equipment', 'E20': 'furniture',
    'G10': 'contour', 'G20': 'pavement', 'G2010': 'road', 'G2020': 'parking', 'G2030': 'pavement', 'G2040': 'fence',
    'G2050': 'landscape', 'G30': 'utility', 'G40': 'utility',
}

# US National CAD Standard: a discipline letter, then its major group.
NCS = {
    'WALL': 'wall', 'COLS': 'column', 'BEAM': 'beam', 'SLAB': 'slab', 'ROOF': 'roof', 'GLAZ': 'window', 'DOOR': 'door',
    'STRS': 'stair', 'ELEV': 'lift', 'FLOR': 'floor_finish', 'CLNG': 'ceiling', 'EQPM': 'equipment', 'FURN': 'furniture',
    'PFIX': 'sanitary', 'PLMB': 'plumbing', 'HVAC': 'hvac', 'DUCT': 'hvac', 'LITE': 'electrical', 'POWR': 'electrical',
    'SPRN': 'fire', 'ANNO': 'annotation', 'TEXT': 'annotation', 'SYMB': 'annotation', 'IDEN': 'annotation', 'DIMS': 'dimension',
    'PATT': 'hatch', 'GRID': 'grid', 'BLDG': 'building', 'ROAD': 'road', 'PKNG': 'parking', 'PVMT': 'pavement',
    'WALK': 'pavement', 'RAIL': 'rail', 'FENC': 'fence', 'PLNT': 'landscape', 'TREE': 'tree', 'WATR': 'water',
    'TOPO': 'contour', 'PROP': 'boundary', 'BNDY': 'boundary', 'UTIL': 'utility', 'SSWR': 'utility', 'STRM': 'drainage',
    'APRN': 'apron', 'RWAY': 'runway', 'TWAY': 'taxiway',
}
NCS_MINOR = {'PRTN': 'wall_partition', 'EXTR': 'wall_exterior', 'FULL': None, 'HRAL': 'railing', 'RAIL': 'railing', 'BRNG': 'wall_structural',
             'DIMS': 'dimension', 'TEXT': 'annotation', 'PATT': 'hatch', 'STRP': 'marking'}

# What a reading sets aside, before what a layer is of: "EPULET_SRAFF" is a building's hatching, "Épület felirat" its
# labels. A sheet's frame by its own word only: an "ablakkeret" is a window's frame.
ASIDE_WORDS = [
    (r'sraff|satír|hatch|kitöltés|\bpatt\b|\bfill\b', 'hatch'),
    (r'méretez|\bméret|kótáz|dimension|\bdims?\b|\bdim\b|defpoints', 'dimension'),
    (r'burkolati.?jel|burkolatjel|jelölés|felfestés|\bfestés|marking|\bstrp\b|striping|road.?lines', 'marking'),
    (r'jelmagyarázat|legend|\bkeret\b|rajzkeret|lapkeret|sheet.?frame|pecsét|szövegmező|rajzfej|title.?block|\bttlb\b|'
     r'felirat|szöveg|\bannot|\btext|label|\bnyíl|north.?arrow|leader|viewport|\bvport\b', 'annotation'),
    (r'segédvonal|\bsegéd|construction|\bconstr\b|\bkonstr', 'construction'),
]

# Words, the more particular first: "falburkolat" (wall finish) before "fal" (wall).
WORDS = [
    # A column's or a wall's cladding is a finish, not the column: "Oszlop, pillér burkolatok".
    (r'(oszlop|pillér|\bfal).{0,14}burkolat|burkolat.{0,14}(oszlop|pillér)|column cladding|wall cladding', 'wall_finish'),
    (r'korlát|balusztr|railing|balustr|handrail|guardrail|parapet rail', 'railing'),
    (r'tűzterjed|tűzgát|firestop|fire.?barrier', 'firestop'),
    (r'pillér|oszlop|column|pillar|\bcols?\b', 'column'),
    (r'gerend|\bbeams?\b|lintel|áthidal', 'beam'),
    (r'álmennyezet|mennyezet|ceiling|\bclg\b', 'ceiling'),
    (r'lépcső|stair|escalat|mozgólépcső', 'stair'),
    (r'lift|felvonó|elevator', 'lift'),
    (r'falburkolat|burkolata|cladding|wall finish|lining', 'wall_finish'),
    # A site's surfacing before a floor's: "útburkolat" is a road, "burkolt felület" paving.
    (r'útburkolat|\bút.?szegély|szegély|\bkerbs?\b|\bcurbs?\b|aszfalt|asphalt', 'road'),
    (r'burkolt|térburkolat', 'pavement'),
    (r'padló|floor finish|flooring|screed|aljzat|burkolat', 'floor_finish'),
    (r'födém|slab|deck', 'slab'),
    (r'válaszfal|partition|gipszkarton|drywall|\bprtn\b', 'wall_partition'),
    (r'külső fal|homlokzat|facade|façade|exterior wall|külső épületzár|curtain', 'wall_exterior'),
    (r'teherhord|tartószerkezet.*fal|fal.*tartószerkezet|load.?bearing|structural wall|bearing wall', 'wall_structural'),
    (r'tartószerkezet|structur|vasbeton|reinforced', 'structure'),
    (r'\bfal(ak)?\b|\bwalls?\b', 'wall'),
    (r'ablak|window|glazing|\bglaz|üvegez', 'window'),
    (r'ajtó|\bdoors?\b|nyílászáró|kapu(?!cs)', 'door'),
    (r'tető|\broof|héjal', 'roof'),
    (r'törölköző|szaniter|mosdó|\bwc\b|kád|zuhany|sanitary|toilet|basin|shower', 'sanitary'),
    (r'esővíz|csapadék|lefoly|\brain|storm|drain|vízelvezet', 'drainage'),
    (r'gépész|szellőz|fűtés|légtechn|hvac|duct|heating|ventilat', 'hvac'),
    (r'erősáram|gyengeáram|villany|villamos|elektrom|electric|lighting|\bpower|\bkábel|\bcables?\b|közvilágítás', 'electrical'),
    (r'sprinkler|tűzvéd|fire', 'fire'),
    (r'berendezés|equipment|\beqpm|appliance|gép\b', 'equipment'),
    (r'bútor|furnitur|\bfurn', 'furniture'),
    (r'vízvezeték|csatorna|plumb|pipe|\bcső', 'plumbing'),
    (r'futópálya|runway|\brwy', 'runway'),
    (r'gurulóút|taxiway|\btwy', 'taxiway'),
    (r'forgalmi előtér|\bapron|aircraft stand|állóhely', 'apron'),
    (r'vasút|\bsín|railway|\brail\b|track', 'rail'),
    (r'parkol|parking|\bpkng', 'parking'),
    (r'járda|gyalog|sidewalk|footway|footpath|pavement|paving|térkő', 'pavement'),
    (r'\bút\b|\butak\b|utca|\broads?\b|street|carriageway|kocsiút|highway', 'road'),
    (r'kerítés|fence|\bgates?\b|sorompó|barrier', 'fence'),
    (r'\bfák\b|\bfa\b|\bfasor|\btrees?\b|cserje|bokor|shrub', 'tree'),
    (r'zöldfelület|\bzöld|növény|gyep|füves|landscap|planting|\bplnt|grass|green', 'landscape'),
    (r'vízfelület|\btó\b|folyó|patak|\bwater|pond|river|lake', 'water'),
    (r'szintvonal|rétegvonal|contour|topo|elevation|magassági|\bterep', 'contour'),
    (r'telekhatár|határ|boundary|property|parcel|\bplot|\bhrsz|helyrajzi|földrészlet|ingatlan|kataszter', 'boundary'),
    (r'közmű|utility|\bgáz|\bgas\b|sewer|\baknák?\b|manhole|szennyvíz|hírközl|távhő', 'utility'),
    (r'épület|building|\bbldg|footprint|\bházak\b|\bház\b|csarnok|hangár|hangar', 'building'),
    (r'méretez|\bméret|dimension|\bdims?\b', 'dimension'),
    (r'sraff|hatch|\bpatt', 'hatch'),
    (r'raszter|tengely|\bgrid|\baxis|axes', 'grid'),
    (r'\bjel(ek)?\b|szöveg|felirat|annot|\btext|symbol|\btags?\b|label|title|cím', 'annotation'),
]


def _uniformat(name):
    m = re.match(r'\s*([A-G])\s?(\d{1,4})?\b', name)
    if not m or (m.group(2) is None and not re.match(r'\s*[A-G]\s*[|\-_ ]', name)):
        return None, None
    code = m.group(1) + (m.group(2) or '')
    for length in range(len(code), 0, -1):
        role = UNIFORMAT.get(code[:length])
        if role:
            return code, role
    return code, None


def fold(text):
    """Lower case, without accents, underscores as spaces: "ÉPÜLET_SRAFF" and "epulet sraff" read alike."""
    plain = ''.join(c for c in unicodedata.normalize('NFKD', text) if not unicodedata.combining(c))
    return plain.lower().replace('_', ' ')


_ASIDE = [(re.compile(fold(pattern)), role) for pattern, role in ASIDE_WORDS]
_WORDS = [(re.compile(fold(pattern)), role) for pattern, role in WORDS]


def _words(name):
    folded = fold(name)
    for pattern, role in _ASIDE + _WORDS:
        if pattern.search(folded):
            return role
    return None


def classify(name):
    """What a layer holds: {'role', 'by', 'code'}; role None when its name does not say."""
    name = name or ''
    words = _words(name)
    # A US CAD Standard name first: its pattern is strict, and "A-WALL" is not UniFormat's A.
    m = re.match(r'\s*([A-Z])-([A-Z]{4})(?:-([A-Z]{4}))?', name)
    if m and m.group(2) in NCS:
        minor = NCS_MINOR.get(m.group(3) or '')
        return {'role': minor or NCS[m.group(2)], 'by': 'ncs', 'code': '-'.join(g for g in m.groups() if g)}
    code, coded = _uniformat(name)
    if coded:
        # The words refine a code that only says where it belongs: B1012 "walls" are load-bearing walls, B20 "railings" railings.
        if coded == 'structure' and words in ('wall', 'wall_structural', 'structure'):
            return {'role': 'wall_structural', 'by': 'uniformat', 'code': code}
        if words and words not in ('structure', 'wall', 'annotation') and words != coded:
            return {'role': words, 'by': 'uniformat+words', 'code': code}
        return {'role': coded, 'by': 'uniformat', 'code': code}
    if code and words:
        return {'role': words, 'by': 'words', 'code': code}
    return {'role': words, 'by': 'words' if words else None, 'code': code}
