'use strict';
// Panneau « commune » dans le navigateur : curseurs 0-100 %, sous-curseurs, recalcul, réinitialisation.
const assert = require('node:assert/strict');
const { test, avecAppli, sauter, communes, normaliser, proche } = require('./helpers/contexte');

async function ouvrirCommune(page, nom) {
  await page.selectOption('#communeSelect', nom);
  await page.click('#validerCommune');
  await page.waitForSelector('#resultCommune .indicateur-row');
}
const deplacer = (page, id, valeur) => page.$eval(`#${id}`, (el, v) => { el.value = String(v); el.dispatchEvent(new Event('input', { bubbles: true })); }, valeur);
const cliquerBouton = (page, texte) => page.locator('#resultCommune button', { hasText: texte }).click();
const photoPage = (page) => page.evaluate(() => ({
  indice: JSON.parse(JSON.stringify(indiceFinale)),
  couleurs: (() => { const o = {}; geojsonLayers['oppchovec'].eachLayer((l) => { o[l.feature.properties.nom] = l.options.fillColor; }); return o; })(),
}));

test('panneau commune : 10 indicateurs, curseurs 0-100 %, valeurs brutes, échelle corse, repères d\'origine, sous-curseurs', { skip: sauter }, async () => {
  await avecAppli(async ({ page }) => {
    await ouvrirCommune(page, 'Bastia');
    assert.equal(await page.locator('#resultCommune .indicateur-row').count(), 10);
    assert.equal(await page.locator('#resultCommune .indicateur-decompose').count(), 5);
    for (const id of ['Opp1', 'Opp2', 'Cho2', 'Vec1', 'Vec4']) {
      const slider = page.locator(`#Indicateur_${id}`);
      assert.equal(await slider.getAttribute('min'), '0');
      assert.equal(await slider.getAttribute('max'), '100');
      const pct = parseFloat(await slider.inputValue());
      assert.ok(pct >= 0 && pct <= 100, `${id} : ${pct}`);
      assert.match(normaliser(await page.locator(`#Indicateur_${id}_val`).innerText()), /^\d+(,\d)? \/ 100 valeur réelle : /);
    }
    assert.match(normaliser(await page.locator('#Indicateur_Vec1_val').innerText()), /^33 \/ 100 valeur réelle : 27 283 €$/);
    assert.match(normaliser(await page.locator('#resultCommune .indicateur-row', { has: page.locator('#Indicateur_Vec1') }).locator('.slider-echelle').innerText()), /^▼ 0 · moins favorable\s*plus favorable · 100 ▲$/);
    assert.ok(await page.locator('#resultCommune .slider-origine').count() >= 10, 'un repère de valeur d\'origine par indicateur');
    // sous-curseurs : Opp3 (1 curseur + 2 cases), Opp4 (3), Cho1 (1), Vec2 (2), Vec3 (3)
    assert.equal(await page.locator('#resultCommune .sous-composantes input[type=range]').count(), 1 + 3 + 1 + 2 + 3);
    assert.equal(await page.locator('#resultCommune .sous-composantes input[type=checkbox]').count(), 2);
    assert.equal(await page.locator('#resultCommune .indicateur-decompose input[id^="Indicateur_"]:not([id*="__"])').count(), 0,
      'pas de curseur direct sur un indicateur décomposé');
  });
});

test('panneau commune : « Recalculer » sans rien toucher ne change aucune valeur ni couleur de carte', { skip: sauter }, async () => {
  await avecAppli(async ({ page, alertes }) => {
    const avant = await photoPage(page);
    // la meilleure commune du mode affiché (Betti par défaut) vaut exactement 10
    const meilleure = await page.evaluate(() => Object.entries(indiceFinale).sort((a, b) => b[1] - a[1])[0][0]);
    await ouvrirCommune(page, meilleure);
    await cliquerBouton(page, 'Recalculer');
    assert.deepEqual(await photoPage(page), avant);
    assert.deepEqual(alertes, [], 'plus d’alerte du navigateur');
    assert.match(normaliser(await page.locator('#message-recalcul').innerText()), /Indice recalculé.*Score OppChoVec : 10,00 → 10,00 \(inchangé\)/s);
    // la meilleure commune vaut exactement 10 : le navigateur normalise les <input range> à 15 chiffres, ce qui ne doit pas la faire passer à
    // 10,000000000000002 ni afficher « au-delà de la meilleure commune corse » (défaut corrigé, voir sliders.test.js)
    assert.equal(await page.evaluate((c) => indiceFinale[c], meilleure), 10);
    assert.doesNotMatch(await page.locator('#resultCommune').innerText(), /au-delà/);
  });
});

test('panneau commune : déplacer un curseur puis recalculer ne change que cette commune ; Réinitialiser restaure tout', { skip: sauter }, async () => {
  await avecAppli(async ({ page }) => {
    const depart = await photoPage(page);
    await ouvrirCommune(page, 'Bastia');
    await deplacer(page, 'Indicateur_Vec4', 100);
    assert.match(normaliser(await page.locator('#Indicateur_Vec4_val').innerText()), /^100 \/ 100 valeur réelle : 5 278 services à 20 min$/);
    await cliquerBouton(page, 'Recalculer');
    const apres = await photoPage(page);
    assert.ok(apres.indice.Bastia > depart.indice.Bastia);
    for (const c of communes.filter((x) => x !== 'Bastia')) {
      assert.equal(apres.indice[c], depart.indice[c], c);
      assert.equal(apres.couleurs[c], depart.couleurs[c], `couleur de ${c}`);
    }
    // le panneau ré-affiché reflète la modification
    assert.match(normaliser(await page.locator('#resultCommune').innerText()), new RegExp(`OppChoVec : ${apres.indice.Bastia.toFixed(2)}/10`));
    assert.equal(await page.locator('#Indicateur_Vec4').inputValue(), '100');
    await cliquerBouton(page, 'Réinitialiser');
    assert.deepEqual(await photoPage(page), depart);
  });
});

test('panneau commune : une sous-composante (fibre) met à jour l\'indicateur à l\'écran, puis « Recalculer » l\'applique', { skip: sauter }, async () => {
  await avecAppli(async ({ page }) => {
    const depart = await photoPage(page);
    await ouvrirCommune(page, 'Bastia');
    await deplacer(page, 'Indicateur_Opp4__fibre', 0);
    assert.match(normaliser(await page.locator('#Indicateur_Opp4__fibre_val').innerText()), /^0 \/ 100 valeur réelle : 0 %$/);
    const o4 = await page.evaluate(() => JSON.parse(JSON.stringify(sousComposantesOrigine.Bastia.Indicateur_Opp4)));
    assert.match(normaliser(await page.locator('#Indicateur_Opp4_val').innerText()), new RegExp("^\\d+(,\\d)? / 100 valeur réelle : " + ((o4.g4 + o4.debit) / 3).toFixed(1).replace(".", ",") + " %"));
    assert.deepEqual(await photoPage(page), depart, 'aucun effet avant « Recalculer »');
    await cliquerBouton(page, 'Recalculer');
    const apres = await photoPage(page);
    assert.ok(apres.indice.Bastia < depart.indice.Bastia);
    assert.ok(proche(await page.evaluate(() => indicateursCommune.Bastia.Indicateur_Opp4), (o4.g4 + o4.debit + 0) / 3));
    for (const c of communes.filter((x) => x !== 'Bastia')) assert.equal(apres.indice[c], depart.indice[c]);
    await cliquerBouton(page, 'Réinitialiser');
    assert.deepEqual(await photoPage(page), depart);
  });
});

test('panneau commune : décocher le réseau de bus et pousser « emploi stable » à 100 % ; les parts d\'emploi restent liées', { skip: sauter }, async () => {
  await avecAppli(async ({ page }) => {
    await ouvrirCommune(page, 'Bastia');
    await page.uncheck('#Indicateur_Opp3__bus');
    assert.match(normaliser(await page.locator('#Indicateur_Opp3_val').innerText()), /0,601/);
    await deplacer(page, 'Indicateur_Vec3__stable', 100);
    const parts = await page.evaluate(() => JSON.parse(JSON.stringify(brouillonSousComp.valeurs.Indicateur_Vec3)));
    assert.ok(proche(Object.values(parts).reduce((a, b) => a + b, 0), 100, 1e-6));
    assert.ok(proche(parts.stable, 100, 1e-9));
    assert.match(normaliser(await page.locator('#Indicateur_Vec3_val').innerText()), /^100 \/ 100 valeur réelle : 1,000/);
    // les autres curseurs de parts ont suivi à l'écran
    for (const k of ['autres', 'chomeur']) assert.equal(parseFloat(await page.locator(`#Indicateur_Vec3__${k}`).inputValue()) < 1e-6, true, k);
  });
});

test('panneau commune : changer de commune abandonne un brouillon non validé', { skip: sauter }, async () => {
  await avecAppli(async ({ page }) => {
    const depart = await photoPage(page);
    await ouvrirCommune(page, 'Bastia');
    const fibreInitiale = await page.locator('#Indicateur_Opp4__fibre').inputValue().then(parseFloat);
    await deplacer(page, 'Indicateur_Opp4__fibre', 0);
    await ouvrirCommune(page, 'Ajaccio');
    await ouvrirCommune(page, 'Bastia');
    assert.ok(proche(await page.locator('#Indicateur_Opp4__fibre').inputValue().then(parseFloat), fibreInitiale, 1e-9), 'la fibre de Bastia est revenue à sa valeur d\'origine');
    await cliquerBouton(page, 'Recalculer');
    assert.deepEqual(await photoPage(page), depart);
  });
});

test('panneau commune : pas de ⓘ de provenance en double ; la description (bulle verte) de chaque indicateur donne sa source et son millésime', { skip: sauter }, async () => {
  await avecAppli(async ({ page }) => {
    await ouvrirCommune(page, 'Bastia');
    assert.equal(await page.locator('#resultCommune .src-badge').count(), 0, 'pas de ⓘ de provenance en plus de la bulle verte');
    assert.equal(await page.locator('#resultCommune .sc-aide').count(), 0, 'pas de petit texte qui répète la description');
    // la bulle verte de chaque indicateur : « Source : … » avec une année
    const descriptions = await page.$$eval('#resultCommune .indicator-info-box p', (els) => els.map((e) => e.textContent));
    assert.equal(descriptions.length, 10);
    for (const d of descriptions) assert.match(d, /Sources? : .*(20\d\d|T4 2024)/, d);
    // précisions de provenance qui n'étaient que dans les anciennes infobulles
    const toutes = descriptions.join(' ');
    for (const mot of ['transport.data.gouv.fr', 'Filosofi', 'OSRM', 'Ma connexion internet', '1er janvier 2020', 'revenus 2024']) assert.ok(toutes.includes(mot), mot);
  });
});

test('panneau commune : menu « Voir le calcul » pour chaque indicateur et pour l\'indice ; l\'indice détaillé redonne celui de la carte', { skip: sauter }, async () => {
  await avecAppli(async ({ page }) => {
    await ouvrirCommune(page, 'Bastia');
    assert.equal(await page.locator('#resultCommune details.calcul-detail').count(), 10 + 1);
    // détail d'Opp1 : 7 niveaux, valeur de l'indicateur identique à celle de l'appli
    const opp1 = page.locator('#resultCommune .indicateur-row', { has: page.locator('#Indicateur_Opp1') }).locator('details.calcul-detail');
    await opp1.locator('summary').click();
    assert.equal(await opp1.locator('tbody tr').count(), 7);
    const valeur = await page.evaluate(() => indicateursOrigine.Bastia.Indicateur_Opp1);
    assert.match(normaliser(await opp1.innerText()), new RegExp('Valeur de l\'indicateur : ' + valeur.toFixed(2).replace('.', ',')));
    // détail de l'indice : le 0-10 recalculé à la main est celui de la carte
    const indice = page.locator('#resultCommune details.calcul-detail-indice');
    await indice.locator('summary').click();
    const sur10 = await page.evaluate(() => indiceFinale.Bastia);
    assert.match(normaliser(await indice.innerText()), new RegExp(sur10.toFixed(2).replace('.', ',') + ' / 10'));
  });
});

test('carte : le clic sur une commune la sélectionne dans la liste du haut et affiche sa fiche', { skip: sauter }, async () => {
  await avecAppli(async ({ page }) => {
    for (const carte of ['oppchovec', 'opp']) {
      if (carte === 'opp') await page.click('.tab-button[data-tab="opptab"]');
      await page.evaluate((c) => geojsonLayers[c].eachLayer((l) => { if (l.feature.properties.nom === 'Corte') l.fire('click'); }), carte);
      assert.equal(await page.locator('#communeSelect').inputValue(), 'Corte');
      await page.waitForSelector('#resultCommune .indicateur-row');
      assert.match(normaliser(await page.locator('#resultCommune').innerText()), /Corte/);
      await page.evaluate((c) => geojsonLayers[c].eachLayer((l) => { if (l.feature.properties.nom === 'Bastia') l.fire('click'); }), carte);
      assert.equal(await page.locator('#communeSelect').inputValue(), 'Bastia');
    }
  });
});

test('noms avec apostrophe (12 communes) : Recalculer, Réinitialiser et Comparer fonctionnent sans erreur', { skip: sauter }, async () => {
  await avecAppli(async ({ page, alertes, nouvellesErreurs }) => {
    const avecApostrophe = await page.evaluate(() => Object.keys(indiceFinale).filter((n) => n.includes("'")));
    assert.equal(avecApostrophe.length, 12);
    for (const nom of ["Poggio-d'Oletta", "Sant'Andréa-di-Cotone"]) {
      await ouvrirCommune(page, nom);
      const avant = await page.evaluate((c) => indiceFinale[c], nom);
      await deplacer(page, 'Indicateur_Vec1', 100);
      await cliquerBouton(page, 'Recalculer');
      assert.ok(await page.evaluate((c) => indiceFinale[c], nom) > avant, `${nom} : le recalcul s'applique`);
      assert.match(normaliser(await page.locator('#message-recalcul').innerText()), /Score OppChoVec : [\d,]+ → [\d,]+ \(\+[\d,]+\)/);
      await cliquerBouton(page, 'Réinitialiser');
      assert.equal(await page.evaluate((c) => indiceFinale[c], nom), avant, `${nom} : retour à l'origine`);
      assert.match(normaliser(await page.locator('#message-recalcul').innerText()), /Valeurs d'origine rétablies/);
      await cliquerBouton(page, 'Comparer');
      assert.ok(await page.locator('#comparaisonCommune').isVisible(), `${nom} : le sélecteur de comparaison s'ouvre`);
    }
    assert.deepEqual(alertes, []);
    assert.deepEqual(nouvellesErreurs(), []);
  });
});

test('carte : la fenêtre d\'une commune dit « Score OppChoVec » (et non OppChoLiv) ; la barre d\'échelle suit le zoom', { skip: sauter }, async () => {
  await avecAppli(async ({ page }) => {
    const popup = await page.evaluate(() => { let h = ''; geojsonLayers.oppchovec.eachLayer((l) => { if (l.feature.properties.nom === 'Bastia') h = l.getPopup().getContent(); }); return h; });
    assert.match(popup, /Score OppChoVec/);
    assert.doesNotMatch(popup, /OppChoLiv/);
    const echelle = () => page.locator('#map-oppchovec .leaflet-control-scale-line').innerText();
    assert.equal(await echelle(), '50 km', 'vue d\'ensemble : 50 km comme avant');
    await page.evaluate(() => cartes.oppchovec.setZoom(cartes.oppchovec.getZoom() + 3, { animate: false }));
    await page.waitForFunction(() => document.querySelector('#map-oppchovec .leaflet-control-scale-line').textContent !== '50 km');
    const apres = await echelle();
    assert.match(apres, /^(1|2|5|10|20) km$/, `après zoom : ${apres}`);
    const largeur = await page.locator('#map-oppchovec .leaflet-control-scale-line').evaluate((e) => e.offsetWidth);
    assert.ok(largeur >= 20 && largeur <= 125, `largeur ${largeur} px`);
  });
});

test('fiche : population et foyers fiscaux ; avertissement sous 100 habitants (Aiti) mais pas pour Ajaccio ; Cho1 en part des habitants en quartier prioritaire', { skip: sauter }, async () => {
  await avecAppli(async ({ page }) => {
    await ouvrirCommune(page, 'Aiti');
    let fiche = normaliser(await page.locator('#resultCommune').innerText());
    assert.match(fiche, /Population : 27 habitants \(recensement 2023\) · 13 foyers fiscaux/);
    assert.match(fiche, /Petite commune \(moins de 100 habitants\)/);
    assert.doesNotMatch(fiche, /Sensibilité aux pondérations/);
    assert.match(fiche, /Rang : \d+e sur 360/);
    await ouvrirCommune(page, 'Ajaccio');
    fiche = normaliser(await page.locator('#resultCommune').innerText());
    assert.match(fiche, /Population : [\d ]+ habitants/);
    assert.doesNotMatch(fiche, /Petite commune/);
    const ligneCho1 = page.locator('#resultCommune .indicateur-row', { has: page.locator('#Indicateur_Cho1__part_qpv') });
    assert.equal(await ligneCho1.locator('input[type="range"], .jauge-indicateur').count(), 1, 'Cho1 : un seul curseur (la part en quartier prioritaire), pas de jauge en double');
    const cho1 = normaliser(await ligneCho1.locator('.slider-echelle').first().innerText());
    assert.match(cho1, /^▼ 0 · moins favorable\s*plus favorable · 100 ▲$/, cho1);
  });
});

test('carte : nom au survol, centrage sur la commune choisie dans la liste, contour jaune (distinct des routes)', { skip: sauter }, async () => {
  await avecAppli(async ({ page }) => {
    const zoomAvant = await page.evaluate(() => cartes.oppchovec.getZoom());
    await ouvrirCommune(page, 'Casamaccioli');
    const etat = await page.evaluate(() => {
      const l = communeLayers.oppchovec.Casamaccioli, c = cartes.oppchovec;
      return { zoom: c.getZoom(), dedans: c.getBounds().contains(l.getBounds().getCenter()), couleur: l.options.color,
               infobulle: l.getTooltip() && l.getTooltip().getContent() };
    });
    assert.ok(etat.zoom >= 10 && etat.zoom > zoomAvant, `zoom ${zoomAvant} → ${etat.zoom}`);
    assert.ok(etat.dedans, 'la commune est dans la vue');
    assert.equal(etat.couleur, '#ffcc00');
    assert.match(etat.infobulle, /^Casamaccioli · \d+,\d\d$/);
  });
});

test('contours : après une comparaison puis un changement de commune, seule la nouvelle commune reste entourée', { skip: sauter }, async () => {
  await avecAppli(async ({ page }) => {
    await ouvrirCommune(page, 'Casamaccioli');
    await page.evaluate(() => afficherResultatComparaison('Casamaccioli', 'Albertacce'));
    await ouvrirCommune(page, 'Aiti');
    await ouvrirCommune(page, 'Ajaccio');
    const entourees = await page.evaluate(() => Object.entries(communeLayers.oppchovec).filter(([, l]) => l.options.color === COULEUR_SELECTION).map(([n]) => n));
    assert.deepEqual(entourees, ['Ajaccio']);
  });
});

test('fiche : résumé « points forts / points faibles » en mots simples ; Cho1 et sa sous-composante disent la même chose (100 % = le mieux placé)', { skip: sauter }, async () => {
  await avecAppli(async ({ page }) => {
    await ouvrirCommune(page, 'Casamaccioli');
    const resume = normaliser(await page.locator('#resultCommune .resume-commune').innerText());
    // vraie valeur + rang quand la valeur parle d'elle-même, rang seul pour les indices sans unité
    assert.match(resume, /Points forts : .*conditions de logement \(\d+e sur 360\)/);
    assert.match(resume, /Points faibles : .*revenu des foyers \([\d ]+ € · \d+e sur 360\)/);
    assert.doesNotMatch(resume, /Points forts : .*droit de vote.* Points faibles|Points faibles : .*droit de vote \(/, 'le droit de vote n’est ni un point fort ni un point faible');
    assert.match(resume, /Points faibles : .*niveau de diplôme \([\d,]+ \/ 7 · \d+e sur 360\)/);
    assert.doesNotMatch(resume, /\(0 %|\(100 %/, 'pas de position min-max (« 0 % » se lisait comme une vraie part)');
    assert.doesNotMatch(resume, /Opp\d|Cho\d|Vec\d/, 'pas de codes dans le résumé');
    // Casamaccioli n'a personne en quartier prioritaire : indicateur et sous-curseur à 100 %, curseur retourné (le mieux placé à droite)
    assert.match(normaliser(await page.locator('#Indicateur_Cho1_val').innerText()), /^100 \/ 100/);
    assert.match(normaliser(await page.locator('#Indicateur_Cho1__part_qpv_val').innerText()), /^100 \/ 100 valeur réelle : 0,0 %/);
    assert.equal(await page.locator('#Indicateur_Cho1__part_qpv').getAttribute('dir'), 'rtl');
    // le résumé suit la simulation : revenu au maximum corse, Recalculer → le revenu devient un point fort
    await deplacer(page, 'Indicateur_Vec1', 100);
    await cliquerBouton(page, 'Recalculer');
    assert.match(normaliser(await page.locator('#resultCommune .resume-commune').innerText()), /Points forts : .*revenu des foyers \([\d\s ]+ € · (1re|2e) sur 360\)/);
  });
});

test('comparaison de deux communes : pour chaque indicateur et pour l’indice, la meilleure des deux valeurs est en gras (aucune en cas d’égalité)', { skip: sauter }, async () => {
  await avecAppli(async ({ page }) => {
    await ouvrirCommune(page, 'Casamaccioli');
    await page.evaluate(() => afficherResultatComparaison('Casamaccioli', 'Ajaccio'));
    const lignes = await page.evaluate(() => {
      const d1 = indicateursCommune.Casamaccioli, d2 = indicateursCommune.Ajaccio;
      const tbody = document.querySelector('#comparaisonCommune table tbody');
      return [...tbody.querySelectorAll('tr')].filter(tr => tr.cells.length === 3).map(tr => {
        const bouton = tr.cells[0].querySelector('[data-indicator]');
        const ind = bouton ? bouton.dataset.indicator : null, lib = ind || tr.cells[0].textContent.trim();
        const [a, b] = ind ? [d1[ind], d2[ind]] : [indiceFinale.Casamaccioli, indiceFinale.Ajaccio];
        return { lib, a, b, g1: !!tr.cells[1].querySelector('strong'), g2: !!tr.cells[2].querySelector('strong') };
      });
    });
    assert.equal(lignes.length, 11, JSON.stringify(lignes));
    for (const l of lignes) {
      assert.equal(l.g1, l.a > l.b, `${l.lib} : gras côté Casamaccioli`);
      assert.equal(l.g2, l.b > l.a, `${l.lib} : gras côté Ajaccio`);
    }
    assert.ok(lignes.some(l => l.g1) && lignes.some(l => l.g2), 'chacune gagne au moins une ligne');
    const graisses = await page.$$eval('#comparaisonCommune tbody td strong', l => l.filter(x => !x.closest('td:first-child')).map(x => +getComputedStyle(x).fontWeight));
    assert.ok(graisses.length && graisses.every(g => g >= 700), `le gras se voit vraiment : ${graisses}`);
  });
});
