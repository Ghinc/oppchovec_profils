'use strict';
// Onglet ELECTRE TRI : calcul (electre_tri.js) comparé à l'implémentation de référence Python (construire_electre_tri.py, validée contre py-mcda).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { lireJson, WEB, RACINE, chargerApp } = require('./helpers/outils');
const E = require(path.join(WEB, 'electre_tri.js'));

const params = lireJson('electre_tri_parametres.json');
const data = lireJson('data_scores_0_10.json');
const reference = JSON.parse(fs.readFileSync(path.join(RACINE, 'tests', 'fixtures', 'electre_tri_reference.json'), 'utf8'));
const profilsFrance = JSON.parse(fs.readFileSync(path.join(RACINE, 'stage_ambroise', 'Données', 'electre_tri', 'profils_france.json'), 'utf8'));
const INDICATEURS = params.criteres.map((c) => c.cle);
const communes = reference.communes;
const valeurs = communes.map((c) => INDICATEURS.map((k) => Number(data[c][k])));

const PRECEDENTES = ['v2', 'quartiles_bruts', 'cho1_haut_seul', 'cho1_seul', 'p20_50_80', 'p10_50_90', 'p20_50_80_hybride', 'p10_50_90_hybride'];
const POIDS_BETTI = ['betti_corse', 'betti_france', 'betti_france_p1p99'];
const BETTI = ['cho1_seul', 'p20_50_80'].flatMap((b) => POIDS_BETTI.map((p) => `${b}_${p}`));
// six configurations « Opp3 : usage / arrêt » (analyse de sensibilité) : p20_50_80 avec un autre Opp3 et trois jeux de poids (égaux, Betti Corse, Betti France P1-P99 recalculés avec cet Opp3)
const OPP3 = ['usage', 'arret', 'offre', 'offre_1km'].flatMap((v) => ['egaux', 'betti_corse', 'betti_france_p1p99'].map((p) => `p20_50_80_${v}${p === 'egaux' ? '' : `_${p}`}`));
const OPP3_DE = Object.fromEntries(OPP3.map((c) => [c, c.includes('_usage') ? 'usage' : c.includes('_offre_1km') ? 'offre_1km' : c.includes('_offre') ? 'offre' : 'arret']));
// deux référentiels depuis le 2026-11-20 : Corse (défaut, percentiles 30-50-70 corses) et France (p20_50_80_betti_france_p1p99) ; repères corses 20-50-80 en sensibilité
const CORSE = 'corse_p30_50_70_betti_corse', CORSE20 = 'corse_p20_50_80_betti_corse', FRANCE = 'p20_50_80_betti_france_p1p99';
const CORSES = [CORSE, CORSE20];
const CONFIGS = [CORSE, FRANCE, ...[...PRECEDENTES, ...BETTI, ...OPP3].filter((c) => c !== FRANCE), CORSE20];
const PCT = { p20_50_80: [20, 80], p10_50_90: [10, 90], p20_50_80_hybride: [20, 80], p10_50_90_hybride: [10, 90], ...Object.fromEntries(POIDS_BETTI.map((p) => [`p20_50_80_${p}`, [20, 80]])), ...Object.fromEntries(OPP3.map((c) => [c, [20, 80]])) };
const opp3Variantes = JSON.parse(fs.readFileSync(path.join(RACINE, 'stage_ambroise', 'Données', 'electre_tri', 'opp3_variantes.json'), 'utf8'));
const poidsBetti = JSON.parse(fs.readFileSync(path.join(RACINE, 'stage_ambroise', 'Données', 'electre_tri', 'poids_betti.json'), 'utf8'));

// valeurs des communes telles que la configuration les voit (Opp3 de la variante pour les configurations « Opp3 »)
const valeursDe = (options) => valeurs.map((v, i) => E.electreAjuster(v, communes[i], params, options));

function classes(lam, options) {
  const prm = E.electrePreparer(params, options);
  const r = valeursDe(options).map((v) => E.electreClasser(E.electreOrienter(v, prm), prm, lam));
  return { pess: r.map((x) => x.pess), opt: r.map((x) => x.opt) };
}

test('formules : concordance partielle, discordance et crédibilité sur des cas calculés à la main', () => {
  // q = 1, p = 3 : écart >= -1 -> 1 ; <= -3 -> 0 ; linéaire entre (écart -2 -> 0,5)
  assert.equal(E.electreConcordance(10, 10, 1, 3), 1);
  assert.equal(E.electreConcordance(9, 10, 1, 3), 1);
  assert.equal(E.electreConcordance(8, 10, 1, 3), 0.5);
  assert.equal(E.electreConcordance(7, 10, 1, 3), 0);
  assert.equal(E.electreConcordance(0, 10, 1, 3), 0);
  // p = 3, v = 7 : écart <= 3 -> 0 ; >= 7 -> 1 ; 5 -> 0,5 ; sans veto -> 0
  assert.equal(E.electreDiscordance(10, 13, 3, 7), 0);
  assert.equal(E.electreDiscordance(10, 15, 3, 7), 0.5);
  assert.equal(E.electreDiscordance(10, 17, 3, 7), 1);
  assert.equal(E.electreDiscordance(10, 100, 3, Infinity), 0);
  // crédibilité : C = 0,5 + 0,3 = 0,8 ; le critère 3 a d = 0,9 > C -> facteur (1 - 0,9) / (1 - 0,8) = 0,5 -> 0,4
  assert.ok(Math.abs(E.electreCredibilite([1, 1, 0], [0, 0, 0.9], [0.5, 0.3, 0.2]) - 0.4) < 1e-12);
  assert.ok(Math.abs(E.electreCredibilite([1, 1, 0], [0, 0, 0.5], [0.5, 0.3, 0.2]) - 0.8) < 1e-12, 'd <= C : pas de réduction');
});

test('paramètres : poids qui somment à 1, 3 profils croissants par configuration, 4 classes, fichier cohérent avec les quartiles de la France et les terciles de Cho1', () => {
  assert.equal(params.criteres.length, 10);
  assert.ok(Math.abs(params.criteres.reduce((s, c) => s + c.poids, 0) - 1) < 1e-12);
  assert.equal(params.classes.length, 4);
  assert.deepEqual(Object.keys(params.configurations), CONFIGS);
  assert.equal(params.configuration_defaut, CORSE);
  assert.deepEqual(Object.fromEntries(Object.entries(params.referentiels).map(([k, v]) => [k, v.configuration])), { corse: CORSE, france: FRANCE });
  assert.equal(E.electreConfigReferentiel(params, 'france'), FRANCE);
  assert.equal(E.electreConfigReferentiel(params, 'corse'), CORSE);
  for (const c of params.criteres) assert.ok(c.provenance && c.provenance.length > 20, `${c.cle} : provenance`);
  const cho1 = profilsFrance.cho1_v2;
  for (const [cle, cfg] of Object.entries(params.configurations)) {
    if (CORSES.includes(cle)) continue;
    for (const c of params.criteres) {
      const b = cfg.profils[c.cle];
      assert.equal(b.length, 3, `${cle} ${c.cle}`);
      assert.ok(b[0] <= b[1] && b[1] <= b[2], `${cle} ${c.cle} croissants`);
      assert.ok(cfg.iqr[c.cle] > 0, `${cle} ${c.cle} : écart interquartile positif`);
      const f = profilsFrance.profils[c.cle];
      let attendu = PCT[cle] ? [profilsFrance.percentiles[`p${PCT[cle][0]}`][c.cle], f.mediane, profilsFrance.percentiles[`p${PCT[cle][1]}`][c.cle]] : [f.q1, f.mediane, f.q3];
      if (OPP3.includes(cle) && c.cle === 'Opp3') { const st = opp3Variantes.variantes[OPP3_DE[cle]].france; attendu = [st.p20, st.mediane, st.p80]; }
      if (c.cle !== 'Cho1') assert.deepEqual(b, attendu, `${cle} ${c.cle} : profils = quartiles (ou percentiles) de profils_france.json`);
    }
    // calibrage de la France : chaque ligne somme à 100 %
    for (const lignes of [cfg.calibrage_france.resultats, cfg.calibrage_france.resultats_veto]) for (const r of lignes) for (const k of ['pessimiste', 'optimiste']) assert.ok(Math.abs(r[k].reduce((s, x) => s + x, 0) - 100) < 0.5, `${cle} ${k} λ=${r.lambda}`);
    assert.ok(cfg.lambda.min <= cfg.lambda.defaut && cfg.lambda.defaut <= cfg.lambda.max, cle);
  }
  assert.deepEqual(params.configurations.quartiles_bruts.profils.Cho1, [1, 1, 1]);
  for (const cle of ['v2', 'cho1_seul', 'p20_50_80', 'p10_50_90', 'p20_50_80_hybride', 'p10_50_90_hybride', ...BETTI, ...OPP3]) assert.deepEqual(params.configurations[cle].profils.Cho1, [cho1.tercile_bas, cho1.tercile_haut, 1], cle);
  assert.deepEqual(params.configurations.cho1_haut_seul.profils.Cho1, [cho1.pire_valeur_france, cho1.pire_valeur_france, 1]);
  // poids de l'indice : 1/12 par indicateur de Opp et de Vec, 1/6 par indicateur de Cho
  for (const c of params.criteres) assert.ok(Math.abs(c.poids - (c.dimension === 'Cho' ? 1 / 6 : 1 / 12)) < 1e-12, c.cle);
});

test('seuils propres à chaque profil : q et p recalculés par le JavaScript = ceux du fichier ; condition de séparation, ordre et veto respectés (v2 et variante)', () => {
  for (const cle of CONFIGS) {
    const cfg = params.configurations[cle], prm = E.electrePreparer(params, { configuration: cle, vetoActif: true });
    params.criteres.forEach((c, j) => {
      for (let h = 0; h < 3; h++) {
        assert.ok(Math.abs(prm.q[h][j] - cfg.q[c.cle][h]) < 1e-12, `${cle} q ${c.cle} b${h + 1}`);
        assert.ok(Math.abs(prm.p[h][j] - cfg.p[c.cle][h]) < 1e-12, `${cle} p ${c.cle} b${h + 1}`);
        assert.ok(prm.v[j] > prm.p[h][j], `${cle} ${c.cle} : veto > p`);
        assert.ok(prm.q[h][j] <= prm.p[h][j] + 1e-12, `${cle} ${c.cle} : q <= p`);
        if (cfg.seuils_mode === 'par_profil') {
          assert.ok(Math.abs(prm.q[h][j] - prm.p[h][j] / 3) < 1e-12, `${cle} ${c.cle} : q = p / 3`);
          assert.ok(prm.p[h][j] <= 0.3 * cfg.iqr[c.cle] + 1e-12, `${cle} ${c.cle} : p <= 0,30 iqr`);
        }
      }
      if (cfg.seuils_mode === 'par_profil' || cfg.seuils_mode === 'hybride') for (let h = 0; h < 2; h++) assert.ok(prm.profils[h + 1][j] - prm.p[h + 1][j] >= prm.profils[h][j] + prm.p[h][j] - 1e-12, `${cle} ${c.cle} : séparation b${h + 1}/b${h + 2}`);
    });
  }
  // la version précédente garde des seuils constants (q = 0,10 iqr, p = 0,30 iqr)
  const ancien = E.electrePreparer(params, { configuration: 'quartiles_bruts' });
  params.criteres.forEach((c, j) => { for (let h = 0; h < 3; h++) assert.ok(Math.abs(ancien.q[h][j] - 0.1 * params.configurations.quartiles_bruts.iqr[c.cle]) < 1e-12); });
  // configuration par défaut quand rien n'est précisé
  assert.deepEqual(E.electrePreparer(params, {}).p, E.electrePreparer(params, { configuration: params.configuration_defaut }).p);
});

test('poids : égaux entre dimensions pour les huit configurations précédentes, ceux de Betti (poids_betti.json) pour les six nouvelles ; le calcul de Betti de la Corse est celui de l\'appli', async () => {
  for (const cle of PRECEDENTES) {
    assert.equal(params.configurations[cle].poids, undefined, `${cle} : poids égaux, inchangée`);
    assert.deepEqual(E.electrePreparer(params, { configuration: cle }).w, params.criteres.map((c) => c.poids), cle);
  }
  for (const cle of BETTI) {
    const cfg = params.configurations[cle], prm = E.electrePreparer(params, { configuration: cle });
    assert.deepEqual(prm.w, params.criteres.map((c) => poidsBetti[cfg.poids_nom].poids_indicateurs[c.cle]), cle);
    assert.ok(Math.abs(prm.w.reduce((s, x) => s + x, 0) - 1) < 1e-12, `${cle} : somme des poids`);
    assert.equal(cfg.base, cle.replace(/_betti.*$/, ''));
    for (const champ of ['profils', 'iqr', 'q', 'p', 'v']) assert.deepEqual(cfg[champ], params.configurations[cfg.base][champ], `${cle} ${champ} = ceux de ${cfg.base}`);
  }
  // configurations « Opp3 » : poids égaux (usage et arrêt) ou de Betti recalculés avec l'Opp3 de la variante (opp3_variantes.json)
  for (const cle of OPP3) {
    const cfg = params.configurations[cle], prm = E.electrePreparer(params, { configuration: cle });
    if (!cfg.poids) assert.deepEqual(prm.w, params.criteres.map((c) => c.poids), cle);
    else {
      assert.deepEqual(prm.w, params.criteres.map((c) => opp3Variantes.variantes[OPP3_DE[cle]].poids[cfg.poids_nom].poids_indicateurs[c.cle]), cle);
      assert.ok(Math.abs(prm.w.reduce((s, x) => s + x, 0) - 1) < 1e-12, `${cle} : somme des poids`);
    }
  }
  // betti_corse = poids de l'appli (calculerPkBetti sur les 360 communes), partagés à égalité entre les indicateurs de chaque dimension
  const app = await chargerApp(), pk = app.ev("referencePk('betti').pk");
  ['Opp', 'Cho', 'Vec'].forEach((d, i) => {
    assert.ok(Math.abs(pk[i] - poidsBetti.betti_corse.pk[i]) < 1e-9, `${d} : ${pk[i]} contre ${poidsBetti.betti_corse.pk[i]}`);
    const crit = params.criteres.filter((c) => c.dimension === d);
    for (const c of crit) assert.ok(Math.abs(poidsBetti.betti_corse.poids_indicateurs[c.cle] - pk[i] / crit.length) < 1e-9, c.cle);
  });
});

test('les jeux de la référence : 17 d\'origine, 24 de la v2, ceux des cinq configurations de la v3 et des six configurations « betti »', () => {
  const g = Object.values(reference.grille);
  assert.equal(g.filter((x) => !x.config).length, 17);
  assert.equal(g.filter((x) => x.config === 'v2' || x.config === 'cho1_haut_seul').length, 28);     // v2 : lambda provisoire en plus depuis Opp3 = (v + g + h) / 3
  for (const cle of ['cho1_seul', 'p20_50_80', 'p10_50_90', 'p20_50_80_hybride', 'p10_50_90_hybride', ...BETTI]) assert.ok(g.filter((x) => x.config === cle).length >= 12, cle);
  assert.equal(g.filter((x) => !BETTI.includes(x.config) && !OPP3.includes(x.config) && !CORSES.includes(x.config)).length, 107, 'les jeux des versions précédentes (cho1_haut_seul et v2 ont leur lambda provisoire en plus)');
  for (const cle of OPP3) assert.ok(g.filter((x) => x.config === cle).length >= 12, cle);
});

test('le JavaScript redonne exactement les classes de la référence Python, sur les 360 communes et toute la grille de paramètres', () => {
  assert.equal(communes.length, 360);
  const cles = Object.keys(reference.grille);
  assert.ok(cles.length >= 247, `${cles.length} jeux de paramètres`);
  assert.equal(cles.filter((k) => !reference.grille[k].config).length, 17, 'les 17 jeux de la version précédente sont conservés');
  for (const cle of cles) {
    const g = reference.grille[cle];
    const opt = { configuration: g.config ?? 'quartiles_bruts', vetoActif: g.veto !== null, opp2Inverse: g.opp2_inverse };
    if (g.veto !== null) opt.vFrac = g.veto;
    if (g.q_frac !== undefined) { opt.qFrac = g.q_frac; opt.pFrac = g.p_frac; }
    const r = classes(g.lambda, opt);
    const ecarts = communes.filter((c, i) => r.pess[i] !== g.pessimiste[i] || r.opt[i] !== g.optimiste[i]);
    assert.deepEqual(ecarts, [], `${cle} : ${ecarts.length} communes différentes (${ecarts.slice(0, 4)})`);
  }
});

test('propriétés : la classe pessimiste ne dépasse jamais l\'optimiste, et monte quand lambda baisse ; le veto ne peut que baisser la classe pessimiste', () => {
  for (const configuration of CONFIGS) {
    let prec = null;
    for (const lam of [0.85, 0.8, 0.75, 0.7, 0.65, 0.6, 0.55, 0.5]) {
      const r = classes(lam, { configuration });
      r.pess.forEach((p, i) => assert.ok(p <= r.opt[i], `${configuration} λ=${lam} ${communes[i]}`));
      if (prec) r.pess.forEach((p, i) => assert.ok(p >= prec[i], `${configuration} pessimiste monotone en λ : ${communes[i]}`));
      prec = r.pess;
    }
    for (const lam of [0.55, 0.7]) {
      const sans = classes(lam, { configuration }), avec = classes(lam, { configuration, vetoActif: true });
      sans.pess.forEach((p, i) => assert.ok(avec.pess[i] <= p, `${configuration} : le veto ne relève jamais une classe : ${communes[i]}`));
    }
  }
});

test('sens inversé d\'Opp2 : profils renversés et opposés, croissants ; deux inversions successives = rien', () => {
  const normal = E.electrePreparer(params, {}), inverse = E.electrePreparer(params, { opp2Inverse: true });
  const j = INDICATEURS.indexOf('Opp2'), profOpp2 = params.configurations[params.configuration_defaut].profils.Opp2;
  assert.deepEqual(inverse.profils.map((b) => b[j]), [-profOpp2[2], -profOpp2[1], -profOpp2[0]]);
  for (let h = 1; h < 3; h++) assert.ok(inverse.profils[h][j] >= inverse.profils[h - 1][j]);
  assert.equal(inverse.sens[j], -1);
  for (let k = 0; k < INDICATEURS.length; k++) if (k !== j) { assert.deepEqual(inverse.profils.map((b) => b[k]), normal.profils.map((b) => b[k])); assert.equal(inverse.sens[k], 1); }
  // comparaison d'une valeur à elle-même : la valeur orientée est l'opposée
  assert.deepEqual(E.electreOrienter([1, 2, 3], { sens: [1, -1, 1] }), [1, -2, 3]);
});

test('détail d\'une commune : crédibilités cohérentes avec les classes', () => {
  const lam = params.configurations[params.configuration_defaut].lambda.defaut;
  const i = communes.indexOf('Ajaccio'), prm = E.electrePreparer(params, {});
  const d = E.electreDetail(valeurs[i], params, {}, lam);
  const r = E.electreClasser(E.electreOrienter(valeurs[i], prm), prm, lam);
  assert.equal(d.pess, r.pess);
  assert.equal(d.opt, r.opt);
  assert.equal(d.parProfil.length, 3);
  for (const { ab, ba } of d.parProfil) {
    assert.ok(ab.sigma >= 0 && ab.sigma <= 1 && ba.sigma >= 0 && ba.sigma <= 1);
    assert.equal(ab.c.length, 10);
    assert.ok(Math.abs(ab.concordance - ab.c.reduce((s, x, j) => s + x * prm.w[j], 0)) < 1e-12);
  }
  // classe pessimiste = nombre de profils surclassés en partant du haut jusqu'au premier surclassé
  const surcl = d.parProfil.map((p) => p.ab.sigma >= lam);
  const attendu = surcl.lastIndexOf(true) + 1;
  assert.equal(d.pess, attendu);
  assert.equal(d.position.length, 10);
  d.position.forEach((x) => assert.ok(x >= 0 && x <= 3));
});

test('robustesse : tirages déterministes, stabilité dans ]0, 1], médiane proche de la référence Python, pour chaque configuration', () => {
  for (const configuration of CONFIGS) {
    const ref = configuration === 'quartiles_bruts' ? reference.stabilite : reference.stabilite_configurations[configuration];
    const options = { configuration };
    const vals = valeursDe(options);
    const a = E.electreStabilite(vals, params, options), b = E.electreStabilite(vals, params, options);
    assert.deepEqual(a.stabilite, b.stabilite, 'même graine -> mêmes résultats');
    assert.equal(a.stabilite.length, 360);
    a.stabilite.forEach((s, i) => assert.ok(s > 0 && s <= 1, `${configuration} ${communes[i]}`));
    const triee = [...a.stabilite].sort((x, y) => x - y), mediane = triee[180];
    assert.ok(Math.abs(mediane - ref.mediane) < 0.06, `${configuration} : médiane JS ${mediane} contre Python ${ref.mediane}`);
    const part80 = a.stabilite.filter((s) => s >= 0.8).length / 360;
    assert.ok(Math.abs(part80 - ref.part_au_moins_80_pct) < 0.1, `${configuration} : part >= 80 % : JS ${part80} contre Python ${ref.part_au_moins_80_pct}`);
    // les classes les plus fréquentes sont celles de la référence pour la grande majorité des communes
    const accord = a.modale.filter((m, i) => m === ref.classe_modale[i]).length / 360;
    assert.ok(accord > 0.9, `${configuration} : classe modale en accord avec Python : ${accord}`);
  }
});

test('configurations « Opp3 » : le décalage de la variante s\'ajoute à l\'Opp3 de l\'appli (curseurs compris) pour les communes concernées seulement ; les autres configurations ne changent rien', () => {
  const j = INDICATEURS.indexOf('Opp3'), i = communes.indexOf('Ajaccio'), k = communes.indexOf('Cristinacce');
  for (const cle of OPP3) {
    const d = opp3Variantes.variantes[OPP3_DE[cle]].delta;
    const a = E.electreAjuster(valeurs[i], 'Ajaccio', params, { configuration: cle });
    assert.equal(a[j], valeurs[i][j] + (d.Ajaccio || 0), cle);
    a.forEach((x, m) => { if (m !== j) assert.equal(x, valeurs[i][m]); });
    assert.deepEqual(E.electreAjuster(valeurs[k], 'Cristinacce', params, { configuration: cle }), valeurs[k].map((x, m) => (m === j ? x + (d.Cristinacce || 0) : x)), cle);
  }
  assert.equal(opp3Variantes.variantes.usage.delta.Ajaccio, undefined, 'usage : Ajaccio a un usager et un accès, pas de décalage');
  assert.ok(Math.abs(opp3Variantes.variantes.usage.delta.Alata - 1 / 3) < 1e-12, 'usage : Alata a un usager mais ni car ni train (+1/3)');
  for (const cle of [...PRECEDENTES, ...BETTI]) assert.equal(E.electreAjuster(valeurs[i], 'Ajaccio', params, { configuration: cle }), valeurs[i], cle);
  // valeur modifiée par un curseur : le décalage s'y ajoute
  const k2 = communes.indexOf('Alata'), v = valeurs[k2].slice(); v[j] += 0.01;
  assert.equal(E.electreAjuster(v, 'Alata', params, { configuration: 'p20_50_80_usage' })[j], valeurs[k2][j] + 0.01 + opp3Variantes.variantes.usage.delta.Alata);
});

test('tirages : Dirichlet de somme 1 et de moyenne alpha / somme(alpha) ; gamma de moyenne alpha', () => {
  const rng = E.electrePrng(7), alphas = [3.3, 6.7, 3.3];
  const somme = [0, 0, 0], N = 4000;
  for (let t = 0; t < N; t++) {
    const w = E.electreDirichlet(rng, alphas);
    assert.ok(Math.abs(w.reduce((s, x) => s + x, 0) - 1) < 1e-12);
    w.forEach((x, k) => { somme[k] += x / N; });
  }
  const total = alphas.reduce((s, x) => s + x, 0);
  alphas.forEach((a, k) => assert.ok(Math.abs(somme[k] - a / total) < 0.01, `composante ${k} : ${somme[k]}`));
  let g = 0;
  for (let t = 0; t < N; t++) g += E.electreGamma(rng, 5) / N;
  assert.ok(Math.abs(g - 5) < 0.15, `moyenne de gamma(5) : ${g}`);
});

test('référentiel corse (défaut, percentiles 30-50-70) et sa variante 20-50-80 : percentiles des 360 communes, Cho1 = 1, poids de Betti de l\u2019indice, libellés corses', () => {
  const pct = (x, q) => { const t = [...x].sort((a, b) => a - b), r = (t.length - 1) * q, i = Math.floor(r); return t[i] + (r - i) * ((t[i + 1] ?? t[i]) - t[i]); };     // numpy, interpolation linéaire
  for (const [cle, bas, haut] of [[CORSE, 0.3, 0.7], [CORSE20, 0.2, 0.8]]) {
    const cfg = params.configurations[cle];
    INDICATEURS.forEach((k, j) => {
      const x = valeurs.map((v) => v[j]);
      if (k === 'Cho1') { assert.deepEqual(cfg.profils.Cho1, [1, 1, 1]); return; }
      [bas, 0.5, haut].forEach((q, h) => assert.ok(Math.abs(cfg.profils[k][h] - pct(x, q)) < 1e-9, `${cle} ${k} profil ${h}`));
      assert.ok(Math.abs(cfg.iqr[k] - (pct(x, 0.75) - pct(x, 0.25))) < 1e-9, `${cle} ${k} écart interquartile corse`);
    });
    assert.deepEqual(cfg.poids, poidsBetti.betti_corse.poids_indicateurs);
    assert.equal(cfg.classes[0].libelle, 'Parmi les moins bien placées de Corse');
    assert.equal(cfg.classes[3].libelle, 'Parmi les mieux placées de Corse');
    assert.equal(cfg.calibrage_corse.communes, 360);
    assert.equal(cfg.lambda.defaut, 0.7);
  }
  assert.equal(params.configurations[CORSE].lambda_provisoire, false, 'P30-50-70 : la règle v4 est tenue');
  assert.equal(params.configurations[CORSE20].lambda_provisoire, true);
});

test('réglages manuels : sans réglage, la configuration du fichier ; avec, poids ramenés à 1, seuils et profils remplacés, fichier intact ; condition de séparation', () => {
  const base = params.configurations[CORSE], copie = JSON.stringify(params);
  assert.equal(E.electreConfig(params, { configuration: CORSE, poids: null, profils: null, seuils: null }), base);
  const poids = Object.fromEntries(INDICATEURS.map((k, j) => [k, j + 1]));
  const prm = E.electrePreparer(params, { configuration: CORSE, poids, seuils: { q_frac: 0, p_frac: 0.5 }, profils: { ...base.profils, Vec1: [1, 2, 3] } });
  assert.ok(Math.abs(prm.w.reduce((a, b) => a + b, 0) - 1) < 1e-12 && Math.abs(prm.w[9] - 10 / 55) < 1e-12);
  assert.deepEqual(prm.profils.map((b) => b[6]), [1, 2, 3]);
  assert.ok(prm.q[0].every((x) => x === 0) && Math.abs(prm.p[0][6] - 0.5 * base.iqr.Vec1) < 1e-9);
  assert.equal(JSON.stringify(params), copie);
  // séparation : mêmes couples que ceux calculés par Python pour la configuration
  const cles = (l) => l.sort();
  assert.deepEqual(cles(E.electreSeparation(E.electrePreparer(params, { configuration: CORSE }), params.criteres).map((v) => `${v.cle}${v.h + 1}`)), cles(base.violations_separation.map((v) => `${v.cle}${v.profil}`)));
});

test('relations de surclassement : préférence, indifférence, incomparabilité', () => {
  const r = (x, y) => E.electreRelation({ sigma: x }, { sigma: y }, 0.7).signe;
  assert.deepEqual([r(0.8, 0.2), r(0.2, 0.8), r(0.7, 0.9), r(0.6, 0.6)], ['≻', '≺', 'I', 'R']);
});
