"""14. ELECTRE TRI (onglet « ELECTRE TRI ») : paramètres, profils de la France, seuils propres à chaque profil, et classes recalculées par une implémentation indépendante.

* Code/WEB/electre_tri_parametres.json : poids = ceux de l'indice, trois configurations (v2 par défaut, quartiles_bruts = version précédente, cho1_haut_seul), profils = quartiles de la France
  de Données/electre_tri/profils_france.json (Cho1 : terciles des communes avec quartier prioritaire, puis 0), 4 classes, calibrage de lambda cohérent ;
* huit configurations : v2 (défaut), quartiles_bruts, cho1_haut_seul (version 2) et cho1_seul, p20_50_80, p10_50_90, p20_50_80_hybride, p10_50_90_hybride (version 3 : profils plus écartés, seuils constants,
  ou réduits seulement là où la condition de séparation est violée) ; les trois premières sont inchangées ;
* conditions de la méthode (guide de Mousseau et al., section 2.2.4) : profils croissants, condition de séparation g(b_h+1) - p(b_h+1) >= g(b_h) + p(b_h), q <= p < veto ; seuils = règle documentée
  (assertion pour v2, 2b et les variantes hybrides ; seulement signalée pour les configurations à seuils constants) ;
* tests/fixtures/electre_tri_reference.json (construire_electre_tri.py, numpy) : les classes des 360 communes sont retrouvées par une 3e implémentation, en boucles simples et sans numpy
  (la 1re est celle de py-mcda pour la version précédente, la 2e celle du JavaScript, testée dans tests/js/electre_tri.test.js) ;
* propriétés de la méthode : la classe pessimiste ne dépasse jamais l'optimiste, elle ne baisse pas quand lambda baisse, le veto ne la relève jamais.
"""
import math
import sys
import unittest

from common import FIXTURES, INDICATEURS, DIMENSIONS, PYDIR, STAGE, WEB, charger_json, exige_libs

Q_FRAC, P_FRAC, V_FRAC = 0.10, 0.30, 3.0
# Cho1 = exp(- part en QPV) depuis novembre 2026 : écart de référence = écart interquartile des communes avec QPV (bloc cho1_v2 de profils_france.json) ; avant : 1
IQR_CHO1 = charger_json(STAGE / "Données" / "electre_tri" / "profils_france.json")["cho1_v2"]["ecart_reference"]
ANCIENNES = ("v2", "quartiles_bruts", "cho1_haut_seul")
NOUVELLES = ("cho1_seul", "p20_50_80", "p10_50_90", "p20_50_80_hybride", "p10_50_90_hybride")
PRECEDENTES = ANCIENNES + NOUVELLES                  # les huit configurations des versions 2 et 3 (poids égaux entre dimensions), inchangées
POIDS_BETTI = ("betti_corse", "betti_france", "betti_france_p1p99")
BETTI = tuple(f"{base}_{p}" for base in ("cho1_seul", "p20_50_80") for p in POIDS_BETTI)
# six configurations « Opp3 : usage / arrêt » (analyse de sensibilité) : p20_50_80 avec un autre Opp3 et trois jeux de poids (égaux, Betti Corse, Betti France P1-P99 recalculés avec cet Opp3)
# + douze avec l'offre de transport (Opp3 « offre » à 500 m et « offre_1km » à 1 km : V + 100 x part de la population à moins de 500 m / 1 km d'un lieu d'arrêt)
VARIANTES_OPP3 = ("usage", "arret", "offre", "offre_1km")
OPP3 = tuple(f"p20_50_80_{v}" + ("" if p == "egaux" else f"_{p}") for v in VARIANTES_OPP3 for p in ("egaux", "betti_corse", "betti_france_p1p99"))
OPP3_DE = {f"p20_50_80_{v}" + ("" if p == "egaux" else f"_{p}"): v for v in VARIANTES_OPP3 for p in ("egaux", "betti_corse", "betti_france_p1p99")}
CONFIGS = PRECEDENTES + BETTI + OPP3                 # configurations à repères nationaux
# Deux référentiels depuis le 2026-11-20 : la Corse par défaut (percentiles 30-50-70 corses), la France en option (p20_50_80_betti_france_p1p99) ; repères corses 20-50-80 en sensibilité
CORSE = "corse_p30_50_70_betti_corse"                  # référentiel corse (défaut) : testé à part (TestReperesCorses)
CORSE20 = "corse_p20_50_80_betti_corse"                # repères corses 20-50-80 (19 novembre), analyse de sensibilité
CORSES = (CORSE, CORSE20)
FRANCE = "p20_50_80_betti_france_p1p99"                # référentiel France (défaut jusqu'au 2026-11-20)
PCT = {"p20_50_80": (20, 80), "p10_50_90": (10, 90), "p20_50_80_hybride": (20, 80), "p10_50_90_hybride": (10, 90), **{f"p20_50_80_{p}": (20, 80) for p in POIDS_BETTI}, **{cle: (20, 80) for cle in OPP3}}
OPP3_LIBELLE = {"usage": "Opp3 : usage", "arret": "Opp3 : arrêt (analyse de sensibilité)", "offre": "Opp3 : offre de transport (500 m)", "offre_1km": "Opp3 : offre de transport (1 km, sensibilité)"}
BASE = {cle: ("p20_50_80" if cle in OPP3 else cle.rsplit("_betti", 1)[0] if cle in BETTI else cle) for cle in CONFIGS}
LAMBDAS = [0.50, 0.55, 0.60, 0.65, 0.70, 0.75, 0.80, 0.85]
PLAFONDS = {"20": 0.20, "25": 0.25, "30": 0.30}
TOL = 1e-12


def profils_orientes(cfg, crit, sens):
    """Profils (H listes de m valeurs) orientés : critère à minimiser = opposé, profils renversés pour rester croissants."""
    H = 3
    return [[(cfg["profils"][c["cle"]][h] if sens[j] == 1 else -cfg["profils"][c["cle"]][H - 1 - h]) for j, c in enumerate(crit)] for h in range(H)]


def seuils_scalaires(cfg, crit, prof, q_frac, p_frac, veto):
    """q, p (H x m) et v (m) d'une configuration, par la règle écrite en toutes lettres (sans numpy) : à seuils par profil p = min(p_frac x iqr ; moitié du plus petit écart avec les profils voisins),
    q = p x q_frac / p_frac ; sinon q et p constants. Le veto vaut v_frac x iqr."""
    H, m = len(prof), len(crit)
    iqr = [cfg["iqr"][c["cle"]] for c in crit]
    mode = cfg["seuils_mode"]
    reduit = [[False] * m for _ in range(H)]
    if mode == "hybride":              # couples de profils qui violent la condition de séparation avec les seuils de base (0,30 iqr) : leurs deux profils sont réduits
        for h in range(H - 1):
            for j in range(m):
                if prof[h + 1][j] - P_FRAC * iqr[j] < prof[h][j] + P_FRAC * iqr[j] - TOL:
                    reduit[h][j] = reduit[h + 1][j] = True
    if mode in ("par_profil", "hybride"):
        p = []
        for h in range(H):
            ligne = []
            for j in range(m):
                voisins = [abs(prof[k][j] - prof[h][j]) / 2 for k in (h - 1, h + 1) if 0 <= k < H]
                if mode == "hybride" and not reduit[h][j]:
                    ligne.append(max(p_frac * iqr[j], q_frac * iqr[j] + 1e-9))
                else:
                    ligne.append(min(p_frac * iqr[j], min(voisins)))
            p.append(ligne)
        q = [[(q_frac * iqr[j] if (mode == "hybride" and not reduit[h][j]) else p[h][j] * (q_frac / p_frac)) for j in range(m)] for h in range(H)]
        v = [V_FRAC * iqr[j] if veto else math.inf for j in range(m)]
    else:
        q1 = [q_frac * iqr[j] for j in range(m)]
        p1 = [max(p_frac * iqr[j], q1[j] + 1e-9) for j in range(m)]
        q, p = [q1] * H, [p1] * H
        v = [max(V_FRAC * iqr[j], p1[j] + 1e-9) if veto else math.inf for j in range(m)]
    return q, p, v


def electre_tri_scalaire(valeurs, crit, cfg, lam, veto, inverser_opp2, q_frac=Q_FRAC, p_frac=P_FRAC):
    """ELECTRE TRI-B en Python pur : classes pessimiste et optimiste d'une commune (liste de 10 valeurs), seuils propres à chaque profil."""
    H, m = 3, len(crit)
    sens = [-1 if (inverser_opp2 and c["cle"] == "Opp2") else 1 for c in crit]
    a = [valeurs[j] * sens[j] for j in range(m)]
    prof = profils_orientes(cfg, crit, sens)
    q, p, v = seuils_scalaires(cfg, crit, prof, q_frac, p_frac, veto)
    w = [(cfg["poids"][c["cle"]] if "poids" in cfg else c["poids"]) for c in crit]          # poids propres à la configuration (Betti) ou poids égaux entre dimensions

    def sigma(x, y, h):          # crédibilité de « x est au moins aussi bon que y », avec les seuils du profil h
        C, ds = 0.0, []
        for j in range(m):
            d = x[j] - y[j]
            c = 1.0 if d >= -q[h][j] else 0.0 if d <= -p[h][j] else (d + p[h][j]) / (p[h][j] - q[h][j])
            e = y[j] - x[j]
            dj = 0.0 if (math.isinf(v[j]) or e <= p[h][j]) else 1.0 if e >= v[j] else (e - p[h][j]) / (v[j] - p[h][j])
            C += w[j] * c
            ds.append(dj)
        f = 1.0
        for dj in ds:
            if dj > C:
                f *= (1 - dj) / max(1 - C, 1e-12)
        return C * f

    ab = [sigma(a, prof[h], h) >= lam - 1e-12 for h in range(H)]
    ba = [sigma(prof[h], a, h) >= lam - 1e-12 for h in range(H)]
    pess = next((h + 1 for h in range(H - 1, -1, -1) if ab[h]), 0)
    opt = next((h for h in range(H) if ba[h] and not ab[h]), H)
    return pess, opt


class ParametresElectreTri(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.params = charger_json(WEB / "electre_tri_parametres.json")
        cls.profils = charger_json(STAGE / "Données" / "electre_tri" / "profils_france.json")
        cls.calibrage = charger_json(STAGE / "Données" / "electre_tri" / "calibrage_france.json")
        cls.opp3 = charger_json(STAGE / "Données" / "electre_tri" / "opp3_variantes.json")

    def attendus(self, cle, k):
        """Profils attendus de l'indicateur k dans la configuration cle : quartiles, ou percentiles (sauf la médiane), et pour Cho1 selon la configuration ; Opp3 des configurations « Opp3 » : ceux de la variante."""
        if cle in OPP3 and k == "Opp3":
            st = self.opp3["variantes"][OPP3_DE[cle]]["france"]
            return [st["p20"], st["mediane"], st["p80"]]
        f = self.profils["profils"][k]
        if cle in PCT and k != "Cho1":
            lo, hi = PCT[cle]
            return [self.profils["percentiles"][f"p{lo}"][k], f["mediane"], self.profils["percentiles"][f"p{hi}"][k]]
        return [f["q1"], f["mediane"], f["q3"]]

    def test_criteres_poids_de_l_indice_et_profils_de_la_france(self):
        crit = self.params["criteres"]
        self.assertEqual([c["cle"] for c in crit], INDICATEURS)
        dimension_de = {k: d for d, ks in DIMENSIONS.items() for k in ks}
        for c in crit:
            self.assertEqual(c["dimension"], dimension_de[c["cle"]])
            # poids de l'indice : chaque dimension pèse 1/3, ses indicateurs pèsent autant les uns que les autres
            self.assertAlmostEqual(c["poids"], 1 / 3 / len(DIMENSIONS[c["dimension"]]), places=12, msg=c["cle"])
            f = self.profils["profils"][c["cle"]]
            self.assertTrue(f["provenance"] and c["provenance"] == f["provenance"], c["cle"])
            self.assertGreater(f["n"], 30000, f"{c['cle']} : quartiles calculés sur toutes les communes métropolitaines")
        self.assertAlmostEqual(sum(c["poids"] for c in crit), 1, places=12)
        self.assertEqual(list(self.params["configurations"]), [CORSE, FRANCE] + [c for c in CONFIGS if c != FRANCE] + [CORSE20], "les deux référentiels en tête de liste")
        self.assertEqual(self.params["configuration_defaut"], CORSE)
        self.assertEqual({k: v["configuration"] for k, v in self.params["referentiels"].items()}, {"corse": CORSE, "france": FRANCE})          # avant novembre 2026 (Opp3 = usage) : p20_50_80_usage_betti_france_p1p99
        for cle, cfg in self.params["configurations"].items():
            if cle in CORSES:
                continue                                    # repères corses : TestReperesCorses
            for c in crit:
                f = self.profils["profils"][c["cle"]]
                b = cfg["profils"][c["cle"]]
                if c["cle"] != "Cho1":
                    self.assertEqual(b, self.attendus(cle, c["cle"]), f"{cle} {c['cle']} : profils = quartiles (ou percentiles) de profils_france.json")
                self.assertLessEqual(b[0], b[1], f"{cle} {c['cle']}")
                self.assertLessEqual(b[1], b[2], f"{cle} {c['cle']}")
                # l'écart interquartile de référence est celui des quartiles, sauf Cho1 (Q1 = Q3 = 1 : écart des communes avec quartier prioritaire)
                attendu = IQR_CHO1 if c["cle"] == "Cho1" else self.opp3["variantes"][OPP3_DE[cle]]["france"]["iqr"] if (cle in OPP3 and c["cle"] == "Opp3") else f["q3"] - f["q1"]
                self.assertAlmostEqual(cfg["iqr"][c["cle"]], attendu, places=9, msg=f"{cle} {c['cle']}")
                self.assertGreater(cfg["iqr"][c["cle"]], 0)

    def test_profils_de_cho1(self):
        """Cho1 = exp(- part) : quartiles nationaux à 1 (version précédente), terciles des communes avec quartier prioritaire puis 1 (v2), pire valeur de France puis 1 (variante) ;
        écart de référence = écart interquartile des communes avec quartier prioritaire."""
        c = self.profils["cho1_v2"]
        self.assertGreater(c["communes_avec_qpv"], 700)
        self.assertLess(c["communes_avec_qpv"], c["communes_total"] / 10)
        self.assertLess(c["pire_valeur_france"], c["tercile_bas"])
        self.assertLess(c["tercile_bas"], c["tercile_haut"])
        self.assertLess(c["tercile_haut"], 1)
        self.assertGreater(c["pire_valeur_france"], 0)
        self.assertAlmostEqual(c["ecart_reference"], c["q3_avec_qpv"] - c["q1_avec_qpv"], places=12)
        self.assertTrue(0 < c["ecart_reference"] < 1)
        self.assertTrue(c["provenance"] and "quartier prioritaire" in c["provenance"] and c["methode_terciles"])
        cfgs = self.params["configurations"]
        self.assertEqual(cfgs["quartiles_bruts"]["profils"]["Cho1"], [1.0, 1.0, 1.0])
        for cle in ("v2",) + NOUVELLES + BETTI + OPP3:           # toutes les configurations de la version 3 gardent les profils de Cho1 de la v2
            self.assertEqual(cfgs[cle]["profils"]["Cho1"], [c["tercile_bas"], c["tercile_haut"], 1.0], cle)
        self.assertEqual(cfgs["cho1_haut_seul"]["profils"]["Cho1"], [c["pire_valeur_france"], c["pire_valeur_france"], 1.0])
        # les trois communes corses avec quartier prioritaire retrouvent la valeur de l'appli (même formule que la France)
        for nom, val in c["verification_corse"].items():
            self.assertTrue(0 < val < 1, nom)

    def test_ordre_separation_et_veto(self):
        """Conditions du guide (section 2.2.4) pour toutes les configurations à seuils par profil ; la version précédente les viole (c'est pourquoi elle est remplacée)."""
        crit = [c["cle"] for c in self.params["criteres"]]
        viols = {}
        for cle, cfg in self.params["configurations"].items():
            if cle in CORSES:
                continue                                    # repères corses : TestReperesCorses
            viols[cle] = []
            for k in crit:
                b, q, p = cfg["profils"][k], cfg["q"][k], cfg["p"][k]
                self.assertTrue(b[0] <= b[1] <= b[2], f"{cle} {k} : ordre")
                for h in range(2):
                    if b[h + 1] - p[h + 1] < b[h] + p[h] - TOL:
                        viols[cle].append(k)
                for h in range(3):
                    self.assertGreaterEqual(q[h], 0, f"{cle} {k}")
                    self.assertLessEqual(q[h], p[h] + TOL, f"{cle} {k} : q <= p")
                    self.assertGreater(cfg["v"][k], p[h], f"{cle} {k} : veto > p")
        for cle in ("v2", "cho1_haut_seul", "p20_50_80_hybride", "p10_50_90_hybride"):
            self.assertEqual(viols[cle], [], f"{cle} : condition de séparation")
        self.assertIn("Cho1", viols["quartiles_bruts"])
        self.assertIn("Opp3", viols["quartiles_bruts"])
        # configurations pures : la violation est seulement signalée (champ violations_separation du fichier), pas interdite
        for cle in ("cho1_seul", "p20_50_80", "p10_50_90") + BETTI + OPP3:
            self.assertEqual(sorted({v["cle"] for v in self.params["configurations"][cle]["violations_separation"]}), sorted(set(viols[cle])), cle)
        self.assertTrue(viols["p20_50_80"] and viols["p10_50_90"], "les percentiles seuls ne suffisent pas à séparer les profils avec des seuils constants")
        for cle in ("v2", "cho1_haut_seul", "p20_50_80_hybride", "p10_50_90_hybride"):
            self.assertEqual(self.params["configurations"][cle]["violations_separation"], [], cle)

    def test_seuils_selon_la_regle(self):
        """p = min(0,30 x iqr ; moitié du plus petit écart avec les profils voisins), q = p / 3, veto = 3 x iqr ; la version précédente garde q = 0,10 iqr et p = 0,30 iqr pour tous les profils."""
        crit = self.params["criteres"]
        for cle, cfg in self.params["configurations"].items():
            if cle in CORSES:
                continue                                    # repères corses : TestReperesCorses
            prof = profils_orientes(cfg, crit, [1] * len(crit))
            q, p, v = seuils_scalaires(cfg, crit, prof, Q_FRAC, P_FRAC, True)
            for j, c in enumerate(crit):
                k = c["cle"]
                for h in range(3):
                    self.assertAlmostEqual(cfg["p"][k][h], p[h][j], places=12, msg=f"{cle} p {k} b{h + 1}")
                    self.assertAlmostEqual(cfg["q"][k][h], q[h][j], places=12, msg=f"{cle} q {k} b{h + 1}")
                self.assertAlmostEqual(cfg["v"][k], v[j], places=9, msg=f"{cle} v {k}")
                if cfg["seuils_mode"] == "par_profil":
                    for h in range(3):
                        self.assertAlmostEqual(cfg["q"][k][h], cfg["p"][k][h] / 3, places=12, msg=f"{cle} q = p / 3 {k}")
                        self.assertLessEqual(cfg["p"][k][h], P_FRAC * cfg["iqr"][k] + TOL)
                elif cfg["seuils_mode"] == "hybride":
                    for h in range(3):                    # soit les seuils constants, soit les seuils réduits (q = p / 3, p au plus 0,30 iqr)
                        constants = abs(cfg["q"][k][h] - Q_FRAC * cfg["iqr"][k]) < 1e-12 and abs(cfg["p"][k][h] - P_FRAC * cfg["iqr"][k]) < 1e-12
                        reduits = abs(cfg["q"][k][h] - cfg["p"][k][h] / 3) < 1e-12 and cfg["p"][k][h] <= P_FRAC * cfg["iqr"][k] + TOL
                        self.assertTrue(constants or reduits, f"{cle} {k} b{h + 1}")
                else:
                    self.assertEqual(cfg["q"][k], [Q_FRAC * cfg["iqr"][k]] * 3)
                    self.assertEqual(cfg["p"][k], [P_FRAC * cfg["iqr"][k]] * 3)

    def test_classes_lambda_et_calibrage(self):
        p = self.params
        self.assertEqual(len(p["classes"]), 4)
        self.assertEqual(len({c["couleur"] for c in p["classes"]}), 4)
        self.assertGreater(self.calibrage["communes"], 34000)
        for cle, cfg in p["configurations"].items():
            self.assertEqual(cfg["seuils"], {"q_frac": Q_FRAC, "p_frac": P_FRAC, "v_frac": V_FRAC, "iqr_cho1": IQR_CHO1})
            if cle in CORSES:
                continue                                    # repères corses : calibrage sur la Corse, TestReperesCorses
            lam = cfg["lambda"]
            self.assertTrue(lam["min"] <= lam["defaut"] <= lam["max"], cle)
            # robustesse : lambda tiré autour du lambda par défaut (demi-largeur 0,10), sauf pour la version précédente (0,6 à 0,8)
            if cle == "quartiles_bruts":
                self.assertEqual(cfg["robustesse"]["lambda"], [0.6, 0.8])
            else:
                self.assertAlmostEqual(cfg["robustesse"]["lambda"][0], lam["defaut"] - 0.10, places=9)
                self.assertAlmostEqual(cfg["robustesse"]["lambda"][1], lam["defaut"] + 0.10, places=9)
            self.assertEqual((cfg["robustesse"]["tirages"], cfg["robustesse"]["graine"]), (400, 42))
            cal = cfg["calibrage_france"]
            self.assertEqual(cal["communes"], self.calibrage["communes"])
            for lignes in (cal["resultats"], cal["resultats_veto"]):
                self.assertEqual([r["lambda"] for r in lignes], [0.50, 0.55, 0.60, 0.65, 0.70, 0.75, 0.80, 0.85])
                for ligne in lignes:
                    for k in ("pessimiste", "optimiste"):
                        self.assertAlmostEqual(sum(ligne[k]), 100, delta=0.5, msg=f"{cle} {k} lambda={ligne['lambda']}")
                    # pessimiste <= optimiste : la classe pessimiste moyenne ne dépasse pas l'optimiste
                    moy = lambda r: sum(h * x for h, x in enumerate(r))
                    self.assertLessEqual(moy(ligne["pessimiste"]), moy(ligne["optimiste"]) + 0.5)          # parts arrondies à 0,1 % : marge d'arrondi
            # lambda par défaut : celui de la règle v3 pour les nouvelles configurations (ou une valeur provisoire signalée si aucun lambda ne la satisfait), inchangé pour les anciennes
            # plus lambda est grand, plus la classe la plus basse grossit (sans veto)
            bas = [r["pessimiste"][0] for r in cal["resultats"]]
            self.assertEqual(bas, sorted(bas), cle)

    def test_lambda_par_defaut_selon_la_regle(self):
        """Anciennes configurations : lambda par défaut inchangé (0,70, 0,55, 0,55), règle d'origine (aucune classe sous 5 % et moins de 5 % d'incomparables) conservée dans le calibrage.
        Nouvelles : règle v3, le lambda le plus élevé pour lequel aucune classe pessimiste n'est sous 5 % (sans veto) ; si aucun ne la satisfait, lambda provisoire = celui qui maximise la plus petite classe."""
        attendu_anciennes = {"quartiles_bruts": 0.70, "v2": 0.50, "cho1_haut_seul": 0.50}          # cho1_haut_seul : provisoire depuis le Cho2 corrigé ; v2 : provisoire (0,55 -> 0,50) depuis Opp3 = (v + g + h) / 3
        for cle, cfg in self.params["configurations"].items():
            if cle in CORSES:
                continue                                    # repères corses : TestReperesCorses
            lignes = cfg["calibrage_france"]["resultats"]
            n = cfg["calibrage_france"]["communes"]
            v3 = [l["lambda"] for l in lignes if min(l["effectifs_pessimiste"]) / n >= 0.05]
            if cle in BETTI or cle in OPP3:
                continue                                    # règle v4 : test_regle_v4
            self.assertEqual(self.calibrage["regle_v3"]["lambda"][cle], max(v3) if v3 else None, cle)
            if cle in ANCIENNES:
                self.assertEqual(cfg["lambda"]["defaut"], attendu_anciennes[cle], cle)
                ok = [l["lambda"] for l in lignes if min(l["effectifs_pessimiste"]) / n >= 0.05 and l["n_incomparables"] / n < 0.05]
                self.assertEqual(self.calibrage["configurations"][cle]["lambda_regle"], max(ok) if ok else None, cle)
            elif v3:
                self.assertEqual(cfg["lambda"]["defaut"], max(v3), cle)
                self.assertFalse(self.calibrage["configurations"][cle]["lambda_provisoire"], cle)
            else:
                meilleur = max(lignes, key=lambda l: (min(l["effectifs_pessimiste"]) / n, l["lambda"]))["lambda"]
                self.assertEqual(cfg["lambda"]["defaut"], meilleur, cle)
                self.assertTrue(self.calibrage["configurations"][cle]["lambda_provisoire"], cle)

    def test_regle_v4(self):
        """Règle v4 pour les 20 configurations : lambda le plus élevé de la grille tel que, sans veto, aucune classe pessimiste nationale ne soit sous 5 % et qu'au plus 20, 25 ou 30 % des communes soient
        incomparables. C'est le lambda par défaut des six configurations « betti » (plafond de 25 %) ; les huit autres gardent le leur."""
        r4 = self.calibrage["regle_v4"]
        self.assertEqual(r4["plafonds"], [0.20, 0.25, 0.30])
        self.assertEqual(list(r4["lambda"]), list(CONFIGS))
        for cle, cfg in self.params["configurations"].items():
            if cle in CORSES:
                continue                                    # repères corses : TestReperesCorses
            lignes, n = cfg["calibrage_france"]["resultats"], cfg["calibrage_france"]["communes"]
            self.assertEqual([l["lambda"] for l in lignes], LAMBDAS)
            for nom, plafond in PLAFONDS.items():
                ok = [l["lambda"] for l in lignes if min(l["effectifs_pessimiste"]) / n >= 0.05 and l["n_incomparables"] <= plafond * n]
                self.assertEqual(r4["lambda"][cle][nom], max(ok) if ok else None, f"{cle} plafond {nom} %")
            # un plafond plus large ne peut pas donner un lambda plus bas
            v = [r4["lambda"][cle][k] for k in ("20", "25", "30")]
            self.assertEqual(v, sorted(v, key=lambda x: -1 if x is None else x), cle)
            if cle in BETTI or cle in OPP3:                # aucun lambda ne satisfait la règle pour certaines configurations (dont le défaut depuis Opp3 = (v + g + h) / 3) : provisoire, signalé                                # aucun lambda de la grille ne satisfait la règle pour deux configurations « arrêt » : lambda provisoire, signalé
                self.assertEqual(self.calibrage["configurations"][cle]["lambda_provisoire"], r4["lambda"][cle]["25"] is None, cle)
                if r4["lambda"][cle]["25"] is not None:
                    self.assertEqual(cfg["lambda"]["defaut"], r4["lambda"][cle]["25"], cle)
                else:
                    meilleur = max([l for l in lignes if l["n_incomparables"] <= 0.25 * n], key=lambda l: (min(l["effectifs_pessimiste"]), l["lambda"]))["lambda"]
                    self.assertEqual(cfg["lambda"]["defaut"], meilleur, cle)

    def test_poids_de_betti(self):
        """Trois calculs de Betti (Corse, France, France entre les percentiles 1 et 99) : les ingrédients enregistrés redonnent les poids (formule de calculerPkBetti) ; betti_corse est recalculé ici
        à la main depuis les données de l'appli ; dans chaque dimension le poids est partagé à égalité entre ses indicateurs ; les configurations « betti » portent ces poids."""
        pb = charger_json(STAGE / "Données" / "electre_tri" / "poids_betti.json")
        for nom in POIDS_BETTI:
            b = pb[nom]
            ro = b["correlations"]
            for i in range(3):
                self.assertAlmostEqual(ro[i][i], 1, places=12)
                self.assertAlmostEqual(b["cv"][i], b["ecart_type"][i] / b["moyenne"][i], places=12, msg=nom)
                self.assertAlmostEqual(b["p2"][i], 1 / (sum(abs(x) for x in ro[i]) / 3), places=12, msg=nom)
            brut = [b["cv"][i] * b["p2"][i] for i in range(3)]
            for i in range(3):
                self.assertAlmostEqual(b["pk"][i], brut[i] / sum(brut), places=12, msg=nom)
            self.assertAlmostEqual(sum(b["pk"]), 1, places=12)
            for i, (d, ks) in enumerate(DIMENSIONS.items()):
                for k in ks:
                    self.assertAlmostEqual(b["poids_indicateurs"][k], b["pk"][i] / len(ks), places=12, msg=f"{nom} {k}")
        self.assertEqual(pb["betti_corse"]["communes"], 360)
        self.assertGreater(pb["betti_france"]["communes"], 34000)
        # betti_corse recalculé depuis data_scores_0_10.json (360 communes, min-max sur la Corse, scores de dimension, écart-type de la population)
        data = charger_json(WEB / "data_scores_0_10.json")
        if "Zone" in next(iter(data.values())):
            data = {v["Zone"]: v for v in data.values()}
        noms = sorted(data)
        norm = {}
        for k in INDICATEURS:
            col = [float(data[c][k]) for c in noms]
            lo, hi = min(col), max(col)
            norm[k] = [(x - lo) / (hi - lo) for x in col]
        S = [[sum(norm[k][i] for k in ks) / len(ks) for i in range(360)] for ks in DIMENSIONS.values()]
        moy = [sum(x) / 360 for x in S]
        sd = [math.sqrt(sum((v - m) ** 2 for v in x) / 360) for x, m in zip(S, moy)]

        def pearson(a, b):
            ma, mb = sum(a) / 360, sum(b) / 360
            return sum((x - ma) * (y - mb) for x, y in zip(a, b)) / math.sqrt(sum((x - ma) ** 2 for x in a) * sum((y - mb) ** 2 for y in b))
        brut = [sd[i] / moy[i] / (sum(abs(pearson(S[i], S[j])) for j in range(3)) / 3) for i in range(3)]
        for a, b in zip([x / sum(brut) for x in brut], pb["betti_corse"]["pk"]):
            self.assertAlmostEqual(a, b, places=10)
        for cle in BETTI:
            cfg = self.params["configurations"][cle]
            self.assertEqual(cfg["poids"], pb[cfg["poids_nom"]]["poids_indicateurs"], cle)
            self.assertAlmostEqual(sum(cfg["poids"].values()), 1, places=12)
            self.assertEqual(cfg["base"], BASE[cle])
        for cle in PRECEDENTES + OPP3[:1] + OPP3[3:4] + OPP3[6:7] + OPP3[9:10]:
            self.assertNotIn("poids", self.params["configurations"][cle], f"{cle} : poids égaux")
        for cle in PRECEDENTES:
            self.assertNotIn("poids", self.params["configurations"][cle], f"{cle} : poids égaux, inchangée")

    def test_configurations_betti_memes_profils_et_seuils_que_leur_base(self):
        """Seuls les poids (et le lambda) distinguent une configuration « betti » de sa base (cho1_seul ou p20_50_80)."""
        cfgs = self.params["configurations"]
        for cle in BETTI:
            for champ in ("profils", "iqr", "q", "p", "v", "seuils_mode", "cho1", "noms_profils", "violations_separation"):
                self.assertEqual(cfgs[cle][champ], cfgs[BASE[cle]][champ], f"{cle} {champ}")
        # configurations « Opp3 » : mêmes profils, seuils et poids de dimension que p20_50_80 pour tous les indicateurs sauf Opp3 ; trois jeux de poids pour chaque variante d'Opp3
        for cle in OPP3:
            for champ in ("seuils_mode", "cho1", "noms_profils"):
                self.assertEqual(cfgs[cle][champ], cfgs["p20_50_80"][champ], f"{cle} {champ}")
            for champ in ("profils", "iqr", "q", "p", "v"):
                for k in INDICATEURS:
                    if k != "Opp3":
                        self.assertEqual(cfgs[cle][champ][k], cfgs["p20_50_80"][champ][k], f"{cle} {champ} {k}")
            self.assertEqual(cfgs[cle]["lambda"]["min"], cfgs["p20_50_80"]["lambda"]["min"])
        for v in VARIANTES_OPP3:
            trio = [c for c in OPP3 if OPP3_DE[c] == v]
            for champ in ("profils", "iqr", "q", "p", "v", "violations_separation"):
                self.assertEqual(cfgs[trio[0]][champ], cfgs[trio[1]][champ], f"{v} {champ} : mêmes profils pour les trois jeux de poids")
                self.assertEqual(cfgs[trio[0]][champ], cfgs[trio[2]][champ], f"{v} {champ}")

    def test_configuration_par_defaut_du_rapport(self):
        """Référentiel France (défaut de l'onglet jusqu'au 2026-11-20, option « par rapport à la France » depuis) : percentiles 20-50-80, Cho1 en terciles puis 1, Opp3 de l'appli ((v + g + h) / 3),
        poids de Betti France P1-P99, q et p constants, pas de veto par défaut, règle v4 (lambda provisoire : aucun lambda de la grille ne la satisfait), 400 tirages."""
        p = self.params
        cle = p["referentiels"]["france"]["configuration"]
        cfg = p["configurations"][cle]
        self.assertEqual(cle, FRANCE)
        self.assertEqual(cfg["referentiel"], "france")
        self.assertNotIn("opp3", cfg, "Opp3 de l'appli, sans décalage")
        pc, cho1 = self.profils["percentiles"], self.profils["cho1_v2"]
        for k in INDICATEURS:
            if k == "Cho1":
                attendu = [cho1["tercile_bas"], cho1["tercile_haut"], 1.0]
            else:
                attendu = [pc["p20"][k], self.profils["profils"][k]["mediane"], pc["p80"][k]]
            self.assertEqual(cfg["profils"][k], attendu, k)
        self.assertEqual((cfg["seuils"]["q_frac"], cfg["seuils"]["p_frac"], cfg["seuils"]["v_frac"]), (0.10, 0.30, 3.0))
        pk = charger_json(STAGE / "Données" / "electre_tri" / "poids_betti.json")["betti_france_p1p99"]["pk"]
        for k in INDICATEURS:
            d = next(i for i, (_, ks) in enumerate(DIMENSIONS.items()) if k in ks)
            self.assertAlmostEqual(cfg["poids"][k], pk[d] / len(list(DIMENSIONS.values())[d]), places=12, msg=k)
        self.assertEqual([round(100 * x, 1) for x in pk], [44.6, 22.6, 32.8])         # 40,6 / 25,1 / 34,2 avec l'Opp3 « usage » (ancien défaut)
        lignes = cfg["calibrage_france"]["resultats"]
        n = cfg["calibrage_france"]["communes"]
        self.assertEqual(n, 34689)
        admis = [l["lambda"] for l in lignes if min(l["effectifs_pessimiste"]) / n >= 0.05 and l["n_incomparables"] <= 0.25 * n]
        self.assertEqual(admis, [], "à 0,65 la classe du bas a 4,8 % des communes ; à 0,70, 44,9 % d'incomparables")
        self.assertTrue(cfg["lambda_provisoire"])
        self.assertEqual(cfg["lambda"]["defaut"], 0.65)
        self.assertEqual((cfg["robustesse"]["tirages"], cfg["robustesse"]["graine"]), (400, 42))
        self.assertEqual(sum(1 for c in p["configurations"].values() if c is not cfg), 27, "les 27 autres configurations (dont les deux jeux de repères corses) restent sélectionnables")

    def test_percentiles(self):
        """Percentiles 10, 20, 80 et 90 : ordonnés autour des quartiles, avec méthode et provenance ; depuis le Cho2 corrigé, aucun indicateur n'est plafonné à ses percentiles 80 et 90 pour Cho2."""
        pc = self.profils["percentiles"]
        self.assertTrue(pc["methode"] and pc["provenance"])
        for k in INDICATEURS:
            if k == "Cho1":
                continue
            f = self.profils["profils"][k]
            self.assertLessEqual(pc["p10"][k], pc["p20"][k], k)
            self.assertLessEqual(pc["p20"][k], f["q1"] + TOL, k)
            self.assertLessEqual(f["q1"], f["mediane"], k)
            self.assertLessEqual(f["q3"] - TOL, pc["p80"][k], k)
            self.assertLessEqual(pc["p80"][k], pc["p90"][k], k)
        self.assertLess(self.profils["profils"]["Cho2"]["q3"], pc["p80"]["Cho2"])
        self.assertLess(pc["p80"]["Cho2"], pc["p90"]["Cho2"])
        self.assertLess(pc["p90"]["Cho2"], 100)
        self.assertNotIn("Cho2", [x["cle"] for x in pc["plafonds"]])


class ClassesElectreTri(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.params = charger_json(WEB / "electre_tri_parametres.json")
        cls.ref = charger_json(FIXTURES / "electre_tri_reference.json")
        data = charger_json(WEB / "data_scores_0_10.json")
        if "Zone" in next(iter(data.values())):
            data = {v["Zone"]: v for v in data.values()}
        cls.valeurs = [[float(data[c][k]) for k in INDICATEURS] for c in cls.ref["communes"]]

    def valeurs_de(self, cfg):
        """Valeurs des 360 communes vues par une configuration : celles de l'appli, avec l'Opp3 de la variante (décalage opp3.delta) pour les configurations « Opp3 »."""
        delta = (cfg.get("opp3") or {}).get("delta", {})
        j = INDICATEURS.index("Opp3")
        return [[x + delta.get(c, 0.0) if k == j else x for k, x in enumerate(v)] for c, v in zip(self.ref["communes"], self.valeurs)]

    def test_implementation_independante_en_boucles_simples(self):
        crit = self.params["criteres"]
        self.assertGreaterEqual(len(self.ref["grille"]), 319, "les 103 jeux des versions précédentes (17 d'origine, 24 de la v2, 62 de la v3), ceux des six configurations « betti » et ceux des six configurations « Opp3 »")
        self.assertEqual(sum(1 for g in self.ref["grille"].values() if g.get("config") not in BETTI + OPP3 + CORSES), 107, "les jeux des versions précédentes (cho1_haut_seul et v2 ont leur lambda provisoire en plus)")
        self.assertEqual(sum(1 for g in self.ref["grille"].values() if g.get("config") in BETTI), 72, "les 72 jeux des six configurations « betti » sont conservés")
        for cle, g in self.ref["grille"].items():
            cfg = self.params["configurations"][g.get("config", "quartiles_bruts")]
            ps, os_ = [], []
            for v in self.valeurs_de(cfg):
                p, o = electre_tri_scalaire(v, crit, cfg, g["lambda"], g["veto"] is not None, g["opp2_inverse"], g.get("q_frac", Q_FRAC), g.get("p_frac", P_FRAC))
                ps.append(p)
                os_.append(o)
            ecarts = [self.ref["communes"][i] for i in range(360) if ps[i] != g["pessimiste"][i] or os_[i] != g["optimiste"][i]]
            self.assertEqual(ecarts, [], f"{cle} : {len(ecarts)} communes différentes ({ecarts[:3]})")

    def test_les_jeux_de_la_version_precedente_sont_conserves(self):
        """La référence de la version précédente (17 jeux, clés inchangées) est toujours là, sous la configuration quartiles_bruts."""
        anciens = [k for k, g in self.ref["grille"].items() if "config" not in g]
        self.assertEqual(len(anciens), 17)
        self.assertIn("lambda=0.70;veto=aucun;opp2=normal", anciens)
        self.assertIn("lambda=0.70;veto=aucun;opp2=normal;q=0.05;p=0.15", anciens)
        for cle in ANCIENNES[:1] + ANCIENNES[2:] + NOUVELLES + BETTI + OPP3:
            self.assertTrue(any(g.get("config") == cle for g in self.ref["grille"].values()), cle)
        self.assertEqual(len([k for k, g in self.ref["grille"].items() if g.get("config") in ("v2", "cho1_haut_seul")]), 28, "les jeux de la v2 (cho1_haut_seul et v2 ont leur lambda provisoire en plus)")

    def test_proprietes_de_la_methode(self):
        for cle, g in self.ref["grille"].items():
            for p, o in zip(g["pessimiste"], g["optimiste"]):
                self.assertLessEqual(p, o, cle)
        for config in CONFIGS:
            def jeux(**filtre):
                return {g["lambda"]: g for k, g in self.ref["grille"].items()
                        if g.get("config", "quartiles_bruts") == config and "q_frac" not in g and all(g[a] == b for a, b in filtre.items())}
            sans = jeux(veto=None, opp2_inverse=False)
            lams = sorted(sans)
            self.assertGreaterEqual(len(lams), 4, config)
            # la classe pessimiste ne baisse pas quand lambda baisse (sans veto)
            for bas, haut in zip(lams, lams[1:]):
                for a, b in zip(sans[bas]["pessimiste"], sans[haut]["pessimiste"]):
                    self.assertGreaterEqual(a, b, f"{config} : lambda {bas} -> {haut}")
            # le veto ne relève jamais une classe pessimiste
            avec = jeux(veto=V_FRAC, opp2_inverse=False)
            for lam in avec:
                for a, b in zip(sans[lam]["pessimiste"], avec[lam]["pessimiste"]):
                    self.assertGreaterEqual(a, b, f"{config} : veto, lambda {lam}")

    def test_resultats_attendus_au_lambda_par_defaut(self):
        # version précédente : résultat de la référence numpy (py-mcda, prototype validé le 2026-10-21), recalculé le 2026-10-29 avec le nouvel Opp2
        g = self.ref["grille"]["lambda=0.70;veto=aucun;opp2=normal"]
        effectifs = [g["pessimiste"].count(h) for h in range(4)]
        self.assertEqual(sum(effectifs), 360)
        self.assertEqual(effectifs, [184, 152, 21, 3])             # [222, 108, 27, 3] et 144 contrastées avant Opp3 = (v + g + h) / 3 (2026-11-14)
        self.assertEqual(sum(1 for p, o in zip(g["pessimiste"], g["optimiste"]) if p != o), 128)
        # v2 et sa variante, à leur lambda par défaut
        for cle, (pru, fav, contr) in {"v2": ([31, 149, 115, 65], [31, 149, 115, 65], 0), "cho1_haut_seul": ([31, 148, 116, 65], [31, 148, 116, 65], 0)}.items():
            lam = self.params["configurations"][cle]["lambda"]["defaut"]
            g = self.ref["grille"][f"config={cle};lambda={lam:.2f};veto=aucun;opp2=normal"]
            self.assertEqual([g["pessimiste"].count(h) for h in range(4)], pru, cle)
            self.assertEqual([g["optimiste"].count(h) for h in range(4)], fav, cle)
            self.assertEqual(sum(1 for p, o in zip(g["pessimiste"], g["optimiste"]) if p != o), contr, cle)
        # toutes les autres configurations, à leur lambda par défaut : (prudente, favorable, contrastées) ; recalculés le 2026-11-14 avec Opp3 = (v + g + h) / 3 (article EPS) et Cho1 = exp(- part)
        # (profils d'Opp3, poids de Betti et lambda recalculés ; les variantes d'Opp3 ne remplacent plus que le terme g)
        attendu = {
            "cho1_seul": ([210, 130, 18, 2], [7, 64, 273, 16], 319), "p20_50_80": ([133, 202, 24, 1], [5, 92, 255, 8], 276), "p10_50_90": ([14, 289, 56, 1], [3, 150, 206, 1], 154),
            "p20_50_80_hybride": ([84, 227, 48, 1], [19, 102, 237, 2], 213), "p10_50_90_hybride": ([14, 292, 54, 0], [3, 122, 235, 0], 184),
            "cho1_seul_betti_corse": ([156, 170, 29, 5], [55, 184, 116, 5], 157), "cho1_seul_betti_france": ([141, 176, 38, 5], [51, 178, 125, 6], 157),
            "cho1_seul_betti_france_p1p99": ([143, 181, 31, 5], [48, 180, 126, 6], 162), "p20_50_80_betti_corse": ([110, 216, 33, 1], [35, 204, 120, 1], 138),
            "p20_50_80_betti_france": ([90, 227, 42, 1], [35, 194, 130, 1], 129), "p20_50_80_betti_france_p1p99": ([100, 224, 34, 2], [33, 195, 130, 2], 141),
            "p20_50_80_usage": ([109, 199, 50, 2], [20, 139, 197, 4], 191), "p20_50_80_usage_betti_corse": ([155, 164, 39, 2], [38, 194, 125, 3], 165),
            "p20_50_80_usage_betti_france_p1p99": ([140, 180, 37, 3], [29, 183, 144, 4], 177), "p20_50_80_arret": ([72, 231, 55, 2], [18, 137, 202, 3], 177),
            "p20_50_80_arret_betti_corse": ([109, 217, 31, 3], [33, 206, 118, 3], 139), "p20_50_80_arret_betti_france_p1p99": ([99, 224, 34, 3], [32, 196, 129, 3], 141),
            "p20_50_80_offre": ([74, 232, 52, 2], [18, 122, 217, 3], 191), "p20_50_80_offre_betti_corse": ([111, 219, 28, 2], [35, 190, 133, 2], 153),
            "p20_50_80_offre_betti_france_p1p99": ([100, 227, 31, 2], [32, 182, 144, 2], 156), "p20_50_80_offre_1km": ([74, 233, 51, 2], [18, 123, 216, 3], 190),
            "p20_50_80_offre_1km_betti_corse": ([110, 220, 28, 2], [34, 194, 130, 2], 151), "p20_50_80_offre_1km_betti_france_p1p99": ([100, 226, 32, 2], [31, 185, 142, 2], 153)}
        for cle, (pru, fav, contr) in attendu.items():
            lam = self.params["configurations"][cle]["lambda"]["defaut"]
            g = self.ref["grille"][f"config={cle};lambda={lam:.2f};veto=aucun;opp2=normal"]
            self.assertEqual([g["pessimiste"].count(h) for h in range(4)], pru, cle)
            self.assertEqual([g["optimiste"].count(h) for h in range(4)], fav, cle)
            self.assertEqual(sum(1 for p, o in zip(g["pessimiste"], g["optimiste"]) if p != o), contr, cle)

    def test_cho1_ne_bloque_plus_a_lui_seul(self):
        """Avec les quartiles nuls, une commune avec quartier prioritaire ne passe aucun profil sur Cho1 (veto caché) ; avec les terciles (v2), Ajaccio peut sortir de la classe la plus basse."""
        i = self.ref["communes"].index("Ajaccio")
        ancien = self.ref["grille"]["lambda=0.70;veto=aucun;opp2=normal"]
        self.assertEqual(ancien["pessimiste"][i], 0)
        lam = self.params["configurations"]["v2"]["lambda"]["defaut"]
        nouveau = self.ref["grille"][f"config=v2;lambda={lam:.2f};veto=aucun;opp2=normal"]
        self.assertGreaterEqual(nouveau["pessimiste"][i], 1)

    @exige_libs("numpy")
    def test_la_reference_est_reproductible(self):
        """Rejouer construire_electre_tri.py (sans rien écrire) redonne exactement la référence enregistrée."""
        import numpy as np
        sys.path.insert(0, str(PYDIR))
        try:
            import construire_electre_tri as c
        finally:
            sys.path.pop(0)
        pj = charger_json(STAGE / "Données" / "electre_tri" / "profils_france.json")
        profils = pj["profils"]
        g = np.array(self.valeurs)
        for cle, ref in self.ref["grille"].items():
            config = ref.get("config", "quartiles_bruts")
            kw = {"v_frac": ref["veto"], "inverser": ("Opp2",) if ref["opp2_inverse"] else (), **(c.options_configuration(config, pj) if config == "quartiles_bruts" else c.options_complet(config, pj))}
            if "q_frac" in ref:
                kw.update(q_frac=ref["q_frac"], p_frac=ref["p_frac"])
            ps, op = c.classer(c.valeurs_config(g, self.ref["communes"], config) if config != "quartiles_bruts" else g, profils, ref["lambda"], **kw)
            self.assertEqual(ps.tolist(), ref["pessimiste"], cle)
            self.assertEqual(op.tolist(), ref["optimiste"], cle)
        stab, modale = c.stabilite(g, profils, **c.options_configuration("quartiles_bruts", pj))
        self.assertAlmostEqual(float(np.median(stab)), self.ref["stabilite"]["mediane"], places=12)
        for cle, s in self.ref["stabilite_configurations"].items():
            st, md = c.stabilite(c.valeurs_config(g, self.ref["communes"], cle), profils, config=self.params["configurations"][cle]["robustesse"], **(c.options_configuration(cle, pj) if cle == "quartiles_bruts" else c.options_complet(cle, pj)))
            self.assertAlmostEqual(float(np.median(st)), s["mediane"], places=12, msg=cle)
            self.assertEqual(md.tolist(), s["classe_modale"], cle)


class VariantesOpp3(unittest.TestCase):
    """Variantes d'Opp3 (opp3_variantes.json) : Opp3 de l'appli = (v + g + h) / 3 ; chaque variante remplace g : usage = (v + tc + h) / 3, arrêt = (v + arrêt + h) / 3. L'indice de l'appli n'est pas touché."""

    @classmethod
    def setUpClass(cls):
        cls.o = charger_json(STAGE / "Données" / "electre_tri" / "opp3_variantes.json")
        cls.params = charger_json(WEB / "electre_tri_parametres.json")
        cls.sc = charger_json(WEB / "sous_composantes.json")
        data = charger_json(WEB / "data_scores_0_10.json")
        cls.data = {v["Zone"]: v for v in data.values()} if "Zone" in next(iter(data.values())) else data

    def test_v_est_disponible_separement_et_opp3_actuel_se_recompose(self):
        self.assertGreater(self.o["verification_v"]["communes"], 34000)
        self.assertLess(self.o["verification_v"]["ecart_max_ancien_opp3_moins_v_tc_bus"], 1e-9)
        self.assertEqual(self.o["communes_avec_bonus_bus"], sorted(n for n, v in self.sc.items() if v["Opp3"]["bus"] > 0))
        self.assertEqual(len(self.o["communes_avec_bonus_bus"]), 4)
        self.assertEqual(len(self.o["corse"]), 360)
        for nom, c in self.o["corse"].items():
            s = self.sc[nom]["Opp3"]
            h = 1 if c["bus"] else 0
            self.assertAlmostEqual(c["V"], s["voiture"], places=9, msg=nom)
            self.assertEqual((c["g"], c["bus"]), (s["g"] == 1, s["bus"] == 1), nom)
            self.assertAlmostEqual(c["opp3_actuel"], float(self.data[nom]["Opp3"]), places=12, msg=nom)
            self.assertAlmostEqual(c["opp3_actuel"], (c["V"] / 100 + c["g"] + h) / 3, places=12, msg=nom)
            self.assertAlmostEqual(c["opp3_usage"], (c["V"] / 100 + c["tc"] + h) / 3, places=12, msg=nom)
            self.assertAlmostEqual(c["opp3_arret"], (c["V"] / 100 + c["arret"] + h) / 3, places=12, msg=nom)
            self.assertAlmostEqual(c["opp3_arret_export"], (c["V"] / 100 + c["arret_export"] + h) / 3, places=12, msg=nom)
            self.assertTrue((not c["arret_export"]) or c["arret"], f"{nom} : la variante complétée contient celle de l'export seul")
            self.assertTrue((not c["g"]) or c["arret"], f"{nom} : un arrêt de car ou une gare est un arrêt")

    def test_decalages_appliques_aux_valeurs_de_l_appli(self):
        """delta = Opp3 de la variante moins Opp3 de l'appli = (terme de la variante - g) / 3 : -1/3, 0 ou 1/3 pour les drapeaux (usage, arrêt)."""
        for v in ("usage", "arret", "arret_export", "offre", "offre_1km", "pop_desservie", "nb_arrets"):
            delta = self.o["variantes"][v]["delta"]
            for nom, c in self.o["corse"].items():
                self.assertAlmostEqual(delta.get(nom, 0.0), c[f"opp3_{v}"] - c["opp3_actuel"], places=9, msg=f"{v} {nom}")
        for v, cle in (("usage", "tc"), ("arret", "arret")):
            delta = self.o["variantes"][v]["delta"]
            for nom, c in self.o["corse"].items():
                self.assertAlmostEqual(delta.get(nom, 0.0), (int(c[cle]) - int(c["g"])) / 3, places=12, msg=f"{v} {nom}")
        for cle in OPP3:
            self.assertEqual(self.params["configurations"][cle]["opp3"]["delta"], self.o["variantes"][OPP3_DE[cle]]["delta"], cle)
        for cle in PRECEDENTES + BETTI:
            self.assertNotIn("opp3", self.params["configurations"][cle], f"{cle} : Opp3 de l'appli, inchangée")

    @exige_libs("numpy")
    def test_statistiques_et_profils_recalcules(self):
        import numpy as np
        for v in ("usage", "arret", "arret_export", "offre", "offre_1km", "pop_desservie", "nb_arrets"):
            x = np.array([c[f"opp3_{v}"] for c in self.o["corse"].values()])
            st = self.o["variantes"][v]["corse"]
            for k, q in (("q1", 25), ("mediane", 50), ("q3", 75), ("p10", 10), ("p20", 20), ("p80", 80), ("p90", 90)):
                self.assertAlmostEqual(st[k], float(np.percentile(x, q)), places=9, msg=f"{v} Corse {k}")
            self.assertAlmostEqual(st["iqr"], st["q3"] - st["q1"], places=12)
            f = self.o["variantes"][v]["france"]
            self.assertAlmostEqual(f["iqr"], f["q3"] - f["q1"], places=12)
            self.assertLessEqual(f["p10"], f["p20"])
            self.assertLessEqual(f["p20"], f["mediane"])
            self.assertLessEqual(f["mediane"], f["p80"])
            self.assertGreater(f["n"], 34000)
        # usage : quatre communes de moins avec le bonus bus ; la distribution nationale ne bouge presque pas
        a, u = self.o["variantes"]["actuel"]["france"], self.o["variantes"]["usage"]["france"]
        for k in ("q1", "mediane", "q3", "p20", "p80"):
            self.assertLess(abs(a[k] - u[k]), 1.0, k)
        # arrêt : moins de communes avec le drapeau que l'usage en France, et Corse complétée >= Corse export seul
        self.assertLess(self.o["variantes"]["arret"]["part_drapeau"]["france"], self.o["variantes"]["usage"]["part_drapeau"]["france"])
        self.assertGreaterEqual(self.o["variantes"]["arret"]["part_drapeau"]["corse"], self.o["variantes"]["arret_export"]["part_drapeau"]["corse"])
        self.assertEqual(self.o["bilan_arrets"]["corse"]["export_filtre"], sum(1 for c in self.o["corse"].values() if c["arret_export"]))
        self.assertEqual(self.o["bilan_arrets"]["corse"]["complete"], sum(1 for c in self.o["corse"].values() if c["arret"]))

    def test_les_configurations_prennent_les_profils_de_la_variante(self):
        for cle in OPP3:
            cfg = self.params["configurations"][cle]
            st = self.o["variantes"][OPP3_DE[cle]]["france"]
            self.assertEqual(cfg["profils"]["Opp3"], [st["p20"], st["mediane"], st["p80"]], cle)
            self.assertAlmostEqual(cfg["iqr"]["Opp3"], st["iqr"], places=12)
            self.assertAlmostEqual(cfg["q"]["Opp3"][0], Q_FRAC * st["iqr"], places=12)
            self.assertAlmostEqual(cfg["p"]["Opp3"][0], P_FRAC * st["iqr"], places=12)
            self.assertIn(OPP3_LIBELLE[OPP3_DE[cle]], cfg["libelle"], cle)

    @exige_libs("numpy")
    def test_betti_recalcule_a_la_main_avec_l_opp3_de_la_variante(self):
        """Poids de Betti de la Corse recalculés ici, depuis les valeurs de l'appli et le décalage de la variante (min-max sur la Corse, écart-type de la population) ; ceux de la France entre les
        percentiles 1 et 99 : formule vérifiée sur les ingrédients enregistrés. Les configurations portent ces poids (dans chaque dimension, partagés à égalité)."""
        import numpy as np
        noms = sorted(self.data)
        for v in VARIANTES_OPP3:
            delta = self.o["variantes"][v]["delta"]
            N = {}
            for k in INDICATEURS:
                col = np.array([float(self.data[c][k]) + (delta.get(c, 0.0) if k == "Opp3" else 0.0) for c in noms])
                N[k] = (col - col.min()) / (col.max() - col.min())
            S = np.array([np.mean([N[k] for k in ks], axis=0) for ks in DIMENSIONS.values()])
            cv = S.std(axis=1) / S.mean(axis=1)
            brut = cv / np.abs(np.corrcoef(S)).mean(axis=1)
            pk = brut / brut.sum()
            self.assertTrue(np.allclose(pk, self.o["variantes"][v]["poids"]["betti_corse"]["pk"], atol=1e-10), v)
            b = self.o["variantes"][v]["poids"]["betti_france_p1p99"]
            ro = np.array(b["correlations"])
            br = np.array(b["cv"]) / np.abs(ro).mean(axis=1)
            self.assertTrue(np.allclose(br / br.sum(), b["pk"], atol=1e-12), v)
            self.assertEqual(b["communes"], self.o["variantes"]["actuel"]["france"]["n"] - 51, "34 689 communes du calibrage (34 740 moins 51 sans les dix indicateurs)")
        for cle in OPP3:
            cfg = self.params["configurations"][cle]
            if "poids" not in cfg:
                continue
            pi = self.o["variantes"][OPP3_DE[cle]]["poids"][cfg["poids_nom"]]["poids_indicateurs"]
            self.assertEqual(cfg["poids"], pi, cle)
            self.assertAlmostEqual(sum(pi.values()), 1, places=12)
            for i, (d, ks) in enumerate(DIMENSIONS.items()):
                for k in ks:
                    self.assertAlmostEqual(pi[k], self.o["variantes"][OPP3_DE[cle]]["poids"][cfg["poids_nom"]]["pk"][i] / len(ks), places=12, msg=f"{cle} {k}")


if __name__ == "__main__":
    unittest.main()


class TestReperesCorses(unittest.TestCase):
    """Référentiel corse (défaut depuis le 2026-11-20) et sa variante 20-50-80 : profils = percentiles des 360 communes corses, Cho1 = 1, 1, 1, poids de Betti de l'indice (Corse),
    q et p = 0,10 et 0,30 écart interquartile corse (Cho1 : écart national des communes à quartier prioritaire), lambda = règle v4 sur les 360 communes corses."""
    PCT_CORSE = {CORSE: (30, 70), CORSE20: (20, 80)}

    @classmethod
    def setUpClass(cls):
        global np
        import numpy as np
        cls.params = charger_json(WEB / "electre_tri_parametres.json")
        data = charger_json(WEB / "data_scores_0_10.json")
        cls.g = np.array([[float(data[c][k]) for k in INDICATEURS] for c in sorted(data)])
        cls.ref = charger_json(FIXTURES / "electre_tri_reference.json")

    def test_defaut_et_libelles_corses(self):
        self.assertEqual(self.params["configuration_defaut"], CORSE)
        for cle, (bas, haut) in self.PCT_CORSE.items():
            cfg = self.params["configurations"][cle]
            self.assertEqual(cfg["reference"], "corse")
            self.assertEqual([c["libelle"] for c in cfg["classes"]], ["Parmi les moins bien placées de Corse", "Sous le niveau médian corse", "Au-dessus du niveau médian corse", "Parmi les mieux placées de Corse"])
            self.assertIn(f"percentile {bas} corse", cfg["classes"][0]["description"])
            self.assertIn(f"percentile {haut} corse", cfg["classes"][3]["description"])
            self.assertEqual([c["couleur"] for c in cfg["classes"]], [c["couleur"] for c in self.params["classes"]])
            self.assertEqual(cfg["noms_profils"], [f"P{bas} corse", "Médiane corse", f"P{haut} corse"])
            self.assertNotIn("calibrage_france", cfg)
        self.assertEqual(self.params["configurations"][CORSE]["referentiel"], "corse")
        self.assertNotIn("referentiel", self.params["configurations"][CORSE20], "20-50-80 corse : analyse de sensibilité")

    def test_profils_et_ecarts_corses(self):
        for cle, (bas, haut) in self.PCT_CORSE.items():
            cfg = self.params["configurations"][cle]
            for j, k in enumerate(INDICATEURS):
                x = self.g[:, j]
                if k == "Cho1":
                    self.assertEqual(cfg["profils"][k], [1.0, 1.0, 1.0])
                    self.assertEqual(float(np.percentile(x, 75) - np.percentile(x, 25)), 0.0, "Cho1 : écart interquartile corse nul")
                    self.assertAlmostEqual(cfg["iqr"][k], IQR_CHO1, places=12)
                    continue
                self.assertEqual(cfg["profils"][k], [float(np.percentile(x, bas)), float(np.percentile(x, 50)), float(np.percentile(x, haut))], f"{cle} {k}")
                self.assertAlmostEqual(cfg["iqr"][k], float(np.percentile(x, 75) - np.percentile(x, 25)), places=12, msg=k)
                self.assertAlmostEqual(cfg["q"][k][0], 0.10 * cfg["iqr"][k], places=12)
                self.assertAlmostEqual(cfg["p"][k][0], 0.30 * cfg["iqr"][k], places=12)
        self.assertEqual(int((self.g[:, INDICATEURS.index("Cho1")] < 1).sum()), 3, "trois communes corses avec quartier prioritaire")

    def test_poids_de_betti_de_l_indice(self):
        pb = charger_json(STAGE / "Données" / "electre_tri" / "poids_betti.json")["betti_corse"]
        for cle in CORSES:
            cfg = self.params["configurations"][cle]
            self.assertEqual(cfg["poids"], pb["poids_indicateurs"])
            dims = {d: sum(cfg["poids"][k] for k in ks) for d, ks in DIMENSIONS.items()}
            self.assertEqual([round(100 * dims[d], 1) for d in ("Opp", "Cho", "Vec")], [44.7, 18.7, 36.6])

    def test_lambda_regle_v4_sur_la_corse(self):
        for cle, (regle, defaut) in {CORSE: (0.70, 0.70), CORSE20: (None, 0.70)}.items():
            cfg = self.params["configurations"][cle]
            cal = cfg["calibrage_corse"]
            lignes, n = cal["resultats"], cal["communes"]
            self.assertEqual(n, 360)
            self.assertEqual([l["lambda"] for l in lignes], LAMBDAS)
            ok = [l["lambda"] for l in lignes if min(l["effectifs_pessimiste"]) / n >= 0.05 and l["n_incomparables"] <= 0.25 * n]
            self.assertEqual(cal["lambda_regle"], max(ok) if ok else None, cle)
            self.assertEqual(cal["lambda_regle"], regle, cle)
            self.assertEqual(cfg["lambda"]["defaut"], defaut, cle)
            self.assertEqual(cfg["lambda_provisoire"], regle is None, cle)
            if regle is None:
                sous = [l for l in lignes if l["n_incomparables"] <= 0.25 * n]
                self.assertEqual(defaut, max(sous, key=lambda l: (min(l["effectifs_pessimiste"]), l["lambda"]))["lambda"])
            self.assertEqual(cfg["robustesse"]["lambda"], [0.6, 0.8])

    def test_classes_a_lambda_par_defaut(self):
        for cle, (pru, fav, contr) in {CORSE: ([56, 120, 154, 30], [33, 92, 191, 44], 74), CORSE20: ([9, 167, 180, 4], [4, 121, 226, 9], 57)}.items():
            g = self.ref["grille"][f"config={cle};lambda=0.70;veto=aucun;opp2=normal"]
            self.assertEqual([g["pessimiste"].count(h) for h in range(4)], pru, cle)
            self.assertEqual([g["optimiste"].count(h) for h in range(4)], fav, cle)
            self.assertEqual(sum(1 for p, o in zip(g["pessimiste"], g["optimiste"]) if p != o), contr, cle)
