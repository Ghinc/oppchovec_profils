// Onglet « EPCI » : indice OppChoVec agrégé par intercommunalité (19 EPCI de Corse).
// Données : epci_agregation.json (membres de chaque EPCI et population de chaque commune au millésime de chaque indicateur), epci_corse.geojson (contours) ;
// produits par construire_epci_agregation.py. Chargé avant script.js ; les fonctions de calcul de l'appli (normaliserDonnees, calculerScoresParCommune,
// scoresDimension0a10, calculerIndiceBienEtre, referencePk) et les globales (indicateursCommune, bornesRef, modeCalculPk, seuilsJenks, colorsJenks) ne sont lues qu'à l'appel.
//
// Méthode : 1. chaque indicateur brut est agrégé par EPCI, 2. les indicateurs agrégés passent par la MÊME chaîne que les communes (mêmes bornes min-max figées, mêmes poids p_k,
// même passage à 0-10, mêmes classes de Jenks) : un EPCI est donc directement comparable aux communes.
// Deux méthodes d'agrégation d'un indicateur :
//   * pro rata du nombre d'habitants : moyenne des communes pondérée par leur population AU MILLÉSIME DE CET INDICATEUR ;
//   * moyenne simple : chaque commune compte pour 1.

const EPCI_INDICATEURS = ['Opp1', 'Opp2', 'Opp3', 'Opp4', 'Cho1', 'Cho2', 'Vec1', 'Vec2', 'Vec3', 'Vec4'];
const EPCI_VARIABLES = { oppchovec: 'Indice OppChoVec', opp: 'Opportunités (Opp)', cho: 'Choix (Cho)', vec: 'Vécu (Vec)' };
const EPCI_CHAMP_SCORE = { oppchovec: 'OppChoVec', opp: 'Score_Opp', cho: 'Score_Cho', vec: 'Score_Vec' };

let epciDonnees = null;            // epci_agregation.json
let epciContours = null;           // epci_corse.geojson
let epciCarte = null;
let epciCouche = null;
let epciInitialise = false;
let epciEnCours = false;
let epciVariable = 'oppchovec';
let epciSelection = null;          // siren
let epciCommune = null;            // commune cliquée (nom), dans l'EPCI sélectionné
let epciCoucheCommunes = null;
let epciDe = {};                   // { commune: siren }
let epciChargement = null;         // promesse de chargement en cours (partagée par l'onglet et la case « EPCI »)

// Échelle d'analyse de toute l'appli (case « EPCI » de la barre du haut) : 'commune' | 'epci-pop' (pro rata du nombre d'habitants) | 'epci-commune' (moyenne simple)
let echelleEpci = 'commune';
let epciBase = { indice: {}, scores: {} };     // indice et scores 0-10 des COMMUNES : restent disponibles quand les variables de l'appli (indiceFinale, scoresParCommune) portent les EPCI
let epciGeoVue = null;                         // contours des EPCI au format attendu par les cartes de l'appli (properties.nom = nom de l'EPCI)
let epciResultats = { prorata: {}, simple: {} };
let epciSurcharges = {};          // simulation : { siren: { Indicateur_Opp1: valeur agrégée modifiée à la main } } ; remise à zéro quand l'échelle change

// ---------- Calculs purs ----------

// Indicateurs agrégés par EPCI : { siren: { Indicateur_Opp1: valeur, ... } }
// indicateurs : { commune: { Indicateur_Opp1: valeur, ... } } ; epcis : liste de epci_agregation.json ; prorata : true = pondéré par la population du millésime de l'indicateur, false = moyenne simple
function epciAgreger(indicateurs, epcis, prorata) {
    const sortie = {};
    for (const e of epcis) {
        const agg = {};
        for (const k of EPCI_INDICATEURS) {
            // Cho1 au pro rata : valeur exacte de l'EPCI, exp(− habitants en QPV ÷ population), soit exp(− moyenne des parts sᵢ = −ln Cho1ᵢ pondérée par la population 2020)
            const exact = prorata && k === 'Cho1';
            let somme = 0, poids = 0, unique;                 // unique : valeur commune à toutes les communes renseignées (rendue telle quelle, sans erreur d'arrondi de exp(ln))
            for (const [nom, c] of Object.entries(e.communes)) {
                const v = indicateurs[nom] && Number(indicateurs[nom]['Indicateur_' + k]);
                if (v === undefined || v === null || !isFinite(v)) continue;
                const w = prorata ? c.pop[k] : 1;
                somme += w * (exact ? -Math.log(v) : v);
                poids += w;
                unique = unique === undefined || unique === v ? v : null;
            }
            agg['Indicateur_' + k] = poids === 0 ? NaN : exact ? (unique !== null ? unique : Math.exp(-somme / poids)) : somme / poids;
        }
        sortie[e.siren] = agg;
    }
    return sortie;
}

// Poids de chaque commune d'un EPCI dans l'agrégation d'un indicateur : { commune: part entre 0 et 1 } (somme = 1)
// pro rata : population de la commune au millésime de l'indicateur / population de l'EPCI à ce millésime ; simple : 1 / nombre de communes
function epciPoids(e, k, prorata) {
    const total = Object.values(e.communes).reduce((t, c) => t + (prorata ? c.pop[k] : 1), 0);
    const sortie = {};
    for (const [nom, c] of Object.entries(e.communes)) sortie[nom] = (prorata ? c.pop[k] : 1) / total;
    return sortie;
}

// Scores des EPCI (0-10) avec la chaîne de calcul de l'appli : { siren: { agregats, oppchovec, opp, cho, vec } }
function epciCalculer(prorata) {
    const agg = epciAgreger(indicateursCommune, epciDonnees.epci, prorata);
    for (const [siren, o] of Object.entries(epciSurcharges)) if (agg[siren]) Object.assign(agg[siren], o);       // valeurs modifiées à la main (simulation)
    const ref = referencePk(modeCalculPk);
    const scores01 = calculerScoresParCommune(normaliserDonnees(agg, bornesRef.min, bornesRef.max));
    const dims = scoresDimension0a10(scores01);
    const brut = calculerIndiceBienEtre(scores01, ref.pk);
    const sortie = {};
    for (const siren of Object.keys(agg)) {
        sortie[siren] = {
            agregats: agg[siren],
            oppchovec: ref.max === ref.min ? 5 : (brut[siren] - ref.min) / (ref.max - ref.min) * 10,
            opp: dims[siren].Score_Opp, cho: dims[siren].Score_Cho, vec: dims[siren].Score_Vec,
        };
    }
    return sortie;
}

function epciClasse(valeur, seuils) {
    for (let i = 1; i < seuils.length; i++) if (valeur <= seuils[i]) return i - 1;
    return seuils.length - 2;
}

// ---------- Affichage ----------

const epciFmt = (x, d = 2) => Number(x).toLocaleString('fr-FR', { minimumFractionDigits: d, maximumFractionDigits: d });
const epciEch = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const epciProrata = () => document.getElementById('epci-prorata').checked;
const epciMethode = () => (epciProrata() ? 'prorata' : 'simple');

function epciCouleur(siren) {
    const seuils = seuilsJenks[epciVariable];
    return colorsJenks[epciClasse(epciResultats[epciMethode()][siren][epciVariable], seuils)];
}

function epciStyle(siren) {
    return { fillColor: epciCouleur(siren), color: siren === epciSelection ? '#d00000' : '#222', weight: siren === epciSelection ? 3 : 1.4, fillOpacity: 0.85 };
}

function epciStyleCommune(nom) {
    const choisie = nom === epciCommune;
    const dansEpci = epciSelection && epciDe[nom] === epciSelection;
    return { fill: true, fillColor: '#ffffff', fillOpacity: 0, color: choisie ? '#0b3d91' : '#666', weight: choisie ? 3 : dansEpci ? 0.9 : 0.4, interactive: true };
}

function epciNom(siren) { return epciDonnees.epci.find(e => e.siren === siren).nom; }

function epciInfobulle(siren) {
    const e = epciDonnees.epci.find(x => x.siren === siren);
    const r = epciResultats[epciMethode()][siren];
    return `<strong>${epciEch(e.nom)}</strong><br>${EPCI_VARIABLES[epciVariable]} : <strong>${epciFmt(r[epciVariable])}</strong><br>${e.nb_communes} communes · ${epciFmt(e.population_2023, 0)} habitants`;
}

function epciInfobulleCommune(nom) {
    const e = epciDonnees.epci.find(x => x.siren === epciDe[nom]);
    const r = epciResultats[epciMethode()][e.siren];
    return `<strong>${epciEch(nom)}</strong> · ${epciFmt(e.communes[nom].pop.Cho2, 0)} hab.<br>${epciEch(e.nom)} : ${EPCI_VARIABLES[epciVariable]} <strong>${epciFmt(r[epciVariable])}</strong>`;
}

function epciLegende() {
    const seuils = seuilsJenks[epciVariable];
    const lib = [];
    for (let i = 0; i < seuils.length - 1; i++) lib.push(i === 0 ? `≤ ${epciFmt(seuils[1])}` : i === seuils.length - 2 ? `> ${epciFmt(seuils[i])}` : `${epciFmt(seuils[i])} – ${epciFmt(seuils[i + 1])}`);
    document.getElementById('epci-legende').innerHTML =
        `<h3>${EPCI_VARIABLES[epciVariable]} (0-10)</h3>` +
        lib.map((l, i) => `<div class="epci-classe"><i style="background:${colorsJenks[i]}"></i>${l}</div>`).join('') +
        `<div class="epci-petit">Mêmes classes de Jenks que la carte des communes. ${epciProrata() ? 'Pro rata du nombre d\'habitants.' : 'Moyenne simple.'}</div>`;
}

function epciTableau() {
    const m = epciMethode(), autre = m === 'prorata' ? 'simple' : 'prorata';
    const lignes = epciDonnees.epci.map(e => ({ e, v: epciResultats[m][e.siren][epciVariable], w: epciResultats[autre][e.siren][epciVariable] })).sort((a, b) => b.v - a.v);
    document.getElementById('epci-tableau').innerHTML =
        `<table class="epci-table"><tr><th>EPCI</th><th>Communes</th><th>Habitants</th><th>${m === 'prorata' ? 'Pro rata' : 'Simple'}</th><th title="Résultat avec l'autre méthode">${m === 'prorata' ? 'Simple' : 'Pro rata'}</th></tr>` +
        lignes.map(({ e, v, w }) => `<tr class="epci-ligne${e.siren === epciSelection ? ' selectionne' : ''}" data-siren="${e.siren}" tabindex="0"><td>${epciEch(e.nom)}</td><td>${e.nb_communes}</td><td>${epciFmt(e.population_2023, 0)}</td><td><strong>${epciFmt(v)}</strong></td><td class="epci-autre">${epciFmt(w)}</td></tr>`).join('') +
        `</table>`;
}

// Détail d'une commune dans l'agrégation de son EPCI : ses valeurs, son poids selon chaque méthode et l'écart avec l'EPCI
function epciCommuneHtml(e, nom) {
    const v = indicateursCommune[nom] || {}, sc = epciBase.scores[nom] || scoresParCommune[nom], occ = epciBase.indice[nom] !== undefined ? epciBase.indice[nom] : indiceFinale[nom];
    const p = epciResultats.prorata[e.siren], s = epciResultats.simple[e.siren];
    const pct = x => epciFmt(100 * x, 1) + ' %';
    const fleche = (a, b) => (a > b ? '<span class="epci-hausse" title="au-dessus de l\'EPCI">▲</span>' : a < b ? '<span class="epci-baisse" title="en dessous de l\'EPCI">▼</span>' : '＝');
    const scores = [['Indice OppChoVec', occ, p.oppchovec, s.oppchovec], ['Opportunités (Opp)', sc.Score_Opp, p.opp, s.opp], ['Choix (Cho)', sc.Score_Cho, p.cho, s.cho], ['Vécu (Vec)', sc.Score_Vec, p.vec, s.vec]]
        .map(([lib, a, b, c]) => `<tr><td>${lib}</td><td><strong>${epciFmt(a)}</strong></td><td>${epciFmt(b)}</td><td>${epciFmt(c)}</td></tr>`).join('');
    const lignes = EPCI_INDICATEURS.map(k => {
        const val = Number(v['Indicateur_' + k]), dec = (k === 'Opp3' || k === 'Vec1' || k === 'Vec4') ? 0 : 2;
        const a = p.agregats['Indicateur_' + k], b = s.agregats['Indicateur_' + k];
        return `<tr><td>${k}</td><td><strong>${epciFmt(val, dec)}</strong></td><td>${epciFmt(a, dec)} ${fleche(val, a)}</td><td>${epciFmt(b, dec)} ${fleche(val, b)}</td><td>${pct(epciPoids(e, k, true)[nom])}</td><td>${pct(epciPoids(e, k, false)[nom])}</td></tr>`;
    }).join('');
    const poidsPop = epciPoids(e, 'Cho2', true)[nom];
    return `<div class="epci-commune"><h4>Commune : ${epciEch(nom)}</h4>` +
        `<div class="epci-petit">${epciFmt(e.communes[nom].pop.Cho2, 0)} habitants (${epciDonnees.millesimes.Cho2}), soit <strong>${pct(poidsPop)}</strong> de la population de ${epciEch(e.nom)} : en pro rata elle pèse ce poids dans chaque moyenne, contre ${pct(1 / e.nb_communes)} en moyenne simple (1 commune sur ${e.nb_communes}).</div>` +
        `<table class="epci-table"><tr><th>Scores (0-10)</th><th>Commune</th><th>EPCI pro rata</th><th>EPCI simple</th></tr>${scores}</table>` +
        `<table class="epci-table"><tr><th>Indicateurs</th><th>Commune</th><th>EPCI pro rata</th><th>EPCI simple</th><th>Poids pro rata</th><th>Poids simple</th></tr>${lignes}</table>` +
        `<div class="epci-petit">▲ ▼ : la commune est au-dessus ou en dessous de la valeur de l'EPCI. Le poids pro rata est la part de la population de l'EPCI, au millésime de l'indicateur. Les valeurs de la commune sont celles de l'appli (curseurs compris).</div></div>`;
}

// HTML de la fiche d'un EPCI (scores et indicateurs agrégés selon les deux méthodes, communes membres) ; commune : détail d'une commune de l'EPCI, ou null
function epciFicheHtml(e, commune) {
    // une seule méthode : celle choisie en haut (pondérée par les habitants ou simple), la même que sur les cartes
    const prorata = echelleEpci === 'epci-pop' ? true : echelleEpci === 'epci-commune' ? false : epciProrata();
    const r = epciResultats[prorata ? 'prorata' : 'simple'][e.siren];
    const methode = prorata ? 'moyenne pondérée par les habitants' : 'moyenne simple (1 commune = 1)';
    const scores = Object.entries(EPCI_VARIABLES).map(([k, lib]) => `<tr class="${typeof classeDimension === 'function' ? classeDimension(k).trim() : ''}"><td>${lib}</td><td><strong>${epciFmt(r[k])}</strong></td></tr>`).join('');
    const indicateurs = EPCI_INDICATEURS.map(k => {
        const ind = 'Indicateur_' + k, meta = META_INDICATEURS[ind];
        const t = typeof TITRES_INDICATEURS !== 'undefined' && TITRES_INDICATEURS[ind] ? ' — ' + TITRES_INDICATEURS[ind][0] : '';
        const etoile = epciDonnees.millesime_approche[k] ? ' *' : '';
        return `<tr class="${typeof classeDimension === 'function' ? classeDimension(k).trim() : ''}"><td>${k}${t}</td><td><strong>${formaterValeur(meta, r.agregats[ind])}</strong></td>${prorata ? `<td class="epci-petit">${epciDonnees.millesimes[k]}${etoile}</td>` : ''}</tr>`;
    }).join('');
    const approches = EPCI_INDICATEURS.filter(k => epciDonnees.millesime_approche[k]).map(k => `${k} : ${epciDonnees.millesime_approche[k]}`).join(' ; ');
    const mill = epciDonnees.millesimes.Cho2;
    const communes = Object.entries(e.communes).sort((a, b) => b[1].pop.Cho2 - a[1].pop.Cho2).map(([nom, c]) => `<a href="#" class="epci-lien-commune" data-commune="${epciEch(nom)}">${epciEch(nom)}</a> (${epciFmt(c.pop.Cho2, 0)})`).join(', ');
    const explication = prorata
        ? "Chaque indicateur de l'EPCI est la moyenne de ses communes <strong>pondérée par leur nombre d'habitants</strong> : une grande commune pèse plus."
        : "Chaque indicateur de l'EPCI est la <strong>moyenne simple</strong> de ses communes : chaque commune compte pour 1, quelle que soit sa taille.";
    const simulation = epciSurcharges[e.siren] ? '<div class="epci-simulation">Simulation : des indicateurs de cet EPCI ont été modifiés à la main ; les scores ci-dessous en tiennent compte. « Réinitialiser » rétablit les valeurs calculées.</div>' : '';
    return (commune && e.communes[commune] ? epciCommuneHtml(e, commune) : '') + simulation + `<h4>${epciEch(e.nom)}</h4><div class="epci-petit">${e.nature} · fiscalité ${e.fiscalite} · ${e.nb_communes} communes · ${epciFmt(e.population_2023, 0)} habitants (${mill})</div>` +
        `<div class="epci-petit">${explication}</div>` +
        `<table class="epci-table"><tr><th>Scores de l'EPCI (sur 10)</th><th>${methode}</th></tr>${scores}</table>` +
        `<table class="epci-table"><tr><th>Indicateurs de l'EPCI</th><th>${methode}</th>${prorata ? '<th>Année de la population pour la pondération</th>' : ''}</tr>${indicateurs}</table>` +
        (prorata && approches ? `<div class="epci-petit">* source plus récente que les populations publiées : la population ${mill} est utilisée pour pondérer (${epciEch(approches)}).</div>` : '') +
        `<div class="epci-petit"><strong>Communes</strong> (habitants ${mill}) : ${communes}</div>`;
}

function epciFiche() {
    const el = document.getElementById('epci-fiche');
    if (!epciSelection) { el.innerHTML = '<span class="epci-petit">Cliquez sur un EPCI (carte ou tableau) pour voir ses indicateurs et ses communes.</span>'; return; }
    el.innerHTML = epciFicheHtml(epciDonnees.epci.find(x => x.siren === epciSelection), epciCommune);
}

function epciRedessiner() {
    if (!epciInitialise) return;
    epciResultats = { prorata: epciCalculer(true), simple: epciCalculer(false) };
    epciCouche.eachLayer(l => { l.setStyle(epciStyle(l._epciSiren)); l.setTooltipContent(epciInfobulle(l._epciSiren)); });
    epciCoucheCommunes.eachLayer(l => { l.setStyle(epciStyleCommune(l._epciCommune)); l.setTooltipContent(epciInfobulleCommune(l._epciCommune)); });
    epciLegende();
    epciTableau();
    epciFiche();
    document.getElementById('epci-methode').textContent = epciProrata() ? 'pro rata du nombre d\'habitants' : 'moyenne simple';
}

function rafraichirEPCI() { epciRedessiner(); }       // appelé par script.js quand p_k ou les indicateurs changent

function epciRestyler() {
    epciCouche.eachLayer(l => { l.setStyle(epciStyle(l._epciSiren)); if (l._epciSiren === epciSelection) l.bringToFront(); });
    epciCoucheCommunes.eachLayer(l => { l.setStyle(epciStyleCommune(l._epciCommune)); if (l._epciCommune === epciCommune) l.bringToFront(); });
    epciTableau();
    epciFiche();
}

function epciSelectionner(siren) {            // clic sur un EPCI (tableau)
    epciSelection = siren;
    epciCommune = null;
    epciRestyler();
}

function epciSelectionnerCommune(nom) {        // clic sur une commune (carte ou liste) : son EPCI est sélectionné et son détail s'affiche
    epciSelection = epciDe[nom];
    epciCommune = nom;
    epciRestyler();
}

// Charge epci_agregation.json et epci_corse.geojson (une seule fois, même si l'onglet et la case « EPCI » le demandent en même temps)
async function epciChargerDonnees() {
    if (epciDonnees && epciContours) return true;
    if (!epciChargement) {
        epciChargement = (async () => {
            try {
                const v = '?v=20261017a';
                const [r1, r2] = await Promise.all([fetch(BASE_PATH + 'epci_agregation.json' + v), fetch(BASE_PATH + 'epci_corse.geojson' + v)]);
                if (!r1.ok || !r2.ok) throw new Error(`HTTP ${r1.status} / ${r2.status}`);
                epciDonnees = await r1.json();
                epciContours = await r2.json();
                for (const e of epciDonnees.epci) for (const nom of Object.keys(e.communes)) epciDe[nom] = e.siren;
                return true;
            } catch (e) {
                console.warn('EPCI : données non chargées', e);
                return false;
            } finally {
                epciChargement = null;
            }
        })();
    }
    return epciChargement;
}

async function initialiserOngletEPCI() {
    if (epciEnCours) return;
    if (epciInitialise) { setTimeout(() => { epciCarte.invalidateSize(); epciCarte.fitBounds(epciCouche.getBounds(), { padding: [8, 8], animate: false }); }, 150); return; }
    if (typeof bornesRef === 'undefined' || !bornesRef || typeof communeJson === 'undefined' || !communeJson || !communeJson.features) {          // indicateurs ou géométries pas encore chargés : on réessaie
        setTimeout(() => { if (document.getElementById('epcitab').classList.contains('active')) initialiserOngletEPCI(); }, 400);
        return;
    }
    epciEnCours = true;
    if (!(await epciChargerDonnees())) {
        document.getElementById('epci-fiche').textContent = 'Données des EPCI indisponibles.';
        epciEnCours = false;
        return;
    }
    epciInitialise = true;
    epciEnCours = false;
    epciCarte = L.map(document.getElementById('map-epci'), { center: [42.0, 9.0], zoom: 7.4, zoomSnap: 0.1, zoomDelta: 0.1, attributionControl: false });
    epciCarte.getContainer().style.backgroundColor = '#ffffff';
    epciResultats = { prorata: epciCalculer(true), simple: epciCalculer(false) };
    epciCouche = L.geoJSON(epciContours, {
        style: f => epciStyle(f.properties.siren),
        onEachFeature: (f, layer) => {
            layer._epciSiren = f.properties.siren;
            layer.bindTooltip(epciInfobulle(f.properties.siren), { sticky: true });
            layer.on('click', () => epciSelectionner(f.properties.siren));
        },
    }).addTo(epciCarte);
    epciCoucheCommunes = L.geoJSON(communeJson, {          // communes au-dessus des EPCI : le clic ouvre le détail de la commune
        style: f => epciStyleCommune(f.properties.nom),
        onEachFeature: (f, layer) => {
            const nom = f.properties.nom;
            layer._epciCommune = nom;
            layer.bindTooltip(epciInfobulleCommune(nom), { sticky: true });
            layer.on('click', () => epciSelectionnerCommune(nom));
        },
    }).addTo(epciCarte);
    document.getElementById('epci-fiche').addEventListener('click', e => { const a = e.target.closest('.epci-lien-commune'); if (a) { e.preventDefault(); epciSelectionnerCommune(a.dataset.commune); } });
    document.getElementById('epci-prorata').addEventListener('change', epciRedessiner);
    document.getElementById('epci-variable').addEventListener('change', function () { epciVariable = this.value; epciRedessiner(); });
    document.getElementById('epci-tableau').addEventListener('click', e => { const l = e.target.closest('.epci-ligne'); if (l) epciSelectionner(l.dataset.siren); });
    document.getElementById('epci-tableau').addEventListener('keydown', e => { const l = e.target.closest('.epci-ligne'); if (l && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); epciSelectionner(l.dataset.siren); } });
    epciRedessiner();
    setTimeout(() => { epciCarte.invalidateSize(); epciCarte.fitBounds(epciCouche.getBounds(), { padding: [8, 8], animate: false }); }, 150);
}

// ---------- Échelle d'analyse de toute l'appli : case « EPCI » ----------
// Quand elle est cochée, les unités affichées par l'appli deviennent les EPCI : les cartes OppChoVec / Opp / Cho / Vec, le top 10 et l'histogramme, le panneau de sélection et les parangons.
// Les communes restent la base du calcul (indicateurs, bornes figées, p_k). Les analyses qui reposent sur des données communales (LISA, CAH, Entreprises, Corrélation, Évolution) affichent un bandeau.
const echelleEstEPCI = () => echelleEpci !== 'commune';

function epciMemoriserBase(indice, scores) { epciBase = { indice, scores }; }      // appelé par script.js avant de remplacer les unités affichées

function epciConstruireGeoVue() {
    epciGeoVue = { type: 'FeatureCollection', features: epciContours.features.map(f => ({ type: 'Feature', geometry: f.geometry, properties: { nom: f.properties.nom, siren: f.properties.siren } })) };
}

// Unités affichées : communes ou EPCI (contours, indice 0-10 et scores 0-10 par nom d'unité)
function epciVue() {
    epciResultats = { prorata: epciCalculer(true), simple: epciCalculer(false) };         // les deux méthodes : la fiche d'un EPCI les compare
    const r = epciResultats[echelleEpci === 'epci-pop' ? 'prorata' : 'simple'];
    const indice = {}, scores = {};
    for (const e of epciDonnees.epci) {
        indice[e.nom] = r[e.siren].oppchovec;
        scores[e.nom] = { Score_Opp: r[e.siren].opp, Score_Cho: r[e.siren].cho, Score_Vec: r[e.siren].vec };
    }
    return { geo: epciGeoVue, indice, scores };
}

function geoUnites() { return echelleEstEPCI() && epciGeoVue ? epciGeoVue : communeJson; }

let epciPanneauNom = null;                       // EPCI affiché dans le panneau de la barre latérale (pour le redessiner quand la comparaison change)

function epciAfficherDansPanneau(nom) {         // panneau « sélection » de la barre latérale : fiche de l'EPCI choisi
    epciPanneauNom = nom;
    for (const c of Dejasurligner.splice(0)) reinitialiserStyleCommune(c, indicateursCommune);
    surlignerCommune(nom, COULEUR_SELECTION);
    const e = epciDonnees.epci.find(x => x.nom === nom);
    const autre = e && epciComparaisons[e.siren] ? epciDonnees.epci.find(x => x.siren === epciComparaisons[e.siren]) : null;
    if (autre) surlignerCommune(autre.nom, COULEUR_SELECTION);                    // comme pour deux communes comparées : les deux sont surlignés sur les cartes
    if (typeof voletPourUnite === 'function') voletPourUnite('EPCI ' + nom);
    const fiche = e ? (typeof htmlFourchetteRang === 'function' ? htmlFourchetteRang(nom) : '') + epciFicheHtml(e, null) + epciDetailCalculHtml(e) : '';
    document.getElementById('resultCommune').innerHTML = !e ? '<p style="color:red;">❌ Données introuvables pour cet EPCI.</p>'
        : typeof htmlVoletsPanneau === 'function' ? htmlVoletsPanneau(fiche, epciComparerHtml(e), 'Comparer à un autre EPCI')      // onglets « Fiche » / « Comparer » (script.js)
        : fiche + epciComparerHtml(e);
}

// ---------- Comparaison de deux EPCI (même principe que la comparaison de deux communes : bouton « Comparer », choix du second, tableau côte à côte) ----------

const epciComparaisons = {};      // { siren: siren de l'EPCI comparé } ; '' = sélecteur ouvert, pas encore de choix. Conservé quand la fiche est redessinée.

function epciEcartTexte(x, y, dec) {
    const d = Number(x) - Number(y), r = Number(d.toFixed(dec));
    return (r > 0 ? '+' : '') + epciFmt(r === 0 ? 0 : d, dec);
}

// Valeur d'un indicateur avec son unité (mêmes formats que la fiche) et écart « premier moins second »
function epciValeurTexte(ind, v) {
    return typeof formaterValeur === 'function' && typeof META_INDICATEURS !== 'undefined' ? formaterValeur(META_INDICATEURS[ind], v) : epciFmt(v, 2);
}
function epciEcartIndicateur(ind, x, y) {
    const meta = (typeof META_INDICATEURS !== 'undefined' && META_INDICATEURS[ind]) || { unite: '', decimales: 2 };
    const unite = meta.unite === '%' ? 'pt' : meta.unite.startsWith('/') ? '' : meta.unite;
    return epciEcartTexte(x, y, meta.decimales) + (unite ? ' ' + unite : '');
}

// Tableau de comparaison de deux EPCI. ra, rb : résultats de epciResultats[méthode][siren] (valeurs courantes, simulation comprise) ; libelleMethode : méthode d'agrégation
function epciComparaisonHtml(a, b, ra, rb, libelleMethode, simules = []) {
    const titre = k => (typeof TITRES_INDICATEURS !== 'undefined' && TITRES_INDICATEURS['Indicateur_' + k]) || null;
    const gras = (texte, v, autre) => (Number.isFinite(v) && Number.isFinite(autre) && v > autre) ? `<strong>${texte}</strong>` : texte;   // meilleure des deux valeurs (plus haut = mieux partout)
    const ligne = (lib, x, y, k = '') => `<tr class="${typeof classeDimension === 'function' ? classeDimension(k).trim() : ''}"><td>${lib}</td><td>${gras(epciFmt(x, 2), x, y)}</td><td>${gras(epciFmt(y, 2), y, x)}</td><td class="epci-ecart">${epciEcartTexte(x, y, 2)}</td></tr>`;
    const scores = Object.entries(EPCI_VARIABLES).map(([k, lib]) => ligne(lib, ra[k], rb[k], k)).join('');
    const indicateurs = EPCI_INDICATEURS.map(k => {
        const ind = 'Indicateur_' + k, t = titre(k), x = ra.agregats[ind], y = rb.agregats[ind];
        return `<tr class="${typeof classeDimension === 'function' ? classeDimension(k).trim() : ''}"><td${t ? ` title="${epciEch(t[1])}"` : ''}>${k}${t ? ' — ' + epciEch(t[0]) : ''}</td><td>${gras(epciValeurTexte(ind, x), x, y)}</td><td>${gras(epciValeurTexte(ind, y), y, x)}</td><td class="epci-ecart">${epciEcartIndicateur(ind, x, y)}</td></tr>`;
    }).join('');
    const simulation = simules.length ? `<div class="epci-simulation">Simulation : des indicateurs de ${simules.map(epciEch).join(' et de ')} ont été modifiés à la main ; le tableau en tient compte.</div>` : '';
    return `<div class="epci-comparaison"><h4>Comparaison entre <strong>${epciEch(a.nom)}</strong> et <strong>${epciEch(b.nom)}</strong></h4>${simulation}` +
        `<table class="epci-table epci-table-comparaison"><tr><th>Indicateur</th><th>${epciEch(a.nom)}</th><th>${epciEch(b.nom)}</th><th title="Premier EPCI moins second">Écart</th></tr>` +
        `<tr><td>Communes</td><td>${a.nb_communes}</td><td>${b.nb_communes}</td><td class="epci-ecart">${epciEcartTexte(a.nb_communes, b.nb_communes, 0)}</td></tr>` +
        `<tr><td>Habitants${epciDonnees && epciDonnees.millesimes ? ' (' + epciDonnees.millesimes.Cho2 + ')' : ''}</td><td>${epciFmt(a.population_2023, 0)}</td><td>${epciFmt(b.population_2023, 0)}</td><td class="epci-ecart">${epciEcartTexte(a.population_2023, b.population_2023, 0)}</td></tr>` +
        `<tr><th colspan="4">Scores (0-10)</th></tr>${scores}<tr><th colspan="4">Indicateurs</th></tr>${indicateurs}</table>` +
        `<div class="epci-petit">Agrégation : ${libelleMethode}. Écart = premier EPCI moins second. En gras : le mieux placé des deux. Mêmes bornes, mêmes p<sub>k</sub> et même échelle 0-10 que les communes.</div></div>`;
}

// Volet « Comparer » du panneau d'un EPCI : sélecteur du second EPCI (ouvert d'emblée) et tableau
function epciComparerHtml(e) {
    const choix = epciComparaisons[e.siren] || '';
    let html = `<div class="epci-comparer" data-siren="${e.siren}">`;
    {
        const options = epciDonnees.epci.filter(x => x.siren !== e.siren).sort((p, q) => p.nom.localeCompare(q.nom, 'fr'))
            .map(x => `<option value="${x.siren}"${x.siren === choix ? ' selected' : ''}>${epciEch(x.nom)}</option>`).join('');
        html += `<div class="epci-comparer-choix"><strong>Sélection de l'EPCI à comparer</strong><select class="epci-comparer-select" aria-label="EPCI à comparer"><option value="">-- Sélectionner un EPCI --</option>${options}</select>` +
            `<button type="button" class="epci-valider-comparaison">Valider la comparaison</button><div class="epci-petit epci-comparer-erreur" hidden>Veuillez sélectionner un EPCI pour la comparaison.</div></div>`;
        const autre = choix ? epciDonnees.epci.find(x => x.siren === choix) : null;
        if (autre) {
            const m = echelleEpci === 'epci-pop' ? 'prorata' : 'simple';
            const simules = [e, autre].filter(x => epciSurcharges[x.siren] && Object.keys(epciSurcharges[x.siren]).length).map(x => x.nom);
            html += epciComparaisonHtml(e, autre, epciResultats[m][e.siren], epciResultats[m][autre.siren], m === 'prorata' ? 'moyenne pondérée par les habitants' : 'moyenne simple (1 commune = 1)', simules);
        }
    }
    return html + '</div>';
}

// Redessine la fiche du panneau quand la comparaison change
function epciActualiserComparaisons() {
    if (echelleEstEPCI() && epciPanneauNom) epciAfficherDansPanneau(epciPanneauNom);
}


// ---------- Détail du calcul d'un EPCI (même présentation que pour une commune) ----------

// Un EPCI : pour chaque indicateur, un curseur sur la valeur agrégée (simulation) et le détail de la moyenne des communes (« Voir le calcul »), puis le calcul de l'indice
function epciDetailCalculHtml(e) {
    if (typeof indicateursCommune === 'undefined' || !epciResultats.prorata[e.siren]) return '';
    const prorata = echelleEpci === 'epci-pop';
    const agg = epciResultats[prorata ? 'prorata' : 'simple'][e.siren].agregats;                       // valeurs courantes (simulation comprise)
    const origine = epciAgreger(indicateursCommune, epciDonnees.epci, prorata)[e.siren];                // valeurs calculées, sans simulation
    const surcharge = epciSurcharges[e.siren] || {};
    const lignesIndicateurs = EPCI_INDICATEURS.map((k, i) => {
        const ind = 'Indicateur_' + k, meta = META_INDICATEURS[ind], valeur = agg[ind], calculee = origine[ind];
        const b = { min: bornesRef.min[ind], max: bornesRef.max[ind] };
        const poids = epciPoids(e, k, prorata);
        const communes = Object.entries(e.communes)
            .map(([nom, c]) => ({ nom, hab: c.pop[k], w: poids[nom], v: Number(indicateursCommune[nom] && indicateursCommune[nom][ind]) }))
            .filter(l => isFinite(l.v)).sort((a, b2) => b2.w - a.w);
        const rows = communes.map(l => `<tr><td>${epciEch(l.nom)}</td><td>${prorata ? epciFmt(l.hab, 0) + ' hab.' : ''}</td><td>${epciFmt(100 * l.w, 1)} %</td><td>${formaterValeur(meta, l.v)}</td></tr>`).join('');
        const formule = prorata
            ? `Moyenne des valeurs des communes pondérée par leur population de ${epciDonnees.millesimes[k]} : somme de (population × valeur) ÷ somme des populations.`
            : 'Moyenne simple des valeurs des communes : chaque commune compte pour 1 (somme des valeurs ÷ nombre de communes).';
        const approx = ['Opp2', 'Opp3', 'Vec1', 'Cho1'].includes(k) ? '<p class="calcul-note">Moyenne de valeurs communales : approximation pour cet indicateur (indice de Theil, somme avec indicatrices, revenu moyen par foyer ou logarithme), voir « Précaution » dans la méthode.</p>' : '';
        const modifiee = ind in surcharge ? `<p class="calcul-note">Valeur modifiée à la main (simulation) : ${formaterValeur(meta, valeur)} remplace le résultat calculé ci-dessus.</p>` : '';
        const normCalc = b.max === b.min ? 0 : (calculee - b.min) / (b.max - b.min);
        const entete = typeof enteteIndicateurHtml === 'function' ? enteteIndicateurHtml(ind) : `<strong>${ind.replace('_', ' ')}</strong>`;
        const d = typeof dimensionIndicateur === 'function' ? dimensionIndicateur(k) : '';
        const titreDim = d && (i === 0 || dimensionIndicateur(EPCI_INDICATEURS[i - 1]) !== d) ? htmlTitreDimension(d) : '';     // Opp, puis Cho, puis Vec
        return titreDim + `
      <li class="indicateur-row${typeof classeDimension === 'function' ? classeDimension(ind) : ''}">
        <div class="indicateur-row-header">
          ${entete}
          <span class="indicateur-valeur" id="${ind}_val">${libelleSlider(ind, valeur)}</span>
        </div>
        <div class="slider-wrap">
          <span class="slider-origine" style="--p:${pctDepuisValeur(ind, calculee)}" title="Valeur calculée"></span>
          <input type="range" id="${ind}" min="0" max="100" step="any" value="${pctDepuisValeur(ind, valeur)}" data-brut="${valeur}" data-origine="${calculee}" oninput="majLibelleSlider('${ind}')" />
        </div>
        <div class="slider-echelle">${libelleEchelle(ind)}</div>
        <details class="calcul-detail">
          <summary>Voir le calcul</summary>
          <p>${formule}</p>
          <table class="calcul-table"><thead><tr><th>Commune</th><th>${prorata ? 'Population' : ''}</th><th>Poids</th><th>Valeur</th></tr></thead><tbody>${rows}</tbody></table>
          <p><strong>Valeur de l'indicateur pour l'EPCI : ${formaterValeur(meta, calculee)}</strong></p>
          ${approx}
          <p>Normalisation sur l'échelle corse : (valeur − minimum) ÷ (maximum − minimum) = (${formaterValeur(meta, calculee)} − ${formaterValeur(meta, b.min)}) ÷ (${formaterValeur(meta, b.max)} − ${formaterValeur(meta, b.min)}) = <strong>${epciFmt(normCalc, 3)}</strong>.</p>
          ${modifiee}
        </details>
      </li>`;
    }).join('');
    const indice = typeof htmlDetailIndiceDepuis === 'function'
        ? htmlDetailIndiceDepuis(agg, "Valeurs de l'EPCI (agrégées à partir de celles de ses communes, ou modifiées à la main) ; mêmes bornes et mêmes poids que pour les communes.") : '';
    return `<h4 style="margin-top:14px;">Indicateurs de l'EPCI :</h4>
      <p class="sliders-legende">0 % = valeur la plus basse observée en Corse, 100 % = la plus haute · ▾ = valeur calculée</p>
      <ul>${lignesIndicateurs}</ul>
      <div style="display: flex; justify-content: space-between; margin: 10px 0;">
        <button onclick="epciRecalculer('${e.siren}')">🔁 Recalculer Indice</button>
        <button onclick="epciReinitialiser('${e.siren}')">🔄 Réinitialiser</button>
      </div>
      <div id="message-recalcul" class="message-recalcul" role="status" aria-live="polite" hidden></div>${indice}`;
}

// Simulation : les curseurs de l'EPCI deviennent ses valeurs agrégées ; seuls les scores de cet EPCI changent (bornes, p_k et classes restent ceux des communes)
function epciRecalculer(siren) {
    const surcharge = {};
    for (const k of EPCI_INDICATEURS) {
        const ind = 'Indicateur_' + k, input = document.getElementById(ind);
        if (!input) continue;
        const v = valeurBruteDepuisSlider(ind, input), calculee = Number(input.dataset.origine);
        if (Math.abs(v - calculee) > 1e-6 * Math.max(1, Math.abs(calculee))) surcharge[ind] = v;
    }
    if (Object.keys(surcharge).length) epciSurcharges[siren] = surcharge; else delete epciSurcharges[siren];
    epciRecalculerAvecMessage(siren, "Indice de l'EPCI recalculé avec vos valeurs. La carte en tient compte jusqu'à « Réinitialiser ».");
}

function epciReinitialiser(siren) {
    delete epciSurcharges[siren];
    epciRecalculerAvecMessage(siren, "Valeurs calculées de l'EPCI rétablies.");
}

// Recalcul puis message sous les boutons (score avant → après), à la place d'une alerte du navigateur
function epciRecalculerAvecMessage(siren, texte) {
    const e = epciDonnees && epciDonnees.epci.find(x => x.siren === siren);
    const avant = e ? indiceFinale[e.nom] : undefined;
    recalculerCarteOppChoVec();
    if (typeof afficherMessageRecalcul === 'function') afficherMessageRecalcul(texte, avant, e ? indiceFinale[e.nom] : undefined);
}

const EPCI_ONGLETS_NON_DISPONIBLES = {       // analyses qui reposent sur des données communales (l'Évolution a sa version EPCI : evolution.js)
    lisatab: 'L\'autocorrélation spatiale (LISA) est calculée par commune.',
    cahtab: 'La classification (CAH) est calculée par commune.',
    entreprisestab: 'La densité entrepreneuriale est une donnée communale.',
    correlationtab: 'Les corrélations s\'appuient sur des données communales (densité d\'entreprises, enquête de bien-être).',
};

function epciInstallerBandeaux() {
    for (const [id, raison] of Object.entries(EPCI_ONGLETS_NON_DISPONIBLES)) {
        const onglet = document.getElementById(id);
        if (!onglet || onglet.querySelector('.epci-indisponible')) continue;
        const b = document.createElement('div');
        b.className = 'epci-indisponible';
        b.innerHTML = `<strong>Analyse non disponible à l'échelle de l'EPCI.</strong> ${raison} Décochez « EPCI » dans la barre du haut pour revenir aux communes.`;
        onglet.insertBefore(b, onglet.firstChild);
    }
}

// Les deux cases du haut (EPCI pro rata des habitants / EPCI pro rata des communes) ; aucune cochée = communes
function epciMajControle() {
    const pop = document.getElementById('echelle-epci-pop'), com = document.getElementById('echelle-epci-commune');
    if (!pop || !com) return;
    pop.checked = echelleEpci === 'epci-pop';
    com.checked = echelleEpci === 'epci-commune';
    document.body.classList.toggle('mode-echelle-epci', echelleEstEPCI());
    if (typeof majLibellesEchelle === 'function') majLibellesEchelle();
    const etat = document.getElementById('echelle-epci-etat');
    if (etat) etat.textContent = echelleEpci === 'epci-pop' ? 'moyennes pondérées par la population' : echelleEpci === 'epci-commune' ? 'moyennes simples (1 commune = 1)' : 'communes';
}

// Change l'échelle d'analyse de toute l'appli ('commune' | 'epci-pop' | 'epci-commune') ; renvoie false si elle n'a pas pu être changée
async function changerEchelle(mode) {
    epciSurcharges = {};
    if (mode !== 'commune') {
        const pret = typeof bornesRef !== 'undefined' && bornesRef;
        if (!pret || !(await epciChargerDonnees())) { epciMajControle(); return false; }
        document.getElementById('epci-prorata').checked = mode === 'epci-pop';
    }
    echelleEpci = mode;
    if (mode !== 'commune') epciConstruireGeoVue();
    epciMajControle();
    const noms = mode === 'commune' ? Object.keys(indicateursCommune) : epciDonnees.epci.map(e => e.nom);
    populateCommuneSelect(Object.fromEntries(noms.map(n => [n, 1])));
    document.getElementById('resultCommune').innerHTML = '';
    for (const c of Dejasurligner.splice(0)) reinitialiserStyleCommune(c, indicateursCommune);
    recalculerCarteOppChoVec();                 // redessine toutes les analyses avec les unités de la nouvelle échelle
    if (typeof evolutionAppliquerEchelle === 'function') evolutionAppliquerEchelle();          // la série d'évolution suit aussi (série EPCI ou communale)
    return true;
}

// Ouverture de l'onglet : initialisation ici (après le changement d'onglet fait par script.js) ; panneau latéral masqué dans cet onglet
if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
    document.addEventListener('DOMContentLoaded', () => {
        epciInstallerBandeaux();
        document.addEventListener('click', e => {
            const valider = e.target.closest('.epci-valider-comparaison');
            if (!valider) return;
            const zone = e.target.closest('.epci-comparer');
            if (!zone) return;
            const autre = zone.querySelector('.epci-comparer-select').value;
            if (!autre) { zone.querySelector('.epci-comparer-erreur').hidden = false; return; }
            epciComparaisons[zone.dataset.siren] = autre;
            epciActualiserComparaisons();
        });
        const casePop = document.getElementById('echelle-epci-pop'), caseCommune = document.getElementById('echelle-epci-commune');
        if (casePop && caseCommune) {
            casePop.addEventListener('change', () => changerEchelle(casePop.checked ? 'epci-pop' : 'commune'));
            caseCommune.addEventListener('change', () => changerEchelle(caseCommune.checked ? 'epci-commune' : 'commune'));
            document.getElementById('epci-prorata').addEventListener('change', () => {       // même méthode que l'onglet EPCI : la case de l'onglet et les cases du haut restent synchronisées
                if (echelleEstEPCI()) changerEchelle(document.getElementById('epci-prorata').checked ? 'epci-pop' : 'epci-commune'); else epciMajControle();
            });
        }
        document.querySelectorAll('.tab-button').forEach(b => b.addEventListener('click', () => {
            document.body.classList.toggle('mode-epci', b.getAttribute('data-tab') === 'epcitab');
            if (b.getAttribute('data-tab') === 'epcitab') setTimeout(initialiserOngletEPCI, 0);
            setTimeout(() => { window.dispatchEvent(new Event('resize')); if (epciCarte) epciCarte.invalidateSize(); }, 150);
        }));
    });
}

if (typeof module !== 'undefined' && module.exports) {
    module.exports = { epciComparaisonHtml, epciEcartTexte, epciEcartIndicateur, epciAgreger, epciPoids, epciClasse, EPCI_INDICATEURS, EPCI_ONGLETS_NON_DISPONIBLES };
}
