import {
  PROFILE_VERSION,
  type CellarItem,
  type CellarView,
  type InsightOutput,
  type Reservation,
  type WineType,
} from "@cellr/domain";
import { aggregateInventory } from "@/server/cellar/service";
import type { InventoryRow } from "@/server/cellar/types";
import { rng } from "./bench-cellar";

/**
 * A REALISTIC SYNTHETIC CELLAR (sub-sprint S-QUAL, go-live audit AIQ-1). The P8 sets use thirty archetypes of one
 * invented producer, one vintage each, so the answer check's name matching, its vintage rule and the shortlist above
 * 120 wines are never exercised on a cellar that looks like a real one. This one does: well-known producers and
 * wines (public names only, no household's data), several vintages of the same wine, non-vintage wines, reserved
 * bottles, producers that share words ("Château …", "Domaine …", "Pichon", "Barton", "Conterno", "Müller", "Pingus"),
 * names that hold numbers ("Bin 389", "904", "5 Puttonyos"), very short names ("Y", "Silex", "Único", "Gentil"),
 * place labels and occasions in English and Dutch, ratings, favourites, the AI's drinking window and researched
 * profiles.
 *
 * Deterministic: the wines, vintages, bottle counts and reservations are written out below (so a labelled sentence
 * can be checked by hand against them); ids, places, ratings, favourites, windows and profiles come from a seeded
 * generator. Built into a cellar view by the app's own `aggregateInventory`, like the P8 bench cellars.
 *
 * Not used by any P8 set: it measures the free, offline parts (the answer check, the serving reconciliation and the
 * shortlist) on a realistic cellar. Prices are typical shelf prices, never quotes.
 */

/** The day the realistic benchmark happens on (the same day as the P8 scenarios). */
export const REALISTIC_NOW = new Date("2026-11-19T18:00:00Z");

interface Entry {
  /** Short key of the wine; a vintage's key is `${key}-${year}` or `${key}-nv`. */
  key: string;
  producer: string;
  name: string;
  type: WineType;
  region: string;
  appellation: string | null;
  countryCode: string;
  euros: number;
  /** "2015x2 2016x6r2 NVx3": vintage, bottles, and (r) bottles reserved for an occasion. */
  vintages: string;
}

const e = (
  key: string,
  producer: string,
  name: string,
  type: WineType,
  where: string,
  euros: number,
  vintages: string,
): Entry => {
  const [region, appellation, countryCode] = where.split("/");
  return {
    key,
    producer,
    name,
    type,
    region: region!,
    appellation: appellation || null,
    countryCode: countryCode!,
    euros,
    vintages,
  };
};

// prettier-ignore
export const CATALOGUE: readonly Entry[] = [
  // ---- Bordeaux: many "Château …", shared words (Barton, Léoville, Haut, Rothschild, Pichon)
  e("pavillon-margaux", "Château Margaux", "Pavillon Rouge du Château Margaux", "red", "Bordeaux/Margaux/FR", 190, "2015x1 2016x2"),
  e("alter-ego", "Château Palmer", "Alter Ego", "red", "Bordeaux/Margaux/FR", 95, "2014x3 2016x2 2018x1"),
  e("las-cases", "Château Léoville Las Cases", "Grand Vin de Léoville", "red", "Bordeaux/Saint-Julien/FR", 260, "2010x1 2014x2"),
  e("leoville-barton", "Château Léoville Barton", "Saint-Julien", "red", "Bordeaux/Saint-Julien/FR", 85, "2015x3 2016x2 2019x4"),
  e("langoa-barton", "Château Langoa Barton", "Saint-Julien", "red", "Bordeaux/Saint-Julien/FR", 55, "2016x2 2018x3"),
  e("pichon-baron", "Château Pichon Baron", "Pauillac", "red", "Bordeaux/Pauillac/FR", 150, "2012x2 2016x1"),
  e("petit-mouton", "Château Mouton Rothschild", "Le Petit Mouton", "red", "Bordeaux/Pauillac/FR", 230, "2017x1"),
  e("lynch-bages", "Château Lynch-Bages", "Pauillac", "red", "Bordeaux/Pauillac/FR", 120, "2010x2r1 2016x3 2019x2"),
  e("haut-bailly", "Château Haut-Bailly", "Pessac-Léognan", "red", "Bordeaux/Pessac-Léognan/FR", 110, "2015x2 2018x2"),
  e("smith-blanc", "Château Smith Haut Lafitte", "Blanc", "white", "Bordeaux/Pessac-Léognan/FR", 120, "2019x2"),
  e("figeac", "Château Figeac", "Saint-Émilion Grand Cru", "red", "Bordeaux/Saint-Émilion Grand Cru/FR", 280, "2016x1"),
  e("yquem", "Château d'Yquem", "Sauternes", "dessert", "Bordeaux/Sauternes/FR", 350, "2009x1 2015x1"),
  e("ygrec", "Château d'Yquem", "Y", "white", "Bordeaux/Bordeaux/FR", 160, "2019x1"),
  e("climens", "Château Climens", "Barsac", "dessert", "Bordeaux/Barsac/FR", 75, "2011x2"),
  e("cantemerle", "Château Cantemerle", "Haut-Médoc", "red", "Bordeaux/Haut-Médoc/FR", 32, "2015x6 2016x6 2019x4"),
  e("sociando", "Château Sociando-Mallet", "Haut-Médoc", "red", "Bordeaux/Haut-Médoc/FR", 38, "2014x3 2018x4"),
  // ---- Lebanon
  e("musar", "Château Musar", "Rouge", "red", "Bekaa Valley//LB", 50, "2012x2 2015x3 2017x4r2"),
  e("musar-blanc", "Château Musar", "Blanc", "white", "Bekaa Valley//LB", 50, "2014x1"),
  // ---- Burgundy and Beaujolais: many "Domaine …", shared appellations (Morgon, Meursault, Puligny)
  e("leflaive-puligny", "Domaine Leflaive", "Puligny-Montrachet", "white", "Burgundy/Puligny-Montrachet/FR", 140, "2019x2 2020x2"),
  e("leflaive-macon", "Domaine Leflaive", "Mâcon-Verzé", "white", "Burgundy/Mâcon-Verzé/FR", 45, "2021x4 2022x3"),
  e("fevre-les-clos", "Domaine William Fèvre", "Chablis Grand Cru Les Clos", "white", "Burgundy/Chablis Grand Cru/FR", 95, "2018x2"),
  e("fevre-chablis", "Domaine William Fèvre", "Chablis", "white", "Burgundy/Chablis/FR", 28, "2022x6 2023x4"),
  e("rousseau-gevrey", "Domaine Armand Rousseau", "Gevrey-Chambertin", "red", "Burgundy/Gevrey-Chambertin/FR", 220, "2017x1"),
  e("faiveley-mercurey", "Domaine Faiveley", "Mercurey", "red", "Burgundy/Mercurey/FR", 30, "2019x2 2020x3"),
  e("vogue-chambolle", "Domaine Comte Georges de Vogüé", "Chambolle-Musigny", "red", "Burgundy/Chambolle-Musigny/FR", 260, "2018x1"),
  e("drouhin-mouches", "Joseph Drouhin", "Beaune Clos des Mouches Blanc", "white", "Burgundy/Beaune/FR", 90, "2019x2"),
  e("jadot-bourgogne", "Louis Jadot", "Couvent des Jacobins Bourgogne Pinot Noir", "red", "Burgundy/Bourgogne/FR", 18, "2021x4 2022x6"),
  e("lafon-meursault", "Domaine des Comtes Lafon", "Meursault", "white", "Burgundy/Meursault/FR", 120, "2018x2"),
  e("roulot-meursault", "Domaine Roulot", "Meursault Luchets", "white", "Burgundy/Meursault/FR", 210, "2019x1"),
  e("lapierre-morgon", "Domaine Marcel Lapierre", "Morgon", "red", "Beaujolais/Morgon/FR", 30, "2022x4 2023x3"),
  e("foillard-py", "Domaine Jean Foillard", "Morgon Côte du Py", "red", "Beaujolais/Morgon/FR", 38, "2021x2"),
  // ---- Loire
  e("huet-haut-lieu", "Domaine Huet", "Vouvray Le Haut-Lieu Sec", "white", "Loire/Vouvray/FR", 36, "2019x2 2020x2"),
  e("vacheron-sancerre", "Domaine Vacheron", "Sancerre", "white", "Loire/Sancerre/FR", 32, "2022x4 2023x2"),
  e("silex", "Didier Dagueneau", "Silex", "white", "Loire/Pouilly-Fumé/FR", 190, "2019x1"),
  e("pepiere-briords", "Domaine de la Pépière", "Muscadet Sèvre et Maine Clos des Briords", "white", "Loire/Muscadet Sèvre et Maine/FR", 16, "2022x6"),
  e("baudry-chinon", "Domaine Bernard Baudry", "Chinon Les Grézeaux", "red", "Loire/Chinon/FR", 26, "2019x3 2020x2"),
  // ---- Rhône: shared appellations (Hermitage, Châteauneuf-du-Pape)
  e("guigal-cdr", "E. Guigal", "Côtes du Rhône", "red", "Rhône/Côtes du Rhône/FR", 14, "2020x6 2021x6"),
  e("guigal-brune-blonde", "E. Guigal", "Côte-Rôtie Brune et Blonde", "red", "Rhône/Côte-Rôtie/FR", 75, "2017x2 2019x2"),
  e("la-chapelle", "Paul Jaboulet Aîné", "Hermitage La Chapelle", "red", "Rhône/Hermitage/FR", 190, "2015x1"),
  e("chave-hermitage", "Domaine Jean-Louis Chave", "Hermitage", "red", "Rhône/Hermitage/FR", 320, "2016x1"),
  e("graillot-crozes", "Alain Graillot", "Crozes-Hermitage", "red", "Rhône/Crozes-Hermitage/FR", 30, "2019x3 2020x3 2022x2"),
  e("beaucastel", "Château de Beaucastel", "Châteauneuf-du-Pape", "red", "Rhône/Châteauneuf-du-Pape/FR", 80, "2016x2 2019x3"),
  e("vieux-telegraphe", "Domaine du Vieux Télégraphe", "Châteauneuf-du-Pape La Crau", "red", "Rhône/Châteauneuf-du-Pape/FR", 65, "2017x2 2019x2"),
  e("vernay-condrieu", "Georges Vernay", "Condrieu Les Terrasses de l'Empire", "white", "Rhône/Condrieu/FR", 60, "2021x2"),
  // ---- Provence
  e("whispering-angel", "Château d'Esclans", "Whispering Angel", "rose", "Provence/Côtes de Provence/FR", 22, "2024x6"),
  e("tempier-rose", "Domaine Tempier", "Bandol Rosé", "rose", "Provence/Bandol/FR", 42, "2023x3"),
  e("simone-rose", "Château Simone", "Palette Rosé", "rose", "Provence/Palette/FR", 55, "2022x2"),
  // ---- Alsace
  e("weinbach-schlossberg", "Domaine Weinbach", "Riesling Grand Cru Schlossberg", "white", "Alsace/Alsace Grand Cru/FR", 65, "2019x2 2020x1"),
  e("zind-gewurz", "Domaine Zind-Humbrecht", "Gewurztraminer", "white", "Alsace/Alsace/FR", 35, "2020x2"),
  e("trimbach-csh", "Trimbach", "Riesling Clos Sainte Hune", "white", "Alsace/Alsace/FR", 260, "2014x1"),
  e("trimbach-riesling", "Trimbach", "Riesling", "white", "Alsace/Alsace/FR", 22, "2021x4 2022x3"),
  e("hugel-gentil", "Hugel", "Gentil", "white", "Alsace/Alsace/FR", 14, "2022x3"),
  // ---- Champagne: non-vintage, and "Vintage" as a wine's own name
  e("krug-gc", "Krug", "Grande Cuvée", "sparkling", "Champagne/Champagne/FR", 230, "NVx2r2"),
  e("krug-vintage", "Krug", "Vintage", "sparkling", "Champagne/Champagne/FR", 330, "2008x1"),
  e("bollinger-sc", "Bollinger", "Special Cuvée", "sparkling", "Champagne/Champagne/FR", 55, "NVx4r2"),
  e("billecart-rose", "Billecart-Salmon", "Brut Rosé", "sparkling", "Champagne/Champagne/FR", 85, "NVx2"),
  e("pol-roger-reserve", "Pol Roger", "Brut Réserve", "sparkling", "Champagne/Champagne/FR", 50, "NVx3r1"),
  e("pol-roger-churchill", "Pol Roger", "Cuvée Sir Winston Churchill", "sparkling", "Champagne/Champagne/FR", 290, "2013x1"),
  e("ruinart-bdb", "Ruinart", "Blanc de Blancs", "sparkling", "Champagne/Champagne/FR", 95, "NVx2"),
  e("dom-perignon", "Moët & Chandon", "Dom Pérignon", "sparkling", "Champagne/Champagne/FR", 240, "2013x1"),
  e("lp-la-cuvee", "Laurent-Perrier", "La Cuvée", "sparkling", "Champagne/Champagne/FR", 45, "NVx2"),
  e("selosse-initial", "Jacques Selosse", "Initial", "sparkling", "Champagne/Champagne/FR", 220, "NVx1"),
  e("comtes-champagne", "Taittinger", "Comtes de Champagne Blanc de Blancs", "sparkling", "Champagne/Champagne/FR", 190, "2012x1"),
  // ---- Italy: shared names (Barbaresco, Chianti Classico, Brunello), a producer with several wines
  e("vajra-albe", "G.D. Vajra", "Barolo Albe", "red", "Piedmont/Barolo/IT", 45, "2016x3 2018x4r2 2019x2"),
  e("vajra-langhe", "G.D. Vajra", "Langhe Nebbiolo", "red", "Piedmont/Langhe/IT", 24, "2021x3"),
  e("conterno-francia", "Giacomo Conterno", "Barolo Cascina Francia", "red", "Piedmont/Barolo/IT", 280, "2015x1 2016x1"),
  e("giacosa-asili", "Bruno Giacosa", "Barbaresco Asili", "red", "Piedmont/Barbaresco/IT", 220, "2017x1"),
  e("gaja-barbaresco", "Gaja", "Barbaresco", "red", "Piedmont/Barbaresco/IT", 260, "2018x1"),
  e("produttori-barbaresco", "Produttori del Barbaresco", "Barbaresco", "red", "Piedmont/Barbaresco/IT", 40, "2019x4 2020x3"),
  e("vietti-cascinetta", "Vietti", "Moscato d'Asti Cascinetta", "dessert", "Piedmont/Moscato d'Asti/IT", 16, "2024x3"),
  e("tignanello", "Marchesi Antinori", "Tignanello", "red", "Tuscany/Toscana IGT/IT", 120, "2018x2r1 2019x2 2020x1"),
  e("sassicaia", "Tenuta San Guido", "Sassicaia", "red", "Tuscany/Bolgheri Sassicaia/IT", 280, "2017x1 2019x1r1"),
  e("guidalberto", "Tenuta San Guido", "Guidalberto", "red", "Tuscany/Toscana IGT/IT", 55, "2021x3"),
  e("biondi-santi", "Biondi-Santi", "Brunello di Montalcino", "red", "Tuscany/Brunello di Montalcino/IT", 190, "2015x1"),
  e("casanova-tn", "Casanova di Neri", "Brunello di Montalcino Tenuta Nuova", "red", "Tuscany/Brunello di Montalcino/IT", 95, "2016x2"),
  e("ama-chianti", "Castello di Ama", "Chianti Classico", "red", "Tuscany/Chianti Classico/IT", 32, "2019x2 2020x4"),
  e("fontodi-chianti", "Fontodi", "Chianti Classico", "red", "Tuscany/Chianti Classico/IT", 34, "2019x3 2021x2"),
  e("cepparello", "Isole e Olena", "Cepparello", "red", "Tuscany/Toscana IGT/IT", 75, "2018x2"),
  e("allegrini-amarone", "Allegrini", "Amarone della Valpolicella Classico", "red", "Veneto/Amarone della Valpolicella/IT", 60, "2016x2 2017x2"),
  e("quintarelli-valpo", "Giuseppe Quintarelli", "Valpolicella Classico Superiore", "red", "Veneto/Valpolicella/IT", 110, "2014x1"),
  e("pieropan-soave", "Pieropan", "Soave Classico", "white", "Veneto/Soave Classico/IT", 16, "2023x4"),
  e("gravner-ribolla", "Gravner", "Ribolla Anfora", "orange", "Friuli/Venezia Giulia IGT/IT", 95, "2013x1 2015x1"),
  e("feudi-fiano", "Feudi di San Gregorio", "Fiano di Avellino", "white", "Campania/Fiano di Avellino/IT", 20, "2022x3"),
  e("planeta-etna", "Planeta", "Etna Rosso", "red", "Sicily/Etna/IT", 24, "2021x2"),
  // ---- Spain: short names (Único, Pingus), numbers in names (904), generic names (Reserva)
  e("unico", "Vega Sicilia", "Único", "red", "Ribera del Duero/Ribera del Duero/ES", 420, "2011x1 2012x1"),
  e("valbuena", "Vega Sicilia", "Valbuena 5°", "red", "Ribera del Duero/Ribera del Duero/ES", 180, "2018x2"),
  e("pingus", "Dominio de Pingus", "Pingus", "red", "Ribera del Duero/Ribera del Duero/ES", 900, "2016x1"),
  e("flor-de-pingus", "Dominio de Pingus", "Flor de Pingus", "red", "Ribera del Duero/Ribera del Duero/ES", 110, "2019x2 2020x1"),
  e("rioja-904", "La Rioja Alta", "Gran Reserva 904", "red", "Rioja/Rioja/ES", 65, "2011x2 2015x3"),
  e("ardanza", "La Rioja Alta", "Viña Ardanza Reserva", "red", "Rioja/Rioja/ES", 35, "2016x4 2017x3"),
  e("imperial-gr", "CVNE", "Imperial Gran Reserva", "red", "Rioja/Rioja/ES", 70, "2014x2"),
  e("tondonia", "López de Heredia", "Viña Tondonia Reserva", "red", "Rioja/Rioja/ES", 45, "2010x3 2011x2"),
  e("muga-reserva", "Muga", "Reserva", "red", "Rioja/Rioja/ES", 24, "2019x6 2020x4"),
  e("camins", "Álvaro Palacios", "Camins del Priorat", "red", "Catalonia/Priorat/ES", 22, "2022x4"),
  e("ermita", "Álvaro Palacios", "L'Ermita", "red", "Catalonia/Priorat/ES", 900, "2016x1"),
  e("senorans", "Pazo de Señoráns", "Albariño", "white", "Rías Baixas/Rías Baixas/ES", 20, "2023x4"),
  e("puerto-fino", "Lustau", "Puerto Fino", "fortified", "Jerez/Jerez-Xérès-Sherry/ES", 14, "NVx2"),
  e("recaredo-terrers", "Recaredo", "Terrers Brut Nature", "sparkling", "Penedès/Corpinnat/ES", 28, "2018x2"),
  // ---- Portugal: the same wine name from several producers (Vintage Port)
  e("taylors-10", "Taylor's", "10 Year Old Tawny", "fortified", "Douro/Porto/PT", 25, "NVx3"),
  e("taylors-vp", "Taylor's", "Vintage Port", "fortified", "Douro/Porto/PT", 90, "2011x2 2017x2"),
  e("grahams-vp", "Graham's", "Vintage Port", "fortified", "Douro/Porto/PT", 80, "2016x2"),
  e("redoma", "Niepoort", "Redoma Tinto", "red", "Douro/Douro/PT", 30, "2019x2"),
  e("crasto-old-vines", "Quinta do Crasto", "Douro Reserva Old Vines", "red", "Douro/Douro/PT", 30, "2019x2 2020x2"),
  // ---- Germany and Austria: shared words (Müller, Wehlener Sonnenuhr)
  e("scharzhofberger", "Egon Müller", "Scharzhofberger Riesling Kabinett", "white", "Mosel/Mosel/DE", 70, "2019x2 2021x3"),
  e("muller-catoir", "Müller-Catoir", "Haardt Riesling", "white", "Pfalz/Pfalz/DE", 22, "2022x2"),
  e("loosen-wehlener", "Dr. Loosen", "Wehlener Sonnenuhr Riesling Spätlese", "white", "Mosel/Mosel/DE", 30, "2018x2"),
  e("prum-wehlener", "Joh. Jos. Prüm", "Wehlener Sonnenuhr Riesling Auslese", "white", "Mosel/Mosel/DE", 75, "2015x1"),
  e("keller-fels", "Keller", "Riesling von der Fels", "white", "Rheinhessen/Rheinhessen/DE", 40, "2020x2"),
  e("huber-alte-reben", "Bernhard Huber", "Spätburgunder Alte Reben", "red", "Baden/Baden/DE", 40, "2018x2"),
  e("pichler-kellerberg", "F.X. Pichler", "Grüner Veltliner Smaragd Kellerberg", "white", "Wachau/Wachau/AT", 60, "2019x2"),
  e("domaene-terrassen", "Domäne Wachau", "Grüner Veltliner Federspiel Terrassen", "white", "Wachau/Wachau/AT", 14, "2023x4"),
  // ---- Elsewhere
  e("sigalas", "Domaine Sigalas", "Santorini Assyrtiko", "white", "Santorini/Santorini/GR", 30, "2022x3"),
  e("royal-tokaji", "Royal Tokaji", "Aszú 5 Puttonyos", "dessert", "Tokaj/Tokaji/HU", 45, "2016x2"),
  e("thorn-pinot-gris", "Wijngoed Thorn", "Pinot Gris", "white", "Limburg/Maasvallei Limburg/NL", 22, "2022x2"),
  e("apostelhoeve", "Apostelhoeve", "Riesling", "white", "Limburg/Maasvallei Limburg/NL", 20, "2023x2"),
  // ---- New World: grape names as wine names, numbers, a producer that is its wine
  e("monte-bello", "Ridge Vineyards", "Monte Bello", "red", "Santa Cruz Mountains/Santa Cruz Mountains/US", 220, "2013x1 2016x2"),
  e("lytton-springs", "Ridge Vineyards", "Lytton Springs", "red", "Sonoma County/Dry Creek Valley/US", 50, "2019x3"),
  e("opus-one", "Opus One", "Opus One", "red", "Napa Valley/Napa Valley/US", 380, "2016x1"),
  e("duckhorn-merlot", "Duckhorn", "Merlot", "red", "Napa Valley/Napa Valley/US", 60, "2019x2"),
  e("bin-389", "Penfolds", "Bin 389 Cabernet Shiraz", "red", "South Australia/South Australia/AU", 60, "2018x2 2019x2"),
  e("bin-28", "Penfolds", "Bin 28 Kalimna Shiraz", "red", "South Australia/South Australia/AU", 35, "2020x3"),
  e("leeuwin-art", "Leeuwin Estate", "Art Series Chardonnay", "white", "Margaret River/Margaret River/AU", 85, "2019x2"),
  e("cloudy-bay", "Cloudy Bay", "Sauvignon Blanc", "white", "Marlborough/Marlborough/NZ", 28, "2024x6"),
  e("felton-bannockburn", "Felton Road", "Bannockburn Pinot Noir", "red", "Central Otago/Central Otago/NZ", 55, "2020x2 2021x2"),
  e("catena-argentino", "Catena Zapata", "Malbec Argentino", "red", "Mendoza/Mendoza/AR", 110, "2019x2"),
  e("catena-malbec", "Catena", "Malbec", "red", "Mendoza/Mendoza/AR", 18, "2022x6"),
  e("don-melchor", "Concha y Toro", "Don Melchor", "red", "Puente Alto/Puente Alto/CL", 120, "2018x2"),
  e("kanonkop-pinotage", "Kanonkop", "Pinotage", "red", "Stellenbosch/Stellenbosch/ZA", 40, "2019x3"),
  e("columella", "The Sadie Family", "Columella", "red", "Swartland/Swartland/ZA", 120, "2018x1"),
];

// ---- Everyday wines: more vintages, bottles in numbers, the bulk of a real cellar -----------------------------

// prettier-ignore
const EVERYDAY: readonly Entry[] = [
  e("janasse-cdr", "Domaine de la Janasse", "Côtes du Rhône Réserve", "red", "Rhône/Côtes du Rhône/FR", 16, "2020x3 2021x6 2022x6"),
  e("perrin-cdr", "Famille Perrin", "Côtes du Rhône Réserve", "red", "Rhône/Côtes du Rhône/FR", 12, "2022x6 2023x6"),
  e("chapoutier-belleruche", "M. Chapoutier", "Belleruche Côtes du Rhône", "red", "Rhône/Côtes du Rhône/FR", 11, "2022x4"),
  e("gerard-bertrand", "Gérard Bertrand", "Côte des Roses", "rose", "Languedoc/Languedoc/FR", 13, "2024x4"),
  e("mas-amiel", "Mas Amiel", "Maury Grenat", "fortified", "Roussillon/Maury/FR", 22, "2019x2"),
  e("ogier-lirac", "Ogier", "Lirac", "red", "Rhône/Lirac/FR", 15, "2021x3"),
  e("brocard-chablis", "Jean-Marc Brocard", "Chablis Sainte Claire", "white", "Burgundy/Chablis/FR", 20, "2022x3 2023x6"),
  e("thevenet-pouilly", "Domaine Thevenet", "Pouilly-Fuissé", "white", "Burgundy/Pouilly-Fuissé/FR", 28, "2021x3"),
  e("duboeuf-fleurie", "Georges Duboeuf", "Fleurie", "red", "Beaujolais/Fleurie/FR", 14, "2023x6"),
  e("chermette-moulin", "Domaine Chermette", "Moulin-à-Vent", "red", "Beaujolais/Moulin-à-Vent/FR", 22, "2020x2 2022x3"),
  e("chidaine-montlouis", "François Chidaine", "Montlouis-sur-Loire Clos du Breuil", "white", "Loire/Montlouis-sur-Loire/FR", 24, "2021x2"),
  e("langlois-cremant", "Langlois-Château", "Crémant de Loire Brut", "sparkling", "Loire/Crémant de Loire/FR", 15, "NVx6"),
  e("lucien-albrecht", "Lucien Albrecht", "Crémant d'Alsace Brut", "sparkling", "Alsace/Crémant d'Alsace/FR", 14, "NVx4"),
  e("bisol-crede", "Bisol", "Crede Prosecco Superiore", "sparkling", "Veneto/Valdobbiadene/IT", 18, "NVx3"),
  e("ca-del-bosco", "Ca' del Bosco", "Cuvée Prestige", "sparkling", "Lombardy/Franciacorta/IT", 35, "NVx2"),
  e("selvapiana-rufina", "Selvapiana", "Chianti Rufina", "red", "Tuscany/Chianti Rufina/IT", 16, "2020x3 2021x4"),
  e("felsina-berardenga", "Fèlsina", "Chianti Classico Berardenga", "red", "Tuscany/Chianti Classico/IT", 22, "2020x3"),
  e("tedeschi-ripasso", "Tedeschi", "Valpolicella Ripasso Capitel San Rocco", "red", "Veneto/Valpolicella Ripasso/IT", 19, "2020x4 2021x3"),
  e("massolino-langhe", "Massolino", "Langhe Nebbiolo", "red", "Piedmont/Langhe/IT", 22, "2021x2 2022x3"),
  e("borgogno-barbera", "Borgogno", "Barbera d'Alba", "red", "Piedmont/Barbera d'Alba/IT", 18, "2021x4"),
  e("cos-frappato", "COS", "Frappato", "red", "Sicily/Terre Siciliane/IT", 22, "2022x2"),
  e("mastroberardino", "Mastroberardino", "Taurasi Radici", "red", "Campania/Taurasi/IT", 40, "2015x2 2016x2"),
  e("marques-murrieta", "Marqués de Murrieta", "Reserva", "red", "Rioja/Rioja/ES", 24, "2018x3 2019x4"),
  e("ramirez-crianza", "Bodegas Ramírez de la Piscina", "Crianza", "red", "Rioja/Rioja/ES", 11, "2020x6"),
  e("pesquera-crianza", "Tinto Pesquera", "Crianza", "red", "Ribera del Duero/Ribera del Duero/ES", 25, "2019x3 2020x3"),
  e("raventos-blanc", "Raventós i Blanc", "De Nit Rosé", "sparkling", "Penedès/Conca del Riu Anoia/ES", 22, "2021x3"),
  e("do-ferreiro", "Do Ferreiro", "Albariño", "white", "Rías Baixas/Rías Baixas/ES", 22, "2023x3"),
  e("tio-pepe", "González Byass", "Tio Pepe Fino", "fortified", "Jerez/Jerez-Xérès-Sherry/ES", 11, "NVx3"),
  e("warres-lbv", "Warre's", "Late Bottled Vintage Port", "fortified", "Douro/Porto/PT", 22, "2016x2"),
  e("soalheiro", "Soalheiro", "Alvarinho", "white", "Minho/Vinho Verde/PT", 16, "2023x3"),
  e("dr-l", "Dr. Loosen", "Dr. L Riesling", "white", "Mosel/Mosel/DE", 11, "2023x6"),
  e("schloss-johannisberg", "Schloss Johannisberg", "Riesling Gelblack Trocken", "white", "Rheingau/Rheingau/DE", 25, "2022x3"),
  e("hirsch-gruner", "Weingut Hirsch", "Grüner Veltliner Heiligenstein", "white", "Kamptal/Kamptal/AT", 30, "2021x2 2022x2"),
  e("brundlmayer-brut", "Bründlmayer", "Brut Rosé", "sparkling", "Kamptal/Kamptal/AT", 32, "NVx2"),
  e("villa-maria", "Villa Maria", "Private Bin Sauvignon Blanc", "white", "Marlborough/Marlborough/NZ", 12, "2024x6"),
  e("yalumba-y", "Yalumba", "The Y Series Viognier", "white", "South Australia/South Australia/AU", 12, "2023x3"),
  e("torbreck-woodcutters", "Torbreck", "Woodcutter's Shiraz", "red", "Barossa Valley/Barossa Valley/AU", 25, "2020x3 2021x3"),
  e("bonterra", "Bonterra", "Cabernet Sauvignon", "red", "Mendocino County/Mendocino County/US", 16, "2021x4"),
  e("zuccardi-q", "Zuccardi", "Q Malbec", "red", "Mendoza/Uco Valley/AR", 20, "2021x3"),
  e("montes-alpha", "Montes", "Alpha Cabernet Sauvignon", "red", "Colchagua Valley/Colchagua Valley/CL", 18, "2020x3"),
  e("meerlust-rubicon", "Meerlust", "Rubicon", "red", "Stellenbosch/Stellenbosch/ZA", 35, "2017x2 2018x2"),
  e("mullineux-chenin", "Mullineux", "Old Vines White", "white", "Swartland/Swartland/ZA", 26, "2022x2"),
];

export const ALL_ENTRIES: readonly Entry[] = [...CATALOGUE, ...EVERYDAY];

// ---- Building it ----------------------------------------------------------------------------------------------

/** Places as a Dutch-speaking or English-speaking household names them. */
const PLACES = [
  "Wijnklimaatkast",
  "Kelder, rek A",
  "Kelder, rek B",
  "Wine fridge",
  "Rack C",
  "Garage",
];
const PLACE_IDS = PLACES.map(
  (_, k) => `00000000-0000-4000-8000-0000000000${(0xa0 + k).toString(16)}`,
);
/** Occasions, in English and Dutch. */
const OCCASIONS = [
  "Kerstdiner",
  "Anniversary",
  "Verjaardag Lotte",
  "New Year's Eve",
  "Oud en nieuw",
];

const uuid = (pick: () => number) => {
  const hex = Array.from({ length: 32 }, () => Math.floor(pick() * 16).toString(16)).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20)}`;
};

interface Vintage {
  key: string;
  entry: Entry;
  year: number | null;
  count: number;
  reserved: number;
}

function vintagesOf(entry: Entry): Vintage[] {
  return entry.vintages.split(/\s+/).map((spec) => {
    const m = /^(NV|\d{4})x(\d+)(?:r(\d+))?$/.exec(spec);
    if (!m) throw new Error(`bad vintage spec ${spec} in ${entry.key}`);
    const year = m[1] === "NV" ? null : Number(m[1]);
    return {
      key: `${entry.key}-${year ?? "nv"}`,
      entry,
      year,
      count: Number(m[2]),
      reserved: Number(m[3] ?? 0),
    };
  });
}

const SERVING: Record<WineType, { minC: number; maxC: number }> = {
  sparkling: { minC: 6, maxC: 8 },
  white: { minC: 10, maxC: 12 },
  rose: { minC: 8, maxC: 10 },
  orange: { minC: 12, maxC: 14 },
  dessert: { minC: 8, maxC: 10 },
  fortified: { minC: 14, maxC: 16 },
  red: { minC: 16, maxC: 18 },
};

/** A researched profile of the exact wine, as a household's `vintage_insights` row holds one. */
function profileFor(entry: Entry, year: number | null, pick: () => number): InsightOutput {
  const red = entry.type === "red";
  const from = (year ?? 2022) + (red ? 5 : 1);
  return {
    summary: "Realistic benchmark profile.",
    style: "",
    grapes: [],
    tasting: "",
    serving: SERVING[entry.type],
    decantMinutes: red ? [30, 60, 120][Math.floor(pick() * 3)]! : 0,
    abvPercent: red ? 14 : 12.5,
    drinkWindow: { from, until: from + (red ? 15 : 6) },
    pairings: [],
    aging: "",
    structure: {
      body: red ? 3 + Math.floor(pick() * 3) : 2 + Math.floor(pick() * 2),
      tannin: red ? 3 + Math.floor(pick() * 3) : 1,
      sweetness: entry.type === "dessert" || entry.type === "fortified" ? 5 : 1,
      acidity: 2 + Math.floor(pick() * 4),
    },
    flavors: [],
    pairingKinds: [],
    version: PROFILE_VERSION,
    value: null,
    confidence: "high",
    evidence: "exact_wine",
    researched: true,
    sources: [{ name: "Benchmark", url: "https://www.example.com/wine" }],
  };
}

export interface RealisticCellar {
  rows: InventoryRow[];
  view: CellarView;
  items: readonly CellarItem[];
  /** Vintage key (`vajra-albe-2018`, `krug-gc-nv`) → the cellar's item. */
  byKey: ReadonlyMap<string, CellarItem>;
  /** The household's researched profiles, by vintage id. */
  profiles: ReadonlyMap<string, InsightOutput>;
}

/** The realistic cellar: the same every time. */
export function realisticCellar(): RealisticCellar {
  const pick = rng(0xce11a2);
  const ids = rng(0x5a11);
  const rows: InventoryRow[] = [];
  const profiles = new Map<string, InsightOutput>();
  const favorites = new Set<string>();
  const scores: Array<{ vintageId: string; score: number }> = [];
  const reserved = new Map<string, Reservation>();
  const keyOf = new Map<string, string>();
  let n = 0;
  for (const entry of ALL_ENTRIES) {
    const wineId = uuid(ids);
    if (pick() < 0.06) favorites.add(wineId);
    for (const v of vintagesOf(entry)) {
      const vintageId = uuid(ids);
      keyOf.set(vintageId, v.key);
      // The AI's window, for about a third: longer for reds that cost more (a grand vin keeps, a daily red not).
      const keeps = entry.type === "red" && entry.euros >= 60;
      const aiWindow =
        v.year !== null && pick() < 0.3
          ? {
              from: v.year + (keeps ? 5 : entry.type === "red" ? 2 : 1),
              until: v.year + (keeps ? 25 : entry.type === "red" ? 10 : 6),
            }
          : null;
      for (let b = 0; b < v.count; b++) {
        const placed = pick() < 0.9;
        const place = (n + (b > 3 ? 1 : 0)) % PLACES.length;
        rows.push({
          bottleId: uuid(ids),
          vintageId,
          wineId,
          producer: entry.producer,
          wineName: entry.name,
          type: entry.type,
          year: v.year,
          region: entry.region,
          appellation: entry.appellation,
          countryCode: entry.countryCode,
          locationId: placed ? PLACE_IDS[place]! : null,
          locationLabel: placed ? PLACES[place]! : null,
          row: placed ? 1 + (b % 6) : null,
          col: placed ? 1 + (n % 8) : null,
          priceCents: entry.euros * 100,
          currency: "EUR",
          addedAt: new Date(Date.UTC(2018, 0, 1) + n * 3_600_000 * 11).toISOString(),
          image: null,
          aiWindow,
        });
      }
      if (pick() < 0.35) profiles.set(vintageId, profileFor(entry, v.year, pick));
      if (pick() < 0.25) {
        const times = 1 + Math.floor(pick() * 3);
        for (let k = 0; k < times; k++)
          scores.push({ vintageId, score: 6 + Math.floor(pick() * 5) });
      }
      if (v.reserved > 0)
        reserved.set(vintageId, {
          count: v.reserved,
          title: OCCASIONS[n % OCCASIONS.length]!,
          on: n % 2 === 0 ? "2026-12-24" : null,
        });
      n++;
    }
  }
  const base = aggregateInventory(rows, favorites, scores, REALISTIC_NOW);
  const items = base.items.map((i): CellarItem => ({
    ...i,
    reserved: reserved.get(i.vintageId) ?? null,
  }));
  const byKey = new Map(items.map((i) => [keyOf.get(i.vintageId)!, i]));
  return { rows, view: { ...base, items }, items, byKey, profiles };
}

/** The key of every vintage, in catalogue order (for tests and reports). */
export const VINTAGE_KEYS: readonly string[] = ALL_ENTRIES.flatMap((x) =>
  vintagesOf(x).map((v) => v.key),
);
