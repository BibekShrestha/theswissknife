#!/usr/bin/env python3
"""Turn a Department of Transport Management question collection into a bank.

    python3 extract.py <collection.pdf> <b|ak>

Writes category-<id>.json and signs/<id>/<n>.webp next to this script. Needs
poppler (pdftohtml, pdftoppm) and cwebp on PATH; Python 3.9+, no packages.

The PDF's own layout is the data: pdftohtml -xml gives every text run and
picture with its position, so question text, options A-D, the tick (√) in
the "Correct Answer" columns and the sign picture beside a question are
matched up by where they sit on the page. Nothing is typed by hand.

It refuses to write unless the questions come out numbered 1..N in order,
each with four options and exactly one tick, every picture and tick lands
on a question, and the section sizes equal the weightage table's pools.
"""
import json
import re
import sys
import xml.etree.ElementTree as ET

# The PDFs mix in Cyrillic look-alikes: "(а)" and "(с)" are U+0430 / U+0441.
CYRILLIC = str.maketrans({'а': 'a', 'с': 'c', 'е': 'e', 'о': 'o', 'р': 'p', 'х': 'x', 'у': 'y',
                          'А': 'A', 'В': 'B', 'С': 'C', 'Е': 'E', 'Н': 'H', 'К': 'K', 'М': 'M',
                          'О': 'O', 'Р': 'P', 'Т': 'T', 'Х': 'X'})
MARK = re.compile(r'\(\s*([A-Da-d])\s*\)\.?')
TICK = '√'
ANSWER_X = 600   # the answer columns start right of this (pdftohtml units, 1.5 px/pt)
NUMBER_X = 200   # question numbers sit left of this
HEADER_WORDS = re.compile(r'(?:Q\.\s*No\.?|Q\.\s*N\.?|Question|Correct Answer|S\.N\.)', re.I)
FOOTER_Y = 1160  # page numbers


class Span:
    __slots__ = ('page', 'kind', 'top', 'left', 'width', 'height', 'text', 'bold')

    def __init__(self, page, kind, el, text, bold):
        self.page, self.kind, self.text, self.bold = page, kind, text, bold
        self.top, self.left = int(el.get('top')), int(el.get('left'))
        self.width, self.height = int(el.get('width')), int(el.get('height'))

    @property
    def bottom(self):
        return self.top + self.height

    @property
    def mid(self):
        return self.top + self.height / 2

    @property
    def right(self):
        return self.left + self.width


def norm(s):
    return re.sub(r'\s+', ' ', s).strip()


def read(xml_path):
    pages = []
    for page in ET.parse(xml_path).getroot().iter('page'):
        n = int(page.get('number'))
        spans = []
        for el in page:
            if el.tag == 'text':
                text = ''.join(el.itertext()).translate(CYRILLIC)
                spans.append(Span(n, 'text', el, text, el.find('.//b') is not None))
            elif el.tag == 'image':
                spans.append(Span(n, 'image', el, el.get('src'), False))
        pages.append(spans)
    return pages


def heading(s):
    """A section heading: large type, left side, names a knowledge area."""
    t = norm(s.text)
    if s.kind != 'text' or s.height < 20 or s.left > 300 or t.startswith('('):
        return None
    if '....' in t:
        return None
    if re.match(r'instructions to offices', t, re.I):
        return 'end'
    if re.search(r'knowledge', t, re.I):
        return t
    return None


def join(line):
    text = ''
    for k, s in enumerate(line):
        if k and line[k - 1].right < s.left - 2:
            text += ' '
        text += s.text
    return norm(text)


def column_centres(spans):
    """x centre of the A-D answer columns, from the table header."""
    cols = {}
    for s in spans:
        t = norm(s.text)
        if s.kind != 'text' or s.left < ANSWER_X - 30 or not re.fullmatch(r'[A-D](?: +[A-D])*', t):
            continue
        letters = t.split(' ')
        if len(letters) == 1:
            cols[letters[0]] = s.left + 6
        else:
            step = s.width / len(letters)
            for i, c in enumerate(letters):
                cols[c] = s.left + step * (i + 0.5)
    return cols


def extract(xml_path):
    pages = read(xml_path)
    sections, questions = [], []
    ticks, numbers, images = [], [], []
    state = {'started': False, 'ended': False}

    def section_now():
        return len(sections) - 1

    for spans in pages:
        if state['ended']:
            break
        heads = sorted(((s, heading(s)) for s in spans if heading(s)), key=lambda h: h[0].top)
        if not state['started'] and not any(h != 'end' for _, h in heads):
            continue
        state['started'] = True
        end_top = min([s.top for s, h in heads if h == 'end'], default=FOOTER_Y)
        if end_top < FOOTER_Y:
            state['ended'] = True
        cols = column_centres(spans)
        body = [s for s in spans if s.top < min(end_top, FOOTER_Y)]
        # events in reading order: section headings and lines of question text
        events = [(s.top, 'head', h) for s, h in heads if h != 'end' and s.top < end_top]
        first_head = min([t for t, _, _ in events], default=None)

        for s in body:
            if s.kind == 'image':
                images.append(s)
            elif TICK in s.text:
                ticks.append((s, cols))
            elif s.left < NUMBER_X and re.fullmatch(r'\d{1,3}\.?', norm(s.text)) and \
                    not any(abs(h.mid - s.mid) < 10 for h, _ in heads):
                numbers.append((s, int(norm(s.text).rstrip('.'))))

        tick_spans = [s for s in body if s.kind == 'text' and TICK in s.text]
        marks = [s.left for s in body if s.kind == 'text' and s.left >= 580 and (TICK in s.text or (
            not norm(s.text) and s.width <= 6 and any(abs(t.mid - s.mid) <= 6 for t in tick_spans)))]
        answer_x = min(marks, default=ANSWER_X + 5) - 5
        texts = [s for s in body if s.kind == 'text' and s.left < answer_x
                 and not (s.left < NUMBER_X and re.fullmatch(r'\d{1,3}\.?', norm(s.text)))
                 and not HEADER_WORDS.fullmatch(norm(s.text))
                 and norm(s.text) and not heading(s) and (first_head is None or s.top > first_head)]
        texts.sort(key=lambda s: (s.mid, s.left))
        lines = []
        for s in texts:
            if lines and abs(sum(o.mid for o in lines[-1]) / len(lines[-1]) - s.mid) <= 6:
                lines[-1].append(s)
            else:
                lines.append([s])
        for line in lines:
            line.sort(key=lambda s: s.left)
            events.append((min(s.top for s in line), 'line', line))
        events.sort(key=lambda e: (e[0], e[1] != 'head'))

        for _, kind, value in events:
            if kind == 'head':
                sections.append({'title': value})
                continue
            add_line(questions, value, section_now())

    return sections, questions, ticks, numbers, images


def new_question(questions, section):
    q = {'section': section, 'stem': [], 'options': [], 'pieces': [], 'tail': []}
    questions.append(q)
    return q


def add_line(questions, line, section):
    # typos in the source: a Cyrillic "(г)" and a second "(C)" where "(D)" belongs
    text = join(line).replace('(г)', '(d)')
    weight = sum(len(norm(s.text)) for s in line) or 1
    bold = sum(len(norm(s.text)) for s in line if s.bold) * 2 > weight
    cur = questions[-1] if questions else None
    have = len(cur['options']) if cur else 0
    # A bold line after a complete set of options (or after a section
    # heading) starts the next question; plain text continues the last option.
    piece = (line[0].page, min(s.top for s in line), max(s.bottom for s in line))
    starts_options = MARK.match(text) and MARK.match(text).group(1).upper() == 'A'
    if cur is None or cur['section'] != section or (have == 4 and bold):
        cur = new_question(questions, section)
        have = 0
    elif have == 4 and starts_options and cur['tail']:
        # Some stems are not set in bold: plain lines after option D that are
        # followed by "(A)" were the next question, not more of option D.
        tail = cur['tail']
        cur['options'][3] = cur['options'][3][:len(cur['options'][3]) - len(' '.join(t for t, _ in tail))].strip()
        cur['pieces'] = [p for p in cur['pieces'] if p not in [p for _, p in tail]]
        cur = new_question(questions, section)
        cur['stem'] = [t for t, _ in tail]
        cur['pieces'] = [p for _, p in tail]
        have = 0
    elif have == 4 and not starts_options:
        cur['tail'].append((text, piece))
    cur['pieces'].append(piece)
    # Option markers count only in sequence, so "(c) Both (a) and (b)" stays one option.
    cuts = []
    for m in MARK.finditer(text):
        n = have + len(cuts)
        if n < 4 and (m.group(1).upper() == 'ABCD'[n] or (n == 3 and m.group(1).upper() == 'C' and not re.search(r'\(\s*[dD]\s*\)', text[m.end():]))):
            cuts.append(m)
    pre = text[:cuts[0].start()] if cuts else text
    pre = pre.strip()
    if pre:
        if cur['options']:
            cur['options'][-1] = (cur['options'][-1] + ' ' + pre).strip()
        else:
            cur['stem'].append(pre)
    for k, m in enumerate(cuts):
        stop = cuts[k + 1].start() if k + 1 < len(cuts) else len(text)
        cur['options'].append(text[m.end():stop].strip())

def owner(questions, page, mid):
    best, dist = None, float('inf')
    for qi, q in enumerate(questions):
        for p, t, b in q['pieces']:
            if p == page:
                d = 0 if t - 6 <= mid <= b + 6 else min(abs(mid - t), abs(mid - b))
                if d < dist:
                    best, dist = qi, d
    return best, dist


def assemble(xml_path):
    sections, questions, ticks, numbers, images = extract(xml_path)
    problems = []
    for q in questions:
        q.update(answer=None, number=None, image=None)
    for s, n in numbers:
        qi, d = owner(questions, s.page, s.mid)
        if qi is None or d > 40:
            problems.append(f'number {n} (p{s.page}): no question beside it')
        elif questions[qi]['number'] not in (None, n):
            problems.append(f'numbers {questions[qi]["number"]} and {n} on one question (p{s.page})')
        else:
            questions[qi]['number'] = n
    for s, cols in ticks:
        qi, d = owner(questions, s.page, s.mid)
        x = s.left + s.width / 2
        by_header = min(cols, key=lambda c: abs(cols[c] - x)) if cols else None
        cells = cell_columns(s.page)
        by_cells = 'ABCD'[min(range(4), key=lambda i: abs(cells[i] - x))] if cells else None
        letter = by_cells or by_header
        if by_cells and by_header and by_cells != by_header:
            # The cells are the surer guide; say so, so a person can look.
            print(f'note: tick p{s.page} y{s.top} read as {by_cells} from the answer cells (the header columns say {by_header})', file=sys.stderr)
        if qi is None or d > 40:
            problems.append(f'tick p{s.page} y{s.top}: no question beside it')
        elif questions[qi]['answer']:
            problems.append(f'question {questions[qi]["number"]}: two ticks')
        else:
            questions[qi]['answer'] = letter
    for s in images:
        qi, d = owner(questions, s.page, s.mid)
        if qi is None or d > 60:
            problems.append(f'image p{s.page} y{s.top}: no question beside it')
        elif questions[qi]['image']:
            problems.append(f'question {questions[qi]["number"]}: two images')
        else:
            questions[qi]['image'] = s
    for i, q in enumerate(questions):
        label = q['number'] or f'#{i + 1}'
        if q['number'] != i + 1:
            problems.append(f'question #{i + 1} is numbered {q["number"]}: {" ".join(q["stem"])[:60]}')
        if len(q['options']) != 4 or not all(q['options']):
            problems.append(f'question {label}: options {q["options"]}')
        if not q['stem']:
            problems.append(f'question {label}: no question text')
        if not q['answer']:
            problems.append(f'question {label}: no tick')
    return sections, questions, problems


PAGES = {}


def cell_columns(page):
    """Centres of the A-D answer cells, from the blank placeholders the PDF
    draws in every answer row (a tick's own trailing space excluded)."""
    spans = PAGES[page - 1]
    ticks = [o for o in spans if o.kind == 'text' and TICK in o.text]
    xs = sorted(o.left + o.width / 2 for o in spans
                if o.kind == 'text' and o.left >= ANSWER_X - 30 and not norm(o.text) and o.width <= 6
                and not any(abs(o.left - t.right) <= 2 and abs(o.mid - t.mid) <= 6 for t in ticks))
    groups = []
    for x in xs:
        if groups and x - groups[-1][-1] <= 12:
            groups[-1].append(x)
        else:
            groups.append([x])
    groups = [g for g in groups if len(g) >= 2]
    if len(groups) != 4:
        return None
    return [sum(g) / len(g) for g in groups]


# The weightage table under "Instructions to offices" (identical in both
# collections): area, questions in the pool, questions per exam, marks each.
WEIGHTAGE = [
    ('operation', 'Knowledge Related to Vehicle Operation', 130, 6, 4),
    ('law', 'Knowledge of Vehicle Laws', 90, 5, 4),
    ('mechanical', 'Technical and Mechanical Knowledge of Vehicles', 80, 3, 4),
    ('pollution', 'Conceptual Knowledge of Environmental Pollution', 30, 2, 4),
    ('accident', 'Knowledge on Accident Awareness', 60, 3, 4),
    ('signals', 'Knowledge of Traffic Signals', 110, 6, 4),
]
PASS_MARKS = 60        # "a minimum of 60 marks to pass the written examination"
DURATION_MINUTES = 30  # "The duration of the written examination shall be 30 minutes"

CATEGORIES = {
    'b': {
        'title': 'Category B',
        'vehicles': 'Car, jeep, delivery van',
        'source': 'https://giwmscdnone.gov.np/media/files/Category%20B%202082-83%20English%20(1)_4bgzjog.pdf',
    },
    'ak': {
        'title': 'Category A & K',
        'vehicles': 'Motorcycle, scooter, moped (A); scooter, moped (K)',
        'source': 'https://giwmscdnone.gov.np/media/files/Category%20AK%202082-83%20English%20(1)_jfsw4vq.pdf',
    },
}


def tidy(text):
    text = norm(text)
    text = re.sub(r'^\)\s*', '', text)          # a ")" orphaned from its "(D"
    text = re.sub(r'\s+([?,.;:])', r'\1', text)
    return text


def main():
    import os
    import subprocess
    import tempfile
    if len(sys.argv) != 3 or sys.argv[2] not in CATEGORIES:
        sys.exit('usage: extract.py <collection.pdf> <b|ak>')
    pdf_path, cat = sys.argv[1:]
    out_dir = os.path.dirname(os.path.abspath(__file__))
    work = tempfile.mkdtemp()
    xml_path = os.path.join(work, 'collection.xml')
    subprocess.run(['pdftohtml', '-xml', '-q', '-fmt', 'png', pdf_path, xml_path[:-4]], check=True)
    PAGES.update(enumerate(read(xml_path)))
    sections, questions, problems = assemble(xml_path)
    if len(sections) != len(WEIGHTAGE):
        problems.append(f'{len(sections)} sections, the weightage table has {len(WEIGHTAGE)}')
    for i, (_, title, pool, _, _) in enumerate(WEIGHTAGE):
        got = sum(1 for q in questions if q['section'] == i)
        if got != pool:
            problems.append(f'section {i + 1} ({title}) has {got} questions, the table says {pool}')
    if problems:
        sys.exit('refusing to write:\n' + '\n'.join(problems))

    sign_dir = os.path.join(out_dir, 'signs', cat)
    os.makedirs(sign_dir, exist_ok=True)
    for name in os.listdir(sign_dir):
        os.remove(os.path.join(sign_dir, name))
    out = []
    for q in questions:
        item = {
            'id': q['number'],
            'section': WEIGHTAGE[q['section']][0],
            'question': tidy(' '.join(q['stem'])),
            'options': [tidy(o) for o in q['options']],
            'answer': 'ABCD'.index(q['answer']),
        }
        img = q['image']
        if img:
            # pdftohtml works at 108 dpi; render at 216 and cut the picture out
            pad = 3
            png = os.path.join(sign_dir, f'{q["number"]}')
            subprocess.run(['pdftoppm', '-r', '216', '-f', str(img.page), '-l', str(img.page), '-singlefile',
                            '-x', str(2 * (img.left - pad)), '-y', str(2 * (img.top - pad)),
                            '-W', str(2 * (img.width + 2 * pad)), '-H', str(2 * (img.height + 2 * pad)),
                            '-png', pdf_path, png], check=True)
            subprocess.run(['cwebp', '-quiet', '-q', '85', '-m', '6', png + '.png', '-o', png + '.webp'], check=True)
            os.remove(png + '.png')
            item['image'] = f'signs/{cat}/{q["number"]}.webp'
        out.append(item)

    meta = CATEGORIES[cat]
    bank = {
        'id': cat,
        'title': meta['title'],
        'vehicles': meta['vehicles'],
        'source': {
            'title': norm(' '.join(s.text for s in PAGES[0] if s.kind == 'text' and s.height > 30 and s.top < 400 and norm(s.text))),
            'publisher': 'Department of Transport Management, Government of Nepal',
            'url': meta['source'],
        },
        'exam': {'durationMinutes': DURATION_MINUTES, 'passMarks': PASS_MARKS},
        'sections': [{'id': sid, 'title': title, 'pool': pool, 'questions': n, 'marks': marks}
                     for sid, title, pool, n, marks in WEIGHTAGE],
        'questions': out,
    }
    with open(os.path.join(out_dir, f'category-{cat}.json'), 'w', encoding='utf-8') as f:
        json.dump(bank, f, ensure_ascii=False, indent=1)
        f.write('\n')
    print(f'{cat}: {len(out)} questions, {sum(1 for q in out if "image" in q)} images', file=sys.stderr)


if __name__ == '__main__':
    main()
