# Sommelier V1+ — acceptatie op je eigen telefoon

Voor de eigenaar. Een lijst om stap voor stap af te vinken op een echte telefoon, in een Preview-deployment, in het
Nederlands én in het Engels. Reken op ongeveer 45 minuten.

## Voor je begint

- [ ] Je hebt **de Preview-URL** van deze release (van de ontwikkelaar of uit de pull request). Gebruik nooit de
      productie-app voor deze lijst.
- [ ] De ontwikkelaar heeft bevestigd dat in deze Preview alle Sommelier-onderdelen aan staan (`CELLR_SOMMELIER`
      noemt `check`, `annotate`, `quantities`, `menu` en `fallback`). Staan ze uit, dan gedraagt de Sommelier zich
      als V1: sla dan de stappen gemarkeerd met **[V1+]** over en noteer dat.
- [ ] Een tweede, lege testaccount (een ander e-mailadres) voor de stappen met een lege kelder.
- [ ] In je eigen testaccount staan minstens vier wijnen met meerdere flessen, waarvan één rode met minstens drie
      flessen, één mousserende en één witte. Gebruik testgegevens, geen echte persoonsgegevens.
- [ ] Telefoon: zet de tekstgrootte op standaard. Doe de lijst één keer in licht en één keer in donker thema als
      dat lukt (de stappen bij 9 zijn genoeg voor donker).

**Taal wisselen:** Profiel → Taal → **Nederlands** of **English**. Doe hoofdstuk 1 t/m 8 eerst in het Nederlands en
herhaal daarna de stappen gemarkeerd met **(EN)** in het Engels.

## Als er iets misgaat: wat je noteert

Schrijf per probleem op:

1. Het stapnummer uit deze lijst.
2. Telefoon, besturingssysteem en browser (of “app op beginscherm”), taal en thema (licht/donker).
3. Wat je precies typte of aantikte (de letterlijke vraag).
4. Wat je verwachtte en wat je zag. Maak een **schermafbeelding**, en bij een lang antwoord ook een van onder naar
   boven gescrold.
5. Het tijdstip (ongeveer, tot op de minuut), zodat het in de logboeken terug te vinden is.
6. Of het nog een keer gebeurt na herladen.

Zet in je notitie geen e-mailadressen, codes of andere persoonlijke gegevens; “testaccount 1” en “testaccount 2” is
genoeg.

---

## 1. Eerste gebruik met een lege kelder (testaccount 2)

| #   | Stap                                                                     | Verwacht                                                                                                                                                | OK  |
| --- | ------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------- | --- |
| 1.1 | Log in op de Preview-URL met het lege account. Tik onderin op Sommelier. | Kop “Sommelier”, eronder “Je sommelier heeft een kelder nodig” en de knop **Voeg je eerste fles toe**. Bovenaan de Koopcheck.                           | [ ] |
| 1.2 | Kijk naar de voorbeeldvragen.                                            | Precies twee: “Hoeveel flessen heb ik?” en “Hoeveel opslagruimte heb ik nog vrij?”. Geen “Meer ideeën”, geen knop “Mijn smaak gebruiken”.               | [ ] |
| 1.3 | Tik op “Hoeveel flessen heb ik?”.                                        | Meteen een antwoord: “Je kelder telt 0 flessen van 0 verschillende wijnen …”. Geen foutmelding.                                                         | [ ] |
| 1.4 | Typ “Wat schenk ik bij een gegrilde biefstuk?” en tik op de pijl.        | “Op dit moment valt niets op. Voeg een paar flessen toe en vraag het opnieuw.” Geen wijnkaarten, geen verzonnen wijn.                                   | [ ] |
| 1.5 | Tik op **Nieuw gesprek**.                                                | Het gesprek is weg en de uitnodiging uit 1.1 staat er weer.                                                                                             | [ ] |
| 1.6 | Tik op **Voeg je eerste fles toe**.                                      | Je komt op het scherm om een fles toe te voegen.                                                                                                        | [ ] |
| 1.7 | **(EN)** Herhaal 1.1–1.4 in het Engels.                                  | “Your sommelier needs a cellar”, “Add your first bottle”, “How many bottles do I have?”, “Your cellar holds 0 bottles …”. Nergens een Nederlands woord. | [ ] |

## 2. Premium en toegang

In deze release bestaat **geen Premium-afscherming** van de Sommelier: iedereen die is ingelogd en een huishouden
heeft, kan hem gebruiken. Er hoort dus geen upsell te verschijnen.

| #   | Stap                                                            | Verwacht                                                                                           | OK  |
| --- | --------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- | --- |
| 2.1 | Gebruik de Sommelier met beide testaccounts (hoofdstuk 1 en 3). | Beide krijgen antwoorden. Nergens “Premium”, “Upgrade”, een prijs voor een abonnement of een slot. | [ ] |
| 2.2 | Log uit en open de Preview-URL met `/sommelier` erachter.       | Je komt bij het inloggen, niet bij de Sommelier en niet bij een foutpagina.                        | [ ] |
| 2.3 | Zie je tóch een upsell of slot?                                 | Noteer waar en wat er staat (dit zou een fout zijn).                                               | [ ] |

## 3. Een gewone vraag, wachten en de wijnkaarten (testaccount 1)

| #   | Stap                                                                                      | Verwacht                                                                                                                                                                                                            | OK  |
| --- | ----------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --- |
| 3.1 | Open Sommelier.                                                                           | Twee voorbeeldvragen en **Meer ideeën (7)**. Het invoerveld staat boven de onderbalk, niet erachter.                                                                                                                | [ ] |
| 3.2 | Tik op **Meer ideeën** en daarna buiten het venster.                                      | Een venster met zeven vragen; het sluit weer zonder dat er iets gevraagd wordt.                                                                                                                                     | [ ] |
| 3.3 | Typ “Wat schenk ik bij een gegrilde biefstuk?” en verstuur. Kijk meteen naar het gesprek. | Je vraag staat rechts. Eronder “Aan het nadenken…” met drie stipjes; de verstuurknop draait en **Nieuw gesprek** is grijs. Nogmaals tikken stuurt de vraag niet twee keer.                                          | [ ] |
| 3.4 | Wacht op het antwoord.                                                                    | Een kort antwoord en één tot drie kaarten van wijnen **die echt in je kelder liggen** (naam, jaar, streek, plek, aantal flessen). Onderaan “Advies van een AI die je kelderlijst heeft gelezen …” en twee duimpjes. | [ ] |
| 3.5 | **[V1+]** Kijk op elke kaart onder de streep.                                             | Een of twee korte regels van de app zelf: wanneer te drinken (of bewaren) en hoe te serveren, bijvoorbeeld “ongeveer 16–18 °C”. Geen afgebroken tekst, niets breder dan het scherm.                                 | [ ] |
| 3.6 | **[V1+]** Vraag “Hoe serveer ik de &lt;naam van een van je rode wijnen&gt;?”.             | De kaart van die wijn, met de serveerregel bovenaan. Noemt de tekst een andere temperatuur dan de kaart, dan staat eronder een korte noot dat de app-feiten voorgaan.                                               | [ ] |
| 3.7 | Tik op de naam op een kaart, en daarna terug.                                             | De wijnpagina opent; terug in de Sommelier staat het gesprek er nog.                                                                                                                                                | [ ] |
| 3.8 | Tik op **Pak deze fles** op een kaart.                                                    | De wijnpagina opent om een fles te pakken. Ga terug zonder iets te bevestigen.                                                                                                                                      | [ ] |
| 3.9 | Tik een duimpje omhoog, dan dezelfde nog eens.                                            | Het duimpje kleurt; de tweede tik haalt het weg.                                                                                                                                                                    | [ ] |

## 4. Gasten en hoeveelheden **[V1+]**

| #   | Stap                                                            | Verwacht                                                                                                                                                                                     | OK  |
| --- | --------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --- |
| 4.1 | Vraag “We zijn met 8 personen. Wat schenk ik bij de lamsbout?”. | Onder de kaarten een grijs vak: “Voor 8 personen aan tafel: ongeveer 4 flessen in totaal …”, en per wijn hoeveel er vrij zijn om te openen en of dat genoeg is of hoeveel er te weinig zijn. | [ ] |
| 4.2 | Controleer die aantallen met je eigen kelder.                   | De vrije flessen kloppen. Flessen die je hebt gereserveerd tellen niet als vrij.                                                                                                             | [ ] |
| 4.3 | Vraag daarna “En bij de kaas?”.                                 | Weer het vak voor 8 personen: het aantal gasten is onthouden.                                                                                                                                | [ ] |
| 4.4 | **(EN)** “We are 8 for dinner. What goes with roast lamb?”      | “For 8 people at dinner: about 4 bottles in all …” en “… free to open, enough.” of “… short.”                                                                                                | [ ] |

## 5. Een menu en een keuze tussen twee wijnen **[V1+]**

| #   | Stap                                                                                                                           | Verwacht                                                                                                                                                                                           | OK  |
| --- | ------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --- |
| 5.1 | Vraag “Vooraf oesters, daarna een gegrilde biefstuk en als toetje een chocoladefondant. Welke wijn per gang?”.                 | Kop “Je menu, gang voor gang” met drie genummerde gangen in jouw woorden. Per gang een kaart en een korte reden, of de zin dat er voor die gang geen wijn gekozen kon worden. Geen verzonnen wijn. | [ ] |
| 5.2 | Kijk of een wijn twee keer gekozen is.                                                                                         | Dan staat de kaart één keer; bij de tweede gang staat in woorden welke gang dezelfde wijn heeft.                                                                                                   | [ ] |
| 5.3 | Vraag daarna “En als we er een kaasgang tussen doen?”.                                                                         | Een antwoord dat het menu kent (het hoeft het menu niet te herhalen).                                                                                                                              | [ ] |
| 5.4 | Vraag “De &lt;wijn A&gt; of de &lt;wijn B&gt; bij de biefstuk?” met twee wijnen die je echt hebt.                              | Twee kaarten: eerst de wijn die de sommelier kiest, daarna de andere.                                                                                                                              | [ ] |
| 5.5 | **(EN)** Herhaal 5.1 en 5.4 in het Engels (“Oysters to start, then … Which wine with each course?”, “The A or the B with …?”). | “Your menu, course by course”; alles in het Engels.                                                                                                                                                | [ ] |

## 6. Het gesprek bewaren en terughalen

| #   | Stap                                                                              | Verwacht                                                                                                                                 | OK  |
| --- | --------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- | --- |
| 6.1 | Herlaad de pagina (of sluit de app helemaal en open hem opnieuw).                 | Het hele gesprek staat er weer, in dezelfde volgorde, met dezelfde kaarten, regels, het gastenvak en het menu. Je duimpjes staan er nog. | [ ] |
| 6.2 | Ga naar Home, Kelder en terug naar Sommelier.                                     | Het gesprek staat er nog; er wordt niets opnieuw gevraagd.                                                                               | [ ] |
| 6.3 | Stel een vraag en tik meteen op Home; kom na tien seconden terug.                 | De vraag is één keer beantwoord en het antwoord staat er.                                                                                | [ ] |
| 6.4 | Wissel van taal (Profiel → Taal) en open Sommelier.                               | Het oude gesprek staat er; de vaste teksten van de app (knoppen, regels op de kaarten, het gastenvak) staan nu in de nieuwe taal.        | [ ] |
| 6.5 | Had je al een gesprek van vóór deze release (van de afgelopen 7 dagen)? Open het. | Het oude antwoord staat er gewoon, met zijn kaarten; bij een oud koopadvies mag de prijs van toen staan. Geen lege of kapotte blokken.   | [ ] |
| 6.6 | Tik op **Nieuw gesprek** en herlaad.                                              | Het gesprek is weg en komt na herladen niet terug.                                                                                       | [ ] |

## 7. Als het niet lukt

| #   | Stap                                                                                                                                      | Verwacht                                                                                                                                                                                                                                                                                                                                                                                                                                     | OK  |
| --- | ----------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --- |
| 7.1 | Zet vliegtuigmodus aan, typ een vraag en verstuur.                                                                                        | Een melding: “Dat lukte niet. We konden CELLR niet bereiken. Controleer je verbinding en probeer opnieuw.” met de knop **Probeer opnieuw**.                                                                                                                                                                                                                                                                                                  | [ ] |
| 7.2 | Zet vliegtuigmodus uit en tik op **Probeer opnieuw**.                                                                                     | De melding verdwijnt en het antwoord komt; je vraag staat er één keer.                                                                                                                                                                                                                                                                                                                                                                       | [ ] |
| 7.3 | **(EN)** Herhaal 7.1 in het Engels.                                                                                                       | “That didn’t work. We couldn't reach CELLR. Check your connection and try again.” en **Try again**.                                                                                                                                                                                                                                                                                                                                          | [ ] |
| 7.4 | Alleen als de ontwikkelaar een Preview zonder AI klaarzet (of de AI bewust laat falen): vraag “Wat schenk ik bij een gegrilde biefstuk?”. | **[V1+] met `fallback`:** een antwoord van de app zelf (“Een goede match uit je kelder:” of iets dergelijks) met echte kaarten, onderaan waarom (bijvoorbeeld “De sommelier was nu niet bereikbaar …” of “De AI-sommelier staat nog niet aan …”), en **geen prijs** of winkel. **Zonder `fallback` (V1):** “Deze flessen uit je kelder passen er het best bij:” met dezelfde reden eronder. Nooit een lege pagina of alleen een foutmelding. | [ ] |
| 7.5 | Na 7.4: herlaad.                                                                                                                          | Hetzelfde antwoord met dezelfde reden staat er weer.                                                                                                                                                                                                                                                                                                                                                                                         | [ ] |

## 8. Telefoon en weergave

| #   | Stap                                                              | Verwacht                                                                                                                                  | OK  |
| --- | ----------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- | --- |
| 8.1 | Scrol door het hele gesprek uit hoofdstuk 3–5.                    | Niets schuift opzij; geen tekst die buiten een kaart loopt of halverwege een woord is afgekapt (behalve “…” bij een lange producentnaam). | [ ] |
| 8.2 | Tik in het invoerveld; het toetsenbord komt op.                   | Het invoerveld blijft zichtbaar boven het toetsenbord; het laatste antwoord is nog te zien als je omhoog scrolt.                          | [ ] |
| 8.3 | Typ een lange vraag van meerdere regels.                          | Het veld groeit een paar regels en scrolt daarna zelf; de verstuurknop blijft zichtbaar.                                                  | [ ] |
| 8.4 | Draai de telefoon liggend.                                        | Alles past nog; niets overlapt de onderbalk.                                                                                              | [ ] |
| 8.5 | Zoek naar Engelse woorden in de Nederlandse versie (en andersom). | Geen. Alleen wijnnamen, producenten en streken blijven zoals ze zijn.                                                                     | [ ] |

## 9. Donker thema

| #   | Stap                                                                   | Verwacht                                                                                                                     | OK  |
| --- | ---------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- | --- |
| 9.1 | Zet de telefoon op donker thema en open het gesprek uit hoofdstuk 3–5. | Alles is goed leesbaar: de grijze regels op de kaarten, het gastenvak, de reden onderaan en de duimpjes. Geen witte vlakken. | [ ] |
| 9.2 | Open **Meer ideeën** en een foutmelding (7.1) in donker thema.         | Leesbaar, de knoppen zijn als knop te herkennen.                                                                             | [ ] |

## Afronden

- [ ] Alle stappen zijn afgevinkt in het Nederlands, en de **(EN)**-stappen in het Engels.
- [ ] Gemarkeerde problemen zijn genoteerd zoals hierboven beschreven en naar de ontwikkelaar gestuurd.
- [ ] Je akkoord (of niet) voor deze release staat in de pull request. Mergen, deployen en productie-instellingen
      gebeuren pas na jouw uitdrukkelijke akkoord.
