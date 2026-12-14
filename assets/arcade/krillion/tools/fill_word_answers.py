"""Fill obvious missing answers into OpenKrillion's pattern word prompts and drop profanity.

The generated bank lists only some of the words that fit a pattern prompt, so a
player who types an everyday word such as PINK for "Name a word that starts with
PIN" is told "no echo". This script checks each pattern prompt against the
wordfreq English word list and adds every common word that fits, tiered by how
frequent it is next to the answers already listed. Added words never get the
top "One in a Krillion" tier, which stays with the bank's own gems.

Build-time only (not loaded by the game):
    python -m venv wf && wf/Scripts/python -m pip install wordfreq
    wf/Scripts/python tools/fill_word_answers.py bank
Rerunning it is safe: added answers carry "added": 1 and are rebuilt each run.
"""
import glob, json, os, re, sys
from wordfreq import top_n_list, zipf_frequency

BANK = sys.argv[1] if len(sys.argv) > 1 else os.path.join(os.path.dirname(__file__), '..', 'bank')
MIN_ZIPF = 2.6          # roughly "a word most adults would recognise"
MAX_ADDED = 120         # per prompt, highest-frequency first
ORDER = ['plankton', 'schooler', 'rare', 'deepcut', 'krillion']
PROFANE = re.compile(r'fuck|shit|cunt|nigg|whore|slut|twat|wank|cocksuck|faggot|motherf|bitch|dickhead|asshole|arsehole|rapist|retard', re.I)

VOWELS = 'aeiou'
PATTERNS = [
    (re.compile(r'^Name a word that starts with ([A-Z]+) and ends with ([A-Z]+)$'),
     lambda m: (lambda w: w.startswith(m[1]) and w.endswith(m[2]) and len(w) > len(m[1]) + len(m[2]) - 1)),
    (re.compile(r'^Name a word that ends in -([A-Z]+)$'),
     lambda m: (lambda w: w.endswith(m[1]) and len(w) > len(m[1]))),
    (re.compile(r'^Name a word that starts with ([A-Z]+)$'),
     lambda m: (lambda w: w.startswith(m[1]) and len(w) > len(m[1]))),
    (re.compile(r'^Name a word containing ([A-Z]+) somewhere in the middle$'),
     lambda m: (lambda w: w.find(m[1], 1) > 0 and not w.endswith(m[1]))),
    (re.compile(r'^Name a (\d+)-letter word that starts with ([A-Z]+)$'),
     lambda m: (lambda w: len(w) == int(m[1]) and w.startswith(m[2]))),
    (re.compile(r'^Name a word that starts with ([A-Z]+) and contains a double ([A-Z]) \(([A-Z]+)\)$'),
     lambda m: (lambda w: w.startswith(m[1]) and m[3] in w)),
    (re.compile(r'^Name a word of (\d+)\+ letters starting with ([A-Z]+) whose only vowel is ([A-Z])$'),
     lambda m: (lambda w: len(w) >= int(m[1]) and w.startswith(m[2]) and all(c == m[3] for c in w if c in VOWELS) and m[3] in w)),
]

def predicate(text):
    for rx, make in PATTERNS:
        m = rx.match(text)
        if m:
            low = [g.lower() if g and not g.isdigit() else g for g in m.groups()]
            return make([m[0]] + low)
    return None

words = [w for w in top_n_list('en', 80000) if w.isalpha() and w.isascii() and len(w) >= 3
         and zipf_frequency(w, 'en') >= MIN_ZIPF and not PROFANE.search(w)]
print(len(words), 'candidate words')

added_total = dropped_total = touched = 0
for path in sorted(glob.glob(os.path.join(BANK, 'shard-*.json'))):
    with open(path, encoding='utf8') as f:
        shard = json.load(f)
    for p in shard.values():
        before = len(p['answers'])
        p['answers'] = [a for a in p['answers'] if not a.get('added') and not PROFANE.search(a['answer'])]
        dropped_total += before - len(p['answers'])
        test = predicate(p['text'])
        if not test:
            continue
        have = {re.sub('[^a-z]', '', x.lower()) for a in p['answers'] for x in [a['answer'], *a.get('aliases', [])]}
        known = sorted((zipf_frequency(a['answer'].lower(), 'en'), ORDER.index(a['tier'])) for a in p['answers'] if a['tier'] in ORDER)
        def tier_for(z):
            scored = [(abs(z - kz), rank) for kz, rank in known if kz > 0]
            rank = min(scored)[1] if scored else 2
            return ORDER[min(rank, 3)]
        extra = [w for w in words if w not in have and test(w)][:MAX_ADDED]
        for w in extra:
            p['answers'].append({'answer': w.capitalize(), 'tier': tier_for(zipf_frequency(w, 'en')), 'added': 1})
        if extra:
            touched += 1; added_total += len(extra)
            p['answers'].sort(key=lambda a: ORDER.index(a['tier']) if a['tier'] in ORDER else 9)
    with open(path, 'w', encoding='utf8', newline='\n') as f:
        json.dump(shard, f, ensure_ascii=False, separators=(',', ':'))
print(f'added {added_total} answers to {touched} prompts; removed {dropped_total} (profanity or earlier additions)')

# Prompts with fewer than 8 curated answers reject most guesses; the daily dive skips them.
THIN = 8
thin = []
for path in sorted(glob.glob(os.path.join(BANK, 'shard-*.json'))):
    with open(path, encoding='utf8') as f:
        for p in json.load(f).values():
            if sum(1 for a in p['answers'] if not a.get('added')) < THIN and len(p['answers']) < 2 * THIN:
                thin.append(int(p['id'][1:]))
with open(os.path.join(BANK, 'index.json'), encoding='utf8') as f:
    index = json.load(f)
index['thin'] = sorted(thin)
with open(os.path.join(BANK, 'index.json'), 'w', encoding='utf8', newline='\n') as f:
    json.dump(index, f, ensure_ascii=False, separators=(',', ':'))
print(len(thin), 'thin prompts listed in index.json')
