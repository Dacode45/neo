# The fixture book: The Gannet Road

An invented novel of 14 short chapters. It tests the story bible's continuity check. It has 26 planted contradictions and 29 controls. A control looks like a contradiction and is not one. Every name and event was made up for this folder.

## Check it

```
node scripts/fixtures/bible/check.js
```

It prints `quotes ok` when every quote in `gold.json` and in `bible/found/` is in its chapter, every `rev` is current, and the counts are high enough. It needs `bible.js`.

## Change it

1. Edit the chapter in `chapters/`. One `<p>` is one paragraph. `ch-10` ends with an outline ghost whose words are wrong on purpose. The checker must not read them.
2. Correct the facts in `bible/found/<id>.json` by hand, as a careful reader would extract them. Copy each quote exactly.
3. Update `gold.json`.
4. Work out `expected-conflicts.json` again **by hand** from design sections 5 to 7 and 17. Do not copy it from the output of `bible.js`. It is the independent check on that code.
5. Run `node scripts/fixtures/bible/check.js --stamp`. This writes the new revs, then checks.

Do not make a chapter easier because the checker fails on it.

## How it was made

The contradictions were planned first and then written into scenes. The found files were written by hand, not by an AI run. They are not complete, because a real extraction is not complete. `times.csv` gives a time to every chapter. The rules use times only when both chapters have one, so a row for `ch-07` alone would do nothing.

## The expected conflicts

| Conflict | Rule | Why |
|---|---|---|
| `eye_colour` 01/12, certain | R1 | Petra's eyes are grey in 01, 03, 06 and 09, and brown in 12. The narrator says all five. There are two values, so there is one conflict, and its side is the earliest grey. |
| `handedness` 03/11, certain | R1 | Agnes Vane is left-handed and Dorrit Vane is right-handed. `entities.csv` makes them one person. Both are narrator facts. |
| `made_by` 01/12, certain | R1 | Stowe blew the glass in 01, and Ida Corrow blew it in 12. "Old Stowe" in 06 is the same person as "Marrick Stowe", so it is not a third value. |
| `lamp_count` 07/08, possible | R1 | Forty against thirty-six. `ch-07` is the earliest in story time, so it is the side, not `ch-01`. Both sides are speech, so the level is possible. `keys.csv` makes the key known. |
| `duration` 02/08, possible | R1 | The Long Flood lasts 19 days and then three weeks, which is 21. It is backstory, but R1 covers backstory. Both sides are Stowe's claims. |
| `born_in` 01/06, possible | R1 | Skerrow from the narrator, Threlk from Petra. One side is a claim. |
| `level` 06/10, certain | R2 | Nessa falls from 9 to 8. The level 10 in 06 is a plan, so the highest earlier level is 9. The lie in 03 does not count. |
| `age` 03/10, certain | R2 | Aldercott falls from 51 to 48. |
| `alive` 02/12, certain | R3 | Hedda Lisk is dead in 02 and runs a stall in 12. R4 also fits this pair, but one pair gives one conflict. |
| `present` 04/09, possible | R5 | Fenwick dies in 04, and "Old Fen" acts in 09. His part in 07 is earlier in story time. The memory in 08 is `before`. |
| `rank` 03/10, possible | R4 | Captain and then sergeant, with no `becomes`. |
| `owner` 05/13, possible | R4 | The sale in 05 is a `becomes`, so 02/05 is no conflict. In 13 the old owner has the boat again, and no `becomes` is between. |
| `class` 07/01, possible | R4 | **A false alarm that the rule demands.** Nessa has no class at 14 and is a Tidewalker at 26. No sentence says when that changed, so R4 reports it. It is control C29. |
| no key, 01/09, possible | R6 | "Merrick" is one letter away from the alias "Marrick". Side a is the first chapter that uses the name. |

`kind` follows the rule: R1 `value`, R2 `number`, R3 and R5 `death`, R4 `state`, R6 `who`.

This list assumes that these built-in keys have `single = yes`: `eye_colour`, `handedness`, `made_by`, `duration`, `born_in`, `level`, `age`, `alive`, `rank`, `owner`, `class`. The design names the keys but does not give each one's value.

## Why other pairs give nothing

- `held_by`, `location`: section 17.1 takes them out of the rules.
- Stowe's lost fingers are `final`, but the value is `text`. A `text` value takes part in no rule, so R5 does not see a death.
- Linnet Ashby's and Harl Osk's deaths are `before`. Backstory takes part in `fixed` rules only, so R5 does not use them.
- The Red Ice lasts two weeks and then fourteen days. Both are 14 days.
- "His eyes were brown" in 06 and "He was level three as well" in 03 (C22, C23) stand after one named character, and belong to another person. The letter of section 5.2 lets a pattern give them to the named one. Section 7.1 says that the pattern layer covers only what it reads safely, so no conflict is expected.
- "Edric" is near "Edrin", but both are known names. "Ashbys" is near a surname that is not a known name by itself.

The planted items with `rules: false` are for the AI. Their keys are unknown to the rules, or their values are `text`, or they need a world rule.
