#!/usr/bin/env python3
"""Write data/buildings.json, the building costs behind the SvS Points Planner.

Usage: python3 tools/build_buildings.py path/to/whiteout-survival-data/data/chief/buildings.json

The costs come from the MIT-licensed npm package "whiteout-survival-data" (0.13.0, by Christopher Pezza).
They were checked against WoSTools and WoS Guru on 26 December 2026; CORRECTIONS and FURNACE_NEEDS hold
what those two sites show differently or more completely. See docs/SVS_PLANNER.md.
"""
import json
import sys
from pathlib import Path

LANGS = ['en', 'ko', 'zh', 'ja', 'es', 'pt', 'tr', 'ar', 'id', 'de', 'fr', 'it']
RESOURCES = ['meat', 'wood', 'coal', 'iron', 'fire-crystal', 'refined-fire-crystal']
FURNACE_FROM = 10  # lower Furnace levels need buildings the planner leaves out

# id in the package, picture, names in the order of LANGS
BUILDINGS = [
    ('furnace', ['Furnace', '용광로', '熔炉', '大溶鉱炉', 'Calefactor', 'Fornalha', 'Fırın', 'حجرة الاحتراق', 'Tungku', 'Ofen', 'Chaudière', 'Fornace']),
    ('infantry-camp', ['Infantry Camp', '방패병 병영', '盾兵营', '盾兵の兵舎', 'Cuartel Infantería', 'Acampamento de Infantaria', 'Piyade Kampı', 'معسكر المشاة', 'Kamp Infanteri', 'Infanterie Lager', 'Camp d’Infanterie', 'Campo Fanteria']),
    ('lancer-camp', ['Lancer Camp', '창병 병영', '矛兵营', '槍兵の兵舎', 'Cuartel Lanceros', 'Acampamento de Lanceiros', 'Mızraklı Kampı', 'معسكر رماة الرمح', 'Kamp Lancer', 'Lanzenträger Lager', 'Camp des Lanciers', 'Campo Lancieri']),
    ('marksman-camp', ['Marksman Camp', '궁병 병영', '射手营', '弓兵の兵舎', 'Cuartel Tiradores', 'Acampamento de Atiradores', 'Nişancı Kampı', 'معسكر الرماية', 'Kamp Marksman', 'Scharfschützen Lager', 'Camp des Tireurs', 'Campo Tiratori']),
    ('embassy', ['Embassy', '대사관', '大使馆', '大使館', 'Embajada', 'Embaixada', 'Elçilik', 'السفارة', 'Kedutaan', 'Botschaft', 'Ambassade', 'Ambasciata']),
    ('command-center', ['Command Center', '지휘부', '指挥部', '司令部', 'Centro de mando', 'Centro de Comando', 'Komuta Merkezi', 'مركز القيادة', 'Pusat Komando', 'Kommandozentrale', 'Base de Commandement', 'Centro di Comando']),
    ('war-academy', ['War Academy', '전쟁 아카데미', '战争学院', '戦争学園', 'Academia de guerra', 'Academia de Guerra', 'Savaş Akademisi', 'أكاديمية الحرب', 'Akademi Perang', 'Kriegsakademie', 'Académie de Guerre', 'Accademia di Guerra']),
    ('infirmary', ['Infirmary', '의무실', '军医所', '軍医所', 'Enfermería', 'Enfermaria', 'Revir', 'المستوصف', 'Rumah Sakit', 'Krankenstation', 'Infirmerie', 'Infermeria']),
    ('research-center', ['Research Center', '연구소', '科技研究所', '科学研究所', 'Centro investigación', 'Centro de Pesquisa', 'Araştırma Merkezi', 'مركز البحوث', 'Pusat Riset', 'Forschungszentrum', 'Centre de Recherche', 'Centro di Ricerca']),
    ('storehouse', ['Storehouse', '창고', '仓库', '倉庫', 'Almacén', 'Armazém', 'Depo', 'المستودع', 'Gudang', 'Lagerhaus', 'Entrepôt', 'Magazzino']),
    ('hunters-hut', ["Hunter's Hut", '사냥꾼의 집', '猎人小屋', '狩人の小屋', 'Cabaña del cazador', 'Cabana do Caçador', 'Avcı Kulübesi', 'كوخ الصياد', 'Pondok Pemburu', 'Jägerhütte', 'Cabane du chasseur', 'Capanna del Cacciatore']),
    ('sawmill', ['Sawmill', '제재소', '伐木场', '製材所', 'Aserradero', 'Serraria', 'Kereste Fabrikası', 'المنشرة', 'Penggergajian', 'Sägewerk', 'Scierie', 'Segheria']),
    ('coal-mine', ['Coal Mine', '석탄 공장', '煤矿厂', '石炭工場', 'Mina de carbón', 'Mina de Carvão', 'Kömür Madeni', 'منجم الفحم', 'Tambang Batu Bara', 'Kohlemine', 'Mine de charbon', 'Miniera di Carbone']),
    ('iron-mine', ['Iron Mine', '제철 공장', '铁矿厂', '鉄鉱工場', 'Mina de hierro', 'Mina de Ferro', 'Demir Madeni', 'منجم الحديد', 'Tambang Besi', 'Eisenmine', 'Mine de fer', 'Miniera di Ferro']),
    ('barricade', ['Barricade', '바리케이드', '路障', 'バリケード', 'Barricada', 'Barricada', 'Barikat', 'المتراس', 'Barikade', 'Barrikade', 'Barricade', 'Barricata']),
]

# (building, level): {resource: count}. WoSTools and WoS Guru agree on these.
CORRECTIONS = {
    **{(camp, 'FC8'): {'refined-fire-crystal': 18} for camp in ('infantry-camp', 'lancer-camp', 'marksman-camp', 'war-academy')},
    **{('war-academy', level): {'coal': 8400000} for level in ('FC4-1', 'FC4-2', 'FC4-3', 'FC4-4', 'FC5')},
}


def furnace_needs(level):
    """What the Furnace needs besides itself (WoS Guru and WoS Atlas agree)."""
    if level == '10':
        return [['marksman-camp', '9'], ['research-center', '1']]
    if level == '12':
        return [['embassy', '11'], ['command-center', '1']]
    cycle = ['lancer-camp', 'research-center', 'infantry-camp', 'marksman-camp']
    if level.isdigit():
        n = int(level)
        return [['embassy', str(n - 1)], [cycle[(n - 15) % 4], str(n - 1)]]
    if level == 'FC1' or level.startswith('30-'):
        return [['embassy', '30'], ['research-center', '30']]
    stage = int(level[2:].split('-')[0]) - (0 if '-' in level else 1)
    other = ['lancer-camp', 'infantry-camp', 'marksman-camp'][(stage - 1) % 3]
    return [['embassy', f'FC{stage}'], [other, f'FC{stage}']]


def main():
    package = {b['id']: b for b in json.loads(Path(sys.argv[1]).read_text(encoding='utf-8'))}
    by_name = {b['name']: b['id'] for b in package.values()}
    out = []
    for key, names in BUILDINGS:
        levels, power = [], 0
        for step in package[key]['levels']:
            label = step['label'].replace('FC ', 'FC')
            gain, power = step['power'] - power, step['power']
            if key == 'furnace' and label.isdigit() and int(label) < FURNACE_FROM:
                continue
            # Only one site lists the Fire Crystal level of these four, so it stays out
            if key in ('hunters-hut', 'sawmill', 'coal-mine', 'iron-mine') and label == 'FC1':
                continue
            cost = {c['itemId']: c['count'] for c in step.get('cost', [])}
            unknown = set(cost) - set(RESOURCES)
            if unknown:
                raise SystemExit(f'{key} {label}: unknown resource {unknown}')
            cost.update(CORRECTIONS.get((key, label), {}))
            if key == 'furnace':
                needs = furnace_needs(label)
            else:
                needs = [[by_name[p['building']], str(p['level']).replace('FC ', 'FC')] for p in step.get('prerequisites', []) if by_name[p['building']] != key]
                needs = [[b, max(lv, str(FURNACE_FROM), key=int) if b == 'furnace' and lv.isdigit() else lv] for b, lv in needs]
            levels.append([label, [cost.get(r, 0) for r in RESOURCES], step['buildTimeSeconds'], gain, needs])
        out.append({'id': key, 'image': f'images/buildings/{key}.png', 'name': dict(zip(LANGS, names, strict=True)), 'levels': levels})
    lines = []
    for b in out:
        rows = ',\n'.join('    ' + json.dumps(row, separators=(',', ':')) for row in b['levels'])
        head = json.dumps({k: b[k] for k in ('id', 'image', 'name')}, ensure_ascii=False)
        lines.append(f'  {head[:-1]}, "levels": [\n{rows}\n  ]}}')
    text = '{\n"checked": "2026-12-26",\n"columns": ["level", ["meat", "wood", "coal", "iron", "fc", "rfc"], "seconds", "power gained", "needs"],\n"buildings": [\n' + ',\n'.join(lines) + '\n]\n}\n'
    json.loads(text)
    target = Path(__file__).resolve().parent.parent / 'data' / 'buildings.json'
    target.write_text(text, encoding='utf-8')
    print(f'{len(out)} buildings, {sum(len(b["levels"]) for b in out)} levels, {len(text) // 1024} KB')


if __name__ == '__main__':
    main()
