// Onglet « ELECTRE TRI » : chaque commune est rangée dans l'une de 4 classes ordonnées en la comparant à 3 profils (limites de classes). Méthode non compensatoire : une commune passe un profil
// si une majorité pondérée d'indicateurs (niveau de coupe lambda) le passe ; un veto optionnel empêche un indicateur très mauvais d'être compensé.
// Deux référentiels, choisis par les boutons « par rapport à la Corse / par rapport à la France » (bloc « referentiels » de electre_tri_parametres.json, décision du 2026-11-20) :
//   Corse, par défaut : corse_p30_50_70_betti_corse (percentiles 30-50-70 des 360 communes corses, Cho1 = 1 « pas de quartier prioritaire », poids de Betti de l'indice, q et p sur l'écart interquartile corse, lambda calé sur la Corse) ;
//   France : p20_50_80_betti_france_p1p99 (percentiles 20-50-80 de la France métropolitaine, Cho1 par terciles, poids de Betti France P1-P99 ; le défaut jusqu'au 2026-11-20).
// Les autres configurations (menu « Réglages ») sont des analyses de sensibilité, dont v2 et cho1_haut_seul à seuils propres à chaque profil : p = min(0,30 x écart interquartile ; moitié du plus petit écart avec les profils voisins), q = p / 3.
// Paramètres : electre_tri_parametres.json (produit par Code/Python/construire_electre_tri.py, qui contient l'implémentation de référence utilisée par les tests).
// Les indicateurs sont ceux de l'appli (indicateursCommune, curseurs compris) : l'onglet se recalcule quand on modifie une commune. Ne remplace pas l'indice : lecture complémentaire.
// Chargé avant script.js ; les globales de script.js (indicateursCommune, communeJson, indiceFinale, seuilsJenks, formaterValeur…) ne sont lues qu'à l'appel.

// ---------- Calcul (fonctions pures) ----------

const mode0 = cfg => cfg.seuils_mode ?? (cfg.seuils_par_profil ? 'par_profil' : 'constants');
const profilNom0 = cfg => cfg.noms_profils || ['Q1 national', 'Médiane nationale', 'Q3 national'];

// Configuration choisie (options.configuration, sinon celle par défaut du fichier)
const electreConfig = (params, options = {}) => params.configurations[options.configuration ?? params.configuration_defaut];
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
// Vocabulaire pour le décideur : règle pessimiste = « vue prudente » (la classe que la commune mérite à coup sûr), règle optimiste = « vue favorable » (la meilleure classe plausible).
// Quand les deux diffèrent, la commune a un « profil contrasté » : forte sur certains indicateurs, faible sur d'autres, ni clairement au-dessus ni clairement en dessous du niveau national.

const electreEch = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const electreFmt = (x, d = 2) => Number(x).toLocaleString('fr-FR', { minimumFractionDigits: d, maximumFractionDigits: d });
const electrePct = (x, d = 0) => `${electreFmt(100 * x, d)} %`;

let electreParams = null;
let electreCarte = null;
let electreCouche = null;
let electreInitialise = false;
let electreEnCours = false;
// État : réglages choisis par l'utilisateur et résultats par commune (indexés comme electreEtat.noms)
const electreEtat = { configuration: null, lambda: null, veto: false, opp2Inverse: false, carte: 'pessimiste', selection: null, noms: [], pess: [], opt: [], stab: null, modale: null, minuteur: null };

const ELECTRE_COULEURS_INCOMPARABLE = ['#e5e5e5', '#9e9ac8', '#54278f'];             // 0, 1 ou 2 classes d'écart entre les deux règles
const ELECTRE_COULEURS_STABILITE = [[0.5, '#edf8e9'], [0.7, '#bae4b3'], [0.85, '#74c476'], [1.01, '#238b45']];
const ELECTRE_LIB_STABILITE = ['fragile (moins de 50 %)', 'moyenne (50 à 70 %)', 'bonne (70 à 85 %)', 'très bonne (85 % et plus)'];
const ELECTRE_FORCES_MAX = 4;

const electreOptions = () => ({ configuration: electreEtat.configuration, vetoActif: electreEtat.veto, opp2Inverse: electreEtat.opp2Inverse });
const electreCfg = () => electreConfig(electreParams, electreOptions());
// Classes et référentiel de la configuration : la configuration « repères corses » a ses propres libellés et un calibrage sur les 360 communes corses (pas de comparaison à la France)
const electreClasses = () => (electreCfg().classes || electreParams.classes);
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
    }, 30);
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
    return `<strong>${electreEch(nom)}</strong><br>${p === o ? p : `${p} (vue prudente)<br>${o} (vue favorable)`}`;
}

function electreLegende() {
    const pastille = c => `<i style="background:${c}"></i>`;
    const mode = electreEtat.carte;
    let titre, lignes;
    if (mode === 'pessimiste' || mode === 'optimiste') {
        titre = mode === 'pessimiste' ? 'Situation, vue prudente' : 'Situation, vue favorable';
        lignes = electreClasses().map(c => `<div class="electre-classe">${pastille(c.couleur)}${electreEch(c.libelle)}</div>`);
    } else if (mode === 'incomparable') {
        titre = 'Profil contrasté ?';
        lignes = ['non : les deux vues concordent', 'un peu : 1 classe d\'écart', 'très : 2 classes d\'écart ou plus'].map((l, k) => `<div class="electre-classe">${pastille(ELECTRE_COULEURS_INCOMPARABLE[k])}${l}</div>`);
    } else {
        titre = 'Fiabilité du classement';
        lignes = ELECTRE_COULEURS_STABILITE.map(([, c], k) => `<div class="electre-classe">${pastille(c)}${ELECTRE_LIB_STABILITE[k]}</div>`);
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
    const H = electreClasses().length, ref = electreRef();
    const valides = electreEtat.pess.map((p, i) => ({ p, o: electreEtat.opt[i] })).filter(x => x.p !== null);
    const n = valides.length;
    const cp = new Array(H).fill(0), co = new Array(H).fill(0);
    valides.forEach(({ p, o }) => { cp[p]++; co[o]++; });
    const contrastees = valides.filter(({ p, o }) => p !== o).length;
    const calRef = ref.cal;
    const cal = (electreEtat.veto ? calRef.resultats_veto : calRef.resultats).find(r => Math.abs(r.lambda - electreEtat.lambda) <= 0.025);
    const france = cal && !ref.corse ? cal.pessimiste.map(x => x / 100) : null;           // repères corses : pas de barre France (la Corse est sa propre référence)
    const nivNational = (arr) => arr[2] + arr[3];
    let html = `<h4>${ref.corse ? 'Les communes corses comparées entre elles' : 'Les communes corses face au niveau national'}</h4><div class="electre-barres">${electreBarreHtml('Corse', cp, n, true)}` +
        (france ? electreBarreHtml('France', france, 1, false) : '') + `</div>`;
    html += ref.corse
        ? `<ul class="electre-lead"><li><strong>${cp[0]}</strong> communes sont parmi les moins bien placées de Corse et <strong>${cp[3]}</strong> parmi les mieux placées <span class="electre-petit">(vue prudente)</span>.</li>` +
          `<li><strong>${nivNational(cp)}</strong> communes sont au-dessus du niveau médian corse en vue prudente, <strong>${nivNational(co)}</strong> en vue favorable.</li>`
        : `<ul class="electre-lead"><li><strong>${electrePct(cp[0] / n)}</strong> des communes corses sont nettement sous le niveau national` +
        `${france ? `, contre ${electrePct(france[0])} des communes françaises` : ''} <span class="electre-petit">(vue prudente)</span>.</li>` +
        `<li><strong>${nivNational(cp)}</strong> communes atteignent le niveau national ou plus en vue prudente, <strong>${nivNational(co)}</strong> en vue favorable.</li>`;
    html += `<li><strong>${contrastees}</strong> communes ont un profil contrasté : leur classe dépend du point de vue.</li></ul>`;
    // pour aller plus loin : croisement avec l'indice actuel, fiabilité d'ensemble, lecture des deux vues (replié)
    const ndj = (typeof seuilsJenks !== 'undefined' && seuilsJenks.oppchovec) ? seuilsJenks.oppchovec.length - 1 : 0;
    let croise = '';
    if (ndj) {
        const m = Array.from({ length: H }, () => new Array(ndj).fill(0));
        electreEtat.noms.forEach((nom, i) => { const j = electreClasseJenks(nom); if (j !== null && electreEtat.pess[i] !== null) m[electreEtat.pess[i]][j]++; });
        croise = `<h5>Comparé aux classes de l'indice actuel (Jenks, 1 = la plus basse)</h5><table class="electre-table electre-croise"><tr><th>ELECTRE TRI (vue prudente)</th>${Array.from({ length: ndj }, (_, j) => `<th>${j + 1}</th>`).join('')}</tr>` +
            electreClasses().map((c, h) => `<tr><td>${electreEch(c.court)}</td>${m[h].map(x => `<td>${x || '·'}</td>`).join('')}</tr>`).join('') + `</table>` +
            `<div class="electre-petit">Deux lectures liées mais pas identiques : l'indice classe les communes entre elles, ELECTRE TRI les compare à des repères ${ref.corse ? 'corses' : 'nationaux'} et ne laisse pas un point très fort compenser un point très faible.</div>`;
    }
    const stab = electreEtat.stab ? `Fiabilité médiane du classement : <strong>${electrePct([...electreEtat.stab].sort((a, b) => a - b)[Math.floor(n / 2)])}</strong> des tirages redonnent la même classe.` : 'Fiabilité : calcul en cours…';
    html += `<details class="electre-plus"><summary>Pour aller plus loin</summary>` +
        `<div class="electre-petit">${stab}</div>${croise}` +
        `<div class="electre-petit">Profils : ${electreEch(electreCfg().libelle.toLowerCase())}, d'après les ${calRef.communes.toLocaleString('fr-FR')} ${ref.population} (indicateur par indicateur). Niveau de coupe λ = ${electreFmt(electreEtat.lambda)} : ` +
        `${ref.corse ? 'calé sur les communes corses elles-mêmes.' : cal ? `avec ce réglage la France se répartit ${cal.pessimiste.map(x => electreFmt(x, 0) + ' %').join(' / ')}.` : 'hors de la plage calibrée sur la France (0,50 à 0,85).'}</div>` +
        `<div class="electre-petit">Repères, poids, seuils et sources de chaque indicateur : bouton « Comment ça marche ? » en haut.</div></details>`;
    return html;
}

// Échelle des 4 classes avec la fourchette de la commune : de la vue prudente à la vue favorable
function electreEchelleHtml(pess, opt) {
    const segments = electreClasses().map((c, h) => {
        const dedans = h >= pess && h <= opt;
        const etiquette = pess === opt ? (h === pess ? 'classe sûre' : '') : h === pess ? 'vue prudente' : h === opt ? 'vue favorable' : '';
        return `<div class="electre-marche${dedans ? ' dedans' : ''}" style="--c:${c.couleur}" title="${electreEch(c.libelle)}"><span class="electre-marche-nom">${electreEch(c.court)}</span><span class="electre-marche-note">${etiquette}</span></div>`;
    }).join('');
    return `<div class="electre-echelle" role="img" aria-label="Classe de la commune : de ${electreEch(electreClasseInfo(pess).libelle)} à ${electreEch(electreClasseInfo(opt).libelle)}">${segments}</div>`;
}

function electreJaugeHtml(position, valeurTexte, titre) {
    const c = electreClasseInfo(position).couleur;
    const cases = [0, 1, 2, 3].map(k => `<i class="electre-case${k <= position ? ' pleine' : ''}" style="--c:${c}"></i>`).join('');
    return `<span class="electre-jauge" title="${electreEch(titre)}" role="img" aria-label="${electreEch(electreClasseInfo(position).libelle)} : ${electreEch(valeurTexte)}">${cases}</span>`;
}

function electreCommuneHtml(nom) {
    const i = electreIndex(nom), val = electreValeurs(nom);
    if (i < 0 || !val) return `<span class="electre-petit">Données introuvables pour ${electreEch(nom)}.</span>`;
    const d = electreDetail(val, electreParams, electreOptions(), electreEtat.lambda), crit = electreParams.criteres, prm = d.prm, cfg = electreCfg(), profilCourt = cfg.noms_profils_courts || ['Q1', 'médiane', 'Q3'];
    const meta = typeof META_INDICATEURS !== 'undefined' ? META_INDICATEURS : {};
    const fmtVal = (c, x) => (typeof formaterValeur === 'function' && meta[c.indicateur] ? formaterValeur(meta[c.indicateur], x) : electreFmt(x, 2));
    const fmtNum = (c, x) => electreFmt(x * ((meta[c.indicateur] && meta[c.indicateur].facteur) || 1), meta[c.indicateur] ? meta[c.indicateur].decimales : 2);          // sans unité : elle est donnée avec la valeur
    const cp = electreClasseInfo(d.pess), co = electreClasseInfo(d.opt);
    // verdict en une phrase
    const verdict = d.pess === d.opt ? `Classe sûre : <strong>${electreEch(cp.libelle)}</strong>.` : `Entre <strong>« ${electreEch(cp.court)} »</strong> (vue prudente) et <strong>« ${electreEch(co.court)} »</strong> (vue favorable) : profil contrasté.`;
    let fiab = '<span class="electre-petit">Fiabilité : calcul en cours…</span>';
    if (electreEtat.stab) { const f = electreFiabilite(electreEtat.stab[i]); fiab = `<span class="electre-fiab electre-fiab-${f.niveau}">Fiabilité du classement : ${f.mot}</span> <span class="electre-petit">(${electrePct(electreEtat.stab[i])} des tirages)</span>`; }
    // points forts (au niveau national ou au-dessus) et points faibles (sous le premier quartile national), les plus lourds d'abord
    const lignes = crit.map((c, j) => ({ c, j, pos: d.position[j] }));
    const forts = lignes.filter(x => x.pos >= 2).sort((a, b) => b.pos - a.pos || prm.w[b.j] - prm.w[a.j]);
    const faibles = lignes.filter(x => x.pos === 0).sort((a, b) => prm.w[b.j] - prm.w[a.j]);
    const puces = (liste, classe) => (liste.length ? liste.slice(0, ELECTRE_FORCES_MAX).map(x => `<span class="electre-pt ${classe}" title="${electreEch(x.c.capacite)}">${electreEch(classe === 'fort' && x.c.cle === 'Cho1' ? 'Pas de quartier prioritaire' : x.c.nom)}</span>`).join('') +
        (liste.length > ELECTRE_FORCES_MAX ? `<span class="electre-petit"> +${liste.length - ELECTRE_FORCES_MAX} autres</span>` : '') : '<span class="electre-petit">aucun</span>');
    // jauges : position de chaque indicateur par rapport aux quartiles nationaux
    const jauges = crit.map((c, j) => `<div class="electre-ligne-jauge"><span class="electre-ind" title="${electreEch(c.capacite)}">${electreEch(c.nom)}</span>` +
        `${electreJaugeHtml(d.position[j], fmtVal(c, val[j]), `${c.nom} : ${fmtVal(c, val[j])} (${electreRef(cfg).nom} : ${cfg.profils[c.cle].map((x, h) => `${profilCourt[h]} ${fmtNum(c, x)}`).join(', ')})`)}` +
        `<span class="electre-val">${fmtVal(c, val[j])}</span></div>`).join('');
    // détail du calcul (replié)
    const profilNom = cfg.noms_profils || ['Q1 national', 'Médiane nationale', 'Q3 national'];
    const lignesProfils = d.parProfil.map(({ h, ab, ba }) => {
        const ok = ab.sigma >= electreEtat.lambda - ELECTRE_TOLERANCE;
        return `<tr><td>${profilNom[h] || 'Profil ' + (h + 1)}</td><td>${electreFmt(ab.sigma)}</td><td>${electreFmt(ba.sigma)}</td><td>${ok ? '<span class="electre-ok">surclasse ✓</span>' : 'ne surclasse pas'}</td></tr>`;
    }).join('');
    const lignesInd = crit.map((c, j) => `<tr><td title="${electreEch(c.provenance)}">${electreEch(c.cle)} · ${electreEch(c.nom)}</td><td>${fmtVal(c, val[j])}</td>${cfg.profils[c.cle].map(x => `<td>${fmtNum(c, x)}</td>`).join('')}<td>${electreFmt(100 * prm.w[j], 1)} %</td></tr>`).join('');
    // seuils d'indifférence (q) et de préférence (p) de chaque profil : ils dépendent du profil dans les configurations à seuils par profil
    const fmtSeuil = (c, x) => electreFmt(x * ((meta[c.indicateur] && meta[c.indicateur].facteur) || 1), (meta[c.indicateur] ? meta[c.indicateur].decimales : 2) + 1);
    const lignesSeuils = crit.map((c, j) => `<tr><td>${electreEch(c.nom)}</td>${prm.profils.map((b, h) => `<td>${fmtSeuil(c, prm.q[h][j])} / ${fmtSeuil(c, prm.p[h][j])}</td>`).join('')}</tr>`).join('');
    let retient = '';
    if (d.pess < prm.H) {
        const h = d.pess, ab = d.parProfil[h].ab;
        const pen = crit.map((c, j) => ({ nom: c.nom, perte: prm.w[j] * (1 - ab.c[j]), veto: ab.d[j] > ab.concordance })).filter(x => x.perte > 1e-9).sort((x, y) => y.perte - x.perte).slice(0, 3);
        retient = `<div class="electre-petit">Pour passer à « ${electreEch(electreClasseInfo(h + 1).court)} » (vue prudente), il lui manque ${electreFmt(Math.max(0, electreEtat.lambda - ab.sigma))} de crédibilité face au ${profilNom[h].toLowerCase()}` +
            (pen.length ? ` ; ce qui la retient le plus : ${pen.map(x => `<strong>${electreEch(x.nom)}</strong> (−${electreFmt(x.perte, 3)}${x.veto ? ', veto' : ''})`).join(', ')}.` : '.') + '</div>';
    }
    const jenks = electreClasseJenks(nom);
    const indice = typeof indiceFinale !== 'undefined' && indiceFinale[nom] !== undefined ? `Indice actuel : ${electreFmt(indiceFinale[nom])} / 10${jenks !== null ? ` (classe de Jenks ${jenks + 1} sur 5)` : ''}.` : '';
    return `<h4>${electreEch(nom)}</h4>${electreEchelleHtml(d.pess, d.opt)}` +
        `<div class="electre-verdict">${verdict}</div><div class="electre-fiabilite">${fiab}</div>` +
        `<div class="electre-forces"><div><span class="electre-forces-titre electre-fort">▲ Points forts</span> ${puces(forts, 'fort')}</div>` +
        `<div><span class="electre-forces-titre electre-faible">▼ Points faibles</span> ${puces(faibles, 'faible')}</div></div>` +
        `<div class="electre-jauges"><div class="electre-petit">Chaque indicateur face à ${electreRef(cfg).lieu} : de 1 case (sous le premier profil : ${electreEch(profilNom0(cfg)[0])}) à 4 cases (au-dessus du dernier : ${electreEch(profilNom0(cfg)[2])}).</div>${jauges}</div>` +
        `<details class="electre-calcul"><summary>Voir le calcul</summary>` +
        `<table class="electre-table"><tr><th>Profil</th><th title="Crédibilité que la commune soit au moins aussi bonne que le profil">Commune ≥ profil</th><th title="Crédibilité que le profil soit au moins aussi bon que la commune">Profil ≥ commune</th><th>Résultat (λ = ${electreFmt(electreEtat.lambda)})</th></tr>${lignesProfils}</table>${retient}` +
        `<table class="electre-table"><tr><th>Indicateur</th><th>Valeur</th>${profilNom0(cfg).map((n, h) => `<th title="${electreEch(n)}">${electreEch(profilCourt[h])}</th>`).join('')}<th>Poids</th></tr>${lignesInd}</table>` +
        `<table class="electre-table electre-seuils"><tr><th title="q : seuil d'indifférence, p : seuil de préférence ; ${mode0(cfg) === 'constants' ? 'identiques pour tous les profils' : 'propres à chaque profil'}">Seuils q / p</th>${profilCourt.map(n => `<th>${electreEch(n)}</th>`).join('')}</tr>${lignesSeuils}</table>` +
        `<div class="electre-petit">${indice} ${profilCourt.join(', ')} : ${profilCourt[0] !== 'Q1' ? 'percentiles' : 'quartiles'} des ${electreRef(cfg).population} (mêmes unités que la valeur)` +
        `${cfg.cho1 === 'corse' ? ' ; sauf Quartiers prioritaires, dont les trois profils valent 1 (pas de quartier prioritaire : seules trois communes corses en ont un)' : cfg.cho1 === 'terciles' ? ' ; sauf Quartiers prioritaires, dont les trois profils sont les terciles des communes qui ont un quartier prioritaire puis 1 (pas de quartier)' : cfg.cho1 === 'haut_seul' ? ' ; sauf Quartiers prioritaires, dont les profils sont la pire valeur de France (deux fois) puis 1 (pas de quartier)' : ''}. ` +
        `${mode0(cfg) === 'par_profil' ? 'Seuils q et p : propres à chaque profil, p = le plus petit entre 0,30 écart interquartile et la moitié de l\'écart avec le profil voisin, q = p ÷ 3.'
            : mode0(cfg) === 'hybride' ? 'Seuils q et p : q = 0,10 et p = 0,30 écart interquartile, sauf pour les profils qui violent encore la condition de séparation (p = la moitié de l\'écart avec le profil voisin, q = p ÷ 3).'
            : `Seuils q et p : constants, q = 0,10 et p = 0,30 écart interquartile${electreRef(cfg).corse ? ' corse (Quartiers prioritaires : écart national des communes à quartier prioritaire)' : ''}.`}</div></details>`;
}

// ---------- « Comment ça marche ? » : explication détaillée, construite à partir des réglages en cours (configuration, λ, veto) pour ne jamais être périmée ----------
function electreCommentHtml() {
    const cfg = electreCfg(), crit = electreParams.criteres, prm = electrePreparer(electreParams, electreOptions()), H = prm.H;
    const noms = cfg.noms_profils || profilNom0(cfg), courts = cfg.noms_profils_courts || ['Q1', 'Médiane', 'Q3'];
    const fmt = x => Number(x).toLocaleString('fr-FR', { maximumFractionDigits: Math.abs(x) >= 100 ? 0 : 3 });
    const ref = electreRef(cfg);
    const lam = electreEtat.lambda, constants = mode0(cfg) === 'constants', s = cfg.seuils, rob = cfg.robustesse, cal = ref.cal;
    const poidsDim = {};
    crit.forEach((c, j) => { poidsDim[c.dimension] = (poidsDim[c.dimension] || 0) + prm.w[j]; });
    const nomsDim = { Opp: 'Opportunités', Cho: 'Choix', Vec: 'Vécu' };
    const defaut = electreParams.configuration_defaut === electreEtat.configuration;
    const refLib = cfg.referentiel && electreParams.referentiels ? electreParams.referentiels[cfg.referentiel].libelle : null;
    const role = refLib ? ` (référentiel « ${electreEch(refLib)} »${defaut ? ', par défaut' : ''})` : defaut ? ' (configuration par défaut)' : ' (analyse de sensibilité)';
    const pctBas = (cfg.noms_profils_courts || [])[0];
    // exemple chiffré sur Opp4 : une commune un peu sous la médiane nationale
    const jx = Math.max(0, crit.findIndex(c => c.cle === 'Opp4')), cx = crit[jx], hMed = Math.floor(H / 2);
    const qx = prm.q[hMed][jx], px = prm.p[hMed][jx], retard = Math.round((qx + px) / 2 * 10) / 10, cEx = electreConcordance(-retard, 0, qx, px);
    const calLam = (electreEtat.veto ? cal.resultats_veto : cal.resultats).find(r => Math.abs(r.lambda - lam) <= 0.025);
    const violations = (cfg.violations_separation || []).map(v => `${electreEch(v.cle)} (${electreEch(courts[v.profil - 1] || '')} et ${electreEch(courts[v.profil] || '')})`);
    const lignesCrit = crit.map((c, j) => `<tr><td>${electreEch(c.cle)}</td><td>${electreEch(c.nom)}${c.capacite ? ` : ${electreEch(c.capacite)}` : ''}</td>` +
        `<td>${prm.sens[j] === 1 ? 'plus haut = mieux' : 'plus bas = mieux'}</td><td>${electrePct(prm.w[j], 1)}</td></tr>`).join('');
    const lignesProfils = crit.map((c, j) => `<tr><td>${electreEch(c.cle)} · ${electreEch(c.nom)}</td>${cfg.profils[c.cle].map(b => `<td>${fmt(b)}</td>`).join('')}` +
        `<td>${fmt(cfg.iqr[c.cle])}</td>${constants ? `<td>${fmt(prm.q[0][j])}</td><td>${fmt(prm.p[0][j])}</td>` : '<td colspan="2">selon le repère</td>'}</tr>`).join('');
    const classes = electreClasses().map(c => `<li><span class="electre-pastille" style="background:${c.couleur}"></span><strong>${electreEch(c.libelle)}</strong> : ${electreEch(c.description)}.</li>`).join('');
    return `<div class="electre-comment-tete"><h3>Comment ça marche ?</h3><button type="button" class="electre-comment-fermer" id="electre-comment-fermer" aria-label="Fermer">×</button></div>` +
        `<p class="electre-encadre">ELECTRE TRI range chaque commune dans l'une de ${H + 1} classes ordonnées en la comparant, indicateur par indicateur, à des <strong>repères ${ref.corse ? 'corses' : 'nationaux'}</strong>. ` +
        (ref.corse ? `Comme l'indice, cette configuration compare les communes corses entre elles, mais sans moyenne : un point très fort ne rattrape pas entièrement un point très faible. `
                   : `L'indice OppChoVec classe les communes corses entre elles ; ELECTRE TRI les situe par rapport à la France, et un point très fort ne rattrape pas entièrement un point très faible. `) +
        `Les chiffres ci-dessous sont ceux des réglages en cours : <strong>${electreEch(cfg.libelle)}</strong>${role}, λ = ${electreFmt(lam)}, veto ${electreEtat.veto ? 'activé' : 'désactivé'}.</p>` +
        `<p>Deux référentiels au choix (boutons en haut de l'onglet) : <strong>par rapport à la Corse</strong> (par défaut : repères tirés des 360 communes corses, comme l'indice) et ` +
        `<strong>par rapport à la France</strong> (repères tirés des communes de France métropolitaine). Ils ne répondent pas à la même question : le premier dit où une commune se situe parmi les communes corses, ` +
        `le second où elle se situe par rapport au pays.</p>` +

        `<h4>1. Dix indicateurs, chacun avec un poids</h4>` +
        `<p>Les indicateurs sont ceux de l'indice, avec les valeurs de l'appli (curseurs de simulation compris : l'onglet se recalcule quand on modifie une commune). ` +
        `Poids des dimensions : ${Object.entries(poidsDim).map(([d, x]) => `${nomsDim[d] || d} <strong>${electrePct(x, 1)}</strong>`).join(', ')}` +
        `${cfg.poids_libelle ? ` (${electreEch(cfg.poids_libelle)})` : ' (poids égaux entre dimensions)'} ; dans une dimension, le poids est partagé à égalité entre ses indicateurs.</p>` +
        `<div class="electre-table-defile"><table class="electre-table"><tr><th>Critère</th><th>Ce qu'il mesure</th><th>Sens</th><th>Poids</th></tr>${lignesCrit}</table></div>` +

        `<h4>2. ${H} repères ${ref.corse ? "corses" : "nationaux"}, ${H + 1} classes</h4>` +
        `<p>Pour chaque indicateur, les repères sont : ${noms.map(n => electreEch(n)).join(', ')}, calculés sur les ${cal.communes.toLocaleString('fr-FR')} ${ref.population} (chaque commune compte pour 1). ` +
        `Ils découpent l'échelle en ${H + 1} classes :</p><ul>${classes}</ul>` +
        (ref.corse && pctBas === 'P30' ? `<p class="electre-petit">Pourquoi les percentiles 30 et 70 plutôt que 20 et 80 : avec des repères corses aux percentiles 20 et 80, les classes extrêmes restent presque vides (moins de 5 % des communes corses chacune, quel que soit λ), ` +
            `car il faut être sous le percentile 20 sur des indicateurs qui pèsent ensemble plus de 30 % du vote, ce qui est rare quand les indicateurs sont peu liés entre eux. Les percentiles 20-50-80 corses restent dans le menu comme analyse de sensibilité.</p>` : '') +
        `<div class="electre-table-defile"><table class="electre-table electre-provenance"><tr><th>Critère</th>${courts.map(n => `<th>${electreEch(n)}</th>`).join('')}<th>Écart interquartile (${ref.nom})</th><th>q</th><th>p</th></tr>${lignesProfils}</table></div>` +
        (ref.corse ? `<p class="electre-petit">Cho1 (quartiers prioritaires) : seules Ajaccio, Bastia et Porto-Vecchio ont un quartier prioritaire ; les percentiles corses valent donc tous 1 (« pas de quartier prioritaire ») et l'écart interquartile corse est nul : l'écart de référence est celui des communes françaises qui ont un quartier (${fmt(cfg.iqr.Cho1)}).</p>`
                   : `<p class="electre-petit">Cho1 (quartiers prioritaires) : plus de 97 % des communes françaises n'en ont pas et valent 1 ; ses repères sont calculés sur les communes qui ont un quartier, et son écart de référence est l'écart interquartile de ces communes (${fmt(cfg.iqr.Cho1)}).</p>`) +

        `<h4>3. Le test indicateur par indicateur</h4>` +
        `<p>Pour chaque repère, on regarde si la commune l'atteint sur chaque indicateur. Un petit retard ne compte pas contre elle, un retard net compte pleinement, et entre les deux le jugement est progressif :</p>` +
        `<ul><li>retard inférieur à <strong>q</strong> (seuil d'indifférence${constants ? `, ${electreFmt(s.q_frac)} écart interquartile` : ''}) : indicateur <em>atteint</em> (1) ;</li>` +
        `<li>retard supérieur à <strong>p</strong> (seuil de préférence${constants ? `, ${electreFmt(s.p_frac)} écart interquartile` : ''}) : <em>pas atteint</em> (0) ;</li>` +
        `<li>entre les deux : une valeur entre 0 et 1, proportionnelle.</li></ul>` +
        (constants ? '' : `<p class="electre-petit">Dans cette configuration, q et p dépendent du repère : p est le plus petit de ${electreFmt(s.p_frac)} écart interquartile et de la moitié de l'écart avec le repère voisin, q = p × ${electreFmt(s.q_frac / s.p_frac)}.</p>`) +
        `<p class="electre-encadre">Exemple : pour ${electreEch(cx.cle)} (${electreEch(cx.nom)}), q = ${fmt(qx)} et p = ${fmt(px)} autour du repère « ${electreEch(noms[hMed])} ». ` +
        `Une commune ${fmt(retard)} sous ce repère compte pour <strong>${electreFmt(cEx)}</strong> : <span class="electre-formule">(p − retard) ÷ (p − q) = (${fmt(px)} − ${fmt(retard)}) ÷ (${fmt(px)} − ${fmt(qx)})</span>.</p>` +

        `<h4>4. Le vote pondéré et le niveau d'exigence λ</h4>` +
        `<p>Les dix résultats « votent » avec leurs poids : <span class="electre-formule">concordance = Σ poids × résultat</span>, entre 0 et 1. La commune <strong>dépasse le repère</strong> si ce vote atteint λ = <strong>${electreFmt(lam)}</strong>, ` +
        `c'est-à-dire si des indicateurs qui pèsent au moins ${electrePct(lam)} du total l'atteignent. Plus λ est élevé, plus il est difficile de monter de classe.` +
        `${cfg.lambda_provisoire ? ` La valeur par défaut (${electreFmt(cfg.lambda.defaut)}) est <strong>provisoire</strong> pour cette configuration : aucune valeur ne respecte la règle de choix (au moins 5 % des ${ref.corse ? 'communes corses' : 'communes françaises'} dans chaque classe, au plus 25 % de communes incomparables).`
            : ` La valeur par défaut (${electreFmt(cfg.lambda.defaut)}) est la plus élevée qui laisse au moins 5 % des ${ref.corse ? 'communes corses' : 'communes françaises'} dans chaque classe (vue prudente) et au plus 25 % de communes incomparables, sans veto.`}</p>` +
        `<p><strong>Veto</strong> (dans « Réglages », ${electreEtat.veto ? 'activé' : 'désactivé'}) : un indicateur en retard de plus de ${electreFmt(s.v_frac, 0)} écarts interquartiles sur un repère affaiblit le vote, jusqu'à bloquer le passage quel que soit le reste ` +
        `(<span class="electre-formule">crédibilité = concordance × Π (1 − discordance) ÷ (1 − concordance)</span>, sur les indicateurs dont la discordance dépasse la concordance).</p>` +

        `<h4>5. Deux vues : prudente et favorable</h4>` +
        `<ul><li><strong>Vue prudente</strong> (règle pessimiste) : on part du repère le plus haut et on descend ; la commune prend la classe juste au-dessus du premier repère qu'elle dépasse. C'est la classe qu'on peut affirmer.</li>` +
        `<li><strong>Vue favorable</strong> (règle optimiste) : on part du repère le plus bas et on monte ; la commune s'arrête sous le premier repère qui lui est clairement supérieur. C'est la meilleure classe plausible.</li>` +
        `<li>Quand les deux vues diffèrent, la commune a un <strong>profil contrasté</strong> : forte sur certains indicateurs, faible sur d'autres, ni clairement au-dessus ni clairement en dessous du repère.</li></ul>` +

        `<h4>6. Les quatre cartes (menu « Carte », en haut à droite de la carte)</h4>` +
        `<ul><li><strong>Situation, vue prudente</strong> et <strong>Situation, vue favorable</strong> : la classe de chaque commune.</li>` +
        `<li><strong>Profil contrasté ?</strong> : l'écart entre les deux vues (0, 1, 2 classes ou plus).</li>` +
        `<li><strong>Fiabilité du classement</strong> : part de ${rob.tirages} tirages qui redonnent la même classe (vue prudente) quand on fait varier au hasard les poids (autour des poids en vigueur), ` +
        `λ (de ${electreFmt(rob.lambda[0])} à ${electreFmt(rob.lambda[1])}), q (de ${electreFmt(rob.q_frac[0])} à ${electreFmt(rob.q_frac[1])} écart interquartile) et p (${electreFmt(rob.p_sur_q[0], 0)} à ${electreFmt(rob.p_sur_q[1], 0)} fois q). ` +
        `Fragile sous 50 %, très bonne à partir de 85 %.</li></ul>` +
        `<p>Cliquer sur une commune ouvre sa fiche à droite : sa classe dans les deux vues, ses points forts et ses points faibles, et le détail du vote pour chaque repère.</p>` +

        `<h4>7. Référence et limites</h4>` +
        `<ul>${calLam && !ref.corse ? `<li>Avec ces réglages, les communes de France se répartissent ainsi (vue prudente, de la classe la plus basse à la plus haute) : ${calLam.pessimiste.map(x => `${electreFmt(x, 1)} %`).join(' / ')}.</li>` : ''}` +
        `${violations.length ? `<li>Pour certains indicateurs, deux repères voisins sont trop proches pour bien séparer les classes (condition de séparation non respectée) : ${violations.join(', ')}. Une commune peut alors être jugée proche des deux repères à la fois.</li>` : ''}` +
        (ref.corse ? `<li>Repères corses : la classe dit où une commune se situe par rapport aux autres communes corses, pas par rapport à la France. Une commune « parmi les mieux placées de Corse » peut rester sous le niveau national.</li>` : '') +
        `<li>ELECTRE TRI ne remplace pas l'indice : c'est une lecture complémentaire. Il n'existe pas à l'échelle des intercommunalités.</li>` +
        `<li>Les autres configurations du menu « Réglages » sont des analyses de sensibilité (autres repères, autres poids, autres définitions d'Opp3).</li></ul>` +

        `<h4>8. Sources des indicateurs</h4>` +
        `<div class="electre-table-defile"><table class="electre-table electre-provenance"><tr><th>Critère</th><th>Source</th></tr>${crit.map(c => `<tr><td>${electreEch(c.cle)} · ${electreEch(c.nom)}</td><td>${electreEch(c.provenance)}</td></tr>`).join('')}</table></div>`;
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
    fiche.innerHTML = electreEtat.selection ? electreCommuneHtml(electreEtat.selection) : '<div class="electre-invite">👆 Cliquez sur une commune pour voir où elle se situe, ses points forts et ses points faibles.</div>';
    document.querySelectorAll('#electre-resume details, #electre-fiche details').forEach((d, k) => { if (ouvert[k]) d.open = true; });
}

function electreSelectionner(nom) {
    electreEtat.selection = nom;
    electreRedessiner(false);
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
        note.hidden = !!cfg.referentiel;
        note.textContent = cfg.referentiel ? '' : `analyse de sensibilité : ${cfg.libelle}`;
    }
}

// Change de configuration (profils et seuils) : le curseur reprend la plage et le lambda par défaut de la configuration
function electreChoisirConfiguration(cle) {
    electreEtat.configuration = cle;
    const lam = electreCfg().lambda, curseur = document.getElementById('electre-lambda');
    curseur.min = lam.min; curseur.max = lam.max; curseur.step = lam.pas; curseur.value = lam.defaut;
    electreMajLambda(lam.defaut);
    const choix = document.getElementById('electre-config');
    if (choix && choix.value !== cle) choix.value = cle;
    electreMajReferentiel();
}

// Boutons « par rapport à la Corse / à la France » : configuration du référentiel choisi
function electreChoisirReferentiel(nom) {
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
    curseur.addEventListener('input', () => { electreMajLambda(Number(curseur.value)); electreRedessiner(true); });
    document.getElementById('electre-carte').addEventListener('change', function () { electreEtat.carte = this.value; electreRedessiner(false); });
    document.getElementById('electre-veto').addEventListener('change', function () { electreEtat.veto = this.checked; electreRedessiner(true); });
    choix.addEventListener('change', function () { electreChoisirConfiguration(this.value); electreRedessiner(true); });
    document.querySelectorAll('input[name="electre-referentiel"]').forEach(r => r.addEventListener('change', function () { if (this.checked) electreChoisirReferentiel(this.value); }));
    electreRedessiner(false);
    electreCalculerStabilite();
    setTimeout(() => { electreCarte.invalidateSize(); electreCarte.fitBounds(electreCouche.getBounds(), { padding: [8, 8], animate: false }); }, 150);
}

// Ouverture de l'onglet : l'initialisation est déclenchée ici (comme pour l'Évolution) ; panneau latéral masqué dans cet onglet
if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
    document.addEventListener('DOMContentLoaded', () => {
        const boutonComment = document.getElementById('electre-bouton-comment'), fenetreComment = document.getElementById('electre-comment');
        if (boutonComment && fenetreComment) {
            boutonComment.addEventListener('click', e => { e.stopPropagation(); electreBasculerComment(); });
            fenetreComment.addEventListener('click', e => { if (e.target.closest('#electre-comment-fermer')) electreBasculerComment(false); });
            document.addEventListener('click', e => { if (!fenetreComment.hidden && !e.target.closest('.electre-comment-zone')) electreBasculerComment(false); });
            document.addEventListener('keydown', e => { if (e.key === 'Escape' && !fenetreComment.hidden) { electreBasculerComment(false); boutonComment.focus(); } });
        }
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
        electrePrng, electreGamma, electreDirichlet, electreStabilite, electreCommentHtml,
    };
}
