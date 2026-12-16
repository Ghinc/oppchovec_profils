'use strict';
// Page d'accueil et profils (citoyen / décideur / chercheur) ; onglets « Fiche » / « Comparer » du panneau latéral (tous profils).
const assert = require('node:assert/strict');
const { test, avecAppli, sauter } = require('./helpers/contexte');

async function ouvrirCommune(page, nom) {
  await page.selectOption('#communeSelect', nom);
  await page.click('#validerCommune');
  await page.waitForSelector('#resultCommune .indicateur-row');
}
const onglet = (page, volet) => page.locator(`#resultCommune .panneau-onglet[data-volet="${volet}"]`);

test('panneau : onglets « Fiche » et « Comparer » en haut ; comparaison de deux communes ; retour à la fiche quand la commune change', { skip: sauter }, async () => {
  await avecAppli(async ({ page, alertes, nouvellesErreurs }) => {
    await ouvrirCommune(page, 'Casamaccioli');
    assert.ok(await page.$eval('#resultCommune', (d) => d.firstElementChild.classList.contains('panneau-onglets')), 'les onglets sont tout en haut du panneau');
    assert.equal(await onglet(page, 'fiche').getAttribute('aria-selected'), 'true');
    assert.equal(await page.locator('#communeSelectComparaison').isVisible(), false, 'volet Comparer masqué au départ');
    await onglet(page, 'comparer').click();
    assert.equal(await page.locator('#resultCommune .indicateur-row').first().isVisible(), false, 'la fiche est masquée');
    assert.ok(await page.locator('#communeSelectComparaison').isVisible(), 'sélecteur ouvert d’emblée');
    assert.equal(await page.locator('#communeSelectComparaison option[value]:not([value=""])').count(), 359);
    await page.selectOption('#communeSelectComparaison', 'Ajaccio');
    await page.click('#validerComparaison');
    assert.ok(await page.locator('#comparaisonCommune table').isVisible());
    // retour sur la fiche puis de nouveau sur Comparer : le tableau est toujours là
    await onglet(page, 'fiche').click();
    assert.ok(await page.locator('#resultCommune .indicateur-row').first().isVisible());
    await onglet(page, 'comparer').click();
    assert.ok(await page.locator('#comparaisonCommune table').isVisible());
    // autre commune : le panneau revient sur sa fiche
    await ouvrirCommune(page, 'Bastia');
    assert.equal(await onglet(page, 'fiche').getAttribute('aria-selected'), 'true');
    assert.ok(await page.locator('#resultCommune .indicateur-row').first().isVisible());
    // revenir à Casamaccioli retrouve sa comparaison
    await ouvrirCommune(page, 'Casamaccioli');
    await onglet(page, 'comparer').click();
    assert.equal(await page.inputValue('#communeSelectComparaison'), 'Ajaccio');
    assert.ok(await page.locator('#comparaisonCommune table').isVisible());
    assert.deepEqual(alertes, []);
    assert.deepEqual(nouvellesErreurs(), []);
  });
});

test('profil citoyen : bandeau, ni pondérations, ni échelle EPCI, ni « Comparer ma commune » ; fiche en lecture seule ; comparaison disponible', { skip: sauter }, async () => {
  await avecAppli(async ({ page, nouvellesErreurs }) => {
    assert.equal(await page.getAttribute('body', 'data-profil'), 'citoyen');
    assert.equal(await page.locator('[data-tab="electretab"], #electretab').count(), 0, 'pas d’ELECTRE TRI');
    assert.match(await page.locator('.profil-bandeau').innerText(), /Citoyen·ne[\s\S]*Changer de profil/);
    for (const sel of ['.pk-info', '.echelle-epci', '.tab-button[data-tab="comparertab"]']) assert.equal(await page.locator(sel).isVisible(), false, `${sel} masqué`);
    for (const t of ['oppchovectab', 'opptab', 'chotab', 'vectab', 'evolutiontab']) assert.ok(await page.locator(`.tab-button[data-tab="${t}"]`).isVisible(), `onglet ${t} visible`);
    await ouvrirCommune(page, "Poggio-d'Oletta");
    assert.equal(await page.locator('#resultCommune input[type="range"]').count(), 0, 'aucun curseur');
    assert.equal(await page.locator('#resultCommune .sliders-simulation').count(), 0, 'pas d’avertissement sur les curseurs');
    assert.equal(await page.locator('#resultCommune .jauge-indicateur').count(), 10, 'une jauge par indicateur');
    assert.equal(await page.locator('#resultCommune button', { hasText: /Recalculer|Réinitialiser/ }).count(), 0);
    assert.equal(await page.locator('#resultCommune .resume-commune').count(), 1, 'le résumé « En bref » reste');
    assert.equal(await page.locator('#resultCommune .resume-pct').count(), 0, 'points forts et faibles sans chiffres');
    assert.doesNotMatch(await page.locator('#resultCommune .resume-commune').innerText(), /\d|quart/, 'ni chiffre, ni rang, ni « quart des communes »');
    assert.equal(await page.locator('.section-telechargement').isVisible(), false, 'téléchargement masqué');
    const texte = await page.locator('#resultCommune').innerText();
    assert.match(await page.locator('#Indicateur_Vec1_val').innerText(), /^\d+(,\d)? \/ 100$/, 'la note seule, sans valeur réelle');
    assert.ok(!/valeur d.origine|valeur réelle|Sensibilité aux pondérations/.test(texte), 'ni repère d’origine, ni fourchette de rang');
    await onglet(page, 'comparer').click();
    await page.selectOption('#communeSelectComparaison', 'Bastia');
    await page.click('#validerComparaison');
    assert.ok(await page.locator('#comparaisonCommune table').isVisible());
    assert.equal(await page.locator('#comparaisonCommune .valeur-reelle').count(), 0, 'pas de valeur réelle dans la comparaison');
    assert.deepEqual(nouvellesErreurs(), []);
  }, { profil: 'citoyen' });
});

test('profils décideur et chercheur : outil complet (curseurs, pondérations, échelle EPCI, « Comparer ma commune ») et bandeau du profil', { skip: sauter }, async () => {
  for (const [profil, libelle] of [['decideur', 'Décideur·se'], ['chercheur', 'Chercheur·se']]) {
    await avecAppli(async ({ page, nouvellesErreurs }) => {
      assert.equal(await page.locator('.tab-button[data-tab="electretab"]').count(), profil === 'chercheur' ? 1 : 0, `${profil} : ELECTRE TRI réservé aux chercheurs`);
      assert.ok((await page.locator('.profil-bandeau').innerText()).includes(libelle));
      for (const sel of ['.pk-info', '.echelle-epci', '.tab-button[data-tab="comparertab"]']) assert.ok(await page.locator(sel).isVisible(), `${profil} : ${sel} visible`);
      assert.ok(await page.locator('.section-telechargement').isVisible());
      await ouvrirCommune(page, 'Corte');
      assert.equal(await page.locator('#resultCommune .resume-commune').count(), profil === 'chercheur' ? 0 : 1, `${profil} : résumé « En bref » réservé aux non-chercheurs`);
      if (profil === 'decideur') assert.ok(await page.locator('#resultCommune .resume-pct').count() > 0);
      // chercheur : la valeur réelle à la place de la note sur 100 ; décideur : la note, puis la valeur réelle
      assert.match(await page.locator('#Indicateur_Vec1_val').innerText(), profil === 'chercheur' ? /^[\d\s\u202f]+ €$/ : /^\d+(,\d)? \/ 100\s+valeur réelle : [\d\s\u202f]+ €$/);
      assert.ok(await page.locator('#resultCommune input[type="range"]').count() >= 10);
      assert.ok(await page.locator('#resultCommune button', { hasText: 'Recalculer' }).isVisible());
      assert.match(await page.locator('#resultCommune .sliders-simulation').innerText(), /servent à simuler[\s\S]*Réinitialiser/);
      assert.deepEqual(nouvellesErreurs(), []);
    }, { profil });
  }
});

test('sans profil (adresse directe de l’outil) : pas de bandeau, outil complet', { skip: sauter }, async () => {
  await avecAppli(async ({ page }) => {
    assert.equal(await page.locator('.profil-bandeau').count(), 0);
    assert.equal(await page.getAttribute('body', 'data-profil'), null);
    assert.ok(await page.locator('.pk-info').isVisible());
  });
});

test('page d’accueil (index.html) : présentation, trois profils qui mènent à l’outil, silhouette des 360 communes', { skip: sauter }, async () => {
  await avecAppli(async ({ page }) => {
    const base = new URL(page.url()).origin;
    await page.goto(`${base}/index.html`);
    await page.waitForSelector('#carte-corse svg');
    assert.equal(await page.locator('#carte-corse path').count(), 360);
    const liens = await page.$$eval('a.profil', (a) => a.map((x) => x.getAttribute('href')));
    assert.deepEqual(liens, ['outil.html?profil=citoyen', 'outil.html?profil=decideur', 'outil.html?profil=chercheur']);
    await page.click('a[data-profil="chercheur"]');
    await page.waitForSelector('.profil-bandeau');
    assert.equal(await page.getAttribute('body', 'data-profil'), 'chercheur');
    await page.click('.profil-bandeau a');
    await page.waitForSelector('a.profil');
    assert.ok(page.url().endsWith('/index.html'));
  });
});

test('identité visuelle des dimensions : fiche groupée Opp / Cho / Vec (4 + 2 + 4 indicateurs, couleurs de l’accueil), tableau de comparaison et onglets des cartes', { skip: sauter }, async () => {
  for (const profil of ['citoyen', 'decideur']) {
    await avecAppli(async ({ page, nouvellesErreurs }) => {
      await ouvrirCommune(page, 'Corte');
      const titres = await page.$$eval('#resultCommune li.dimension-titre', (l) => l.map((x) => x.textContent.trim()));
      assert.deepEqual(titres, ['OppOpportunités', 'ChoChoix', 'VecVécu'], profil);
      const parDim = await page.$$eval('#resultCommune .indicateur-row', (l) => l.map((x) => (x.className.match(/dim-(opp|cho|vec)/) || [])[1]));
      assert.deepEqual(parDim, ['opp', 'opp', 'opp', 'opp', 'cho', 'cho', 'vec', 'vec', 'vec', 'vec'], profil);
      const couleurs = await page.$$eval('#resultCommune li.dimension-titre .dimension-pastille', (l) => l.map((x) => getComputedStyle(x).backgroundColor));
      assert.deepEqual(couleurs, ['rgb(47, 111, 184)', 'rgb(138, 84, 9)', 'rgb(35, 122, 87)'], 'variantes foncées des couleurs de l’accueil (texte blanc lisible, contraste ≥ 4,5:1)');
      await page.click('#resultCommune .panneau-onglet[data-volet="comparer"]');
      await page.selectOption('#communeSelectComparaison', 'Ajaccio');
      await page.click('#validerComparaison');
      const lignes = await page.$$eval('#comparaisonCommune table tbody tr[class*="dim-"]', (l) => l.length);
      assert.equal(lignes, 10, 'une ligne colorée par indicateur ; la ligne OppChoVec ne l’est pas');
      for (const t of ['opp', 'cho', 'vec']) {
        const avant = await page.$eval(`#tab-${t}`, (b) => getComputedStyle(b, '::before').backgroundColor);
        assert.notEqual(avant, 'rgba(0, 0, 0, 0)', `pastille sur l’onglet ${t}`);
      }
      assert.deepEqual(nouvellesErreurs(), []);
    }, { profil });
  }
});

test('en-tête des indicateurs : signification en titre (citoyen, décideur) ou après le nom (chercheur) ; la valeur de Cho1 passe à la ligne sans être coupée', { skip: sauter }, async () => {
  const attendus = { citoyen: ['Éducation', 'Opp1'], decideur: ['Éducation', 'Opp1'], chercheur: ['Indicateur Opp1', 'Éducation'] };
  for (const [profil, [titre, second]] of Object.entries(attendus)) {
    await avecAppli(async ({ page, nouvellesErreurs }) => {
      await ouvrirCommune(page, 'Corte');
      const entete = page.locator('#resultCommune .indicateur-row').first().locator('.indicateur-row-header');
      assert.equal((await entete.locator('strong.indicateur-nom').innerText()).trim(), titre, profil);
      assert.equal((await entete.locator('.indicateur-code, .indicateur-sens').innerText()).replace(/^·\s*/, '').trim(), second, profil);
      const cho1 = await page.$eval('#Indicateur_Cho1_val', (s) => ({ texte: s.textContent, deborde: s.scrollWidth > s.clientWidth + 1, hauteur: s.getBoundingClientRect().height }));
      if (profil === 'citoyen') assert.equal(cho1.texte.trim(), '100 / 100', 'citoyen : la note seule');
      else assert.match(cho1.texte, /habitants en quartier prioritaire/);
      assert.equal(cho1.deborde, false, `${profil} : valeur de Cho1 non coupée`);
      await page.click('#resultCommune .panneau-onglet[data-volet="comparer"]');
      await page.selectOption('#communeSelectComparaison', 'Ajaccio');
      await page.click('#validerComparaison');
      const premiere = await page.$eval('#comparaisonCommune table tbody tr td', (td) => td.textContent.replace(/\s+/g, ' ').trim());
      assert.ok(premiere.startsWith(titre), `${profil} : tableau « ${premiere} »`);
      assert.deepEqual(nouvellesErreurs(), []);
    }, { profil });
  }
});

test('onglet « Calcul » : chercheur seulement, premier et ouvert à l’arrivée ; mêmes chiffres que la carte pour les 360 communes', { skip: sauter }, async () => {
  for (const profil of ['citoyen', 'decideur', undefined]) {
    await avecAppli(async ({ page }) => {
      assert.equal(await page.locator('[data-tab="calcultab"], #calcultab').count(), 0);
      assert.ok(await page.locator(profil === 'decideur' ? '#breftab.active' : '#oppchovectab.active').isVisible());
    }, { profil });
  }
  await avecAppli(async ({ page, nouvellesErreurs }) => {
    assert.equal(await page.locator('.tab-button').first().getAttribute('data-tab'), 'calcultab');
    assert.ok(await page.locator('#calcultab.active').isVisible());
    assert.equal(await page.locator('.calcul-etape').count(), 6);
    assert.equal(await page.locator('.calcul-indicateur').count(), 10);
    assert.equal(await page.locator('.calcul-carte h4 .calcul-valeur-commune', { hasText: 'Corte' }).count(), 3, 'chaque colonne dit que les valeurs sont celles de Corte');
    assert.equal(await page.locator('.calcul-indicateur[data-cle="Opp1"] .calcul-valeur-commune').innerText(), '3,71 / 7');
    const ecart = await page.evaluate(() => Math.max(...Object.keys(indiceFinale).map((c) => Math.abs(calculerExemple(c).sur10 - indiceFinale[c]))));
    assert.ok(ecart < 0.01, `écart avec la carte : ${ecart}`);
    // le volet ouvert le reste et l'exemple suit la commune choisie, dans l'onglet comme dans le panneau
    await page.click('.calcul-indicateur[data-cle="Vec1"] > summary');
    await page.selectOption('#calcul-commune', 'Bastia');
    assert.match(await page.locator('#calcul-etapes').innerText(), /Bastia est dans la classe/);
    assert.match(await page.locator('#calcul-exemple').innerText(), /ceux de Bastia, prise comme exemple\. Son indice OppChoVec vaut \d+,\d\d \/ 10/);
    assert.ok(await page.locator('.calcul-indicateur[data-cle="Vec1"] .calcul-table').isVisible());
    await ouvrirCommune(page, 'Ajaccio');
    assert.equal(await page.inputValue('#calcul-commune'), 'Ajaccio');
    // la carte, dessinée onglet caché, s'affiche bien ensuite
    await page.click('.tab-button[data-tab="oppchovectab"]');
    await page.waitForTimeout(800);
    const t = await page.evaluate(() => { const c = cartes.oppchovec, b = c.getBounds(); return { taille: c.getSize().x, dedans: b.contains([42.15, 9.1]) }; });
    assert.ok(t.taille > 400 && t.dedans, JSON.stringify(t));
    assert.deepEqual(nouvellesErreurs(), []);
  }, { profil: 'chercheur' });
});

test('onglet « Ma commune en bref » : décideur seulement, premier et ouvert ; mêmes chiffres que la carte et l’onglet Évolution', { skip: sauter }, async () => {
  for (const profil of ['citoyen', 'chercheur', undefined]) {
    await avecAppli(async ({ page }) => { assert.equal(await page.locator('[data-tab="breftab"], #breftab').count(), 0); }, { profil });
  }
  await avecAppli(async ({ page, nouvellesErreurs }) => {
    assert.equal(await page.locator('.tab-button').first().getAttribute('data-tab'), 'breftab');
    assert.match(await page.locator('#bref-contenu').innerText(), /Choisissez une commune/);
    const ecart = await page.evaluate(() => Math.max(...Object.keys(indiceFinale).map((c) => Math.abs(brefReference.indice[c] - indiceFinale[c]))));
    assert.ok(ecart < 0.01, `écart avec la carte : ${ecart}`);
    // le choix fait dans l'onglet passe au panneau de gauche, sans résumé en double
    await page.selectOption('#bref-commune', 'Corte');
    await page.waitForSelector('#bref-contenu table');
    assert.equal(await page.inputValue('#communeSelect'), 'Corte');
    const rang = (await page.locator('#resultCommune .rang-fourchette').innerText()).match(/(\d+(?:re|e)) sur 360/)[1];
    const texte = (await page.locator('#bref-contenu').innerText()).replace(/\s+/g, ' ');
    assert.ok(texte.includes(`${rang} sur 360`), texte);
    assert.match(texte, /Points forts.*Points à surveiller.*Entre 2016 et 2021/);
    assert.equal(await page.locator('#resultCommune .resume-commune').isVisible(), false);
    // le droit de vote n'est jamais un point à surveiller, et l'indicateur suivant prend sa place
    const faibles = await page.evaluate(() => Object.keys(indiceFinale).map((c) => {
      const tous = pointsFortsFaibles(indicateursOrigine[c], c).faibles, f = pointsFortsFaibles(indicateursOrigine[c], c, BREF_HORS_SURVEILLANCE).faibles;
      return { vote: f.some((x) => x.ind === 'Indicateur_Cho2'), avant: tous.filter((x) => x.ind !== 'Indicateur_Cho2').length, n: f.length };
    }));
    assert.ok(faibles.every((x) => !x.vote && x.n >= x.avant && x.n <= 3));
    assert.doesNotMatch(await page.locator('.bref-faibles').innerText(), /droit de vote/);
    // une simulation ne change pas cette page
    const avant = await page.locator('#bref-contenu').innerText();
    await page.evaluate(() => { indicateursCommune.Corte.Indicateur_Vec1 = bornesRef.max.Indicateur_Vec1; recalculerIndice('Corte'); });
    assert.equal(await page.locator('#bref-contenu').innerText(), avant);
    // aucune commune ne fait apparaître de valeur manquante
    const fautives = await page.evaluate(() => Object.keys(indiceFinale).filter((c) => /NaN|undefined|null|Infinity/.test(htmlOngletBref(c))));
    assert.deepEqual(fautives, []);
    await page.click('.bref-lien[data-vers="evolutiontab"]');
    assert.ok(await page.locator('#evolutiontab.active').isVisible());
    assert.deepEqual(nouvellesErreurs(), []);
  }, { profil: 'decideur' });
});
