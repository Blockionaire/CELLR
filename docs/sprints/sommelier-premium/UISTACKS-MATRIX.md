# UI Stacks · component matrix for Sommelier Premium

UI Stacks (`https://uistacks.dev`) was used as a design reference, as the brief asks. **No source was taken
over**: not from the Pro components (proprietary, never published here, not bought) and not from the free MIT
ones (none was needed: every part is built on CELLR's own primitives). No new runtime dependency.

Licence position, as read on the site's licence page during the preflight of this sprint (2026-12-14): the free
components are MIT; the Pro components may not be redistributed. The page says nothing about using a component
as visual inspiration for an own implementation; this sprint treats that as the brief does (inspiration only,
own code, own tokens) and records it here as an **owner point to confirm**, not as a settled licence fact.

The URLs are the ones already recorded in `docs/sprints/redesign-2/REFERENCE-REGISTER.md` (phase 1d). Parts for
which no UI Stacks page was consulted say so.

| Part of the screen          | Reference (UI Stacks)                | Tier       | Interaction taken as an idea                      | In CELLR                                                                                                                  | Built with                                                   |
| --------------------------- | ------------------------------------ | ---------- | ------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------ |
| Start screen: greeting      | `/components/welcome-composer`       | Pro        | A greeting and the input as one opening           | Greeting by name and part of the day (Home's own `Greeting`), the question box docked below                               | `features/sommelier/premium/start-screen.tsx`, own code      |
| Start screen: ways to begin | `/components/starter-cards`          | Pro        | First questions offered as cards                  | Four or five cards; each asks an existing example question; one follows from the cellar (a wine at the end of its window) | Own code; `rounded-card`, `ring-hairline`, `.reveal`         |
| Follow-up questions         | `/components/suggestions`            | Pro        | Follow-ups as chips                               | Unchanged from Interactive UX 1.0 (the plan's quick answers, "Waarom deze wijn?")                                         | Existing `Chip`, existing code                               |
| Answer with a wine card     | `/components/product-answer`         | Pro        | An answer whose subject is a card                 | Unchanged cards (Interactive UX and Polish); around them the answer is editorial type under the sommelier's name          | Existing cards; new `Byline`                                 |
| Waiting                     | `/components/thinking-state`         | Pro        | Steps of reasoning                                | **Not followed.** The backend reports no steps; the wait is three dots, the name, and a second line after 8 s             | Existing `Waiting`                                           |
| Progress                    | `/components/generation-progress`    | Free (MIT) | A progress bar                                    | **Not used.** Nothing reports progress, so a bar would be invented                                                        | Nothing                                                      |
| Back to the newest message  | `/components/jump-to-latest`         | Pro        | A button that appears when the end is out of view | A round button above the question box, only while the end is out of view; smooth unless reduced motion                    | Own code, `IntersectionObserver`                             |
| Question box                | `/components/prompt-composer-docked` | Pro        | The input stays at the foot                       | Docked at the foot of the pane on a desktop (0 px movement when a card opens), above the tab bar on a phone, as before    | Own code; CSS `sticky`                                       |
| History panel, list, search | none consulted                       | n/a        | n/a                                               | Panel beside the chat, groups by day, search with the words marked                                                        | Own code on `Menu`, `ConfirmSheet`, `Skeleton`, `Button`     |
| History on a phone          | none consulted                       | n/a        | n/a                                               | The app's own `Sheet`                                                                                                     | Existing `Sheet` (two fixes for a sheet opened from a sheet) |

## Motion

| Moment                          | What moves                                               | Meaning (design-system-2.css) | Reduced motion                                           |
| ------------------------------- | -------------------------------------------------------- | ----------------------------- | -------------------------------------------------------- |
| Start screen opens              | Greeting, then the cards one after the other (`.reveal`) | arrive                        | No movement (the global rule takes durations to nothing) |
| A new answer                    | Its parts rise in (`.reveal`), as before                 | arrive                        | No movement                                              |
| An answer read from the history | Nothing: it is simply there                              | none                          | n/a                                                      |
| Card, planner, timeline         | Unchanged (`Disclosure`)                                 | move                          | State changes at once (`REDUCED_PANEL`)                  |
| Row hover and press, send       | Tone and a 1 to 2 % scale                                | respond                       | No transform                                             |
| History sheet                   | The existing sheet's slide                               | move                          | Existing rule                                            |
| Jump to latest                  | Smooth scroll                                            | move                          | Instant                                                  |

Nothing decorative moves: no gradients in motion, no glow, no animated background, no typing effect and no
invented reasoning or tool steps.
