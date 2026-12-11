// Onglet « ELECTRE TRI » : chaque commune est rangée dans l'une de 4 classes ordonnées en la comparant à 3 profils (limites de classes). Méthode non compensatoire : une commune passe un profil
// si une majorité pondérée d'indicateurs (niveau de coupe lambda) le passe ; un veto optionnel empêche un indicateur très mauvais d'être compensé.
// Deux référentiels, choisis par les boutons « par rapport à la Corse / par rapport à la France » (bloc « referentiels » de electre_tri_parametres.json, décision du 2026-11-20) :
//   Corse, par défaut : corse_p30_50_70_betti_corse (percentiles 30-50-70 des 360 communes corses, Cho1 = 1 « pas de quartier prioritaire », poids de Betti de l'indice, q et p sur l'écart interquartile corse, lambda calé sur la Corse) ;
//   France : p20_50_80_betti_france_p1p99 (percentiles 20-50-80 de la France métropolitaine, Cho1 par terciles, poids de Betti France P1-P99 ; le défaut jusqu'au 2026-11-20).
// Les autres configurations (menu « Configuration » du panneau de gauche) sont des analyses de sensibilité, dont v2 et cho1_haut_seul à seuils propres à chaque profil : p = min(0,30 x écart interquartile ; moitié du plus petit écart avec les profils voisins), q = p / 3.
// Paramètres : electre_tri_parametres.json (produit par Code/Python/construire_electre_tri.py, qui contient l'implémentation de référence utilisée par les tests).
// Les indicateurs sont ceux de l'appli (indicateursCommune, curseurs compris) : l'onglet se recalcule quand on modifie une commune. Ne remplace pas l'indice : lecture complémentaire.
// Chargé avant script.js ; les globales de script.js (indicateursCommune, communeJson, indiceFinale, seuilsJenks, formaterValeur…) ne sont lues qu'à l'appel.

// ---------- Calcul (fonctions pures) ----------

const mode0 = cfg => cfg.seuils_mode ?? (cfg.seuils_par_profil ? 'par_profil' : 'constants');
const profilNom0 = cfg => cfg.noms_profils || ['Q1 national', 'Médiane nationale', 'Q3 national'];

// Configuration choisie (options.configuration, sinon celle par défaut du fichier)
// Réglages du panneau de gauche (options.poids, options.profils, options.seuils : seulement ceux qui ont été modifiés) : ils remplacent ceux de la configuration, sans toucher au fichier.
// Poids : nombres positifs quelconques, ramenés à un total de 1.
function electreConfig(params, options = {}) {
    const base = params.configurations[options.configuration ?? params.configuration_defaut];
    if (!options.poids && !options.profils && !options.seuils) return base;
    const cfg = { ...base, modifiee: true };
    if (options.profils) Object.assign(cfg, { profils: options.profils, noms_profils_courts: (base.noms_profils_courts || ['Q1', 'médiane', 'Q3']).map(n => `${n}*`) });
    if (options.seuils) cfg.seuils = { ...base.seuils, ...options.seuils };
    if (options.poids) {
        const total = Object.values(options.poids).reduce((s, x) => s + x, 0);
        cfg.poids = Object.fromEntries(Object.entries(options.poids).map(([k, x]) => [k, x / total]));
    }
    return cfg;
}
// Poids des critères : ceux de la configuration (poids de Betti entre dimensions, partagés à égalité dans chaque dimension) s'ils y sont, sinon ceux des critères (poids égaux entre dimensions)
const electrePoids = (params, cfg) => params.criteres.map(c => (cfg.poids ? cfg.poids[c.cle] : c.poids));

// Valeurs d'une commune telles que la configuration les voit : pour les configurations « Opp3 : usage / arrêt » (analyse de sensibilité), l'Opp3 de l'appli (curseurs compris) plus le décalage de la variante
// (cfg.opp3.delta, par commune corse) ; pour toutes les autres configurations, les valeurs de l'appli sans changement. valeurs : dans l'ordre des critères.
function electreAjuster(valeurs, nom, params, options = {}) {
    const d = electreConfig(params, options).opp3?.delta?.[nom];
    if (!d) return valeurs;
    const j = params.criteres.findIndex(c => c.cle === 'Opp3');
    return valeurs.map((x, k) => (k === j ? x + d : x));
}

// Profils, seuils et poids prêts à l'emploi. options : configuration, vetoActif, opp2Inverse (Opp2 : moins = mieux), qFrac, pFrac, vFrac (sinon valeurs du fichier).
// q et p sont des tableaux profil x critère : seuils propres à chaque profil (identiques pour tous les profils dans la configuration quartiles_bruts).
function electrePreparer(params, options = {}) {
    const cfg = electreConfig(params, options), s = cfg.seuils, crit = params.criteres;
    const qFrac = options.qFrac ?? s.q_frac, pFrac = options.pFrac ?? s.p_frac, vFrac = options.vFrac ?? s.v_frac;
    const H = cfg.profils[crit[0].cle].length;
    const sens = crit.map(c => (options.opp2Inverse && c.cle === 'Opp2' ? -1 : c.sens));
    const profils = Array.from({ length: H }, (_, h) => crit.map((c, j) => (sens[j] === 1 ? cfg.profils[c.cle][h] : -cfg.profils[c.cle][H - 1 - h])));      // critère à minimiser : opposé, profils renversés pour rester croissants
    const iqr = crit.map(c => cfg.iqr[c.cle]);
    const mode = cfg.seuils_mode ?? (cfg.seuils_par_profil ? 'par_profil' : 'constants');          // constants : q et p identiques pour tous les profils ; par_profil ; hybride
    const demiEcart = (h, j) => {          // moitié du plus petit écart entre le profil h et ses voisins, pour le critère j
        let demi = Infinity;
        if (h > 0) demi = Math.min(demi, (profils[h][j] - profils[h - 1][j]) / 2);
        if (h < H - 1) demi = Math.min(demi, (profils[h + 1][j] - profils[h][j]) / 2);
        return demi;
    };
    let q, p, v;
    if (mode === 'par_profil') {
        // p_j(b_h) = min(pFrac x iqr ; moitié du plus petit écart avec les profils voisins) ; q_j(b_h) = p_j(b_h) x (qFrac / pFrac)
        p = profils.map((b, h) => crit.map((c, j) => Math.min(pFrac * iqr[j], demiEcart(h, j))));
        q = p.map(ligne => ligne.map(x => x * (qFrac / pFrac)));
        v = crit.map((c, j) => (options.vetoActif ? vFrac * iqr[j] : Infinity));
    } else if (mode === 'hybride') {
        // seuils constants, sauf pour les deux profils d'un couple qui viole la condition de séparation avec les seuils de base (p = s.p_frac x iqr) : ceux-là ont les seuils réduits comme en par_profil
        const reduits = profils.map(() => crit.map(() => false));
        for (let h = 0; h < H - 1; h++) crit.forEach((c, j) => {
            const p0 = s.p_frac * iqr[j];
            if (profils[h + 1][j] - p0 < profils[h][j] + p0 - 1e-12) { reduits[h][j] = true; reduits[h + 1][j] = true; }
        });
        p = profils.map((b, h) => crit.map((c, j) => (reduits[h][j] ? Math.min(pFrac * iqr[j], demiEcart(h, j)) : Math.max(pFrac * iqr[j], qFrac * iqr[j] + 1e-9))));
        q = profils.map((b, h) => crit.map((c, j) => (reduits[h][j] ? p[h][j] * (qFrac / pFrac) : qFrac * iqr[j])));
        v = crit.map((c, j) => (options.vetoActif ? vFrac * iqr[j] : Infinity));
    } else {
        const q1 = crit.map((c, j) => qFrac * iqr[j]);
        const p1 = crit.map((c, j) => Math.max(pFrac * iqr[j], q1[j] + 1e-9));
        q = profils.map(() => q1);
        p = profils.map(() => p1);
        v = crit.map((c, j) => (options.vetoActif ? Math.max(vFrac * iqr[j], p1[j] + 1e-9) : Infinity));
    }
    return { profils, q, p, v, w: electrePoids(params, cfg), sens, m: crit.length, H };
}

// Condition de séparation : b(h+1) − p ≥ b(h) + p sur chaque critère ; renvoie les couples de profils voisins qui ne la respectent pas
function electreSeparation(prm, criteres) {
    const violations = [];
    for (let h = 0; h < prm.H - 1; h++) criteres.forEach((c, j) => {
        if (prm.profils[h + 1][j] - prm.p[h + 1][j] < prm.profils[h][j] + prm.p[h][j] - 1e-9) violations.push({ cle: c.cle, h });
    });
    return violations;
}

// valeurs brutes d'une commune (dans l'ordre des critères) -> valeurs orientées (plus haut = mieux)
const electreOrienter = (valeurs, prm) => valeurs.map((x, j) => x * prm.sens[j]);

// c_j(a, b) : « a est au moins aussi bon que b » : 1 si a >= b - q, 0 si a <= b - p, linéaire entre les deux
function electreConcordance(ga, gb, q, p) {
    const d = ga - gb;
    if (d >= -q) return 1;
    if (d <= -p) return 0;
    return (d + p) / (p - q);
}

// d_j : veto de b contre « a au moins aussi bon que b » : 0 jusqu'à l'écart p, 1 à partir de l'écart v, linéaire entre les deux
function electreDiscordance(ga, gb, p, v) {
    if (!isFinite(v)) return 0;
    const e = gb - ga;
    if (e <= p) return 0;
    if (e >= v) return 1;
    return (e - p) / (v - p);
}

// sigma = C x produit, sur les critères où d > C, de (1 - d) / (1 - C)
function electreCredibilite(c, d, w) {
    let C = 0;
    for (let j = 0; j < w.length; j++) C += w[j] * c[j];
    let f = 1;
    for (let j = 0; j < w.length; j++) if (d[j] > C) f *= (1 - d[j]) / Math.max(1 - C, 1e-12);
    return C * f;
}

// « a surclasse le profil h » (sens = 'ab') ou « le profil h surclasse a » (sens = 'ba') : détail critère par critère et crédibilité ; les seuils q et p sont ceux du profil h
function electreComparer(a, h, prm, sens) {
    const b = prm.profils[h], q = prm.q[h], p = prm.p[h], c = [], d = [];
    for (let j = 0; j < prm.m; j++) {
        if (sens === 'ab') { c.push(electreConcordance(a[j], b[j], q[j], p[j])); d.push(electreDiscordance(a[j], b[j], p[j], prm.v[j])); }
        else { c.push(electreConcordance(b[j], a[j], q[j], p[j])); d.push(electreDiscordance(b[j], a[j], p[j], prm.v[j])); }
    }
    let C = 0;
    for (let j = 0; j < prm.m; j++) C += prm.w[j] * c[j];
    return { c, d, concordance: C, sigma: electreCredibilite(c, d, prm.w) };
}

// Classes d'une commune : 0 (la plus basse) à H (la plus haute) ; pessimiste : plus haut profil surclassé ; optimiste : premier profil strictement préféré à la commune. a : valeurs orientées
const ELECTRE_TOLERANCE = 1e-12;          // crédibilité = lambda aux arrondis près : « atteint » (poids en 1/6, lambda = 0,50), quel que soit l'ordre des sommes
function electreClasser(a, prm, lam) {
    const surclasse = [], preferee = [];
    for (let h = 0; h < prm.H; h++) {
        const ab = electreComparer(a, h, prm, 'ab').sigma >= lam - ELECTRE_TOLERANCE;
        surclasse.push(ab);
        preferee.push(electreComparer(a, h, prm, 'ba').sigma >= lam - ELECTRE_TOLERANCE && !ab);
    }
    let pess = 0;
    for (let h = prm.H - 1; h >= 0; h--) if (surclasse[h]) { pess = h + 1; break; }
    let opt = prm.H;
    for (let h = 0; h < prm.H; h++) if (preferee[h]) { opt = h; break; }
    return { pess, opt };
}

// Détail d'une commune pour la fiche : par profil, crédibilité dans les deux sens, concordance et discordance critère par critère
function electreDetail(valeurs, params, options, lam) {
    const prm = electrePreparer(params, options), a = electreOrienter(valeurs, prm);
    const parProfil = prm.profils.map((b, h) => ({ h, ab: electreComparer(a, h, prm, 'ab'), ba: electreComparer(a, h, prm, 'ba') }));
    const cl = electreClasser(a, prm, lam);
    // position de chaque valeur par rapport aux profils : nombre de profils atteints (0 à H)
    const position = a.map((x, j) => prm.profils.filter(b => x >= b[j]).length);
    return { prm, a, parProfil, pess: cl.pess, opt: cl.opt, position };
}

// ---------- Robustesse (méthode de SMAA-TRI) : poids, lambda et seuils tirés au hasard ----------

function electrePrng(graine) {          // mulberry32 : générateur déterministe
    let s = graine >>> 0;
    return () => {
        s = (s + 0x6D2B79F5) >>> 0;
        let t = s;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}
function electreGauss(rng) {
    let u = 0;
    while (u === 0) u = rng();
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rng());
}
function electreGamma(rng, a) {          // Marsaglia-Tsang
    if (a < 1) return electreGamma(rng, a + 1) * Math.pow(rng(), 1 / a);
    const d = a - 1 / 3, c = 1 / Math.sqrt(9 * d);
    for (;;) {
        let x, v;
        do { x = electreGauss(rng); v = 1 + c * x; } while (v <= 0);
        v = v * v * v;
        const u = rng();
        if (u < 1 - 0.0331 * x ** 4 || Math.log(u) < 0.5 * x * x + d * (1 - v + Math.log(v))) return d * v;
    }
}
function electreDirichlet(rng, alphas) {
    const g = alphas.map(a => electreGamma(rng, a));
    const t = g.reduce((s, x) => s + x, 0);
    return g.map(x => x / t);
}

// Pour chaque commune : part des tirages qui donnent sa classe pessimiste la plus fréquente, et cette classe. valeursCommunes : tableau de vecteurs de valeurs brutes
function electreStabilite(valeursCommunes, params, options = {}) {
    const cfg = electreConfig(params, options).robustesse, rng = electrePrng(cfg.graine), n = valeursCommunes.length, H = electreConfig(params, options).profils[params.criteres[0].cle].length;
    const cpt = Array.from({ length: n }, () => new Array(H + 1).fill(0)), poidsConfig = electrePoids(params, electreConfig(params, options));
    const lamMin = cfg.lambda[0], lamMax = cfg.lambda[1];
    for (let t = 0; t < cfg.tirages; t++) {
        const w = electreDirichlet(rng, poidsConfig.map(x => x * cfg.concentration_poids));
        const qf = cfg.q_frac[0] + (cfg.q_frac[1] - cfg.q_frac[0]) * rng();
        const pf = qf * (cfg.p_sur_q[0] + (cfg.p_sur_q[1] - cfg.p_sur_q[0]) * rng());
        const lam = lamMin + (lamMax - lamMin) * rng();
        const prm = { ...electrePreparer(params, { ...options, qFrac: qf, pFrac: pf }), w };
        for (let i = 0; i < n; i++) {
            const a = electreOrienter(valeursCommunes[i], prm);
            let pess = 0;
            for (let h = H - 1; h >= 0; h--) if (electreComparer(a, h, prm, 'ab').sigma >= lam - ELECTRE_TOLERANCE) { pess = h + 1; break; }
            cpt[i][pess]++;
        }
    }
    const stabilite = cpt.map(c => Math.max(...c) / cfg.tirages), modale = cpt.map(c => c.indexOf(Math.max(...c)));
    return { stabilite, modale };
}

// ---------- Affichage ----------
// Vocabulaire d'ELECTRE TRI (onglet réservé au profil chercheur) : catégories C₁ à C₄, profils limites b₁ à b₃, affectations pessimiste et optimiste, crédibilité σ, niveau de coupe λ.

const electreEch = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const electreFmt = (x, d = 2) => Number(x).toLocaleString('fr-FR', { minimumFractionDigits: d, maximumFractionDigits: d });
const electrePct = (x, d = 0) => `${electreFmt(100 * x, d)} %`;

let electreParams = null;
let electreCarte = null;
let electreCouche = null;
let electreInitialise = false;
let electreEnCours = false;
// État : réglages choisis par l'utilisateur et résultats par commune (indexés comme electreEtat.noms)
const electreEtat = { configuration: null, lambda: null, veto: false, opp2Inverse: false, carte: 'pessimiste', selection: null, reglages: { poids: null, profils: null, seuils: null }, noms: [], pess: [], opt: [], stab: null, modale: null, minuteur: null };

const ELECTRE_COULEURS_INCOMPARABLE = ['#e5e5e5', '#9e9ac8', '#54278f'];             // 0, 1 ou 2 classes d'écart entre les deux règles
const ELECTRE_COULEURS_STABILITE = [[0.5, '#edf8e9'], [0.7, '#bae4b3'], [0.85, '#74c476'], [1.01, '#238b45']];
const ELECTRE_LIB_STABILITE = ['moins de 50 %', '50 à 70 %', '70 à 85 %', '85 % et plus'];
const ELECTRE_FORCES_MAX = 4;

const electreOptions = () => ({ configuration: electreEtat.configuration, vetoActif: electreEtat.veto, opp2Inverse: electreEtat.opp2Inverse, ...electreEtat.reglages });
const electreCfg = () => electreConfig(electreParams, electreOptions());
// Classes et référentiel de la configuration : la configuration « repères corses » a ses propres libellés et un calibrage sur les 360 communes corses (pas de comparaison à la France)
// Catégories : couleurs du fichier, noms d'ELECTRE TRI
const ELECTRE_CATEGORIES = [['C₁', 'C₁ : sous b₁'], ['C₂', 'C₂ : entre b₁ et b₂'], ['C₃', 'C₃ : entre b₂ et b₃'], ['C₄', 'C₄ : au-dessus de b₃']];
const electreClasses = () => (electreCfg().classes || electreParams.classes).map((c, h) => ({ ...c, court: ELECTRE_CATEGORIES[h][0], libelle: ELECTRE_CATEGORIES[h][1] }));
const electreNomB = h => ['b₁', 'b₂', 'b₃'][h];
const electreProfilsCourts = (cfg = electreCfg()) => cfg.noms_profils_courts || ['Q1', 'médiane', 'Q3'];
const electreClasseInfo = h => electreClasses()[h];
function electreRef(cfg = electreCfg()) {
    const corse = cfg.reference === 'corse';
    return corse
        ? { corse, cle: 'corse', lieu: 'la Corse', nom: 'Corse', population: 'communes corses', niveau: 'le niveau médian corse', cal: cfg.calibrage_corse }
        : { corse, cle: 'france', lieu: 'la France', nom: 'France', population: 'communes de France métropolitaine', niveau: 'le niveau national', cal: cfg.calibrage_france };
}
// Configuration d'un référentiel (« corse » ou « france ») ; anciens fichiers sans bloc « referentiels » : la configuration par défaut
const electreConfigReferentiel = (params, nom) => (params.referentiels && params.referentiels[nom] ? params.referentiels[nom].configuration : params.configuration_defaut);

// valeurs d'une commune dans l'ordre des critères (null si la commune n'a pas ses 10 indicateurs)
function electreValeurs(nom) {
    const v = typeof indicateursCommune !== 'undefined' && indicateursCommune[nom];
    if (!v) return null;
    const r = electreParams.criteres.map(c => Number(v[c.indicateur]));
    return r.every(isFinite) ? electreAjuster(r, nom, electreParams, electreOptions()) : null;
}

function electreCalculer() {
    const prm = electrePreparer(electreParams, electreOptions());
    const noms = Object.keys(indicateursCommune).sort((a, b) => a.localeCompare(b, 'fr'));
    electreEtat.noms = noms;
    electreEtat.pess = []; electreEtat.opt = [];
    for (const nom of noms) {
        const val = electreValeurs(nom);
        const cl = val ? electreClasser(electreOrienter(val, prm), prm, electreEtat.lambda) : { pess: null, opt: null };
        electreEtat.pess.push(cl.pess); electreEtat.opt.push(cl.opt);
    }
}

// La stabilité est plus longue à calculer (400 tirages) : après le calcul des classes, hors du chemin critique ; on l'invalide quand les indicateurs ou les options changent
function electreCalculerStabilite() {
    clearTimeout(electreEtat.minuteur);
    electreEtat.stab = null;
    electreEtat.minuteur = setTimeout(() => {
        const vals = electreEtat.noms.map(electreValeurs);
        if (vals.some(v => !v)) return;
        const r = electreStabilite(vals, electreParams, electreOptions());
        electreEtat.stab = r.stabilite; electreEtat.modale = r.modale;
        electreRedessiner(false);
    }, 200);
}

function electreIndex(nom) { return electreEtat.noms.indexOf(nom); }

function electreCouleurCommune(nom) {
    const i = electreIndex(nom);
    if (i < 0 || electreEtat.pess[i] === null) return '#cccccc';
    const mode = electreEtat.carte;
    if (mode === 'pessimiste') return electreClasseInfo(electreEtat.pess[i]).couleur;
    if (mode === 'optimiste') return electreClasseInfo(electreEtat.opt[i]).couleur;
    if (mode === 'incomparable') return ELECTRE_COULEURS_INCOMPARABLE[Math.min(2, electreEtat.opt[i] - electreEtat.pess[i])];
    if (!electreEtat.stab) return '#eeeeee';
    return ELECTRE_COULEURS_STABILITE.find(([s]) => electreEtat.stab[i] < s)[1];
}

function electreStyle(nom) {
    const choisie = nom === electreEtat.selection;
    return { fillColor: electreCouleurCommune(nom), color: choisie ? '#d00000' : '#333', weight: choisie ? 3 : 0.6, fillOpacity: 0.88 };
}

function electreInfobulle(nom) {
    const i = electreIndex(nom);
    if (i < 0 || electreEtat.pess[i] === null) return `<strong>${electreEch(nom)}</strong>`;
    const p = electreClasseInfo(electreEtat.pess[i]).court, o = electreClasseInfo(electreEtat.opt[i]).court;
    return `<strong>${electreEch(nom)}</strong><br>${p === o ? `${p} (pessimiste = optimiste)` : `${p} (pessimiste)<br>${o} (optimiste)`}`;
}

function electreLegende() {
    const pastille = c => `<i style="background:${c}"></i>`;
    const mode = electreEtat.carte;
    let titre, lignes;
    if (mode === 'pessimiste' || mode === 'optimiste') {
        titre = mode === 'pessimiste' ? 'Affectation pessimiste' : 'Affectation optimiste';
        lignes = electreClasses().map(c => `<div class="electre-classe">${pastille(c.couleur)}${electreEch(c.libelle)}</div>`);
        lignes.push(`<div class="electre-petit">${electreProfilsCourts().map((n, h) => `${electreNomB(h)} = ${electreEch(n)}`).join(' · ')}${electreEtat.reglages.profils ? '<br>* modifié sur au moins un critère' : ''}</div>`);
    } else if (mode === 'incomparable') {
        titre = 'Écart entre les deux affectations';
        lignes = ['aucun : pessimiste = optimiste', '1 catégorie (incomparable à un profil)', '2 catégories ou plus'].map((l, k) => `<div class="electre-classe">${pastille(ELECTRE_COULEURS_INCOMPARABLE[k])}${l}</div>`);
    } else {
        titre = 'Robustesse de l\'affectation';
        lignes = ELECTRE_COULEURS_STABILITE.map(([, c], k) => `<div class="electre-classe">${pastille(c)}${ELECTRE_LIB_STABILITE[k]}</div>`);
        lignes.push('<div class="electre-petit">part des tirages dans la catégorie la plus fréquente (pessimiste)</div>');
        if (!electreEtat.stab) lignes.push('<div class="electre-petit">calcul en cours…</div>');
    }
    document.getElementById('electre-legende').innerHTML = `<h3>${titre}</h3>${lignes.join('')}`;
}

function electreClasseJenks(nom) {          // classe (0 à 4) de l'indice actuel de la commune, pour comparer
    if (typeof indiceFinale === 'undefined' || typeof seuilsJenks === 'undefined' || indiceFinale[nom] === undefined) return null;
    const s = seuilsJenks.oppchovec;
    for (let i = 1; i < s.length; i++) if (indiceFinale[nom] <= s[i]) return i - 1;
    return s.length - 2;
}

// Fiabilité du classement d'une commune en mots : part des tirages (poids, lambda, seuils) qui redonnent sa classe
function electreFiabilite(s) {
    if (s >= 0.85) return { mot: 'très bonne', niveau: 3 };
    if (s >= 0.7) return { mot: 'bonne', niveau: 2 };
    if (s >= 0.5) return { mot: 'moyenne', niveau: 1 };
    return { mot: 'fragile', niveau: 0 };
}

// Barre empilée : répartition de communes par classe (effectifs ou pourcentages)
function electreBarreHtml(nom, parts, total, detail) {
    const segments = parts.map((n, h) => {
        const c = electreClasseInfo(h), part = total ? n / total : 0;
        return `<div class="electre-segment" data-classe="${h}" data-n="${detail ? n : ''}" style="width:${(100 * part).toFixed(2)}%;background:${c.couleur}" title="${electreEch(c.libelle)} : ${detail ? `${n} communes (${electrePct(part)})` : electrePct(part)}">${part >= 0.07 ? electrePct(part) : ''}</div>`;
    }).join('');
    return `<div class="electre-barre-ligne"><span class="electre-barre-nom">${electreEch(nom)}</span><div class="electre-barre">${segments}</div></div>`;
}

function electreResumeHtml() {
    const H = electreClasses().length, ref = electreRef(), cfg = electreCfg();
    const valides = electreEtat.pess.map((p, i) => ({ p, o: electreEtat.opt[i] })).filter(x => x.p !== null);
    const n = valides.length;
    const cp = new Array(H).fill(0), co = new Array(H).fill(0);
    valides.forEach(({ p, o }) => { cp[p]++; co[o]++; });
    const differentes = valides.filter(({ p, o }) => p !== o).length;
    const calRef = ref.cal;
    // calibrage (France) : calculé avec les paramètres d'origine, donc sans objet dès que l'utilisateur modifie profils, poids ou seuils
    const cal = cfg.modifiee ? null : (electreEtat.veto ? calRef.resultats_veto : calRef.resultats).find(r => Math.abs(r.lambda - electreEtat.lambda) <= 0.025);
    const france = cal && !ref.corse ? cal.pessimiste.map(x => x / 100) : null;           // repères corses : pas de barre France (la Corse est sa propre référence)
    let html = `<h4>Affectation des ${n} communes corses</h4><div class="electre-barres">${electreBarreHtml('Pessimiste', cp, n, true)}${electreBarreHtml('Optimiste', co, n, true)}` +
        (france ? electreBarreHtml('France (pess.)', france, 1, false) : '') + `</div>`;
    html += `<ul class="electre-lead"><li><strong>${cp[2] + cp[3]}</strong> communes sont en C₃ ou C₄ (surclassent ${electreNomB(1)}) en pessimiste, <strong>${co[2] + co[3]}</strong> en optimiste.</li>` +
        `<li><strong>${cp[0]}</strong> communes sont en C₁ en pessimiste (${electrePct(cp[0] / n)})${france ? `, contre ${electrePct(france[0])} des communes françaises` : ''}.</li>` +
        `<li><strong>${differentes}</strong> communes ont deux affectations différentes : elles sont incomparables à au moins un profil.</li></ul>`;
    if (cfg.modifiee && !ref.corse) html += '<div class="electre-petit">Pas de répartition de la France : elle n\'est calculée qu\'avec les paramètres d\'origine.</div>';
    // pour aller plus loin : croisement avec l'indice actuel, robustesse d'ensemble (replié)
    const ndj = (typeof seuilsJenks !== 'undefined' && seuilsJenks.oppchovec) ? seuilsJenks.oppchovec.length - 1 : 0;
    let croise = '';
    if (ndj) {
        const m = Array.from({ length: H }, () => new Array(ndj).fill(0));
        electreEtat.noms.forEach((nom, i) => { const j = electreClasseJenks(nom); if (j !== null && electreEtat.pess[i] !== null) m[electreEtat.pess[i]][j]++; });
        croise = `<h5>Croisement avec les classes de l'indice (Jenks, 1 = la plus basse)</h5><table class="electre-table electre-croise"><tr><th>Affectation pessimiste</th>${Array.from({ length: ndj }, (_, j) => `<th>${j + 1}</th>`).join('')}</tr>` +
            electreClasses().map((c, h) => `<tr><td>${electreEch(c.court)}</td>${m[h].map(x => `<td>${x || '·'}</td>`).join('')}</tr>`).join('') + `</table>`;
    }
    const stab = electreEtat.stab ? `Robustesse médiane : <strong>${electrePct([...electreEtat.stab].sort((a, b) => a - b)[Math.floor(n / 2)])}</strong> des tirages dans la catégorie la plus fréquente.` : 'Robustesse : calcul en cours…';
    html += `<details class="electre-plus"><summary>Pour aller plus loin</summary><div class="electre-petit">${stab}</div>${croise}` +
        `<div class="electre-petit">Configuration : ${electreEch(cfg.libelle)}${cfg.modifiee ? ' (paramètres modifiés)' : ''}.</div></details>`;
    return html;
}

// Échelle des 4 classes avec la fourchette de la commune : de la vue prudente à la vue favorable
function electreEchelleHtml(pess, opt) {
    const segments = electreClasses().map((c, h) => {
        const dedans = h >= pess && h <= opt;
        const etiquette = pess === opt ? (h === pess ? 'pess. = opt.' : '') : h === pess ? 'pessimiste' : h === opt ? 'optimiste' : '';
        return `<div class="electre-marche${dedans ? ' dedans' : ''}" style="--c:${c.couleur}" title="${electreEch(c.libelle)}"><span class="electre-marche-nom">${electreEch(c.court)}</span><span class="electre-marche-note">${etiquette}</span></div>`;
    }).join('');
    return `<div class="electre-echelle" role="img" aria-label="Affectation pessimiste : ${electreEch(electreClasseInfo(pess).libelle)} ; affectation optimiste : ${electreEch(electreClasseInfo(opt).libelle)}">${segments}</div>`;
}

function electreJaugeHtml(position, valeurTexte, titre) {
    const c = electreClasseInfo(position).couleur;
    const cases = [0, 1, 2, 3].map(k => `<i class="electre-case${k <= position ? ' pleine' : ''}" style="--c:${c}"></i>`).join('');
    return `<span class="electre-jauge" title="${electreEch(titre)}" role="img" aria-label="${electreEch(electreClasseInfo(position).libelle)} : ${electreEch(valeurTexte)}">${cases}</span>`;
}

function electreRelation(ab, ba, lam) {
    const aSb = ab.sigma >= lam - ELECTRE_TOLERANCE, bSa = ba.sigma >= lam - ELECTRE_TOLERANCE;
    return aSb && bSa ? { signe: 'I', mot: 'indifférente' } : aSb ? { signe: '≻', mot: 'préférée au profil' } : bSa ? { signe: '≺', mot: 'profil préféré' } : { signe: 'R', mot: 'incomparable' };
}

function electreCommuneHtml(nom) {
    const i = electreIndex(nom), val = electreValeurs(nom);
    if (i < 0 || !val) return `<span class="electre-petit">Données introuvables pour ${electreEch(nom)}.</span>`;
    const d = electreDetail(val, electreParams, electreOptions(), electreEtat.lambda), crit = electreParams.criteres, prm = d.prm, cfg = electreCfg(), profilCourt = electreProfilsCourts(cfg);
    const meta = typeof META_INDICATEURS !== 'undefined' ? META_INDICATEURS : {};
    const fmtVal = (c, x) => (typeof formaterValeur === 'function' && meta[c.indicateur] ? formaterValeur(meta[c.indicateur], x) : electreFmt(x, 2));
    const fmtNum = (c, x) => electreFmt(x * ((meta[c.indicateur] && meta[c.indicateur].facteur) || 1), meta[c.indicateur] ? meta[c.indicateur].decimales : 2);          // sans unité : elle est donnée avec la valeur
    const cp = electreClasseInfo(d.pess), co = electreClasseInfo(d.opt), lam = electreEtat.lambda;
    const relations = d.parProfil.map(({ ab, ba }) => electreRelation(ab, ba, lam));
    const incomparables = relations.map((r, h) => (r.signe === 'R' ? electreNomB(h) : null)).filter(Boolean);
    const verdict = d.pess === d.opt ? `Affectations pessimiste et optimiste identiques : <strong>${electreEch(cp.libelle)}</strong>.`
        : `Pessimiste : <strong>${electreEch(cp.court)}</strong> · Optimiste : <strong>${electreEch(co.court)}</strong>${incomparables.length ? ` (commune incomparable à ${incomparables.join(' et ')})` : ''}.`;
    let robustesse = '<span class="electre-petit">Robustesse : calcul en cours…</span>';
    if (electreEtat.stab) {
        const m = electreEtat.modale[i];
        robustesse = `<span class="electre-fiab electre-fiab-${electreFiabilite(electreEtat.stab[i]).niveau}">Robustesse : ${electreClasseInfo(m).court} dans ${electrePct(electreEtat.stab[i])} des tirages</span>` +
            (m !== d.pess ? ' <span class="electre-petit">(catégorie différente de l\'affectation pessimiste actuelle)</span>' : '');
    }
    const lignesProfils = d.parProfil.map(({ h, ab, ba }) => `<tr><td>${electreNomB(h)} (${electreEch(profilCourt[h])})</td><td>${electreFmt(ab.sigma)}</td><td>${electreFmt(ba.sigma)}</td>` +
        `<td><strong>${relations[h].signe === '≺' ? `${electreNomB(h)} ≻ a` : `a ${relations[h].signe} ${electreNomB(h)}`}</strong> <span class="electre-petit">${relations[h].mot}</span></td></tr>`).join('');
    // critères au-dessus de b₂ et critères sous b₁, les plus lourds d'abord
    const lignes = crit.map((c, j) => ({ c, j, pos: d.position[j] }));
    const hauts = lignes.filter(x => x.pos >= 2).sort((a, b) => b.pos - a.pos || prm.w[b.j] - prm.w[a.j]);
    const bas = lignes.filter(x => x.pos === 0).sort((a, b) => prm.w[b.j] - prm.w[a.j]);
    const puces = (liste, classe) => (liste.length ? liste.slice(0, ELECTRE_FORCES_MAX).map(x => `<span class="electre-pt ${classe}" title="${electreEch(x.c.capacite)}">${electreEch(x.c.nom)}</span>`).join('') +
        (liste.length > ELECTRE_FORCES_MAX ? `<span class="electre-petit"> +${liste.length - ELECTRE_FORCES_MAX} autres</span>` : '') : '<span class="electre-petit">aucun</span>');
    const jauges = crit.map((c, j) => `<div class="electre-ligne-jauge"><span class="electre-ind" title="${electreEch(c.capacite)}">${electreEch(c.nom)}</span>` +
        `${electreJaugeHtml(d.position[j], fmtVal(c, val[j]), `${c.nom} : ${fmtVal(c, val[j])} (${cfg.profils[c.cle].map((x, h) => `${electreNomB(h)} ${fmtNum(c, x)}`).join(', ')})`)}` +
        `<span class="electre-val">${fmtVal(c, val[j])}</span></div>`).join('');
    // détail du calcul (replié) : concordance de chaque critère, puis seuils
    const lignesInd = crit.map((c, j) => `<tr><td title="${electreEch(c.provenance)}">${electreEch(c.cle)} · ${electreEch(c.nom)}</td><td>${fmtNum(c, val[j])}</td>${cfg.profils[c.cle].map((x, h) =>
        `<td title="concordance c(a,${electreNomB(h)})">${fmtNum(c, x)}<br><span class="electre-petit">${electreFmt(d.parProfil[h].ab.c[j])}</span></td>`).join('')}<td>${electreFmt(100 * prm.w[j], 1)} %</td></tr>`).join('');
    const fmtSeuil = (c, x) => electreFmt(x * ((meta[c.indicateur] && meta[c.indicateur].facteur) || 1), (meta[c.indicateur] ? meta[c.indicateur].decimales : 2) + 1);
    const lignesSeuils = crit.map((c, j) => `<tr><td>${electreEch(c.nom)}</td>${prm.profils.map((b, h) => `<td>${fmtSeuil(c, prm.q[h][j])} / ${fmtSeuil(c, prm.p[h][j])}</td>`).join('')}</tr>`).join('');
    let retient = '';
    if (d.pess < prm.H) {
        const h = d.pess, ab = d.parProfil[h].ab;
        const pen = crit.map((c, j) => ({ nom: c.nom, perte: prm.w[j] * (1 - ab.c[j]), veto: ab.d[j] > ab.concordance })).filter(x => x.perte > 1e-9).sort((x, y) => y.perte - x.perte).slice(0, 3);
        retient = `<div class="electre-petit">Pour passer en ${electreClasseInfo(h + 1).court} (pessimiste), il manque ${electreFmt(Math.max(0, lam - ab.sigma))} à σ(a, ${electreNomB(h)})` +
            (pen.length ? ` ; critères les plus discordants : ${pen.map(x => `<strong>${electreEch(x.nom)}</strong> (−${electreFmt(x.perte, 3)}${x.veto ? ', veto' : ''})`).join(', ')}.` : '.') + '</div>';
    }
    const jenks = electreClasseJenks(nom);
    const indice = typeof indiceFinale !== 'undefined' && indiceFinale[nom] !== undefined ? `Indice OppChoVec : ${electreFmt(indiceFinale[nom])} / 10${jenks !== null ? ` (classe de Jenks ${jenks + 1} sur 5)` : ''}. ` : '';
    const s = cfg.seuils;
    const seuilsTexte = mode0(cfg) === 'constants' ? `Seuils constants : q = ${electreFmt(s.q_frac)} et p = ${electreFmt(s.p_frac)} écart interquartile.`
        : mode0(cfg) === 'hybride' ? `Seuils : q = ${electreFmt(s.q_frac)} et p = ${electreFmt(s.p_frac)} écart interquartile, réduits pour les profils trop proches (condition de séparation).`
        : `Seuils propres à chaque profil : p = le plus petit entre ${electreFmt(s.p_frac)} écart interquartile et la moitié de l'écart avec le profil voisin, q = p × ${electreFmt(s.q_frac / s.p_frac)}.`;
    return `<h4>${electreEch(nom)}</h4>${electreEchelleHtml(d.pess, d.opt)}` +
        `<div class="electre-verdict">${verdict}</div><div class="electre-fiabilite">${robustesse}</div>` +
        `<h5>Relations de surclassement (a = ${electreEch(nom)}, λ = ${electreFmt(lam)})</h5>` +
        `<table class="electre-table electre-relations"><tr><th>Profil</th><th title="Crédibilité de « a est au moins aussi bonne que le profil »">σ(a, b)</th><th title="Crédibilité de « le profil est au moins aussi bon que a »">σ(b, a)</th><th>Relation</th></tr>${lignesProfils}</table>${retient}` +
        `<div class="electre-forces"><div><span class="electre-forces-titre electre-fort">▲ Critères ≥ ${electreNomB(1)}</span> ${puces(hauts, 'fort')}</div>` +
        `<div><span class="electre-forces-titre electre-faible">▼ Critères < ${electreNomB(0)}</span> ${puces(bas, 'faible')}</div></div>` +
        `<div class="electre-jauges"><div class="electre-petit">Position sur chaque critère : 1 case = sous ${electreNomB(0)}, 4 cases = à partir de ${electreNomB(2)}.</div>${jauges}</div>` +
        `<details class="electre-calcul"><summary>Voir le calcul critère par critère</summary>` +
        `<div class="electre-petit">Sous chaque profil : sa valeur, puis la concordance partielle c(a, b).</div>` +
        `<div class="electre-table-defile"><table class="electre-table"><tr><th>Critère</th><th>Valeur</th>${profilCourt.map((n, h) => `<th title="${electreEch(n)}">${electreNomB(h)}</th>`).join('')}<th>Poids</th></tr>${lignesInd}</table></div>` +
        `<table class="electre-table electre-seuils"><tr><th>Seuils q / p</th>${profilCourt.map((n, h) => `<th title="${electreEch(n)}">${electreNomB(h)}</th>`).join('')}</tr>${lignesSeuils}</table>` +
        `<div class="electre-petit">${indice}${seuilsTexte}</div></details>`;
}

// ---------- « Comment ça marche ? » : explication détaillée, construite à partir des réglages en cours (configuration, λ, veto) pour ne jamais être périmée ----------
function electreCommentHtml() {
    const cfg = electreCfg(), crit = electreParams.criteres, prm = electrePreparer(electreParams, electreOptions()), H = prm.H;
    const courts = electreProfilsCourts(cfg), ref = electreRef(cfg), cal = ref.cal;
    const fmt = x => Number(x).toLocaleString('fr-FR', { maximumFractionDigits: Math.abs(x) >= 100 ? 0 : 3 });
    const lam = electreEtat.lambda, constants = mode0(cfg) === 'constants', s = cfg.seuils, rob = cfg.robustesse;
    const poidsDim = {};
    crit.forEach((c, j) => { poidsDim[c.dimension] = (poidsDim[c.dimension] || 0) + prm.w[j]; });
    const nomsDim = { Opp: 'Opportunités', Cho: 'Choix', Vec: 'Vécu' };
    // exemple chiffré sur Opp4 : une commune un peu sous b₂
    const jx = Math.max(0, crit.findIndex(c => c.cle === 'Opp4')), cx = crit[jx], hMed = Math.floor(H / 2);
    const qx = prm.q[hMed][jx], px = prm.p[hMed][jx], retard = (qx + px) / 2, cEx = electreConcordance(-retard, 0, qx, px);
    const calLam = cfg.modifiee ? null : (electreEtat.veto ? cal.resultats_veto : cal.resultats).find(r => Math.abs(r.lambda - lam) <= 0.025);
    const violations = electreSeparation(prm, crit).map(v => `${electreEch(v.cle)} (${electreNomB(v.h)} et ${electreNomB(v.h + 1)})`);
    const lignesCrit = crit.map((c, j) => `<tr><td>${electreEch(c.cle)} · ${electreEch(c.nom)}</td><td>${electrePct(prm.w[j], 1)}</td>${cfg.profils[c.cle].map(b => `<td>${fmt(b)}</td>`).join('')}` +
        `<td>${fmt(cfg.iqr[c.cle])}</td>${constants ? `<td>${fmt(prm.q[0][j])}</td><td>${fmt(prm.p[0][j])}</td>` : '<td colspan="2">selon le profil</td>'}</tr>`).join('');
    const schema = electreClasses().map((c, h) => `${h ? `<span class="electre-schema-b">${electreNomB(h - 1)}</span>` : ''}<span class="electre-schema-c electre-schema-c${h + 1}" style="background:${c.couleur}">${electreEch(c.court)}</span>`).join('');
    return `<div class="electre-comment-tete"><h3>ELECTRE TRI : comment ça marche ?</h3><button type="button" class="electre-comment-fermer" id="electre-comment-fermer" aria-label="Fermer">×</button></div>` +
        `<p class="electre-encadre">ELECTRE TRI affecte chaque commune à l'une de ${H + 1} <strong>catégories ordonnées</strong>, de C₁ (la plus basse) à C₄ (la plus haute), en la comparant à ${H} <strong>profils limites</strong> b₁, b₂ et b₃. ` +
        `Contrairement à l'indice, la méthode n'est pas compensatoire : un critère très fort ne rattrape pas entièrement un critère très faible.</p>` +
        `<div class="electre-schema" role="img" aria-label="C₁ est sous b₁, C₂ entre b₁ et b₂, C₃ entre b₂ et b₃, C₄ au-dessus de b₃">${schema}</div>` +
        `<p class="electre-petit">Réglages en cours : ${electreEch(cfg.libelle)}${cfg.modifiee ? ' <strong>(paramètres modifiés)</strong>' : ''}, λ = ${electreFmt(lam)}, veto ${electreEtat.veto ? 'activé' : 'désactivé'}. Tout se règle dans le panneau de gauche.</p>` +

        `<h4>1. Concordance : la commune atteint-elle le profil ?</h4>` +
        `<p>Sur chaque critère, on compare la commune <em>a</em> au profil <em>b</em>. La concordance partielle c(a, b) vaut :</p>` +
        `<ul><li><strong>1</strong> si le retard de la commune est inférieur à <strong>q</strong>, le seuil d'indifférence ;</li>` +
        `<li><strong>0</strong> si ce retard dépasse <strong>p</strong>, le seuil de préférence ;</li>` +
        `<li>entre les deux, une valeur proportionnelle : <span class="electre-formule">(p − retard) ÷ (p − q)</span>.</li></ul>` +
        `<p class="electre-petit">Exemple : pour ${electreEch(cx.cle)} (${electreEch(cx.nom)}) face à b₂, q = ${fmt(qx)} et p = ${fmt(px)}. Une commune ${fmt(retard)} sous b₂ obtient c = ${electreFmt(cEx)}.</p>` +
        `<p>La <strong>concordance globale</strong> additionne ces dix valeurs avec leurs poids : <span class="electre-formule">C(a, b) = Σ poids × c(a, b)</span>. ` +
        `Poids actuels : ${Object.entries(poidsDim).map(([d, x]) => `${nomsDim[d] || d} <strong>${electrePct(x, 1)}</strong>`).join(', ')}.</p>` +

        `<h4>2. Crédibilité et veto</h4>` +
        `<p>La <strong>crédibilité</strong> σ(a, b) mesure à quel point on peut dire « a est au moins aussi bonne que b ». Sans veto, elle est égale à la concordance globale. ` +
        `Avec le <strong>veto</strong> (seuil <strong>v</strong> = ${electreFmt(s.v_frac, 1)} écarts interquartiles), un critère très en retard la réduit, jusqu'à l'annuler : <span class="electre-formule">σ = C × Π (1 − d) ÷ (1 − C)</span>, sur les critères dont la discordance d dépasse C.</p>` +

        `<h4>3. Niveau de coupe λ et relations</h4>` +
        `<p>On dit que <em>a</em> <strong>surclasse</strong> <em>b</em> (a S b) si σ(a, b) ≥ λ = <strong>${electreFmt(lam)}</strong>. En testant dans les deux sens, on obtient quatre relations :</p>` +
        `<ul><li><strong>a ≻ b</strong>, préférence : a surclasse b, mais b ne surclasse pas a ;</li><li><strong>b ≻ a</strong> : l'inverse ;</li>` +
        `<li><strong>a I b</strong>, indifférence : chacun surclasse l'autre ;</li><li><strong>a R b</strong>, incomparabilité : aucun ne surclasse l'autre. La commune est forte sur certains critères, faible sur d'autres.</li></ul>` +

        `<h4>4. Deux règles d'affectation</h4>` +
        `<ul><li><strong>Pessimiste</strong> (pseudo-conjonctive) : on descend depuis b₃ et on s'arrête au premier profil que la commune surclasse. Elle va dans la catégorie juste au-dessus de ce profil.</li>` +
        `<li><strong>Optimiste</strong> (pseudo-disjonctive) : on monte depuis b₁ et on s'arrête au premier profil préféré à la commune. Elle va dans la catégorie juste en dessous de ce profil.</li>` +
        `<li>Si les deux catégories diffèrent, c'est que la commune est <strong>incomparable</strong> à au moins un profil.</li></ul>` +

        `<h4>5. Robustesse</h4>` +
        `<p>Le calcul est refait sur ${rob.tirages} tirages au hasard (méthode de type SMAA-TRI) : poids autour des poids actuels, λ de ${electreFmt(rob.lambda[0])} à ${electreFmt(rob.lambda[1])}, q de ${electreFmt(rob.q_frac[0])} à ${electreFmt(rob.q_frac[1])} écart interquartile, p de ${electreFmt(rob.p_sur_q[0], 0)} à ${electreFmt(rob.p_sur_q[1], 0)} fois q. ` +
        `La robustesse est la part des tirages qui donnent la catégorie pessimiste la plus fréquente. Elle ne dépend donc pas de vos réglages de λ, q et p.</p>` +

        `<h4>6. Valeurs en vigueur</h4>` +
        `<p class="electre-petit">Profils d'origine : ${electreEch((electreParams.configurations[electreEtat.configuration].noms_profils || profilNom0({})).join(', '))}, calculés sur les ${cal.communes.toLocaleString('fr-FR')} ${ref.population}.</p>` +
        `<div class="electre-table-defile"><table class="electre-table electre-provenance electre-valeurs"><tr><th>Critère</th><th>Poids</th>${courts.map((n, h) => `<th>${electreNomB(h)} (${electreEch(n)})</th>`).join('')}<th>Écart interquartile</th><th>q</th><th>p</th></tr>${lignesCrit}</table></div>` +
        `<ul>${cfg.lambda_provisoire ? `<li>La valeur de λ par défaut (${electreFmt(cfg.lambda.defaut)}) est <strong>provisoire</strong> : aucune ne laisse à la fois 5 % des communes dans chaque catégorie et moins de 25 % d'incomparables.</li>`
            : `<li>La valeur de λ par défaut (${electreFmt(cfg.lambda.defaut)}) est la plus élevée qui laisse au moins 5 % des ${ref.population} dans chaque catégorie et au plus 25 % d'incomparables.</li>`}` +
        `${calLam && !ref.corse ? `<li>Avec ces réglages, les communes de France se répartissent ainsi (C₁ à C₄, pessimiste) : ${calLam.pessimiste.map(x => `${electreFmt(x, 1)} %`).join(' / ')}.</li>` : ''}` +
        `<li>${violations.length ? `Condition de séparation non respectée : ${violations.join(', ')}. Ces profils sont trop proches pour bien séparer les catégories.` : 'Condition de séparation des profils respectée sur tous les critères.'}</li>` +
        (ref.corse ? `<li>Cho1 : trois communes corses seulement ont un quartier prioritaire. Les trois profils valent donc 1, et l'écart interquartile utilisé est celui des communes françaises qui en ont un.</li>` : '') +
        (ref.corse ? `<li>Les profils viennent des communes corses : C₄ veut dire « haut en Corse », pas « haut en France ».</li>` : '') + `</ul>` +

        `<h4>7. Sources des indicateurs</h4>` +
        `<div class="electre-table-defile"><table class="electre-table electre-provenance electre-sources"><tr><th>Critère</th><th>Source</th></tr>${crit.map(c => `<tr><td>${electreEch(c.cle)} · ${electreEch(c.nom)}</td><td>${electreEch(c.provenance)}</td></tr>`).join('')}</table></div>`;
}

function electreBasculerComment(ouvrir) {
    const fenetre = document.getElementById('electre-comment'), bouton = document.getElementById('electre-bouton-comment');
    if (!fenetre || !bouton || !electreParams) return;
    const afficher = ouvrir === undefined ? fenetre.hidden : ouvrir;
    if (afficher) fenetre.innerHTML = electreCommentHtml();       // toujours à jour des réglages en cours
    fenetre.hidden = !afficher;
    bouton.setAttribute('aria-expanded', String(afficher));
    if (afficher) { const f = document.getElementById('electre-comment-fermer'); if (f) f.focus(); }
}

function electreRedessiner(recalculer = true) {
    if (!electreInitialise) return;
    if (recalculer) { electreCalculer(); electreCalculerStabilite(); }
    electreCouche.eachLayer(l => { l.setStyle(electreStyle(l._electreNom)); l.setTooltipContent(electreInfobulle(l._electreNom)); if (l._electreNom === electreEtat.selection) l.bringToFront(); });
    electreLegende();
    document.getElementById('electre-resume').innerHTML = electreResumeHtml();
    // la fiche garde ses blocs dépliés quand elle est redessinée (stabilité qui arrive, λ qui bouge)
    const ouvert = [...document.querySelectorAll('#electre-fiche details, #electre-resume details')].map(d => d.open);
    const fiche = document.getElementById('electre-fiche');
    fiche.innerHTML = electreEtat.selection ? electreCommuneHtml(electreEtat.selection) : '<div class="electre-invite">👆 Cliquez sur une commune pour voir son affectation et ses relations avec les profils.</div>';
    document.querySelectorAll('#electre-resume details, #electre-fiche details').forEach((d, k) => { if (ouvert[k]) d.open = true; });
}

function electreSelectionner(nom) {
    electreEtat.selection = nom;
    electreRedessiner(false);
    // panneau de gauche, volet « Valeurs d'une commune » : même commune (sans effacer des curseurs en cours si elle y est déjà)
    const liste = document.getElementById('communeSelect');
    if (liste && liste.value !== nom && typeof afficherCommune === 'function') { liste.value = nom; afficherCommune(nom); }
}

// Appelé par script.js quand les indicateurs ou p_k changent (curseurs du panneau commune)
function electreRafraichir() { if (electreInitialise) electreRedessiner(true); }

function electreMajLambda(valeur) {
    electreEtat.lambda = valeur;
    document.getElementById('electre-lambda-val').textContent = electreFmt(valeur);
}

// Boutons « par rapport à la Corse / à la France », question du titre et mention « analyse de sensibilité » : suivent la configuration en cours.
// Une configuration de sensibilité coche le bouton de son type de repères (corses ou nationaux) et le dit à côté.
function electreMajReferentiel() {
    const cfg = electreCfg(), ref = electreRef(cfg), refs = electreParams.referentiels || {};
    document.querySelectorAll('input[name="electre-referentiel"]').forEach(r => { r.checked = r.value === ref.cle; });
    const q = document.getElementById('electre-question');
    if (q && refs[ref.cle]) q.textContent = refs[ref.cle].question;
    const note = document.getElementById('electre-sensibilite');
    if (note) {
        note.hidden = !!cfg.referentiel && !cfg.modifiee;
        note.textContent = [cfg.referentiel ? '' : `analyse de sensibilité : ${cfg.libelle}`, cfg.modifiee ? 'paramètres modifiés' : ''].filter(Boolean).join(' · ');
    }
}

// ---------- Panneau de gauche : réglage des paramètres (poids, profils, seuils) ----------
// electreEtat.reglages ne contient que ce que l'utilisateur a changé ; null = valeurs de la configuration.

const ELECTRE_DIMENSIONS = { Opp: 'Opportunités', Cho: 'Choix', Vec: 'Vécu' };
const electreConfigOrigine = () => electreParams.configurations[electreEtat.configuration];
const electrePoidsOrigine = () => Object.fromEntries(electrePoids(electreParams, electreConfigOrigine()).map((w, j) => [electreParams.criteres[j].cle, 100 * w]));
const electreMemes = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const electreArrondi = x => String(Number(Number(x).toPrecision(5)));

// Applique les réglages : revenus aux valeurs d'origine, ils ne comptent plus comme modifiés
function electreAppliquerReglages() {
    const r = electreEtat.reglages, o = electreConfigOrigine();
    if (r.poids && electreMemes(r.poids, electrePoidsOrigine())) r.poids = null;
    if (r.profils && electreMemes(r.profils, o.profils)) r.profils = null;
    if (r.seuils && electreMemes(r.seuils, o.seuils)) r.seuils = null;
    electreMajReferentiel();
    electreMajParametres();
    electreRedessiner(true);
}

function electreErreurReglage(texte) {
    const e = document.getElementById('electre-param-erreur');
    e.textContent = texte; e.hidden = !texte;
}

// Construit les champs (au choix d'une configuration ou à la réinitialisation)
function electreRemplirParametres() {
    const zonePoids = document.getElementById('electre-poids'), zoneProfils = document.getElementById('electre-profils');
    if (!zonePoids || !zoneProfils) return;
    const crit = electreParams.criteres, dims = [...new Set(crit.map(c => c.dimension))];
    zonePoids.innerHTML = dims.map(d => `<div class="electre-param-ligne electre-param-dim"><label for="electre-poids-${d}">${electreEch(ELECTRE_DIMENSIONS[d] || d)}</label>` +
        `<input type="range" id="electre-poids-${d}" data-dimension="${d}" min="0" max="100" step="1"><output data-part-dimension="${d}"></output></div>`).join('') +
        `<details class="electre-param-plus"><summary>Poids de chaque critère</summary>${crit.map(c => `<div class="electre-param-ligne"><label for="electre-poids-${c.cle}">${electreEch(c.cle)} · ${electreEch(c.nom)}</label>` +
            `<input type="number" id="electre-poids-${c.cle}" data-critere="${c.cle}" min="0" max="100" step="any"><output data-part-critere="${c.cle}"></output></div>`).join('')}</details>`;
    zoneProfils.innerHTML = `<table class="electre-table electre-param-profils"><tr><th>Critère</th>${[0, 1, 2].map(h => `<th>${electreNomB(h)}</th>`).join('')}</tr>${crit.map(c => `<tr><td>${electreEch(c.cle)} · ${electreEch(c.nom)}</td>` +
        `${[0, 1, 2].map(h => `<td><input type="number" step="any" data-profil="${c.cle}" data-h="${h}" aria-label="${electreEch(c.nom)}, ${electreNomB(h)}"></td>`).join('')}</tr>`).join('')}</table>`;
    electreMajParametres();
}

// Met les champs et les libellés à jour des réglages en cours
function electreMajParametres() {
    const zone = document.getElementById('electre-parametres');
    if (!zone || !document.getElementById('electre-poids')) return;
    const cfg = electreCfg(), crit = electreParams.criteres, w = electrePoids(electreParams, cfg), brut = electreEtat.reglages.poids || electrePoidsOrigine();
    const ecrire = (el, v) => { if (el && el !== document.activeElement) el.value = v; };       // on ne réécrit pas le champ en cours de saisie
    for (const [id, cle] of [['electre-q', 'q_frac'], ['electre-p', 'p_frac'], ['electre-v', 'v_frac']]) {
        document.getElementById(id).value = cfg.seuils[cle];
        document.getElementById(`${id}-val`).textContent = electreFmt(cfg.seuils[cle]);
    }
    document.getElementById('electre-v').disabled = !electreEtat.veto;
    for (const d of new Set(crit.map(c => c.dimension))) {
        const cles = crit.filter(c => c.dimension === d).map(c => c.cle);
        document.getElementById(`electre-poids-${d}`).value = cles.reduce((s, k) => s + brut[k], 0);
        zone.querySelector(`[data-part-dimension="${d}"]`).textContent = electrePct(crit.reduce((s, c, j) => s + (c.dimension === d ? w[j] : 0), 0), 1);
    }
    crit.forEach((c, j) => {
        ecrire(zone.querySelector(`[data-critere="${c.cle}"]`), electreArrondi(brut[c.cle]));
        zone.querySelector(`[data-part-critere="${c.cle}"]`).textContent = electrePct(w[j], 1);
        [0, 1, 2].forEach(h => ecrire(zone.querySelector(`[data-profil="${c.cle}"][data-h="${h}"]`), electreArrondi(cfg.profils[c.cle][h])));
    });
    const lamModifie = Math.abs(electreEtat.lambda - cfg.lambda.defaut) > 1e-9 || electreEtat.veto;
    document.getElementById('electre-param-etat').textContent = cfg.modifiee || lamModifie ? 'Paramètres modifiés' : 'Paramètres d\'origine';
    document.getElementById('electre-reinitialiser').disabled = !(cfg.modifiee || lamModifie);
    const sep = electreSeparation(electrePreparer(electreParams, electreOptions()), crit);
    document.getElementById('electre-separation').textContent = sep.length
        ? `Condition de séparation non respectée sur ${[...new Set(sep.map(v => v.cle))].join(', ')} : deux profils y sont trop proches par rapport à p.`
        : 'Condition de séparation respectée sur tous les critères.';
}

function electreReglerSeuil(cle, valeur) {
    const s = { ...electreCfg().seuils, [cle]: valeur };
    // q ≤ p ≤ v : le seuil bougé pousse ses voisins
    if (cle === 'q_frac') s.p_frac = Math.max(s.p_frac, s.q_frac);
    if (cle === 'p_frac') s.q_frac = Math.min(s.q_frac, s.p_frac);
    if (cle === 'v_frac') { s.p_frac = Math.min(s.p_frac, s.v_frac); s.q_frac = Math.min(s.q_frac, s.p_frac); }
    s.v_frac = Math.max(s.v_frac, s.p_frac);
    electreEtat.reglages.seuils = s;
    electreErreurReglage('');
    electreAppliquerReglages();
}

// Poids bruts (le total n'a pas à faire 100 : electreConfig les ramène à 1). dimension : ses critères gardent leurs proportions (parts égales s'ils étaient tous à 0)
function electreReglerPoids({ dimension, critere }, valeur) {
    const brut = { ...(electreEtat.reglages.poids || electrePoidsOrigine()) };
    if (!isFinite(valeur) || valeur < 0) { electreErreurReglage('Un poids doit être un nombre positif ou nul.'); return; }
    if (dimension) {
        const cles = electreParams.criteres.filter(c => c.dimension === dimension).map(c => c.cle), total = cles.reduce((s, k) => s + brut[k], 0);
        for (const k of cles) brut[k] = total > 0 ? brut[k] * valeur / total : valeur / cles.length;
    } else brut[critere] = valeur;
    if (!(Object.values(brut).reduce((s, x) => s + x, 0) > 0)) { electreErreurReglage('Au moins un poids doit être supérieur à 0.'); electreMajParametres(); return; }
    electreEtat.reglages.poids = brut;
    electreErreurReglage('');
    electreAppliquerReglages();
}

function electreReglerProfil(cle, h, valeur) {
    const b = [...electreCfg().profils[cle]];
    b[h] = valeur;
    if (!isFinite(valeur) || !(b[0] <= b[1] && b[1] <= b[2])) { electreErreurReglage(`${cle} : il faut b₁ ≤ b₂ ≤ b₃. La valeur saisie n'est pas prise en compte.`); return false; }
    electreEtat.reglages.profils = { ...electreCfg().profils, [cle]: b };
    electreErreurReglage('');
    electreAppliquerReglages();
    return true;
}

function electreReinitialiserParametres() {
    electreEtat.veto = false;
    document.getElementById('electre-veto').checked = false;
    electreErreurReglage('');
    electreChoisirConfiguration(electreEtat.configuration);
    electreRedessiner(true);
}

// Volet affiché dans le panneau de gauche : « parametres » (ELECTRE) ou « commune » (valeurs des indicateurs)
function electreChoisirVolet(volet) {
    document.body.setAttribute('data-electre-volet', volet);
    document.querySelectorAll('.electre-volet').forEach(b => b.setAttribute('aria-selected', String(b.dataset.electreVolet === volet)));
}

function electreBrancherParametres() {
    const zone = document.getElementById('electre-parametres');
    if (!zone) return;
    zone.addEventListener('input', e => {
        const t = e.target;
        if (t.dataset.seuil) electreReglerSeuil(t.dataset.seuil, Number(t.value));
        else if (t.dataset.dimension) electreReglerPoids({ dimension: t.dataset.dimension }, Number(t.value));
    });
    // nombres saisis au clavier : pris en compte à la validation du champ, pas à chaque touche
    zone.addEventListener('change', e => {
        const t = e.target, nombre = t.value === '' ? NaN : Number(t.value);
        let ok = true;
        if (t.dataset.critere) { electreReglerPoids({ critere: t.dataset.critere }, nombre); }
        else if (t.dataset.profil) ok = electreReglerProfil(t.dataset.profil, Number(t.dataset.h), nombre);
        else return;
        if (!ok || t.value === '') { t.blur(); electreMajParametres(); }
    });
    document.getElementById('electre-reinitialiser').addEventListener('click', electreReinitialiserParametres);
}

// Change de configuration (profils et seuils) : le curseur reprend la plage et le lambda par défaut de la configuration
function electreChoisirConfiguration(cle) {
    electreEtat.configuration = cle;
    electreEtat.reglages = { poids: null, profils: null, seuils: null };       // les réglages manuels portent sur les valeurs de la configuration : on repart des siennes
    const lam = electreCfg().lambda, curseur = document.getElementById('electre-lambda');
    curseur.min = lam.min; curseur.max = 1; curseur.step = lam.pas; curseur.value = lam.defaut;
    electreMajLambda(lam.defaut);
    const choix = document.getElementById('electre-config');
    if (choix && choix.value !== cle) choix.value = cle;
    if (choix) choix.title = electreCfg().libelle;       // libellé coupé dans le menu
    electreRemplirParametres();
    electreMajReferentiel();
}

// Boutons « par rapport à la Corse / à la France » : configuration du référentiel choisi
function electreChoisirReferentiel(nom) {
    electreErreurReglage('');
    electreChoisirConfiguration(electreConfigReferentiel(electreParams, nom));
    electreRedessiner(true);
}

async function initialiserOngletElectre() {
    if (electreEnCours) return;
    if (electreInitialise) { setTimeout(() => { electreCarte.invalidateSize(); }, 100); return; }
    if (typeof communeJson === 'undefined' || !communeJson || !communeJson.features || typeof indicateursCommune === 'undefined' || !Object.keys(indicateursCommune).length) {          // appli pas encore chargée : on réessaie
        setTimeout(() => { if (document.getElementById('electretab').classList.contains('active')) initialiserOngletElectre(); }, 400);
        return;
    }
    electreEnCours = true;
    try {
        const r = await fetch(BASE_PATH + 'electre_tri_parametres.json?v=20261120a');
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        electreParams = await r.json();
    } catch (e) {
        console.warn('ELECTRE TRI : paramètres non chargés', e);
        document.getElementById('electre-resume').textContent = 'Paramètres d\'ELECTRE TRI indisponibles.';
        electreEnCours = false;
        return;
    }
    electreInitialise = true;
    electreEnCours = false;
    const curseur = document.getElementById('electre-lambda');
    const choix = document.getElementById('electre-config');
    const refs = electreParams.referentiels || {};
    const libelleOption = c => (c.referentiel && refs[c.referentiel] ? `${refs[c.referentiel].libelle[0].toUpperCase()}${refs[c.referentiel].libelle.slice(1)} : ${c.libelle}` : c.libelle);
    choix.innerHTML = Object.entries(electreParams.configurations).map(([cle, c]) => `<option value="${electreEch(cle)}" title="${electreEch(c.description)}">${electreEch(libelleOption(c))}</option>`).join('');
    choix.value = electreParams.configuration_defaut;
    electreChoisirConfiguration(electreParams.configuration_defaut);
    // zoomDelta 0,5 : avec 0,1, chaque clic sur + ou - ne bougeait que d'un dixième de niveau et les clics pendant l'animation étaient perdus (on croyait ne plus pouvoir dézoomer) ;
    // minZoom : on ne dézoome pas jusqu'au monde entier
    electreCarte = L.map(document.getElementById('map-electre'), { center: [42.0, 9.0], zoom: 7.6, zoomSnap: 0.1, zoomDelta: 0.5, minZoom: 6, attributionControl: false });
    // la carte suit sa place à l'écran (fenêtre redimensionnée, panneau qui change) : sinon Leaflet garde l'ancienne taille et une partie de la carte ne répond plus
    if (typeof ResizeObserver !== 'undefined') new ResizeObserver(() => electreCarte.invalidateSize({ animate: false })).observe(document.getElementById('map-electre'));
    electreCarte.getContainer().style.backgroundColor = '#ffffff';
    electreCalculer();
    electreCouche = L.geoJSON(communeJson, {
        style: f => electreStyle(f.properties.nom),
        onEachFeature: (f, layer) => {
            layer._electreNom = f.properties.nom;
            layer.bindTooltip(electreInfobulle(f.properties.nom), { sticky: true });
            layer.on('click', () => electreSelectionner(f.properties.nom));
        },
    }).addTo(electreCarte);
    curseur.addEventListener('input', () => { electreMajLambda(Number(curseur.value)); electreMajParametres(); electreRedessiner(true); });
    electreBrancherParametres();
    document.getElementById('electre-carte').addEventListener('change', function () { electreEtat.carte = this.value; electreRedessiner(false); });
    document.getElementById('electre-veto').addEventListener('change', function () { electreEtat.veto = this.checked; electreMajParametres(); electreRedessiner(true); });
    choix.addEventListener('change', function () { electreErreurReglage(''); electreChoisirConfiguration(this.value); electreRedessiner(true); });
    document.querySelectorAll('input[name="electre-referentiel"]').forEach(r => r.addEventListener('change', function () { if (this.checked) electreChoisirReferentiel(this.value); }));
    electreRedessiner(false);
    electreCalculerStabilite();
    setTimeout(() => { electreCarte.invalidateSize(); electreCarte.fitBounds(electreCouche.getBounds(), { paddingTopLeft: [8, 56], paddingBottomRight: [8, 8], animate: false }); }, 150);
}

// Ouverture de l'onglet : l'initialisation est déclenchée ici (comme pour l'Évolution) ; le panneau de gauche y montre les paramètres
if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
    document.addEventListener('DOMContentLoaded', () => {
        const boutonComment = document.getElementById('electre-bouton-comment'), fenetreComment = document.getElementById('electre-comment');
        if (boutonComment && fenetreComment) {
            boutonComment.addEventListener('click', e => { e.stopPropagation(); electreBasculerComment(); });
            fenetreComment.addEventListener('click', e => { if (e.target.closest('#electre-comment-fermer')) electreBasculerComment(false); });
            document.addEventListener('click', e => { if (!fenetreComment.hidden && !e.target.closest('.electre-comment-zone')) electreBasculerComment(false); });
            document.addEventListener('keydown', e => { if (e.key === 'Escape' && !fenetreComment.hidden) { electreBasculerComment(false); boutonComment.focus(); } });
        }
        document.querySelectorAll('.electre-volet').forEach(b => b.addEventListener('click', () => electreChoisirVolet(b.dataset.electreVolet)));
        electreChoisirVolet('parametres');
        // commune choisie dans la liste du panneau : l'onglet ELECTRE TRI la sélectionne aussi
        const valider = document.getElementById('validerCommune');
        if (valider) valider.addEventListener('click', () => {
            const nom = document.getElementById('communeSelect').value;
            if (electreInitialise && electreIndex(nom) >= 0) electreSelectionner(nom);
        });
        document.querySelectorAll('.tab-button').forEach(b => b.addEventListener('click', () => {
            const ici = b.getAttribute('data-tab') === 'electretab';
            if (!ici && fenetreComment) electreBasculerComment(false);
            document.body.classList.toggle('mode-electre', ici);
            if (ici && !(typeof echelleEstEPCI === 'function' && echelleEstEPCI())) setTimeout(initialiserOngletElectre, 0);       // à l'échelle EPCI : bandeau, pas de calcul
            setTimeout(() => { window.dispatchEvent(new Event('resize')); if (electreCarte) electreCarte.invalidateSize(); }, 150);
        }));
    });
}

if (typeof module !== 'undefined' && module.exports) {
    module.exports = {
        electreConfig, electreConfigReferentiel, electreAjuster, electrePreparer, electreOrienter, electreConcordance, electreDiscordance, electreCredibilite, electreComparer, electreClasser, electreDetail,
        electrePrng, electreGamma, electreDirichlet, electreStabilite, electreSeparation, electreRelation, electreCommentHtml,
    };
}
