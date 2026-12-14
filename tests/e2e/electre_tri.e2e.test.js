'use strict';
// Onglet ELECTRE TRI dans un vrai navigateur : carte colorée par classe (= référence Python), affectations pessimiste et optimiste, réglages dans le panneau de gauche,
// fiche d'une commune lisible d'un coup d'œil (échelle avec fourchette, points forts et faibles, jauges), recalcul quand on modifie une commune.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test, avecAppli: ouvrirProfil, sauter, lireJson, RACINE } = require('./helpers/contexte');
const avecAppli = (corps, options = {}) => ouvrirProfil(corps, { profil: 'chercheur', ...options });       // onglet réservé au profil chercheur

const params = lireJson('electre_tri_parametres.json');
const reference = JSON.parse(fs.readFileSync(path.join(RACINE, 'tests', 'fixtures', 'electre_tri_reference.json'), 'utf8'));
const communes = reference.communes;
const BETTI = ['cho1_seul', 'p20_50_80'].flatMap((b) => ['betti_corse', 'betti_france', 'betti_france_p1p99'].map((p) => `${b}_${p}`));
// six configurations « Opp3 : usage / arrêt » (analyse de sensibilité)
const OPP3 = ['usage', 'arret', 'offre', 'offre_1km'].flatMap((v) => ['egaux', 'betti_corse', 'betti_france_p1p99'].map((p) => `p20_50_80_${v}${p === 'egaux' ? '' : `_${p}`}`));
// Deux référentiels depuis le 2026-11-20 : l'onglet s'ouvre « par rapport à la Corse » (CORSE) ; la plupart des tests portent sur le référentiel France (DEFAUT, choisi par ouvrir())
const CORSE = params.configuration_defaut, LAM_CORSE = params.configurations[CORSE].lambda.defaut;
const DEFAUT = params.referentiels.france.configuration, LAM = params.configurations[DEFAUT].lambda.defaut;
// clé du jeu de la référence : les jeux de la version précédente (quartiles_bruts) n'ont pas de préfixe « config= »
const cle = (lam, veto, opp2, config = DEFAUT) => `${config === 'quartiles_bruts' ? '' : `config=${config};`}lambda=${lam.toFixed(2)};veto=${veto ? '3.0' : 'aucun'};opp2=${opp2 ? 'inverse' : 'normal'}`;
const lam2 = (x) => x.toFixed(2).replace('.', ',');

// ouvre l'onglet (référentiel Corse par défaut) puis passe « par rapport à la France » (sauf referentiel = 'corse')
const ouvrir = async (page, referentiel = 'france') => {
  await page.click('.tab-button[data-tab="electretab"]');
  await page.waitForFunction(() => typeof electreCouche !== 'undefined' && electreCouche && electreEtat.noms.length === 360);
  if (referentiel === 'france') {
    await page.check('input[name="electre-referentiel"][value="france"]');
    await page.waitForFunction((c) => electreEtat.configuration === c, DEFAUT);
  }
};
const classesPage = (page) => page.evaluate(() => ({ noms: electreEtat.noms, pess: electreEtat.pess, opt: electreEtat.opt }));
const comparer = (r, g, msg) => {
  const idx = Object.fromEntries(r.noms.map((n, i) => [n, i]));
  const ecarts = communes.filter((c, i) => r.pess[idx[c]] !== g.pessimiste[i] || r.opt[idx[c]] !== g.optimiste[i]);
  assert.deepEqual(ecarts, [], `${msg} : ${ecarts.length} communes différentes`);
};

test('ELECTRE TRI : l\'onglet s\'ouvre, la carte colore chaque commune selon sa classe (= référence Python), catégories C₁ à C₄, le panneau de gauche montre les paramètres', { skip: sauter }, async () => {
  await avecAppli(async ({ page, nouvellesErreurs }) => {
    assert.ok(await page.locator('aside').isVisible());
    await ouvrir(page);
    assert.ok(await page.locator('#electre-parametres').isVisible(), 'paramètres dans le panneau de gauche');
    assert.ok(!(await page.locator('#communeSelect').isVisible()), 'sélection de commune dans l’autre volet');
    const legende = await page.locator('#electre-legende').innerText();
    for (const c of ['C₁ : sous b₁', 'C₂ : entre b₁ et b₂', 'C₃ : entre b₂ et b₃', 'C₄ : au-dessus de b₃']) assert.ok(legende.includes(c), c);
    const g = reference.grille[cle(LAM, false, false)];
    comparer(await classesPage(page), g, `classes par défaut (configuration ${DEFAUT}, λ = ${lam2(LAM)})`);
    // couleur de chaque polygone = couleur de la classe de la vue prudente
    const couleurs = await page.evaluate(() => { const o = {}; electreCouche.eachLayer((l) => { o[l._electreNom] = l.options.fillColor; }); return o; });
    assert.equal(Object.keys(couleurs).length, 360);
    communes.forEach((c, i) => assert.equal(couleurs[c], params.classes[g.pessimiste[i]].couleur, c));
    // barres : Corse (effectifs de la vue prudente) puis France ; 4 segments chacune
    const barres = page.locator('#electre-resume .electre-barre-ligne');
    assert.equal(await barres.count(), 3, 'pessimiste, optimiste, France');
    const effectifs = [0, 1, 2, 3].map((h) => g.pessimiste.filter((x) => x === h).length);
    const nCorse = await barres.nth(0).locator('.electre-segment').evaluateAll((s) => s.map((x) => Number(x.dataset.n)));
    assert.deepEqual(nCorse, effectifs, 'effectifs pessimistes = référence Python');
    const nOpt = await barres.nth(1).locator('.electre-segment').evaluateAll((s) => s.map((x) => Number(x.dataset.n)));
    assert.deepEqual(nOpt, [0, 1, 2, 3].map((h) => g.optimiste.filter((x) => x === h).length), 'effectifs optimistes');
    assert.equal(await barres.nth(2).locator('.electre-segment').count(), 4);
    const largeurs = await barres.nth(2).locator('.electre-segment').evaluateAll((s) => s.map((x) => parseFloat(x.style.width)));
    assert.ok(Math.abs(largeurs.reduce((a, b) => a + b, 0) - 100) < 0.5, `la barre de la France somme à 100 % : ${largeurs}`);
    const lead = (await page.locator('#electre-resume .electre-lead').textContent()).replace(/\s+/g, ' ');
    const incomp = g.pessimiste.filter((x, i) => x !== g.optimiste[i]).length;
    assert.ok(lead.includes(`${incomp} communes ont deux affectations différentes`), lead);
    const partFrance = Math.round(params.configurations[DEFAUT].calibrage_france.resultats.find((r) => r.lambda === LAM).pessimiste[0]);
    assert.ok(lead.includes(`contre ${partFrance} % des communes françaises`), lead);
    assert.equal(await page.locator('#electre-resume .electre-lead li').count(), 3);
    // explications techniques repliées
    assert.ok(!(await page.locator('#electre-resume .electre-plus > div').first().isVisible()), 'le détail est replié');
    assert.equal(await page.locator('#electre-legende .electre-classe').count(), 4);
    assert.deepEqual(nouvellesErreurs(), []);
  });
});

test('ELECTRE TRI : les réglages (λ, veto) sont dans le panneau de gauche et redonnent les classes de la référence Python', { skip: sauter }, async () => {
  await avecAppli(async ({ page, nouvellesErreurs }) => {
    await ouvrir(page);
    assert.ok(await page.locator('#electre-lambda').isVisible(), 'réglages dans le panneau de gauche');
    assert.equal((await page.locator('#electre-lambda-val').textContent()).trim(), lam2(LAM), 'λ par défaut de la configuration');
    const reglerLambda = (lam) => page.$eval('#electre-lambda', (el, v) => { el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })); }, lam);
    await reglerLambda(0.6);
    comparer(await classesPage(page), reference.grille[cle(0.60, false, false)], 'λ = 0,60');
    assert.equal((await page.locator('#electre-lambda-val').textContent()).trim(), '0,60');
    await reglerLambda(0.8);
    comparer(await classesPage(page), reference.grille[cle(0.80, false, false)], 'λ = 0,80');
    await reglerLambda(LAM);
    await page.check('#electre-veto');
    comparer(await classesPage(page), reference.grille[cle(LAM, true, false)], `λ = ${lam2(LAM)} avec veto`);
    await page.uncheck('#electre-veto');
    comparer(await classesPage(page), reference.grille[cle(LAM, false, false)], 'retour aux réglages par défaut');
    assert.deepEqual(nouvellesErreurs(), []);
  });
});

test('ELECTRE TRI : le choix de la configuration (celle du rapport par défaut, les autres en analyses de sensibilité) redonne les classes de la référence Python', { skip: sauter }, async () => {
  await avecAppli(async ({ page, nouvellesErreurs }) => {
    await ouvrir(page);
    assert.deepEqual(await page.locator('#electre-config option').evaluateAll((o) => o.map((x) => x.value)),
      Object.keys(params.configurations));
    assert.deepEqual((await page.locator('#electre-config option').evaluateAll((o) => o.map((x) => x.value))).slice(0, 2), [CORSE, DEFAUT], 'les deux référentiels en tête de liste');
    const libelles = await page.locator('#electre-config option').evaluateAll((o) => o.map((x) => x.textContent));
    for (const c of OPP3) assert.ok(libelles[Object.keys(params.configurations).indexOf(c)].includes(c.includes('_usage') ? 'Opp3 : usage' : c.includes('_offre_1km') ? 'Opp3 : offre de transport (1 km' : c.includes('_offre') ? 'Opp3 : offre de transport (500 m)' : 'Opp3 : arrêt (analyse de sensibilité)'), `libellé de ${c}`);
    assert.equal(await page.locator('#electre-config').inputValue(), DEFAUT, 'référentiel France choisi par les boutons');
    for (const config of ['quartiles_bruts', 'cho1_haut_seul', 'cho1_seul', 'p20_50_80', 'p10_50_90', 'p20_50_80_hybride', 'p10_50_90_hybride', ...BETTI, ...OPP3, 'corse_p20_50_80_betti_corse', CORSE, 'v2']) {
      await page.selectOption('#electre-config', config);
      const lam = params.configurations[config].lambda.defaut;
      assert.equal((await page.locator('#electre-lambda-val').textContent()).trim(), lam2(lam), `${config} : λ par défaut`);
      assert.equal(Number(await page.locator('#electre-lambda').inputValue()), lam);
      comparer(await classesPage(page), reference.grille[cle(lam, false, false, config)], `${config} au λ par défaut`);
      // et avec un autre λ et le veto
      await page.$eval('#electre-lambda', (el, v) => { el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })); }, 0.6);
      comparer(await classesPage(page), reference.grille[cle(0.60, false, false, config)], `${config}, λ = 0,60`);
      await page.check('#electre-veto');
      comparer(await classesPage(page), reference.grille[cle(0.60, true, false, config)], `${config}, λ = 0,60 avec veto`);
      await page.uncheck('#electre-veto');
    }
    // configuration « betti » : la fiche d'une commune affiche les poids de la configuration (poids de Betti de la France, partagés à égalité dans la dimension)
    await page.selectOption('#electre-config', 'p20_50_80_betti_france');
    await page.evaluate(() => electreSelectionner('Ajaccio'));
    const fiche = ((await page.locator('#electre-fiche').textContent()) || '').replace(/\s+/g, ' ');
    const w = params.configurations.p20_50_80_betti_france.poids;
    for (const k of ['Opp1', 'Cho1', 'Vec1']) {
      const txt = `${(100 * w[k]).toLocaleString('fr-FR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} %`;
      assert.ok(fiche.includes(txt), `poids de ${k} (${txt}) absent de la fiche`);
    }
    // configurations « Opp3 » : l'onglet voit l'Opp3 de la variante (Opp3 de l'appli + décalage) ; l'Opp3 de l'appli et l'indice ne changent pas
    const opp3Appli = await page.evaluate(() => Number(indicateursCommune.Ajaccio.Indicateur_Opp3));
    const indiceAvant = await page.evaluate(() => indiceFinale.Ajaccio);
    for (const [config, delta] of [['p20_50_80_usage', params.configurations.p20_50_80_usage.opp3.delta.Ajaccio ?? 0], ['p20_50_80_arret_betti_corse', params.configurations.p20_50_80_arret_betti_corse.opp3.delta.Ajaccio ?? 0], ['p20_50_80', 0]]) {
      await page.selectOption('#electre-config', config);
      assert.equal(await page.evaluate(() => electreValeurs('Ajaccio')[2]), opp3Appli + delta, `${config} : Opp3 d'Ajaccio vu par l'onglet`);
      assert.equal(await page.evaluate(() => Number(indicateursCommune.Ajaccio.Indicateur_Opp3)), opp3Appli, 'Opp3 de l\'appli inchangé');
    }
    assert.equal(await page.evaluate(() => indiceFinale.Ajaccio), indiceAvant, 'indice de l\'appli inchangé');
    assert.equal(await page.locator('#electre-config').inputValue(), 'p20_50_80');
    // version précédente : on retrouve ses effectifs de la Corse
    await page.selectOption('#electre-config', 'quartiles_bruts');
    const g = reference.grille['lambda=0.70;veto=aucun;opp2=normal'];
    const nCorse = await page.locator('#electre-resume .electre-barre-ligne').nth(0).locator('.electre-segment').evaluateAll((s) => s.map((x) => Number(x.dataset.n)));
    assert.deepEqual(nCorse, [0, 1, 2, 3].map((h) => g.pessimiste.filter((x) => x === h).length));
    assert.deepEqual(nouvellesErreurs(), []);
  });
});

test('ELECTRE TRI : fiche d\'une commune (échelle avec fourchette, points forts et faibles, 10 jauges, calcul replié) et cartes « profil contrasté » et « fiabilité »', { skip: sauter }, async () => {
  await avecAppli(async ({ page, nouvellesErreurs }) => {
    await ouvrir(page);
    const g = reference.grille[cle(LAM, false, false)];
    const k0 = communes.findIndex((c, i) => g.pessimiste[i] !== g.optimiste[i]), nom = communes[k0];
    assert.ok(k0 >= 0, 'il existe une commune à profil contrasté');
    await page.evaluate((n) => electreSelectionner(n), nom);
    const fiche = page.locator('#electre-fiche');
    const texte = (await fiche.textContent()).replace(/\s+/g, ' ');
    for (const mot of [nom, 'pessimiste', 'optimiste', 'Critères ≥ b₂', 'Critères < b₁', 'Relations de surclassement', 'σ(a, b)', 'incomparable', 'Robustesse', 'Voir le calcul']) assert.ok(texte.includes(mot), `« ${mot} » absent : ${texte.slice(0, 200)}`);
    // échelle : la fourchette va de la vue prudente à la vue favorable de la référence
    const i = k0;
    const dedans = await fiche.locator('.electre-marche.dedans .electre-marche-nom').allTextContents();
    assert.deepEqual(dedans, ['C₁', 'C₂', 'C₃', 'C₄'].slice(g.pessimiste[i], g.optimiste[i] + 1));
    assert.ok((await fiche.locator('.electre-verdict').textContent()).includes('incomparable à b'));
    // 10 jauges (une par indicateur) et des points forts / faibles en mots simples
    assert.equal(await fiche.locator('.electre-ligne-jauge').count(), 10);
    for (const nom of ['Éducation', 'Revenu', 'Services', 'Logement']) assert.ok(texte.includes(nom), nom);
    assert.ok(!texte.includes('Indicateur_'), 'pas de code interne');
    const forts = await fiche.locator('.electre-pt.fort').allTextContents(), faibles = await fiche.locator('.electre-pt.faible').allTextContents();
    assert.ok(forts.length >= 1 && faibles.length >= 1, `forts : ${forts} ; faibles : ${faibles}`);
    // le calcul est replié ; une fois déplié : 3 profils + 10 indicateurs
    assert.ok(!(await fiche.locator('.electre-calcul table').first().isVisible()), 'calcul replié');
    await fiche.locator('.electre-calcul > summary').click();
    assert.equal(await fiche.locator('.electre-relations tr').count(), 4, '3 profils + en-tête');
    assert.ok(await fiche.locator('.electre-relations').isVisible(), 'relations visibles sans déplier');
    assert.equal(await fiche.locator('.electre-calcul table').first().locator('tr').count(), 11, '10 indicateurs + en-tête');
    assert.equal(await fiche.locator('.electre-calcul table.electre-seuils').locator('tr').count(), 11, 'seuils q / p de chaque profil : 10 indicateurs + en-tête');
    assert.ok((await fiche.locator('.electre-calcul table.electre-seuils').textContent()).includes('Quartiers prioritaires'));
    // la commune sélectionnée est entourée en jaune
    assert.equal(await page.evaluate((n) => { let c; electreCouche.eachLayer((l) => { if (l._electreNom === n) c = l.options.color; }); return c; }, nom), '#ffcc00');
    // fiabilité : calculée en arrière-plan (400 tirages), affichée en mots
    await page.waitForFunction(() => electreEtat.stab && electreEtat.stab.length === 360, null, { timeout: 20000 });
    assert.ok(/Robustesse : C[₁₂₃₄] dans \d+ % des tirages/.test((await fiche.textContent()).replace(/\s+/g, ' ')));
    assert.ok(await fiche.locator('.electre-calcul').evaluate((d) => d.open), 'le bloc déplié reste ouvert quand la fiche est redessinée');
    // cartes « profil contrasté » et « fiabilité » : couleurs cohérentes avec les calculs
    await page.selectOption('#electre-carte', 'incomparable');
    const coul = await page.evaluate(() => { const o = {}; electreCouche.eachLayer((l) => { o[l._electreNom] = l.options.fillColor; }); return o; });
    communes.forEach((c, k) => {
      const ecart = Math.min(2, g.optimiste[k] - g.pessimiste[k]);
      assert.equal(coul[c], ['#e5e5e5', '#9e9ac8', '#54278f'][ecart], c);
    });
    await page.selectOption('#electre-carte', 'stabilite');
    assert.equal(await page.locator('#electre-legende .electre-classe').count(), 4);
    const nbCouleurs = await page.evaluate(() => { const s = new Set(); electreCouche.eachLayer((l) => s.add(l.options.fillColor)); return s.size; });
    assert.ok(nbCouleurs >= 2, 'plusieurs niveaux de fiabilité');
    assert.deepEqual(nouvellesErreurs(), []);
  });
});

test('ELECTRE TRI : une commune sans ambiguïté affiche « classe sûre » ; avant tout clic, une invitation à cliquer', { skip: sauter }, async () => {
  await avecAppli(async ({ page, nouvellesErreurs }) => {
    await ouvrir(page);
    assert.ok((await page.locator('#electre-fiche .electre-invite').textContent()).includes('Cliquez sur une commune'));
    const g = reference.grille[cle(LAM, false, false)];
    const k = communes.findIndex((c, i) => g.pessimiste[i] === g.optimiste[i] && g.pessimiste[i] >= 1);
    assert.ok(k >= 0, 'il existe une commune sans ambiguïté en classe 2 ou plus');
    await page.evaluate((nom) => electreSelectionner(nom), communes[k]);
    const verdict = (await page.locator('#electre-fiche .electre-verdict').textContent()).trim();
    assert.ok(verdict.startsWith('Affectations pessimiste et optimiste identiques'), verdict);
    assert.ok(verdict.includes(['C₁', 'C₂', 'C₃', 'C₄'][g.pessimiste[k]]), verdict);
    assert.equal(await page.locator('#electre-fiche .electre-marche.dedans').count(), 1, 'une seule marche pleine');
    assert.deepEqual(nouvellesErreurs(), []);
  });
});

test('ELECTRE TRI : l\'onglet suit les indicateurs de l\'appli (modifier une commune change sa classe) ; bandeau à l\'échelle EPCI', { skip: sauter }, async () => {
  await avecAppli(async ({ page, nouvellesErreurs }) => {
    await ouvrir(page);
    const avant = await page.evaluate(() => electreEtat.pess[electreEtat.noms.indexOf('Ajaccio')]);
    // tous les indicateurs d'Ajaccio très au-dessus du troisième quartile national : classe la plus haute dès que l'appli recalcule
    await page.evaluate(() => { for (const k of Object.keys(indicateursCommune.Ajaccio)) indicateursCommune.Ajaccio[k] = 1e9; recalculerCarteOppChoVec(); });
    const apres = await page.evaluate(() => electreEtat.pess[electreEtat.noms.indexOf('Ajaccio')]);
    assert.equal(apres, 3);
    assert.notEqual(avant, apres);
    const couleur = await page.evaluate(() => { let c; electreCouche.eachLayer((l) => { if (l._electreNom === 'Ajaccio') c = l.options.fillColor; }); return c; });
    assert.equal(couleur, params.classes[3].couleur, 'la carte suit');
    // retour aux valeurs d'origine
    await page.evaluate(() => { indicateursCommune = structuredClone(indicateursOrigine); recalculerCarteOppChoVec(); });
    assert.equal(await page.evaluate(() => electreEtat.pess[electreEtat.noms.indexOf('Ajaccio')]), avant);
    // échelle EPCI : bandeau, pas de contenu
    await page.check('#echelle-epci-commune');
    await page.waitForFunction(() => echelleEstEPCI());
    await page.click('.tab-button[data-tab="oppchovectab"]');
    await page.click('.tab-button[data-tab="electretab"]');
    assert.ok(await page.locator('#electretab .epci-indisponible').isVisible(), 'bandeau à l\'échelle EPCI');
    assert.ok(!(await page.locator('#map-electre').isVisible()), 'la carte communale est masquée');
    await page.uncheck('#echelle-epci-commune');
    assert.ok(await page.locator('#map-electre').isVisible(), 'la carte revient avec les communes');
    assert.deepEqual(nouvellesErreurs(), []);
  });
});

test('ELECTRE TRI : une seule explication détaillée (« Comment ça marche ? »), à jour des réglages ; menu « Carte » sur la carte', { skip: sauter }, async () => {
  await avecAppli(async ({ page, nouvellesErreurs }) => {
    await ouvrir(page);
    assert.equal(await page.locator('#electre-explication').count(), 0, 'plus d’encart ouvert au-dessus de la carte');
    // menu « Carte » posé sur la carte
    assert.equal(await page.locator('.electre-carte-col #electre-carte').count(), 1, 'menu « Carte » dans la colonne de la carte');
    assert.equal(await page.locator('.electre-entete #electre-carte').count(), 0, 'plus dans l’en-tête');
    const fenetre = page.locator('#electre-comment');
    assert.ok(!(await fenetre.isVisible()), 'fermée au départ');
    const avant = await classesPage(page);
    await page.click('#electre-bouton-comment');
    assert.ok(await fenetre.isVisible(), 'ouverte par le bouton');
    assert.equal(await page.locator('#electre-bouton-comment').getAttribute('aria-expanded'), 'true');
    let texte = (await fenetre.innerText()).replace(/\s+/g, ' ');
    const cfg = params.configurations[DEFAUT];
    const brut = texte.toLowerCase();
    for (const mot of ['P20', 'médiane', 'P80', "seuil d'indifférence", 'seuil de préférence', 'λ = 0,65', 'pessimiste', 'optimiste', 'incomparabilité', 'crédibilité', 'concordance', 'surclasse', 'profils limites',
      'robustesse', `${cfg.robustesse.tirages} tirages`, 'provisoire']) assert.ok(brut.includes(mot.toLowerCase()), mot);
    // poids des dimensions = ceux de la configuration par défaut (Opp 44,6 %, etc.)
    const pd = {};
    params.criteres.forEach((c) => { pd[c.dimension] = (pd[c.dimension] || 0) + cfg.poids[c.cle]; });
    for (const [d, x] of Object.entries(pd)) assert.ok(texte.includes(`${(100 * x).toFixed(1).replace('.', ',')} %`), `poids ${d}`);
    assert.equal(await fenetre.locator('table.electre-valeurs').locator('tr').count(), 4, 'une ligne par dimension');
    // fermeture : bouton ×, Échap, clic ailleurs
    await page.click('#electre-comment-fermer');
    assert.ok(!(await fenetre.isVisible()), 'fermée par ×');
    await page.click('#electre-bouton-comment');
    await page.keyboard.press('Escape');
    assert.ok(!(await fenetre.isVisible()), 'fermée par Échap');
    // à jour des réglages : λ = 0,80 et veto
    await page.$eval('#electre-lambda', (el) => { el.value = 0.8; el.dispatchEvent(new Event('input', { bubbles: true })); });
    await page.check('#electre-veto');
    await page.click('#electre-bouton-comment');
    texte = (await fenetre.innerText()).replace(/\s+/g, ' ');
    assert.ok(texte.includes('λ = 0,80') && texte.includes('veto activé'), 'réglages en cours repris');
    await page.mouse.click(5, 5);
    assert.ok(!(await fenetre.isVisible()), 'fermée par un clic ailleurs');
    await page.uncheck('#electre-veto');
    await page.$eval('#electre-lambda', (el, v) => { el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })); }, LAM);
    assert.deepEqual(await classesPage(page), avant, 'ouvrir l’explication ne modifie pas les classes');
    assert.deepEqual(nouvellesErreurs(), []);
  });
});

test('ELECTRE TRI : les boutons de zoom font zoomer et dézoomer, le dézoom s’arrête à la Corse entière, la carte suit sa taille', { skip: sauter }, async () => {
  await avecAppli(async ({ page, nouvellesErreurs }) => {
    await ouvrir(page);
    const zoom = () => page.evaluate(() => electreCarte.getZoom());
    const z0 = await zoom();
    const plus = page.locator('#map-electre .leaflet-control-zoom-in'), moins = page.locator('#map-electre .leaflet-control-zoom-out');
    for (let i = 0; i < 4; i++) { await plus.click(); await page.waitForTimeout(350); }
    assert.ok(await zoom() >= z0 + 1.9, `4 clics sur + : au moins 2 niveaux (${z0} → ${await zoom()})`);
    for (let i = 0; i < 20 && !(await moins.getAttribute('class')).includes('leaflet-disabled'); i++) { await moins.click(); await page.waitForTimeout(350); }
    assert.ok(Math.abs(await zoom() - 6) < 1e-9, `dézoom jusqu’au minimum (6) : ${await zoom()}`);
    assert.ok((await moins.getAttribute('class')).includes('leaflet-disabled'), 'bouton − désactivé au minimum');
    // la carte suit la taille de son conteneur
    await page.setViewportSize({ width: 1200, height: 800 });
    await page.waitForTimeout(400);
    const tailles = await page.evaluate(() => ({ leaflet: electreCarte.getSize(), boite: document.getElementById('map-electre').getBoundingClientRect() }));
    assert.ok(Math.abs(tailles.leaflet.x - tailles.boite.width) <= 1 && Math.abs(tailles.leaflet.y - tailles.boite.height) <= 1, JSON.stringify(tailles));
    assert.deepEqual(nouvellesErreurs(), []);
  });
});

test('ELECTRE TRI : repères corses 20-50-80 (analyse de sensibilité) : libellés corses sur la carte, la fiche et le résumé, pas de barre France, explication adaptée', { skip: sauter }, async () => {
  await avecAppli(async ({ page, nouvellesErreurs }) => {
    await ouvrir(page);
    assert.equal(await page.locator('#electre-config').inputValue(), DEFAUT);
    await page.selectOption('#electre-config', 'corse_p20_50_80_betti_corse');
    assert.equal((await page.locator('#electre-lambda-val').textContent()).trim(), '0,70');
    comparer(await classesPage(page), reference.grille['config=corse_p20_50_80_betti_corse;lambda=0.70;veto=aucun;opp2=normal'], 'repères corses, λ = 0,70');
    const resume = (await page.locator('#electre-resume').innerText()).replace(/\s+/g, ' ');
    assert.ok(resume.includes('Pessimiste') && resume.includes('Optimiste'), resume);
    assert.equal(await page.locator('#electre-resume .electre-barre-ligne').count(), 2, 'pessimiste et optimiste : pas de comparaison à la France');
    const legende = await page.locator('#electre-legende').innerText();
    assert.ok(legende.includes('C₁ : sous b₁') && legende.includes('C₄ : au-dessus de b₃'), legende);
    await page.evaluate(() => electreSelectionner('Ajaccio'));
    const fiche = (await page.locator('#electre-fiche').innerText()).replace(/\s+/g, ' ');
    assert.ok(fiche.includes('b₁ (P20)'), fiche.slice(0, 300));
    await page.mouse.click(5, 5);
    await page.click('#electre-bouton-comment');
    const texte = (await page.locator('#electre-comment').innerText()).replace(/\s+/g, ' ');
    for (const mot of ['repères corses', '360 communes corses', 'écart interquartile']) assert.ok(texte.toLowerCase().includes(mot), mot);       // en-têtes de tableau en majuscules (feuille de style)
    assert.deepEqual(nouvellesErreurs(), []);
  });
});

test('ELECTRE TRI : l’onglet s’ouvre « par rapport à la Corse » (percentiles 30-50-70 corses, λ = 0,70) ; les boutons passent à la France et reviennent ; une analyse de sensibilité est signalée', { skip: sauter }, async () => {
  await avecAppli(async ({ page, nouvellesErreurs }) => {
    await ouvrir(page, 'corse');
    assert.equal(await page.isChecked('input[name="electre-referentiel"][value="corse"]'), true, 'Corse par défaut');
    assert.equal(await page.locator('#electre-config').inputValue(), CORSE);
    assert.equal((await page.locator('#electre-lambda-val').textContent()).trim(), lam2(LAM_CORSE));
    comparer(await classesPage(page), reference.grille[cle(LAM_CORSE, false, false, CORSE)], 'référentiel corse par défaut');
    const resume = (await page.locator('#electre-resume').innerText()).replace(/\s+/g, ' ');
    assert.ok(resume.includes('communes sont en C₃ ou C₄'), resume);
    assert.equal(await page.locator('#electre-resume .electre-barre-ligne').count(), 2, 'pas de barre France');
    const legende = await page.locator('#electre-legende').innerText();
    assert.ok(legende.includes('C₁ : sous b₁') && legende.includes('C₄ : au-dessus de b₃'), legende);
    assert.equal(await page.locator('#electre-sensibilite').isVisible(), false, 'référentiel : pas de mention « analyse de sensibilité »');
    // passage à la France et retour
    await page.check('input[name="electre-referentiel"][value="france"]');
    assert.equal(await page.locator('#electre-config').inputValue(), DEFAUT);
    comparer(await classesPage(page), reference.grille[cle(LAM, false, false, DEFAUT)], 'référentiel France');
    assert.equal(await page.locator('#electre-resume .electre-barre-ligne').count(), 3, 'barres Corse et France');
    await page.check('input[name="electre-referentiel"][value="corse"]');
    comparer(await classesPage(page), reference.grille[cle(LAM_CORSE, false, false, CORSE)], 'retour à la Corse');
    // une configuration de sensibilité coche le bouton de son type de repères et le dit
    await page.selectOption('#electre-config', 'p20_50_80_usage');
    assert.equal(await page.isChecked('input[name="electre-referentiel"][value="france"]'), true);
    assert.ok(await page.locator('#electre-sensibilite').isVisible(), 'mention « analyse de sensibilité » affichée');
    assert.deepEqual(nouvellesErreurs(), []);
  });
});

test('ELECTRE TRI, panneau de gauche : q, p, poids et profils modifiables ; contrôles de saisie ; réinitialisation', { skip: sauter }, async () => {
  await avecAppli(async ({ page, nouvellesErreurs }) => {
    await ouvrir(page, 'corse');
    const g = reference.grille[cle(LAM_CORSE, false, false, CORSE)];
    const etat = () => page.locator('#electre-param-etat').innerText();
    const regler = (sel, v) => page.$eval(sel, (el, x) => { el.value = x; el.dispatchEvent(new Event('input', { bubbles: true })); }, v);
    const saisir = async (sel, v) => { await page.fill(sel, v); await page.press(sel, 'Tab'); };
    assert.equal(await etat(), 'Paramètres d\'origine');
    // seuils : q pousse p
    await regler('#electre-q', 0.5);
    assert.equal(await page.inputValue('#electre-p'), '0.5');
    assert.equal(await etat(), 'Paramètres modifiés');
    assert.notDeepEqual((await classesPage(page)).pess, g.pessimiste);
    assert.ok((await page.locator('#electre-sensibilite').innerText()).includes('paramètres modifiés'));
    await page.click('#electre-reinitialiser');
    comparer(await classesPage(page), g, 'réinitialisation');
    assert.equal(await etat(), 'Paramètres d\'origine');
    // poids : tout sur Vec1 → l'affectation ne dépend plus que du revenu
    for (const d of ['Opp', 'Cho']) await regler(`#electre-poids-${d}`, 0);
    await page.click('.electre-param-plus > summary');
    for (const k of ['Vec2', 'Vec3', 'Vec4']) await saisir(`[data-critere="${k}"]`, '0');
    assert.equal((await page.locator('[data-part-critere="Vec1"]').innerText()).replace(/\s/g, ' '), '100,0 %');
    assert.ok(await page.evaluate(() => {
      const j = electreParams.criteres.findIndex((c) => c.cle === 'Vec1'), c = electreCfg(), v = c.profils.Vec1, q = c.seuils.q_frac * c.iqr.Vec1, p = c.seuils.p_frac * c.iqr.Vec1;
      const ret = p - electreEtat.lambda * (p - q);       // c(a, b) = λ pour ce retard
      return electreEtat.noms.every((n, i) => electreEtat.pess[i] === v.filter((b) => electreValeurs(n)[j] >= b - ret).length);
    }), 'un seul critère : catégorie donnée par le revenu');
    await saisir('[data-critere="Vec1"]', '0');       // tous nuls : refusé
    assert.ok(await page.locator('#electre-param-erreur').isVisible());
    assert.equal((await page.locator('[data-part-critere="Vec1"]').innerText()).replace(/\s/g, ' '), '100,0 %');
    await page.click('#electre-reinitialiser');
    assert.ok(!(await page.locator('#electre-param-erreur').isVisible()));
    // profils : b₁ ≤ b₂ ≤ b₃
    const b1 = '[data-profil="Vec1"][data-h="0"]', avant = await page.inputValue(b1);
    await saisir(b1, '99000');
    assert.ok((await page.locator('#electre-param-erreur').innerText()).includes('b₁ ≤ b₂ ≤ b₃'));
    assert.equal(await page.inputValue(b1), avant, 'valeur refusée remise');
    comparer(await classesPage(page), g, 'valeur refusée : rien ne change');
    await saisir(b1, '24500');
    assert.equal(await page.evaluate(() => electreCfg().profils.Vec1[0]), 24500);
    assert.equal(await page.evaluate(() => electreParams.configurations[electreEtat.configuration].profils.Vec1[0] === 24500), false, 'configuration d’origine intacte');
    // changer de point de départ remet ses valeurs
    await page.check('input[name="electre-referentiel"][value="france"]');
    comparer(await classesPage(page), reference.grille[cle(LAM, false, false)], 'France');
    assert.equal(await etat(), 'Paramètres d\'origine');
    // France modifiée : plus de barre de référence
    await regler('#electre-p', 0.6);
    assert.equal(await page.locator('#electre-resume .electre-barre-ligne').count(), 2);
    assert.deepEqual(nouvellesErreurs(), []);
  });
});

test('ELECTRE TRI, volet « Valeurs d’une commune » : commune partagée avec la carte, curseurs qui changent l’affectation ; panneau normal ailleurs', { skip: sauter }, async () => {
  await avecAppli(async ({ page, nouvellesErreurs }) => {
    await ouvrir(page, 'corse');
    await page.click('[data-electre-volet="commune"]');
    assert.ok(!(await page.locator('#electre-parametres').isVisible()));
    await page.selectOption('#communeSelect', 'Ajaccio');
    await page.click('#validerCommune');
    assert.ok((await page.locator('#electre-fiche h4').innerText()).includes('Ajaccio'));
    await page.evaluate(() => electreSelectionner('Corte'));
    assert.equal(await page.inputValue('#communeSelect'), 'Corte');
    // valeurs réelles dans cet onglet, notes sur 100 ailleurs
    const valeur = () => page.locator('#Indicateur_Vec1_val').innerText();
    assert.ok(/^[\d\s]+ €$/.test((await valeur()).trim()), await valeur());
    assert.ok(!(await page.locator('#resultCommune .panneau-volet[data-volet="fiche"]').innerText()).includes('/ 100'));
    const avant = await page.evaluate(() => electreDetail(electreValeurs('Corte'), electreParams, electreOptions(), electreEtat.lambda).a[6]);
    await page.$eval('#Indicateur_Vec1', (el) => { el.value = 0; el.dispatchEvent(new Event('input', { bubbles: true })); });
    await page.locator('#resultCommune button', { hasText: 'Recalculer' }).click();
    const apres = await page.evaluate(() => electreValeurs('Corte')[6]);
    assert.ok(apres < avant, `${avant} → ${apres}`);
    assert.ok((await valeur()).includes('€') && !(await valeur()).includes('/ 100'));
    await page.click('.tab-button[data-tab="oppchovectab"]');
    assert.ok(await page.locator('#communeSelect').isVisible());
    assert.ok((await valeur()).includes('€') && !(await valeur()).includes('/ 100'), 'profil chercheur : valeurs réelles aussi hors ELECTRE TRI');
    assert.ok(!(await page.locator('.electre-volets').isVisible()));
    assert.deepEqual(nouvellesErreurs(), []);
  });
});
