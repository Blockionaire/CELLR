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

const dish = (
  grapes: string,
  en: readonly [name: string, find: string, tip: string],
  nl: readonly [name: string, find: string, tip: string],
): DinnerDish => ({
  grapes: grapes.split(", "),
  en: { name: en[0], find: en[1], tip: en[2] },
  nl: { name: nl[0], find: nl[1], tip: nl[2] },
});

export const DINNER_DISHES: Readonly<Record<DishId, DinnerDish>> = {
  // Red meat
  steak: dish(
    "Cabernet Sauvignon, Malbec, Syrah, Merlot, Tempranillo",
    [
      "Steak",
      "beef sirloin entrecote rib eye ribeye tenderloin fillet tournedos roast beef",
      "Fat and protein soften firm tannin, so a sturdy red tastes rounder beside it.",
    ],
    [
      "Biefstuk",
      "rund rundvlees entrecote ribeye ossenhaas tournedos rosbief steak",
      "Vet en eiwit maken stevige tannine zachter: een stoere rode wijn smaakt er ronder bij.",
    ],
  ),
  stew: dish(
    "Grenache, Syrah, Merlot, Tempranillo, Montepulciano, Negroamaro",
    [
      "Beef stew",
      "braised casserole bourguignon goulash pot roast short rib ossobuco slow cooked",
      "Slow-cooked meat is tender. The wine need not be tough, but it should be warm and ripe.",
    ],
    [
      "Stoofvlees",
      "draadjesvlees sudderlap hachee goulash stoofpot stoverij boeuf bourguignon ossobuco",
      "Lang gegaard vlees is zacht. De wijn hoeft niet stoer te zijn, wel warm en rijp.",
    ],
  ),
  lamb: dish(
    "Cabernet Sauvignon, Syrah, Grenache, Tempranillo, Merlot, Sangiovese",
    [
      "Lamb",
      "rack leg chops shank lamb mutton moussaka",
      "Lamb with rosemary and garlic is a classic beside Rhône and Bordeaux.",
    ],
    [
      "Lamsvlees",
      "lam lamsrack lamsbout lamskotelet lamsschenkel moussaka",
      "Lam met rozemarijn en knoflook is een klassieker bij Rhône en Bordeaux.",
    ],
  ),
  game: dish(
    "Pinot Noir, Syrah, Nebbiolo, Mourvèdre, Cabernet Franc, Blaufränkisch",
    [
      "Game",
      "venison deer hare wild boar pheasant partridge rabbit",
      "Game likes a wine with some age: earthy, mature notes find each other.",
    ],
    [
      "Wild",
      "hert ree haas zwijn fazant patrijs konijn hazenpeper hertenbiefstuk wildstoofpot",
      "Wild houdt van wijn met wat rijping: aardse, gerijpte tonen zoeken elkaar op.",
    ],
  ),
  barbecue: dish(
    "Syrah, Zinfandel, Primitivo, Malbec, Mourvèdre, Pinotage",
    [
      "Barbecue",
      "bbq grill grilled ribs spare ribs brisket pulled pork skewers sausage",
      "Smoke and a sweet marinade ask for a generous, fruity wine.",
    ],
    [
      "Barbecue",
      "bbq gegrild grillen spareribs ribs brisket pulled pork saté spies grillworst",
      "Rook en een zoete marinade vragen om een gulle, fruitige wijn.",
    ],
  ),
  burger: dish(
    "Zinfandel, Malbec, Merlot, Primitivo, Grenache",
    [
      "Burger",
      "hamburger cheeseburger smash burger meatball",
      "Juicy and savoury: a fruity red without too much tannin sits best with it.",
    ],
    [
      "Hamburger",
      "burger cheeseburger smashburger gehaktbal",
      "Sappig en hartig: een fruitige rode zonder al te veel tannine werkt het prettigst.",
    ],
  ),
  charcuterie: dish(
    "Gamay, Barbera, Grenache, Mencía, Zweigelt, Cinsault",
    [
      "Charcuterie",
      "sausage cold cuts ham salami chorizo prosciutto pate terrine cured meat platter",
      "Salt and fat want acidity. A light red with fresh acidity cuts straight through.",
    ],
    [
      "Worst en charcuterie",
      "vleeswaren ham salami chorizo paté terrine droge worst borrelplank rookworst",
      "Zout en vet vragen zuur. Een lichte rode met frisse zuren snijdt er dwars doorheen.",
    ],
  ),
  // Poultry
  chicken: dish(
    "Chardonnay, Pinot Noir, Viognier, Grenache Blanc, Gamay",
    [
      "Roast chicken",
      "poultry chicken breast thighs coq au vin schnitzel",
      "The most easy-going dish there is: white Burgundy or a light red, both are right.",
    ],
    [
      "Gebraden kip",
      "gevogelte kipfilet kippendijen coq au vin kipschnitzel braadkip",
      "Het meest meegaande gerecht dat er is: witte Bourgogne of een lichte rode, allebei goed.",
    ],
  ),
  duck: dish(
    "Pinot Noir, Syrah, Malbec, Sangiovese, Nebbiolo",
    [
      "Duck",
      "duck breast magret confit goose",
      "Duck with a fruit sauce? Then the wine may have some ripe fruit of its own.",
    ],
    [
      "Eend",
      "eendenborst magret confit gans eendenbout",
      "Eend met fruitsaus? Dan mag de wijn zelf ook wat rijp fruit hebben.",
    ],
  ),
  "festive-bird": dish(
    "Pinot Noir, Chardonnay, Grenache, Riesling",
    [
      "Turkey",
      "christmas thanksgiving guinea fowl capon festive bird",
      "With many side dishes on the table, a medium-weight wine that drowns nothing out wins.",
    ],
    [
      "Kalkoen",
      "kerst feestgevogelte parelhoen kapoen",
      "Met veel bijgerechten op tafel wint een middelzware wijn die niets overstemt.",
    ],
  ),
  // Pork
  pork: dish(
    "Pinot Noir, Chenin Blanc, Riesling, Grenache, Barbera",
    [
      "Pork",
      "tenderloin chop loin roast pork schnitzel cordon bleu",
      "Pork sits between white and red: a white with some body or a light red both work.",
    ],
    [
      "Varkensvlees",
      "varkenshaas karbonade procureur fricandeau schnitzel cordon bleu",
      "Varken zit tussen wit en rood in: een witte met body of een lichte rode werken allebei.",
    ],
  ),
  "pork-belly": dish(
    "Chenin Blanc, Riesling, Gamay",
    [
      "Pork belly",
      "bacon rillettes crackling choucroute sauerkraut",
      "Richness calls for acidity. A Vouvray or a dry Riesling makes the dish lighter.",
    ],
    [
      "Buikspek",
      "spek speklap rillette zuurkool choucroute",
      "Vet vraagt om zuur. Een Vouvray of droge Riesling maakt het gerecht lichter.",
    ],
  ),
  // Fish
  "white-fish": dish(
    "Sauvignon Blanc, Albariño, Chardonnay, Melon de Bourgogne, Picpoul, Vermentino, Assyrtiko",
    [
      "White fish",
      "fish cod sole sea bass halibut plaice haddock turbot monkfish",
      "The more delicate the fish, the calmer the wine: no oak, but some tension.",
    ],
    [
      "Witte vis",
      "vis kabeljauw tong zeebaars heilbot schol tarbot zeeduivel koolvis",
      "Hoe delicater de vis, hoe rustiger de wijn. Geen hout, wel spanning.",
    ],
  ),
  "oily-fish": dish(
    "Chardonnay, Pinot Noir, Pinot Gris, Grüner Veltliner",
    [
      "Salmon or tuna",
      "fish oily fish trout mackerel sardines swordfish",
      "Salmon can take a light red: this is the fish where Pinot Noir truly fits.",
    ],
    [
      "Zalm of tonijn",
      "vis vette vis forel makreel sardines zwaardvis",
      "Zalm kan tegen een lichte rode: dit is de vis waar Pinot Noir echt bij past.",
    ],
  ),
  shellfish: dish(
    "Melon de Bourgogne, Albariño, Picpoul, Xarel·lo, Assyrtiko",
    [
      "Shellfish",
      "seafood oysters mussels prawns shrimp lobster crab scallops clams",
      "Oysters with Muscadet, or with Champagne: salt against acidity.",
    ],
    [
      "Schaal- en schelpdieren",
      "zeevruchten oesters mosselen garnalen kreeft krab coquilles vongole kokkels",
      "Oesters met Muscadet, of met Champagne: zout tegen zuur.",
    ],
  ),
  "smoked-fish": dish(
    "Riesling, Grüner Veltliner, Chenin Blanc, Gewürztraminer",
    [
      "Smoked fish",
      "smoked salmon eel trout mackerel gravlax",
      "Smoke and a hint of sweetness in the wine are a surprisingly strong pair.",
    ],
    [
      "Gerookte vis",
      "gerookte zalm paling forel makreel gravad lax",
      "Rook en een vleugje restzoet in de wijn zijn een verrassend sterke combinatie.",
    ],
  ),
  "fish-soup": dish(
    "Vermentino, Grenache Blanc, Clairette, Marsanne, Roussanne",
    [
      "Fish soup",
      "bouillabaisse chowder seafood stew",
      "A soup from the south of France with a wine from there: a sturdy rosé fits very well.",
    ],
    [
      "Vissoep",
      "bouillabaisse soep visstoofpot",
      "Zuid-Franse soep, Zuid-Franse wijn: een stevige rosé past er heel goed bij.",
    ],
  ),
  // Pasta and rice
  "pasta-tomato": dish(
    "Sangiovese, Barbera, Montepulciano, Nero d'Avola, Primitivo",
    [
      "Pasta with tomato sauce",
      "spaghetti penne pomodoro arrabbiata napoletana gnocchi",
      "Tomato is sharp. A wine with less acidity soon tastes flat beside it.",
    ],
    [
      "Pasta met tomatensaus",
      "spaghetti penne pomodoro arrabbiata napoletana gnocchi",
      "Tomaat is zuur. Een wijn met minder zuur smaakt daarnaast al snel slap.",
    ],
  ),
  "pasta-cream": dish(
    "Chardonnay, Verdicchio, Pinot Blanc, Garganega",
    [
      "Pasta with cream sauce",
      "carbonara alfredo tagliatelle cacio e pepe four cheese",
      "Cream needs acidity as a counterweight, or the whole becomes too filling.",
    ],
    [
      "Pasta met roomsaus",
      "carbonara alfredo tagliatelle cacio e pepe vier kazen",
      "Room vraagt zuur als tegenwicht, anders wordt het geheel te vullend.",
    ],
  ),
  ragu: dish(
    "Sangiovese, Barbera, Nebbiolo, Montepulciano, Aglianico",
    [
      "Lasagne or ragù",
      "lasagna bolognese pasta meat sauce mince cannelloni",
      "Chianti Classico with lasagne became a cliché because it simply works.",
    ],
    [
      "Lasagne of ragù",
      "lasagna bolognese pasta gehaktsaus gehakt cannelloni",
      "Een Chianti Classico bij lasagne is een cliché omdat het gewoon klopt.",
    ],
  ),
  risotto: dish(
    "Chardonnay, Arneis, Cortese, Garganega, Pinot Blanc",
    [
      "Risotto",
      "rice arancini paella",
      "Making it with mushrooms? Then a light Nebbiolo or Pinot Noir works too.",
    ],
    [
      "Risotto",
      "rijst arancini paella",
      "Met paddenstoelen? Dan kan een lichte Nebbiolo of Pinot Noir ook goed.",
    ],
  ),
  pizza: dish(
    "Sangiovese, Montepulciano, Barbera, Primitivo, Frappato",
    [
      "Pizza",
      "margherita pepperoni calzone focaccia",
      "Tomato and cheese: fresh, red and Italian is all it takes.",
    ],
    [
      "Pizza",
      "margherita pepperoni salami calzone focaccia",
      "Tomaat en kaas: fris, rood en Italiaans is genoeg.",
    ],
  ),
  // Vegetarian
  salad: dish(
    "Sauvignon Blanc, Grüner Veltliner, Vermentino, Pinot Grigio, Verdejo",
    [
      "Fresh salad",
      "green salad vegetables asparagus caesar nicoise",
      "Mind the dressing: the sharper it is, the fresher the wine should be.",
    ],
    [
      "Frisse salade",
      "groene salade sla groente asperges caesar nicoise",
      "Let op de dressing: hoe zuurder die is, hoe frisser de wijn moet zijn.",
    ],
  ),
  "roasted-veg": dish(
    "Grenache, Syrah, Vermentino, Chenin Blanc, Sangiovese",
    [
      "Roasted vegetables",
      "aubergine eggplant courgette pepper ratatouille pumpkin cauliflower",
      "Roasting makes vegetables sweet and smoky: a wine with some spice may join in.",
    ],
    [
      "Geroosterde groenten",
      "aubergine courgette paprika ratatouille pompoen bloemkool ovengroente",
      "Roosteren maakt groente zoet en rokerig: daar mag een kruidige wijn bij.",
    ],
  ),
  mushrooms: dish(
    "Nebbiolo, Pinot Noir, Sangiovese, Chardonnay, Savagnin",
    [
      "Mushrooms or truffle",
      "porcini truffle chanterelle portobello",
      "Earthy looks for earthy: a mature Barolo with truffle is a pair of old friends.",
    ],
    [
      "Paddenstoelen of truffel",
      "champignons cantharellen eekhoorntjesbrood portobello truffel",
      "Aards zoekt aards: een gerijpte Barolo en truffel zijn oude vrienden.",
    ],
  ),
  quiche: dish(
    "Pinot Blanc, Chenin Blanc, Chardonnay, Riesling, Sylvaner",
    [
      "Quiche or savoury tart",
      "tart flammkuchen onion tart savoury pie",
      "A Pinot Blanc from Alsace is almost the standard answer here.",
    ],
    [
      "Quiche of hartige taart",
      "hartige taart flammkuchen uientaart plaattaart",
      "Een Pinot Blanc uit de Elzas is hier bijna het standaardantwoord.",
    ],
  ),
  pulses: dish(
    "Sangiovese, Grenache, Mencía, Godello, Xinomavro",
    [
      "Lentils, beans or chickpeas",
      "pulses lentils beans chickpeas hummus falafel cassoulet chili",
      "Earthy pulses like a spicy wine with something rustic about it.",
    ],
    [
      "Linzen, bonen of kikkererwten",
      "peulvruchten linzen bonen kikkererwten hummus falafel cassoulet chili",
      "Aardse peulvruchten houden van een kruidige, wat rustieke wijn.",
    ],
  ),
  "veggie-burger": dish(
    "Gamay, Pinot Noir, Grenache, Chenin Blanc",
    [
      "Veggie burger or tofu",
      "vegetarian burger vegan tofu tempeh seitan",
      "Look at the sauce and the seasoning first: they decide more than the burger itself.",
    ],
    [
      "Vegaburger of tofu",
      "vegetarische burger vegan veganistisch tofu tempeh seitan",
      "Kijk vooral naar de saus en de kruiding: die bepalen meer dan de burger zelf.",
    ],
  ),
  // Asian
  sushi: dish(
    "Riesling, Grüner Veltliner, Albariño, Assyrtiko",
    [
      "Sushi or sashimi",
      "japanese raw fish poke bowl ceviche tuna tartare",
      "Wasabi and ginger like a wine that is fresh, and may be just off-dry.",
    ],
    [
      "Sushi of sashimi",
      "japans rauwe vis poke bowl ceviche tonijntartaar",
      "Wasabi en gember houden van een frisse wijn, die net niet helemaal droog mag zijn.",
    ],
  ),
  thai: dish(
    "Riesling, Gewürztraminer, Pinot Gris, Torrontés, Moschofilero",
    [
      "Thai or Vietnamese",
      "pad thai green curry pho spring rolls coconut",
      "Hot and sweet together: an off-dry Riesling cools the heat.",
    ],
    [
      "Thais of Vietnamees",
      "pad thai groene curry pho loempia kokos",
      "Pittig en zoet samen: een halfdroge Riesling koelt de hitte.",
    ],
  ),
  curry: dish(
    "Gewürztraminer, Riesling, Viognier, Pinot Gris",
    [
      "Indian curry",
      "tikka masala korma tandoori biryani dal madras",
      "Avoid firm tannin: it only makes spicy food sharper.",
    ],
    [
      "Indiase curry",
      "tikka masala korma tandoori biryani dal madras kerrie",
      "Vermijd stevige tannine: die maakt pittig eten alleen maar scherper.",
    ],
  ),
  chinese: dish(
    "Riesling, Pinot Gris, Gamay, Pinot Noir, Chenin Blanc",
    [
      "Chinese or stir-fry",
      "wok noodles dim sum peking duck sweet and sour fried rice indonesian",
      "Sweet and sour on the plate wants acidity and a touch of sweetness in the glass.",
    ],
    [
      "Chinees of wok",
      "roerbak noedels mie dim sum babi pangang nasi bami zoetzuur indonesisch rijsttafel",
      "Zoetzuur in het gerecht wil zuur en een beetje zoet in het glas.",
    ],
  ),
  // Cheese
  "hard-cheese": dish(
    "Cabernet Sauvignon, Tempranillo, Nebbiolo, Touriga Nacional, Syrah",
    [
      "Hard or aged cheese",
      "gouda cheddar comte parmesan manchego gruyere cheese board",
      "Aged Gouda and a tawny port bring out the caramel in each other.",
    ],
    [
      "Oude of harde kaas",
      "oude kaas gouda cheddar comté parmezaan manchego gruyère kaasplank",
      "Oude Gouda en een tawny port halen de karamel in elkaar naar boven.",
    ],
  ),
  "soft-cheese": dish(
    "Chardonnay, Chenin Blanc, Sauvignon Blanc",
    [
      "Brie or camembert",
      "soft cheese brie camembert fondue raclette",
      "Brie and Champagne: the bubbles lift the fat and bring the cheese back.",
    ],
    [
      "Brie of camembert",
      "zachte kaas brie camembert kaasfondue raclette",
      "Brie en Champagne: de bubbels vegen het vet weg en zetten de kaas weer aan.",
    ],
  ),
  "blue-cheese": dish(
    "Sémillon, Pedro Ximénez, Touriga Nacional, Riesling, Furmint",
    [
      "Blue cheese",
      "roquefort stilton gorgonzola",
      "Salt against sweet: Roquefort with Sauternes, Stilton with port.",
    ],
    [
      "Blauwe kaas",
      "roquefort stilton gorgonzola schimmelkaas",
      "Zout tegen zoet: Roquefort met Sauternes, Stilton met port.",
    ],
  ),
  "goat-cheese": dish(
    "Sauvignon Blanc, Chenin Blanc, Melon de Bourgogne",
    [
      "Goat cheese",
      "goats cheese chevre feta",
      "Sancerre with crottin de Chavignol: the same place, and you can taste it.",
    ],
    [
      "Geitenkaas",
      "geit chèvre feta",
      "Sancerre bij crottin de Chavignol: dezelfde streek, en dat proef je.",
    ],
  ),
  // Dessert
  chocolate: dish(
    "Touriga Nacional, Pedro Ximénez, Grenache",
    [
      "Chocolate dessert",
      "mousse brownie fondant chocolate cake truffles",
      "The wine should be sweeter than the dessert, or it tastes sour.",
    ],
    [
      "Chocoladedessert",
      "chocolade chocolademousse brownie moelleux chocoladetaart bonbon",
      "De wijn moet zoeter zijn dan het dessert, anders smaakt hij zuur.",
    ],
  ),
  "fruit-tart": dish(
    "Riesling, Chenin Blanc, Moscato, Furmint, Sémillon",
    [
      "Fruit tart or apple pie",
      "apple pie tarte tatin cake cheesecake strawberries crumble",
      "A Coteaux du Layon or an Auslese: sweet, with enough acidity to stay fresh.",
    ],
    [
      "Fruittaart of appeltaart",
      "appeltaart tarte tatin taart cheesecake aardbeien crumble",
      "Een Coteaux du Layon of een Auslese: zoet, met genoeg zuur om fris te blijven.",
    ],
  ),
  custard: dish(
    "Sémillon, Pedro Ximénez, Muscat, Petit Manseng",
    [
      "Crème brûlée or custard",
      "creme brulee flan panna cotta tiramisu caramel",
      "Caramel looks for caramel: Sauternes, or an old PX sherry.",
    ],
    [
      "Crème brûlée of custard",
      "vla flan panna cotta tiramisu karamel",
      "Karamel zoekt karamel: Sauternes, of een oude PX-sherry.",
    ],
  ),
  "ice-cream": dish(
    "Moscato, Muscat, Zibibbo",
    [
      "Ice cream or sorbet",
      "gelato sundae sorbet dame blanche",
      "Moscato d'Asti with ice cream: light, sweet and full of fruit.",
    ],
    [
      "IJs of sorbet",
      "roomijs gelato sorbet dame blanche",
      "Moscato d'Asti bij ijs: licht, zoet en vol fruit.",
    ],
  ),
  // Snacks
  aperitif: dish(
    "Xarel·lo, Albariño, Palomino",
    [
      "Nibbles",
      "aperitif appetizers snacks olives tapas canapes bruschetta crisps",
      "A dry fino sherry with olives and almonds: that is how Spain does it.",
    ],
    [
      "Borrelhapjes",
      "aperitief borrel hapjes olijven tapas toastjes bruschetta chips",
      "Een droge fino sherry bij olijven en amandelen: zo doen ze het in Spanje.",
    ],
  ),
  nuts: dish(
    "Palomino, Savagnin, Chardonnay, Verdelho",
    [
      "Nuts",
      "almonds walnuts hazelnuts cashew",
      "Amontillado and walnuts: both nutty, and they strengthen each other.",
    ],
    [
      "Noten",
      "nootjes amandelen walnoten hazelnoten cashew",
      "Amontillado en walnoten: allebei nootachtig, en ze versterken elkaar.",
    ],
  ),
  fries: dish(
    "Glera, Xarel·lo, Verdejo, Picpoul",
    [
      "Fries or fried food",
      "chips french fries fish and chips tempura croquettes fried chicken calamari",
      "Bubbles and fried food sounds odd and works very well: the acidity clears the fat.",
    ],
    [
      "Friet of gefrituurd",
      "patat frites frietjes kibbeling bitterballen kroketten tempura calamaris snackbar",
      "Bubbels en frituur klinkt gek en werkt heel goed: het zuur ruimt het vet op.",
    ],
  ),
  // Other
  soup: dish(
    "Chardonnay, Grüner Veltliner, Palomino",
    [
      "Soup",
      "vegetable soup pumpkin soup onion soup broth",
      "With a creamy soup a dry sherry works better than you would think.",
    ],
    [
      "Soep",
      "groentesoep pompoensoep uiensoep bouillon erwtensoep snert",
      "Bij een romige soep werkt een droge sherry beter dan je zou denken.",
    ],
  ),
  eggs: dish(
    "Chardonnay, Pinot Blanc, Chenin Blanc, Gamay",
    [
      "Egg dishes",
      "eggs omelette frittata benedict brunch shakshuka",
      "Egg coats the mouth: a fresh, unoaked white or bubbles clear it again.",
    ],
    [
      "Eiergerechten",
      "ei eieren omelet frittata benedict brunch shakshuka",
      "Ei legt een laagje in je mond: een frisse witte zonder hout of bubbels ruimt dat weer op.",
    ],
  ),
  spicy: dish(
    "Gewürztraminer, Riesling, Viognier, Pinot Gris",
    [
      "Spicy food",
      "hot chilli mexican tacos burrito harissa korean kimchi szechuan",
      "Heat makes tannin and alcohol taste harder. Fresh, fruity and a little sweet works best.",
    ],
    [
      "Pittig gekruid",
      "heet scherp sambal mexicaans taco burrito harissa koreaans kimchi szechuan",
      "Pit laat tannine en alcohol harder smaken. Fris, fruitig en iets zoet werkt het best.",
    ],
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
