/**
 * What each prototype is for: what the screen shows today, what is proposed, what to try, what was reused, what it
 * should win and what it costs. Written for the owner's review, in Dutch like the prototypes themselves.
 */
export type ScreenKey = "home" | "cellar" | "wine" | "sommelier" | "insights" | "scan";

export interface ScreenNotes {
  title: string;
  /** The real route this is a proposal for. */
  route: string;
  today: string[];
  proposal: string[];
  tryThis: string[];
  reused: string[];
  benefits: string[];
  tradeoffs: string[];
  /** Changes in behaviour, not only in presentation: built in production only after separate approval. */
  needsApproval: string[];
  /** Phase 1d: what of the existing screen is kept on purpose. */
  kept?: string[];
  /** Phase 1d: is this better than the existing screen, and on what grounds; if not, the advice is to keep it. */
  verdict?: string[];
}

export const SCREENS: ReadonlyArray<{ key: ScreenKey; label: string; href: string }> = [
  { key: "home", label: "Home", href: "/design/prototypes/home" },
  { key: "cellar", label: "Wijnkelder", href: "/design/prototypes/cellar" },
  { key: "wine", label: "Wijndetail", href: "/design/prototypes/wine" },
  { key: "sommelier", label: "AI-sommelier", href: "/design/prototypes/sommelier" },
  { key: "insights", label: "Wijninzichten", href: "/design/prototypes/insights" },
  { key: "scan", label: "Scanner", href: "/design/prototypes/scan" },
];

export const NOTES: Record<ScreenKey, ScreenNotes> = {
  home: {
    title: "Home",
    route: "/",
    today: [
      "De hero vraagt 'Wat drinken we vanavond?' en toont een lege flesomtrek: de wijn zelf staat pas een stap verder.",
      "De regel met inzichten wordt op een telefoon afgekapt en de cijfers over je kelder zijn klein.",
      "Kaarten hebben elk hun eigen afronding, schaduw en opbouw.",
    ],
    proposal: [
      "De fles van vanavond staat in de hero, met de reden erbij in gewone woorden en één hoofdactie.",
      "Drie kerncijfers direct onder de hero: flessen, nu op dronk en geschatte waarde.",
      "Een plank 'Nu op dronk' met flessen die je kunt aanraken, en één rustige melding voor wat aandacht vraagt.",
    ],
    tryThis: [
      "Tik op 'Iets anders': de hero wisselt naar de volgende fles die op dronk is.",
      "Tik op een fles op de plank: de fles reist mee naar de wijnpagina.",
      "Tik op een kerncijfer: je komt in Inzichten.",
    ],
    reused: [
      "WinePicture en BottleGlyph (bestaande fles)",
      "Card (hero, plain), StatTile, RollingNumber, Sparkline",
      "SectionHeader, StatusPill, Banner, Timeline, Button (tonal)",
    ],
    benefits: [
      "De eerste blik is een fles, geen vraag: het scherm voelt als een wijn-app en niet als een dashboard.",
      "Eén tik minder naar de fles van vanavond.",
      "Kelderstatus in drie cijfers zonder naar Inzichten te hoeven.",
    ],
    tradeoffs: [
      "De keuze in de hero is hier een vaste regel (in het drinkvenster, meeste flessen eerst). In productie blijft de bestaande Vanavond-logica leidend; het prototype verandert die niet.",
      "Meer op het eerste scherm betekent een iets langere pagina. De plank scrolt daarom horizontaal.",
    ],
    needsApproval: [
      "De drie kerncijfers op Home tonen is nieuw gedrag van de pagina (data bestaat al).",
    ],
  },
  cellar: {
    title: "Wijnkelder",
    route: "/cellar",
    today: [
      "Vijf lagen bediening boven de eerste fles: titel, inzichtenkaart, weergavekeuze, zoekveld en chips. Op een telefoon is er ruimte voor één rij flessen.",
      "'Rekken' wordt afgekapt in de weergavekeuze.",
      "Wisselen van raster naar lijst duurt merkbaar lang bij een grote kelder (baseline: 208 tot 832 ms).",
    ],
    proposal: [
      "Compacte kop met het aantal, zoeken achter één knop, filters in één rij met aantallen.",
      "Twee volle rijen flessen boven de vouw op 390 bij 844.",
      "Rekken als bezetting: per rek een balk en een plattegrond waarin je een fles kunt aanwijzen.",
    ],
    tryThis: [
      "Kies een of meer types: de aantallen staan al in de chips.",
      "Wissel tussen Raster, Lijst en Rekken.",
      "Tik in Rekken op een gevulde plek: je ziet welke wijn er ligt.",
      "Tik op het hart, of open het menu rechtsboven voor de sortering.",
      "Tik op een fles: hij reist mee naar de wijnpagina.",
    ],
    reused: [
      "WinePicture (met gedeelde overgang), SlotMap-idee uit de bestaande flespagina",
      "PageHeader (compact), ChipGroup, Segmented, Menu, Field",
      "Card (interactive), StatusPill, ProgressBar, EmptyState",
    ],
    benefits: [
      "De fles is de held: meer wijn en minder bediening in beeld.",
      "Filters vertellen vooraf wat ze opleveren, dus geen lege resultaten als verrassing.",
      "Bezetting van rekken is in één blik te lezen.",
    ],
    tradeoffs: [
      "Zoeken staat achter een knop: één tik extra voor wie altijd zoekt.",
      "De inzichtenkaart verdwijnt van dit scherm en leeft op Home en in Inzichten.",
      "De 3D-weergave is hier niet nagebouwd: die blijft zoals hij is en krijgt alleen de nieuwe kop.",
    ],
    needsApproval: [
      "Filter en sortering in de URL bewaren (zodat terug-navigeren je keuze onthoudt) is gedragsverandering.",
      "De plaats van de inzichtenkaart wijzigt.",
    ],
  },
  wine: {
    title: "Wijndetail",
    route: "/cellar/[vintageId]",
    today: [
      "Een sterke hero, maar daaronder één lange pagina zonder navigatie tussen de onderdelen.",
      "Actiebalk en navigatiebalk stapelen onderaan: samen ruim een zesde van het scherm.",
      "Het drinkvenster is een jaartalbereik en een statische grafiek: vooruitkijken kan niet.",
    ],
    proposal: [
      "De hero blijft, met de feiten die je het vaakst zoekt direct eronder: aantal, plek en jouw score.",
      "Drie tabbladen in plaats van een lange pagina: Overzicht, Smaak en Geschiedenis.",
      "Een drinkvenster waar je doorheen schuift, en een smaakprofiel als vorm.",
      "Eén hoofdactie onderaan; de rest zit in het menu.",
    ],
    tryThis: [
      "Schuif door het drinkvenster: de regel erboven zegt in welk stadium de wijn dan is.",
      "Wissel naar Smaak en geef sterren (toetsen 1 tot 5 werken ook).",
      "Tik op 'Open een fles': het aantal telt echt af en de geschiedenis krijgt een regel.",
      "Open het menu rechtsboven.",
    ],
    reused: [
      "WinePicture met jaartal-watermerk, SlotMap, Stars en StarsInput",
      "Segmented, DrinkWindow, TasteRadar, ChartFrame, Timeline",
      "Sheet (met vaste voet), Stepper, Menu, StatusPill, Card (tile)",
    ],
    benefits: [
      "Minder scrollen: elk onderdeel is één tik ver.",
      "Het drinkvenster beantwoordt 'wanneer?' in plaats van alleen 'nu'.",
      "Eén duidelijke hoofdactie, minder dubbele balken.",
    ],
    tradeoffs: [
      "Tabbladen verbergen inhoud die nu door scrollen zichtbaar is. Daarom staat het belangrijkste op Overzicht.",
      "Het smaakprofiel toont alleen wat jij hebt ingevuld; zonder proefnotities blijft het leeg en wordt het niet geschat.",
      "Bronnen, communityscores en catalogusgegevens zijn hier weggelaten; ze krijgen een eigen tabblad in fase 3 en 5.",
    ],
    needsApproval: ["Het gekozen tabblad in de URL bewaren is gedragsverandering."],
  },
  sommelier: {
    title: "AI-sommelier",
    route: "/sommelier",
    today: [
      "Het lege gesprek opent met een koopcheck-kaart en losse voorbeeldvragen; de fles speelt geen rol tot er een antwoord is.",
      "De wachttoestand is een pulserende regel.",
      "Na een lang antwoord moet je zelf naar het nieuwste scrollen.",
    ],
    proposal: [
      "Een aanbeveling is een kaart met de fles, de redenen als feiten uit je eigen kelder en directe acties.",
      "Alternatieven staan ingeklapt onder de eerste keuze.",
      "De invoer blijft onderaan; voorbeeldvragen staan klaar als het gesprek leeg is.",
    ],
    tryThis: [
      "Tik op een voorbeeldvraag: het voorbereide antwoord verschijnt direct.",
      "Klap de alternatieven open en tik op 'Bekijk wijn'.",
      "Typ zelf iets: het prototype zegt eerlijk dat er geen AI achter zit.",
      "Bekijk de wachttoestand met de schakelaar bovenaan.",
    ],
    reused: [
      "WinePicture, Card (plain, tile), StatusPill, Disclosure",
      "Chip, Textarea, Button (icon), ChatSkeleton, PageHeader (compact)",
    ],
    benefits: [
      "Een aanbeveling voelt als een fles die je kunt pakken, niet als een alinea.",
      "De redenen zijn controleerbaar: ze staan ook op de wijnpagina.",
      "Minder scrollen door inklappen.",
    ],
    tradeoffs: [
      "De antwoorden hier zijn vooraf geschreven en zo gemarkeerd. Er wordt geen AI aangeroepen en er wordt geen denkproces nagespeeld.",
      "Het echte antwoord streamt niet; de wachttoestand blijft dus een skelet in de vorm van het antwoord, zonder voortgang.",
      "De kaartvorm vraagt dat het bestaande antwoordformaat de wijn en de redenen los aanlevert. Dat doet het interactieve antwoord al; er verandert niets aan prompts of contracten.",
    ],
    needsApproval: [],
  },
  insights: {
    title: "Wijninzichten",
    route: "/insights",
    today: [
      "Tegels met een streepje als er geen data is nemen de halve eerste schermhoogte in.",
      "Grafieken zijn statisch: je kunt niets aanwijzen of uitdiepen.",
      "De donut maakt dicht bij elkaar liggende waarden moeilijk te vergelijken.",
    ],
    proposal: [
      "Eén groot kerncijfer met trendlijn, daaronder alleen tegels die iets te melden hebben.",
      "Elke grafiek is aan te raken en heeft een tabel; een keuze toont eronder de wijnen die erbij horen.",
      "De donut wordt een dunne balk met aantallen en aandelen in de legenda.",
    ],
    tryThis: [
      "Tik op een drinkfase: de wijnen in die fase verschijnen eronder.",
      "Tik op een regio of een jaargang voor hetzelfde.",
      "Sleep over de waardelijn.",
      "Open 'Tabel' bij een grafiek.",
    ],
    reused: [
      "StatTile, RollingNumber, Sparkline, Card",
      "ChartFrame, SegmentedBar, BarList, ColumnChart, LineChart, TasteRadar",
      "WinePicture (lijstregels), StatusPill, SectionHeader",
    ],
    benefits: [
      "Van 'kijken naar' naar 'vragen aan' je kelder: elke grafiek leidt naar flessen.",
      "Leesbaar zonder kleur te hoeven onderscheiden, en volledig met toetsenbord.",
      "Geen lege tegels meer boven de vouw.",
    ],
    tradeoffs: [
      "Drie seriekleuren en niet meer: een vierde reeks wordt 'Overig' of een tweede grafiek.",
      "De waardelijn toont alleen wat uit ingevoerde prijzen volgt; er is geen marktwaarde en dat staat erbij.",
      "Uitdiepen toont een lijst op dezelfde pagina; doorklikken naar een gefilterde kelder is een latere stap.",
    ],
    needsApproval: [
      "Vanuit een grafiek doorlinken naar een gefilterde kelder vraagt filterstatus in de URL.",
    ],
  },
  scan: {
    title: "Scanner en scan-review",
    route: "/scan",
    today: [
      "Eerlijk en robuust, maar camera, lezen en controleren ogen als drie losse schermen.",
      "Na toevoegen is er weinig beloning: de fles is er gewoon.",
      "Niet zichtbaar welke velden van het etiket komen en welke zijn aangevuld.",
    ],
    proposal: [
      "Eén herkenbare flow met drie benoemde stappen: Foto, Controle, Plek.",
      "In de controle staat per veld waar het vandaan komt, in woorden.",
      "Een kort moment van succes, en daarna meteen de vraag waar de fles komt te liggen.",
    ],
    tryThis: [
      "Tik op de sluiterknop: je gaat naar de controle met een voorbereid resultaat.",
      "Pas het aantal aan en tik op 'Toevoegen aan kelder'.",
      "Kies een vrije plek in het rek en rond af.",
      "Bekijk de leesstaat met de schakelaar bovenaan.",
    ],
    reused: [
      "BottleGlyph en WinePicture, ProgressSteps, Field, Stepper",
      "StatusPill, Banner, Card, RollingNumber, Button",
      "Succesring en getekend vinkje (motion-tokens)",
    ],
    benefits: [
      "Je weet steeds waar je bent en wat er nog komt.",
      "Vertrouwen: je ziet wat gelezen is en wat je moet nakijken.",
      "Een plek kiezen wordt onderdeel van toevoegen in plaats van iets voor later.",
    ],
    tradeoffs: [
      "In het prototype staat de camera uit en is het resultaat voorbereid; er wordt niets gelezen en er loopt geen voortgangsbalk.",
      "De leesstaat toont bewust geen percentage: de app weet niet hoe ver het lezen is.",
      "Er staat geen zekerheidspercentage bij velden. De bron in woorden is wat de app werkelijk weet.",
      "Bulkscannen is niet nagebouwd; het krijgt dezelfde stappen in fase 4.",
    ],
    needsApproval: [
      "De plek kiezen direct na het toevoegen is een wijziging in de volgorde van de flow.",
    ],
  },
};
