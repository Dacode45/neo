# The review fixture: The Winter Post

Invented chapters that test the proofread, the guard and the review. Every name, place and sentence was made up for this folder.

## Check it

```
node scripts/fixtures/review/check.js
```

It prints `gold ok` when every slip, control and quote is in its file, when the slips are the only difference between `proof.html` and `proof-clean.html`, and when each canned fix has its row in `expected.json`. It needs `bible.js`. It does not need `review.js`.

## The files

`proof` (1,474 words, box line left out) has 68 slips and 33 controls. `proof-clean` is the same chapter with no slip. `strong`, `middle` and `weak` are three scenes of known rank. `middle-2` is a later draft of `middle`.

`book.json` lists only `proof`, `strong`, `middle` and `weak`. `proof-clean` and `middle-2` are other states of two chapters. To test a revision, put the text of `middle-2.html` in `middle.html`.

| Kind in `gold.json` | Slips | Note |
|---|---|---|
| `misspelling` | 14 | Three stand in speech: one in curly, one in straight double and one in straight single quotation marks. "becuase" occurs twice. |
| `soundalike` | 14 | Every wrong word is a real word. |
| `apostrophe` | 9 | |
| `punct` | 8 | Four are `fixed`. |
| `capital` | 3 | |
| `doubled` | 3 | All are `fixed`. |
| `join` | 4 | One word split in two, or two words run together. |
| `closing` | 3 | A missing closing mark in the middle of a paragraph. All are `fixed`. |
| `tone` | 2 | A question that ends in a full stop, from a person who is not Bessa. |
| `byhand` | 8 | Each needs another word. The guard must not let a fix through. |

`wrong`, `right` and `text` are plain text, as `NeoBible.plain` gives it. Tags and the placeholder flag are not in them. `wrong` stands once in `proof.html` as whole words. `place` names three slips: one inside `<em>`, one that crosses the end of an `<em>`, and one beside the flag.

The controls are traps of two sorts. Some are words that a proofreader leaves alone: names, invented words, dialect, "Nooo", Bessa's flat questions. The others look like a slip in the same chapter and are right: "quite still", "past noon", "now it was black", "No, no".

## Change it

1. Edit `proof.html` and `proof-clean.html` together, then `gold.json`. Keep the slips in the order of the text.
2. Correct the quotes, the `para` values and the `pre` and `post` values by hand.
3. Work out `expected.json` again **from the design**, sections 5 to 9 and 19. Do not copy it from the output of `review.js`. It is the independent check on that code.
4. Run the check with `--stamp`. This writes the new revs first.

Do not make a chapter easier because the code or the AI fails on it.

## The expected results

`given` holds the inputs that are not files. Put the words of `own` in the library's custom words. `unknown` holds each word of the canned fixes that the `en-US` dictionary lacks, with its first six suggestions. I took those from Hunspell. Every other word of the canned fixes is in the dictionary.

`slip` names the slip of `gold.json` that a row covers. The rows are in no fixed order.

### Fixes

The canned proof file has 29 fixes: 20 good ones, 6 that the guard refuses, 2 with no place, and 1 on a word that the writer kept.

| Fixes | Group | Why |
|---|---|---|
| becuase (twice), leter, recieve, explaned, egde | Sure | Not in the dictionary. The right word is at most 2 edits away and is among the six suggestions. None stands in speech. |
| egde | Sure | Its paragraph has speech in straight marks, but two marks stand before the word, so the speech is closed. The apostrophes of the dialect follow a letter, so none opens a quotation. |
| definately, beleive, compleatly | Check | The same test passes, but each stands in speech. Section 19.3 extends speech to straight double and to single marks. |
| their/there, were/where | Check | Section 19.1 keeps both sets, although "were" is also in a verb set. |
| quite/quiet, form/from | Check | One swap of two neighbours. |
| Its, Companys | Check | The letters stay the same, so the kind is `apostrophe`. This test comes before the word test, so it does not matter that "Companys" is not in the dictionary, or that "its" is a pronoun. |
| she turned | Check | Only the case changes. The pronoun rule of 19.1 is about a swap between two words. |
| her self | Check | The letters stay the same and a space goes. The kind is `join`. |
| the the | Check | `doubled`. Fixed code finds it too. It shows once, as `ai`. |
| Marigold”, | Check | The comma and the mark change places: two marks, with the letters unchanged. Fixed code finds it too, and it shows once. The change starts inside `<em>` and ends outside it. `build` does not see tags, so the row is in the list. `apply: "by hand"` says that `reviewApply` must skip it. |
| same way. | Your call | A full stop becomes a question mark. |
| source `fixed` | Check | Four slips that the canned AI missed: `”,` once, a doubled word, a space before a comma, and a space before a question mark. These rows have no `before`, because the design does not say how many words such a fix takes. Match them by their place in the slip. |

### By hand

| Row | Why |
|---|---|
| He was not a dog who helped | A rewrite. |
| end was number | It adds a word. |
| run ahead | run/ran is a verb set. |
| The ice bent. It | A dash is style. |
| did now move | 19.1 refuses now/not, although it is one letter between two real words and the fix is right. One letter there turns the sentence round. |
| three rows with source `ai` | The proof file lists them under `byhand`. |
| three rows with source `fixed` | The three `closing` slips. |

### Absent and skipped

- "tarrel" is the writer's own word. Without that rule it would be in the Sure group as "barrel", so this row tests the rule.
- "lanthorn" has a `keep` mark.
- "there own" stands in two equal sentences, with the same 32 characters on each side. The finder must not guess.
- "sealing wacks" is not in the chapter. The writer cut the sentence.

`skipped` counts only the last two. The plan defines it as the fixes with no place.

### Passes, grades and habits

- The marks file rules out `p-feeling`, on purpose. The other two passes are open. No note is rewritten, because the read is of the present text.
- `passesAfterRevision` is the result when the text of `middle-2` stands in `middle`. "They can do what they like. It’s their route" is still there, so `p-want` is not ready. Every note of `p-place` is gone, so that pass is ready.
- The states of the notes in `p-feeling` are left out. The design does not say if a ruled pass rules its notes.
- A grade shows the middle of three runs, with the lowest and the highest. `moved` is null, because there is no earlier read.
- `habitCounts` gives `n`, the count of whole words outside box lines. I left `proof` out of the count for "felt", because "felt-lined" can be read as one word or two.
- `mechanics` is left out. It needs the chapter's word count at the time of the proofread, and the proof file has no field for it.

## How the text was made

The clean chapter was written first as a scene, and the slips were then typed into it. They are of the sorts a fast typist makes: neighbours swapped, a homophone, a word dropped in a revision, a short word typed twice, a closing mark forgotten before "she said". One slip is a copied sentence with its mistake copied too. `middle` has three planned faults: nobody wants anything, people and the letter change places unseen, and feelings come with a hedge. It also has good lines, because real drafts do. `weak` has correct sentences and no trouble in them: the crossing is summed up, everyone is kind, and the narrator says what each thing means.

The pages with straight quotation marks stay straight in the clean twin, because quote style is not a slip. No apostrophe slip is planted there. The guard makes a new apostrophe curly, and the result would not match those pages.
