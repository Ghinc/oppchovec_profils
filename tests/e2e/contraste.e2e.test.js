'use strict';
// Contraste des textes (WCAG AA) : page d'accueil, carte, fiche d'une commune avec sa définition ouverte, onglets Évolution et Comparer.
const assert = require('node:assert/strict');
const { test, avecAppli, sauter } = require('./helpers/contexte');
const { AUDIT_CONTRASTE } = require('./helpers/contraste');

const resume = (l) => l.map((x) => `${x.ratio}:1 « ${x.texte} » (${x.el})`).join('\n');

test('contraste ≥ 4,5:1 (3:1 en grand) sur l’accueil, la carte, la fiche et les onglets', { skip: sauter }, async () => {
  await avecAppli(async ({ page }) => {
    const base = new URL(page.url()).origin;
    await page.goto(`${base}/index.html`);
    await page.waitForSelector('#carte-corse svg');
    const accueil = await page.evaluate(AUDIT_CONTRASTE);
    assert.deepEqual(accueil, [], resume(accueil));
  });
  for (const profil of ['citoyen', 'chercheur']) {
    await avecAppli(async ({ page }) => {
      await page.setViewportSize({ width: 1400, height: 1000 });
      await page.selectOption('#communeSelect', 'Corte');
      await page.click('#validerCommune');
      await page.waitForSelector('#resultCommune .indicateur-row');
      await page.click('#resultCommune .info-button');
      const fiche = await page.evaluate(AUDIT_CONTRASTE);
      assert.deepEqual(fiche, [], `${profil}\n${resume(fiche)}`);
      for (const onglet of ['evolutiontab', 'comparertab']) {
        const bouton = page.locator(`.tab-button[data-tab="${onglet}"]`);
        if (!(await bouton.isVisible())) continue;
        await bouton.click();
        await page.waitForTimeout(1500);
        const res = await page.evaluate(AUDIT_CONTRASTE);
        assert.deepEqual(res, [], `${profil} ${onglet}\n${resume(res)}`);
      }
    }, { profil });
  }
});

test('bouton « ? Définition » : libellé visible, état ouvert / fermé (aria-expanded)', { skip: sauter }, async () => {
  await avecAppli(async ({ page }) => {
    await page.selectOption('#communeSelect', 'Corte');
    await page.click('#validerCommune');
    await page.waitForSelector('#resultCommune .indicateur-row');
    const bouton = page.locator('.info-button[data-indicator="Indicateur_Opp1"]');
    assert.match((await bouton.innerText()).replace(/\s+/g, ' ').trim(), /^\? Définition$/);
    assert.equal(await bouton.getAttribute('aria-expanded'), 'false');
    await bouton.click();
    assert.ok(await page.locator('#info-Indicateur_Opp1').isVisible());
    assert.equal(await bouton.getAttribute('aria-expanded'), 'true');
    await page.click('#info-Indicateur_Opp1 .info-close-button');
    assert.equal(await bouton.getAttribute('aria-expanded'), 'false');
  });
});
