// Onglet « Calcul » (premier onglet, profil chercheur) : le calcul de l'indice OppChoVec étape par étape, avec les chiffres d'une commune.
// Lit les fonctions et données de script.js (indicateursOrigine, bornesRef, referencePk, explicationIndicateur…) : aucune formule de score n'est recopiée ici.
const CALCUL_DIMENSIONS = [
  { d: 'opp', nom: 'Opp', champ: 'Score_Opp', cles: ['Opp1', 'Opp2', 'Opp3', 'Opp4'] },
  { d: 'cho', nom: 'Cho', champ: 'Score_Cho', cles: ['Cho1', 'Cho2'] },
  { d: 'vec', nom: 'Vec', champ: 'Score_Vec', cles: ['Vec1', 'Vec2', 'Vec3', 'Vec4'] }
];
let calculCommune = 'Corte';       // commune de l'exemple : celle du panneau de gauche, ou celle choisie dans l'onglet

// Valeur brute d'un indicateur, dans son unité (Cho1 reste l'exponentielle : c'est elle qui est normalisée)
function calculValeur(cle, v) {
  return formaterValeur({ ...META_INDICATEURS['Indicateur_' + cle], texte: null }, v);
}

// Tous les chiffres de l'exemple ; null si la commune est inconnue
function calculerExemple(commune) {
  const origine = indicateursOrigine[commune];
  if (!origine || !bornesRef) return null;
  const norm = normaliserDonnees({ [commune]: origine }, bornesRef.min, bornesRef.max)[commune];
  const scores = calculerScoresParCommune({ [commune]: norm })[commune];
  const ref = referencePk(modeCalculPk);
  const termes = CALCUL_DIMENSIONS.map(({ champ }, i) => ref.pk[i] * Math.pow(scores[champ], 1.5));
  const somme = termes.reduce((a, b) => a + b, 0);
  const brut = calculerIndiceBienEtre({ [commune]: scores }, ref.pk)[commune];
  const sur10 = ref.max === ref.min ? 5 : (brut - ref.min) / (ref.max - ref.min) * 10;
  return { origine, norm, scores, ref, termes, somme, brut, sur10 };
}

function calculEtape(n, titre, contenu) {
  return `<section class="calcul-etape"><h3><span class="calcul-numero" aria-hidden="true">${n}</span>${titre}</h3>${contenu}</section>`;
}

// Étape 1 : un volet dépliable par indicateur (définition, source, formule et chiffres de la commune), avec la valeur de la commune à droite
function calculHtmlIndicateur(cle, commune, ex) {
  const nom = 'Indicateur_' + cle;
  const detail = detailsCalcul?.[commune]?.[cle];
  const expl = detail && explicationIndicateur(cle, detail);
  return `<details class="calcul-indicateur" data-cle="${cle}">
    <summary><span class="indicateur-code">${cle}</span> <span class="calcul-indicateur-nom">${TITRES_INDICATEURS[nom][0]}</span><span class="calcul-valeur-commune">${calculValeur(cle, ex.origine[nom])}</span></summary>
    <p>${DESCRIPTIONS_INDICATEURS[nom]}</p>
    ${expl ? `<p><strong>Formule.</strong> ${expl.formule}</p>${tableauDetail(cle, expl.lignes)}${expl.note ? `<p class="calcul-note">${expl.note}</p>` : ''}` : ''}
  </details>`;
}

function calculTable(entetes, lignes) {
  return `<div class="calcul-defile"><table class="calcul-grand"><thead><tr>${entetes.map(e => `<th scope="col">${e}</th>`).join('')}</tr></thead><tbody>${lignes.join('')}</tbody></table></div>`;
}

function htmlOngletCalcul(commune) {
  const ex = calculerExemple(commune);
  if (!ex) return '';
  const nomCommune = echapperHtml(commune);
  const f = fmtDetail;
  const { p1, p2 } = detailPkBetti(calculerScores01(indicateursOrigine));

  const etape1 = `<p>Chaque commune est décrite par 10 indicateurs, répartis en trois dimensions. À droite, la valeur de ${nomCommune}, dans l'unité de l'indicateur. Cliquez sur un indicateur pour voir sa définition, sa source et sa formule.</p>
    <div class="calcul-dimensions">${CALCUL_DIMENSIONS.map(({ d, nom, cles }) => `<div class="calcul-carte dim-${d}"><h4><span>${nom} · ${NOMS_DIMENSIONS[d]}</span><span class="calcul-valeur-commune">${nomCommune}</span></h4>${cles.map(c => calculHtmlIndicateur(c, commune, ex)).join('')}</div>`).join('')}</div>`;

  const etape2 = `<p>Les indicateurs n'ont pas la même unité. Chacun est ramené entre 0 (plus petite valeur des ${Object.keys(indicateursOrigine).length} communes) et 1 (plus grande).</p>
    <p class="calcul-formule">x′ = (x − min) ÷ (max − min)</p>
    ${calculTable(['Indicateur', 'Minimum', 'Maximum', nomCommune, 'Normalisé'], CALCUL_DIMENSIONS.flatMap(({ d, cles }) => cles.map(c => {
      const n = 'Indicateur_' + c;
      return `<tr class="dim-${d}"><td>${c} · ${TITRES_INDICATEURS[n][0]}</td><td>${calculValeur(c, bornesRef.min[n])}</td><td>${calculValeur(c, bornesRef.max[n])}</td><td>${calculValeur(c, ex.origine[n])}</td><td><strong>${f(ex.norm[n], 3)}</strong></td></tr>`;
    })))}`;

  const etape3 = `<p>Chaque dimension est la moyenne simple de ses indicateurs normalisés.</p>
    ${calculTable(['Dimension', 'Calcul', 'Valeur'], CALCUL_DIMENSIONS.map(({ d, nom, champ, cles }) =>
      `<tr class="dim-${d}"><td>${nom} · ${NOMS_DIMENSIONS[d]}</td><td>(${cles.map(c => f(ex.norm['Indicateur_' + c], 3)).join(' + ')}) ÷ ${cles.length}</td><td><strong>${f(ex.scores[champ], 3)}</strong></td></tr>`))}
    <p class="calcul-note">Les cartes Opp, Cho et Vec montrent ces valeurs ramenées sur 0-10 (minimum et maximum de la Corse). Ce passage sur 10 ne sert qu'à l'affichage : l'indice utilise les valeurs ci-dessus.</p>`;

  const etape4 = `<p>Les poids viennent des données, selon la méthode de Betti et al. (2008). Une dimension pèse plus si elle varie beaucoup d'une commune à l'autre (p¹) et si elle est peu corrélée aux deux autres (p²).</p>
    <p class="calcul-formule">p¹<sub>k</sub> = écart type<sub>k</sub> ÷ moyenne<sub>k</sub> &nbsp;&nbsp; p²<sub>k</sub> = 1 ÷ moyenne des |corrélations| de k avec les trois dimensions (elle-même comprise)<br>p<sub>k</sub> = p¹<sub>k</sub> × p²<sub>k</sub>, ramené à un total de 1</p>
    ${calculTable(['Dimension', 'p¹ (dispersion)', 'p² (faible corrélation)', 'Poids p'], CALCUL_DIMENSIONS.map(({ d, nom }, i) =>
      `<tr class="dim-${d}"><td>${nom} · ${NOMS_DIMENSIONS[d]}</td><td>${f(p1[i], 3)}</td><td>${f(p2[i], 3)}</td><td><strong>${f(100 * ex.ref.pk[i], 1)} %</strong></td></tr>`))}
    <p class="calcul-note">Ces poids sont les mêmes pour toutes les communes.</p>`;

  const etape5 = `<p>Les trois dimensions sont combinées avec une fonction à deux paramètres : β = 1,5 règle la substitution entre dimensions, α = 2,5 règle la forme de l'indice.</p>
    <p class="calcul-formule">S = Σ p<sub>k</sub> × dimension<sub>k</sub><sup>β</sup> &nbsp;&nbsp; indice brut = (1/3) × S<sup>α/β</sup></p>
    <p>S = ${CALCUL_DIMENSIONS.map(({ champ }, i) => `${f(ex.ref.pk[i], 3)} × ${f(ex.scores[champ], 3)}<sup>1,5</sup>`).join(' + ')} = <strong>${f(ex.somme, 4)}</strong><br>
    Indice brut = (1/3) × ${f(ex.somme, 4)}<sup>2,5/1,5</sup> = <strong>${f(ex.brut, 4)}</strong></p>`;

  const bornes = ex.ref.jenks;
  let classe = bornes.slice(1, -1).findIndex(b => ex.sur10 <= b);
  if (classe < 0) classe = bornes.length - 2;
  const etape6 = `<p>L'indice brut est ramené sur 0-10 : 0 pour la commune corse la plus basse, 10 pour la plus haute.</p>
    <p class="calcul-formule">indice = (brut − min) ÷ (max − min) × 10</p>
    <p>(${f(ex.brut, 4)} − ${f(ex.ref.min, 4)}) ÷ (${f(ex.ref.max, 4)} − ${f(ex.ref.min, 4)}) × 10 = <strong class="calcul-resultat">${f(ex.sur10, 2)} / 10</strong></p>
    <p>Sur la carte, les communes sont réparties en 5 classes par la méthode de Jenks. ${nomCommune} est dans la classe ${classe + 1}.</p>
    <ol class="calcul-classes">${colorsJenks.map((c, i) => `<li${i === classe ? ' class="calcul-classe-ici"' : ''}><span style="background:${c}"></span>${f(bornes[i], 2)} à ${f(bornes[i + 1], 2)}</li>`).join('')}</ol>
    <p class="calcul-note">L'indice classe les communes corses entre elles : un 0 ne veut pas dire « aucun bien-être » et il ne se compare pas à d'autres régions. À l'échelle EPCI, chaque indicateur est d'abord la moyenne des communes, puis le calcul est le même.</p>`;

  return calculEtape(1, 'Mesurer 10 indicateurs', etape1)
    + calculEtape(2, 'Normaliser entre 0 et 1', etape2)
    + calculEtape(3, 'Faire la moyenne par dimension', etape3)
    + calculEtape(4, 'Calculer le poids de chaque dimension', etape4)
    + calculEtape(5, "Combiner en un indice", etape5)
    + calculEtape(6, 'Passer sur 0-10', etape6);
}

// (Re)dessine l'onglet ; commune : nouvelle commune de l'exemple (facultatif). Sans effet si l'onglet n'est pas sur la page (autres profils).
function rafraichirCalcul(commune) {
  const zone = document.getElementById('calcul-etapes');
  if (!zone || !bornesRef) return;
  if (commune && indicateursOrigine[commune]) calculCommune = commune;
  const choix = document.getElementById('calcul-commune');
  if (!choix.options.length) {
    for (const nom of Object.keys(indicateursOrigine).sort((a, b) => a.localeCompare(b, 'fr'))) choix.add(new Option(nom, nom));
    choix.addEventListener('change', () => rafraichirCalcul(choix.value));
  }
  choix.value = calculCommune;
  const ouverts = [...zone.querySelectorAll('.calcul-indicateur[open]')].map(e => e.dataset.cle);       // les volets ouverts le restent
  zone.innerHTML = htmlOngletCalcul(calculCommune);
  // en tête de page : la commune d'exemple et son indice, résultat de l'étape 6
  document.getElementById('calcul-exemple').innerHTML = `Tous les chiffres de cette page sont ceux de <strong>${echapperHtml(calculCommune)}</strong>, prise comme exemple. Son indice OppChoVec vaut <strong>${fmtDetail(calculerExemple(calculCommune).sur10, 2)} / 10</strong> : les étapes ci-dessous montrent comment on arrive à ce résultat.`;
  for (const cle of ouverts) zone.querySelector(`.calcul-indicateur[data-cle="${cle}"]`).open = true;
}
