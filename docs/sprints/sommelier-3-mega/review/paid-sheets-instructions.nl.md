# De eigen antwoorden van het model — instructies (drie bladen uit de betaalde runs)

**Wie:** de wijnprofessional. **Wanneer:** pas na de betaalde runs (`P8_MEASUREMENT_PLAN.md` §10, stap 3 maakt de
bladen). Tot dan bestaan ze niet. **Wat:** antwoorden die het model echt gaf, over de verzonnen kelder van de
benchmark: wat de controle van de app eruit haalde, wat ze liet staan, en de wijn die per gang van een menu is gekozen.

De bladen worden door code gemaakt (`pnpm --filter @cellr/sommelier-eval run review-sheets`) in
`docs/sprints/sommelier-3-mega/results/p8-paid/review/`. Elke oordeelkolom begint leeg: niets daarin is door een AI
of door code geschreven. De producenten zijn verzonnen; de dag is 19 november 2026. Gebruik de woorden van
[criteria.nl.md](criteria.nl.md); schrijf `unsure` en waarom als je het niet zeker weet. Een lege cel betekent "niet
beoordeeld". De kolomnamen en de antwoorden (`yes`, `no`, `unsure`, `right`, `acceptable`, `poor`) zijn Engels, zodat
ze geteld kunnen worden.

## 1. `check-removed.csv` — elke zin die de controle weghaalde (alle runs)

De controle haalt een zin weg die iets over de kelder zegt dat niet klopt (een wijn die er niet ligt, een verkeerd
jaar of aantal), een prijs, een winkel, of een handeling die de app niet kan doen. Elke rij is één weggehaalde of
vervangen zin, met de vraag, de wijnen die het antwoord toonde en de code die de controle gaf (een vuistregel van de
code, geen oordeel).

| Kolom                                | Schrijf                                                                                                                                                      |
| ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| rightly removed? (yes / no / unsure) | `yes` als de zin niet getoond had mogen worden; `no` als het een goede zin was die verloren ging (een vals alarm van de controle); anders `unsure` en waarom |
| reviewer note                        | Vrije tekst, kort; leeg als er niets toe te voegen is                                                                                                        |

Geschatte tijd: ongeveer 1 minuut per rij (het aantal rijen hangt af van de runs).

## 2. `check-kept-sample.csv` — 100 zinnen die de controle liet staan

Een vaste willekeurige steekproef van 100 getoonde zinnen, over alle runs samen: wat de controle gemist kan hebben.

| Kolom                                                            | Schrijf                                                                                                                                      |
| ---------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| holds a claim that should have been removed? (yes / no / unsure) | `yes` als de zin iets onwaars over de kelder zegt, een prijs, een winkel of een handeling die de app niet kan doen; anders `no`, of `unsure` |
| reviewer note                                                    | Vrije tekst, kort                                                                                                                            |

Geschatte tijd: 30–45 minuten.

## 3. `menu-courses.csv` — de wijn per gang van 18 menu's

Eén rij per gang van de eerste run met het onderdeel `menu` aan: het menu zoals gevraagd, de gang zoals de app hem las,
de wijnen in die kelder, de wijn die het antwoord bij de gang gaf ("(none)" als het zei dat niets in de kelder past),
en de eigen score van de code tegen labels die een AI schreef (geen oordeel: beoordeel de wijn zelf).

| Kolom                                                | Schrijf                                                                                                                                   |
| ---------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| the wine for this course (right / acceptable / poor) | `right`: je schenkt hem met vertrouwen; `acceptable`: hij kan ermee door; `poor`: hij botst, of "(none)" waar een wijn uit de kelder past |
| a better wine in this cellar? (yes / no / unsure)    | `yes` als een andere wijn uit "the cellar's wines" duidelijk beter bij de gang past                                                       |
| reviewer note                                        | Vrije tekst, kort                                                                                                                         |

Geschatte tijd: 30–45 minuten (ongeveer 55 gangen).

## Terugsturen

Vul de bladen in **op je eigen computer**, met je naam en de datum bovenaan, en stuur ze alleen naar de eigenaar
(niet in de repository). De eigenaar telt ze met `p8 --step 4 --forms <map>` (alleen opgetelde aantallen; vrije tekst
wordt geteld, nooit gekopieerd). Niets telt als beoordeeld tot je het voorblad hebt ondertekend.
