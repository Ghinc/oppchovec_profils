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
    // l'audit lui-même fonctionne : il doit trouver un texte volontairement illisible
    await page.evaluate(() => { const d = document.createElement('p'); d.id = 'illisible'; d.textContent = 'texte illisible'; d.style.cssText = 'color:#fff;background:#fff'; document.body.appendChild(d); });
    assert.ok((await page.evaluate(AUDIT_CONTRASTE)).some((x) => x.texte === 'texte illisible' && x.ratio === 1), 'l’audit détecte un texte blanc sur blanc');
  });
  for (const profil of ['citoyen', 'decideur', 'chercheur']) {
    await avecAppli(async ({ page }) => {
      await page.setViewportSize({ width: 1400, height: 1000 });
      await page.selectOption('#communeSelect', 'Corte');
      await page.click('#validerCommune');
      await page.waitForSelector('#resultCommune .indicateur-row');
      await page.click('#resultCommune .info-button');
      const fiche = await page.evaluate(AUDIT_CONTRASTE);
      assert.deepEqual(fiche, [], `${profil}\n${resume(fiche)}`);
      for (const onglet of ['breftab', 'calcultab', 'evolutiontab', 'comparertab', 'electretab']) {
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
