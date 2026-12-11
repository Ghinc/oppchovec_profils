"""
ELECTRE TRI-B (onglet « ELECTRE TRI » de l'appli) : paramètres de l'application et référence Python des tests.

Principe : chaque commune est rangée dans l'une de 4 classes ordonnées en la comparant à 3 profils (limites de classes) tirés de la FRANCE métropolitaine
(Données/electre_tri/profils_france.json) : on mesure la distance au niveau national, pas à la distribution corse. Méthode non compensatoire :
une commune passe un profil si une majorité pondérée d'indicateurs (niveau de coupe lambda) le passe, sans qu'un indicateur très mauvais puisse être totalement compensé (veto optionnel).
Poids = ceux de l'indice (1/12 par indicateur de Opp et Vec, 1/6 par indicateur de Cho).
Deux règles d'affectation : pessimiste (la classe est celle du plus haut profil que la commune surclasse) et optimiste ; quand elles diffèrent, la commune est « incomparable » à un profil.

Configuration par défaut de l'onglet : CONFIG_DEFAUT (rapport « ELECTRE TRI : justification de la configuration par défaut »), les autres restent sélectionnables comme analyses de sensibilité. Huit premières configurations (CONFIGURATIONS) : les trois premières décrites ci-dessous sont celles de la version 2, les cinq autres (version 3) testent des profils
plus écartés avec des seuils inchangés : cho1_seul (quartiles nationaux, Cho1 corrigé seul, seuils constants), p20_50_80 et p10_50_90 (percentiles nationaux comme profils, seuils constants),
p20_50_80_hybride et p10_50_90_hybride (idem, mais p réduit au demi-écart entre profils pour les seuls profils qui violent encore la condition de séparation) :
  v2               profils = quartiles nationaux, sauf Cho1 (terciles des communes qui ont un quartier prioritaire, puis 1) ; seuils q et p propres à chaque profil
  quartiles_bruts  la version précédente : 3 quartiles nationaux pour tous les indicateurs (Cho1 : 1, 1, 1), q et p constants (0,10 et 0,30 fois l'écart interquartile)
  cho1_haut_seul   comme v2, mais Cho1 ne compte qu'au profil du haut (1) : aux deux autres, le profil de Cho1 est la pire valeur de France, que toutes les communes passent

Configurations « Opp3 » (analyse de sensibilité, CONFIGS_OPP3) : p20_50_80 où le terme g d'Opp3 = (v + g + h) / 3 est remplacé par l'usage des transports en commun (`usage`,
l'ancienne définition), la présence d'un arrêt quelconque (`arret`) ou la part de la population proche d'un arrêt (`offre`, `offre_1km`), avec trois jeux de poids
(égaux, Betti Corse, Betti France P1-P99, recalculés avec cet Opp3). Jusqu'en novembre 2026, la configuration par défaut était p20_50_80_usage_betti_france_p1p99 (Opp3 « usage » sans bonus bus). Profils d'Opp3, écart interquartile, poids et décalage par commune corse : Données/electre_tri/opp3_variantes.json (opp3_variantes.py).
L'indice de l'application et son Opp3 ne changent pas : dans l'onglet, l'Opp3 d'une commune corse est celui de l'application plus le décalage de la variante.

Deux référentiels (décision du 2026-11-20), choisis explicitement dans l'onglet (« par rapport à la Corse » / « par rapport à la France », bloc « referentiels » du fichier) :
  Corse, PAR DÉFAUT (CONFIG_CORSE = corse_p30_50_70_betti_corse) : tous les repères viennent des 360 communes corses, dans l'esprit de l'indice (comparaison intra-régionale) :
    profils = percentiles 30, 50 et 70 corses de chaque indicateur (valeurs de l'appli ; les percentiles 20-50-80 vident les classes extrêmes), poids de Betti de l'indice (calculés
    sur la Corse), q = 0,10 et p = 0,30 écart interquartile CORSE. Cho1 : seules Ajaccio, Bastia et Porto-Vecchio ont un quartier prioritaire, ses percentiles corses valent tous 1
    (repère unique « pas de quartier prioritaire ») et son écart interquartile corse est nul : on garde l'écart de référence national des communes à quartier prioritaire (iqr_cho1,
    0,132). Lambda : règle v4 appliquée aux 360 communes corses (calibrage_corse, calculé ici : les données corses sont dans le dépôt), sans veto. Libellés des classes propres (classes_corse).
  France, en option (CONFIG_FRANCE = p20_50_80_betti_france_p1p99) : la configuration par défaut jusqu'au 2026-11-20.
  corse_p20_50_80_betti_corse (19 novembre) reste sélectionnable comme analyse de sensibilité.

Seuils propres à chaque profil (guide de Mousseau et al., section 2.2.4 : la condition de séparation g(b_h+1) - p(b_h+1) >= g(b_h) + p(b_h) doit tenir) :
  p_j(b_h) = min(0,30 x écart interquartile_j ; la moitié du plus petit écart entre g_j(b_h) et les profils voisins), q_j(b_h) = p_j(b_h) / 3, veto v_j = 3 x écart interquartile_j.
Cho1 = exp(- part de la population en quartier prioritaire) n'a pas d'écart interquartile national (Q1 = Q3 = 1) : son écart de référence est l'écart interquartile des communes
qui ont un quartier prioritaire (bloc cho1_v2 de profils_france.json) ; jusqu'en novembre 2026 (Cho1 = -ln du nombre de personnes), il était fixé à 1.

Écrit :
  Code/WEB/electre_tri_parametres.json            paramètres lus par l'appli (Code/WEB/electre_tri.js)
  tests/fixtures/electre_tri_reference.json       classes des 360 communes pour une grille de paramètres, calculées ICI (implémentation numpy indépendante du JavaScript)

Lit : Données/electre_tri/profils_france.json (quartiles, terciles de Cho1) et calibrage_france.json (lambda par défaut de chaque configuration, répartition de la France),
produits par calibrer_electre_tri_france.py (qui a besoin des indicateurs nationaux, hors dépôt).

L'implémentation numpy a été validée à 360 communes sur 360 contre la bibliothèque py-mcda (classe ElectreTri, règles pessimiste et optimiste, avec et sans veto) le 2026-10-21
pour la configuration quartiles_bruts ; py-mcda n'accepte qu'un seuil par critère (pas par profil) : les seuils propres à chaque profil sont validés autrement, voir
Données/electre_tri/rapport_profils_v2.md.

Usage (depuis stage_ambroise/Code/Python/) :
    python construire_electre_tri.py
"""

import json
import sys
from pathlib import Path

import numpy as np

RACINE = Path(__file__).resolve().parents[2]            # stage_ambroise
WEB = RACINE / "Code" / "WEB"
DONNEES = RACINE / "Données" / "electre_tri"
FIXTURES = RACINE.parent / "tests" / "fixtures"

INDICATEURS = ["Opp1", "Opp2", "Opp3", "Opp4", "Cho1", "Cho2", "Vec1", "Vec2", "Vec3", "Vec4"]
I_CHO1 = INDICATEURS.index("Cho1")
DIMENSIONS = {"Opp": ["Opp1", "Opp2", "Opp3", "Opp4"], "Cho": ["Cho1", "Cho2"], "Vec": ["Vec1", "Vec2", "Vec3", "Vec4"]}
# poids de l'indice : 0,25 par indicateur de Opp et de Vec, 0,5 par indicateur de Cho, puis dimensions à poids égaux (1/3)
POIDS = np.array([1 / 12] * 4 + [1 / 6] * 2 + [1 / 12] * 4)
Q_FRAC, P_FRAC, V_FRAC = 0.10, 0.30, 3.0
# Noms en mots simples (fiche d'une commune) et formulation de la capacité visée (infobulle)
NOMS = {
    "Opp1": ("Éducation", "Avoir une bonne éducation"), "Opp2": ("Diversité sociale", "Être inséré dans un environnement social diversifié"),
    "Opp3": ("Mobilité", "Avoir les moyens de la mobilité minimale"), "Opp4": ("Connectivité", "Avoir accès aux technologies de l'information (4G, débit, fibre)"),
    "Cho1": ("Quartiers prioritaires", "Ne pas être discriminé (population vivant en quartier prioritaire)"), "Cho2": ("Droit de vote", "Avoir les moyens d'influencer les décisions politiques (part des Français de 18 ans et plus parmi les 16 ans et plus)"),
    "Vec1": ("Revenu", "Avoir un revenu décent"), "Vec2": ("Logement", "Avoir un logement décent"),
    "Vec3": ("Emploi stable", "Avoir un emploi stable"), "Vec4": ("Services", "Être proche des services de la vie courante (20 minutes en voiture)"),
}
# Cho1 = exp(- part en QPV) : Q1 = médiane = Q3 = 1 en France ; l'écart de référence est l'écart interquartile des communes qui ont un quartier prioritaire
# (bloc cho1_v2 de profils_france.json, calibrer_electre_tri_france.py). Jusqu'en novembre 2026 (Cho1 = -ln du nombre de personnes) : 1 par convention.
_ECART_CHO1 = {}


def iqr_cho1():
    """Écart de référence de Cho1 (relu si profils_france.json a changé)."""
    chemin = DONNEES / "profils_france.json"
    cle = chemin.stat().st_mtime_ns
    if cle not in _ECART_CHO1:
        _ECART_CHO1.clear()
        _ECART_CHO1[cle] = float(json.loads(chemin.read_text(encoding="utf-8"))["cho1_v2"]["ecart_reference"])
    return _ECART_CHO1[cle]


LAMBDA_BORNES = {"min": 0.50, "max": 0.85, "pas": 0.01}
LAMBDAS_CALIBRAGE = [round(0.50 + 0.05 * k, 2) for k in range(8)]          # 0,50 à 0,85 par pas de 0,05
LAMBDA_QUARTILES_BRUTS = 0.70                                                 # valeur de la version précédente, conservée
DEMI_LARGEUR_LAMBDA = 0.10                                                    # robustesse : lambda tiré dans [défaut - 0,10 ; défaut + 0,10]
ROBUSTESSE = {"tirages": 400, "graine": 42, "concentration_poids": 40, "lambda": [0.6, 0.8], "q_frac": [0.05, 0.20], "p_sur_q": [2.0, 4.0]}
TOLERANCE = 1e-12

CONFIGURATIONS = {
    "v2": {
        "libelle": "Profils v2 (par défaut)", "seuils_par_profil": True, "mode": "par_profil", "cho1": "terciles", "pct": None,
        "description": "Quartiles nationaux pour tous les indicateurs, sauf Cho1 : terciles des communes de France qui ont un quartier prioritaire, puis 1 (pas de quartier). "
                       "Seuils d'indifférence et de préférence propres à chaque profil, de sorte que les profils restent bien séparés.",
    },
    "quartiles_bruts": {
        "libelle": "Quartiers bruts (version précédente)", "seuils_par_profil": False, "mode": "constants", "cho1": "quartiles", "pct": None,
        "description": "Les trois quartiles nationaux pour tous les indicateurs (Cho1 : 1, 1, 1) et des seuils constants (0,10 et 0,30 fois l'écart interquartile). "
                       "Version précédente, gardée pour comparer : certains profils y sont trop rapprochés (Cho1 agit comme un veto caché).",
    },
    "cho1_haut_seul": {
        "libelle": "Cho1 seulement au profil du haut", "seuils_par_profil": True, "mode": "par_profil", "cho1": "haut_seul", "pct": None,
        "description": "Comme v2, mais Cho1 ne compte qu'au profil du haut (1, pas de quartier prioritaire) : aux deux profils du bas, le profil de Cho1 est la pire valeur de France, "
                       "que toutes les communes passent. Variante de sensibilité.",
    },
    # ---- version 3 : profils plus écartés, seuils inchangés (Cho1 garde les terciles de la v2)
    "cho1_seul": {
        "libelle": "Cho1 corrigé seul", "seuils_par_profil": False, "mode": "constants", "cho1": "terciles", "pct": None,
        "description": "Quartiles nationaux pour tous les indicateurs sauf Cho1 (terciles des communes avec quartier prioritaire, puis 1) et seuils constants (0,10 et 0,30 écart interquartile) : "
                       "isole l'effet de la seule correction de Cho1.",
    },
    "p20_50_80": {
        "libelle": "Percentiles 20-50-80", "seuils_par_profil": False, "mode": "constants", "cho1": "terciles", "pct": (20, 80),
        "description": "Profils = percentiles 20, 50 et 80 des communes de France métropolitaine (Cho1 : terciles puis 1), seuils constants sans réduction (0,10 et 0,30 écart interquartile). "
                       "Certains profils violent encore la condition de séparation.",
    },
    "p10_50_90": {
        "libelle": "Percentiles 10-50-90", "seuils_par_profil": False, "mode": "constants", "cho1": "terciles", "pct": (10, 90),
        "description": "Profils = percentiles 10, 50 et 90 des communes de France métropolitaine (Cho1 : terciles puis 1), seuils constants sans réduction (0,10 et 0,30 écart interquartile). "
                       "Certains profils violent encore la condition de séparation.",
    },
    "p20_50_80_hybride": {
        "libelle": "Percentiles 20-50-80, seuils réduits si besoin", "seuils_par_profil": False, "mode": "hybride", "cho1": "terciles", "pct": (20, 80),
        "description": "Comme « Percentiles 20-50-80 », mais pour les seuls profils qui violent encore la condition de séparation, p est réduit à la moitié de l'écart avec le profil voisin (q = p / 3) ; "
                       "les autres gardent q = 0,10 et p = 0,30 écart interquartile.",
    },
    "p10_50_90_hybride": {
        "libelle": "Percentiles 10-50-90, seuils réduits si besoin", "seuils_par_profil": False, "mode": "hybride", "cho1": "terciles", "pct": (10, 90),
        "description": "Comme « Percentiles 10-50-90 », mais pour les seuls profils qui violent encore la condition de séparation, p est réduit à la moitié de l'écart avec le profil voisin (q = p / 3) ; "
                       "les autres gardent q = 0,10 et p = 0,30 écart interquartile.",
    },
}
CONFIGS_V2 = ["v2", "quartiles_bruts", "cho1_haut_seul"]
CONFIGS_AVANT_BETTI = list(CONFIGURATIONS)                     # les huit configurations des versions 2 et 3, à poids égaux entre dimensions

# ---- version « poids de Betti » : cho1_seul et p20_50_80 avec trois jeux de poids entre dimensions (Données/electre_tri/poids_betti.json, produit par poids_betti.py)
POIDS_BETTI = {
    "betti_corse": ("poids de Betti calculés sur la Corse", "poids de Betti calculés sur les 360 communes corses (ceux de l'indice dans l'appli)"),
    "betti_france": ("poids de Betti calculés sur la France", "poids de Betti calculés sur les communes de France métropolitaine (population de référence d'ELECTRE TRI), min-max sur la France"),
    "betti_france_p1p99": ("poids de Betti calculés sur la France, percentiles 1-99", "poids de Betti calculés sur la France, avec une normalisation entre les percentiles 1 et 99 de chaque indicateur"),
}
CONFIGS_BETTI = []
for _base in ("cho1_seul", "p20_50_80"):
    for _p, (_court, _long) in POIDS_BETTI.items():
        CONFIGURATIONS[f"{_base}_{_p}"] = {
            **CONFIGURATIONS[_base], "libelle": f"{CONFIGURATIONS[_base]['libelle']}, {_court}", "poids": _p, "base": _base,
            "description": CONFIGURATIONS[_base]["description"] + f" Poids entre dimensions : {_long} ; dans chaque dimension, le poids reste partagé à égalité entre ses indicateurs.",
        }
        CONFIGS_BETTI.append(f"{_base}_{_p}")
# ---- version « Opp3 : usage ou arrêt » (analyse de sensibilité) : p20_50_80 avec trois jeux de poids (égaux, Betti Corse, Betti France P1-P99) et un Opp3 différent.
# Seul Opp3 change (données de Données/electre_tri/opp3_variantes.json, produit par opp3_variantes.py) : l'indice de l'appli et son Opp3 ne sont pas touchés ; dans l'onglet,
# l'Opp3 d'une commune corse est celui de l'appli (curseurs compris) plus le décalage de la variante (opp3.delta de electre_tri_parametres.json).
LIBELLES_OPP3 = {"usage": "Opp3 : usage", "arret": "Opp3 : arrêt (analyse de sensibilité)", "offre": "Opp3 : offre de transport (500 m)", "offre_1km": "Opp3 : offre de transport (1 km, sensibilité)"}
DESCRIPTIONS_OPP3 = {
    "usage": " Opp3 = (v + u + h) / 3 : le terme g (accès au train ou au car) est remplacé par u = 1 si au moins un actif va travailler en transports en commun (ancienne définition).",
    "arret": " Opp3 = (v + a + h) / 3 : le terme g est remplacé par a = 1 si la commune a au moins un arrêt desservi, réseaux urbains compris (export des arrêts de transport en France). Analyse de sensibilité.",
    "offre": " Opp3 = (v + s + h) / 3 : le terme g est remplacé par s = part de la population qui habite à moins de 500 m d'un lieu d'arrêt (grille de population de 200 m, lieux d'arrêt de l'export des arrêts "
             "de transport en France). Variante de l'offre de transport.",
    "offre_1km": " Opp3 = (v + s + h) / 3, s = part de la population qui habite à moins de 1 km d'un lieu d'arrêt. Sensibilité au rayon.",
}
POIDS_OPP3 = ("egaux", "betti_corse", "betti_france_p1p99")
CONFIGS_OPP3 = []
for _v, _lib in LIBELLES_OPP3.items():
    for _p in POIDS_OPP3:
        _cle = f"p20_50_80_{_v}" + ("" if _p == "egaux" else f"_{_p}")
        _poids = {} if _p == "egaux" else {"poids": _p}
        CONFIGURATIONS[_cle] = {
            **CONFIGURATIONS["p20_50_80"], "libelle": f"{CONFIGURATIONS['p20_50_80']['libelle']}, {_lib}" + ("" if _p == "egaux" else f", {POIDS_BETTI[_p][0]}"), "opp3": _v, "base": "p20_50_80", **_poids,
            "description": CONFIGURATIONS["p20_50_80"]["description"] + DESCRIPTIONS_OPP3[_v]
            + (" Poids égaux entre dimensions." if _p == "egaux" else f" Poids entre dimensions : {POIDS_BETTI[_p][1]}, recalculés avec cet Opp3."),
        }
        CONFIGS_OPP3.append(_cle)
# ---- repères corses (comparaison intra-régionale, dans l'esprit de l'indice). Décision du 2026-11-20 : deux référentiels dans l'onglet, choisis explicitement
# (« par rapport à la Corse » / « par rapport à la France ») : la Corse par défaut (percentiles 30-50-70 corses), la France en option (p20_50_80_betti_france_p1p99).
# Les percentiles 20-50-80 corses (19 novembre) vident les classes extrêmes (aucun lambda ne respecte la règle v4) : gardés comme analyse de sensibilité.
CONFIGS_CORSE = {}                                             # clé -> (percentile bas, percentile haut)
for _bas, _haut, _role in ((30, 70, "référentiel corse par défaut"), (20, 80, "analyse de sensibilité : classes extrêmes presque vides, aucun lambda ne respecte la règle v4")):
    _cle = f"corse_p{_bas}_50_{_haut}_betti_corse"
    CONFIGS_CORSE[_cle] = (_bas, _haut)
    CONFIGURATIONS[_cle] = {
        "libelle": f"Repères corses : percentiles {_bas}-50-{_haut} de la Corse, poids de Betti de l'indice", "seuils_par_profil": False, "mode": "constants", "cho1": "corse",
        "pct": (_bas, _haut), "reference": "corse", "poids": "betti_corse", "base": "corse",
        "description": f"Profils = percentiles {_bas}, 50 et {_haut} des 360 communes corses, indicateur par indicateur (comparaison intra-régionale, comme l'indice) ; Cho1 : les trois profils valent 1 "
                       "(pas de quartier prioritaire : seules trois communes corses en ont un). Seuils constants : q = 0,10 et p = 0,30 écart interquartile corse (Cho1 : écart de référence "
                       "national des communes à quartier prioritaire, l'écart corse étant nul). Poids : ceux de l'indice (Betti calculés sur la Corse), partagés à égalité dans chaque dimension. "
                       f"Lambda : règle v4 appliquée aux 360 communes corses. Rôle : {_role}.",
    }
CONFIG_CORSE = "corse_p30_50_70_betti_corse"                   # référentiel « par rapport à la Corse » (défaut)
CONFIG_FRANCE = "p20_50_80_betti_france_p1p99"                 # référentiel « par rapport à la France » (option)
CONFIG_DEFAUT = CONFIG_CORSE                                   # jusqu'au 2026-11-20 : p20_50_80_betti_france_p1p99
REFERENTIELS = {
    "corse": {"configuration": CONFIG_CORSE, "libelle": "par rapport à la Corse", "question": "Où se situent les communes par rapport aux autres communes corses ?"},
    "france": {"configuration": CONFIG_FRANCE, "libelle": "par rapport à la France", "question": "Où en sont les communes par rapport au niveau national ?"},
}


def classes_corse(bas, haut):
    """Libellés des quatre classes d'un référentiel corse (percentiles bas, 50, haut)."""
    return [
        {"cle": "moins_bien_corse", "libelle": "Parmi les moins bien placées de Corse", "court": "Moins bien placées", "couleur": "#b2182b", "description": f"ne passe pas le percentile {bas} corse sur la majorité pondérée des indicateurs"},
        {"cle": "sous_mediane_corse", "libelle": "Sous le niveau médian corse", "court": "Sous la médiane", "couleur": "#ef8a62", "description": f"passe le percentile {bas} corse, pas la médiane corse"},
        {"cle": "sur_mediane_corse", "libelle": "Au-dessus du niveau médian corse", "court": "Au-dessus de la médiane", "couleur": "#67a9cf", "description": f"passe la médiane corse, pas le percentile {haut} corse"},
        {"cle": "mieux_corse", "libelle": "Parmi les mieux placées de Corse", "court": "Mieux placées", "couleur": "#2166ac", "description": f"passe le percentile {haut} corse sur la majorité pondérée des indicateurs"},
    ]


_REPERES_CORSE = {}


def reperes_corse():
    """Percentiles 10 à 90 (pas de 10), médiane et écart interquartile des 360 communes corses (valeurs de l'appli, data_scores_0_10.json), indicateur par indicateur ; numpy, interpolation linéaire."""
    if not _REPERES_CORSE:
        _, g = charger_communes()
        for j, k in enumerate(INDICATEURS):
            x = g[:, j]
            _REPERES_CORSE[k] = {**{f"p{c}": float(np.percentile(x, c)) for c in range(10, 100, 10)}, "mediane": float(np.percentile(x, 50)),
                                 "iqr": float(np.percentile(x, 75) - np.percentile(x, 25)), "min": float(x.min()), "max": float(x.max())}
    return _REPERES_CORSE


LAMBDA_PLAFONDS = (0.20, 0.25, 0.30)                           # règle v4 : plafonds de communes incomparables (le plafond de 25 % donne le lambda par défaut)
PLAFOND_DEFAUT = 0.25
CLASSES = [
    {"cle": "tres_en_retrait", "libelle": "Bien en deçà du niveau national", "court": "Bien en deçà", "couleur": "#b2182b", "description": "ne passe pas le premier repère national sur la majorité pondérée des indicateurs"},
    {"cle": "en_retrait", "libelle": "En deçà du niveau national", "court": "En deçà", "couleur": "#ef8a62", "description": "passe le premier repère national, pas la médiane"},
    {"cle": "niveau_national", "libelle": "Au niveau national", "court": "Niveau national", "couleur": "#67a9cf", "description": "passe la médiane nationale, pas le dernier repère"},
    {"cle": "mieux_placees", "libelle": "Parmi les communes les mieux placées de France", "court": "Les mieux placées", "couleur": "#2166ac", "description": "passe le dernier repère national sur la majorité pondérée des indicateurs"},
]


# ------------------------------------------------------------------ ELECTRE TRI-B (numpy)
def concordance_partielle(ga, gb, q, p):
    """c_j(a, b) : « a est au moins aussi bon que b » (a : N x m, b : m ; q et p : m, seuils du profil)."""
    d = ga - gb
    with np.errstate(divide="ignore", invalid="ignore"):
        lin = (d + p) / (p - q)
    return np.where(d >= -q, 1.0, np.where(d <= -p, 0.0, lin))


def discordance(ga, gb, p, v):
    """d_j : veto de b contre « a au moins aussi bon que b »."""
    ecart = gb - ga
    with np.errstate(divide="ignore", invalid="ignore"):
        lin = (ecart - p) / (v - p)
    d = np.where(ecart <= p, 0.0, np.where(ecart >= v, 1.0, lin))
    return np.where(np.isinf(v), 0.0, d)


def credibilite(c, d, w):
    """sigma = C x produit sur les critères où d > C de (1 - d) / (1 - C) ; c, d : N x m."""
    C = (w * c).sum(axis=1)
    facteur = np.where(d > C[:, None], (1 - d) / np.maximum(1 - C[:, None], 1e-12), 1.0)
    return C * facteur.prod(axis=1)


def electre_tri(g, profils, w, q, p, v, lam):
    """Classes pessimiste et optimiste, de 0 (la plus basse) à H (la plus haute). g : N x m ; profils : H x m croissants ;
    q et p : H x m (seuils propres à chaque profil ; un vecteur de longueur m vaut pour tous les profils)."""
    N, H = g.shape[0], profils.shape[0]
    q, p = np.broadcast_to(q, profils.shape), np.broadcast_to(p, profils.shape)
    a_surclasse = np.stack([credibilite(concordance_partielle(g, profils[h], q[h], p[h]), discordance(g, profils[h], p[h], v), w) >= lam - TOLERANCE for h in range(H)], axis=1)
    b_surclasse = np.stack([credibilite(concordance_partielle(profils[h][None, :], g, q[h], p[h]), discordance(profils[h][None, :], g, p[h], v), w) >= lam - TOLERANCE for h in range(H)], axis=1)
    pess = np.zeros(N, dtype=int)
    for h in range(H - 1, -1, -1):
        pess = np.where((pess == 0) & a_surclasse[:, h], h + 1, pess)
    opt = np.full(N, H, dtype=int)
    trouve = np.zeros(N, dtype=bool)
    for h in range(H):
        pref = b_surclasse[:, h] & ~a_surclasse[:, h]
        opt = np.where(~trouve & pref, h, opt)
        trouve |= pref
    return pess, opt


def seuils_par_profil(prof, iqr, p_frac, q_sur_p):
    """p_j(b_h) = min(p_frac x iqr_j ; moitié du plus petit écart avec les profils voisins) et q_j(b_h) = q_sur_p x p_j(b_h). prof : H x m croissants."""
    demi = np.full(prof.shape, np.inf)
    ecart = np.diff(prof, axis=0) / 2
    demi[:-1] = np.minimum(demi[:-1], ecart)
    demi[1:] = np.minimum(demi[1:], ecart)
    p = np.minimum(p_frac * iqr, demi)
    return p * q_sur_p, p


def seuils_hybrides(prof, iqr, q_frac, p_frac, p_frac_base=P_FRAC):
    """Seuils constants (q = q_frac x iqr, p = p_frac x iqr), sauf pour les profils qui violent la condition de séparation avec les seuils de base (p_frac_base x iqr) :
    ceux-là (les deux profils du couple) ont p = min(p_frac x iqr ; moitié du plus petit écart avec les profils voisins) et q = p x q_frac / p_frac. Renvoie q, p et les profils réduits (H x m)."""
    p0 = p_frac_base * iqr
    reduits = np.zeros(prof.shape, dtype=bool)
    for h in range(prof.shape[0] - 1):
        viol = prof[h + 1] - p0 < prof[h] + p0 - TOLERANCE
        reduits[h] |= viol
        reduits[h + 1] |= viol
    q_red, p_red = seuils_par_profil(prof, iqr, p_frac, q_frac / p_frac)
    q1 = q_frac * iqr
    p1 = np.maximum(p_frac * iqr, q1 + 1e-9)
    return np.where(reduits, q_red, q1), np.where(reduits, p_red, p1), reduits


def violations_separation(prof, p, noms=INDICATEURS):
    """Couples de profils consécutifs qui violent g(b_h+1) - p(b_h+1) >= g(b_h) + p(b_h) : liste de (critère, h, marge négative)."""
    return [(k, h + 1, float(prof[h + 1, j] - p[h + 1, j] - prof[h, j] - p[h, j])) for j, k in enumerate(noms) for h in range(prof.shape[0] - 1)
            if prof[h + 1, j] - p[h + 1, j] < prof[h, j] + p[h, j] - TOLERANCE]


def profils_cho1(profils_json, mode):
    """Les trois profils de Cho1 selon la configuration : quartiles (1, 1, 1), terciles puis 1, ou pire valeur de France (deux fois) puis 1."""
    if mode == "quartiles":
        f = profils_json["profils"]["Cho1"]
        return [f["q1"], f["mediane"], f["q3"]]
    c = profils_json["cho1_v2"]
    if mode == "terciles":
        return [c["tercile_bas"], c["tercile_haut"], 1.0]
    if mode == "haut_seul":
        return [c["pire_valeur_france"], c["pire_valeur_france"], 1.0]
    raise ValueError(mode)


def profils_percentiles(profils_json, bas, haut):
    """Profils (percentile bas, médiane, percentile haut) de chaque indicateur sauf Cho1, d'après le bloc « percentiles » de profils_france.json."""
    pc = profils_json["percentiles"]
    return {k: [pc[f"p{bas}"][k], profils_json["profils"][k]["mediane"], pc[f"p{haut}"][k]] for k in INDICATEURS if k != "Cho1"}


def options_configuration(cle, profils_json):
    """Arguments de parametres_numeriques / classer pour une configuration."""
    cfg = CONFIGURATIONS[cle]
    if cfg.get("reference") == "corse":                 # repères et écarts interquartiles corses ; Cho1 : 1, 1, 1 et écart national des communes à quartier prioritaire
        rc, (bas, haut) = reperes_corse(), cfg["pct"]
        return {"mode": cfg["mode"], "cho1": [1.0, 1.0, 1.0], "autres": {k: [rc[k][f"p{bas}"], rc[k]["mediane"], rc[k][f"p{haut}"]] for k in INDICATEURS if k != "Cho1"},
                "iqr_surcharge": {k: rc[k]["iqr"] for k in INDICATEURS if k != "Cho1"}}
    autres = profils_percentiles(profils_json, *cfg["pct"]) if cfg["pct"] else None
    options = {"mode": cfg["mode"], "cho1": profils_cho1(profils_json, cfg["cho1"]), "autres": autres}
    if cfg.get("opp3"):                  # variante d'Opp3 : profils (percentiles bas et haut, médiane) et écart interquartile de la variante, sur les mêmes communes que profils_france.json
        st = opp3_variantes()["variantes"][cfg["opp3"]]["france"]
        bas, haut = cfg["pct"]
        options["autres"] = {**autres, "Opp3": [st[f"p{bas}"], st["mediane"], st[f"p{haut}"]]}
        options["iqr_surcharge"] = {"Opp3": st["iqr"]}
    return options


def parametres_numeriques(profils_france, q_frac=Q_FRAC, p_frac=P_FRAC, v_frac=None, inverser=(), par_profil=False, cho1=None, mode=None, autres=None, iqr_surcharge=None):
    """Profils (3 x 10), seuils q et p (3 x 10, propres à chaque profil), veto v (10) et sens, comme dans l'application.
    profils_france : dict des quartiles de profils_france.json ; cho1 : les 3 profils de Cho1 s'ils ne sont pas les quartiles ; autres : profils d'autres indicateurs s'ils ne sont pas les quartiles ;
    iqr_surcharge : écart interquartile à utiliser à la place de celui de profils_france pour certains indicateurs (variantes d'Opp3) ;
    mode : « constants » (q et p identiques pour tous les profils), « par_profil » (p réduit au demi-écart entre profils partout) ou « hybride » (réduit seulement là où la condition de séparation est violée)."""
    mode = mode or ("par_profil" if par_profil else "constants")
    prof = np.array([[profils_france[k]["q1"], profils_france[k]["mediane"], profils_france[k]["q3"]] for k in INDICATEURS]).T
    iqr = np.array([profils_france[k]["q3"] - profils_france[k]["q1"] for k in INDICATEURS])
    iqr[I_CHO1] = iqr_cho1()
    for k, v_ in (iqr_surcharge or {}).items():          # écart interquartile propre à la configuration (variantes d'Opp3)
        iqr[INDICATEURS.index(k)] = v_
    for k, b in (autres or {}).items():
        prof[:, INDICATEURS.index(k)] = b
    if cho1 is not None:
        prof[:, I_CHO1] = cho1
    sens = np.ones(len(INDICATEURS))
    for k in inverser:                                  # critère à minimiser : on passe à l'opposé, profils renversés pour rester croissants
        i = INDICATEURS.index(k)
        sens[i] = -1
        prof[:, i] = -prof[::-1, i]
    H = prof.shape[0]
    if mode == "par_profil":
        q, p = seuils_par_profil(prof, iqr, p_frac, q_frac / p_frac)
        v = np.full(len(INDICATEURS), np.inf) if v_frac is None else v_frac * iqr
    elif mode == "hybride":
        q, p, _ = seuils_hybrides(prof, iqr, q_frac, p_frac)
        v = np.full(len(INDICATEURS), np.inf) if v_frac is None else v_frac * iqr
    else:
        q1 = q_frac * iqr
        p1 = np.maximum(p_frac * iqr, q1 + 1e-9)
        q, p = np.tile(q1, (H, 1)), np.tile(p1, (H, 1))
        v = np.full(len(INDICATEURS), np.inf) if v_frac is None else np.maximum(v_frac * iqr, p1 + 1e-9)
    return prof, q, p, v, sens, iqr


def verifier_conditions(prof, q, p, v, noms=INDICATEURS):
    """Conditions d'ordre (b1 <= b2 <= b3), de séparation (g(b_h+1) - p(b_h+1) >= g(b_h) + p(b_h)), 0 <= q <= p < v. Lève AssertionError sinon."""
    for j, k in enumerate(noms):
        for h in range(prof.shape[0] - 1):
            assert prof[h, j] <= prof[h + 1, j], f"{k} : profils non croissants ({prof[h, j]} > {prof[h + 1, j]})"
            assert prof[h + 1, j] - p[h + 1, j] >= prof[h, j] + p[h, j] - TOLERANCE, \
                f"{k} : condition de séparation violée entre les profils {h + 1} et {h + 2} ({prof[h + 1, j]} - {p[h + 1, j]} < {prof[h, j]} + {p[h, j]})"
        assert (q[:, j] >= 0).all() and (q[:, j] <= p[:, j] + TOLERANCE).all(), f"{k} : q doit être entre 0 et p"
        assert (v[j] > p[:, j]).all(), f"{k} : le veto doit dépasser p ({v[j]} <= {p[:, j].max()})"


_POIDS_BETTI_JSON = {}
_OPP3_JSON = {}


def opp3_variantes():
    """Données des variantes d'Opp3 (Données/electre_tri/opp3_variantes.json, produit par opp3_variantes.py)."""
    if not _OPP3_JSON:
        _OPP3_JSON.update(json.loads((DONNEES / "opp3_variantes.json").read_text(encoding="utf-8")))
    return _OPP3_JSON


def valeurs_config(g, communes, cle):
    """Valeurs des 360 communes (communes : noms, dans l'ordre de g) telles que la configuration les voit : celles de l'appli, avec l'Opp3 de la variante pour les configurations « Opp3 »."""
    v = CONFIGURATIONS[cle].get("opp3")
    if not v:
        return g
    delta = opp3_variantes()["variantes"][v]["delta"]
    out = g.copy()
    out[:, INDICATEURS.index("Opp3")] += np.array([delta.get(c, 0.0) for c in communes])
    return out


def poids_de(cle):
    """Poids des 10 indicateurs d'une configuration : égaux entre dimensions (POIDS) ou ceux d'un calcul de Betti (poids_betti.json)."""
    nom = CONFIGURATIONS[cle].get("poids", "egaux")
    if nom == "egaux":
        return POIDS
    if CONFIGURATIONS[cle].get("opp3"):                                   # Betti recalculé avec l'Opp3 de la variante
        return np.array([opp3_variantes()["variantes"][CONFIGURATIONS[cle]["opp3"]]["poids"][nom]["poids_indicateurs"][k] for k in INDICATEURS])
    if not _POIDS_BETTI_JSON:
        _POIDS_BETTI_JSON.update(json.loads((DONNEES / "poids_betti.json").read_text(encoding="utf-8")))
    return np.array([_POIDS_BETTI_JSON[nom]["poids_indicateurs"][k] for k in INDICATEURS])


def options_complet(cle, profils_json):
    """options_configuration + poids de la configuration (argument « w » de classer et de stabilite)."""
    return {**options_configuration(cle, profils_json), "w": poids_de(cle)}


def classer(g, profils_france, lam, w=POIDS, **kw):
    prof, q, p, v, sens, _ = parametres_numeriques(profils_france, **kw)
    return electre_tri(g * sens, prof, w, q, p, v, lam)


def stabilite(g, profils_france, config=ROBUSTESSE, **kw):
    """Part des tirages (poids, lambda, seuils) qui donnent à la commune sa classe pessimiste la plus fréquente."""
    rng = np.random.default_rng(config["graine"])
    w0 = kw.pop("w", POIDS)                                     # poids de la configuration : les tirages de Dirichlet sont centrés dessus
    cpt = np.zeros((g.shape[0], 4))
    for _ in range(config["tirages"]):
        w = rng.dirichlet(w0 * config["concentration_poids"])
        qf = rng.uniform(*config["q_frac"])
        pf = qf * rng.uniform(*config["p_sur_q"])
        ps, _ = classer(g, profils_france, rng.uniform(*config["lambda"]), w=w, q_frac=qf, p_frac=pf, **kw)
        cpt[np.arange(g.shape[0]), ps] += 1
    return cpt.max(axis=1) / config["tirages"], cpt.argmax(axis=1)


# ------------------------------------------------------------------ fichiers
def lambda_defaut(cle, calibrage):
    """Lambda par défaut d'une configuration : celui de la version précédente pour quartiles_bruts, sinon celui de la règle de choix (calibrage_france.json)."""
    if cle == "quartiles_bruts":
        return LAMBDA_QUARTILES_BRUTS
    return calibrage["configurations"][cle]["lambda_defaut"]


def robustesse_de(cle, lam):
    if cle == "quartiles_bruts":
        return dict(ROBUSTESSE)
    return {**ROBUSTESSE, "lambda": [round(lam - DEMI_LARGEUR_LAMBDA, 2), round(lam + DEMI_LARGEUR_LAMBDA, 2)]}


def charger_communes():
    data = json.loads((WEB / "data_scores_0_10.json").read_text(encoding="utf-8"))
    if isinstance(data, dict) and "Zone" in next(iter(data.values())):
        data = {v["Zone"]: v for v in data.values()}
    communes = sorted(data)
    g = np.array([[float(data[c][k]) for k in INDICATEURS] for c in communes])
    return communes, g


def calibrage_corse(cle, profils_json):
    """Règle v4 appliquée aux 360 communes corses (même grille de lambda, mêmes conditions que pour la France : aucune classe pessimiste sous 5 %, au plus 25 % d'incomparables, sans veto) ;
    si aucun lambda ne convient : parmi ceux qui respectent le plafond, celui qui maximise la plus petite classe (puis le plus élevé), comme calibrer_electre_tri_france_v4."""
    communes, g = charger_communes()
    kw = options_complet(cle, profils_json)
    tables = {}
    for veto in (False, True):
        lignes = []
        for lam in LAMBDAS_CALIBRAGE:
            ps, op = classer(g, profils_json["profils"], lam, v_frac=V_FRAC if veto else None, **kw)
            n = len(ps)
            lignes.append({"lambda": lam, "pessimiste": [round(100 * float((ps == h).mean()), 1) for h in range(4)], "optimiste": [round(100 * float((op == h).mean()), 1) for h in range(4)],
                           "incomparables": round(100 * float((ps != op).mean()), 1), "effectifs_pessimiste": np.bincount(ps, minlength=4).tolist(),
                           "effectifs_optimiste": np.bincount(op, minlength=4).tolist(), "n_incomparables": int((ps != op).sum())})
        tables[veto] = lignes
    sans = tables[False]
    n = sum(sans[0]["effectifs_pessimiste"])
    ok = [l["lambda"] for l in sans if min(l["effectifs_pessimiste"]) / n >= 0.05 and l["n_incomparables"] <= PLAFOND_DEFAUT * n + 1e-9]
    regle = max(ok) if ok else None
    if regle is None:
        sous = [l for l in sans if l["n_incomparables"] <= PLAFOND_DEFAUT * n + 1e-9]
        lam = max(sous, key=lambda l: (min(l["effectifs_pessimiste"]), l["lambda"]))["lambda"] if sous else min(sans, key=lambda l: (l["n_incomparables"], -l["lambda"]))["lambda"]
    else:
        lam = regle
    return {"communes": n, "sans_veto": sans, "avec_veto": tables[True], "lambda_regle": regle, "lambda_defaut": lam, "lambda_provisoire": regle is None,
            "regle_de_choix_verifiee_sur": "les 360 communes corses, sans veto (règle v4 : aucune classe sous 5 %, au plus 25 % d'incomparables)"}


def ajouter_calibrages_corses(calibrage, profils_json):
    """Ajoute à calibrage (lu dans calibrage_france.json) le calibrage de chaque configuration à repères corses, calculé ici sur les 360 communes."""
    for cle in CONFIGS_CORSE:
        calibrage["configurations"][cle] = calibrage_corse(cle, profils_json)
    return calibrage


def configuration_json(cle, profils_json, calibrage):
    """Bloc « configurations[cle] » de electre_tri_parametres.json ; vérifie les conditions de la méthode pour les configurations à seuils par profil."""
    cfg = CONFIGURATIONS[cle]
    kw = options_configuration(cle, profils_json)
    prof, q, p, v, sens, iqr = parametres_numeriques(profils_json["profils"], v_frac=V_FRAC, **kw)
    poids = {} if "poids" not in cfg else {"poids_nom": cfg["poids"], "poids_libelle": POIDS_BETTI[cfg["poids"]][0], "base": cfg["base"],
                                           "poids": {k: float(x) for k, x in zip(INDICATEURS, poids_de(cle))}}
    if cfg["mode"] in ("par_profil", "hybride"):
        verifier_conditions(prof, q, p, v)                      # séparation, ordre, 0 <= q <= p < v
    else:                                                       # seuils constants : l'ordre est exigé, la séparation seulement signalée
        for j, k in enumerate(INDICATEURS):
            assert (np.diff(prof[:, j]) >= 0).all(), f"{cle} {k} : profils non croissants"
    lam = lambda_defaut(cle, calibrage)
    cal = calibrage["configurations"][cle]
    if cfg.get("opp3"):
        v_ = opp3_variantes()["variantes"][cfg["opp3"]]
        poids = {**poids, "opp3": {"variante": cfg["opp3"], "libelle": LIBELLES_OPP3[cfg["opp3"]], "description": v_["description"], "delta": v_["delta"]}}
    bas, haut = cfg["pct"] if cfg["pct"] else (25, 75)
    corse = cfg.get("reference") == "corse"
    lieu, lieu_f = ("corse", "corse") if corse else ("national", "nationale")
    if corse:
        rc = reperes_corse()
        n_sans_qpv = int((charger_communes()[1][:, I_CHO1] >= 1).sum())
        reference = {"reference": "corse", "classes": classes_corse(bas, haut),
                     "reperes_corse": {k: {c: rc[k][c] for c in (f"p{bas}", "mediane", f"p{haut}", "iqr", "min", "max")} for k in INDICATEURS},
                     "iqr_nul_ou_faible": {"Cho1": f"écart interquartile corse nul ({n_sans_qpv} communes sur 360 valent 1) : écart de référence national des communes à quartier prioritaire",
                                           "Opp4": f"écart interquartile corse très grand ({rc['Opp4']['iqr']:.1f}".replace(".", ",") + " points, distribution en deux groupes : fibre ou non) : zone floue large"}}
    else:
        reference = {"reference": "france"}
    retour = {
        "libelle": cfg["libelle"], "description": cfg["description"], **poids, "lambda_provisoire": bool(cal.get("lambda_provisoire")), "seuils_par_profil": cfg["seuils_par_profil"], "seuils_mode": cfg["mode"], "cho1": cfg["cho1"],
        "noms_profils": [f"{'Q1' if bas == 25 else 'P' + str(bas)} {lieu}", f"Médiane {lieu_f}", f"{'Q3' if haut == 75 else 'P' + str(haut)} {lieu}"],
        "noms_profils_courts": ["Q1" if bas == 25 else f"P{bas}", "médiane", "Q3" if haut == 75 else f"P{haut}"],
        "violations_separation": [{"cle": k, "profil": h, "marge": m} for k, h, m in violations_separation(prof, p)],
        "seuils": {"q_frac": Q_FRAC, "p_frac": P_FRAC, "v_frac": V_FRAC, "iqr_cho1": iqr_cho1()},
        "profils": {k: [float(x) for x in prof[:, i]] for i, k in enumerate(INDICATEURS)},
        "iqr": {k: float(iqr[i]) for i, k in enumerate(INDICATEURS)},
        "q": {k: [float(x) for x in q[:, i]] for i, k in enumerate(INDICATEURS)},
        "p": {k: [float(x) for x in p[:, i]] for i, k in enumerate(INDICATEURS)},
        "v": {k: float(v[i]) for i, k in enumerate(INDICATEURS)},
        "lambda": {"defaut": lam, **LAMBDA_BORNES},
        "robustesse": robustesse_de(cle, lam),
        **reference,
    }
    if corse:
        retour["calibrage_corse"] = {"communes": cal["communes"], "resultats": cal["sans_veto"], "resultats_veto": cal["avec_veto"], "lambda_regle": cal["lambda_regle"]}
    else:
        retour["calibrage_france"] = {"communes": calibrage["communes"], "resultats": cal["sans_veto"], "resultats_veto": cal["avec_veto"]}
    return retour


def cle_grille(lam, veto, inverse, config=None, qp=None):
    base = f"lambda={lam:.2f};veto={'aucun' if veto is None else veto};opp2={'inverse' if inverse else 'normal'}"
    if config:
        base = f"config={config};" + base
    return base + (f";q={qp[0]};p={qp[1]}" if qp else "")


def grille_reference(g0, profils_json, calibrage, communes):
    """Classes des 360 communes pour la grille de paramètres : les 17 jeux de la version précédente (clés inchangées) puis ceux des configurations v2 et cho1_haut_seul."""
    grille = {}
    g = g0
    kw0 = options_configuration("quartiles_bruts", profils_json)
    pq = profils_json["profils"]
    for lam in (0.55, 0.60, 0.70, 0.80):
        for veto in (None, V_FRAC):
            for inv in ((), ("Opp2",)):
                ps, op = classer(g, pq, lam, v_frac=veto, inverser=inv, **kw0)
                grille[cle_grille(lam, veto, inv)] = {"lambda": lam, "veto": veto, "opp2_inverse": bool(inv), "pessimiste": ps.tolist(), "optimiste": op.tolist()}
    ps, op = classer(g, pq, 0.70, q_frac=0.05, p_frac=0.15, **kw0)
    grille[cle_grille(0.70, None, (), qp=(0.05, 0.15))] = {"lambda": 0.70, "veto": None, "opp2_inverse": False, "q_frac": 0.05, "p_frac": 0.15, "pessimiste": ps.tolist(), "optimiste": op.tolist()}
    for cle in [c for c in CONFIGURATIONS if c != "quartiles_bruts"]:
        kw = options_complet(cle, profils_json)
        g = valeurs_config(g0, communes, cle)
        defaut = lambda_defaut(cle, calibrage)
        for lam in sorted({0.55, 0.60, 0.65, 0.70, 0.80, defaut}):
            for veto in (None, V_FRAC):
                ps, op = classer(g, pq, lam, v_frac=veto, **kw)
                grille[cle_grille(lam, veto, (), config=cle)] = {"config": cle, "lambda": lam, "veto": veto, "opp2_inverse": False, "pessimiste": ps.tolist(), "optimiste": op.tolist()}
        ps, op = classer(g, pq, defaut, inverser=("Opp2",), **kw)
        grille[cle_grille(defaut, None, ("Opp2",), config=cle)] = {"config": cle, "lambda": defaut, "veto": None, "opp2_inverse": True, "pessimiste": ps.tolist(), "optimiste": op.tolist()}
        ps, op = classer(g, pq, defaut, q_frac=0.05, p_frac=0.15, **kw)
        grille[cle_grille(defaut, None, (), config=cle, qp=(0.05, 0.15))] = {"config": cle, "lambda": defaut, "veto": None, "opp2_inverse": False, "q_frac": 0.05, "p_frac": 0.15, "pessimiste": ps.tolist(), "optimiste": op.tolist()}
    return grille


def main():
    profils_json = json.loads((DONNEES / "profils_france.json").read_text(encoding="utf-8"))
    calibrage = json.loads((DONNEES / "calibrage_france.json").read_text(encoding="utf-8"))
    communes, g = charger_communes()
    ajouter_calibrages_corses(calibrage, profils_json)            # repères corses : calibrés ici, sur les 360 communes (pas dans calibrage_france.json)

    dimension_de = {k: d for d, ks in DIMENSIONS.items() for k in ks}
    criteres = [{
        "cle": k, "indicateur": "Indicateur_" + k, "nom": NOMS[k][0], "capacite": NOMS[k][1], "dimension": dimension_de[k], "poids": float(POIDS[i]), "sens": 1,
        "provenance": profils_json["profils"][k]["provenance"],
    } for i, k in enumerate(INDICATEURS)]
    ordre = [CONFIG_CORSE, CONFIG_FRANCE] + [c for c in CONFIGURATIONS if c not in (CONFIG_CORSE, CONFIG_FRANCE)]          # les deux référentiels d'abord, puis les analyses de sensibilité
    configurations = {cle: configuration_json(cle, profils_json, calibrage) for cle in ordre}
    for nom, r in REFERENTIELS.items():
        configurations[r["configuration"]]["referentiel"] = nom
    parametres = {
        "version": 3,
        "description": "Paramètres de l'onglet ELECTRE TRI. Deux référentiels au choix : « par rapport à la Corse » (par défaut : percentiles 30-50-70 des 360 communes corses, poids de Betti de l'indice, "
                       "lambda calé sur la Corse) et « par rapport à la France » (percentiles 20-50-80 de la France métropolitaine, poids de Betti France P1-P99, lambda calé sur la France). "
                       "Les autres configurations sont des analyses de sensibilité. Généré par Code/Python/construire_electre_tri.py.",
        "genere_a_partir_de": "Données/electre_tri/profils_france.json et calibrage_france.json (repères nationaux) ; data_scores_0_10.json (repères corses)",
        "configuration_defaut": CONFIG_DEFAUT, "referentiels": REFERENTIELS, "configurations": configurations,
        "criteres": criteres, "classes": CLASSES,
        "profils_calcules_le": profils_json["calcule_le"], "population_de_reference": profils_json["population_de_reference"],
    }
    (WEB / "electre_tri_parametres.json").write_text(json.dumps(parametres, indent=1, ensure_ascii=False), encoding="utf-8")

    # référence Python pour les tests du JavaScript : grille de paramètres sur les 360 communes
    grille = grille_reference(g, profils_json, calibrage, communes)
    pq = profils_json["profils"]
    stab, modale = stabilite(g, pq, **options_configuration("quartiles_bruts", profils_json))
    stab_config = {}
    for cle in CONFIGURATIONS:
        s, m = stabilite(valeurs_config(g, communes, cle), pq, config=configurations[cle]["robustesse"], **options_complet(cle, profils_json))
        stab_config[cle] = {"config": configurations[cle]["robustesse"], "mediane": float(np.median(s)), "part_au_moins_80_pct": float((s >= 0.8).mean()), "classe_modale": m.tolist()}
    reference = {
        "description": "Classes ELECTRE TRI des 360 communes (ordre alphabétique des noms) calculées par construire_electre_tri.py (numpy), pour une grille de lambda, de veto et de sens d'Opp2 et pour trois configurations "
                       "(les jeux sans champ « config » sont ceux de la version précédente, quartiles_bruts). Sert à vérifier l'implémentation JavaScript.",
        "communes": communes, "grille": grille,
        "stabilite": {"config": ROBUSTESSE, "mediane": float(np.median(stab)), "part_au_moins_80_pct": float((stab >= 0.8).mean()), "classe_modale": modale.tolist()},
        "stabilite_configurations": stab_config,
    }
    FIXTURES.mkdir(parents=True, exist_ok=True)
    (FIXTURES / "electre_tri_reference.json").write_text(json.dumps(reference, ensure_ascii=False), encoding="utf-8")
    for cle in CONFIGURATIONS:
        lam = configurations[cle]["lambda"]["defaut"]
        ps, op = classer(valeurs_config(g, communes, cle), pq, lam, **options_complet(cle, profils_json))
        print(f"{cle:<16} lambda = {lam:.2f} : pessimiste {np.bincount(ps, minlength=4).tolist()}, optimiste {np.bincount(op, minlength=4).tolist()}, "
              f"incomparables {int((ps != op).sum())} ; stabilité médiane {stab_config[cle]['mediane']:.2f}")
    print("écrit :", WEB / "electre_tri_parametres.json", "et", FIXTURES / "electre_tri_reference.json")


if __name__ == "__main__":
    sys.exit(main())
