# Driving license question banks

One bank per license category, from the Department of Transport Management's
published collections (Revision Fiscal Year 2082/2083, English):

| File | Source |
| --- | --- |
| `category-b.json`, `signs/b/` | [Category B (car, jeep, delivery van)](https://giwmscdnone.gov.np/media/files/Category%20B%202082-83%20English%20(1)_4bgzjog.pdf) |
| `category-ak.json`, `signs/ak/` | [Category A & K (motorcycle, scooter, moped)](https://giwmscdnone.gov.np/media/files/Category%20AK%202082-83%20English%20(1)_jfsw4vq.pdf) |

The tool only reads these files; nothing is fetched at run time.

## Format

```jsonc
{
  "id": "b",
  "title": "Category B",
  "vehicles": "Car, jeep, delivery van",
  "source": { "title": "…", "publisher": "…", "url": "…" },
  "exam": { "durationMinutes": 30, "passMarks": 60 },
  // the weightage table under "Instructions to offices"
  "sections": [{ "id": "operation", "title": "…", "pool": 130, "questions": 6, "marks": 4 }, …],
  "questions": [{
    "id": 1,                  // the collection's question number
    "section": "operation",
    "question": "Who should be given priority at a zebra crossing?",
    "options": ["bus", "auto-rickshaw", "truck", "pedestrian"],
    "answer": 3,              // index into options: the ticked one
    "image": "signs/b/419.webp",  // optional
    "explanation": "…"        // optional; the collections give none
  }, …]
}
```

Every exam takes `questions` from each section (so 25 questions and 100
marks here) and passes at `passMarks`. Editing a question, fixing a typo or
adding an `explanation` needs no code change; `bank.ts` checks the file on
load and names the first problem, and `exam.test.ts` holds the shipped files
to the collection's shape (500 questions numbered 1–500, four options each,
section sizes equal to the table, a picture for every "this traffic sign"
question). A new picture dropped into `signs/<id>/` is picked up by
`signs-<id>.ts`.

## Regenerating

```sh
python3 extract.py <collection.pdf> b    # or ak
```

Needs poppler (`pdftohtml`, `pdftoppm`) and `cwebp`. The script reads the
PDF's positioned text, so answers come from where the tick sits, and it
refuses to write unless every question has options A–D and one tick and the
section sizes match the weightage table (`WEIGHTAGE` in the script — update
it, `PASS_MARKS` and `DURATION_MINUTES` if a new edition changes them, and
add the new edition's URL to `CATEGORIES`). Sign pictures are cut from a
216 dpi render of the page and saved as WebP.

## What the source gets wrong, and how it is read

- Options are lettered with Cyrillic look-alikes in places (`(а)`, `(с)`,
  once `(г)` for `(d)`); they are read as Latin letters.
- Category B question 251 labels its fourth option `(C)` a second time; it
  is read as D.
- Some lines split a letter from its bracket (`(A` and `)` in different
  fonts) or an apostrophe from its word; they are rejoined by position.
- Category B question 392's tick sits between the A and B columns; the
  answer cells on that page put it in B ("Stop the vehicle" for a yellow
  light), which is what the bank holds. The script prints a note whenever
  the cell positions and the header letters disagree.
- The collections give answers only, no explanations, so the tool shows
  none. Wording is kept as published, typos included.
