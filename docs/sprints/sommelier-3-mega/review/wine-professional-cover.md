# For the wine professional — cover sheet

Thank you for reviewing CELLR's sommelier. The owner's provisional plan (2026-11-24) asks **one independent wine
professional** to review the content. Nothing you see here has been reviewed by a person before; every verdict
column is empty, and nothing counts as reviewed until you sign below.

## What is asked

| #   | Form                                                        | Rows | What you judge                                                                                  |   Estimated time |
| --- | ----------------------------------------------------------- | ---: | ----------------------------------------------------------------------------------------------- | ---------------: |
| 1   | `annotation-review.csv` ([how](annotation-instructions.md)) |   50 | The facts under the sommelier's cards: drink now or keep, window, temperature, decanting, glass |        60–90 min |
| 2   | `knowledge-serving.csv` ([how](knowledge-instructions.md))  |   26 | The serving and decanting rules of thumb                                                        |        20–30 min |
| 3   | `knowledge-windows.csv`                                     |   54 | The estimated drinking windows by style                                                         |        30–45 min |
| 4   | `knowledge-pairings.csv`                                    |   60 | The pairing engine's judgements and its reasons                                                 |        45–60 min |
| 5   | `knowledge-fallback.csv`                                    |   20 | The fallback's most disputed answers, and the AI-written labels                                 |        30–40 min |
|     | **Together**                                                |      |                                                                                                 | **about 3–4½ h** |

**After the paid runs** (only if the owner approves them), three more sheets of the model's own answers, made by the
code in `results/p8-paid/review/` ([how](paid-sheets-instructions.md)):

| #   | Sheet                   | Rows | What you judge                                                         |               Estimated time |
| --- | ----------------------- | ---: | ---------------------------------------------------------------------- | ---------------------------: |
| 6   | `check-removed.csv`     |    - | Every sentence the check removed: rightly or wrongly                   |            about 1 min a row |
| 7   | `check-kept-sample.csv` |  100 | Sentences the check kept: does one hold a claim it should have removed |                    30–45 min |
| 8   | `menu-courses.csv`      |  ~55 | The wine the answer gave each course of 18 menus                       |                    30–45 min |
|     | **Together**            |      |                                                                        | **about 1½–2½ h** (6 varies) |

Use the three words of [criteria.md](criteria.md) (factually wrong, unwarranted certainty, missed nuance). How many
disagreements make a part "not acceptable" is the owner's decision, not yours: just say what you see. When you are
not sure, write "unsure" and why. You may split the work over several sittings.

**Not asked of you:** the user experience (three to five real users do that, `ux-protocol.md`), or writing the
holdout dishes (other people write those, without seeing any result).

## Sign-off (fill in by hand or type)

|                                                          |     |
| -------------------------------------------------------- | --- |
| Name                                                     |     |
| Role / qualification                                     |     |
| Date                                                     |     |
| Forms reviewed (1–5)                                     |     |
| Overall: approved / approved with changes / not approved |     |
| Changes required (if any)                                |     |
| Signature                                                |     |

Nothing in these forms counts as reviewed or approved until this block is filled in and signed.
