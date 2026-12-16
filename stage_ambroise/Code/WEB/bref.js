// Onglet « Ma commune en bref » (premier onglet, profil décideur) : l'essentiel d'une commune sur une page.
// Indice et rang, trois dimensions, points forts et points à surveiller, évolution 2016-2021. Aucun calcul de score ici : tout vient de script.js,
// rang_fourchette.js et evolution.js. Toujours les valeurs d'origine (sans les simulations faites avec les curseurs), à l'échelle de la commune.
const BREF_DIMENSIONS = [['opp', 'Opp', 'Score_Opp'], ['cho', 'Cho', 'Score_Cho'], ['vec', 'Vec', 'Score_Vec']];
const BREF_ECART = 0.5;             // points sur 10 : en dessous, l'évolution est dite « proche » de celle des autres communes
// Cho2 (part de Français parmi les adultes) baisse quand la commune a plus d'habitants étrangers : en « point à surveiller », leur présence se lirait comme un problème
const BREF_HORS_SURVEILLANCE = ['Indicateur_Cho2'];
let brefCommune = null;
let brefReference = null;           // { indice, scores, rangs, rangsDim, medianes, medianesInd } de toutes les communes, calculé une fois
let brefSerie = null;               // serie_temporelle.json ; false si indisponible

function brefMediane(valeurs) {
  const t = valeurs.filter(Number.isFinite).sort((a, b) => a - b), m = t.length >> 1;
  return t.length % 2 ? t[m] : (t[m - 1] + t[m]) / 2;
}

function brefCalculerReference() {
  const noms = Object.keys(indicateursOrigine), ref = referencePk(modeCalculPk);
  const scores01 = calculerScores01(indicateursOrigine), brut = calculerIndiceBienEtre(scores01, ref.pk);
  const indice = Object.fromEntries(noms.map(n => [n, ref.max === ref.min ? 5 : (brut[n] - ref.min) / (ref.max - ref.min) * 10]));
  const scores = scoresDimension0a10(scores01);
  const colonne = champ => Object.fromEntries(noms.map(n => [n, scores[n][champ]]));
  return {
    n: noms.length, indice, scores, rangs: rangsIndice(indice, noms), mediane: brefMediane(Object.values(indice)),
    dims: Object.fromEntries(BREF_DIMENSIONS.map(([d, , champ]) => [d, { rangs: rangsIndice(colonne(champ), noms), mediane: brefMediane(Object.values(colonne(champ))) }])),
    medianesInd: Object.fromEntries(Object.keys(NOMS_SIMPLES).map(ind => [ind, brefMediane(noms.map(n => indicateursOrigine[n][ind]))]))
  };
}

// Évolution de la commune et médiane des communes, pour l'indice et chaque dimension
function brefEvolution(serie, commune) {
  if (!serie || !serie.communes[commune]) return null;
  const [a0, a1] = serie.annees;
  return ['OppChoVec', 'Opp', 'Cho', 'Vec'].map(v => ({
    variable: v, avant: evolutionValeur(serie, commune, a0, v), apres: evolutionValeur(serie, commune, a1, v),
    variation: evolutionVariation(serie, commune, v), mediane: brefMediane(Object.keys(serie.communes).map(c => evolutionVariation(serie, c, v)))
  }));
}

function brefHtmlPoints(points, fort) {
  if (!points.length) return `<p class="bref-vide">${fort ? 'Aucun indicateur dans le quart des communes les mieux placées.' : 'Aucun point à surveiller parmi les indicateurs retenus.'}</p>`;
  return `<ul>${points.map(x => {
    const texte = v => formaterValeur(META_INDICATEURS[x.ind], v).replace(/ des habitants en quartier prioritaire| à 20 min/, '');       // déjà dit par le nom du point
    const valeur = VALEUR_PARLANTE.has(x.ind) ? `<strong>${texte(x.valeur)}</strong> <span class="bref-mediane">· médiane corse : ${texte(brefReference.medianesInd[x.ind])}</span>` : '';
    return `<li class="dim-${dimensionIndicateur(x.ind)}"><span class="bref-point-nom">${x.nom.charAt(0).toUpperCase() + x.nom.slice(1)}</span><span class="bref-point-rang">${ordinalFr(x.rang)} sur ${x.n}</span>${valeur ? `<span class="bref-point-valeur">${valeur}</span>` : ''}</li>`;
  }).join('')}</ul>`;
}

function brefHtmlEvolution(commune) {
  if (!window.SITE_EVOLUTION) return '';
  let corps;
  const evo = brefEvolution(brefSerie, commune);
  if (brefSerie === null) corps = '<p class="bref-vide">Chargement…</p>';
  else if (!evo) corps = '<p class="bref-vide">Évolution indisponible pour cette commune.</p>';
  else {
    const [a0, a1] = brefSerie.annees, ecart = evo[0].variation - evo[0].mediane;
    const phrase = Math.abs(ecart) <= BREF_ECART ? 'proche de celle des autres communes corses' : ecart > 0 ? 'plus favorable que dans la plupart des communes corses' : 'moins favorable que dans la plupart des communes corses';
    const nom = v => v === 'OppChoVec' ? 'Indice OppChoVec' : NOMS_DIMENSIONS[v.toLowerCase()];
    corps = `<p>Entre ${a0} et ${a1}, l'évolution de l'indice est <strong>${phrase}</strong>.</p>
      <div class="calcul-defile"><table class="calcul-grand"><thead><tr><th scope="col">Note sur 10</th><th scope="col">${a0}</th><th scope="col">${a1}</th><th scope="col">Évolution</th><th scope="col">Médiane des communes</th></tr></thead><tbody>
      ${evo.map(e => `<tr class="${e.variable === 'OppChoVec' ? 'bref-ligne-indice' : 'dim-' + e.variable.toLowerCase()}"><td>${nom(e.variable)}</td><td>${fmtDetail(e.avant, 1)}</td><td>${fmtDetail(e.apres, 1)}</td><td><strong>${evolutionSigne(e.variation, 1)}</strong></td><td>${evolutionSigne(e.mediane, 1)}</td></tr>`).join('')}
      </tbody></table></div>
      <p class="calcul-note">Ces notes sont calculées avec des sources comparables dans le temps : elles ne se comparent pas à l'indice actuel affiché en haut.</p>`;
  }
  return `<section class="bref-bloc"><h3>Évolution</h3>${corps}<button type="button" class="bref-lien" data-vers="evolutiontab">Voir l'évolution en détail →</button></section>`;
}

function htmlOngletBref(commune) {
  const r = brefReference, note = r.indice[commune], rang = r.rangs[commune];
  const { forts, faibles } = pointsFortsFaibles(indicateursOrigine[commune], commune, BREF_HORS_SURVEILLANCE);
  const battues = Object.values(r.indice).filter(v => v < note).length;
  return `<h2 class="bref-nom">${echapperHtml(commune)}</h2>
    ${htmlPopulationCommune(commune)}
    <div class="bref-chiffres">
      <div class="bref-chiffre"><span>Indice OppChoVec</span><strong>${fmtDetail(note, 1)} <small>/ 10</small></strong><em>médiane corse : ${fmtDetail(r.mediane, 1)}</em></div>
      <div class="bref-chiffre"><span>Rang en Corse</span><strong>${ordinalFr(rang)} <small>sur ${r.n}</small></strong><em>devant ${fmtDetail(100 * battues / (r.n - 1), 0)} % des autres communes</em></div>
    </div>
    <section class="bref-bloc"><h3>Les trois dimensions</h3>
      ${BREF_DIMENSIONS.map(([d, , champ]) => {
        const v = r.scores[commune][champ], { rangs, mediane } = r.dims[d];
        return `<div class="bref-dimension dim-${d}"><span class="bref-dimension-nom">${NOMS_DIMENSIONS[d]}</span>
          <span class="bref-barre"><span class="bref-barre-remplie" style="width:${v * 10}%"></span><span class="bref-repere" style="left:${mediane * 10}%" title="Médiane corse : ${fmtDetail(mediane, 1)} / 10"></span></span>
          <span class="bref-dimension-note"><strong>${fmtDetail(v, 1)} / 10</strong> · ${ordinalFr(rangs[commune])}</span></div>`;
      }).join('')}
      <p class="calcul-note">Trait noir : médiane des communes corses. 0 et 10 sont la commune la moins bien et la mieux placée.</p>
      <button type="button" class="bref-lien" data-vers="oppchovectab">Voir sur la carte →</button>
    </section>
    <div class="bref-points">
      <section class="bref-bloc bref-forts"><h3>Points forts</h3>${brefHtmlPoints(forts, true)}</section>
      <section class="bref-bloc bref-faibles"><h3>Points à surveiller</h3>${brefHtmlPoints(faibles, false)}</section>
    </div>
    <p class="calcul-note">Point fort : dans le quart des communes corses les mieux placées. Point à surveiller : dans le quart le moins bien placé. Trois au plus de chaque côté. La part des adultes ayant le droit de vote n'est pas retenue dans les points à surveiller ; sa valeur est dans la fiche, à gauche. Le rang compare les communes entre elles, il ne dit pas si un niveau est suffisant.</p>
    ${brefHtmlEvolution(commune)}
    <p class="calcul-note">Page à l'échelle de la commune, sans les simulations faites avec les curseurs.</p>`;
}

async function brefChargerSerie() {
  try { brefSerie = await evolutionChargerSerie(); } catch (e) { console.warn('En bref : évolution indisponible', e); brefSerie = false; }
  rafraichirBref();
}

// (Re)dessine l'onglet ; commune : celle qui vient d'être choisie (facultatif). Sans effet si l'onglet n'est pas sur la page (autres profils).
function rafraichirBref(commune) {
  const zone = document.getElementById('bref-contenu');
  if (!zone || !bornesRef) return;
  const choix = document.getElementById('bref-commune');
  if (!brefReference) {                                  // premier passage : liste des communes, liens vers les autres onglets, série temporelle
    brefReference = brefCalculerReference();
    for (const nom of Object.keys(indicateursOrigine).sort((a, b) => a.localeCompare(b, 'fr'))) choix.add(new Option(nom, nom));
    choix.addEventListener('change', () => brefChoisir(choix.value));
    zone.addEventListener('click', e => { const lien = e.target.closest('.bref-lien'); if (lien) document.querySelector(`.tab-button[data-tab="${lien.dataset.vers}"]`).click(); });
    if (window.SITE_EVOLUTION) brefChargerSerie();
  }
  if (commune && indicateursOrigine[commune]) brefCommune = commune;       // un EPCI choisi dans le panneau ne change pas cette page
  choix.value = brefCommune || '';
  zone.innerHTML = brefCommune ? htmlOngletBref(brefCommune) : '<p class="bref-invite">Choisissez une commune pour voir son indice, ses points forts, ses points à surveiller et son évolution.</p>';
}

// Choix fait dans l'onglet : le panneau de gauche et les cartes suivent (sauf à l'échelle EPCI, où ils montrent des EPCI)
function brefChoisir(nom) {
  if (!nom) return;
  if (enModeEpci()) return rafraichirBref(nom);
  document.getElementById('communeSelect').value = nom;
  document.getElementById('validerCommune').click();
}
