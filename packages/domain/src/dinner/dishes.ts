import { normalizeText } from "../cellar";
import { DISHES, DISH_GROUPS, type Dish, type DishGroup, type DishId } from "../pairing";

/**
 * THE 46 DISHES IN WORDS, English and Dutch: what a dish is called, the words people look for it with, one line of
 * advice about the food and the glass, and the grapes that have long been poured with it. From the old Wijnkelder
 * app (`pairings.js`), which had them in Dutch only; the taste targets of the same dishes are in `pairing.ts`.
 * The advice is about taste. It says nothing about health, allergies or how much to drink.
 */

export const DINNER_LANGUAGES = ["en", "nl"] as const;
export type DinnerLanguage = (typeof DINNER_LANGUAGES)[number];

interface Words {
  name: string;
  tip: string;
  /** More words that lead here, separated by spaces; the name itself always does. */
  find: string;
}
export interface DinnerDish {
  /** Grapes that are classic with it, by the names in `grapes.ts`. */
  grapes: readonly string[];
  en: Words;
  nl: Words;
}

const dish = (grapes: string, en: Words, nl: Words): DinnerDish => ({
  grapes: grapes.split(", "),
  en,
  nl,
});

/**
 * How well each colour suits a dish, where dinner differs from the shared table in `pairing.ts`. That table also
 * feeds the website's evening advice, whose quality is measured (`scripts/sommelier-eval`): a number changed there
 * changes that advice, so what only this question needs stands here.
 */
export const DINNER_COLOURS: Readonly<Partial<Record<DishId, Dish["weights"]>>> = {
  // The tip's own advice: a light red with salmon, a dry sherry with a creamy soup.
  "oily-fish": { white: 1, rose: 0.8, red: 0.7, sparkling: 0.5 },
  soup: { white: 0.9, rose: 0.7, red: 0.6, fortified: 0.7 },
  // Who has only white or rosé may drink it with these: "could work", where the shared table says no.
  "pasta-tomato": { red: 1, rose: 0.6, white: 0.6 },
  pizza: { red: 1, rose: 0.6, white: 0.6, sparkling: 0.4 },
  // Sweet red and fortified wine stand up to chocolate; a Sauternes rarely does.
  chocolate: { fortified: 1, dessert: 0.6, red: 0.5 },
};

export const DINNER_DISHES: Readonly<Record<DishId, DinnerDish>> = {
  // Red meat
  steak: dish(
    "Cabernet Sauvignon, Malbec, Syrah, Merlot, Tempranillo",
    {
      name: "Steak",
      find: "beef sirloin entrecote rib eye ribeye tenderloin fillet tournedos roast beef",
      tip: "Fat and protein soften firm tannin, so a sturdy red tastes rounder beside it.",
    },
    {
      name: "Biefstuk",
      find: "rund rundvlees entrecote ribeye ossenhaas tournedos rosbief steak",
      tip: "Vet en eiwit maken stevige tannine zachter: een stoere rode wijn smaakt er ronder bij.",
    },
  ),
  stew: dish(
    "Grenache, Syrah, Merlot, Tempranillo, Montepulciano, Negroamaro",
    {
      name: "Beef stew",
      find: "braised casserole bourguignon goulash pot roast short rib ossobuco slow cooked",
      tip: "Slow-cooked meat is tender. The wine need not be tough, but it should be warm and ripe.",
    },
    {
      name: "Stoofvlees",
      find: "draadjesvlees sudderlap hachee goulash stoofpot stoverij boeuf bourguignon ossobuco",
      tip: "Lang gegaard vlees is zacht. De wijn hoeft niet stoer te zijn, wel warm en rijp.",
    },
  ),
  lamb: dish(
    "Cabernet Sauvignon, Syrah, Grenache, Tempranillo, Merlot, Sangiovese",
    {
      name: "Lamb",
      find: "rack leg chops shank lamb mutton moussaka",
      tip: "Lamb with rosemary and garlic is a classic beside Rhône and Bordeaux.",
    },
    {
      name: "Lamsvlees",
      find: "lam lamsrack lamsbout lamskotelet lamsschenkel moussaka",
      tip: "Lam met rozemarijn en knoflook is een klassieker bij Rhône en Bordeaux.",
    },
  ),
  game: dish(
    "Pinot Noir, Syrah, Nebbiolo, Mourvèdre, Cabernet Franc, Blaufränkisch",
    {
      name: "Game",
      find: "venison deer hare wild boar pheasant partridge rabbit",
      tip: "Game likes a wine with some age: earthy, mature notes find each other.",
    },
    {
      name: "Wild",
      find: "hert ree haas zwijn fazant patrijs konijn hazenpeper hertenbiefstuk wildstoofpot",
      tip: "Wild houdt van wijn met wat rijping: aardse, gerijpte tonen zoeken elkaar op.",
    },
  ),
  barbecue: dish(
    "Syrah, Zinfandel, Primitivo, Malbec, Mourvèdre, Pinotage",
    {
      name: "Barbecue",
      find: "bbq grill grilled ribs spare ribs brisket pulled pork skewers sausage",
      tip: "Smoke and a sweet marinade ask for a generous, fruity wine.",
    },
    {
      name: "Barbecue",
      find: "bbq gegrild grillen spareribs ribs brisket pulled pork saté spies grillworst",
      tip: "Rook en een zoete marinade vragen om een gulle, fruitige wijn.",
    },
  ),
  burger: dish(
    "Zinfandel, Malbec, Merlot, Primitivo, Grenache",
    {
      name: "Burger",
      find: "hamburger cheeseburger smash burger meatball",
      tip: "Juicy and savoury: a fruity red without too much tannin sits best with it.",
    },
    {
      name: "Hamburger",
      find: "burger cheeseburger smashburger gehaktbal",
      tip: "Sappig en hartig: een fruitige rode zonder al te veel tannine werkt het prettigst.",
    },
  ),
  charcuterie: dish(
    "Gamay, Barbera, Grenache, Mencía, Zweigelt, Cinsault",
    {
      name: "Charcuterie",
      find: "sausage cold cuts ham salami chorizo prosciutto pate terrine cured meat platter",
      tip: "Salt and fat want acidity. A light red with fresh acidity cuts straight through.",
    },
    {
      name: "Worst en charcuterie",
      find: "vleeswaren ham salami chorizo paté terrine droge worst borrelplank rookworst",
      tip: "Zout en vet vragen zuur. Een lichte rode met frisse zuren snijdt er dwars doorheen.",
    },
  ),
  // Poultry
  chicken: dish(
    "Chardonnay, Pinot Noir, Viognier, Grenache Blanc, Gamay",
    {
      name: "Roast chicken",
      find: "poultry chicken breast thighs coq au vin schnitzel",
      tip: "The most easy-going dish there is: white Burgundy or a light red, both are right.",
    },
    {
      name: "Gebraden kip",
      find: "gevogelte kipfilet kippendijen coq au vin kipschnitzel braadkip",
      tip: "Het meest meegaande gerecht dat er is: witte Bourgogne of een lichte rode, allebei goed.",
    },
  ),
  duck: dish(
    "Pinot Noir, Syrah, Malbec, Sangiovese, Nebbiolo",
    {
      name: "Duck",
      find: "duck breast magret confit goose",
      tip: "Duck with a fruit sauce? Then the wine may have some ripe fruit of its own.",
    },
    {
      name: "Eend",
      find: "eendenborst magret confit gans eendenbout",
      tip: "Eend met fruitsaus? Dan mag de wijn zelf ook wat rijp fruit hebben.",
    },
  ),
  "festive-bird": dish(
    "Pinot Noir, Chardonnay, Grenache, Riesling",
    {
      name: "Turkey",
      find: "christmas thanksgiving guinea fowl capon festive bird",
      tip: "With many side dishes on the table, a medium-weight wine that drowns nothing out wins.",
    },
    {
      name: "Kalkoen",
      find: "kerst feestgevogelte parelhoen kapoen",
      tip: "Met veel bijgerechten op tafel wint een middelzware wijn die niets overstemt.",
    },
  ),
  // Pork
  pork: dish(
    "Pinot Noir, Gamay, Chenin Blanc, Riesling, Grenache, Barbera",
    {
      name: "Pork",
      find: "tenderloin chop loin roast pork schnitzel cordon bleu",
      tip: "Pork sits between white and red: a white with some body or a light red both work.",
    },
    {
      name: "Varkensvlees",
      find: "varkenshaas karbonade procureur fricandeau schnitzel cordon bleu",
      tip: "Varken zit tussen wit en rood in: een witte met body of een lichte rode werken allebei.",
    },
  ),
  "pork-belly": dish(
    "Chenin Blanc, Riesling, Gamay",
    {
      name: "Pork belly",
      find: "bacon rillettes crackling choucroute sauerkraut",
      tip: "Richness calls for acidity. A Vouvray or a dry Riesling makes the dish lighter.",
    },
    {
      name: "Buikspek",
      find: "spek speklap rillette zuurkool choucroute",
      tip: "Vet vraagt om zuur. Een Vouvray of droge Riesling maakt het gerecht lichter.",
    },
  ),
  // Fish
  "white-fish": dish(
    "Sauvignon Blanc, Albariño, Chardonnay, Melon de Bourgogne, Picpoul, Vermentino, Assyrtiko",
    {
      name: "White fish",
      find: "fish cod sole sea bass halibut plaice haddock turbot monkfish",
      tip: "The more delicate the fish, the calmer the wine: no oak, but some tension.",
    },
    {
      name: "Witte vis",
      find: "vis kabeljauw tong zeebaars heilbot schol tarbot zeeduivel koolvis",
      tip: "Hoe delicater de vis, hoe rustiger de wijn. Geen hout, wel spanning.",
    },
  ),
  "oily-fish": dish(
    "Chardonnay, Pinot Noir, Pinot Gris, Grüner Veltliner",
    {
      name: "Salmon or tuna",
      find: "fish oily fish trout mackerel sardines swordfish",
      tip: "Salmon can take a light red: this is the fish where Pinot Noir truly fits.",
    },
    {
      name: "Zalm of tonijn",
      find: "vis vette vis forel makreel sardines zwaardvis",
      tip: "Zalm kan tegen een lichte rode: dit is de vis waar Pinot Noir echt bij past.",
    },
  ),
  shellfish: dish(
    "Melon de Bourgogne, Albariño, Picpoul, Xarel·lo, Assyrtiko",
    {
      name: "Shellfish",
      find: "seafood oysters mussels prawns shrimp lobster crab scallops clams",
      tip: "Oysters with Muscadet, or with Champagne: salt against acidity.",
    },
    {
      name: "Schaal- en schelpdieren",
      find: "zeevruchten oesters mosselen garnalen kreeft krab coquilles vongole kokkels",
      tip: "Oesters met Muscadet, of met Champagne: zout tegen zuur.",
    },
  ),
  "smoked-fish": dish(
    "Riesling, Grüner Veltliner, Chenin Blanc, Gewürztraminer",
    {
      name: "Smoked fish",
      find: "smoked salmon eel trout mackerel gravlax",
      tip: "Smoke and a hint of sweetness in the wine are a surprisingly strong pair.",
    },
    {
      name: "Gerookte vis",
      find: "gerookte zalm paling forel makreel gravad lax",
      tip: "Rook en een vleugje restzoet in de wijn zijn een verrassend sterke combinatie.",
    },
  ),
  "fish-soup": dish(
    "Vermentino, Grenache Blanc, Clairette, Marsanne, Roussanne",
    {
      name: "Fish soup",
      find: "bouillabaisse chowder seafood stew",
      tip: "A soup from the south of France with a wine from there: a sturdy rosé fits very well.",
    },
    {
      name: "Vissoep",
      find: "bouillabaisse soep visstoofpot",
      tip: "Zuid-Franse soep, Zuid-Franse wijn: een stevige rosé past er heel goed bij.",
    },
  ),
  // Pasta and rice
  "pasta-tomato": dish(
    "Sangiovese, Barbera, Montepulciano, Nero d'Avola, Primitivo",
    {
      name: "Pasta with tomato sauce",
      find: "spaghetti penne pomodoro arrabbiata napoletana gnocchi",
      tip: "Tomato is sharp. A wine with less acidity soon tastes flat beside it.",
    },
    {
      name: "Pasta met tomatensaus",
      find: "spaghetti penne pomodoro arrabbiata napoletana gnocchi",
      tip: "Tomaat is zuur. Een wijn met minder zuur smaakt daarnaast al snel slap.",
    },
  ),
  "pasta-cream": dish(
    "Chardonnay, Verdicchio, Pinot Blanc, Garganega",
    {
      name: "Pasta with cream sauce",
      find: "carbonara alfredo tagliatelle cacio e pepe four cheese",
      tip: "Cream needs acidity as a counterweight, or the whole becomes too filling.",
    },
    {
      name: "Pasta met roomsaus",
      find: "carbonara alfredo tagliatelle cacio e pepe vier kazen",
      tip: "Room vraagt zuur als tegenwicht, anders wordt het geheel te vullend.",
    },
  ),
  ragu: dish(
    "Sangiovese, Barbera, Nebbiolo, Montepulciano, Aglianico",
    {
      name: "Lasagne or ragù",
      find: "lasagna bolognese pasta meat sauce mince cannelloni",
      tip: "Chianti Classico with lasagne became a cliché because it simply works.",
    },
    {
      name: "Lasagne of ragù",
      find: "lasagna bolognese pasta gehaktsaus gehakt cannelloni",
      tip: "Een Chianti Classico bij lasagne is een cliché omdat het gewoon klopt.",
    },
  ),
  risotto: dish(
    "Chardonnay, Arneis, Cortese, Garganega, Pinot Blanc",
    {
      name: "Risotto",
      find: "rice arancini paella",
      tip: "Butter and cheese make it rich: a white with some body and fresh acidity keeps up.",
    },
    {
      name: "Risotto",
      find: "rijst arancini paella",
      tip: "Boter en kaas maken het rijk: een witte met wat body en frisse zuren houdt dat bij.",
    },
  ),
  pizza: dish(
    "Sangiovese, Montepulciano, Barbera, Primitivo, Frappato",
    {
      name: "Pizza",
      find: "margherita pepperoni calzone focaccia",
      tip: "Tomato and cheese: fresh, red and Italian is all it takes.",
    },
    {
      name: "Pizza",
      find: "margherita pepperoni salami calzone focaccia",
      tip: "Tomaat en kaas: fris, rood en Italiaans is genoeg.",
    },
  ),
  // Vegetarian
  salad: dish(
    "Sauvignon Blanc, Grüner Veltliner, Vermentino, Pinot Grigio, Verdejo",
    {
      name: "Fresh salad",
      find: "green salad vegetables asparagus caesar nicoise",
      tip: "Mind the dressing: the sharper it is, the fresher the wine should be.",
    },
    {
      name: "Frisse salade",
      find: "groene salade sla groente asperges caesar nicoise",
      tip: "Let op de dressing: hoe zuurder die is, hoe frisser de wijn moet zijn.",
    },
  ),
  "roasted-veg": dish(
    "Grenache, Syrah, Vermentino, Chenin Blanc, Sangiovese",
    {
      name: "Roasted vegetables",
      find: "aubergine eggplant courgette pepper ratatouille pumpkin cauliflower",
      tip: "Roasting makes vegetables sweet and smoky: a wine with some spice may join in.",
    },
    {
      name: "Geroosterde groenten",
      find: "aubergine courgette paprika ratatouille pompoen bloemkool ovengroente",
      tip: "Roosteren maakt groente zoet en rokerig: daar mag een kruidige wijn bij.",
    },
  ),
  mushrooms: dish(
    "Nebbiolo, Pinot Noir, Sangiovese, Chardonnay, Savagnin",
    {
      name: "Mushrooms or truffle",
      find: "porcini truffle chanterelle portobello",
      tip: "Earthy looks for earthy: a mature Barolo with truffle is a pair of old friends.",
    },
    {
      name: "Paddenstoelen of truffel",
      find: "champignons cantharellen eekhoorntjesbrood portobello truffel",
      tip: "Aards zoekt aards: een gerijpte Barolo en truffel zijn oude vrienden.",
    },
  ),
  quiche: dish(
    "Pinot Blanc, Chenin Blanc, Chardonnay, Riesling, Sylvaner",
    {
      name: "Quiche or savoury tart",
      find: "tart flammkuchen onion tart savoury pie",
      tip: "A Pinot Blanc from Alsace is almost the standard answer here.",
    },
    {
      name: "Quiche of hartige taart",
      find: "hartige taart flammkuchen uientaart plaattaart",
      tip: "Een Pinot Blanc uit de Elzas is hier bijna het standaardantwoord.",
    },
  ),
  pulses: dish(
    "Sangiovese, Grenache, Mencía, Godello, Xinomavro",
    {
      name: "Lentils, beans or chickpeas",
      find: "pulses lentils beans chickpeas hummus falafel cassoulet chili",
      tip: "Earthy pulses like a spicy wine with something rustic about it.",
    },
    {
      name: "Linzen, bonen of kikkererwten",
      find: "peulvruchten linzen bonen kikkererwten hummus falafel cassoulet chili",
      tip: "Aardse peulvruchten houden van een kruidige, wat rustieke wijn.",
    },
  ),
  "veggie-burger": dish(
    "Gamay, Pinot Noir, Grenache, Chenin Blanc",
    {
      name: "Veggie burger or tofu",
      find: "vegetarian burger vegan tofu tempeh seitan",
      tip: "Look at the sauce and the seasoning first: they decide more than the burger itself.",
    },
    {
      name: "Vegaburger of tofu",
      find: "vegetarische burger vegan veganistisch tofu tempeh seitan",
      tip: "Kijk vooral naar de saus en de kruiding: die bepalen meer dan de burger zelf.",
    },
  ),
  // Asian
  sushi: dish(
    "Riesling, Grüner Veltliner, Albariño, Assyrtiko",
    {
      name: "Sushi or sashimi",
      find: "japanese raw fish poke bowl ceviche tuna tartare",
      tip: "Wasabi and ginger like a wine that is fresh, and may be just off-dry.",
    },
    {
      name: "Sushi of sashimi",
      find: "japans rauwe vis poke bowl ceviche tonijntartaar",
      tip: "Wasabi en gember houden van een frisse wijn, die net niet helemaal droog mag zijn.",
    },
  ),
  thai: dish(
    "Riesling, Gewürztraminer, Pinot Gris, Torrontés, Moschofilero",
    {
      name: "Thai or Vietnamese",
      find: "pad thai green curry pho spring rolls coconut",
      tip: "Hot and sweet together: an off-dry Riesling cools the heat.",
    },
    {
      name: "Thais of Vietnamees",
      find: "pad thai groene curry pho loempia kokos",
      tip: "Pittig en zoet samen: een halfdroge Riesling koelt de hitte.",
    },
  ),
  curry: dish(
    "Gewürztraminer, Riesling, Viognier, Pinot Gris",
    {
      name: "Indian curry",
      find: "tikka masala korma tandoori biryani dal madras",
      tip: "Avoid firm tannin: it only makes spicy food sharper.",
    },
    {
      name: "Indiase curry",
      find: "tikka masala korma tandoori biryani dal madras kerrie",
      tip: "Vermijd stevige tannine: die maakt pittig eten alleen maar scherper.",
    },
  ),
  chinese: dish(
    "Riesling, Pinot Gris, Gamay, Pinot Noir, Chenin Blanc",
    {
      name: "Chinese or stir-fry",
      find: "wok noodles dim sum peking duck sweet and sour fried rice indonesian",
      tip: "Sweet and sour on the plate wants acidity and a touch of sweetness in the glass.",
    },
    {
      name: "Chinees of wok",
      find: "roerbak noedels mie dim sum babi pangang nasi bami zoetzuur indonesisch rijsttafel",
      tip: "Zoetzuur in het gerecht wil zuur en een beetje zoet in het glas.",
    },
  ),
  // Cheese
  "hard-cheese": dish(
    "Cabernet Sauvignon, Tempranillo, Nebbiolo, Touriga Nacional, Syrah",
    {
      name: "Hard or aged cheese",
      find: "gouda cheddar comte parmesan manchego gruyere cheese board",
      tip: "Aged Gouda and a tawny port bring out the caramel in each other.",
    },
    {
      name: "Oude of harde kaas",
      find: "oude kaas gouda cheddar comté parmezaan manchego gruyère kaasplank",
      tip: "Oude Gouda en een tawny port halen de karamel in elkaar naar boven.",
    },
  ),
  "soft-cheese": dish(
    "Chardonnay, Chenin Blanc, Sauvignon Blanc",
    {
      name: "Brie or camembert",
      find: "soft cheese brie camembert fondue raclette",
      tip: "Brie and Champagne: the bubbles lift the fat and bring the cheese back.",
    },
    {
      name: "Brie of camembert",
      find: "zachte kaas brie camembert kaasfondue raclette",
      tip: "Brie en Champagne: de bubbels vegen het vet weg en zetten de kaas weer aan.",
    },
  ),
  "blue-cheese": dish(
    "Sémillon, Pedro Ximénez, Touriga Nacional, Riesling, Furmint",
    {
      name: "Blue cheese",
      find: "roquefort stilton gorgonzola",
      tip: "Salt against sweet: Roquefort with Sauternes, Stilton with port.",
    },
    {
      name: "Blauwe kaas",
      find: "roquefort stilton gorgonzola schimmelkaas",
      tip: "Zout tegen zoet: Roquefort met Sauternes, Stilton met port.",
    },
  ),
  "goat-cheese": dish(
    "Sauvignon Blanc, Chenin Blanc, Melon de Bourgogne",
    {
      name: "Goat cheese",
      find: "goats cheese chevre feta",
      tip: "Sancerre with crottin de Chavignol: the same place, and you can taste it.",
    },
    {
      name: "Geitenkaas",
      find: "geit chèvre feta",
      tip: "Sancerre bij crottin de Chavignol: dezelfde streek, en dat proef je.",
    },
  ),
  // Dessert
  chocolate: dish(
    "Touriga Nacional, Pedro Ximénez, Grenache",
    {
      name: "Chocolate dessert",
      find: "mousse brownie fondant chocolate cake truffles",
      tip: "The wine should be sweeter than the dessert, or it tastes sour.",
    },
    {
      name: "Chocoladedessert",
      find: "chocolade chocolademousse brownie moelleux chocoladetaart bonbon",
      tip: "De wijn moet zoeter zijn dan het dessert, anders smaakt hij zuur.",
    },
  ),
  "fruit-tart": dish(
    "Riesling, Chenin Blanc, Moscato, Furmint, Sémillon",
    {
      name: "Fruit tart or apple pie",
      find: "apple pie tarte tatin cake cheesecake strawberries crumble",
      tip: "A Coteaux du Layon or an Auslese: sweet, with enough acidity to stay fresh.",
    },
    {
      name: "Fruittaart of appeltaart",
      find: "appeltaart tarte tatin taart cheesecake aardbeien crumble",
      tip: "Een Coteaux du Layon of een Auslese: zoet, met genoeg zuur om fris te blijven.",
    },
  ),
  custard: dish(
    "Sémillon, Pedro Ximénez, Muscat, Petit Manseng",
    {
      name: "Crème brûlée or custard",
      find: "creme brulee flan panna cotta tiramisu caramel",
      tip: "Caramel looks for caramel: Sauternes, or an old PX sherry.",
    },
    {
      name: "Crème brûlée of custard",
      find: "vla flan panna cotta tiramisu karamel",
      tip: "Karamel zoekt karamel: Sauternes, of een oude PX-sherry.",
    },
  ),
  "ice-cream": dish(
    "Moscato, Muscat, Zibibbo",
    {
      name: "Ice cream or sorbet",
      find: "gelato sundae sorbet dame blanche",
      tip: "Moscato d'Asti with ice cream: light, sweet and full of fruit.",
    },
    {
      name: "IJs of sorbet",
      find: "roomijs gelato sorbet dame blanche",
      tip: "Moscato d'Asti bij ijs: licht, zoet en vol fruit.",
    },
  ),
  // Snacks
  aperitif: dish(
    "Xarel·lo, Albariño, Palomino",
    {
      name: "Nibbles",
      find: "aperitif appetizers snacks olives tapas canapes bruschetta crisps",
      tip: "A dry fino sherry with olives and almonds: that is how Spain does it.",
    },
    {
      name: "Borrelhapjes",
      find: "aperitief borrel hapjes olijven tapas toastjes bruschetta chips",
      tip: "Een droge fino sherry bij olijven en amandelen: zo doen ze het in Spanje.",
    },
  ),
  nuts: dish(
    "Palomino, Savagnin, Chardonnay, Verdelho",
    {
      name: "Nuts",
      find: "almonds walnuts hazelnuts cashew",
      tip: "Amontillado and walnuts: both nutty, and they strengthen each other.",
    },
    {
      name: "Noten",
      find: "nootjes amandelen walnoten hazelnoten cashew",
      tip: "Amontillado en walnoten: allebei nootachtig, en ze versterken elkaar.",
    },
  ),
  fries: dish(
    "Glera, Xarel·lo, Verdejo, Picpoul",
    {
      name: "Fries or fried food",
      find: "chips french fries fish and chips tempura croquettes fried chicken calamari",
      tip: "Bubbles and fried food sounds odd and works very well: the acidity clears the fat.",
    },
    {
      name: "Friet of gefrituurd",
      find: "patat frites frietjes kibbeling bitterballen kroketten tempura calamaris snackbar",
      tip: "Bubbels en frituur klinkt gek en werkt heel goed: het zuur ruimt het vet op.",
    },
  ),
  // Other
  soup: dish(
    "Chardonnay, Grüner Veltliner, Palomino",
    {
      name: "Soup",
      find: "vegetable soup pumpkin soup onion soup broth",
      tip: "With a creamy soup a dry sherry works better than you would think.",
    },
    {
      name: "Soep",
      find: "groentesoep pompoensoep uiensoep bouillon erwtensoep snert",
      tip: "Bij een romige soep werkt een droge sherry beter dan je zou denken.",
    },
  ),
  eggs: dish(
    "Chardonnay, Pinot Blanc, Chenin Blanc, Gamay",
    {
      name: "Egg dishes",
      find: "eggs omelette frittata benedict brunch shakshuka",
      tip: "Egg coats the mouth: a fresh, unoaked white or bubbles clear it again.",
    },
    {
      name: "Eiergerechten",
      find: "ei eieren omelet frittata benedict brunch shakshuka",
      tip: "Ei legt een laagje in je mond: een frisse witte zonder hout of bubbels ruimt dat weer op.",
    },
  ),
  spicy: dish(
    "Gewürztraminer, Riesling, Viognier, Pinot Gris",
    {
      name: "Spicy food",
      find: "hot chilli mexican tacos burrito harissa korean kimchi szechuan",
      tip: "Heat makes tannin and alcohol taste harder. Fresh, fruity and a little sweet works best.",
    },
    {
      name: "Pittig gekruid",
      find: "heet scherp sambal mexicaans taco burrito harissa koreaans kimchi szechuan",
      tip: "Pit laat tannine en alcohol harder smaken. Fris, fruitig en iets zoet werkt het best.",
    },
  ),
};

/** What the groups are called, in the order they are shown (`DISH_GROUPS`). */
export const DINNER_GROUPS: Readonly<Record<DishGroup, Record<DinnerLanguage, string>>> = {
  "red-meat": { en: "Red meat", nl: "Rood vlees" },
  poultry: { en: "Poultry", nl: "Gevogelte" },
  pork: { en: "Pork", nl: "Varken" },
  fish: { en: "Fish", nl: "Vis" },
  "pasta-rice": { en: "Pasta and rice", nl: "Pasta en rijst" },
  vegetarian: { en: "Vegetarian", nl: "Vegetarisch" },
  asian: { en: "Asian", nl: "Aziatisch" },
  cheese: { en: "Cheese", nl: "Kaas" },
  dessert: { en: "Dessert", nl: "Dessert" },
  snacks: { en: "Snacks", nl: "Borrel" },
  other: { en: "Other", nl: "Overig" },
};

/** The groups with their dishes, in order. */
export const dinnerMenu = (): Array<{ group: DishGroup; dishes: readonly Dish[] }> =>
  DISH_GROUPS.map((group) => ({ group, dishes: DISHES.filter((d) => d.group === group) }));

const INDEX = DISHES.map((d) => {
  const { en, nl } = DINNER_DISHES[d.id];
  const group = DINNER_GROUPS[d.group];
  const words = (text: string) => normalizeText(text).split(" ");
  return {
    dish: d,
    names: { en: words(en.name), nl: words(nl.name) },
    // Both languages at once: "lasagne" and "stew" are typed by people with either setting.
    all: words([en.name, en.find, group.en, nl.name, nl.find, group.nl].join(" ")),
  };
});

/**
 * The dishes a typed phrase leads to, in either language: every word typed starts a word the dish is known by (a
 * Dutch compound also counts from inside, from four letters on: "vlees" finds "stoofvlees"). Those whose own name
 * matches come first. Nothing typed gives nothing: the menu is shown then.
 */
export function findDishes(query: string, language: DinnerLanguage): Dish[] {
  const typed = normalizeText(query).split(" ").filter(Boolean);
  if (typed.length === 0) return [];
  const starts = (words: readonly string[], q: string) => words.some((w) => w.startsWith(q));
  const inside = (words: readonly string[], q: string) =>
    q.length >= 4 && words.some((w) => w.includes(q));
  return INDEX.flatMap((entry, n) => {
    if (!typed.every((q) => starts(entry.all, q) || inside(entry.all, q))) return [];
    const byName = typed.every((q) => starts(entry.names[language], q));
    return [{ dish: entry.dish, rank: byName ? 0 : 1, n }];
  })
    .sort((a, b) => a.rank - b.rank || a.n - b.n)
    .map((x) => x.dish);
}
