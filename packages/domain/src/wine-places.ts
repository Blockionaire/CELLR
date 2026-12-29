import { normalizeText, WINE_COUNTRIES } from "./cellar";

/**
 * WHERE A WINE IS FROM, AS ONE PLACE. Country, region and appellation are three fields, but they name one place: a
 * wine from Alsace is French, whatever the country field says. This is the one rule set for that, for a label that
 * was read, a wine typed by hand, and what a wine profile offers to fill in. Pure and deterministic; no AI.
 *
 * - A name decides a country only when it is a place in ONE country. Names that exist in more than one country
 *   (`CROSS_BORDER`) and names that are also a style or an everyday word (`ALSO_WORDS`) never decide by themselves.
 * - A name that is not here is simply not known: it says nothing, and is never called wrong.
 * - Nothing here changes a field. It says what does not fit and what would (`placeIssue`), and what may be filled in
 *   where nothing was given (`derivePlace`, `fillPlace`); the caller shows it, the person decides.
 *
 * The names are pinned against the pairing engine's knowledge by a test (wine-places.test.ts), which is not used here
 * itself: it is large, and the browser's first load does not carry it.
 */

// ---- The names --------------------------------------------------------------------------------------------------

/**
 * Names of one country, comma-separated, as `normalizeText` writes them. French and Italian names stand under their
 * wine region (the names an appellation's region is filled in from, in its own language); "" is a name of which only
 * the country is used: one that spans regions, or a country whose appellations are called regions themselves.
 */
const PLACES: Record<string, Record<string, string>> = {
  FR: {
    Bordeaux:
      "bordeaux,bordelais,bordeaux superieur,bordeaux rouge,bordeaux blanc,bordeaux rose,bordeaux clairet,bordeaux sauvignon,medoc,haut medoc,margaux,pauillac,saint julien,st julien,saint estephe,st estephe,listrac,listrac medoc,moulis,moulis en medoc,pessac leognan,graves de vayres,saint emilion,st emilion,saint emilion grand cru,st emilion grand cru,lussac saint emilion,montagne saint emilion,puisseguin saint emilion,saint georges saint emilion,lussac st emilion,montagne st emilion,puisseguin st emilion,pomerol,lalande de pomerol,fronsac,canon fronsac,sauternes,barsac,loupiac,cadillac,sainte croix du mont,cerons,entre deux mers,cotes de bordeaux,cotes de bourg,blaye,blaye cotes de bordeaux,premieres cotes de blaye,castillon cotes de bordeaux,cotes de castillon,francs cotes de bordeaux,cadillac cotes de bordeaux,cremant de bordeaux",
    Bourgogne:
      "bourgogne,bourgogne rouge,bourgogne blanc,bourgogne chardonnay,bourgogne pinot noir,bourgogne aligote,bourgogne cote d or,bourgogne passetoutgrain,bourgogne passetoutgrains,bourgogne hautes cotes de nuits,bourgogne hautes cotes de beaune,bourgogne cote chalonnaise,coteaux bourguignons,cremant de bourgogne,hautes cotes de nuits,hautes cotes de beaune,cote d or,cote de nuits,cote de nuits villages,cote de beaune,cote de beaune villages,cote chalonnaise,maconnais,macon,macon villages,macon blanc,petit chablis,chablis premier cru,chablis 1er cru,chablis 1er,chablis grand cru,irancy,saint bris,marsannay,fixin,gevrey chambertin,chambertin,chambertin clos de beze,charmes chambertin,mazis chambertin,latricieres chambertin,griotte chambertin,chapelle chambertin,ruchottes chambertin,mazoyeres chambertin,morey saint denis,morey st denis,clos de la roche,clos saint denis,clos de tart,clos des lambrays,bonnes mares,chambolle musigny,musigny,vougeot,clos de vougeot,clos vougeot,vosne romanee,flagey echezeaux,echezeaux,grands echezeaux,richebourg,romanee saint vivant,la tache,romanee conti,la grande rue,nuits saint georges,nuits st georges,corton,aloxe corton,corton charlemagne,charlemagne,pernand vergelesses,ladoix,savigny les beaune,chorey les beaune,beaune,pommard,volnay,monthelie,auxey duresses,saint romain,meursault,puligny montrachet,chassagne montrachet,montrachet,le montrachet,batard montrachet,chevalier montrachet,bienvenues batard montrachet,criots batard montrachet,saint aubin,st aubin,santenay,maranges,bouzeron,rully,mercurey,givry,montagny,pouilly fuisse,pouilly loche,pouilly vinzelles,saint veran,st veran,vire clesse,bourgondie,burgund",
    Beaujolais:
      "beaujolais,beaujolais villages,beaujolais superieur,beaujolais nouveau,beaujolais primeur,brouilly,cote de brouilly,chenas,chiroubles,fleurie,julienas,morgon,moulin a vent,regnie,saint amour,st amour",
    Champagne: "coteaux champenois,rose des riceys",
    Alsace: "alsace,elsass,vin d alsace,alsace grand cru,cremant d alsace,elzas,elzass",
    Loire:
      "loire,val de loire,loire valley,vallee de la loire,cremant de loire,rose de loire,anjou,anjou blanc,anjou rouge,anjou villages,rose d anjou,cabernet d anjou,saumur,saumur blanc,saumur rouge,saumur brut,saumur mousseux,saumur champigny,savennieres,savennieres roche aux moines,coulee de serrant,coteaux du layon,coteaux de l aubance,quarts de chaume,bonnezeaux,chinon,bourgueil,saint nicolas de bourgueil,st nicolas de bourgueil,touraine,touraine sauvignon,touraine chenonceaux,cheverny,vouvray,vouvray sec,vouvray demi sec,vouvray moelleux,vouvray tendre,vouvray brut,vouvray petillant,montlouis,montlouis sur loire,montlouis sec,montlouis demi sec,montlouis moelleux,jasnieres,sancerre,pouilly fume,blanc fume de pouilly,menetou salon,quincy,reuilly,coteaux du giennois,muscadet,muscadet sur lie,muscadet sevre et maine,muscadet sevre maine,sevre et maine,muscadet coteaux de la loire,muscadet cotes de grandlieu,saint pourcain,loiredal,loirevallei,loiretal",
    Rhône:
      "rhone,rhone valley,vallee du rhone,cotes du rhone,cotes du rhone villages,plan de dieu,sablet,seguret,visan,signargues,cote rotie,condrieu,chateau grillet,saint joseph,st joseph,crozes hermitage,cornas,saint peray,chateauneuf du pape,chateauneuf,gigondas,vacqueyras,rasteau,cairanne,vinsobres,beaumes de venise,muscat de beaumes de venise,lirac,tavel,ventoux,luberon,grignan les adhemar,clairette de die,cremant de die,rhonedal,rhonevallei,rhonetal",
    Provence:
      "provence,cotes de provence,cotes de provence sainte victoire,coteaux d aix en provence,coteaux varois,coteaux varois en provence,bandol,cassis,bellet,palette,les baux de provence",
    Languedoc:
      "languedoc,coteaux du languedoc,pays d oc,la clape,corbieres,corbieres boutenac,fitou,minervois,minervois la liviniere,faugeres,saint chinian,st chinian,pic saint loup,pic st loup,picpoul de pinet,terrasses du larzac,limoux,cremant de limoux,blanquette de limoux,cabardes,malepere,muscat de frontignan,muscat de mireval,muscat de lunel,muscat de saint jean de minervois,vin de pays d oc,d oc",
    Roussillon:
      "roussillon,cotes du roussillon,cotes du roussillon villages,collioure,banyuls,banyuls grand cru,maury,rivesaltes,rivesaltes ambre,rivesaltes tuile,rivesaltes grenat,muscat de rivesaltes,cotes catalanes",
    "Sud-Ouest":
      "sud ouest,south west france,southwest france,bergerac,cotes de bergerac,pecharmant,monbazillac,saussignac,cahors,madiran,pacherenc du vic bilh,jurancon,jurancon sec,jurancon moelleux,irouleguy,gaillac,fronton,buzet,marcillac,cotes de gascogne,gascogne,cotes de duras,armagnac",
    Jura: "jura,cotes du jura,arbois,l etoile,chateau chalon,cremant du jura,macvin du jura",
    Savoie:
      "savoie,savoy,vin de savoie,apremont,chignin,chignin bergeron,abymes,crepy,seyssel,roussette de savoie,bugey,savoyen",
    Corse: "corse,corsica,vin de corse,patrimonio,ajaccio,ile de beaute,korsika",
    "": "vin de france,languedoc roussillon,sud de france,costieres de nimes,cotes de toul,cotes d auvergne",
  },
  IT: {
    Piemonte:
      "piemonte,langhe,langhe nebbiolo,nebbiolo langhe,langhe arneis,barolo,barbaresco,nebbiolo d alba,barbera d alba,barbera d alba superiore,dolcetto d alba,dolcetto di dogliani,dogliani,dolcetto d ovada,dolcetto di diano d alba,diano d alba,roero,roero rosso,roero arneis,barbera d asti,barbera d asti superiore,nizza,monferrato,barbera del monferrato,asti,asti spumante,moscato d asti,brachetto d acqui,gavi,gavi di gavi,cortese di gavi,gattinara,ghemme,lessona,bramaterra,carema,boca,alta langa,erbaluce di caluso,colli tortonesi,piemont",
    Toscana:
      "toscana,tuscany,maremma,maremma toscana,chianti,chianti classico,chianti classico riserva,chianti classico gran selezione,chianti superiore,chianti rufina,chianti colli senesi,chianti colli fiorentini,brunello di montalcino,rosso di montalcino,montalcino,sant antimo,vino nobile di montepulciano,nobile di montepulciano,rosso di montepulciano,bolgheri,bolgheri rosso,bolgheri superiore,bolgheri sassicaia,morellino di scansano,montecucco,vernaccia di san gimignano,carmignano,cortona,suvereto,val di cornia,elba,vin santo del chianti,vin santo del chianti classico,toscane,toskana",
    Veneto:
      "veneto,valpolicella,valpolicella classico,valpolicella superiore,valpolicella classico superiore,valpolicella ripasso,valpolicella superiore ripasso,valpolicella classico superiore ripasso,ripasso della valpolicella,amarone della valpolicella,amarone della valpolicella classico,recioto della valpolicella,recioto di soave,soave,soave classico,soave superiore,bardolino,bardolino classico,bardolino chiaretto,chiaretto di bardolino,custoza,conegliano valdobbiadene,conegliano valdobbiadene prosecco,valdobbiadene,asolo prosecco,colli euganei,colli berici,verona,veronese,venetie,venetien",
    Lombardia:
      "lombardia,lombardy,franciacorta,franciacorta saten,oltrepo pavese,valtellina,valtellina superiore,sforzato di valtellina,lombardije,lombardei",
    "Trentino-Alto Adige":
      "trentino,trentino alto adige,alto adige,sudtirol,suedtirol,south tyrol,sudtirol alto adige,alto adige sudtirol,trento doc,trentodoc,vigneti delle dolomiti,teroldego rotaliano,zuid tirol",
    "Friuli-Venezia Giulia":
      "friuli,friuli venezia giulia,collio,collio goriziano,friuli colli orientali,colli orientali del friuli,friuli isonzo,friuli grave,oslavia,friaul",
    Liguria:
      "liguria,cinque terre,rossese di dolceacqua,riviera ligure di ponente,ligurie,ligurien",
    "Valle d'Aosta": "valle d aosta,vallee d aoste,aosta valley,aostavallei,aostadal,aostatal",
    "Emilia-Romagna":
      "emilia romagna,emilia,romagna,romagna sangiovese,lambrusco di sorbara,lambrusco grasparossa,lambrusco grasparossa di castelvetro,lambrusco salamino,colli piacentini",
    Umbria:
      "umbria,montefalco,montefalco rosso,montefalco sagrantino,sagrantino di montefalco,torgiano,umbrie,umbrien",
    Marche:
      "marche,verdicchio dei castelli di jesi,verdicchio di matelica,rosso conero,conero,rosso piceno,offida,lacrima di morro d alba",
    Lazio: "lazio,latium,frascati,cesanese del piglio",
    Abruzzo:
      "abruzzo,abruzzi,montepulciano d abruzzo,montepulciano d abruzzo colline teramane,montepulciano d abruzzo cerasuolo,trebbiano d abruzzo,cerasuolo d abruzzo,terre di chieti,colline teramane,abruzzen",
    Molise: "molise,biferno,tintilia del molise",
    Campania:
      "campania,irpinia,taurasi,fiano di avellino,greco di tufo,falanghina del sannio,sannio,aglianico del taburno,campi flegrei,lacryma christi del vesuvio,vesuvio,falerno del massico,campanie,kampanien",
    Puglia:
      "puglia,apulia,salento,salento rosso,salice salentino,primitivo di manduria,castel del monte,gioia del colle,copertino,brindisi,apulie,apulien",
    Basilicata: "basilicata,aglianico del vulture",
    Calabria: "calabria,ciro,calabrie,kalabrien",
    Sicilia:
      "sicilia,sicily,terre siciliane,etna,etna rosso,etna bianco,cerasuolo di vittoria,vittoria,noto,faro,menfi,pantelleria,passito di pantelleria,moscato di pantelleria,sicilie,sizilien",
    Sardegna:
      "sardegna,sardinia,isola dei nuraghi,cannonau di sardegna,vermentino di sardegna,vermentino di gallura,carignano del sulcis,sardinie,sardinien",
    "": "vino d italia,lugana,delle venezie,venezie,pinot grigio delle venezie,tre venezie,prosecco superiore,prosecco doc,colli di luni,orvieto,orvieto classico",
  },
  ES: {
    "": "vino de espana,rioja,rioja alta,rioja alavesa,rioja oriental,rioja baja,rioja blanco,rioja rosado,rioja crianza,rioja reserva,rioja gran reserva,navarra,navarre,aragon,castilla y leon,castilla la mancha,castilla,la mancha,extremadura,catalunya,cataluna,catalonia,galicia,andalucia,andalusia,mallorca,islas canarias,canary islands,tenerife,lanzarote,ribera del duero,rueda,rueda verdejo,toro,cigales,arribes,bierzo,priorat,priorato,montsant,penedes,terra alta,tarragona,costers del segre,conca de barbera,emporda,alella,pla de bages,cava,corpinnat,cava de paraje calificado,rias baixas,val do salnes,ribeira sacra,ribeiro,monterrei,valdeorras,txakoli,txakolina,chacoli,getariako txakolina,bizkaiko txakolina,arabako txakolina,campo de borja,calatayud,somontano,jumilla,yecla,bullas,utiel requena,manchuela,almansa,valdepenas,ribera del guadiana,sierras de malaga,jerez,xeres,jerez xeres sherry,manzanilla sanlucar de barrameda,sanlucar de barrameda,montilla moriles,condado de huelva,binissalem,vinos de madrid,mentrida,sierra de gredos,vino de la tierra,catalonie,katalonien,andalusie,andalusien,galicie,galicien,canarische eilanden,kanarische inseln,kastilien und leon,castilie en leon",
  },
  PT: {
    "": "vinho de portugal,vinho verde,minho,moncao e melgaco,moncao melgaco,vinho verde alvarinho,alvarinho vinho verde,douro,douro doc,douro valley,duriense,tras os montes,dao,bairrada,beira interior,beira atlantico,lisboa,tejo,alentejo,alentejano,peninsula de setubal,setubal,moscatel de setubal,palmela,colares,bucelas,carcavelos,algarve,madeira island,ilha da madeira,azores,acores,pico,azoren",
  },
  DE: {
    "": "mosel saar ruwer,saar,ruwer,rheingau,rheinhessen,pfalz,palatinate,nahe,franken,frankenwein,ahr,mittelrhein,wurttemberg,wuerttemberg,sachsen,saale unstrut,hessische bergstrasse,kaiserstuhl,markgraflerland,deutscher sekt,palts,rijnhessen,saksen,deutscher wein",
  },
  AT: {
    "": "burgenland,mittelburgenland,sudburgenland,neusiedlersee,leithaberg,ruster ausbruch,rosalia,carnuntum,niederosterreich,niederoesterreich,lower austria,wachau,kamptal,kremstal,traisental,wagram,weinviertel,weinviertel dac,thermenregion,wien,wiener gemischter satz,steiermark,steirerland,sudsteiermark,weststeiermark,vulkanland steiermark,neder oostenrijk,wenen",
  },
  CH: {
    "": "valais,wallis,fendant,vaud,waadt,lavaux,dezaley,epesses,saint saphorin,geneve,genf,neuchatel,trois lacs,drei seen land,ticino,tessin,graubunden,grisons,bundner herrschaft,schaffhausen,thurgau,zurich,aargau,bielersee,lac de bienne",
  },
  LU: { "": "moselle luxembourgeoise,cremant de luxembourg" },
  BE: { "": "hageland,haspengouw,cotes de sambre et meuse" },
  NL: { "": "achterhoek,gelderland,betuwe" },
  GB: { "": "england,english,sussex,hampshire,kent,cornwall,wales" },
  HU: {
    "": "tokaji,tokaj hegyalja,tokaji aszu,tokaji furmint,tokaji szaraz,tokaji eszencia,eger,egri bikaver,egri csillag,villany,szekszard,sopron,somlo,nagy somlo,badacsony,balaton,balatonfured csopak,matra,etyek buda,mor,balatonmeer,plattensee",
  },
  SI: {
    "": "primorska,podravje,posavje,goriska brda,brda,vipava,vipavska dolina,vipava valley,stajerska slovenija,bizeljsko,dolenjska,bela krajina",
  },
  HR: {
    "": "dalmatia,dalmacija,dalmatinska zagora,peljesac,dingac,postup,hvar,korcula,slavonia,slavonija,plesivica,zagorje,kvarner,dalmatie,dalmatien,slavonie,slawonien",
  },
  RO: {
    "": "dealu mare,murfatlar,cotnari,recas,tarnave,transylvania,transilvania,dragasani,oltenia,transsylvanie,siebenburgen",
  },
  BG: {
    "": "thracian valley,thracian lowlands,trakiiska nizina,danubian plain,struma valley",
  },
  CZ: { "": "moravia,mikulovska,znojemska,slovacka,velkopavlovicka,moravie,mahren" },
  SK: { "": "malokarpatska,juznoslovenska,nitrianska,tokajska" },
  GR: {
    "": "naoussa,amyndeo,amyndeon,nemea,mantinia,peloponnese,peloponnisos,samos,muscat of samos,santorini,santorini assyrtiko,santorini vinsanto,crete,kriti,attica,attiki,drama,epanomi,paros,cephalonia,robola of cephalonia,macedonia greece,kreta,peloponnesos,peloponnes,attika",
  },
  TR: { "": "cappadocia,kapadokya,elazig,denizli" },
  GE: {
    "": "kakheti,imereti,kartli,racha,kindzmarauli,mukuzani,tsinandali,napareuli,khvanchkara,akhasheni",
  },
  MD: { "": "codru,stefan voda,valul lui traian,purcari" },
  LB: { "": "bekaa,bekaa valley,batroun" },
  IL: { "": "galilee,upper galilee" },
  US: {
    "": "california,oregon,washington,washington state,new york state,virginia,texas hill country,north coast,napa,napa valley,napa county,oakville,rutherford,stags leap district,stag s leap district,howell mountain,spring mountain,spring mountain district,mount veeder,calistoga,atlas peak,coombsville,sonoma,sonoma county,sonoma valley,sonoma coast,west sonoma coast,fort ross seaview,petaluma gap,russian river,russian river valley,green valley of russian river valley,alexander valley,knights valley,dry creek valley,carneros,los carneros,anderson valley,mendocino,mendocino county,lodi,paso robles,adelaida district,willow creek district,monterey,monterey county,santa cruz mountains,santa lucia highlands,santa barbara county,santa maria valley,santa ynez valley,santa rita hills,sta rita hills,willamette,willamette valley,dundee hills,eola amity hills,yamhill carlton,ribbon ridge,chehalem mountains,columbia valley,columbia gorge,walla walla,walla walla valley,red mountain,yakima valley,horse heaven hills,finger lakes,seneca lake,keuka lake,long island,californie,kalifornien",
  },
  CA: {
    "": "ontario,british columbia,niagara peninsula,okanagan,okanagan valley,similkameen valley,vancouver island,prince edward county,nova scotia",
  },
  MX: { "": "valle de guadalupe,baja california" },
  AR: {
    "": "mendoza,cuyo,lujan de cuyo,agrelo,perdriel,uco valley,valle de uco,tupungato,tunuyan,gualtallary,paraje altamira,altamira,vista flores,salta,cafayate,valles calchaquies,calchaqui valley,rio negro,neuquen,catamarca,san juan,famatina valley",
  },
  CL: {
    "": "valle central,maipo,maipo valley,valle del maipo,alto maipo,puente alto,colchagua,colchagua valley,valle de colchagua,apalta,rapel,rapel valley,valle del rapel,cachapoal,cachapoal valley,casablanca valley,valle de casablanca,leyda,leyda valley,aconcagua,aconcagua valley,limari,limari valley,elqui,elqui valley,curico,curico valley,maule,maule valley,valle del maule,itata,itata valley,bio bio,malleco",
  },
  UY: { "": "canelones,maldonado" },
  BR: { "": "serra gaucha,vale dos vinhedos,campanha gaucha" },
  PE: { "": "ica" },
  AU: {
    "": "south australia,south eastern australia,south east australia,western australia,new south wales,tasmania,barossa,barossa valley,barossa zone,eden valley,high eden,clare valley,polish hill,watervale,mclaren vale,fleurieu,adelaide hills,langhorne creek,coonawarra,limestone coast,wrattonbully,padthaway,hunter valley,lower hunter,mudgee,riverina,canberra district,yarra valley,mornington peninsula,geelong,heathcote,grampians,beechworth,macedon ranges,rutherglen,rutherglen muscat,king valley,margaret river,great southern,frankland river,tasmanie,tasmanien,zuid australie,west australie,sudaustralien,westaustralien",
  },
  NZ: {
    "": "marlborough,awatere,awatere valley,wairau,wairau valley,southern valleys,hawke s bay,hawkes bay,gimblett gravels,bridge pa,central otago,otago,gibbston,cromwell,martinborough,wairarapa,nelson,north canterbury,waipara,waitaki valley,gisborne,waiheke island,auckland",
  },
  ZA: {
    "": "western cape,coastal region,stellenbosch,simonsberg stellenbosch,helderberg,paarl,franschhoek,swartland,paardeberg,constantia,cape point,elgin,walker bay,hemel en aarde,hemel en aarde ridge,hemel en aarde valley,upper hemel en aarde valley,robertson,tulbagh,breede river valley,durbanville,darling,cape agulhas,elim,cederberg,citrusdal mountain,olifants river,vin de constance,westkaap,west kaap,westkap",
  },
  CN: { "": "ningxia,shandong,xinjiang" },
  JP: { "": "yamanashi,nagano,hokkaido" },
};

/**
 * Names that are a wine place in more than one country: alone they never decide one. The countries they may be are
 * offered to choose from, the likeliest first; a country the app has no entry for is left out of that offer.
 */
export const CROSS_BORDER: Readonly<Record<string, readonly string[]>> = {
  mosel: ["DE", "LU", "FR"],
  moezel: ["DE", "LU", "FR"],
  tokaj: ["HU", "SK"],
  istria: ["HR", "SI"],
  istra: ["HR", "SI"],
  istrie: ["HR", "SI"],
  istrien: ["HR", "SI"],
  kras: ["SI", "IT"],
  carso: ["IT", "SI"],
  karst: ["SI", "IT"],
  styria: ["AT", "SI"],
  stiermarken: ["AT", "SI"],
  stajerska: ["SI", "AT"],
  thrace: ["GR", "BG", "TR"],
  thracie: ["GR", "BG", "TR"],
  thrakien: ["GR", "BG", "TR"],
  macedonia: ["GR", "MK"],
  macedonie: ["GR", "MK"],
  "vin santo": ["IT", "GR"],
  vinsanto: ["GR", "IT"],
  aegean: ["GR", "TR"],
  banat: ["RO", "RS"],
  dobrogea: ["RO", "BG"],
  dobrudja: ["RO", "BG"],
  limburg: ["NL", "BE"],
  "zuid limburg": ["NL", "BE"],
  heuvelland: ["BE", "NL"],
  mergelland: ["NL", "BE"],
  "maasvallei limburg": ["NL", "BE"],
  baden: ["DE", "CH", "AT"],
  bodensee: ["DE", "CH", "AT"],
  "lake constance": ["DE", "CH", "AT"],
  geneva: ["CH", "US"],
  neuenburg: ["CH", "DE"],
  // the English name: also the foothills of Virginia and North Carolina ("Piemonte" is Italy)
  piedmont: ["IT", "US"],
  "la rioja": ["ES", "AR"],
  patagonia: ["AR", "CL"],
  patagonie: ["AR", "CL"],
  patagonien: ["AR", "CL"],
  cordoba: ["ES", "AR"],
  valencia: ["ES", "VE"],
  maipu: ["AR", "CL"],
  casablanca: ["CL", "MA"],
  melnik: ["BG", "CZ"],
  "central valley": ["CL", "US"],
  "san antonio valley": ["CL", "US"],
  "central coast": ["US", "AU"],
  georgia: ["GE", "US"],
  niagara: ["CA", "US"],
  "lake erie": ["CA", "US"],
  victoria: ["AU", "CA"],
  bendigo: ["AU", "NZ"],
  canterbury: ["NZ", "GB"],
  wellington: ["ZA", "NZ"],
};

/**
 * Names that are a place and also a style, a grape or an everyday word elsewhere ("California Champagne", an
 * Australian "Port", the grape Cariñena, a wine called "Graves"). Alone they never decide a country and never
 * contradict one; the country they usually mean is offered when none is given. With a legal term beside them
 * ("Champagne AOC") they are the place.
 */
export const ALSO_WORDS: Readonly<Record<string, readonly string[]>> = {
  champagne: ["FR"],
  burgundy: ["FR"],
  chablis: ["FR"],
  graves: ["FR"],
  // Shiraz in Australia ("Grange Hermitage"), Cinsault in South Africa
  hermitage: ["FR"],
  // also a sweet or simple white of Australia and the United States
  moselle: ["LU", "FR", "DE"],
  // also made in Germany, Austria and Belgium
  cremant: ["FR", "LU"],
  port: ["PT"],
  porto: ["PT"],
  "port wine": ["PT"],
  "tawny port": ["PT"],
  "ruby port": ["PT"],
  "vintage port": ["PT"],
  "white port": ["PT"],
  "porto tawny": ["PT"],
  "porto vintage": ["PT"],
  "vintage porto": ["PT"],
  "porto branco": ["PT"],
  madeira: ["PT"],
  "madeira wine": ["PT"],
  sherry: ["ES"],
  carinena: ["ES"],
  alicante: ["ES"],
  marsala: ["IT"],
  prosecco: ["IT"],
  lambrusco: ["IT"],
  tokay: ["HU"],
  sekt: ["DE", "AT"],
  // a grape of many countries, a grape and an Italian town: a wine is not from there because the word is on it
  // an orange wine; also an Australian region and a French town
  orange: [],
  muscat: [],
  montepulciano: [],
};

/**
 * Names that mean one country so nearly always that they decide it when none is given, and still are, or were, on a
 * wine of these countries too ("Rioja" from La Rioja in Argentina, an old Australian "Sauternes", a Greek "Cava", the
 * Swiss Jura). A person or a label that says that country is not told it is wrong.
 */
export const ALSO_IN: Readonly<Record<string, readonly string[]>> = {
  rioja: ["AR"],
  tokaji: ["SK"],
  jura: ["CH"],
  sauternes: ["AU", "US", "ZA"],
  chianti: ["US"],
  cava: ["GR", "AU"],
  asti: ["US"],
  quincy: ["US"],
  lodi: ["IT"],
  gisborne: ["AU"],
  elgin: ["US"],
  haspengouw: ["NL"],
  "san juan": ["US"],
  "valle central": ["AR"],
  jerez: ["MX"],
  faro: ["PT"],
  nizza: ["FR"],
  wellington: ["AU"],
};

/** Country names in a text beside the place ("Rioja, Argentina"): then the text itself says the country. */
const COUNTRY_WORDS: Readonly<Record<string, string>> = {
  FR: "france,frankrijk,frankreich",
  IT: "italy,italia,italie,italien",
  ES: "spain,espana,spanje,spanien",
  PT: "portugal",
  DE: "germany,deutschland,duitsland",
  AT: "austria,osterreich,oostenrijk",
  CH: "switzerland,schweiz,suisse,svizzera,zwitserland",
  LU: "luxembourg,luxemburg",
  BE: "belgium,belgique,belgie,belgien",
  NL: "netherlands,the netherlands,nederland,niederlande",
  GB: "united kingdom,great britain",
  HU: "hungary,hongarije,ungarn,magyarorszag",
  SK: "slovakia,slowakije,slowakei,slovensko",
  SI: "slovenia,slovenie,slowenien,slovenija",
  HR: "croatia,kroatie,kroatien,hrvatska",
  GR: "greece,griekenland,griechenland,hellas",
  US: "usa,united states,united states of america",
  CA: "canada,kanada",
  AR: "argentina,argentinie,argentinien",
  CL: "chile,chili",
  AU: "australia,australie,australien",
  NZ: "new zealand,nieuw zeeland,neuseeland",
  ZA: "south africa,zuid afrika,sudafrika,suid afrika",
};
let countryWords: Map<string, string> | null = null;
const countryNamed = (piece: string): string | null => {
  countryWords ??= new Map(
    Object.entries(COUNTRY_WORDS).flatMap(([code, names]) =>
      names.split(",").map((name) => [name, code] as const),
    ),
  );
  return countryWords.get(normalizeText(piece)) ?? null;
};

/** The wine region such a word means when it is the place: only to see that two names are the same one. */
const WORD_REGIONS: Readonly<Record<string, string>> = {
  champagne: "Champagne",
  burgundy: "Bourgogne",
  chablis: "Bourgogne",
  graves: "Bordeaux",
  hermitage: "Rhône",
  marsala: "Sicilia",
};

/** The regions whose wines may rightly carry each other's name: a difference between these is not a contradiction. */
const NEIGHBOURS: readonly (readonly [string, string])[] = [
  ["Bourgogne", "Beaujolais"],
  ["Languedoc", "Roussillon"],
  ["Languedoc", "Sud-Ouest"],
  ["Languedoc", "Rhône"],
  ["Rhône", "Provence"],
  ["Jura", "Savoie"],
  ["Veneto", "Friuli-Venezia Giulia"],
  ["Veneto", "Lombardia"],
  ["Veneto", "Trentino-Alto Adige"],
];

// ---- Looking a name up -------------------------------------------------------------------------------------------

/** What is known of a name on a label. */
export interface KnownPlace {
  /** The countries it can be in, likeliest first. */
  countries: readonly string[];
  /** Countries that carry the name too, now and then: they decide nothing, and are never called wrong (`ALSO_IN`). */
  also: readonly string[];
  /** The wine region it is (in), in its own language; null where that is not kept. */
  region: string | null;
  /** Also a style or an everyday word: it decides nothing by itself. */
  word: boolean;
}

let index: Map<string, KnownPlace> | null = null;
/** Built on first use: most screens never ask. */
function places(): Map<string, KnownPlace> {
  if (index) return index;
  const map = new Map<string, KnownPlace>();
  for (const [country, regions] of Object.entries(PLACES))
    for (const [region, names] of Object.entries(regions))
      for (const name of names.split(","))
        map.set(name, {
          countries: [country],
          also: ALSO_IN[name] ?? [],
          region: region || null,
          word: false,
        });
  for (const [name, countries] of Object.entries(CROSS_BORDER))
    map.set(name, { countries, also: ALSO_IN[name] ?? [], region: null, word: false });
  for (const [name, countries] of Object.entries(ALSO_WORDS))
    map.set(name, { countries, also: [], region: WORD_REGIONS[name] ?? null, word: true });
  return (index = map);
}

/** Every name in the table with what it says: for tests and reviews of the data. */
export const allPlaces = (): ReadonlyMap<string, KnownPlace> => places();

/** The legal words around an appellation's name, on labels of the countries that use them. */
const LEGAL = new RegExp(
  "\\b(?:" +
    [
      "appellation d origine (?:controlee|protegee)",
      "appellation (?=.+ (?:controlee|protegee)$)",
      "(?:controlee|protegee)$",
      "indication geographique protegee",
      "denominazione di origine controllata(?: e garantita)?",
      "denominazione di origine protetta",
      "indicazione geografica (?:tipica|protetta)",
      "denominacion de origen(?: calificada| protegida| qualificada)?",
      "denominacao de origem(?: controlada| protegida)?",
      "vinho regional",
      "vin de pays(?: (?:des|de|du|d))?",
      "vino de la tierra(?: (?:de|del))?",
      "wine of origin|wyn van oorsprong|w o|wo",
      "(?:deutscher )?(?:qualitatswein|qualitaetswein|pradikatswein|praedikatswein|landwein)",
      "aoc|aop|igp|docg|doca|doc|dop|doq|igt|do|dac|pdo|pgi|ava|vqa",
      // the same with dots ("D.O.Ca."), as normalizeText leaves them
      "a o c|a o p|i g p|d o c g|d o c a|d o ca|d o c|d o p|d o q|i g t|d o",
    ].join("|") +
    ")\\b",
  "g",
);

/** Words after a name that say how good or which colour it is, not where. */
const TRAILING = new Set(
  "grand cru classe premier 1er superieur superiore classico riserva reserva reserve gran crianza selezione rouge blanc rose rosso bianco rosato tinto blanco rosado red white".split(
    " ",
  ),
);

const squeeze = (text: string) => text.replace(/\s+/g, " ").trim();

/** Those of them that only say the colour. */
const COLOURS = new Set(
  "rouge blanc rose rosso bianco rosato tinto blanco rosado red white".split(" "),
);

interface LookedUp {
  key: string;
  known: KnownPlace | null;
  /** It had its legal words with it: "Toscana IGT". */
  legal: boolean;
  /** What followed the name about quality or colour. */
  rest: readonly string[];
}
/** One name, without its legal words and without what follows it about quality or colour. */
function lookUp(piece: string): LookedUp {
  const said = normalizeText(piece);
  const table = places();
  const bare = squeeze(said.replace(LEGAL, " "));
  const legal = bare !== said && bare !== "";
  // "Vin de Pays d'Oc", "IGP Oc": only the legal words make this one a place
  const plain = legal && bare === "oc" ? "pays d oc" : bare;
  const asPlace = (known: KnownPlace): KnownPlace =>
    known.word && legal && known.countries.length === 1 ? { ...known, word: false } : known;
  const direct = table.get(said);
  if (direct) return { key: said, known: direct, legal: false, rest: [] };
  const words = plain.split(" ");
  for (let n = words.length; n > 0; n--) {
    const key = words.slice(0, n).join(" ");
    const known = table.get(key);
    if (known) return { key, known: asPlace(known), legal, rest: words.slice(n) };
    if (!TRAILING.has(words[n - 1]!)) break;
  }
  return { key: plain, known: null, legal, rest: [] };
}

/** One name as this table keeps it, without its legal words and what follows about quality: "Barolo DOCG" → "barolo". */
export const placeKey = (text: string): string => lookUp(text).key;

/**
 * Names of a whole region, with many appellations in it or none of its own: as the only thing known of where a wine is
 * from, they do not tell two wines of one estate apart, and they are what is left when the real name was not read.
 * Not here: a region whose name is the appellation on nearly every bottle (Champagne, Alsace, Mosel, Rioja).
 */
const BROAD = new Set(
  // France
  (
    "bordeaux,bordelais,bordeaux rouge,bordeaux blanc,bordeaux rose,bourgogne,bourgogne rouge,bourgogne blanc,burgundy," +
    "beaujolais,loire,val de loire,loire valley,vallee de la loire,rhone,rhone valley,vallee du rhone,provence," +
    "languedoc,languedoc roussillon,roussillon,sud ouest,south west france,southwest france,jura,savoie,savoy,savoyen," +
    "corse,corsica,korsika,sud de france," +
    // Italy
    "piemonte,piedmont,langhe,toscana,tuscany,maremma,veneto,lombardia,lombardy,lombardije,lombardei,trentino," +
    "trentino alto adige,alto adige,sudtirol,suedtirol,south tyrol,zuid tirol,friuli,friuli venezia giulia,friaul," +
    "liguria,ligurie,ligurien,emilia romagna,emilia,romagna,umbria,umbrie,umbrien,marche,lazio,latium,abruzzo,abruzzi," +
    "abruzzen,molise,campania,campanie,kampanien,puglia,apulia,apulie,apulien,salento,basilicata,calabria,calabrie," +
    "kalabrien,sicilia,sicily,sicilie,sizilien,terre siciliane,sardegna,sardinia,sardinie,sardinien,vino d italia," +
    "delle venezie,venezie,tre venezie," +
    // Spain and Portugal
    "vino de espana,castilla y leon,castilla la mancha,castilla,aragon,extremadura,catalunya,cataluna,catalonia,galicia," +
    "andalucia,andalusia,mallorca,islas canarias,canary islands,vinho de portugal,lisboa,tejo,alentejano,duriense,minho," +
    // elsewhere in Europe
    "deutscher wein,steiermark,styria," +
    "england,english,wales,balaton,dalmatia,dalmacija,peloponnese,peloponnisos,crete,kriti,kreta,macedonia," +
    // other continents
    "new york state,virginia,north coast,ontario,british columbia,cuyo,patagonia,western australia,new south wales," +
    "victoria,tasmania"
  ).split(","),
);

/**
 * Broad names that are the whole legal origin of the wines that carry them, each spelling with the one it is kept as: a
 * "California" wine has no smaller name that went unread. Only when the label itself says it: the check before sharing
 * (./shared-profile) looks for that.
 */
const WHOLE_ORIGINS: ReadonlyMap<string, string> = new Map(
  [
    "vin de france",
    "california,californie,kalifornien",
    "oregon",
    "washington,washington state",
    "central coast",
    "mendoza",
    "valle central,central valley",
    "south australia,zuid australie,sudaustralien",
    "south eastern australia,south east australia",
    "western cape,westkaap,west kaap,westkap",
    "coastal region",
    "burgenland",
    "niederosterreich,niederoesterreich,lower austria,neder oostenrijk",
  ].flatMap((line) => {
    const names = line.split(",");
    return names.map((name) => [name, names[0]!] as const);
  }),
);
/** The spellings of such an origin, by the name it is kept as; none for any other place. */
export const wholeOriginNames = (key: string): readonly string[] =>
  [...WHOLE_ORIGINS].flatMap(([name, kept]) => (kept === key ? [name] : []));

export interface ExactPlace {
  /** The name without its legal words, with what it says about quality: "Barolo Riserva DOCG" → "barolo riserva". */
  key: string;
  /** Only a country or a whole region, and not said to be the appellation itself ("Toscana IGT" is). */
  broad: boolean;
}
/** "California, USA" and "Bordeaux France" without the country, which an identity has already. */
function withoutCountry(text: string): string {
  const named = pieces(text).filter((p) => countryNamed(p) === null);
  if (named.length === 0) return text;
  const name = named.join(" ");
  const words = normalizeText(name).split(" ");
  if (lookUp(name).known) return name;
  const n = [1, 2].find((k) => words.length > k && countryNamed(words.slice(-k).join(" ")));
  return n ? words.slice(0, -n).join(" ") : name;
}
/**
 * A name to tell wines apart by. `placeKey` answers where a wine is from, and there "Barolo Riserva" is Barolo; here
 * it is another wine than a Barolo, so nothing is dropped but legal words and the colour.
 */
export function exactPlace(text: string): ExactPlace {
  const whole = lookUp(withoutCountry(text));
  // "Douro DOC" stands in the table beside "Douro"
  const bare = squeeze(whole.key.replace(LEGAL, " "));
  const found = bare !== "" && places().has(bare) ? bare : whole.key;
  const name = WHOLE_ORIGINS.get(found) ?? found;
  const wide = (piece: string): boolean => {
    if (countryNamed(piece) !== null) return true;
    const { key, legal } = lookUp(piece);
    if (BROAD.has(key)) return !legal;
    // "Bordeaux France"
    const words = key.split(" ");
    return words.length > 1 && countryNamed(words.at(-1)!) !== null
      ? wide(words.slice(0, -1).join(" "))
      : false;
  };
  return {
    key: [name, ...whole.rest.filter((w) => !COLOURS.has(w))].join(" "),
    broad: pieces(text).every(wide),
  };
}
export const broadPlaces = (): ReadonlySet<string> => BROAD;

/** The names in one field: "Pauillac, Bordeaux" and "Rioja (Alavesa)" hold two. */
const pieces = (text: string) =>
  text
    .split(/[,;/|()·•]| [-–—] /)
    .map((p) => p.trim())
    .filter(Boolean);

/** A list of cards asks the same few names again and again: the answers are kept, and thrown away when they are many. */
const answers = new Map<string, KnownPlace | null>();
const ANSWERS = 500;

/**
 * What a field's text says about where the wine is from, or null when none of it is known. With more than one name
 * in it, the first known one that decides counts, and only where the others agree. A country named beside the place
 * ("Patagonia, Chile") is the text's own answer.
 */
export function knownPlace(text: string | null | undefined): KnownPlace | null {
  if (!text) return null;
  const kept = answers.get(text);
  if (kept !== undefined) return kept;
  if (answers.size >= ANSWERS) answers.clear();
  const known = readPlace(text);
  answers.set(text, known);
  return known;
}

function readPlace(text: string): KnownPlace | null {
  const whole = lookUp(text).known;
  if (whole) return whole;
  const parts = pieces(text);
  const named = [...new Set(parts.map(countryNamed).filter((c): c is string => c !== null))];
  const found = parts
    .filter((p) => countryNamed(p) === null)
    .map((p) => lookUp(p).known)
    .filter((k): k is KnownPlace => k !== null);
  const deciding = found.filter((k) => !k.word);
  if (named.length > 0) {
    const [country] = named;
    // two countries, or a country the place is not in: this field decides nothing
    if (named.length > 1 || parts.length < 2) return null;
    if (deciding.some((k) => ![...k.countries, ...k.also].includes(country!))) return null;
    const home = found.find((k) => k.region && k.countries.includes(country!));
    return { countries: [country!], also: [], region: home?.region ?? null, word: false };
  }
  if (deciding.length === 0) return found[0] ?? null;
  const agreed = (of: (k: KnownPlace) => readonly string[]) =>
    of(deciding[0]!).filter((c) => deciding.every((k) => of(k).includes(c)));
  const countries = agreed((k) => k.countries);
  if (countries.length === 0) return null; // names that contradict each other: this field decides nothing
  return {
    countries,
    also: agreed((k) => [...k.countries, ...k.also]).filter((c) => !countries.includes(c)),
    region: deciding.find((k) => k.region)?.region ?? null,
    word: false,
  };
}

// ---- The three fields together -------------------------------------------------------------------------------------

/** Country, region and appellation as given; empty text is nothing given. */
export interface PlaceFields {
  countryCode?: string | null | undefined;
  region?: string | null | undefined;
  appellation?: string | null | undefined;
}

/**
 * What does not fit, or is still open, at one field: never applied, only shown with what would fit.
 * - `differs`: what the field says is not where the name beside it is;
 * - `open`: no country is given and the names allow these.
 */
export interface PlaceIssue {
  field: "countryCode" | "region";
  kind: "differs" | "open";
  /** The name it rests on, as it was given ("Alsace"). */
  because: string;
  /** What would fit: country codes, or the name of a region. Never empty. */
  options: readonly string[];
  /** The name is also a style or a word: it may well not be the place at all. */
  word: boolean;
}

/**
 * Which sentence says it (`addBottle.placeCheck` in the messages): the same choice on the website and in the app.
 * `itself`: the name is the region's own ("Beaujolais"), so "it is in Beaujolais" would say nothing.
 */
export function placeSentence(
  issue: PlaceIssue,
): "region" | "itself" | "word" | "differs" | "open" {
  if (issue.field === "region")
    return lookUp(issue.because).key === normalizeText(issue.options[0]!) ? "itself" : "region";
  return issue.word ? "word" : issue.kind;
}

const said = (text: string | null | undefined): string | null => {
  const t = (text ?? "").trim();
  return t === "" ? null : t;
};

const sameRegion = (a: string, b: string) =>
  a === b || NEIGHBOURS.some(([x, y]) => (x === a && y === b) || (x === b && y === a));

/** Of these countries, the ones a person can choose here; all of them when that leaves none. */
const offer = (countries: readonly string[]): readonly string[] => {
  const known = [...new Set(countries)].filter((c) =>
    (WINE_COUNTRIES as readonly string[]).includes(c),
  );
  return known.length > 0 ? known : countries;
};

/** The countries these names leave possible, and the name that says so; null when none of them decides. */
function countriesOf(fields: PlaceFields): {
  countries: readonly string[];
  /** Countries that carry these names too: not called wrong. */
  also: readonly string[];
  because: string;
  /** Region and appellation are in different countries: `countries` are then the appellation's. */
  clash: { countries: readonly string[] } | null;
} | null {
  const appellation = said(fields.appellation);
  const region = said(fields.region);
  const a = knownPlace(appellation);
  const r = knownPlace(region);
  const first = a && !a.word ? { known: a, because: appellation! } : null;
  const second = r && !r.word ? { known: r, because: region! } : null;
  if (!first || !second) {
    const only = first ?? second;
    return (
      only && {
        countries: only.known.countries,
        also: only.known.also,
        because: only.because,
        clash: null,
      }
    );
  }
  const both = first.known.countries.filter((c) => second.known.countries.includes(c));
  const wide = (k: KnownPlace) => [...k.countries, ...k.also];
  const also = wide(first.known).filter((c) => wide(second.known).includes(c));
  return both.length > 0
    ? { countries: both, also, because: first.because, clash: null }
    : {
        countries: first.known.countries,
        also,
        because: first.because,
        clash: { countries: second.known.countries },
      };
}

/**
 * The first thing to look at in these three fields, or null when they fit or nothing is known about them. An
 * appellation says more than a region, and a region more than a country.
 */
export function placeIssue(fields: PlaceFields): PlaceIssue | null {
  const country = said(fields.countryCode)?.toUpperCase() ?? null;
  const names = countriesOf(fields);
  if (names) {
    const { countries, also, because, clash } = names;
    if (!country)
      return {
        field: "countryCode",
        kind: "open",
        because,
        options: offer([...countries, ...(clash?.countries ?? [])]),
        word: false,
      };
    if (!countries.includes(country) && !also.includes(country))
      return {
        field: "countryCode",
        kind: "differs",
        because,
        options: offer(countries),
        word: false,
      };
  }
  const a = knownPlace(fields.appellation);
  const r = knownPlace(fields.region);
  // (not when the country given is one that only carries the name too: its Jura is another one)
  const elsewhere = country && names && !names.countries.includes(country);
  if (a && !a.word && a.region && r && !r.word && !elsewhere) {
    // the appellation lies in one region, and the region field names another one (or another country's)
    const other = r.region ? !sameRegion(a.region, r.region) : names?.clash != null;
    if (other)
      return {
        field: "region",
        kind: "differs",
        because: said(fields.appellation)!,
        options: [a.region],
        word: false,
      };
  }
  if (!country && !names) {
    const word = [
      { known: a, text: said(fields.appellation) },
      { known: r, text: said(fields.region) },
    ].find((w) => w.known?.word && w.known.countries.length > 0);
    if (word)
      return {
        field: "countryCode",
        kind: "open",
        because: word.text!,
        options: offer(word.known!.countries),
        word: true,
      };
  }
  return null;
}

/** Whether what is given contradicts itself (an open country does not). */
export const placeContradicts = (fields: PlaceFields): boolean =>
  placeIssue(fields)?.kind === "differs";

/**
 * What follows from the names where nothing was given: the country, when they leave exactly one, and the region an
 * appellation lies in. Worked out, not read: whoever shows it says so. Nothing from names that contradict each other.
 */
export function derivePlace(fields: PlaceFields): {
  countryCode: string | null;
  region: string | null;
} {
  const names = countriesOf(fields);
  const country = said(fields.countryCode);
  const appellation = knownPlace(fields.appellation);
  return {
    countryCode:
      !country && names && !names.clash && names.countries.length === 1
        ? names.countries[0]!
        : null,
    region:
      !said(fields.region) && appellation && !appellation.word && !placeContradicts(fields)
        ? appellation.region
        : null,
  };
}

/** Two names of the same place: the same words, or names of the same wine region ("Burgundy" and "Bourgogne"). */
function samePlace(a: string, b: string): boolean {
  if (lookUp(a).key === lookUp(b).key) return true;
  const x = knownPlace(a)?.region;
  const y = knownPlace(b)?.region;
  return !!x && !!y && sameRegion(x, y);
}

/**
 * What another source (a wine profile) may fill in where the wine has nothing, judged as ONE place and never field by
 * field: "Alsace" from the label with another country from the source is no place at all. Nothing is filled in when
 * the source's own answer contradicts itself, or contradicts what is there. Names are only added when the source
 * means the place that is there already; what is there is never changed.
 */
export function fillPlace(
  known: PlaceFields,
  offered: PlaceFields,
): { countryCode?: string; region?: string; appellation?: string } {
  const have = {
    countryCode: said(known.countryCode)?.toUpperCase() ?? null,
    region: said(known.region),
    appellation: said(known.appellation),
  };
  const gives = {
    countryCode: said(offered.countryCode)?.toUpperCase() ?? null,
    region: said(offered.region),
    appellation: said(offered.appellation),
  };
  if (have.countryCode && gives.countryCode && have.countryCode !== gives.countryCode) return {};
  const merged = {
    countryCode: have.countryCode ?? gives.countryCode,
    region: have.region ?? gives.region,
    appellation: have.appellation ?? gives.appellation,
  };
  if (placeContradicts(gives) || placeContradicts(merged)) return {};
  // a name that now and then is another country's still means its own one here: nobody said otherwise
  const own = countriesOf(have);
  if (!have.countryCode && gives.countryCode && own && !own.countries.includes(gives.countryCode))
    return {};
  const haveNames = [have.region, have.appellation].filter((v): v is string => v !== null);
  const giveNames = [gives.region, gives.appellation].filter((v): v is string => v !== null);
  // a name of the one against a name of the other, whichever field each stands in
  const clash = haveNames.some((h) =>
    giveNames.some((g) =>
      placeContradicts({ countryCode: merged.countryCode, region: h, appellation: g }),
    ),
  );
  if (clash) return {};
  const same =
    haveNames.length === 0 ||
    giveNames.length === 0 ||
    haveNames.some((h) => giveNames.some((g) => samePlace(h, g)));
  // Another name than the wine's, and nothing says they are one place: only a country the wine's own name confirms.
  const country =
    !have.countryCode && gives.countryCode
      ? same || own?.countries.includes(gives.countryCode)
        ? gives.countryCode
        : null
      : null;
  return {
    ...(country ? { countryCode: country } : {}),
    ...(same && !have.region && gives.region ? { region: gives.region } : {}),
    ...(same && !have.appellation && gives.appellation ? { appellation: gives.appellation } : {}),
  };
}

/** The names to choose from, in one sentence: "France or Luxembourg". The same on the website and in the app. */
export function namesToChoose(names: readonly string[], locale: string): string {
  const or = locale.startsWith("nl") ? "of" : "or";
  return names.length < 2
    ? (names[0] ?? "")
    : `${names.slice(0, -1).join(", ")} ${or} ${names.at(-1)}`;
}
