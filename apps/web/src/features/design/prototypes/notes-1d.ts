import type { ScreenNotes } from "./notes";

/**
 * Review notes of the Phase 1d variants, in Dutch like the prototypes themselves. Per variant: what is kept of the
 * existing screen, what is proposed, what each interaction does, and whether it is better than what exists.
 */
export const NOTES_1D = {
  homeA: {
    title: "Home · A Editorial",
    route: "/",
    verdict: [
      "Beter dan de bestaande Home: de eerste blik is een echte fles met een reden, en de collectie staat al in beeld zonder scrollen. De bestaande hero vraagt alleen 'Wat drinken we vanavond?'.",
      "Beter dan 1c: geen stapel kaarten meer. Cijfers, meldingen en recente flessen zijn regels van een pagina, niet elk een eigen kaart.",
    ],
    kept: [
      "De bestaande bordeauxrode hero-achtergrond en de gouden hoofdactie",
      "De eigen 2D-flessen (BottlePortrait) en de drinkfases in woorden",
      "De ingang naar eten en wijn: 'Kies een fles bij je eten' opent de sommelier",
    ],
    today: [
      "De hero stelt een vraag en toont geen wijn; de kelder zelf begint pas na scrollen.",
      "Inzichten staan in een smalle regel die op een telefoon wordt afgekapt.",
    ],
    proposal: [
      "Persoonlijke begroeting met de datum, en direct daaronder drie kerncijfers als één regel tekst.",
      "Vanavond: de fles steekt boven de hero uit, met de reden in gewone woorden.",
      "'Klaar om te openen': vrijstaande flessen op een rij, zichtbaar zonder scrollen.",
      "Wat aandacht vraagt staat als twee regels onder de plank, niet als waarschuwingskaart.",
    ],
    tryThis: [
      "Tik op 'Iets anders': de hero wisselt tussen de drie flessen die nu het best passen.",
      "Tik op een kerncijfer: je komt in Inzichten.",
      "Tik op 'wijnen zijn over hun hoogtepunt': de kelder opent met dat filter in de URL.",
      "Kies Desktop bij Formaat: meldingen en recente flessen staan naast de hero.",
    ],
    reused: [
      "BottlePortrait, WinePicture, BottleGlyph",
      "bg-hero, eyebrow, Geist-cijfers (tnum)",
      "PhaseLine (stip met woorden, zoals DrinkLabel in productie)",
    ],
    benefits: [
      "Eén tik naar de fles van vanavond in plaats van twee.",
      "De kelder voelt aanwezig op het eerste scherm: de plank begint boven de vouw op een telefoon van 390 bij 844.",
    ],
    tradeoffs: [
      "De keuze voor vanavond is in het prototype een vaste regel (over hoogtepunt eerst, dan op zijn best). In productie blijft de bestaande Vanavond-logica leidend.",
      "De voornaam 'Sam' is fictief; productie zou de voornaam uit het profiel gebruiken en de begroeting zonder naam tonen als die ontbreekt.",
    ],
    needsApproval: ["Drie kerncijfers op Home (akkoord voor ontwerp, nog niet voor productie)"],
  },
  homeB: {
    title: "Home · B Kelderblik",
    route: "/",
    verdict: [
      "Opvallender dan A en dan de bestaande Home, maar minder rustig: het donkere vlak neemt het halve scherm en de tekst over de gekozen fles is korter.",
      "Advies: A als hoofdrichting. B is het sterkst als je de kelder zelf het eerste beeld wilt laten zijn; het idee van de verlichte rij kan in A terugkomen op de plank.",
    ],
    kept: [
      "Bordeauxrode hero, eigen 2D-flessen, drinkfases in woorden",
      "De ingang naar eten en wijn",
    ],
    today: ["De hero toont geen wijn en de kelder begint pas na scrollen."],
    proposal: [
      "Het scherm opent als een blik in je kelder: al je flessen op één verlichte plank.",
      "De fles van vanavond is uitgelicht, de rest gedimd; de tekst eronder volgt je keuze.",
    ],
    tryThis: [
      "Tik op een andere fles op de plank: het licht en de tekst verhuizen mee.",
      "Veeg de plank opzij: alle wijnen die je in huis hebt staan erop.",
    ],
    reused: ["BottlePortrait, bg-hero, PhaseLine, Figures uit variant A"],
    benefits: [
      "De collectie is letterlijk het eerste wat je ziet.",
      "Kiezen voor vanavond gebeurt door een fles aan te raken, niet door een knop.",
    ],
    tradeoffs: [
      "Bij een grote kelder (honderden wijnen) moet de plank een selectie tonen; welke selectie is een productkeuze.",
      "Minder ruimte voor de reden waarom deze fles nu past.",
    ],
    needsApproval: [
      "Drie kerncijfers op Home",
      "Welke flessen op de plank staan bij een grote kelder",
    ],
  },
  cellarA: {
    title: "Wijnkelder · A Bestaande kaarten",
    route: "/cellar",
    verdict: [
      "De kaart zelf is de bestaande kaart en blijft zo: die was al beter dan de 1c-kaart met statuslabel over de foto.",
      "Wel beter dan nu: zoeken staat vast in beeld, één regel met aantallen en waarde, het drinkvenster als dunne lijn onder de naam en filters die in de URL staan.",
    ],
    kept: [
      "De bestaande fleskaart: verhouding 4:5, gekleurde achtergrond per wijnsoort, aantal en waardering linksonder, hartje rechtsboven",
      "Raster, lijst, rekken en 3D blijven alle vier bereikbaar via dezelfde schakelaar",
      "Inzichten blijven bereikbaar vanuit de kelder, nu als compacte link naast de telling",
    ],
    today: [
      "Zoeken, filters en weergaven staan in verschillende rijen; de inzichtenkaart neemt een hele rij in.",
      "Drinkrijpheid staat als pil op de foto.",
    ],
    proposal: [
      "Zoekveld altijd zichtbaar, met de filterknop erin en een teller van actieve filters.",
      "Soorten als chips met een kleurstip en het aantal wijnen.",
      "Onder de naam een dunne lijn van het drinkvenster met een stip op vandaag, en de fase in woorden.",
      "De plek in de kelder staat op de kaart, met een speldje.",
    ],
    tryThis: [
      "Typ in het zoekveld: het raster filtert terwijl je typt; de zoektekst komt niet in de URL.",
      "Kies 'Rood' en daarna in het filterblad 'Op zijn best': de URL krijgt type en phase, en terug werkt zoals verwacht.",
      "Wissel naar Lijst met de schakelaar rechtsboven.",
      "Kies Desktop: vijf kaarten naast elkaar.",
    ],
    reused: [
      "WinePicture, HeartButton, Sheet, Chip, PhaseLine",
      "De kleuren per wijnsoort (stage- en wine-tokens)",
    ],
    benefits: [
      "Zoeken kost nul tikken.",
      "Drinkrijpheid is leesbaar zonder de fles te bedekken.",
      "Een gefilterde kelder is deelbaar en overleeft de terugknop.",
    ],
    tradeoffs: [
      "De kaart wordt twee regels hoger door de vensterlijn en de plek, dus er passen minder kaarten tegelijk in beeld.",
    ],
    needsApproval: ["Filter, sortering en weergave in de URL (akkoord voor ontwerp)"],
  },
  cellarB: {
    title: "Wijnkelder · B Schap",
    route: "/cellar",
    verdict: [
      "Mooier als beeld en dichter (drie flessen per rij), maar met minder informatie per wijn: geen streek, geen plek, geen waardering zonder te tikken.",
      "Advies: A als standaard. B is een goede derde weergave ('Schap') naast raster en lijst, niet de vervanger van de kaarten.",
    ],
    kept: [
      "De eigen 2D-flessen, vrijstaand zoals op de wijnpagina",
      "Zoekveld, chips en schakelaar gelijk aan variant A",
    ],
    today: [
      "Elke wijn is een kaart met een gekleurd vlak; flessen staan nooit naast elkaar als collectie.",
    ],
    proposal: [
      "Flessen staan vrij op getekende planken, drie per rij, met alleen huis, naam, jaar en aantal.",
      "Tikken opent een snelle blik in een blad, met de feiten en de acties.",
    ],
    tryThis: [
      "Tik op een fles: het blad toont fase, plek, waardering en 'Fles openen'.",
      "Open een fles vanuit het blad: het aantal op de plank daalt.",
    ],
    reused: ["BottlePortrait, Sheet, Stepper, PhaseLine"],
    benefits: [
      "De kelder oogt als een verzameling flessen in plaats van een lijst kaarten.",
      "Drie wijnen per rij op een telefoon in plaats van twee.",
    ],
    tradeoffs: [
      "Eén tik extra voor details die variant A direct toont.",
      "Lange namen worden afgekapt op twee regels.",
    ],
    needsApproval: [
      "Een extra weergave 'Schap' in de kelder",
      "Fles openen vanuit een snelle blik",
    ],
  },
  racksC: {
    title: "Wijnrekken · C Miniatuur",
    route: "/cellar?view=racks",
    verdict: [
      "Beter dan de 1c-stippen: je herkent het meubel (eiken vakkenrek, stalen wandrek, klimaatkast) en elke fles ligt zoals hij echt ligt.",
      "Advies: C als hoofdrichting. Het combineert B (capsules voor rekken met de hals naar voren) en A (liggende flessen voor wandrekken) op basis van de echte oriëntatie uit Smart Cellar.",
    ],
    kept: [
      "Exacte posities, rijen en kolommen van het rek; lege plekken blijven zichtbaar en kiesbaar",
      "De oriëntatie uit Smart Cellar: hals naar voren of etiket naar voren",
      "Smart Cellar, Rack Builder, Shared Racks en de 3D-engine zijn niet aangeraakt; dit is alleen een prototype",
    ],
    today: [
      "De rekkenweergave toont vakken met kleine flesjes of stippen; materiaal en type rek zijn niet te zien.",
    ],
    proposal: [
      "Elk rek is getekend als meubel met materiaal, diepte en schaduw.",
      "Hals naar voren: je ziet de capsule met de kleur van het folie en de beginletter van het huis.",
      "Etiket naar voren: je ziet de liggende fles met etiket.",
      "Drinkrijpheid is een kleine stip per fles; een schakelaar maakt hem groter met een rand in de fasekleur.",
    ],
    tryThis: [
      "Tik op een fles: alle flessen van dezelfde wijn lichten op en de rest dimt.",
      "Tik op een lege plek: je ziet welke plek het is.",
      "Zet 'Drinkrijpheid tonen' aan.",
      "Gebruik de pijltjestoetsen binnen een rek.",
    ],
    reused: [
      "BottleGlyph, WinePicture, PhaseLine, ViewSwitch",
      "Rijen, kolommen en oriëntatie zoals Smart Cellar ze kent",
    ],
    benefits: [
      "Je herkent je eigen rek.",
      "Je ziet in één blik waar dezelfde wijn nog meer ligt.",
      "Bezetting per rek als getal en als meter.",
    ],
    tradeoffs: [
      "Drie getekende meubels dekken niet elke configuratie van de Rack Builder; voor productie moet de tekening uit dezelfde configuratie volgen (families grid, bins, wall).",
      "Capsules tonen geen etiket: de wijnnaam lees je pas na een tik of via de toegankelijke naam.",
    ],
    needsApproval: [
      "Vervangen van de bestaande 2D-rekkenweergave",
      "Koppeling van materiaal en deuren aan de tekening",
    ],
  },
  racksB: {
    title: "Wijnrekken · B Capsules",
    route: "/cellar?view=racks",
    verdict: [
      "Geen gekleurde stippen maar herkenbare flesbovenkanten: glas, folie en een initiaal. Het dichtst en het rustigst van de drie.",
      "Niet juist voor wandrekken waar het etiket naar voren ligt; daarom is dit onderdeel van C en geen eindrichting op zich.",
    ],
    kept: [
      "Exacte posities en lege plekken",
      "Kleur van het folie per wijnsoort uit de bestaande tokens",
    ],
    today: ["Vakken met kleine flesjes of stippen."],
    proposal: [
      "Elk vak toont de fles van voren: de ronding van het glas, de capsule en de beginletter van het huis.",
      "Mousserende wijn heeft een muselet-kruis.",
    ],
    tryThis: [
      "Tik op een capsule voor de wijn en zijn andere plekken.",
      "Zet de drinkrijpheid aan.",
    ],
    reused: ["Foil- en glass-tokens, PhaseLine"],
    benefits: ["Past op een telefoon zonder horizontaal scrollen, ook bij zes kolommen."],
    tradeoffs: ["Wijnen van hetzelfde huis en dezelfde soort lijken op elkaar."],
    needsApproval: ["Vervangen van de bestaande 2D-rekkenweergave"],
  },
  racksA: {
    title: "Wijnrekken · A Liggende flessen",
    route: "/cellar?view=racks",
    verdict: [
      "Het meest herkenbaar als 'mijn flessen', maar het breedst: een rek van zes kolommen vraagt horizontaal scrollen op een telefoon.",
      "Advies: alleen voor rekken waar de fles echt zo ligt (wandrek); zo is het in C opgenomen.",
    ],
    kept: ["Exacte posities en lege plekken", "De eigen 2D-fles (BottleGlyph), nu liggend"],
    today: ["Vakken met kleine flesjes of stippen."],
    proposal: [
      "Elke fles ligt op zijn zij op een plank, etiket naar je toe.",
      "Een lege plek is een gestippelde ligplaats.",
    ],
    tryThis: ["Veeg een breed rek opzij.", "Tik op een fles."],
    reused: ["BottleGlyph, PhaseLine"],
    benefits: ["Etiket en flesvorm zijn direct te zien."],
    tradeoffs: ["Horizontaal scrollen op een telefoon bij vier of meer kolommen."],
    needsApproval: ["Vervangen van de bestaande 2D-rekkenweergave"],
  },
  wineA: {
    title: "Wijndetail · A Ankers",
    route: "/cellar/[vintageId]",
    verdict: [
      "De hero is de bestaande hero en blijft: fles, vloeiende achtergrond, jaargang als watermerk en het etiket.",
      "Beter dan nu onder de hero: zes benoemde delen met een meelopende navigatie, een drinkvenster waarin je vooruit kunt kijken en een vaste actiebalk.",
      "Advies: A boven B. Alles blijft op één pagina en doorzoekbaar; de navigatie is een hulpmiddel en verbergt niets.",
    ],
    kept: [
      "De bestaande hero in zijn geheel",
      "Bronvermelding en de regel dat een schatting een schatting heet",
      "Alleen eigen waarderingen; CELLR toont geen scores van critici",
    ],
    today: [
      "Na de hero volgt één lange pagina zonder navigatie; acties staan bovenaan en verdwijnen bij scrollen.",
    ],
    proposal: [
      "Meelopende ankers: Drinken, Smaak, Bij het eten, In je kelder, Oordeel, Over de wijn, Geschiedenis.",
      "Drinkvenster met een schuif: je ziet in welke fase de wijn in een gekozen jaar is.",
      "Smaakprofiel als radar met de aroma's ernaast.",
      "Vaste balk onderaan: Fles openen en Verplaatsen.",
    ],
    tryThis: [
      "Scrol: het actieve anker loopt mee.",
      "Tik op 'In je kelder': de pagina springt naar voorraad en plek.",
      "Sleep de schuif van het drinkvenster.",
      "Tik op 'Fles openen' en bevestig: de voorraad daalt.",
    ],
    reused: [
      "BottlePortrait, DrinkWindow, TasteRadar, ChartFrame, SlotMap, Timeline, StarsInput, Sheet, Stepper",
    ],
    benefits: [
      "Je komt in één tik bij voorraad of drinkvenster.",
      "De hoofdactie is altijd bereikbaar.",
    ],
    tradeoffs: [
      "De ankerrij scrolt horizontaal op een telefoon; zeven delen passen niet naast elkaar.",
    ],
    needsApproval: [
      "Vooruitkijken in het drinkvenster is alleen presentatie van bestaande gegevens (van, piek, tot); geen nieuwe berekening",
    ],
  },
  wineB: {
    title: "Wijndetail · B Tabs",
    route: "/cellar/[vintageId]",
    verdict: [
      "Korter per scherm, maar verbergt twee derde van de inhoud achter tabs; zoeken op de pagina en doorscrollen werken minder goed.",
      "Advies: niet kiezen als hoofdrichting; A doet hetzelfde zonder inhoud te verbergen.",
    ],
    kept: ["De bestaande hero in zijn geheel", "Bronvermelding en eigen waarderingen"],
    today: ["Eén lange pagina zonder navigatie."],
    proposal: ["Drie tabs onder de hero: Drinken, De wijn, In je kelder."],
    tryThis: ["Wissel van tab met een tik of met de pijltjestoetsen."],
    reused: ["Dezelfde onderdelen als variant A"],
    benefits: ["Elk tabblad past bijna op één scherm."],
    tradeoffs: [
      "Inhoud is verborgen tot je de juiste tab kiest.",
      "De keuze van drie groepen is een redactionele keuze die niet voor elke wijn past.",
    ],
    needsApproval: [],
  },
  sommelier: {
    title: "AI-sommelier",
    route: "/sommelier",
    verdict: [
      "Beter dan de bestaande chat en dan 1c: het antwoord heeft een vaste opbouw (keuze, alternatieven, waarom, vervolg) en de aanbevolen fles is een echte fleskaart.",
      "Elk onderdeel is terug te voeren op een veld dat de bestaande backend al levert; wat de backend niet levert is weggelaten.",
    ],
    kept: [
      "De huidige werking: één antwoord tegelijk, geen streaming",
      "De oordelen match, deels en geen als woorden; geen percentages",
    ],
    today: [
      "Antwoorden zijn tekstblokken met een lijst flessen; vervolgvragen moet je zelf typen.",
    ],
    proposal: [
      "Welkom met je naam en drie voorstellen die uit je kelder volgen.",
      "Antwoord: korte tekst, 'Mijn keuze' als fleskaart met serveeradvies, daarna 'Ook goed'.",
      "'Waarom deze keuze' is ingeklapt en toont wat is overwogen en wat opzij is gezet.",
      "Vervolgvragen als chips, duim omhoog of omlaag, en een invoerveld dat vast onderaan staat.",
    ],
    tryThis: [
      "Tik op 'Wat past bij stoofvlees?'.",
      "Open 'Waarom deze keuze'.",
      "Tik op een vervolgvraag.",
      "Stel een eigen vraag: het prototype zegt eerlijk dat het geen AI aanroept.",
    ],
    reused: [
      "BottlePortrait, PhaseLine, Disclosure, Skeleton",
      "Velden uit SommelierAnswer: verdict, text, bottles, plan.picks, plan.considered, plan.setAside, plan.serving, plan.confidence",
    ],
    benefits: [
      "De aanbevolen fles is in één blik te zien, met waar hij ligt.",
      "Doorvragen kost één tik.",
    ],
    tradeoffs: [
      "Wachten is een rustige skeleton zonder voortgangsbalk: de backend geeft geen voortgang, dus het ontwerp doet niet alsof.",
      "Antwoorden in het prototype zijn vooraf geschreven; dat staat onder elk antwoord.",
    ],
    needsApproval: [
      "Vervolgvragen als chips: de teksten moeten uit bestaande gegevens volgen of vaste vragen zijn",
      "Toekomstig voorstel (niet gebouwd): streaming van het antwoord en voorgestelde vervolgvragen uit de backend",
    ],
  },
  insights: {
    title: "Wijninzichten",
    route: "/insights",
    verdict: [
      "Beter dan de bestaande pagina en dan 1c: acht vragen met elk een eigen vorm in plaats van rijen horizontale balken.",
      "Twee grafieken (waarde per maand, geopende flessen per maand) zijn alleen een ontwerp: productie mag ze pas tonen als er betrouwbare historie is.",
    ],
    kept: [
      "Alle bestaande cijfers: flessen, wijnen, betaalde waarde, verdeling per soort, land en jaargang",
      "Elke grafiek heeft een tabel als alternatief",
    ],
    today: [
      "Bijna alles is een horizontale balk; grafieken zijn niet aan te raken en leiden nergens heen.",
    ],
    proposal: [
      "Wanneer drink je wat: een tijdlijn per wijn met de lijn van vandaag.",
      "Flessen per soort: een ring met de legenda als knoppen.",
      "Bezetting van je rekken: een ring per rek.",
      "Flessen per jaargang: kolommen; de stijl van je kelder: een radar; flessen per land: balken met de streken.",
      "Betaalde waarde per maand: een lijn; geopende flessen per maand: kolommen.",
    ],
    tryThis: [
      "Tik op een deel van de ring en daarna op 'Bekijk in je kelder': de kelder opent gefilterd.",
      "Tik op een jaargang: je ziet welke wijnen het zijn.",
      "Beweeg over de waardelijn.",
      "Kijk naar september bij geopende flessen: een maand zonder gegevens is gestippeld en heet onbekend, niet nul.",
    ],
    reused: [
      "ChartFrame, ColumnChart, BarList, LineChart, TasteRadar uit Fase 1b",
      "Nieuw en zelf getekend in SVG: ring, voortgangsring, vensterlijn, maandkolommen",
    ],
    benefits: [
      "Elke grafiek beantwoordt één vraag en leidt naar de flessen erachter.",
      "Geen chartbibliotheek: alles is lichte SVG.",
    ],
    tradeoffs: [
      "De pagina is lang op een telefoon; op desktop staan de blokken twee aan twee.",
      "De ring gebruikt vier vaste delen; rosé, dessert en versterkt vallen onder 'Overig' omdat meer kleuren niet meer te onderscheiden zijn.",
    ],
    needsApproval: [
      "Doorklikken van een grafiek naar de gefilterde kelder (akkoord voor ontwerp)",
      "Waarde en verbruik per maand: alleen met betrouwbare historische gegevens",
    ],
  },
  scanA: {
    title: "Scanner · A Volledig beeld",
    route: "/scan",
    verdict: [
      "Beter dan de bestaande scanner en dan 1c: de camera vult het hele scherm en de ontspanknop ligt onder je duim.",
      "Advies: A als hoofdrichting op een telefoon.",
    ],
    kept: [
      "De bestaande OCR, AI, limieten, privacyregel en gates: niets daarvan is aangeraakt",
      "De camera start pas na toestemming; de staten 'uit' en 'geen toegang' gebruiken de bestaande teksten",
      "Foto kiezen en handmatig invoeren blijven naast de ontspanknop staan",
    ],
    today: ["De camera is een vak binnen de pagina; knoppen staan eronder."],
    proposal: [
      "Zoeker over het hele scherm, met hoekmarkeringen voor het etiket.",
      "Boven: sluiten, de keuze één fles of meerdere, en flits.",
      "Onder: foto kiezen, ontspanknop, handmatig invoeren.",
      "Het resultaat schuift als blad over de bevroren foto, met de herkende wijn als eigen 2D-fles.",
    ],
    tryThis: [
      "Tik op de ontspanknop: 'Etiket lezen…' zonder percentage, daarna het resultaat.",
      "Pas naam of jaargang aan, kies het aantal en eventueel een plek.",
      "Voeg toe: het totaal van je kelder telt op.",
      "Gebruik de staten onder de telefoon om 'camera uit' en 'geen toegang' te zien.",
    ],
    reused: [
      "BottleGlyph, BottlePortrait, Stepper, RollingNumber",
      "De bestaande teksten uit scan.* (camera, lezen, privacy)",
    ],
    benefits: [
      "Het etiket is groter in beeld, dus makkelijker te richten.",
      "Alles is met één duim te bedienen.",
    ],
    tradeoffs: [
      "Flits is een voorstel: de bestaande scanner heeft die niet, en browsers ondersteunen hem niet overal. De knop mag alleen verschijnen waar het toestel het kan.",
      "De tabbalk is verborgen tijdens het scannen; sluiten staat linksboven.",
    ],
    needsApproval: [
      "Flits waar het toestel het ondersteunt",
      "Optioneel een plek kiezen bij het toevoegen (akkoord voor ontwerp)",
    ],
  },
  scanB: {
    title: "Scanner · B In de app",
    route: "/scan",
    verdict: [
      "Netter dan de bestaande scanner en veiliger om in te voeren: de tabbalk blijft staan en de opbouw van de pagina verandert niet.",
      "Minder meeslepend dan A; geschikt als desktop- en tabletvorm van dezelfde scanner.",
    ],
    kept: ["De bestaande shell met tabbalk", "Dezelfde staten, teksten en privacyregel als nu"],
    today: ["De camera is een klein vak met knoppen eronder."],
    proposal: [
      "Een grote afgeronde zoeker die de pagina vult, met de bediening erin.",
      "Controleren gebeurt op de pagina onder een strook van de foto.",
    ],
    tryThis: [
      "Maak een foto en controleer het resultaat.",
      "Wissel naar 'Meerdere' voor de aparte flow.",
    ],
    reused: ["Dezelfde onderdelen als variant A"],
    benefits: ["Je blijft in de app en kunt direct naar de kelder."],
    tradeoffs: ["De zoeker is kleiner dan in A."],
    needsApproval: ["Optioneel een plek kiezen bij het toevoegen"],
  },
  bulk: {
    title: "Meerdere flessen scannen",
    route: "/scan (bulk)",
    verdict: [
      "Dezelfde functies als de bestaande Bulk Scan (een foto per wijn, limiet van 20, per foto goedkeuren, bestemming kiezen), in een rustiger vorm.",
      "Beter in drie dingen: de camera blijft open tijdens het fotograferen, de lade toont per foto de echte status, en controleren is één lijst met de eigen 2D-fles per wijn.",
    ],
    kept: [
      "Limiet van 20 foto's, een foto per wijn, samenvoegen van dezelfde wijn",
      "Per foto goedkeuren voordat er iets wordt toegevoegd",
      "De Premium-gate en alle scanlogica; het prototype bevat alleen de vorm",
    ],
    today: [
      "Bulk Scan werkt, maar fotograferen, wachten en controleren staan door elkaar op één pagina.",
    ],
    proposal: [
      "Stap 1: fotograferen met een lade van miniaturen en 'x van y gelezen'.",
      "Stap 2: controleren in één lijst; wat aandacht vraagt staat erbij in woorden.",
      "Stap 3: een samenvatting met de flessen op een rij.",
    ],
    tryThis: [
      "Maak vier foto's en tik op 'Controleren'.",
      "Vul de ontbrekende jaargang in bij de crémant.",
      "Keur de foto's goed en voeg toe.",
    ],
    reused: ["BottleGlyph, Stepper, de teksten uit scan.bulk.*"],
    benefits: [
      "Je kunt doorfotograferen zonder te wachten.",
      "Je ziet in één lijst wat nog een blik nodig heeft.",
    ],
    tradeoffs: [
      "Het prototype stopt bij vier foto's; de limiet van 20 is alleen als teller getoond.",
    ],
    needsApproval: ["Herindeling van de bestaande Bulk Scan in drie stappen"],
  },
} satisfies Record<string, ScreenNotes>;
