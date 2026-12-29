# Source rights register

One entry per external source, and one decision **per intended use**. This is an engineering record of evidence and
open questions. **It is not legal advice, and nothing in it clears a source.** The only thing that changes what people
see is a provider row in the database (`rights_status`, `search_scope`), set by the owner through
`admin_catalog_provider_rights` with evidence. No sentence here, and no model, changes that.

Status words: **verified** = evidence on file covers this use · **unverified** = not established; isolated pilot use
only · **blocked** = must not be used until a named question is answered in writing.

Evidence was read from the sources' own public pages on **2026-11-13**. Quotes are short and verbatim. "Not found"
means the page was read and does not say it. Re-read every page before any real import or enablement.

---

## 1. X-Wines

|                    |                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Provider id        | `xwines`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| Source             | <https://github.com/rogerioxavier/X-Wines> (README, LICENSE); article <https://doi.org/10.3390/bdcc7010020>                                                                                                                                                                                                                                                                                                                                                                                          |
| Claimed licence    | CC0 1.0 Universal (the repository's `LICENSE` file). The README itself names no licence.                                                                                                                                                                                                                                                                                                                                                                                                             |
| What CELLR holds   | `XWines_Full_100K_wines.csv` (100,646 wines), in an isolated local evaluation folder outside Git. SHA-256 `eac2d812…4662cc`, equal to the authors' `INFO_Hashing.txt`. Retrieved 2026-11-13 from the authors' Drive folder linked in the README. Since 2026-11-25 also `XWines_Full_21M_ratings.csv` (21,013,536 ratings) from the same folder, checksum-verified (§1b), outside Git; CELLR keeps only aggregates per wine and vintage from it. User files and label images were **not** downloaded. |
| Database state     | Production: not yet registered (ACTIVATION.md B3–B4). Staging: `rights_status = unverified`, `search_scope = pilot`.                                                                                                                                                                                                                                                                                                                                                                                 |
| **Overall status** | **Commercial permission for records and ratings recorded in §1b** (owner, 2026-11-25); A3.1–A3.5 confirmed by the owner on 2026-11-29 (§1b). The CC0 analysis below still describes the public licence on its own                                                                                                                                                                                                                                                                                    |

### Evidence

| Topic                 | Quote / finding                                                                                                                                                                              | Where                |
| --------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------- |
| Licence               | The LICENSE file is "CC0 1.0 Universal".                                                                                                                                                     | repository `LICENSE` |
| Commercial use        | Waiver "for any purpose whatsoever, including without limitation commercial, advertising or promotional purposes".                                                                           | CC0 §2               |
| Database rights       | The waived rights include "database rights (such as those arising under Directive 96/9/EC…)" — the **affirmer's own**.                                                                       | CC0 §1(vi)           |
| Other people's rights | "Affirmer disclaims responsibility for clearing rights of other persons that may apply to the Work or any use thereof".                                                                      | CC0 §4(c)            |
| Warranty              | "Affirmer offers the Work as-is and makes no representations or warranties of any kind".                                                                                                     | CC0 §4(b)            |
| Origin                | "Data were collected on the open Web in 2022 and pre-processed for wider free use."                                                                                                          | README               |
| Purpose stated        | "a preprocessed, consistent, and open data alternative for general use by softwares, especially in educational processes and research".                                                      | README               |
| Citation              | "If you publish material based on X-Wines dataset obtained from this or another repository, then, in your references the paper below must be mandatorily cited."                             | README               |
| Source websites       | **Not found** in the README or LICENSE. The article page could not be opened from this environment (HTTP 403), so what it says about the websites, the method and their terms is **unread**. | —                    |
| No endorsement        | Not found (CC0 has no such clause; trademark rights are not waived, CC0 §4(a)).                                                                                                              | —                    |

### Decision per use

| Intended use                               | Status              | Why                                                                                                                                                                                                     |
| ------------------------------------------ | ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Download and evaluate in isolation         | **done**            | Published for download under CC0 by its authors; held locally, checksum-verified, outside Git and outside any hosted database.                                                                          |
| Store the dataset in CELLR's production DB | **permitted (§1b)** | By the owner's written permission for commercial use (§1b), not by CC0 alone; §1b's terms (A3.1–A3.5) confirmed by the owner                                                                            |
| Display records to consumers               | **permitted (§1b)** | Same permission; the citation is given centrally on `/about/ratings`                                                                                                                                    |
| Combine / enrich with other providers      | **unverified**      | Same question.                                                                                                                                                                                          |
| Pass records to a model for inference      | **unverified**      | Not used: no X-Wines field is sent to any model anywhere in CELLR.                                                                                                                                      |
| Train or fine-tune on the dataset          | **out of scope**    | Not done, not planned.                                                                                                                                                                                  |
| Keep derived fields after a withdrawal     | **confirmed (§1b)** | Switching the source off hides records and ratings at once, but wines people added from a record keep the details they copied; A3.4, confirmed by the owner from the owner's own documents (2026-11-29) |

Fields used in the pilot: wine id, wine name, winery name, type, country code, region, grapes, ABV, "elaborate" and the
listed vintages. **Never read:** users, websites, food pairings, body, acidity, label images. Ratings are read since the ratings sprint, as aggregates per wine and vintage only (§1b). A listed
vintage is the dataset's statement, not proof the producer released that year; nothing in CELLR treats it as such.

Proposed credit, **if** it is ever cleared: _"X-Wines dataset — de Azambuja, Morais & Filipe (2023), Big Data Cogn.
Comput. 7(1):20, doi:10.3390/bdcc7010020 (CC0 1.0). Names normalised and types mapped by CELLR."_

### Open questions (for the authors; draft in `emails/x-wines-authors.md`)

- X1. Which websites was the data collected from, and how?
- X2. Were those sites' terms checked, or permission obtained? Is any third-party contract or database right known to
  restrict commercial use of the identity fields?
- X3. Does CC0 cover every version (Test, Slim, Full)?
- X4. Is the "mandatory" citation a condition or a request, for an app that publishes no paper?
- X5. Is any attribute text taken verbatim from a source site?
- X6. Is there an authoritative list of source attributions, and a contact for takedown requests?

### 1b. Permission for commercial use: records and ratings (recorded 2026-11-25)

**Status: permission received, as stated by the owner in writing to this project** (sprint brief and the owner's
GO of 2026-11-25). The written permission itself is **not in this repository**, because it may contain names and
addresses. The owner keeps it, and the database's rights evidence refers to it without quoting it.

| Term                                    | As recorded                                                                                                                                                                                                                                                   |
| --------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Uses permitted                          | **Commercial use** of the X-Wines dataset **and its ratings** in CELLR: storing them, showing them to consumers, and showing derived aggregates (ratings per wine and vintage)                                                                                |
| Files covered                           | The X-Wines Full set: `XWines_Full_100K_wines.csv` and `XWines_Full_21M_ratings.csv` (both checksums below). Labels are not covered and not used                                                                                                              |
| Attribution                             | **Central**: one information page with the source credit and the rating method (`/about/ratings`). **Not** required on every wine card. The authors' requested citation of the paper is given there, and on the public `/sources` page, which needs no switch |
| Original                                | Kept by the owner outside the repository. The database evidence reads: _"Written permission for commercial use of the X-Wines dataset and ratings, received by the owner (owner's records, 2026-11-25); SOURCE_RIGHTS_REGISTER.md §1b"_                       |
| Grantor, withdrawal, third-party rights | Confirmed by the owner on 2026-11-29 from the owner's own documents (A3.1–A3.5 below); not reproduced here. CELLR handles a withdrawal with `admin_catalog_provider_disable`, which hides everything at once                                                  |

**A3: the terms checked against the original** (owner's decision of 2026-11-28: nothing is filled in from assumptions;
the original stays outside the repository). On 2026-11-29 the owner confirmed every line personally, on the basis of the
owner's own documents; what they say is not reproduced here:

| #    | To check in the original                                                                                                       | Why it matters for milestone 1                                                                        | Recorded                                                          |
| ---- | ------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------- |
| A3.1 | **Who granted it, and in what capacity** (for example an author of the dataset, on behalf of all authors or of an institution) | Whether the grantor could grant commercial use of the whole dataset and its ratings                   | confirmed by the owner from the owner's own documents, 2026-11-29 |
| A3.2 | **Withdrawal or takedown:** can it be withdrawn, with what notice, and what must happen then                                   | CELLR's answer is `admin_catalog_provider_disable` (hides everything at once); whether that is enough | confirmed by the owner from the owner's own documents, 2026-11-29 |
| A3.3 | **Third-party rights:** does it address the sites the data came from or the EU database right (CC0 §4(c) excludes them)        | Whether the permission covers them or the risk stays with CELLR                                       | confirmed by the owner from the owner's own documents, 2026-11-29 |
| A3.4 | **Copied details after a withdrawal:** may wines people added from an X-Wines record keep the details they copied              | Switching the source off does not remove those copies (ACTIVATION.md rollback table)                  | confirmed by the owner from the owner's own documents, 2026-11-29 |
| A3.5 | **The scope as relayed above** (uses, files, central attribution) matches the original                                         | B4's payload and the evidence line rest on it                                                         | confirmed by the owner from the owner's own documents, 2026-11-29 |

A short legal confirmation of A3.1–A3.4 was advised. A3 is complete when the owner has checked every line against the
original; a line that contradicts §1b stops B4 until the owner decides.

**A3 status (2026-11-29): complete.** The owner confirmed every line on the basis of the owner's own documents, without
contradiction to §1b; those documents stay with the owner, outside this public repository. The evidence line of
§1b is final and is the one B4 quotes. No separate legal confirmation is recorded here (advised above, not required for
B4).

**Staging (2026-12-04, owner's GO):** the same rights mirrored one-to-one to the staging project, for the owner test
session: the same dataset (X-Wines 1.0 2023-01, 100,646 records, identical external ids), used inside CELLR only, so
§1b covers it. Logged there by `admin_catalog_provider_rights`; `search_scope` `public` on staging only.

**What changes in the database, and when:** nothing from this register. The owner sets the provider's rights
(`verified`, `commercial_use`, `may_display_ratings`) with the logged `admin_catalog_provider_rights` step,
quoting the evidence line above, in `docs/sprints/ratings/ACTIVATION.md` B4 (the payload is written out there).

**What CELLR checked itself (2026-11-25).**

- The ratings file was downloaded from the authors' folder. `XWines_Full_21M_ratings.zip` SHA-256 `a413529d…10f71ac`
  and `XWines_Full_21M_ratings.csv` SHA-256 `847fb491…2ded2` are both equal to the authors' `INFO_Hashing.txt`. The
  file is kept outside Git.
- The authors' own requirement still applies: the README and `INFO_Hashing.txt` say the paper must be cited ("Paper
  below must be mandatory cited in publications that make use of this dataset"). The central information page
  (PR 3) gives that citation. This fits the owner's statement: one central credit, not one per card.
- CC0 §4(c) still disclaims third-party rights. Whether the permission covers them is the question in the table
  above.

**Ratings: what CELLR stores.** Only aggregates per X-Wines wine and vintage: count, sum, distribution, and first
and last date. No individual rating and no X-Wines user id is stored in any database. The importer replaces user ids
with a keyed hash that exists only in memory, and only while it runs (`docs/sprints/ratings/DESIGN.md` §2).

---

## 2. Liv-ex LWIN

|                    |                                                                                                                                                                                           |
| ------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Provider id        | `lwin`                                                                                                                                                                                    |
| Source             | <https://www.liv-ex.com/lwin/>, <https://www.liv-ex.com/lwin-creative-commons-licence/>                                                                                                   |
| Claimed licence    | "Creative Commons" on the LWIN pages; the licence page's text never names a version — "CC BY 4.0" appears only as the target of its links.                                                |
| What CELLR holds   | **Nothing.** No LWIN file was requested, downloaded or opened. The download sits behind a registration form, which was not submitted.                                                     |
| Database state     | never registered in production. Static assessment: `rights_status = blocked`, nothing may be stored or shown.                                                                             |
| Adapter            | written against an **assumed** column layout (`lwin-assumed-layout-v0`), tested only on CELLR's own fictitious fixture; `layoutVerified = false`, so the import tool refuses a real file. |
| **Overall status** | **blocked**                                                                                                                                                                               |

### Evidence

| Topic                                | Quote / finding                                                                                                                                                                                                                                                                                                                                                                | Where                                     |
| ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------- |
| Licence                              | "It's free to download, and always will be under the Creative Commons licence."                                                                                                                                                                                                                                                                                                | `/lwin/`                                  |
| Sharing                              | "Share — copy and redistribute the material in any medium or format."                                                                                                                                                                                                                                                                                                          | `/lwin-creative-commons-licence/`         |
| Commercial use                       | "Adapt — remix, transform, and build upon the material for any purpose, even commercially."                                                                                                                                                                                                                                                                                    | same                                      |
| Attribution                          | "You must give appropriate credit, provide a link to the license, and indicate if changes were made." A Liv-ex-specific wording: **not found**.                                                                                                                                                                                                                                | same                                      |
| No endorsement                       | "…but not in any way that suggests the licensor endorses you or your use."                                                                                                                                                                                                                                                                                                     | same                                      |
| Which licence, whose, covering what  | **Not found**: the visible text names no version, no licensor and no definition of "the material".                                                                                                                                                                                                                                                                             | same                                      |
| Website terms, scope                 | "these Terms apply to any functionality or Content which is provided free of charge."                                                                                                                                                                                                                                                                                          | `/website-terms-of-use/` cl. 1.3          |
| Website terms, AI                    | "data may not be used whether directly or indirectly for the purposes of training, developing or enhancing any artificial intelligence, machine learning tool or model or algorithm."                                                                                                                                                                                          | same, cl. 11.3                            |
| Website terms, storing               | "You do not have any right to sub-license, copy, download, store, distribute, sell or otherwise make any Content, information or data available via the Site to third parties… without our prior written permission".                                                                                                                                                          | same, cl. 11.4                            |
| Membership, scope                    | The data service "may include… valuations, indices, product codes, charts"; licence "solely for your own, internal, non-commercial activities".                                                                                                                                                                                                                                | `/liv-ex-membership-terms/` cl. 9.1, 9.3  |
| Membership, AI                       | "If you require a licence to use the Liv-ex property in any artificial intelligence, machine learning tool or model or algorithm please contact your Account Manager."                                                                                                                                                                                                         | same, cl. 9.9.1                           |
| Membership, products                 | Not to "create… another product which uses any of the data made available through the Liv-ex property".                                                                                                                                                                                                                                                                        | same, cl. 9.19.4                          |
| Name and marks                       | "not to use the mark LIV-EX… or imply any association with or endorsement by Liv-ex".                                                                                                                                                                                                                                                                                          | same, cl. 37.4                            |
| Consumers                            | "we do not provide services to consumers".                                                                                                                                                                                                                                                                                                                                     | both terms, cl. 1.5                       |
| Which terms govern the LWIN download | **Not found.** Neither set of terms contains the words "Creative Commons"; the licence page refers to neither set of terms. Neither carves LWIN out.                                                                                                                                                                                                                           | all three                                 |
| Open vs paid                         | "the most comprehensive open source database available to the industry"; "our online matching tool, available exclusively to Liv-ex members".                                                                                                                                                                                                                                  | `/lwin/`, `/contact-faqs/`                |
| Code structure                       | "LWINs are unique 7, 11, 16 or 18-digit codes. The 7-digit code refers to the wine itself… The longer codes include information about the vintage, bottle and pack size." Examples: `12345672012`; `1234567201200750` ("2012, 750ml bottle size"); `123456720121200750` ("2012, 12 bottles of 750ml"); "All bottle sizes are expressed in millilitres in a five-digit format." | `/contact-faqs/` (read and checked twice) |
| Non-vintage coding                   | **Not found** on the public pages.                                                                                                                                                                                                                                                                                                                                             | —                                         |

The conflict in one line: the LWIN pages say Creative Commons, commercial adaptation allowed; the website and
membership terms say no storing, no products built on the data, no AI use, without written permission — and no page
says which governs the separately offered LWIN file. That is a contractual question only Liv-ex can answer.

### Decision per use

| Intended use                          | Status           | Why                                                                                                |
| ------------------------------------- | ---------------- | -------------------------------------------------------------------------------------------------- |
| Download and evaluate in isolation    | **blocked**      | Behind a registration form; not submitted. Which terms apply to the file is unanswered.            |
| Store in CELLR's database             | **blocked**      | Website terms 11.4 / membership 9.13 against the CC statement.                                     |
| Display records or codes to consumers | **blocked**      | Same; plus "no services to consumers" and the trademark clauses.                                   |
| Combine / enrich with other providers | **blocked**      | Membership 9.19.4.                                                                                 |
| Pass records to a model for inference | **blocked**      | Website terms 11.3 / membership 9.9.1, 9.14. No LWIN field is sent to any model anywhere in CELLR. |
| Train or fine-tune                    | **out of scope** | Not done, not planned; expressly restricted by the terms above.                                    |
| Keep derived fields after termination | **blocked**      | No licence text states it.                                                                         |

What CELLR would use if cleared: the LWIN-7 code, producer, wine, country, region, sub-region, colour, type,
designation and classification text. **Never:** prices, bids, offers, trades, indices, scores, the matching tool, the
market-data API.

Credit wording: to be given by Liv-ex. Until then no wording is proposed as theirs. Any credit will be the plain
"Bron: … · licentie …" line of `packages/domain/src/provenance.ts`, with the no-endorsement sentence, and no logo.

### Open questions (for Liv-ex; draft in `emails/liv-ex-lwin.md`)

- L1. The exact licence name and version of the LWIN database, the licensor, and what it covers (the whole file,
  including names and classification text?).
- L2. Which document governs the downloaded file: the Creative Commons licence, the website terms (11.3, 11.4) or the
  membership terms (clause 9)?
- L3. May a non-member commercial consumer app store the file in its own database and show names and codes to its
  users, with attribution?
- L4. May LWIN text be part of the context of an AI model that answers one user's question (inference, no training)?
- L5. The exact attribution wording and link Liv-ex requires; may "LWIN" and "Liv-ex" be named in the app?
- L6. Are EU and UK database rights licensed with it?
- L7. How updates may be obtained (how often, by what means, is re-registration needed)?
- L8. The file's column layout, what stands in the vintage position of a code for a wine without a single vintage,
  and how deleted or combined codes are marked.

---

## 3. CELLR's own fixtures

| Provider id    | What it is                                                                                                 | Status                                                    |
| -------------- | ---------------------------------------------------------------------------------------------------------- | --------------------------------------------------------- |
| `fixture`      | `eval/catalog/fixture-xwines-layout.csv`: fictitious wines in the X-Wines column layout                    | CELLR's own; verified; test and pilot databases only      |
| `lwin_fixture` | `eval/catalog/fixture-lwin-layout.csv`: fictitious wines and invented codes in the **assumed** LWIN layout | CELLR's own; verified; proves nothing about the real file |

Neither is ever registered in production: they exist so that the import, rights, search and provenance paths can be
tested end to end without any third-party data.

---

## 3a. Names of grapes (migration 0094, 2026-12-28)

**Used:** Kym Anderson (with the assistance of N.R. Aryal), _Which Winegrape Varieties are Grown Where? A Global
Empirical Picture_, University of Adelaide Press, 2013, tables 5 and 13 to 17. The ebook was used, ISBN
978-1-922064-68-4; the paperback is 978-1-922064-67-7. Both numbers are printed in the book.

- **Licence, printed in the book:** "This work is licenced under the Creative Commons Attribution 3.0 Unported License.
  […] This licence allows for copying any part of the work for personal and commercial use, providing author attribution
  is clearly stated." The university's library record says the same.
- **What CELLR takes:** names of about 350 grapes, their other names, their colour, and which names are one grape. No
  areas, shares or ranks.
- **Attribution:** in the migration, the seed, `packages/domain/src/grapes.ts` and here, with the licence and what was
  changed. People see it on the public page "Data sources" (`/sources`, #451), which the app links to.
- **What was changed:** a selection; accents; the name on labels first; and the colour. The book has three classes by the
  colour of the berry (red, white, and grey or pink between them), and CELLR's table two. Its red is `red`, its white is
  `white`, and its middle class is `white`, as Pinot Gris, Moschofilero and Roditis were in the table already. That is one
  rule for all rows. The grapes of the middle class are Cereza, Delaware, Koshu, Misket Cherven, Pálava, Roter Veltliner,
  Schönburger, Siegerrebe and Zierfandler. Criolla Grande and Catawba are red in the book, so red here.

**Which other names come from the book.** All other names that came with 0094 are in its tables 13 to 17 as a synonym of
exactly that grape, or are its main name for it, except for the link between these pairs. There the book has the one name
and CELLR puts another first:

| In CELLR           | In the book                     | Basis of the link                                                                              |
| ------------------ | ------------------------------- | ---------------------------------------------------------------------------------------------- |
| Malvasia Puntinata | Malvasia del Lazio              | The production rules of Frascati: "Malvasia del Lazio (Malvasia puntinata)"                    |
| Vaccarèse          | Brun Argenté                    | The two names for one permitted grape of Châteauneuf-du-Pape, as published lists of it give it |
| Auxerrois Blanc    | Auxerrois                       | The full name, because the short one is also used for Malbec                                   |
| Humagne Blanche    | Humagne (synonym Humagne Blanc) | The same name in the other gender                                                              |
| Portugieser        | Blauer Portugieser              | The same name without its colour                                                               |
| Coda di Volpe      | Coda di Volpe Bianca            | The same name without its colour                                                               |
| Canaiolo           | Canaiolo Nero                   | The same name without its colour; the grape was in the table                                   |
| Mavrodaphne        | Mavrodafni                      | Another transcription from Greek                                                               |
| Picpoul            | Piquepoul Blanc                 | Another spelling; the grape was in the table                                                   |
| Trebbiano          | Trebbiano Toscano               | CELLR's row already was Ugni Blanc, which the book gives as Trebbiano Toscano                  |
| Friulano           | Sauvignonasse                   | In the book Tocai Friulano is its synonym, and CELLR already had that name on this row         |
| Trollinger         | Schiava Grossa                  | Two documents, below the table                                                                 |

**Trollinger and Schiava Grossa.** Two documents give them as one grape. The Weinrechts-DVO of Baden-Württemberg, annex 1 as
amended on 7 November 2025 (Gesetzblatt für Baden-Württemberg 2025 no. 110), lists for "Blauer Trollinger" the synonyms
Trollinger and, in the region Württemberg, Vernatsch and Schiava Grossa. The Royal Horticultural Society's plant page of
_Vitis vinifera_ 'Schiava Grossa' (rhs.org.uk, plant 113428) has 'Trollinger' among its synonyms. Only the fact that the two
names are one grape is used. "Schiava" and "Vernatsch" alone are not taken for it: they are also used for other grapes.

**Muscat.** Muscat Blanc à Petits Grains, Moscato Bianco, Moscato Canelli and Moscatel de Grano Menudo are one grape in the
book, and all four are kept as Muscat. "Moscato" and "Moscatel" alone stay the rows they were: they do not say which Muscat.

**One name, one grape.** A name that means two grapes is not recognised at all: Lairen, Humagne, Pinela, Morrastel, Cabernet
Gernischt, Maturana Tinta, Auxerrois, Petite Syrah and Pelaverga. The book gives some of them as a synonym of one grape; we
do not follow it there. Malvasia Preta (beside Moreto), Refosco dal Peduncolo Rosso (beside Refosco), Pinella and Pelaverga
Piccolo are rows of their own, as in the book. Kept, because the book has them as one grape: Cesanese (it puts Cesanese
Comune and Cesanese d'Affile under it), Pignoletto (separate from Grechetto), Lacrima with Lacrima di Morro d'Alba, Tintilia
with Tintilia del Molise, Greco with Greco di Tufo, and Verdicchio with Trebbiano di Soave.

**Not used:**

- _The revised edition of 2020_ (Anderson and Nelgen): free to download, but no licence was found in it or on the
  publisher's page. Nothing in the list rests on it.
- _VIVC_, the Vitis International Variety Catalogue (Julius Kühn-Institut): its disclaimer names no licence for its data,
  and it is a protected database. No row, name or number of it is in CELLR. During the work about 800 names were looked up
  there, in small groups, before the terms were read; that was stopped. Its only effect is that some names are **left
  out**, because it showed that they may mean another grape.

---

## 4. Explicit public-enable decision list

| Provider | In people's search?                                                              | Needs before YES                                                                                                                                                                                     | Who decides |
| -------- | -------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------- |
| X-Wines  | **Permitted by the written permission (§1b)**, not by CC0 alone; not enabled yet | §1b complete (A3 confirmed by the owner, 2026-11-29); then `admin_catalog_provider_rights` with the §1b evidence (ACTIVATION.md B4), scope `off`; public only at C3, after B6.5, with the owner's GO | the owner   |
| LWIN     | **NO**                                                                           | Answers to L1–L5 in writing; a lawfully obtained file; the adapter layout verified against it (L8)                                                                                                   | the owner   |

## 4a. X-Wines content in this repository and its Git history (2026-11-20)

- **Now (the tree of `main`):** no records of the X-Wines dataset. The result files of 004A, Wine Intelligence and 004B
  hold only summaries, counts and per-query ranks (`scripts/catalog-tools/redact-results.ts`, applied in #96;
  `staging-rehearsal.sh` and the staging workflow redact automatically). CELLR's own evaluation sets
  (`eval/catalog/benchmark.json`, `identity-pairs.json`, `eval/scan/golden-resolver.json`) and fictitious fixtures
  are CELLR's own work; a few well-known wine names in them, and in report prose, are not taken from the dataset as
  records.
- **Earlier versions remain in the reachable Git history:** the per-query benchmark results of 004A and Wine
  Intelligence (on `main` since those sprints) and the 004B benchmark, recognition and quality results (in #96's
  branch commits, reachable through the PR). Together a few hundred wine and winery names with X-Wines record ids,
  from a 100,646-record dataset — evaluation output, not a copy of the dataset.
- **Owner decision 2026-11-20: history is NOT rewritten** (no force-push, no rewrite of `main`). Should a source or
  a rights holder ever ask for removal, a rewrite is possible then, as its own reviewed step (it also needs GitHub to
  purge cached views and pull-request refs).
- The X-Wines file itself has never been committed: it is read from its official source, checksum-verified, outside
  the repository.
- E-mails (final, ready to send by the owner, not sent): `docs/sprints/sprint-004c/emails/`.

## 5. How this register was made

- The pages above were fetched and read on 2026-11-13 by a read-only research pass, and the LWIN code-structure quote
  was re-read and checked a second time. No form was submitted, no account created, no terms accepted, nobody
  contacted, no dataset other than the X-Wines wines file opened. (Later, on 2026-11-25, the ratings file was downloaded
  and processed into aggregates under the permission of §1b.)
- Liv-ex also offers an "LWIN guide" behind a lead form. It was **not relied on** for anything in this register; the
  code structure above comes from the public FAQ page only.
- The X-Wines article (the place where the source websites would be described) could not be opened from this
  environment. That gap is a reason the status is "unverified", not a detail.
