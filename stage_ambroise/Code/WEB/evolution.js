// Onglet « Évolution » : indice OppChoVec comparable pour 2016 et 2021 (données : serie_temporelle.json, construire_serie_temporelle.py).
// Trois cartes (2016, 2021, évolution), mêmes seuils de couleur pour les deux années, fiche commune au clic.
// Chargé avant script.js ; les globales de script.js (communeJson, colorsJenks, ajouterCopyright, BASE_PATH) ne sont lues qu'à l'appel.

const EVOLUTION_VARIABLES = {
    OppChoVec: 'Indice OppChoVec',
    Opp: 'Opportunités (Opp)',
    Cho: 'Choix (Cho)',
    Vec: 'Vécu (Vec)',
};
const EVOLUTION_NOMS_INDICATEURS = {
    Opp1: 'Opp1 · niveau de diplôme (1-4)', Opp2: 'Opp2 · diversité sociale', Opp3: 'Opp3 · mobilité', Opp4: 'Opp4 · connectivité (4G, débit, fibre)',
    Cho1: 'Cho1 · quartiers prioritaires', Cho2: 'Cho2 · droit de vote (proxy : Français de 18 ans et plus parmi les 16 ans et plus, %)', Vec1: 'Vec1 · revenu fiscal moyen par foyer (€)', Vec2: 'Vec2 · logement', Vec3: 'Vec3 · stabilité de l\'emploi', Vec4: 'Vec4 · services à 20 minutes (nombre)',
};
// Carte d'évolution (points sur 10) : classes de Jenks (5) calculées sur les 360 variations de la variable affichée (seuils_jenks_variation dans serie_temporelle.json).
// Couleurs : la classe qui contient 0 est neutre (blanc), les classes en dessous sont rouges (recul), celles au-dessus bleues (progression) : le signe reste lisible même si les classes ne sont pas centrées sur 0.
const EVOLUTION_NEUTRE = '#f0f0f0';
const EVOLUTION_ROUGES = { 1: ['#ef8a62'], 2: ['#b2182b', '#ef8a62'], 3: ['#b2182b', '#ef8a62', '#f6b79a'], 4: ['#b2182b', '#d6604d', '#ef8a62', '#f6b79a'] };     // du plus négatif au moins négatif
const EVOLUTION_BLEUS = { 1: ['#67a9cf'], 2: ['#67a9cf', '#2166ac'], 3: ['#9ecae1', '#4393c3', '#2166ac'], 4: ['#a6cee3', '#6baed6', '#3182bd', '#08519c'] };   // du moins positif au plus positif
// Seuils de ±0,5 point : uniquement pour compter les communes « en progression / stables / en recul » dans le résumé chiffré
const EVOLUTION_SEUILS_VARIATION = [-1.5, -0.5, 0.5, 1.5];

let evolutionDonnees = null;
let evolutionInitialise = false;
let evolutionCartes = {};          // { 2016, 2021, variation } : cartes Leaflet
let evolutionCouches = {};         // couches GeoJSON
let evolutionVariable = 'OppChoVec';
let evolutionSelection = null;
// Fiabilité : l'évolution d'une très petite commune est surtout du hasard du recensement (quelques personnes de plus ou de moins). Mesuré sur la série : écart-type de la variation de l'indice
// de 1,01 point sous 100 habitants, 0,88 entre 100 et 999, 0,86 à partir de 1 000 ; corrélation de l'indice entre les deux dates : 0,58, 0,74, 0,93 (série de novembre 2026).
const EVOLUTION_SEUIL_FIABLE = 100;      // habitants
let evolutionGriser = false;             // griser les communes sous le seuil sur les trois cartes
const evolutionDonneesParVariante = {};  // { standard } : fichier chargé (la variante « Opp3 robuste » a été retirée en novembre 2026 avec le drapeau d'usage des transports en commun)

// Série communale de la variante courante ; série affichée (evolutionDonnees) = série communale, ou série EPCI quand la case « EPCI » est cochée (epci.js)
function evolutionDonneesCommunes() { return evolutionDonneesParVariante.standard; }
const evolutionEstEpci = () => typeof echelleEstEPCI === 'function' && echelleEstEPCI();
function evolutionMajDonnees() {
    const base = evolutionDonneesCommunes();
    evolutionDonnees = evolutionEstEpci() && typeof epciDonnees !== 'undefined' && epciDonnees ? evolutionSerieEPCI(base, epciDonnees.epci, echelleEpci === 'epci-pop') : base;
}

// ---------- Calculs purs ----------

function evolutionClasse(valeur, seuilsInternes) {
    for (let i = 0; i < seuilsInternes.length; i++) if (valeur <= seuilsInternes[i]) return i;
    return seuilsInternes.length;
}

// Une couleur par classe de Jenks de la variation (seuilsInternes : les 4 seuils intérieurs, croissants)
function evolutionCouleursVariation(seuilsInternes) {
    const n = seuilsInternes.length + 1;
    const zero = evolutionClasse(0, seuilsInternes);            // classe qui contient 0
    const nbNeg = zero, nbPos = n - zero - 1;
    const rouges = nbNeg ? EVOLUTION_ROUGES[Math.min(nbNeg, 4)].slice(-nbNeg) : [];
    const bleus = nbPos ? EVOLUTION_BLEUS[Math.min(nbPos, 4)].slice(-nbPos) : [];
    return [...rouges, EVOLUTION_NEUTRE, ...bleus];
}

// Valeur d'une variable pour une commune et une année ; variation = 2021 - 2016
function evolutionValeur(donnees, commune, annee, variable) {
    return donnees.communes[commune][String(annee)].scores_0_10[variable];
}

function evolutionVariation(donnees, commune, variable) {
    const [a0, a1] = donnees.annees;
    return evolutionValeur(donnees, commune, a1, variable) - evolutionValeur(donnees, commune, a0, variable);
}

// Population de la commune (table INSEE POP1B, égale à la population municipale) à la dernière date de la série
function evolutionHabitants(donnees, commune) {
    return donnees.communes[commune][String(donnees.annees[donnees.annees.length - 1])].composantes.Cho2.population;
}

// minHab : les classements « plus fortes progressions / reculs » ne retiennent que les communes d'au moins minHab habitants (0 = toutes) ; les moyennes et effectifs portent toujours sur les 360 communes
function evolutionResume(donnees, variable, minHab = 0) {
    const noms = Object.keys(donnees.communes);
    const [a0, a1] = donnees.annees;
    const v0 = noms.map(c => evolutionValeur(donnees, c, a0, variable));
    const v1 = noms.map(c => evolutionValeur(donnees, c, a1, variable));
    const var_ = noms.map((c, i) => v1[i] - v0[i]);
    const tri = noms.map((c, i) => ({ commune: c, variation: var_[i] })).filter(e => evolutionHabitants(donnees, e.commune) >= minHab).sort((x, y) => y.variation - x.variation);
    const moyenne = t => t.reduce((s, x) => s + x, 0) / t.length;
    return {
        n: noms.length, moyenne0: moyenne(v0), moyenne1: moyenne(v1), variationMoyenne: moyenne(var_),
        progressions: var_.filter(x => x > EVOLUTION_SEUILS_VARIATION[2]).length,
        reculs: var_.filter(x => x < EVOLUTION_SEUILS_VARIATION[1]).length,
        stables: var_.filter(x => x >= EVOLUTION_SEUILS_VARIATION[1] && x <= EVOLUTION_SEUILS_VARIATION[2]).length,
        meilleures: tri.slice(0, 5), pires: tri.slice(-5).reverse(), nbExclues: noms.length - tri.length,
    };
}

// ---------- Vue d'ensemble de la Corse : ce qui monte ou baisse, échelle de chaque variable, variables discriminantes et explicatives, courbes ----------
// Pour chaque indicateur : moyenne sur la Corse aux deux dates (pondérée par la population de chaque année, ou chaque commune pour 1), variation, nombre de communes en hausse / en baisse,
// contribution à la variation du score de sa dimension, dispersion entre communes (pouvoir discriminant) et corrélation avec la variation de l'indice (variable explicative de l'évolution).
const EVOLUTION_SEUIL_STABLE = 0.5;          // en points de l'échelle de l'indicateur (0-100) : en dessous, une commune compte comme « stable »
const EVOLUTION_FORMAT_INDICATEURS = { Opp1: [2, ''], Opp2: [3, ''], Opp3: [3, ''], Opp4: [1, ' %'], Cho1: [3, ''], Cho2: [1, ' %'], Vec1: [0, ' €'], Vec2: [3, ''], Vec3: [3, ''], Vec4: [0, ''] };
const EVOLUTION_NOMS_COURTS = { Opp1: 'Opp1 · diplôme', Opp2: 'Opp2 · diversité sociale', Opp3: 'Opp3 · mobilité', Opp4: 'Opp4 · connectivité', Cho1: 'Cho1 · quartiers prioritaires', Cho2: 'Cho2 · droit de vote', Vec1: 'Vec1 · revenu fiscal moyen', Vec2: 'Vec2 · logement', Vec3: 'Vec3 · stabilité de l’emploi', Vec4: 'Vec4 · services à 20 min' };
const EVOLUTION_COURBES = [['OppChoVec', 'Indice', '#222222'], ['Opp', 'Opp', '#0072b2'], ['Cho', 'Cho', '#d55e00'], ['Vec', 'Vec', '#009e73']];

function evolutionMoyennePonderee(valeurs, poids) {
    let s = 0, w = 0;
    valeurs.forEach((v, i) => { const p = poids ? poids[i] : 1; s += p * v; w += p; });
    return w > 0 ? s / w : NaN;
}
function evolutionEcartType(valeurs) {
    const m = valeurs.reduce((s, x) => s + x, 0) / valeurs.length;
    return Math.sqrt(valeurs.reduce((s, x) => s + (x - m) ** 2, 0) / valeurs.length);
}
function evolutionCorrelation(x, y) {            // Pearson ; NaN si l'une des deux séries est constante
    const n = x.length, mx = x.reduce((s, v) => s + v, 0) / n, my = y.reduce((s, v) => s + v, 0) / n;
    let sxy = 0, sxx = 0, syy = 0;
    for (let i = 0; i < n; i++) { sxy += (x[i] - mx) * (y[i] - my); sxx += (x[i] - mx) ** 2; syy += (y[i] - my) ** 2; }
    return sxx > 0 && syy > 0 ? sxy / Math.sqrt(sxx * syy) : NaN;
}
const evolutionPopulation = (donnees, commune, annee) => donnees.communes[commune][String(annee)].composantes.Cho2.population;

// ponderer : true = moyennes pondérées par la population de chaque année ; false = chaque commune compte pour 1. Les effectifs, dispersions et corrélations portent toujours sur les communes.
function evolutionVueGlobale(donnees, ponderer = false) {
    const noms = Object.keys(donnees.communes);
    const a0 = donnees.annees[0], a1 = donnees.annees[donnees.annees.length - 1];
    const ech = evolutionEchellesScores(donnees);
    const moyenne = (f, a) => evolutionMoyennePonderee(noms.map(c => f(c, a)), ponderer ? noms.map(c => evolutionPopulation(donnees, c, a)) : null);
    const variationIndice = noms.map(c => evolutionVariation(donnees, c, 'OppChoVec'));
    const [s1, s2] = EVOLUTION_SEUILS_VARIATION.slice(1, 3);
    const ligneScore = variable => {
        const v = noms.map(c => evolutionVariation(donnees, c, variable));
        const m0 = moyenne((c, a) => evolutionValeur(donnees, c, a, variable), a0), m1 = moyenne((c, a) => evolutionValeur(donnees, c, a, variable), a1);
        return {
            cle: variable, moyenne0: m0, moyenne1: m1, variation: m1 - m0,
            hausses: v.filter(x => x > s2).length, baisses: v.filter(x => x < s1).length, stables: v.filter(x => x >= s1 && x <= s2).length,
            dispersion: evolutionEcartType(noms.map(c => evolutionValeur(donnees, c, a1, variable))), lien: evolutionCorrelation(v, variationIndice),
        };
    };
    const indicateurs = [];
    for (const [dim, ks] of Object.entries(donnees.dimensions)) {
        const [dlo, dhi] = ech[dim];
        for (const k of ks) {
            const [lo, hi] = donnees.echelle[k], etendue = hi - lo;
            const brut = (c, a) => donnees.communes[c][String(a)].indicateurs[k];
            const m0 = moyenne(brut, a0), m1 = moyenne(brut, a1);
            const dn = noms.map(c => (etendue ? (brut(c, a1) - brut(c, a0)) / etendue * 100 : 0));       // variation de chaque commune, en points de l'échelle (0-100)
            indicateurs.push({
                cle: k, dimension: dim, echelle: [lo, hi], moyenne0: m0, moyenne1: m1, variation: m1 - m0,
                variationRelative: m0 ? (m1 - m0) / Math.abs(m0) * 100 : NaN, variationEchelle: etendue ? (m1 - m0) / etendue * 100 : 0,
                hausses: dn.filter(x => x > EVOLUTION_SEUIL_STABLE).length, baisses: dn.filter(x => x < -EVOLUTION_SEUIL_STABLE).length, stables: dn.filter(x => Math.abs(x) <= EVOLUTION_SEUIL_STABLE).length,
                contribution: etendue ? (m1 - m0) / etendue / ks.length / (dhi - dlo) * 10 : 0,           // points du score de la dimension (0-10) ; la somme sur la dimension = sa variation
                dispersion: evolutionEcartType(noms.map(c => (etendue ? (brut(c, a1) - lo) / etendue * 100 : 0))), lien: evolutionCorrelation(dn, variationIndice),
            });
        }
    }
    return { annees: [a0, a1], n: noms.length, ponderer, indice: ligneScore('OppChoVec'), dimensions: Object.keys(donnees.dimensions).map(ligneScore), indicateurs };
}

// Courbes : moyenne de l'indice et des trois dimensions (0-10) à chaque année de la série, pour la Corse et, si on lui en donne une, pour une commune
function evolutionCourbes(donnees, selection, ponderer = false) {
    const noms = Object.keys(donnees.communes);
    const poids = a => (ponderer ? noms.map(c => evolutionPopulation(donnees, c, a)) : null);
    const serie = (variable, unite) => donnees.annees.map(a => ({
        annee: a,
        valeur: unite ? evolutionValeur(donnees, unite, a, variable) : evolutionMoyennePonderee(noms.map(c => evolutionValeur(donnees, c, a, variable)), poids(a)),
    }));
    const unite = selection && donnees.communes[selection] ? selection : null;
    return EVOLUTION_COURBES.map(([variable, libelle, couleur]) => ({ variable, libelle, couleur, corse: serie(variable, null), unite: unite ? serie(variable, unite) : null, nomUnite: unite }));
}

// Détail du calcul d'une commune (mêmes formules que construire_serie_temporelle.py) :
//   indicateur normalisé = (x - min) / (max - min) sur l'échelle commune aux deux années ; dimension (0-1) = moyenne des indicateurs normalisés de la dimension ;
//   S = Σ p_k × dimension_k^β ; indice brut = (1/3) × S^(α/β) ; score 0-10 = (valeur - min) / (max - min) × 10, min et max pris sur toutes les communes des deux années.
const EVOLUTION_ALPHA = 2.5, EVOLUTION_BETA = 1.5;

// Normalisation, dimensions, somme S et indice brut à partir d'un dictionnaire d'indicateurs (commune, ou EPCI agrégé)
function evolutionCalculDepuis(donnees, ind) {
    const norm = {};
    for (const k of donnees.indicateurs) {
        const [lo, hi] = donnees.echelle[k];
        norm[k] = hi !== lo ? (ind[k] - lo) / (hi - lo) : 0;
    }
    const dim = {};
    for (const [nom, ks] of Object.entries(donnees.dimensions)) dim[nom] = ks.reduce((s, k) => s + norm[k], 0) / ks.length;
    const somme = Object.entries(donnees.dimensions).reduce((s, [nom]) => s + donnees.p_k_betti[nom] * dim[nom] ** EVOLUTION_BETA, 0);
    return { norm, dim, somme, brut: (1 / 3) * somme ** (EVOLUTION_ALPHA / EVOLUTION_BETA) };
}

function evolutionCalcul(donnees, commune, annee) {
    return evolutionCalculDepuis(donnees, donnees.communes[commune][String(annee)].indicateurs);
}

const evolutionCacheEchelles = new WeakMap();
function evolutionEchellesScores(donnees) {                     // min et max de l'indice brut et de chaque dimension, toutes communes et toutes années
    if (donnees.echelles_scores) return donnees.echelles_scores;      // série EPCI : mêmes bornes que les communes
    if (evolutionCacheEchelles.has(donnees)) return evolutionCacheEchelles.get(donnees);
    const e = { OppChoVec: [Infinity, -Infinity] };
    for (const nom of Object.keys(donnees.dimensions)) e[nom] = [Infinity, -Infinity];
    for (const commune of Object.keys(donnees.communes)) for (const annee of donnees.annees) {
        const c = evolutionCalcul(donnees, commune, annee);
        const valeurs = { OppChoVec: c.brut, ...c.dim };
        for (const [cle, v] of Object.entries(valeurs)) { e[cle][0] = Math.min(e[cle][0], v); e[cle][1] = Math.max(e[cle][1], v); }
    }
    evolutionCacheEchelles.set(donnees, e);
    return e;
}

// Série à l'échelle des EPCI, au même format que la série communale : indicateurs agrégés pour chaque année (pro rata : pondération par la population de l'année ; simple : moyenne arithmétique),
// puis MÊMES bornes min-max, mêmes p_k et même passage à 0-10 que les communes (un EPCI est comparable à une commune). epcis : liste de epci_agregation.json.
function evolutionSerieEPCI(donnees, epcis, prorata) {
    const ech = evolutionEchellesScores(donnees);
    const sur10 = (x, cle) => (ech[cle][1] === ech[cle][0] ? 5 : (x - ech[cle][0]) / (ech[cle][1] - ech[cle][0]) * 10);
    const communes = {};
    for (const e of epcis) {
        const noms = Object.keys(e.communes).filter(n => donnees.communes[n]);
        const sortie = { code: e.siren };
        for (const a of donnees.annees) {
            const cle = String(a);
            const hab = Object.fromEntries(noms.map(n => [n, donnees.communes[n][cle].composantes.Cho2.population]));
            const indicateurs = {};
            for (const k of donnees.indicateurs) {
                let somme = 0, poids = 0;
                for (const n of noms) { const w = prorata ? hab[n] : 1; somme += w * donnees.communes[n][cle].indicateurs[k]; poids += w; }
                indicateurs[k] = somme / poids;
            }
            const calc = evolutionCalculDepuis(donnees, indicateurs);
            const scores = { OppChoVec: sur10(calc.brut, 'OppChoVec') };
            for (const dim of Object.keys(donnees.dimensions)) scores[dim] = sur10(calc.dim[dim], dim);
            sortie[cle] = { indicateurs, scores_0_10: scores, vec1_departementale: false, composantes: { Cho2: { population: noms.reduce((t, n) => t + hab[n], 0) } } };
        }
        communes[e.nom] = sortie;
    }
    // carte d'évolution : classes de Jenks sur les variations des EPCI (les EPCI bougent peu : avec les classes des communes presque tous seraient « stables ») ; cartes des niveaux : classes des communes
    const seuilsVariation = { ...donnees.seuils_jenks_variation };
    if (typeof calculerJenksBreaks === 'function') {
        for (const v of Object.keys(seuilsVariation)) {
            const variations = Object.values(communes).map(c => c[String(donnees.annees[donnees.annees.length - 1])].scores_0_10[v] - c[String(donnees.annees[0])].scores_0_10[v]);
            seuilsVariation[v] = calculerJenksBreaks(variations, 5);
        }
    }
    return { ...donnees, communes, echelles_scores: ech, seuils_jenks_variation: seuilsVariation, unite: 'epci', prorata };
}

function evolutionDetails(donnees, commune) {
    const [a0, a1] = donnees.annees;
    const c0 = evolutionCalcul(donnees, commune, a0), c1 = evolutionCalcul(donnees, commune, a1);
    const ech = evolutionEchellesScores(donnees);
    const sur10 = (x, cle) => (x - ech[cle][0]) / (ech[cle][1] - ech[cle][0]) * 10;
    const dimensions = Object.entries(donnees.dimensions).map(([nom, ks]) => {
        const [lo, hi] = ech[nom], n = ks.length;
        return {
            nom, poids: donnees.p_k_betti[nom], d0: c0.dim[nom], d1: c1.dim[nom], score0: sur10(c0.dim[nom], nom), score1: sur10(c1.dim[nom], nom),
            contributionSomme: donnees.p_k_betti[nom] * (c1.dim[nom] ** EVOLUTION_BETA - c0.dim[nom] ** EVOLUTION_BETA),
            indicateurs: ks.map(k => ({
                cle: k, brut0: donnees.communes[commune][String(a0)].indicateurs[k], brut1: donnees.communes[commune][String(a1)].indicateurs[k],
                norm0: c0.norm[k], norm1: c1.norm[k], contributionPoints: (c1.norm[k] - c0.norm[k]) / n / (hi - lo) * 10,       // somme des contributions = variation du score de la dimension (0-10)
            })),
        };
    });
    return { indice: { somme0: c0.somme, somme1: c1.somme, brut0: c0.brut, brut1: c1.brut, score0: sur10(c0.brut, 'OppChoVec'), score1: sur10(c1.brut, 'OppChoVec') }, dimensions };
}

// Composantes d'un indicateur brut (donnees.communes[c][année].composantes, produites par construire_serie_temporelle.py) :
// pour chaque sous-quantité, sa valeur aux deux dates et sa contribution à l'écart de l'indicateur ; la somme des contributions est exactement l'écart de l'indicateur.
const EVOLUTION_NIVEAUX = ['Niveau 1 · aucun diplôme ou brevet', 'Niveau 2 · CAP, BEP', 'Niveau 3 · baccalauréat', 'Niveau 4 · enseignement supérieur'];
const EVOLUTION_CSP = ['Agriculteurs exploitants', 'Artisans, commerçants, chefs d\'entreprise', 'Cadres et professions intellectuelles supérieures', 'Professions intermédiaires',
    'Employés', 'Ouvriers', 'Retraités', 'Autres personnes sans activité professionnelle'];
const EVOLUTION_STATUTS = [['chom', 'Chômeurs (15-64 ans)', 0], ['autres', 'Autres contrats (CDD, intérim, emplois aidés, apprentis)', 0.5], ['stable', 'CDI et non-salariés', 1]];

function evolutionComposantes(donnees, commune, cle) {
    const [a0, a1] = donnees.annees;
    const c = [donnees.communes[commune][String(a0)], donnees.communes[commune][String(a1)]];
    const k = c.map(x => x.composantes[cle] || {});
    const ind = c.map(x => x.indicateurs[cle]);
    const somme = o => Object.values(o).reduce((t, v) => t + v, 0);
    const lignes = [];
    const ligne = (libelle, v0, v1, dec, contribution, decContribution = 3, unite = '') => lignes.push({ libelle, v0, v1, dec, unite, contribution, decContribution });
    let intro = '', note = '', colonne = 'Valeur';
    if (cle === 'Opp1') {
        intro = 'Opp1 = niveau de diplôme moyen des 18 ans et plus non scolarisés = Σ niveau × part du niveau (1 à 4). Contribution d\'un niveau = niveau × écart de sa part.';
        colonne = 'Part des 18 ans et plus (%)';
        EVOLUTION_NIVEAUX.forEach((lib, i) => {
            const p = k.map(o => 100 * o['niveau' + (i + 1)] / somme(o));
            ligne(lib, p[0], p[1], 1, (i + 1) * (p[1] - p[0]) / 100, 3, '%');
        });
        note = 'Le détail à 7 niveaux n\'existe pas en 2016 : les niveaux sont regroupés en 4 pour les deux dates.';
    } else if (cle === 'Opp2') {
        intro = 'Opp2 = diversité sociale = (diversité de nuit + diversité de jour) ÷ 2. Chaque diversité = 1 − T ÷ ln n, où T = Σ (x/μ) ln(x/μ) / n est l\'indice de Theil (x : effectif d\'une catégorie, μ : moyenne des n effectifs). ' +
            'Nuit : les 8 catégories socioprofessionnelles des habitants de 15 ans et plus (n = 8). Jour : les 6 groupes d\'actifs occupés comptés à leur commune de travail et les retraités à leur commune de résidence (n = 7). ' +
            'Plus Opp2 est élevé (maximum 1), plus la répartition est équilibrée, donc diversifiée. Contribution d\'une catégorie = baisse de son terme (x/μ) ln(x/μ) / n, divisée par 2 ln n.';
        colonne = 'Part de la population (%)';
        const cat = (o, pref, n) => Array.from({ length: n }, (_, i) => o[pref + (i + 1)]);
        const total = (o, pref, n) => cat(o, pref, n).reduce((t, v) => t + v, 0);
        const terme = (o, pref, n, i) => { const x = o[pref + (i + 1)], mu = total(o, pref, n) / n; return x > 0 ? (x / mu) * Math.log(x / mu) / n : 0; };
        const bloc = (prefixe, n, titre, libelles) => libelles.forEach((lib, i) => {
            const p = k.map(o => 100 * o[prefixe + (i + 1)] / total(o, prefixe, n));
            ligne(`${titre} · ${lib}`, p[0], p[1], 1, (terme(k[0], prefixe, n, i) - terme(k[1], prefixe, n, i)) / (2 * Math.log(n)), 4, '%');
        });
        bloc('cs', 8, 'Habitants', EVOLUTION_CSP);
        bloc('j', 7, 'Présents de jour', EVOLUTION_CSP.slice(0, 7));
        note = 'Une catégorie dont la part s\'éloigne de la moyenne (12,5 % la nuit, 14,3 % le jour) fait baisser l\'indice ; un rapprochement le fait monter. ' +
            'Les effectifs des actifs de jour viennent du fichier détail « Mobilités professionnelles » du recensement (échantillon pondéré, bruité dans les petites communes).';
    } else if (cle === 'Opp4') {
        intro = 'Opp4 = (part de la population couverte par la 4G + part des locaux éligibles à un débit d\'au moins 30 Mbit/s + part des locaux raccordables à la fibre) ÷ 3, en %. Contribution d\'une composante = écart de la composante ÷ 3.';
        colonne = 'Part (%)';
        ligne('Population couverte par la 4G (au moins un opérateur)', k[0].g4, k[1].g4, 1, (k[1].g4 - k[0].g4) / 3, 2, '%');
        ligne('Locaux éligibles à 30 Mbit/s ou plus', k[0].debit, k[1].debit, 1, (k[1].debit - k[0].debit) / 3, 2, '%');
        ligne('Locaux raccordables à la fibre (FttH)', k[0].fibre, k[1].fibre, 1, (k[1].fibre - k[0].fibre) / 3, 2, '%');
        note = '4G : cartes de couverture théorique de l\'ARCEP (mars 2017 pour ' + a0 + ', décembre 2021 pour ' + a1 + ') croisées avec la population ; débit et fibre : locaux éligibles (Observatoire France Très Haut Débit en ' + a0 + ', ARCEP « Ma connexion internet » en ' + a1 + ').';
    } else if (cle === 'Opp3') {
        intro = 'Opp3 = (v + g + h) ÷ 3, entre 0 et 1 (définition de l\'appli, article European Planning Studies) : v = part des ménages ayant au moins une voiture ; g = 1 si la commune a un arrêt de car interurbain ou une gare ; h = 1 pour les villes qui ont un réseau de bus urbain régulier. Contribution d\'une composante = son écart ÷ 3.';
        ligne('Ménages ayant au moins une voiture (%)', k[0].part_voiture, k[1].part_voiture, 1, (k[1].part_voiture - k[0].part_voiture) / 300, 3, '%');
        ligne('Accès au train ou au car (g)', k[0].acces_train_car, k[1].acces_train_car, 0, (k[1].acces_train_car - k[0].acces_train_car) / 3, 3);
        ligne('Réseau de bus urbain régulier (h)', k[0].reseau_bus, k[1].reseau_bus, 0, (k[1].reseau_bus - k[0].reseau_bus) / 3, 3);
        note = 'Aucune donnée d\'arrêts datée n\'existe pour ' + a0 + ' ni ' + a1 + ' : g reprend les arrêts de 2026 aux deux dates, et h les trois villes qui avaient un réseau de bus aux deux dates (Ajaccio, Bastia, Porto-Vecchio ; A Balanina, à L\'Île-Rousse, roule depuis mai 2022). Opp3 n\'évolue donc que par la part des ménages motorisés.';
    } else if (cle === 'Cho1') {
        intro = 'Cho1 = exp(− s), où s est la part de la population municipale qui vit en quartier prioritaire de la politique de la ville (entre 0 et 1) ; 1 pour une commune sans quartier (définition de l\'appli). Plus la part est grande, plus Cho1 est bas.';
        if (k[0].personnes_qpv > 0 || k[1].personnes_qpv > 0) {
            ligne('Personnes en quartier prioritaire', k[0].personnes_qpv, k[1].personnes_qpv, 0, null);
            ligne('Population municipale (même année)', k[0].population, k[1].population, 0, null);
            ligne('Part de la population en quartier prioritaire (%)', 100 * k[0].part_qpv, 100 * k[1].part_qpv, 1, null);
        }
        note = k[0].personnes_qpv > 0 || k[1].personnes_qpv > 0
            ? 'Géographie des quartiers de 2015 aux deux dates (population en quartier et population municipale de 2013 pour ' + a0 + ', de 2018 pour ' + a1 + ') : seules les populations changent, pas le périmètre. Ce n\'est pas la géographie 2024 de l\'appli.'
            : 'Aucun quartier prioritaire dans cette commune (Cho1 = 1 aux deux dates).';
    } else if (cle === 'Cho2') {
        intro = 'Cho2 = part des Français de 18 ans et plus (proxy des personnes ayant le droit de vote) parmi la population de 16 ans et plus (personnes en âge de travailler), définition du guide BRRISE (Bourdeau-Lepage, 2020). Il ne tient compte ni de l\'inscription sur les listes électorales ni du vote des ressortissants européens aux municipales.';
        ligne('Personnes de 16 ans et plus', k[0].pop_16_plus, k[1].pop_16_plus, 0, null);
        ligne('Personnes de 16 et 17 ans', k[0].pop_16_plus - k[0].pop_18_plus, k[1].pop_16_plus - k[1].pop_18_plus, 0, null);
        ligne('Étrangers de 18 ans et plus (estimés)', k[0].etrangers_18_plus, k[1].etrangers_18_plus, 0, null);
        ligne('Français de 18 ans et plus (estimés)', k[0].francais_18_plus, k[1].francais_18_plus, 0, null);
        const part = k.map(o => 100 * o.francais_18_plus / o.pop_16_plus);
        ligne('Part des Français de 18 ans et plus parmi les 16 ans et plus (%)', part[0], part[1], 2, ind[1] - ind[0], 2, '%');
        note = 'Étrangers de 18 ans et plus = étrangers de 15 à 24 ans × part des 18-24 ans parmi les 15-24 ans de la commune + étrangers de 25 ans et plus (tables INSEE POP1B et NAT1). Cho2 baisse quand la part d\'étrangers adultes ou de jeunes de 16-17 ans augmente.';
    } else if (cle === 'Vec1') {
        intro = 'Vec1 = revenu fiscal moyen par foyer fiscal de la commune (DGFiP, IRCOM : revenu fiscal de référence total / nombre de foyers fiscaux), en euros courants (non corrigés de l\'inflation). C\'est un indicateur direct, calculé commune par commune.';
        if (k[0] && k[1] && k[0].nb_foyers > 0 && k[1].nb_foyers > 0) {
            ligne('Foyers fiscaux', k[0].nb_foyers, k[1].nb_foyers, 0, null);
            ligne('Revenu fiscal de référence total (€)', k[0].revenu_fiscal, k[1].revenu_fiscal, 0, null);
        }
        const sec = [a0, a1].filter((a, i) => c[i].vec1_departementale);
        note = sec.length
            ? `Revenu non communiqué par la DGFiP (secret statistique) pour cette commune en ${sec.join(' et ')} : valeur moyenne du département.` : 'Revenu propre à la commune aux deux dates.';
    } else if (cle === 'Vec4') {
        intro = 'Vec4 = nombre d\'équipements (commerces, services, santé, enseignement…, base permanente des équipements de l\'INSEE) accessibles en 20 minutes ou moins en voiture depuis le centre de la commune. Indicateur direct, sans sous-composantes.';
        note = 'Seuls les types d\'équipements présents et géolocalisés en ' + a0 + ' et en ' + a1 + ' sont comptés (la nomenclature change), et le réseau routier est le même aux deux dates (OpenStreetMap actuel) : la variation vient des équipements, pas des routes.';
    } else if (cle === 'Vec2') {
        intro = 'Vec2 = [ exp(−personnes par pièce) + part de maisons ] / 2. Contribution = écart du terme correspondant dans cette formule. La salle de bain et le chauffage, qui figuraient dans l\'ancienne formule, n\'ont plus de donnée mesurée dans le recensement 2023 : ils sont retirés.';
        ligne('Personnes par pièce (terme exp(−x) / 2)', k[0].personnes_par_piece, k[1].personnes_par_piece, 2, (Math.exp(-k[1].personnes_par_piece) - Math.exp(-k[0].personnes_par_piece)) / 2, 4);
        ligne('Maisons parmi les résidences principales (%, terme / 2)', 100 * k[0].part_maisons, 100 * k[1].part_maisons, 1, (k[1].part_maisons - k[0].part_maisons) / 2, 4, '%');
        note = 'Moins de personnes par pièce (plus d\'espace) fait monter l\'indice.';
    } else if (cle === 'Vec3') {
        intro = 'Vec3 = stabilité de l\'emploi = Σ poids × part du statut : chômeurs 0, autres contrats (CDD, intérim, emplois aidés, apprentis) 0,5, CDI et non-salariés 1. Contribution d\'un statut = poids × écart de sa part.';
        colonne = 'Part des actifs (%)';
        EVOLUTION_STATUTS.forEach(([cl, lib, poids]) => {
            const p = k.map(o => 100 * o[cl] / somme(o));
            ligne(`${lib} (poids ${evolutionFmt(poids, 2)})`, p[0], p[1], 1, poids * (p[1] - p[0]) / 100, 4, '%');
        });
    }
    return { cle, intro, note, colonne, lignes, total: { v0: ind[0], v1: ind[1], dec: EVOLUTION_DECIMALES[cle] ?? (cle === 'Opp2' || cle === 'Vec2' || cle === 'Vec3' ? 3 : 2) } };
}

// ---------- Affichage ----------

const evolutionPartQpv = v => v > 0 && v < 1 ? -100 * Math.log(v) : 0;   // Cho1 = exp(− part) : part de la population en quartier prioritaire, en %
const evolutionFmt = (x, d = 2) => x.toLocaleString('fr-FR', { minimumFractionDigits: d, maximumFractionDigits: d });

function evolutionCouleurAnnee(valeur) {
    return colorsJenks[evolutionClasse(valeur, evolutionDonnees.seuils_jenks[evolutionVariable])];
}
function evolutionCouleurVariation(v) {
    const seuils = evolutionDonnees.seuils_jenks_variation[evolutionVariable];
    return evolutionCouleursVariation(seuils)[evolutionClasse(v, seuils)];
}

function evolutionStyle(type, nom) {
    const d = evolutionDonnees;
    const [a0, a1] = d.annees;
    const fill = type === 'variation'
        ? evolutionCouleurVariation(evolutionVariation(d, nom, evolutionVariable))
        : evolutionCouleurAnnee(evolutionValeur(d, nom, type === 'a0' ? a0 : a1, evolutionVariable));
    const grise = evolutionGriser && evolutionHabitants(d, nom) < EVOLUTION_SEUIL_FIABLE;       // commune trop petite : évolution peu fiable
    return { fillColor: grise ? '#d9d9d9' : fill, color: nom === evolutionSelection ? (typeof COULEUR_SELECTION !== 'undefined' ? COULEUR_SELECTION : '#ffcc00') : '#333', weight: nom === evolutionSelection ? 3.5 : 0.7, fillOpacity: grise ? 0.55 : 0.85 };
}

function evolutionInfobulle(type, nom) {
    const d = evolutionDonnees;
    const [a0, a1] = d.annees;
    const v0 = evolutionValeur(d, nom, a0, evolutionVariable), v1 = evolutionValeur(d, nom, a1, evolutionVariable);
    const hab = evolutionHabitants(d, nom);
    const base = `<strong>${echapperHtml(nom)}</strong> · ${evolutionFmt(hab, 0)} hab.${hab < EVOLUTION_SEUIL_FIABLE ? ' <em>(évolution peu fiable)</em>' : ''}<br>${a0} : ${evolutionFmt(v0)} · ${a1} : ${evolutionFmt(v1)}`;
    return type === 'variation' ? `${base}<br>Évolution : ${v1 - v0 >= 0 ? '+' : ''}${evolutionFmt(v1 - v0)}` : base;
}

function evolutionLegendes() {
    const d = evolutionDonnees;
    const s = d.seuils_jenks[evolutionVariable];
    const lib = [`≤ ${evolutionFmt(s[0])}`, ...s.slice(1).map((x, i) => `${evolutionFmt(s[i])} – ${evolutionFmt(x)}`), `> ${evolutionFmt(s[s.length - 1])}`];
    const pastille = c => `<span class="evolution-pastille" style="background:${c}"></span>`;
    // légendes posées sur les cartes : les deux années partagent les mêmes classes
    const niveaux = `<strong>${EVOLUTION_VARIABLES[evolutionVariable]} (0-10)</strong><em>mêmes classes en ${d.annees[0]} et ${d.annees[1]}</em>` +
        lib.map((l, i) => `<span class="evolution-classe">${pastille(colorsJenks[i])}${l}</span>`).join('');
    for (const id of ['evolution-legende-a0', 'evolution-legende-annees']) { const el = document.getElementById(id); if (el) el.innerHTML = niveaux; }
    const sv = d.seuils_jenks_variation[evolutionVariable];
    const signe = x => (x > 0 ? '+' : x < 0 ? '−' : '') + evolutionFmt(Math.abs(x));
    const zero = evolutionClasse(0, sv);
    const libVar = [`≤ ${signe(sv[0])}`, ...sv.slice(1).map((x, i) => `${signe(sv[i])} – ${signe(x)}`), `> ${signe(sv[sv.length - 1])}`];
    const couleursVar = evolutionCouleursVariation(sv);
    document.getElementById('evolution-legende-variation').innerHTML =
        `<strong>Évolution ${d.annees[0]} → ${d.annees[1]}</strong><em>points sur 10, classes de Jenks${d.unite === 'epci' ? ' des variations des EPCI' : ''}</em>` +
        libVar.map((l, i) => `<span class="evolution-classe">${pastille(couleursVar[i])}${l}${i === zero ? ' (contient 0)' : ''}</span>`).join('');
}

// ---------- Provenance des données de chaque carte (bouton ⓘ du titre) ----------
// Source et année de chaque indicateur aux deux dates (détail : rapport « Sources 2016 et 2021, indicateur par indicateur »)
const EVOLUTION_SOURCES = {
    Opp1: ['Éducation', 'INSEE, recensement 2016, diplômes (4 niveaux)', 'INSEE, recensement 2021, diplômes (4 niveaux)'],
    Opp2: ['Diversité CSP', 'INSEE, recensement 2016, catégories socioprofessionnelles', 'INSEE, recensement 2021, catégories socioprofessionnelles'],
    Opp3: ['Mobilité', 'INSEE, recensement 2016 (ménages avec voiture) ; accès au train ou au car : arrêts de 2026 (aucune donnée datée de 2016) ; réseau de bus : 3 communes', 'INSEE, recensement 2021 (ménages avec voiture) ; accès au train ou au car : arrêts de 2026 (aucune donnée datée de 2021) ; réseau de bus : 3 communes'],
    Opp4: ['Accès aux TIC', 'ARCEP, couvertures 4G théoriques de mars 2017 × grille de population Filosofi 2019 ; Observatoire France Très Haut Débit, T4 2016 (débit ≥ 30 Mbit/s, fibre)', 'ARCEP, couvertures 4G théoriques de décembre 2021 × grille Filosofi 2021 ; ARCEP « Ma connexion internet », T4 2021 (débit, fibre)'],
    Cho1: ['Non-discrimination', 'INSEE, population des quartiers prioritaires (géographie 2015), recensement 2013, rapportée à la population municipale 2013 (séries historiques de population)', 'INSEE, population municipale au 1er janvier 2018 des quartiers prioritaires (géographie 2015), rapportée à la population municipale 2018 (séries historiques de population)'],
    Cho2: ['Influence politique', 'INSEE, recensement 2016, population par âge et nationalité', 'INSEE, recensement 2021, population par âge et nationalité'],
    Vec1: ['Revenu', 'DGFiP, IRCOM, revenus 2016 (revenu fiscal moyen par foyer)', 'DGFiP, IRCOM, revenus 2021 (revenu fiscal moyen par foyer)'],
    Vec2: ['Logement', 'INSEE, recensement 2016, logement (personnes par pièce, maisons)', 'INSEE, recensement 2021, logement (personnes par pièce, maisons)'],
    Vec3: ['Emploi stable', 'INSEE, recensement 2016, emploi (CDI, autres contrats, chômeurs)', 'INSEE, recensement 2021, emploi (CDI, autres contrats, chômeurs)'],
    Vec4: ['Services', 'INSEE, base permanente des équipements 2016 ; temps de trajet OSRM sur OpenStreetMap (2025)', 'INSEE, base permanente des équipements 2021 ; temps de trajet OSRM sur OpenStreetMap (2025)'],
};

function evolutionSourcesHtml(type) {
    const d = evolutionDonnees;
    const [a0, a1] = d.annees;
    const cles = evolutionVariable === 'OppChoVec' ? d.indicateurs : d.dimensions[evolutionVariable];
    const col = type === 'a0' ? 1 : 2;
    const ligne = k => type === 'variation'
        ? `<tr><td><strong>${k}</strong> ${EVOLUTION_SOURCES[k][0]}</td><td>${EVOLUTION_SOURCES[k][1]}</td><td>${EVOLUTION_SOURCES[k][2]}</td></tr>`
        : `<tr><td><strong>${k}</strong> ${EVOLUTION_SOURCES[k][0]}</td><td>${EVOLUTION_SOURCES[k][col]}</td></tr>`;
    const entete = type === 'variation' ? `<tr><th>Indicateur</th><th>${a0}</th><th>${a1}</th></tr>` : `<tr><th>Indicateur</th><th>Source et année</th></tr>`;
    const titre = type === 'variation'
        ? `Évolution ${a0} → ${a1} · ${EVOLUTION_VARIABLES[evolutionVariable]} : différence entre les scores des deux cartes`
        : `${EVOLUTION_VARIABLES[evolutionVariable]} en ${type === 'a0' ? a0 : a1}`;
    const epci = evolutionEstEpci() ? '<p class="evolution-petit">À l\'échelle des EPCI, les valeurs des communes sont agrégées (moyenne pondérée par les habitants ou moyenne simple).</p>' : '';
    return `<strong>${titre}</strong>` +
        `<p class="evolution-petit">Mêmes définitions aux deux dates (indicateurs recalculés pour être comparables), sur des sources de chaque année.</p>` +
        `<table class="evolution-table-source">${entete}${cles.map(ligne).join('')}</table>${epci}`;
}

// ---------- Infobulles ⓘ à chaque ligne des tableaux : d'où vient la donnée de la ligne ----------
const EVOLUTION_SOURCES_COURT = {
    Opp1: 'INSEE, recensement (2016 → 2021)', Opp2: 'INSEE, recensement (2016 → 2021)', Opp3: 'INSEE, recensement (2016 → 2021) ; arrêts de car et gares de 2026 et 3 réseaux de bus, les mêmes aux deux dates',
    Opp4: 'ARCEP et Observatoire THD (2016-2017) → ARCEP (2021)', Cho1: 'INSEE, quartiers prioritaires (2013 → 2018)', Cho2: 'INSEE, recensement (2016 → 2021)',
    Vec1: 'DGFiP, IRCOM (revenus 2016 → 2021)', Vec2: 'INSEE, recensement (2016 → 2021)', Vec3: 'INSEE, recensement (2016 → 2021)', Vec4: 'INSEE, BPE (2016 → 2021) et OSRM',
};

function evolutionBadge(texte) {
    const t = echapperHtml(texte);
    return `<span class="evolution-src" tabindex="0" role="note" aria-label="${t}" data-src="${t}">?</span>`;
}

// Source d'un indicateur aux deux dates
function evolutionBadgeIndicateur(cle) {
    const [a0, a1] = evolutionDonnees.annees, s = EVOLUTION_SOURCES[cle];
    return evolutionBadge(`${cle} · ${s[0]}\n${a0} : ${s[1]}\n${a1} : ${s[2]}`);
}

// Sources des indicateurs d'une dimension (ou des 10 pour l'indice)
function evolutionBadgeVariable(variable) {
    const d = evolutionDonnees;
    const cles = variable === 'OppChoVec' ? d.indicateurs : d.dimensions[variable];
    return evolutionBadge(`${EVOLUTION_VARIABLES[variable]} : calculé à partir des données suivantes\n` + cles.map(k => `${k} ${EVOLUTION_SOURCES[k][0]} : ${EVOLUTION_SOURCES_COURT[k]}`).join('\n'));
}

function evolutionBadgeCalcule(texte) {
    return evolutionBadge(texte || 'Valeur calculée à partir des lignes du tableau : ce n\'est pas une donnée source.');
}

// Source d'une composante d'un indicateur (ligne du détail), selon son libellé ; à défaut, la source de l'indicateur
function evolutionBadgeLigne(cle, libelle) {
    const [a0, a1] = evolutionDonnees.annees;
    const rp = (a, base) => `INSEE, recensement ${a}, ${base}`;
    const deux = (t0, t1) => evolutionBadge(`${libelle.trim()}\n${a0} : ${t0}\n${a1} : ${t1}`);
    const l = libelle;
    if (cle === 'Opp1') return deux(rp(a0, 'base communale Diplômes-formation'), rp(a1, 'base communale Diplômes-formation'));
    if (cle === 'Opp2') return deux(rp(a0, 'base communale Évolution et structure de la population (catégories socioprofessionnelles)'), rp(a1, 'base communale Évolution et structure de la population (catégories socioprofessionnelles)'));
    if (cle === 'Opp3') {
        if (/bus/i.test(l)) return evolutionBadge(`${l}\nRéseaux urbains d'Ajaccio, de Bastia et de Porto-Vecchio, la même liste aux deux dates (A Balanina, à L'Île-Rousse, roule depuis mai 2022)`);
        if (/voiture/i.test(l)) return deux(rp(a0, 'base communale Logement'), rp(a1, 'base communale Logement'));
        return evolutionBadge(`${l}\nArrêts des cars interurbains (export « Arrêts de transport en France » du 13 janvier 2026) et gares des chemins de fer de la Corse (fichier du 3 mars 2026), les mêmes aux deux dates : aucune donnée d'arrêts datée de ${a0} ou ${a1}`);
    }
    if (cle === 'Opp4') {
        if (/4G/.test(l)) return deux('ARCEP, couvertures 4G théoriques de mars 2017 (4 opérateurs) × grille de population Filosofi 2019', 'ARCEP, couvertures 4G théoriques de décembre 2021 (4 opérateurs) × grille de population Filosofi 2021');
        if (/fibre/i.test(l)) return deux('Observatoire France Très Haut Débit, T4 2016 (locaux éligibles FttH)', 'ARCEP, « Ma connexion internet », T4 2021 (locaux éligibles FttH)');
        return deux('Observatoire France Très Haut Débit, T4 2016 (locaux éligibles à 30 Mbit/s ou plus)', 'ARCEP, « Ma connexion internet », T4 2021 (offres filaires, 30 Mbit/s ou plus)');
    }
    if (cle === 'Cho1') return deux('INSEE, population des quartiers prioritaires (géographie 2015), recensement 2013, rapportée à la population municipale 2013 (séries historiques de population)', 'INSEE, population municipale au 1er janvier 2018 des quartiers prioritaires (géographie 2015), rapportée à la population municipale 2018 (séries historiques de population)');
    if (cle === 'Cho2') {
        if (/^Population/.test(l.trim())) return deux(rp(a0, 'table POP1B (population par âge)'), rp(a1, 'table POP1B (population par âge)'));
        return deux(rp(a0, 'tables POP1B (population par âge) et NAT1 (nationalité)'), rp(a1, 'tables POP1B (population par âge) et NAT1 (nationalité)'));
    }
    if (cle === 'Vec1') return deux(`DGFiP, IRCOM, revenus ${a0} (communes sous secret statistique : moyenne du département)`, `DGFiP, IRCOM, revenus ${a1} (communes sous secret statistique : moyenne du département)`);
    if (cle === 'Vec2') return deux(rp(a0, 'base communale Logement'), rp(a1, 'base communale Logement'));
    if (cle === 'Vec3') {
        if (/Chômeurs/.test(l)) return deux(rp(a0, 'base communale Emploi - population active'), rp(a1, 'base communale Emploi - population active'));
        return deux(rp(a0, 'base communale Caractéristiques de l\'emploi'), rp(a1, 'base communale Caractéristiques de l\'emploi'));
    }
    return evolutionBadgeIndicateur(cle);
}

// Info-bulle flottante unique (non découpée par les zones défilantes), affichée au survol ou au focus d'un ⓘ
function evolutionMontrerInfoSource(cible) {
    let tip = document.getElementById('evolution-src-tip');
    if (!tip) {
        tip = document.createElement('div');
        tip.id = 'evolution-src-tip';
        tip.className = 'evolution-src-tip';
        tip.hidden = true;
        document.body.appendChild(tip);
    }
    if (!cible) { tip.hidden = true; return; }
    tip.textContent = cible.dataset.src;
    tip.hidden = false;
    const r = cible.getBoundingClientRect(), t = tip.getBoundingClientRect();
    tip.style.left = Math.max(8, Math.min(window.innerWidth - t.width - 8, r.left + r.width / 2 - t.width / 2)) + 'px';
    tip.style.top = (r.top - t.height - 6 >= 8 ? r.top - t.height - 6 : r.bottom + 6) + 'px';
}

function evolutionBasculerSource(type, ouvrir) {
    for (const t of ['a0', 'a1', 'variation']) {
        const pop = document.getElementById('evolution-source-' + t);
        const bouton = document.querySelector(`.evolution-bouton-source[data-carte="${t}"]`);
        if (!pop || !bouton) continue;
        const afficher = t === type && (ouvrir === undefined ? pop.hidden : ouvrir);
        if (afficher) pop.innerHTML = evolutionSourcesHtml(t);
        pop.hidden = !afficher;
        bouton.setAttribute('aria-expanded', String(afficher));
    }
}

function evolutionResumeHtml() {
    const d = evolutionDonnees;
    const epci = evolutionEstEpci();
    const r = evolutionResume(d, evolutionVariable, epci ? 0 : EVOLUTION_SEUIL_FIABLE);
    const [a0, a1] = d.annees;
    const ligne = e => `${echapperHtml(e.commune)} (${e.variation >= 0 ? '+' : ''}${evolutionFmt(e.variation)})`;
    document.getElementById('evolution-resume').innerHTML =
        `<div><strong>${EVOLUTION_VARIABLES[evolutionVariable]}</strong> : moyenne ${a0} <strong>${evolutionFmt(r.moyenne0)}</strong> → ${a1} <strong>${evolutionFmt(r.moyenne1)}</strong> ` +
        `(${r.variationMoyenne >= 0 ? '+' : ''}${evolutionFmt(r.variationMoyenne)}).</div>` +
        `<div>${r.progressions} ${epci ? 'EPCI' : 'communes'} en progression, ${r.stables} stables, ${r.reculs} en recul (seuil ±0,5 point).</div>` +
        `<div class="evolution-petit">Plus fortes progressions : ${r.meilleures.map(ligne).join(' ; ')}<br>Plus forts reculs : ${r.pires.map(ligne).join(' ; ')}</div>` +
        (epci ? `<div class="evolution-petit">Échelle EPCI (${d.prorata ? 'pro rata de la population de chaque année' : 'moyenne simple, chaque commune compte pour 1'}) : indicateurs agrégés par EPCI puis mêmes bornes, mêmes p<sub>k</sub> et mêmes classes que les communes.</div>`
              : `<div class="evolution-petit">Classements limités aux communes d'au moins ${EVOLUTION_SEUIL_FIABLE} habitants : les ${r.nbExclues} communes plus petites ont des évolutions qui dépendent de quelques personnes (écart-type de la variation de l'indice 1,4 à 1,8 point, contre 0,6 au-delà de 1 000 habitants) et dominaient auparavant ces listes.</div>`);
}

// ---------- Fenêtre « Toute la Corse » : ce qui monte ou baisse, échelle de chaque variable, variables discriminantes et explicatives, courbes ----------

let evolutionGlobalPondere = true;       // moyennes pondérées par la population (décoché : chaque commune compte pour 1)

// Courbes en SVG : une ligne par variable (indice, Opp, Cho, Vec) = moyenne Corse ; en pointillé, la commune sélectionnée. L'axe des abscisses suit les années de la série, quel qu'en soit le nombre.
function evolutionCourbesSvg(courbes) {
    const W = 560, H = 210, G = 46, D = 124, T = 12, B = 30;
    const annees = courbes[0].corse.map(p => p.annee);
    const valeurs = courbes.flatMap(c => [...c.corse, ...(c.unite || [])].map(p => p.valeur));
    let lo = Math.max(0, Math.floor(Math.min(...valeurs) - 0.5)), hi = Math.min(10, Math.ceil(Math.max(...valeurs) + 0.5));
    if (hi - lo < 2) { hi = Math.min(10, lo + 2); lo = Math.max(0, hi - 2); }
    const x = a => (annees.length > 1 ? G + (a - annees[0]) / (annees[annees.length - 1] - annees[0]) * (W - G - D) : G);
    const y = v => T + (hi - v) / (hi - lo) * (H - T - B);
    const pas = hi - lo > 6 ? 2 : 1;
    let svg = '';
    for (let v = lo; v <= hi; v += pas) svg += `<line x1="${G}" x2="${W - D}" y1="${y(v)}" y2="${y(v)}" stroke="#e3e3e3"/><text x="${G - 6}" y="${y(v) + 4}" text-anchor="end" font-size="11" fill="#555">${v}</text>`;
    for (const a of annees) svg += `<line x1="${x(a)}" x2="${x(a)}" y1="${T}" y2="${H - B}" stroke="#f0f0f0"/><text x="${x(a)}" y="${H - B + 16}" text-anchor="middle" font-size="11.5" fill="#333">${a}</text>`;
    const trace = (pts, couleur, pointille) => {
        const d = pts.map((p, i) => `${i ? 'L' : 'M'}${x(p.annee).toFixed(1)} ${y(p.valeur).toFixed(1)}`).join(' ');
        return `<path d="${d}" fill="none" stroke="${couleur}" stroke-width="${pointille ? 1.6 : 2.4}"${pointille ? ' stroke-dasharray="5 4"' : ''}/>` +
            pts.map(p => `<circle cx="${x(p.annee).toFixed(1)}" cy="${y(p.valeur).toFixed(1)}" r="${pointille ? 2.6 : 3.4}" fill="${pointille ? '#fff' : couleur}" stroke="${couleur}" stroke-width="1.4"/>`).join('');
    };
    for (const c of courbes) { if (c.unite) svg += trace(c.unite, c.couleur, true); svg += trace(c.corse, c.couleur, false); }
    // étiquettes à droite de la dernière année, écartées d'au moins 13 px pour rester lisibles quand les moyennes sont proches
    const fin = courbes.map(c => ({ c, y: y(c.corse[c.corse.length - 1].valeur) })).sort((p, q) => p.y - q.y);
    for (let i = 1; i < fin.length; i++) if (fin[i].y - fin[i - 1].y < 13) fin[i].y = fin[i - 1].y + 13;
    for (const e of fin) svg += `<text x="${W - D + 8}" y="${e.y + 4}" font-size="12" font-weight="600" fill="${e.c.couleur}">${e.c.libelle} ${evolutionFmt(e.c.corse[e.c.corse.length - 1].valeur, 1)}</text>`;
    const decrit = courbes.map(c => `${c.libelle} : ${c.corse.map(p => `${p.annee} ${evolutionFmt(p.valeur, 1)}`).join(', ')}`).join(' ; ');
    return `<svg class="evolution-courbes" viewBox="0 0 ${W} ${H}" role="img" aria-label="Moyennes de l'indice et des dimensions, ${echapperHtml(decrit)}"><title>Moyennes en Corse (score 0-10) : ${echapperHtml(decrit)}</title>${svg}</svg>`;
}

function evolutionGlobalHtml() {
    const d = evolutionDonneesCommunes();
    if (!d) return 'Données de la série temporelle indisponibles.';
    const v = evolutionVueGlobale(d, evolutionGlobalPondere);
    const [a0, a1] = v.annees;
    const f = evolutionFmt;
    const sg = (x, dec) => (Number.isFinite(x) ? evolutionSigne(x, dec) : '—');
    const lien = r => (Number.isFinite(r) ? f(r, 2) : '—');
    const effectifs = r => `<span class="evolution-hausse">▲ ${r.hausses}</span> · = ${r.stables} · <span class="evolution-baisse">▼ ${r.baisses}</span>`;
    const ligneScore = (r, libelle, gras) => `<tr class="${gras ? 'evolution-global-dim' : ''}"><td>${libelle}</td><td>0 – 10</td><td>${f(r.moyenne0)}</td><td>${f(r.moyenne1)}</td>` +
        `<td>${evolutionFleche(r.variation, 2)} ${sg(r.variation, 2)}</td><td>${effectifs(r)}</td><td>—</td><td>${f(r.dispersion * 10, 1)}</td><td>${r.cle === 'OppChoVec' ? '—' : lien(r.lien)}</td></tr>`;
    const ligneIndicateur = r => {
        const [dec, unite] = EVOLUTION_FORMAT_INDICATEURS[r.cle];
        const uniteVar = unite === ' %' ? ' pt' : unite;
        return `<tr><td class="evolution-global-indic" title="${echapperHtml(EVOLUTION_NOMS_INDICATEURS[r.cle])}">${echapperHtml(EVOLUTION_NOMS_COURTS[r.cle])}</td><td>${f(r.echelle[0], dec)} – ${f(r.echelle[1], dec)}${unite}</td>` +
            `<td>${f(r.moyenne0, dec)}${unite}</td><td>${f(r.moyenne1, dec)}${unite}</td>` +
            `<td>${evolutionFleche(r.variation, dec)} ${sg(r.variation, dec)}${uniteVar}${Number.isFinite(r.variationRelative) ? ` <span class="evolution-petit">(${sg(r.variationRelative, 1)} %)</span>` : ''}</td>` +
            `<td>${effectifs(r)}</td><td>${sg(r.contribution, 3)}</td><td>${f(r.dispersion, 1)}</td><td>${lien(r.lien)}</td></tr>`;
    };
    let lignes = ligneScore(v.indice, '<strong>Indice OppChoVec</strong>', true);
    for (const dim of v.dimensions) {
        lignes += ligneScore(dim, `<strong>${echapperHtml(EVOLUTION_VARIABLES[dim.cle])}</strong>`, true) + v.indicateurs.filter(r => r.dimension === dim.cle).map(ligneIndicateur).join('');
    }
    const courbes = evolutionCourbes(d, evolutionSelection, evolutionGlobalPondere);
    const unite = courbes[0].nomUnite;
    const moyennes = evolutionGlobalPondere ? 'pondérées par la population de chaque année' : 'simples (chaque commune compte pour 1)';
    return `<div class="evolution-global-entete"><strong>Toute la Corse · ${a0} → ${a1}</strong>` +
        `<label class="evolution-option"><input type="checkbox" id="evolution-global-pondere"${evolutionGlobalPondere ? ' checked' : ''}> Moyennes pondérées par la population</label></div>` +
        `<div class="evolution-petit">${v.n} communes ; moyennes ${moyennes}. Cette vue porte toujours sur les communes, même quand la case « EPCI » est cochée.</div>` +
        `<table class="evolution-table-global"><thead><tr><th>Variable</th><th title="Bornes min-max, sur les deux années, qui ramènent l'indicateur de 0 à 100 dans l'indice">Échelle</th><th>${a0}</th><th>${a1}</th><th>Variation</th>` +
        `<th title="Communes dont l'indicateur monte (▲), reste stable (=, moins de 0,5 point de son échelle) ou baisse (▼)">Communes</th>` +
        `<th title="Contribution : points du score de sa dimension (0-10) apportés par la variation moyenne de l'indicateur ; la somme sur une dimension est la variation de cette dimension">Contrib.</th>` +
        `<th title="Écart-type, entre communes, des valeurs de ${a1} ramenées de 0 à 100 sur l'échelle de la variable : plus il est grand, plus la variable distingue les communes">Dispersion</th>` +
        `<th title="Lien avec l'indice : corrélation, entre communes, entre la variation de la variable et celle de l'indice (1 : les communes où elle monte le plus sont celles où l'indice monte le plus)">Lien indice</th></tr></thead><tbody>${lignes}</tbody></table>` +
        `<h4 class="evolution-global-titre">Courbes (score 0-10)</h4>${evolutionCourbesSvg(courbes)}` +
        `<div class="evolution-petit">Trait plein : moyenne de la Corse${unite ? ` ; pointillé : ${echapperHtml(unite)}` : ' ; cliquez sur une commune pour afficher aussi la sienne en pointillé'}. ` +
        `La série compte ${d.annees.length} dates (${d.annees.join(', ')}) : les courbes s'allongent d'elles-mêmes quand des années sont ajoutées.</div>` +
        `<div class="evolution-petit"><strong>Échelle</strong> : bornes min-max utilisées pour ramener chaque indicateur de 0 à 100. <strong>Contribution</strong> : points du score de la dimension (0-10) apportés par la variation moyenne de l'indicateur. ` +
        `<strong>Dispersion</strong> (variable <em>discriminante</em>) : écart-type entre communes des valeurs de ${a1}, en % de l'échelle (scores : en % de 0-10). ` +
        `<strong>Lien avec l'indice</strong> (variable <em>explicative</em> de l'évolution) : corrélation, entre communes, avec la variation de l'indice. Une corrélation n'est pas une causalité, et la variation des très petites communes est bruitée.</div>`;
}

function evolutionGlobalRedessiner() {
    const panneau = document.getElementById('evolution-global');
    if (!panneau || panneau.hidden) return;
    panneau.innerHTML = evolutionGlobalHtml();
}

function evolutionBasculerGlobal(ouvrir) {
    const panneau = document.getElementById('evolution-global'), bouton = document.getElementById('evolution-bouton-global');
    if (!panneau || !bouton) return;
    const afficher = ouvrir === undefined ? panneau.hidden : ouvrir;
    if (afficher) { evolutionBasculerResume(false); panneau.innerHTML = evolutionGlobalHtml(); }
    panneau.hidden = !afficher;
    bouton.setAttribute('aria-expanded', String(afficher));
    bouton.textContent = afficher ? 'Toute la Corse ▴' : 'Toute la Corse ▾';
}

const evolutionDetailsOuverts = new Set();     // scores dont le détail est déplié (conservé quand on change de commune)

const EVOLUTION_DECIMALES = { Opp3: 3, Vec1: 0 };            // Opp3 = (v + g + h) / 3, entre 0 et 1 depuis novembre 2026
const evolutionSigne = (x, dec) => { const r = Number(x.toFixed(dec)); return (r > 0 ? '+' : '') + evolutionFmt(r === 0 ? 0 : x, dec); };   // jamais de « −0,00 »       // « + » seulement si l'écart arrondi est positif
function evolutionFleche(x, dec) {
    const r = Number(x.toFixed(dec));
    return r > 0 ? '<span class="evolution-hausse" title="en hausse">▲</span>' : r < 0 ? '<span class="evolution-baisse" title="en baisse">▼</span>' : '<span class="evolution-egal" title="inchangé">＝</span>';
}

// Détail d'un score : comment il est calculé et ce qui a fait monter ou baisser (contributions de chaque dimension ou indicateur)
function evolutionDetailHtml(variable, nom) {
    const d = evolutionDonnees;
    const [a0, a1] = d.annees;
    const det = evolutionDetails(d, nom);
    const f3 = x => evolutionFmt(x, 3);
    const b1 = evolutionFmt(EVOLUTION_BETA, 1), al1 = evolutionFmt(EVOLUTION_ALPHA, 1);
    if (variable === 'OppChoVec') {
        const i = det.indice;
        const lignes = det.dimensions.map(x => {
            const dd = x.d1 - x.d0;
            const part = Math.abs(i.somme1 - i.somme0) > 1e-9 ? `${evolutionSigne(100 * x.contributionSomme / (i.somme1 - i.somme0), 0)} %` : '—';
            return `<tr><td>${evolutionFleche(dd, 3)} ${EVOLUTION_VARIABLES[x.nom]} ${evolutionBadgeVariable(x.nom)}</td><td>${evolutionFmt(x.poids, 3)}</td><td>${f3(x.d0)}</td><td>${f3(x.d1)}</td><td>${evolutionSigne(dd, 3)}</td><td><strong>${evolutionSigne(x.contributionSomme, 3)}</strong></td><td>${part}</td></tr>`;
        }).join('');
        return `<div class="evolution-petit">Indice brut = ⅓ × (Σ p<sub>k</sub> × d<sub>k</sub><sup>${b1}</sup>)<sup>${al1}/${b1}</sup>, où d<sub>k</sub> est la dimension (0-1) et p<sub>k</sub> son poids (Betti et al., 2008) ; puis ramené à 0-10 (min-max sur les deux années).</div>` +
            `<table class="evolution-table evolution-table-detail"><tr><th>Dimension</th><th>p<sub>k</sub></th><th>d<sub>k</sub> ${a0}</th><th>d<sub>k</sub> ${a1}</th><th>Écart</th><th>Contribution à ΔS</th><th>Part</th></tr>${lignes}` +
            `<tr class="evolution-total"><td>Somme S = Σ p<sub>k</sub> d<sub>k</sub><sup>${b1}</sup> ${evolutionBadgeCalcule()}</td><td></td><td>${f3(i.somme0)}</td><td>${f3(i.somme1)}</td><td></td><td><strong>${evolutionSigne(i.somme1 - i.somme0, 3)}</strong></td><td></td></tr>` +
            `<tr class="evolution-total"><td>Indice brut = ⅓ S<sup>${evolutionFmt(EVOLUTION_ALPHA / EVOLUTION_BETA, 2)}</sup> ${evolutionBadgeCalcule()}</td><td></td><td>${f3(i.brut0)}</td><td>${f3(i.brut1)}</td><td>${evolutionSigne(i.brut1 - i.brut0, 3)}</td><td></td><td></td></tr>` +
            `<tr class="evolution-total"><td>Score 0-10 ${evolutionBadgeCalcule('Indice brut ramené sur 0-10 (min-max sur les deux années) : valeur calculée, pas une donnée source.')}</td><td></td><td>${evolutionFmt(i.score0)}</td><td>${evolutionFmt(i.score1)}</td><td><strong>${evolutionSigne(i.score1 - i.score0, 2)}</strong></td><td></td><td></td></tr></table>` +
            `<div class="evolution-petit">▲ dimension en hausse, ▼ en baisse. La part indique la contribution de chaque dimension à la variation de S ; l'indice n'étant pas une somme (exposants), les contributions ne s'additionnent pas exactement en points sur 10.</div>`;
    }
    const x = det.dimensions.find(z => z.nom === variable);
    const lignes = x.indicateurs.map(ind => {
        const dec = EVOLUTION_DECIMALES[ind.cle] ?? 2;
        return `<tr><td>${evolutionFleche(ind.contributionPoints, 2)} ${EVOLUTION_NOMS_INDICATEURS[ind.cle]} ${evolutionBadgeIndicateur(ind.cle)}</td><td>${evolutionFmt(ind.brut0, dec)}</td><td>${evolutionFmt(ind.brut1, dec)}</td><td>${f3(ind.norm0)}</td><td>${f3(ind.norm1)}</td><td><strong>${evolutionSigne(ind.contributionPoints, 2)}</strong></td></tr>`;
    }).join('');
    const n = x.indicateurs.length;
    return `<div class="evolution-petit">Dimension ${EVOLUTION_VARIABLES[variable]} = ${n > 1 ? `moyenne des ${n} indicateurs normalisés` : 'indicateur unique, normalisé'} (min-max entre 0 et 1 sur les deux années), puis ramenée à 0-10 (min-max sur les deux années). ` +
        `Contribution = écart du normalisé ÷ ${n}, en points sur 10 : leur somme est exactement l'évolution du score.</div>` +
        `<table class="evolution-table evolution-table-detail"><tr><th>Indicateur</th><th>Brut ${a0}</th><th>Brut ${a1}</th><th>Normalisé ${a0}</th><th>Normalisé ${a1}</th><th>Contribution (points)</th></tr>${lignes}` +
        `<tr class="evolution-total"><td>Score de la dimension (0-10) ${evolutionBadgeCalcule('Moyenne des indicateurs normalisés, ramenée sur 0-10 : valeur calculée, pas une donnée source.')}</td><td></td><td></td><td>${evolutionFmt(x.score0)}</td><td>${evolutionFmt(x.score1)}</td><td><strong>${evolutionSigne(x.score1 - x.score0, 2)}</strong></td></tr></table>` +
        (variable === 'Cho' ? `<div class="evolution-petit">Cho2 est un proxy du droit de vote : la part des Français de 18 ans et plus parmi les 16 ans et plus approche la part des personnes qui peuvent voter parmi celles en âge de travailler (elle ne tient compte ni de l'inscription sur les listes électorales ni du vote des ressortissants européens aux municipales).</div>` : '');
}

// Détail d'un indicateur brut : formule, valeur de chaque composante aux deux dates et contribution à l'écart
function evolutionIndicateurHtml(cle, nom) {
    const d = evolutionDonnees;
    const [a0, a1] = d.annees;
    const x = evolutionComposantes(d, nom, cle);
    const dim = Object.entries(d.dimensions).find(([, ks]) => ks.includes(cle))[0];
    const part = evolutionDetails(d, nom).dimensions.find(z => z.nom === dim).indicateurs.find(i => i.cle === cle).contributionPoints;
    const f = (v, dec) => evolutionFmt(v, dec);
    const lignes = x.lignes.map(l => `<tr><td>${l.contribution === null ? '' : evolutionFleche(l.contribution, l.decContribution) + ' '}${l.libelle} ${evolutionBadgeLigne(cle, l.libelle)}</td><td>${f(l.v0, l.dec)}</td><td>${f(l.v1, l.dec)}</td>` +
        `<td>${evolutionSigne(l.v1 - l.v0, l.dec)}</td><td>${l.contribution === null ? '' : `<strong>${evolutionSigne(l.contribution, l.decContribution)}</strong>`}</td></tr>`).join('');
    const t = x.total;
    const entete = x.lignes.length ? `<tr><th>Composante</th><th>${a0}</th><th>${a1}</th><th>Écart</th><th>Contribution</th></tr>` : '';
    return `<div class="evolution-petit">${x.intro}</div>` +
        `<table class="evolution-table evolution-table-detail">${entete}${lignes}` +
        `<tr class="evolution-total"><td>${EVOLUTION_NOMS_INDICATEURS[cle]} ${x.lignes.length ? evolutionBadgeCalcule('Indicateur calculé à partir des composantes ci-dessus : voir leurs sources.') : evolutionBadgeIndicateur(cle)}</td><td>${f(t.v0, t.dec)}</td><td>${f(t.v1, t.dec)}</td><td><strong>${evolutionSigne(t.v1 - t.v0, t.dec)}</strong></td><td>${x.lignes.length ? 'somme des contributions' : ''}</td></tr></table>` +
        (x.lignes.length ? `<div class="evolution-petit">${x.colonne === 'Valeur' ? '' : `Colonnes 2016 et 2021 : ${x.colonne.charAt(0).toLowerCase() + x.colonne.slice(1)}. `}▲ composante qui fait monter l'indicateur, ▼ qui le fait baisser.</div>` : '') +
        (x.note ? `<div class="evolution-petit">${x.note}</div>` : '') +
        `<div class="evolution-petit">Dans la dimension ${EVOLUTION_VARIABLES[dim]}, cet indicateur contribue pour <strong>${evolutionSigne(part, 2)} point</strong> (sur 10) à l'évolution du score.</div>`;
}

// Détail d'un indicateur brut d'un EPCI : moyenne des valeurs de ses communes aux deux dates (pondérée par les habitants de chaque année, ou simple)
function evolutionIndicateurEpciHtml(cle, nomEpci) {
    const d = evolutionDonnees;
    const [a0, a1] = d.annees;
    const base = evolutionDonneesCommunes();
    const epci = epciDonnees.epci.find(x => x.nom === nomEpci);
    const noms = Object.keys(epci.communes).filter(n => base.communes[n]);
    const prorata = d.prorata !== false;
    const dec = EVOLUTION_DECIMALES[cle] ?? 2;
    const f = (v, n = dec) => evolutionFmt(v, n);
    const an = a => String(a);
    const hab = Object.fromEntries([a0, a1].map(a => [a, Object.fromEntries(noms.map(n => [n, base.communes[n][an(a)].composantes.Cho2.population]))]));
    const total = Object.fromEntries([a0, a1].map(a => [a, noms.reduce((t, n) => t + (prorata ? hab[a][n] : 1), 0)]));
    const poids = (a, n) => (prorata ? hab[a][n] : 1) / total[a];
    const val = (a, n) => base.communes[n][an(a)].indicateurs[cle];
    const agg = a => noms.reduce((t, n) => t + poids(a, n) * val(a, n), 0);
    const pct = x => evolutionFmt(100 * x, 1) + ' %';
    const classement = [...noms].sort((x, y) => hab[a1][y] - hab[a1][x]);
    const lignes = classement.map(n => prorata
        ? `<tr><td>${echapperHtml(n)}</td><td>${f(hab[a0][n], 0)}</td><td>${pct(poids(a0, n))}</td><td>${f(val(a0, n))}</td><td>${f(hab[a1][n], 0)}</td><td>${pct(poids(a1, n))}</td><td>${f(val(a1, n))}</td><td>${evolutionSigne(val(a1, n) - val(a0, n), dec)}</td></tr>`
        : `<tr><td>${echapperHtml(n)}</td><td>${pct(poids(a0, n))}</td><td>${f(val(a0, n))}</td><td>${f(val(a1, n))}</td><td>${evolutionSigne(val(a1, n) - val(a0, n), dec)}</td></tr>`).join('');
    const entete = prorata
        ? `<tr><th>Commune</th><th>Habitants ${a0}</th><th>Poids ${a0}</th><th>${a0}</th><th>Habitants ${a1}</th><th>Poids ${a1}</th><th>${a1}</th><th>Écart</th></tr>`
        : `<tr><th>Commune</th><th>Poids</th><th>${a0}</th><th>${a1}</th><th>Écart</th></tr>`;
    const t0 = agg(a0), t1 = agg(a1);
    const vide = prorata ? '<td></td><td></td>' : '';
    const totale = prorata
        ? `<tr class="evolution-total"><td>${EVOLUTION_NOMS_INDICATEURS[cle]} de l'EPCI ${evolutionBadgeIndicateur(cle)}</td><td>${f(total[a0], 0)}</td><td></td><td>${f(t0)}</td><td>${f(total[a1], 0)}</td><td></td><td>${f(t1)}</td><td><strong>${evolutionSigne(t1 - t0, dec)}</strong></td></tr>`
        : `<tr class="evolution-total"><td>${EVOLUTION_NOMS_INDICATEURS[cle]} de l'EPCI ${evolutionBadgeIndicateur(cle)}</td><td></td><td>${f(t0)}</td><td>${f(t1)}</td><td><strong>${evolutionSigne(t1 - t0, dec)}</strong></td></tr>`;
    const intro = prorata
        ? `${cle} de l'EPCI = moyenne des valeurs de ses communes pondérée par leur nombre d'habitants de l'année : Σ (habitants × valeur) ÷ Σ habitants, calculée séparément en ${a0} et en ${a1}.`
        : `${cle} de l'EPCI = moyenne simple des valeurs de ses communes (chaque commune compte pour 1), calculée séparément en ${a0} et en ${a1}.`;
    const approx = ['Opp2', 'Opp3', 'Vec1', 'Cho1'].includes(cle) ? '<div class="evolution-petit">Moyenne de valeurs communales : approximation pour cet indicateur (indice de Theil, somme avec indicatrices, revenu moyen par foyer ou logarithme).</div>' : '';
    void vide;
    return `<div class="evolution-petit">${intro}</div>` +
        `<table class="evolution-table evolution-table-detail">${entete}${classement.length ? lignes : ''}${totale}</table>` +
        `<div class="evolution-petit">Le poids d'une commune est sa part des habitants de l'EPCI${prorata ? ' cette année-là' : ' (1 ÷ nombre de communes)'} ; chaque valeur de commune est celle de l'indicateur ${cle} à cette date.</div>` + approx;
}

// Communes membres d'un EPCI : habitants de la dernière année et évolution de leur indice (série communale)
function evolutionCommunesMembresHtml(nomEpci) {
    const e = epciDonnees.epci.find(x => x.nom === nomEpci), base = evolutionDonneesCommunes();
    if (!e) return '';
    const liste = Object.keys(e.communes).filter(n => base.communes[n]).map(n => ({ n, hab: evolutionHabitants(base, n), dv: evolutionVariation(base, n, 'OppChoVec') })).sort((a, b) => b.hab - a.hab)
        .map(x => `${echapperHtml(x.n)} (${evolutionFmt(x.hab, 0)} hab. ; ${x.dv >= 0 ? '+' : ''}${evolutionFmt(x.dv)})`).join(', ');
    return `<div class="evolution-petit"><strong>Communes</strong> (habitants ${base.annees[base.annees.length - 1]} ; évolution de l'indice) : ${liste}</div>`;
}

function evolutionFicheContenu(nom) {
    const d = evolutionDonnees;
    const [a0, a1] = d.annees;
    const c = d.communes[nom];
    const epci = evolutionEstEpci();
    const lignes = Object.keys(EVOLUTION_NOMS_INDICATEURS).map(k => {
        let x0 = c[String(a0)].indicateurs[k], x1 = c[String(a1)].indicateurs[k];
        let dec = EVOLUTION_DECIMALES[k] ?? 2, precision = '';
        if (k === 'Cho1') {        // en part des habitants en quartier prioritaire (Cho1 = exp(− part), exactement réversible), comme dans la fiche principale ; EPCI au pro rata : part de l'EPCI
            x0 = evolutionPartQpv(x0); x1 = evolutionPartQpv(x1); dec = 1; precision = ' (% des habitants en quartier prioritaire)';
        }
        const ouvert = evolutionDetailsOuverts.has(k);
        return `<tr class="evolution-ligne-score" data-variable="${k}" tabindex="0" role="button" aria-expanded="${ouvert}" title="Cliquer pour ${ouvert ? 'replier' : 'voir'} le détail du calcul"><td>${ouvert ? '▾' : '▸'} ${EVOLUTION_NOMS_INDICATEURS[k]}${precision} ${evolutionBadgeIndicateur(k)}</td><td>${evolutionFmt(x0, dec)}</td><td>${evolutionFmt(x1, dec)}</td><td><strong>${evolutionSigne(x1 - x0, dec)}</strong></td></tr>` +
            (ouvert ? `<tr class="evolution-detail"><td colspan="4">${epci ? evolutionIndicateurEpciHtml(k, nom) : evolutionIndicateurHtml(k, nom)}</td></tr>` : '');
    }).join('');
    const scores = Object.keys(EVOLUTION_VARIABLES).map(v => {
        const v0 = evolutionValeur(d, nom, a0, v), v1 = evolutionValeur(d, nom, a1, v);
        const ouvert = evolutionDetailsOuverts.has(v);
        return `<tr class="evolution-ligne-score" data-variable="${v}" tabindex="0" role="button" aria-expanded="${ouvert}" title="Cliquer pour ${ouvert ? 'replier' : 'voir'} le détail du calcul"><td>${ouvert ? '▾' : '▸'} ${EVOLUTION_VARIABLES[v]} ${evolutionBadgeVariable(v)}</td><td>${evolutionFmt(v0)}</td><td>${evolutionFmt(v1)}</td><td><strong>${evolutionSigne(v1 - v0, 2)}</strong></td></tr>` +
            (ouvert ? `<tr class="evolution-detail"><td colspan="4">${evolutionDetailHtml(v, nom)}</td></tr>` : '');
    }).join('');
    const estime = [a0, a1].filter(a => c[String(a)].vec1_departementale);
    const hab = evolutionHabitants(d, nom);
    const alerte = !epci && hab < EVOLUTION_SEUIL_FIABLE
        ? `<div class="evolution-alerte">⚠ Commune de ${evolutionFmt(hab, 0)} habitants : les évolutions sont très sensibles au hasard du recensement (quelques personnes de plus ou de moins suffisent). À lire avec prudence.</div>` : '';
    return `<h4>${echapperHtml(nom)}</h4>${alerte}` +
        `<table class="evolution-table"><tr><th>Scores (0-10)</th><th>${a0}</th><th>${a1}</th><th>Évolution</th></tr>${scores}` +
        `<tr><th>Indicateurs bruts</th><th>${a0}</th><th>${a1}</th><th>Évolution</th></tr>${lignes}</table>` +
        `<div class="evolution-petit">${epci ? 'Cliquez sur un score ou sur un indicateur pour voir le détail du calcul ; les indicateurs de l\'EPCI sont des moyennes de ceux des communes.' : 'Cliquez sur un score ou sur un indicateur pour voir le détail du calcul et ce qui l\'a fait monter ou baisser.'}</div>` +
        (epci ? evolutionCommunesMembresHtml(nom) : '') +
        (estime.length ? `<div class="evolution-petit">Revenu fiscal non communiqué par la DGFiP (secret statistique) pour ${estime.join(' et ')} : valeur du département.</div>` : '');
}

// Rappel en tête de la fiche : les testeurs comparaient ces valeurs à celles des autres onglets (millésime 2024)
const EVOLUTION_AVERTISSEMENT = '<p class="evolution-avertissement">Indice recalculé avec des sources disponibles en 2016 et en 2021 pour être comparable dans le temps : ses valeurs ne sont pas celles des autres onglets (2024).</p>';

function evolutionAfficherFiche() {
    document.getElementById('evolution-fiche').innerHTML = EVOLUTION_AVERTISSEMENT + evolutionFicheContenu(evolutionSelection);
    document.querySelector('.evolution-bas').classList.toggle('avec-detail', evolutionDetailsOuverts.size > 0);      // le panneau du bas grandit quand un détail est déplié
}

function evolutionFiche(nom) {
    evolutionSelection = nom;
    const liste = document.getElementById('evolution-commune');
    if (liste && liste.value !== nom) liste.value = nom;
    for (const type of ['a0', 'a1', 'variation']) {
        evolutionCouches[type].eachLayer(l => { l.setStyle(evolutionStyle(type, l._evolutionNom)); if (l._evolutionNom === nom) l.bringToFront(); });
    }
    evolutionAfficherFiche();
    evolutionGlobalRedessiner();             // les courbes de la fenêtre « Toute la Corse » montrent aussi la commune choisie
}

function evolutionBasculerDetail(variable) {
    if (!evolutionSelection) return;
    if (evolutionDetailsOuverts.has(variable)) evolutionDetailsOuverts.delete(variable); else evolutionDetailsOuverts.add(variable);
    evolutionAfficherFiche();
    const ligne = document.querySelector(`#evolution-fiche .evolution-ligne-score[data-variable="${variable}"]`);
    if (ligne) ligne.focus();
}

// Couches des trois cartes : communes ou EPCI selon l'échelle (geoUnites, epci.js)
// Liste « Commune » de l'en-tête : les communes (ou les EPCI) de la série, par ordre alphabétique
function evolutionRemplirListe() {
    const liste = document.getElementById('evolution-commune');
    if (!liste || !evolutionDonnees) return;
    const epci = evolutionEstEpci();
    const noms = Object.keys(evolutionDonnees.communes).sort((a, b) => a.localeCompare(b, 'fr'));
    liste.innerHTML = `<option value="">— choisir ${epci ? 'un EPCI' : 'une commune'} —</option>` +
        noms.map(n => `<option value="${echapperHtml(n)}">${echapperHtml(n)}</option>`).join('');
    liste.value = evolutionSelection && evolutionDonnees.communes[evolutionSelection] ? evolutionSelection : '';
    liste.previousSibling && (liste.parentElement.firstChild.textContent = epci ? 'EPCI : ' : 'Commune : ');
}

// Les trois cartes se centrent sur la commune (elles bougent ensemble ; si une carte est agrandie, chacune est recentrée)
const EVOLUTION_ZOOM_COMMUNE = 9;
function evolutionCentrer(nom) {
    for (const [type, carte] of Object.entries(evolutionCartes)) {
        if (!evolutionCouches[type]) continue;
        let couche = null;
        evolutionCouches[type].eachLayer(l => { if (l._evolutionNom === nom) couche = l; });
        if (couche) carte.setView(couche.getBounds().getCenter(), Math.max(EVOLUTION_ZOOM_COMMUNE, carte.getZoom()), { animate: false });
        if (!evolutionAgrandie) break;           // vues liées : les autres suivent la première
    }
}

// Choix d'une commune dans la liste de l'onglet : fiche, centrage, et même commune dans le reste de l'appli
function evolutionChoisir(nom) {
    if (!nom || !evolutionDonnees.communes[nom]) return;
    evolutionFiche(nom);
    evolutionCentrer(nom);
    const principale = document.getElementById('communeSelect');
    if (principale && principale.value !== nom && [...principale.options].some(o => o.value === nom)) {
        principale.value = nom;
        if (typeof afficherCommune === 'function') afficherCommune(nom);
    }
}

// À l'ouverture de l'onglet : la commune choisie dans le panneau de gauche est reprise (fiche + centrage)
function evolutionSuivreSelection() {
    const principale = document.getElementById('communeSelect');
    const nom = principale && principale.value;
    if (!nom || !evolutionDonnees || !evolutionDonnees.communes[nom] || nom === evolutionSelection) return;
    evolutionFiche(nom);
    evolutionCentrer(nom);
}

function evolutionConstruireCouches() {
    const geo = typeof geoUnites === 'function' ? geoUnites() : communeJson;
    for (const [type, carte] of Object.entries(evolutionCartes)) {
        if (evolutionCouches[type]) carte.removeLayer(evolutionCouches[type]);
        evolutionCouches[type] = L.geoJSON(geo, {
            style: f => evolutionStyle(type, f.properties.nom),
            onEachFeature: (f, layer) => {
                const nom = f.properties.nom;
                layer._evolutionNom = nom;
                layer.bindTooltip(evolutionInfobulle(type, nom));
                layer.on('click', () => evolutionFiche(nom));
            },
        }).addTo(carte);
    }
}

// Appelé par epci.js quand la case « EPCI » change : série, couches, titre et fiche suivent l'échelle
function evolutionAppliquerEchelle() {
    if (!evolutionInitialise) return;
    const epci = evolutionEstEpci();
    evolutionSelection = null;
    evolutionMajDonnees();
    evolutionConstruireCouches();
    evolutionRemplirListe();
    const [a0, a1] = evolutionDonnees.annees;
    document.querySelector('.evolution-titre-onglet').textContent = `Évolution ${a0} → ${a1}` + (epci ? ` · EPCI (${echelleEpci === 'epci-pop' ? 'population' : 'commune'})` : '');
    document.getElementById('evolution-griser').disabled = epci;           // les EPCI sont tous grands : pas de commune à griser
    evolutionRedessiner();
    document.getElementById('evolution-fiche').innerHTML = EVOLUTION_AVERTISSEMENT + `<span class="evolution-petit">Choisissez ${epci ? 'un EPCI' : 'une commune'} dans la liste ou cliquez sur la carte pour voir ses valeurs en ${a0} et ${a1}.</span>`;
    evolutionRecadrage = true;
    evolutionRecadrer();
    setTimeout(() => { evolutionRecadrer(); evolutionRecadrage = false; }, 600);
    evolutionGlobalRedessiner();
}

function evolutionRedessiner() {
    for (const type of ['a0', 'a1', 'variation']) {
        if (evolutionCouches[type]) evolutionCouches[type].eachLayer(l => {
            l.setStyle(evolutionStyle(type, l._evolutionNom));
            l.setTooltipContent(evolutionInfobulle(type, l._evolutionNom));
        });
    }
    evolutionLegendes();
    evolutionResumeHtml();
}

let evolutionEnCours = false;
let evolutionAgrandie = null;      // 'a0' | 'a1' | 'variation' quand une carte est agrandie, sinon null

// Loupe : la carte choisie prend la grande colonne, les deux autres sont rangées en petit à droite ; un second clic sur la loupe de la carte agrandie rétablit les trois cartes.
function evolutionAgrandir(type) {
    const conteneur = document.getElementById('evolution-cartes');
    evolutionAgrandie = evolutionAgrandie === type ? null : type;
    conteneur.classList.toggle('zoom', evolutionAgrandie !== null);
    conteneur.querySelectorAll('.evolution-carte').forEach(c => c.classList.toggle('agrandie', c.dataset.carte === evolutionAgrandie));
    conteneur.querySelectorAll('.evolution-loupe').forEach(b => {
        const ouverte = b.dataset.carte === evolutionAgrandie;
        b.textContent = ouverte ? '↩' : '🔍';
        b.title = ouverte ? 'Revenir aux trois cartes' : 'Agrandir cette carte';
    });
    evolutionRecadrage = true;                     // les observateurs de taille (voir l'initialisation) recadrent chaque carte dès que sa taille a changé
    evolutionRecadrer();
    setTimeout(() => { evolutionRecadrer(); evolutionRecadrage = false; }, 600);
}

// Chaque carte s'adapte à son conteneur ; pendant un changement de disposition, elle recadre la Corse entière
let evolutionRecadrage = false;
function evolutionRecadrer(type) {
    const types = type ? [type] : Object.keys(evolutionCartes);
    for (const t of types) {
        const c = evolutionCartes[t];
        if (!c) continue;
        c.stop();                                   // interrompt une animation de zoom en cours, qui écraserait le recadrage
        c.invalidateSize({ animate: false });
        if (!evolutionRecadrage) continue;
        if (evolutionAgrandie || t === 'a0') c.fitBounds(evolutionCouches[t].getBounds(), { padding: [8, 8], animate: false });   // vues liées : a0 suffit quand les trois cartes sont affichées
    }
}

function evolutionBasculerResume(ouvrir) {
    const panneau = document.getElementById('evolution-resume'), bouton = document.getElementById('evolution-bouton-resume');
    const afficher = ouvrir === undefined ? panneau.hidden : ouvrir;
    if (afficher) evolutionBasculerGlobal(false);          // une seule fenêtre ouverte à la fois
    panneau.hidden = !afficher;
    bouton.setAttribute('aria-expanded', String(afficher));
    bouton.textContent = afficher ? 'Résumé chiffré ▴' : 'Résumé chiffré ▾';
}

// serie_temporelle.json (1,6 Mo), téléchargé une seule fois pour l'onglet Évolution et « Ma commune en bref » ; un échec permet de réessayer
let evolutionSeriePromesse = null;
function evolutionChargerSerie() {
    evolutionSeriePromesse ??= fetch(BASE_PATH + 'serie_temporelle.json?v=20261203a').then(reponse => {
        if (!reponse.ok) throw new Error(`HTTP ${reponse.status}`);
        return reponse.json();
    }).catch(e => { evolutionSeriePromesse = null; throw e; });
    return evolutionSeriePromesse;
}

async function initialiserOngletEvolution() {
    if (evolutionEnCours) return;
    if (evolutionInitialise) {
        setTimeout(() => { Object.values(evolutionCartes).forEach(c => c.invalidateSize()); evolutionSuivreSelection(); }, 100);
        return;
    }
    if (typeof communeJson === 'undefined' || !communeJson || !communeJson.features) {          // géométries pas encore chargées : on réessaie
        setTimeout(() => { if (document.getElementById('evolutiontab').classList.contains('active')) initialiserOngletEvolution(); }, 400);
        return;
    }
    evolutionEnCours = true;
    try {
        evolutionDonneesParVariante.standard = await evolutionChargerSerie();
        evolutionMajDonnees();
    } catch (e) {
        console.warn('Évolution : serie_temporelle.json non chargé', e);
        document.getElementById('evolution-resume').textContent = 'Données de la série temporelle indisponibles.';
        evolutionEnCours = false;
        return;
    }
    evolutionInitialise = true;
    evolutionEnCours = false;
    const [a0, a1] = evolutionDonnees.annees;
    document.getElementById('evolution-titre-a0').textContent = a0;
    document.getElementById('evolution-titre-a1').textContent = a1;
    const ids = { a0: 'map-evolution-a0', a1: 'map-evolution-a1', variation: 'map-evolution-variation' };
    for (const [type, id] of Object.entries(ids)) {
        const carte = L.map(document.getElementById(id), { center: [42.0, 9.0], zoom: 7.4, zoomSnap: 0.1, zoomDelta: 0.1, attributionControl: false });
        carte.getContainer().style.backgroundColor = '#ffffff';
        evolutionCartes[type] = carte;
    }
    evolutionConstruireCouches();
    const fiche = document.getElementById('evolution-fiche');
    fiche.addEventListener('click', e => { if (e.target.closest('.evolution-src')) return; const l = e.target.closest('.evolution-ligne-score'); if (l) evolutionBasculerDetail(l.dataset.variable); });
    fiche.addEventListener('mouseover', e => { const b = e.target.closest('.evolution-src'); if (b) evolutionMontrerInfoSource(b); });
    fiche.addEventListener('mouseout', e => { if (e.target.closest('.evolution-src')) evolutionMontrerInfoSource(null); });
    fiche.addEventListener('focusin', e => { const b = e.target.closest('.evolution-src'); if (b) evolutionMontrerInfoSource(b); });
    fiche.addEventListener('focusout', e => { if (e.target.closest('.evolution-src')) evolutionMontrerInfoSource(null); });
    fiche.addEventListener('keydown', e => { if (e.target.closest('.evolution-src')) return; const l = e.target.closest('.evolution-ligne-score'); if (l && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); evolutionBasculerDetail(l.dataset.variable); } });
    if (typeof ResizeObserver !== 'undefined') {
        for (const [type, id] of Object.entries(ids)) new ResizeObserver(() => evolutionRecadrer(type)).observe(document.getElementById(id));
    }
    // les trois cartes bougent ensemble
    let enCours = false;
    for (const [type, carte] of Object.entries(evolutionCartes)) {
        carte.on('move', () => {
            if (enCours || evolutionAgrandie) return;       // vues indépendantes quand une carte est agrandie
            enCours = true;
            for (const [autre, c] of Object.entries(evolutionCartes)) if (autre !== type) c.setView(carte.getCenter(), carte.getZoom(), { animate: false });
            enCours = false;
        });
    }
    evolutionRemplirListe();
    document.getElementById('evolution-commune').addEventListener('change', function () { evolutionChoisir(this.value); });
    document.getElementById('evolution-griser').addEventListener('change', function () { evolutionGriser = this.checked; evolutionRedessiner(); });
    document.getElementById('evolution-variable').addEventListener('change', function () {
        evolutionVariable = this.value;
        evolutionRedessiner();
        if (evolutionSelection) evolutionFiche(evolutionSelection);
    });
    if (evolutionEstEpci()) evolutionAppliquerEchelle(); else evolutionRedessiner();
    setTimeout(() => {
        Object.values(evolutionCartes).forEach(c => c.invalidateSize());
        if (!evolutionAgrandie) evolutionCartes.a0.fitBounds(evolutionCouches.a0.getBounds(), { padding: [8, 8], animate: false });   // les autres cartes suivent (vues liées)
        evolutionSuivreSelection();
    }, 150);
}

// Ouverture de l'onglet : l'initialisation est déclenchée ici (et non dans script.js), après le changement d'onglet fait par script.js
if (typeof document !== 'undefined') {
    document.addEventListener('DOMContentLoaded', () => {
        const bouton = document.querySelector('.tab-button[data-tab="evolutiontab"]');
        if (bouton) bouton.addEventListener('click', () => setTimeout(initialiserOngletEvolution, 0));
        document.querySelectorAll('.evolution-loupe').forEach(b => b.addEventListener('click', () => { if (evolutionInitialise) evolutionAgrandir(b.dataset.carte); }));
        document.querySelectorAll('.evolution-bouton-source').forEach(b => b.addEventListener('click', ev => { ev.stopPropagation(); if (evolutionInitialise) evolutionBasculerSource(b.dataset.carte); }));
        document.addEventListener('click', ev => { if (!ev.target.closest('.evolution-source-popover')) evolutionBasculerSource(null, false); });
        document.addEventListener('keydown', ev => { if (ev.key === 'Escape') evolutionBasculerSource(null, false); });
        const boutonResume = document.getElementById('evolution-bouton-resume');
        if (boutonResume) {
            boutonResume.addEventListener('click', e => { e.stopPropagation(); evolutionBasculerResume(); });
            document.addEventListener('click', e => { if (!e.target.closest('.evolution-resume-zone')) evolutionBasculerResume(false); });
            document.addEventListener('keydown', e => { if (e.key === 'Escape') evolutionBasculerResume(false); });
        }
        // fenêtre « Toute la Corse » : même fonctionnement que le résumé chiffré (se ferme en cliquant ailleurs ou avec Échap)
        const boutonGlobal = document.getElementById('evolution-bouton-global'), fenetreGlobal = document.getElementById('evolution-global');
        if (boutonGlobal && fenetreGlobal) {
            boutonGlobal.addEventListener('click', e => { e.stopPropagation(); if (evolutionInitialise) evolutionBasculerGlobal(); });
            document.addEventListener('click', e => { if (!e.target.closest('.evolution-global-zone')) evolutionBasculerGlobal(false); });
            document.addEventListener('keydown', e => { if (e.key === 'Escape') evolutionBasculerGlobal(false); });
            fenetreGlobal.addEventListener('change', e => {
                if (e.target.id !== 'evolution-global-pondere') return;
                evolutionGlobalPondere = e.target.checked;
                evolutionGlobalRedessiner();
                const c = document.getElementById('evolution-global-pondere');
                if (c) c.focus();
            });
        }
        // panneau latéral masqué dans l'onglet Évolution (classe sur <body>), restauré dans les autres ; les cartes se redimensionnent
        document.querySelectorAll('.tab-button').forEach(b => b.addEventListener('click', () => {
            document.body.classList.toggle('mode-evolution', b.getAttribute('data-tab') === 'evolutiontab');
            setTimeout(() => {
                window.dispatchEvent(new Event('resize'));
                Object.values(evolutionCartes).forEach(c => c.invalidateSize());
            }, 150);
        }));
    });
}

if (typeof module !== 'undefined' && module.exports) {
    module.exports = { evolutionCourbesSvg, evolutionVueGlobale, evolutionCourbes, evolutionCorrelation, evolutionEcartType, EVOLUTION_SEUIL_STABLE, EVOLUTION_FORMAT_INDICATEURS, evolutionSerieEPCI, evolutionCalculDepuis, evolutionEchellesScores, evolutionHabitants, EVOLUTION_SEUIL_FIABLE, evolutionCalcul, evolutionDetails, evolutionComposantes, evolutionClasse, evolutionCouleursVariation, evolutionValeur, evolutionVariation, evolutionResume, EVOLUTION_SEUILS_VARIATION, EVOLUTION_NEUTRE };
}
