"""What layers.py takes layer names for: the D-zone sheet's own, and the CAD standards' and site plans' usual ones.

    python -I tools/floorplan-from-pdf/test_layers.py
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import layers  # noqa: E402

CASES = {
    # The D-zone sheet's layers, UniFormat codes with Hungarian names.
    'B1012 | Falak - tartószerkezetek': 'wall_structural',
    'B1012 | Pillérek, oszlopok - tartószerkezetek': 'column',
    'B1012 | Gerendák - tartószerkezetek': 'beam',
    'B1012 | Födémek ált - tartószerkezetek': 'slab',
    'C1010 | VÁLASZFALAK': 'wall_partition',
    'B2010 | KÜLSŐ FALAK (nem tartószerkezet)': 'wall_exterior',
    'B20 | KÜLSŐ ÉPÜLETZÁRÁSOK': 'wall_exterior',
    'C1034 | Korlátok, fém díszítő elemek': 'railing',
    'B2013 | Külső korlátok, zajvédő falak, takarások': 'railing',
    'C2014 | Lépcsőkorlátok, balusztrádok': 'railing',
    'C3010 | FALBURKOLATOK': 'wall_finish',
    'C3012 | Belső falak burkolatai': 'wall_finish',
    'C3013 | Oszlop, pillér burkolatok': 'wall_finish',
    'C3021 | Padlórétegek': 'floor_finish',
    'C3032 | Álmennyezetek': 'ceiling',
    'C2021 | Lépcsőkar és lépcsőpihenő burkolatok': 'stair',
    'B3011 | Tető héjalások': 'roof',
    'B2011 | Homlokzati tűzterjedési gát': 'firestop',
    'D2040 | ESŐVÍZ ELVEZETÉS': 'drainage',
    'D5010 | Törölköző szárítók': 'sanitary',
    'E10 | BERENDEZÉSEK': 'equipment',
    'E1020 | Intézményi berendezések': 'equipment',
    '1500 | Jelek': 'annotation',
    # The US National CAD Standard.
    'A-WALL': 'wall', 'A-WALL-PRTN': 'wall_partition', 'A-WALL-EXTR': 'wall_exterior', 'S-COLS': 'column', 'A-GLAZ': 'window',
    'A-DOOR': 'door', 'A-FLOR-HRAL': 'railing', 'C-ROAD': 'road', 'C-PKNG': 'parking', 'C-BLDG': 'building', 'L-PLNT': 'landscape',
    'C-TOPO': 'contour', 'C-PROP': 'boundary', 'A-ANNO-TEXT': 'annotation', 'A-ANNO-DIMS': 'dimension',
    # Site plans' plain names, English and Hungarian.
    'BUILDINGS': 'building', 'Épületek': 'building', 'Roads': 'road', 'Utak': 'road', 'Parkoló': 'parking', 'Járda': 'pavement',
    'Kerítés': 'fence', 'Fák': 'tree', 'Trees': 'tree', 'Vasút': 'rail', 'Apron': 'apron', 'Runway 13R/31L': 'runway',
    'Gurulóút': 'taxiway', 'Telekhatár': 'boundary', 'Szintvonalak': 'contour', 'Dimensions': 'dimension', 'Hatch': 'hatch',
    'Layer 0': None, '0': None, 'Defpoints': 'dimension', '12': None,
    # As Hungarian offices name CAD layers: unaccented, with underscores; what is set aside before what it is of.
    'EPULET': 'building', 'EPULET_SRAFF': 'hatch', 'Épület felirat': 'annotation', 'UT_SZEGELY': 'road', 'UTBURKOLAT': 'road',
    'UT_SRAFF': 'hatch', 'JARDA': 'pavement', 'PARKOLO': 'parking', 'BURKOLATI_JEL': 'marking', 'Útburkolati jelek': 'marking',
    'ZOLD': 'landscape', 'ZOLD_SRAFF': 'hatch', 'FA': 'tree', 'FA_JEL': 'tree', 'KERITES': 'fence', 'KOZMU_VIZ': 'utility',
    'AKNA': 'utility', 'SZINTVONAL': 'contour', 'FELIRAT': 'annotation', 'MERETEZES': 'dimension', 'KOTAZAS': 'dimension',
    'JELMAGYARAZAT': 'annotation', 'PECSET': 'annotation', 'KERET': 'annotation', 'SEGEDVONAL': 'construction',
    'REGI_EPULET': 'building', 'HRSZ': 'boundary', 'Csarnok': 'building', 'Ablakkeret': 'window', 'C-ROAD-STRP': 'marking',
    'Road markings': 'marking', 'Building hatch': 'hatch', 'Legend': 'annotation', 'Title block': 'annotation',
}

failed = 0
for name, expected in CASES.items():
    got = layers.classify(name)
    if got['role'] != expected:
        failed += 1
        print(f'FAIL {name!r}: {got} (expected {expected})')
print(f'{len(CASES) - failed} of {len(CASES)} layer names read as expected')
sys.exit(1 if failed else 0)
