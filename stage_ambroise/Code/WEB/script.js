// Chemin de base pour les fichiers - détecte automatiquement selon l'environnement
// Détection intelligente basée sur l'URL actuelle
let BASE_PATH;
if (window.location.hostname.includes('github.io')) {
  // GitHub Pages : outil.html à la racine
  BASE_PATH = 'stage_ambroise/Code/WEB/';
} else if (window.location.pathname.includes('/Code/WEB/')) {
  // Local : index.html dans Code/WEB/
  BASE_PATH = '';
} else {
  // Local : outil.html à la racine du projet
  BASE_PATH = 'stage_ambroise/Code/WEB/';
}
console.log('🔍 BASE_PATH détecté:', BASE_PATH, '| URL:', window.location.href);

let data_indicateursOriginaux = {}
    let indiceFinale = {}
    let scoresParCommune = {}
    let indicateursCommune = {}
    let communeJson = {}
    let modeCalculPk = 'betti'; // toujours 'betti' dans cette version (plus de bascule)
    let scoresParCommuneRaw01 = {}; // scores 0-1 (pour calcul p_k Betti)
    // Référence figée sur les données d'origine : modifier une commune via les sliders ne déplace pas les autres
    let indicateursOrigine = {}  // indicateurs bruts d'origine (jamais modifiés)
    let bornesRef = null         // {min, max} par indicateur
    let bornesScoresRef = null   // {min, max} par Score_* (0-1)
    let refParModePk = {}        // {pk, min, max, jenks} par mode p_k
    let sousComposantesOrigine = {}  // sous-composantes brutes d'origine, par commune puis indicateur
    let sousComposantesCommune = {}  // sous-composantes courantes (modifiées via les sliders)
    let bornesSousComp = {}          // {min, max} figés par indicateur puis sous-composante
    let brouillonSousComp = null     // sous-composantes en cours d'édition dans le panneau commune
    let routesNationales = null  // GeoJSON des routes nationales, affichées sur les quatre cartes

// Définition de chaque indicateur (bouton « ? Définition »)
const DESCRIPTIONS_INDICATEURS = {
  Indicateur_Opp1: "Avoir une bonne éducation. Niveau de diplôme moyen des personnes de 18 ans ou plus non scolarisées, sur une échelle de 1 à 7 : 1 aucun diplôme ou CEP, 2 brevet, 3 CAP-BEP, 4 baccalauréat, 5 bac + 2, 6 bac + 3 ou 4, 7 bac + 5 ou plus. Source : INSEE, recensement 2023. Les petites communes ont peu d'habitants concernés : leur valeur est plus incertaine.",
  Indicateur_Opp2: "Mesure la diversité sociale : moyenne de la diversité de nuit (résidents, 8 catégories socioprofessionnelles) et de jour (actifs à leur commune de travail et retraités, 7 catégories), chacune égale à 1 moins l'indice de Theil rapporté à son maximum. Plus la valeur est élevée (maximum 1), plus la population est diversifiée. Source : INSEE, recensement 2023.",
  Indicateur_Opp3: "Avoir les moyens de mobilité. Moyenne de trois termes, entre 0 et 1 : la part des ménages avec au moins une voiture ; 1 si la commune a au moins un arrêt de car interurbain ou une gare (0 sinon) ; 1 si elle a un réseau de bus urbain régulier (Ajaccio, Bastia, Porto-Vecchio, L'Île-Rousse ; 0 sinon). Sources : INSEE, recensement 2023 ; arrêts de transport (transport.data.gouv.fr, 2026).",
  Indicateur_Opp4: "Avoir accès aux TIC. Moyenne de la part de la population couverte en 4G (au moins un opérateur), de la part des locaux éligibles à un débit d'au moins 30 Mbit/s et de la part des locaux raccordables à la fibre. Source : ARCEP, T4 2024 (4G : couvertures théoriques des quatre opérateurs croisées avec la grille de population Filosofi de l'INSEE, 2021 ; débit et fibre : « Ma connexion internet »).",
  Indicateur_Cho1: "Ne pas être discriminé. exp(− part de la population vivant en quartier prioritaire de la politique de la ville), part entre 0 et 1 ; 1 si aucune. Source : INSEE, population municipale en QPV 2024 (au 1er janvier 2020) rapportée à la population municipale 2020.",
  Indicateur_Cho2: "Avoir les moyens d'influencer les décisions politiques. Part des Français de 18 ans et plus (proxy des personnes ayant le droit de vote) parmi la population de 16 ans et plus (personnes en âge de travailler), définition du guide BRRISE (Bourdeau-Lepage, 2020). Source : INSEE, recensement 2023.",
  Indicateur_Vec1: "Avoir un revenu décent. Revenu fiscal moyen par foyer fiscal de la commune (revenu fiscal de référence total divisé par le nombre de foyers fiscaux). Source : DGFiP, revenus 2024 ; pour les communes sous secret statistique, moyenne du département.",
  Indicateur_Vec2: "Avoir un logement décent. Moyenne de la densité d'occupation (personnes par pièce) et de la part de maisons dans les résidences principales. Source : INSEE, recensement 2023.",
  Indicateur_Vec3: "Stabilité de l'emploi. Statuts d'emploi pondérés : chômeurs 0, autres contrats (CDD, intérim, emplois aidés, apprentis) 0,5, CDI, fonctionnaires et non-salariés 1. Source : INSEE, recensement 2023.",
  Indicateur_Vec4: "Être proche des services. Nombre de services de vie courante (base permanente des équipements 2024) accessibles en moins de 20 minutes en voiture. Source : INSEE, base permanente des équipements 2024 ; temps de trajet calculés avec OSRM sur OpenStreetMap (2025)."
};

    // Une carte, une couche de communes et une légende par onglet : oppchovec, opp, cho, vec
    let cartes = {};
    let geojsonLayers = {};
    let legendControls = {};
    let communeLayers = {};  // Format: { 'mapType': { 'CommuneName': layer } }
    let comparaisonEnCours = null;
    let Dejasurligner = [];
    let isSyncing = false;  // Flag pour éviter les boucles infinies de synchronisation


// Seuils de Jenks - seront chargés dynamiquement depuis seuils_jenks.json
let seuilsJenks = {
    oppchovec: [0, 3.36, 4.76, 6.00, 7.42, 10],  // 5 classes - valeurs par défaut basées sur Jenks
    opp: [0, 3.54, 4.87, 6.06, 7.31, 10],
    cho: [0, 5.23, 7.31, 8.43, 9.30, 10],
    vec: [0, 2.61, 3.96, 5.24, 7.30, 10]
};

// Palette de couleurs (5 classes) - Bleu clair vers Violet (inversé pour valeurs croissantes)
const colorsJenks = ["#bbdefb", "#64b5f6", "#9c27b0", "#7b1fa2", "#4a148c"];

// Coordonnées des villes principales de Corse avec positions des labels
const villesPrincipales = [
    { nom: "Ajaccio", lat: 41.9267, lng: 8.7369, labelOffset: { lat: -0.15, lng: -0.25 } },
    { nom: "Bastia", lat: 42.7028, lng: 9.4503, labelOffset: { lat: 0.15, lng: 0.20 } },
    { nom: "Corte", lat: 42.3063, lng: 9.1508, labelOffset: { lat: 0.0, lng: 0.70 } },
    { nom: "Porto-Vecchio", lat: 41.5914, lng: 9.2795, labelOffset: { lat: 0.0, lng: 0.30 } },
    { nom: "Calvi", lat: 42.5677, lng: 8.7575, labelOffset: { lat: 0.15, lng: -0.25 } }
];

// Fonction pour ajouter les marqueurs des villes principales avec lignes de repère
function ajouterVillesPrincipales(carte) {
    // Créer un pane pour les lignes pointillées (arrière-plan)
    const lignesPaneName = 'villesLignesPane';
    if (!carte.getPane(lignesPaneName)) {
        const pane = carte.createPane(lignesPaneName);
        pane.style.zIndex = 490; // Entre les routes (450) et les labels de villes (500)
    }

    // Créer un pane pour les villes avec z-index élevé (au-dessus des routes et des lignes)
    const villesPaneName = 'villesPane';
    if (!carte.getPane(villesPaneName)) {
        const pane = carte.createPane(villesPaneName);
        pane.style.zIndex = 500; // Au-dessus des routes (450) et des lignes (490)
    }

    villesPrincipales.forEach(ville => {
        const posVille = [ville.lat, ville.lng];
        const posLabel = [ville.lat + ville.labelOffset.lat, ville.lng + ville.labelOffset.lng];

        // Créer une ligne de repère (leader line) entre le point et le label
        // Utiliser le pane des lignes pour qu'elles soient en arrière-plan
        L.polyline([posVille, posLabel], {
            color: '#000000',
            weight: 1,
            opacity: 0.6,
            dashArray: '3, 3',  // Ligne pointillée
            pane: lignesPaneName
        }).addTo(carte);

        // Créer un marqueur personnalisé (point noir)
        L.circleMarker(posVille, {
            radius: 5,
            fillColor: "#000000",
            color: "#ffffff",
            weight: 2,
            opacity: 1,
            fillOpacity: 1,
            pane: villesPaneName
        }).addTo(carte);

        // Ajouter le label du nom de la ville à la position décalée
        L.marker(posLabel, {
            icon: L.divIcon({
                className: 'ville-label',
                html: `<div style="
                    font-weight: bold;
                    font-size: 13px;
                    color: #000;
                    background-color: rgba(255, 255, 255, 0.85);
                    padding: 3px 8px;
                    border: 1px solid #000;
                    border-radius: 3px;
                    white-space: nowrap;
                ">${ville.nom}</div>`,
                iconSize: [100, 20],
                iconAnchor: [50, 10]  // Centrer le label
            }),
            pane: villesPaneName
        }).addTo(carte);
    });
}

// Millésime de la carte principale, en haut au centre de la carte (un repère bien visible : l'année des données)
const MILLESIME_CARTE_PRINCIPALE = '2024';
function ajouterMillesime(carte) {
    const conteneur = carte.getContainer();
    if (conteneur.querySelector('.millesime-carte')) return;
    const div = L.DomUtil.create('div', 'millesime-carte', conteneur);
    div.tabIndex = 0;                                             // la bulle s'ouvre aussi au clavier
    div.setAttribute('aria-describedby', 'millesime-carte-info');
    div.append(MILLESIME_CARTE_PRINCIPALE);
    const bulle = L.DomUtil.create('span', 'millesime-info', div);
    bulle.id = 'millesime-carte-info';
    bulle.setAttribute('role', 'tooltip');
    bulle.textContent = "Millésime de la carte : sources officielles de 2023 à 2025 (recensement 2023, ARCEP et équipements 2024, revenus 2024). La provenance et l'année de chaque indicateur sont derrière le bouton « ? Définition » de l'indicateur.";
    L.DomEvent.disableClickPropagation(div);
}

// Fonction pour ajouter une rose des vents
function ajouterRoseDesVents(carte) {
    const roseControl = L.control({ position: 'topleft' });

    roseControl.onAdd = function() {
        const div = L.DomUtil.create('div', 'rose-des-vents');
        div.innerHTML = `
            <svg width="80" height="80" viewBox="0 0 80 80" style="background: rgba(255,255,255,0.9); border-radius: 50%; padding: 5px; box-shadow: 0 2px 5px rgba(0,0,0,0.2);">
                <!-- Cercle extérieur -->
                <circle cx="40" cy="40" r="35" fill="none" stroke="#333" stroke-width="1"/>
                <!-- Flèche Nord (rouge) -->
                <polygon points="40,10 45,35 40,30 35,35" fill="#d73027" stroke="#000" stroke-width="0.5"/>
                <!-- Flèche Sud -->
                <polygon points="40,70 35,45 40,50 45,45" fill="#333" stroke="#000" stroke-width="0.5"/>
                <!-- Flèche Est -->
                <polygon points="70,40 45,35 50,40 45,45" fill="#666" stroke="#000" stroke-width="0.5"/>
                <!-- Flèche Ouest -->
                <polygon points="10,40 35,45 30,40 35,35" fill="#666" stroke="#000" stroke-width="0.5"/>
                <!-- Lettres N, S, E, O -->
                <text x="40" y="8" text-anchor="middle" font-size="10" font-weight="bold" fill="#d73027">N</text>
                <text x="40" y="76" text-anchor="middle" font-size="8" font-weight="bold" fill="#333">S</text>
                <text x="73" y="43" text-anchor="middle" font-size="8" font-weight="bold" fill="#333">E</text>
                <text x="7" y="43" text-anchor="middle" font-size="8" font-weight="bold" fill="#333">O</text>
            </svg>
        `;
        return div;
    };

    roseControl.addTo(carte);
}

// Distance ronde (1, 2 ou 5 × 10^n km) dont la barre mesure au plus ~120 px au zoom courant
function distanceRondeKm(kmParPx, pxMax = 120) {
    const brut = kmParPx * pxMax;
    const p = Math.pow(10, Math.floor(Math.log10(brut)));
    const r = brut / p;
    return (r >= 5 ? 5 : r >= 2 ? 2 : 1) * p;
}
function libelleDistance(km) {
    return km >= 1 ? `${km} km` : `${Math.round(km * 1000)} m`;
}

// Barre d'échelle — style identique au contrôle Leaflet natif ; la distance affichée suit le zoom (50 km sur la vue d'ensemble)
function ajouterEchelle50km(carte) {
    const ctrl = L.control({ position: 'bottomleft' });
    ctrl.onAdd = function(map) {
        const container = L.DomUtil.create('div', 'leaflet-control-scale');
        const line = L.DomUtil.create('div', 'leaflet-control-scale-line', container);
        function update() {
            const c = map.getCenter();
            const p1 = map.latLngToContainerPoint(L.latLng(c.lat, c.lng - 0.5));
            const p2 = map.latLngToContainerPoint(L.latLng(c.lat, c.lng + 0.5));
            const pxPerDeg = Math.abs(p2.x - p1.x);
            const kmPerDeg = 111.32 * Math.cos(c.lat * Math.PI / 180);
            if (!pxPerDeg) return;
            const km = distanceRondeKm(kmPerDeg / pxPerDeg);
            line.style.width = Math.max(20, Math.round(km * pxPerDeg / kmPerDeg)) + 'px';
            line.innerHTML = libelleDistance(km);
        }
        map.on('zoomend moveend', update);
        setTimeout(update, 50);
        L.DomEvent.disableClickPropagation(container);
        return container;
    };
    ctrl.addTo(carte);
}

// Fonction pour ajouter le copyright
function ajouterCopyright(carte) {
    const mapContainer = carte.getContainer();
    const copyrightControl = L.control({ position: 'bottomleft' });

    copyrightControl.onAdd = function() {
        const div = L.DomUtil.create('div', 'copyright-control');
        div.style.cssText = `
            background: rgba(255, 255, 255, 0.9);
            padding: 6px 10px;
            border-radius: 4px;
            box-shadow: 0 2px 5px rgba(0,0,0,0.2);
            font-size: 9px;
            color: #666;
            font-family: Arial, sans-serif;
            line-height: 1.3;
            text-align: center;
        `;
        div.innerHTML = '© Ghinevra COMITI, Lise BOURDEAU-LEPAGE 2025 — Tous droits réservés';
        return div;
    };

    copyrightControl.addTo(carte);

    // Repositionner uniquement le copyright au centre après ajout
    setTimeout(() => {
        const copyrightDiv = mapContainer.querySelector('.copyright-control');
        if (copyrightDiv) {
            // Trouver le conteneur parent leaflet-bottom leaflet-left
            const bottomLeftContainer = copyrightDiv.closest('.leaflet-bottom.leaflet-left');
            if (bottomLeftContainer) {
                // Créer un nouveau conteneur pour le copyright centré (décalé de 60px vers la gauche)
                const centerContainer = document.createElement('div');
                centerContainer.className = 'leaflet-bottom leaflet-center';
                centerContainer.style.cssText = `
                    position: absolute;
                    left: 50%;
                    transform: translateX(calc(-50% - 60px));
                    bottom: 0;
                    pointer-events: none;
                `;

                // Déplacer le copyright dans ce nouveau conteneur
                centerContainer.appendChild(copyrightDiv);
                copyrightDiv.style.pointerEvents = 'auto';

                // Ajouter le conteneur centré à la carte
                mapContainer.querySelector('.leaflet-control-container').appendChild(centerContainer);
            }
        }
    }, 100);
}

// Fonctions pour gérer l'affichage des descriptions d'indicateurs
function toggleIndicatorInfo(event, indicatorId) {
    event.preventDefault();
    event.stopPropagation();

    // Pour les indicateurs dans la comparaison, on utilise une ligne de tableau
    if (indicatorId.includes('_comp')) {
        const infoRow = document.getElementById(`info-row-${indicatorId}`);
        if (infoRow) {
            const isHidden = infoRow.style.display === 'none';
            infoRow.style.display = isHidden ? 'table-row' : 'none';
        }
    } else {
        // Pour les indicateurs normaux, on utilise un div
        const infoBox = document.getElementById(`info-${indicatorId}`);
        if (infoBox) {
            const isHidden = infoBox.style.display === 'none';
            infoBox.style.display = isHidden ? 'block' : 'none';
        }
    }
    const ouvert = indicatorId.includes('_comp')
        ? document.getElementById(`info-row-${indicatorId}`)?.style.display !== 'none'
        : document.getElementById(`info-${indicatorId}`)?.style.display !== 'none';
    majBoutonsDefinition(indicatorId, ouvert);
}

// État du bouton « ? Définition » (ouvert / fermé) : couleur inversée quand la définition est affichée
function majBoutonsDefinition(indicatorId, ouvert) {
    document.querySelectorAll(`.info-button[onclick*="'${indicatorId}'"]`).forEach(b => b.setAttribute('aria-expanded', String(ouvert)));
}

function closeIndicatorInfo(indicatorId) {
    // Pour les indicateurs dans la comparaison
    if (indicatorId.includes('_comp')) {
        const infoRow = document.getElementById(`info-row-${indicatorId}`);
        if (infoRow) {
            infoRow.style.display = 'none';
        }
    } else {
        // Pour les indicateurs normaux
        const infoBox = document.getElementById(`info-${indicatorId}`);
        if (infoBox) {
            infoBox.style.display = 'none';
        }
    }
    majBoutonsDefinition(indicatorId, false);
}

// Fonction pour ajouter un bouton de téléchargement d'image
function ajouterBoutonTelechargement(carte, mapType) {
    const downloadControl = L.control({ position: 'topright' });

    const jenksTypes = ['oppchovec', 'opp', 'cho', 'vec'];

    downloadControl.onAdd = function() {
        const div = L.DomUtil.create('div', 'leaflet-bar leaflet-control download-button-control');

        // Bouton PNG
        const btnPng = L.DomUtil.create('a', '', div);
        btnPng.innerHTML = '📷';
        btnPng.href = '#';
        btnPng.title = 'Télécharger la carte en PNG';
        btnPng.style.cssText = 'width:30px;height:30px;line-height:30px;text-align:center;text-decoration:none;font-size:18px;background:white;cursor:pointer;display:block;';
        L.DomEvent.on(btnPng, 'click', function(e) {
            L.DomEvent.preventDefault(e);
            telechargerCarte(carte, mapType);
        });

        // Bouton GeoJSON (uniquement pour les cartes Jenks)
        if (jenksTypes.includes(mapType)) {
            const btnGeo = L.DomUtil.create('a', '', div);
            btnGeo.innerHTML = '⬇️';
            btnGeo.href = '#';
            btnGeo.title = 'Exporter en GeoJSON (avec classes Jenks)';
            btnGeo.style.cssText = 'width:30px;height:30px;line-height:30px;text-align:center;text-decoration:none;font-size:16px;background:white;cursor:pointer;display:block;border-top:1px solid #ccc;';
            L.DomEvent.on(btnGeo, 'click', function(e) {
                L.DomEvent.preventDefault(e);
                exporterGeoJSONAvecJenks(mapType);
            });
        }

        return div;
    };

    downloadControl.addTo(carte);
}

// Exporter le GeoJSON enrichi avec les classes Jenks
function exporterGeoJSONAvecJenks(type) {
    const geoUnitesExport = (typeof geoUnites === 'function') ? geoUnites() : communeJson;
    if (!geoUnitesExport || !geoUnitesExport.features) {
        alert("GeoJSON des communes non chargé.");
        return;
    }

    const titres = { oppchovec: 'OppChoVec', opp: 'Score_Opp', cho: 'Score_Cho', vec: 'Score_Vec' };
    const seuils = seuilsJenks[type];
    const labels = genererLabelsJenks(seuils);

    // Récupérer le bon dictionnaire de valeurs
    const getValeur = (commune) => {
        if (type === 'oppchovec') return indiceFinale[commune];
        const key = type === 'opp' ? 'Score_Opp' : type === 'cho' ? 'Score_Cho' : 'Score_Vec';
        return scoresParCommune[commune] ? scoresParCommune[commune][key] : undefined;
    };

    // Enrichir les features
    const features = geoUnitesExport.features.map(f => {
        const nom = f.properties.nom;
        const valeur = getValeur(nom);
        const classe = classeJenks(valeur, seuils);
        return {
            ...f,
            properties: {
                ...f.properties,
                valeur: valeur !== undefined ? parseFloat(valeur.toFixed(4)) : null,
                classe_jenks: classe,
                label_jenks: classe ? labels[classe - 1] : null,
                couleur_jenks: classe ? colorsJenks[classe - 1] : '#ccc'
            }
        };
    });

    const geojson = {
        type: 'FeatureCollection',
        metadata: {
            indicateur: titres[type],
            date_export: new Date().toISOString().slice(0, 10),
            methode_classification: 'Jenks Natural Breaks',
            seuils_jenks: seuils.map(s => parseFloat(s.toFixed(4))),
            classes: colorsJenks.map((couleur, i) => ({
                classe: i + 1,
                label: labels[i],
                couleur
            }))
        },
        features
    };

    const blob = new Blob([JSON.stringify(geojson, null, 2)], { type: 'application/geo+json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `carte_${type}_jenks_${new Date().toISOString().slice(0, 10)}.geojson`;
    a.click();
    URL.revokeObjectURL(url);
}

// Recadre une image en supprimant les bords blancs (marge de 20 px) ; renvoie un JPEG
function recadrerImageBlancs(dataUrl) {
    return new Promise((resolve, reject) => {
        const img = new Image();
        img.onerror = reject;
        img.onload = function() {
            const { width: l, height: h } = img, marge = 20;
            const toile = (largeur, hauteur) => {
                const c = document.createElement('canvas');
                c.width = largeur; c.height = hauteur;
                return c;
            };
            const source = toile(l, h), ctx = source.getContext('2d');
            ctx.drawImage(img, 0, 0);
            const data = ctx.getImageData(0, 0, l, h).data;
            const blanc = (x, y) => { const k = (y * l + x) * 4; return data[k] >= 250 && data[k + 1] >= 250 && data[k + 2] >= 250; };
            const ligneVide = y => { for (let x = 0; x < l; x++) if (!blanc(x, y)) return false; return true; };
            const colonneVide = x => { for (let y = 0; y < h; y++) if (!blanc(x, y)) return false; return true; };
            // [début, fin] de la partie non vide le long d'un axe ; tout si l'image est vide
            const bornes = (n, vide) => {
                let a = 0, b = n - 1;
                while (a < n && vide(a)) a++;
                if (a === n) return [0, n];
                while (vide(b)) b--;
                return [Math.max(0, a - marge), Math.min(n, b + marge)];
            };
            const [haut, bas] = bornes(h, ligneVide), [gauche, droite] = bornes(l, colonneVide);
            const cible = toile(droite - gauche, bas - haut), ctxCible = cible.getContext('2d');
            ctxCible.fillStyle = '#ffffff';          // le JPEG ne gère pas la transparence
            ctxCible.fillRect(0, 0, cible.width, cible.height);
            ctxCible.drawImage(source, gauche, haut, cible.width, cible.height, 0, 0, cible.width, cible.height);
            resolve(cible.toDataURL('image/jpeg', 0.95));
        };
        img.src = dataUrl;
    });
}

// Télécharge la carte en image (JPEG, 300 DPI) ; les contrôles masqués ou déplacés le temps de la capture sont remis en place à la fin
async function telechargerCarte(carte, mapType) {
    const conteneur = carte.getContainer();
    const retouches = [];         // [élément, propriété, valeur d'origine]
    const styler = (el, propriete, valeur) => {
        if (!el) return;
        retouches.push([el, propriete, el.style[propriete]]);
        el.style[propriete] = valeur;
    };
    try {
        styler(conteneur.querySelector('.leaflet-control-zoom'), 'display', 'none');
        styler(conteneur.querySelector('.download-button-control'), 'display', 'none');
        styler(conteneur.querySelector('.rose-des-vents'), 'left', '120px');
        styler(conteneur.querySelector('.leaflet-control-scale'), 'left', '120px');
        conteneur.querySelectorAll('.leaflet-bottom.leaflet-right .leaflet-control').forEach(l => styler(l, 'right', '80px'));
        await new Promise(resolve => setTimeout(resolve, 300));          // le temps que les changements soient appliqués

        const echelle = 3.125;         // 96 DPI × 3,125 = 300 DPI
        const dataUrl = await domtoimage.toPng(conteneur, {
            quality: 1,
            bgcolor: '#ffffff',
            width: conteneur.offsetWidth * echelle,
            height: conteneur.offsetHeight * echelle,
            style: { transform: `scale(${echelle})`, transformOrigin: 'top left', width: conteneur.offsetWidth + 'px', height: conteneur.offsetHeight + 'px' }
        });
        const link = document.createElement('a');
        link.download = `carte_${mapType}_${new Date().toISOString().slice(0, 10)}.jpg`;
        link.href = await recadrerImageBlancs(dataUrl);
        link.click();
    } catch (error) {
        console.error('❌ Erreur lors du téléchargement de la carte:', error);
        alert('Erreur lors de la génération de l\'image. Veuillez réessayer.');
    } finally {
        retouches.forEach(([el, propriete, valeur]) => { el.style[propriete] = valeur; });
    }
}

// Routes nationales (les seules affichées)
async function chargerReseauRoutier() {
    try {
        const response = await fetch(BASE_PATH + 'routes_nationales.geojson');
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        routesNationales = await response.json();
    } catch (error) {
        console.error('❌ Erreur lors du chargement du réseau routier:', error);
    }
}

// Pose les routes nationales sur une carte
function ajouterReseauRoutier(carte) {
    if (!routesNationales) {
        console.warn('Réseau routier non chargé');
        return;
    }
    carte.createPane('routesPane').style.zIndex = 450;       // au-dessus des communes (400), sous les marqueurs (600)
    L.geoJSON(routesNationales, {
        pane: 'routesPane',
        style: { color: '#ff0000', weight: 2, opacity: 0.7 },
        onEachFeature: (feature, layer) => {
            const champs = [['num_route', 'Route'], ['class_adm', 'Classification'], ['toponyme', 'Nom']].filter(([c]) => feature.properties && feature.properties[c]);
            layer.bindPopup('<div style="font-family: Arial, sans-serif;">' + champs.map(([c, nom]) => `<strong>${nom}:</strong> ${feature.properties[c]}<br>`).join('') + '</div>');
        }
    }).addTo(carte);
}

// Classe de Jenks d'une valeur : 1 (la plus basse) à seuils.length - 1 ; null si la valeur manque. Un seuil appartient à la classe qu'il termine.
function classeJenks(valeur, seuils) {
    if (valeur === undefined || valeur === null || isNaN(valeur)) return null;
    for (let i = 1; i < seuils.length - 1; i++) {
        if (valeur <= seuils[i]) return i;
    }
    return seuils.length - 1;
}

// Fonction pour générer dynamiquement les labels depuis les seuils
function genererLabelsJenks(seuils) {
    const nbClasses = seuils.length - 1;

    if (nbClasses < 3) {
        console.warn("Nombre de classes insuffisant:", nbClasses);
        return Array(nbClasses).fill(0).map((_, i) => `Classe ${i + 1}`);
    }

    const labels = [];

    // Première classe: ≤ seuil[1]
    labels.push(`≤ ${seuils[1].toFixed(2)}`);

    // Classes intermédiaires: seuil[i] - seuil[i+1]
    for (let i = 1; i < seuils.length - 2; i++) {
        labels.push(`${seuils[i].toFixed(2)} - ${seuils[i + 1].toFixed(2)}`);
    }

    // Dernière classe: > seuil[n-2]
    labels.push(`> ${seuils[seuils.length - 2].toFixed(2)}`);

    return labels;
}

// Fonction pour charger les seuils Jenks depuis le fichier JSON
async function chargerSeuilsJenks() {
    try {
        const response = await fetch(BASE_PATH + 'seuils_jenks_optimal_gvf.json');
        if (!response.ok) {
            throw new Error(`Erreur HTTP: ${response.status}`);
        }

        const data = await response.json();

        // Extraire les breaks (seuils) depuis le format GVF
        // Format: {breaks: [s1, s2, ...], gvf: 0.xx, nb_classes: N}
        // Ajouter 0 au début et max à la fin pour avoir [min, s1, s2, ..., max]

        const addMinMax = (breaks, maxVal = 10) => {
            if (!breaks || !Array.isArray(breaks)) return null;
            return [0, ...breaks, maxVal];
        };

        seuilsJenks = {
            oppchovec: addMinMax(data.OppChoVec_0_10?.breaks, 10),
            opp: addMinMax(data.Score_Opp_0_10?.breaks, 10),
            cho: addMinMax(data.Score_Cho_0_10?.breaks, 10),
            vec: addMinMax(data.Score_Vec_0_10?.breaks, 10)
        };

        console.log("✅ Seuils Jenks optimaux (GVF) chargés");
        console.log(`  OppChoVec: ${seuilsJenks.oppchovec?.length - 1 || 0} classes (GVF=${data.OppChoVec_0_10?.gvf?.toFixed(3)})`);
        console.log(`  Score_Opp: ${seuilsJenks.opp?.length - 1 || 0} classes (GVF=${data.Score_Opp_0_10?.gvf?.toFixed(3)})`);
        console.log(`  Score_Cho: ${seuilsJenks.cho?.length - 1 || 0} classes (GVF=${data.Score_Cho_0_10?.gvf?.toFixed(3)})`);
        console.log(`  Score_Vec: ${seuilsJenks.vec?.length - 1 || 0} classes (GVF=${data.Score_Vec_0_10?.gvf?.toFixed(3)})`);

        return true;
    } catch (error) {
        console.error("Erreur lors du chargement de seuils_jenks_optimal_gvf.json:", error);
        console.warn("⚠ Utilisation des seuils par défaut (7 classes)");
        return false;
    }
}

// Fonction pour créer/mettre à jour une carte spécifique
function afficherCarteUnique(mapId, type, geojsonData, indicateursDict, titre) {
    // Initialiser la carte si elle n'existe pas
    if (!cartes[type]) {
        cartes[type] = L.map(mapId, {
            center: [42.0396, 9.0129],
            zoom: 8,
            zoomControl: true,
            attributionControl: false,
            zoomSnap: 0.1,       // Permet des zooms très fins par dixièmes
            zoomDelta: 0.1       // Incrément de zoom très fin pour les boutons +/-
        });

        // Fond blanc au lieu de la carte OpenStreetMap
        cartes[type].getContainer().style.backgroundColor = '#ffffff';

        // Synchroniser le zoom et le centre avec les autres cartes (isSyncing évite les boucles)
        cartes[type].on('zoomend moveend', function() {
            if (isSyncing) return;
            isSyncing = true;
            for (const autre in cartes) {
                if (autre !== type) cartes[autre].setView(cartes[type].getCenter(), cartes[type].getZoom(), { animate: false });
            }
            setTimeout(() => { isSyncing = false; }, 100);
        });

        // Décor, posé une seule fois : routes, villes principales, rose des vents, millésime (carte principale), copyright, téléchargement
        ajouterReseauRoutier(cartes[type]);
        ajouterVillesPrincipales(cartes[type]);
        ajouterRoseDesVents(cartes[type]);
        if (type === 'oppchovec') ajouterMillesime(cartes[type]);
        ajouterCopyright(cartes[type]);
        ajouterBoutonTelechargement(cartes[type], type);

        // Barre d'échelle fixe à 50 km
        ajouterEchelle50km(cartes[type]);

        // Améliorer le style de l'échelle pour la rendre plus visible
        setTimeout(() => {
            const scaleElement = cartes[type].getContainer().querySelector('.leaflet-control-scale');
            if (scaleElement) {
                scaleElement.style.backgroundColor = 'rgba(255, 255, 255, 0.9)';
                scaleElement.style.padding = '4px 8px';
                scaleElement.style.borderRadius = '4px';
                scaleElement.style.border = '2px solid #333';
                scaleElement.style.fontWeight = 'bold';
                scaleElement.style.fontSize = '13px';
                scaleElement.style.boxShadow = '0 2px 5px rgba(0,0,0,0.2)';
            }
        }, 100);
    }

    const seuils = seuilsJenks[type];

    const getColor = (value) => {
        const classe = classeJenks(value, seuils);
        return classe ? colorsJenks[classe - 1] : '#cccccc';
    };

    // Supprimer anciennes couches si existantes
    if (geojsonLayers[type]) {
        cartes[type].removeLayer(geojsonLayers[type]);
    }
    if (legendControls[type]) {
        cartes[type].removeControl(legendControls[type]);
    }

    communeLayers[type] = {};        // les unités changent avec l'échelle (communes / EPCI)

    // Créer la couche GeoJSON
    geojsonLayers[type] = L.geoJSON(geojsonData, {
        style: feature => {
            const name = feature.properties.nom;
            const val = indicateursDict[name];
            return {
                fillColor: getColor(val),
                color: "#000000",  // Contours noirs
                weight: 1,
                fillOpacity: 0.7
            };
        },
        onEachFeature: (feature, layer) => {
            const name = feature.properties.nom;
            const val = indicateursDict[name];
            // Sauvegarder chaque couche par type de carte et nom de commune
            communeLayers[type][name] = layer;
            layer.bindPopup(`<strong>${name}</strong><br>${titre}: ${val !== undefined ? val.toFixed(2) : 'N/A'}/10`);
            layer.bindTooltip(`${name} · ${val !== undefined ? val.toFixed(2).replace('.', ',') : '–'}`, { sticky: true, direction: 'top', className: 'infobulle-commune' });   // nom au survol, comme dans Comparer et Évolution
            layer.on('click', () => selectionnerCommuneDepuisCarte(name));       // le clic sélectionne aussi la commune dans la liste et affiche sa fiche
        }
    }).addTo(cartes[type]);

    // Ajouter une légende avec seuils de Jenks
    legendControls[type] = L.control({ position: 'bottomright' });

    legendControls[type].onAdd = function () {
        const div = L.DomUtil.create('div', 'info legend');
        // Ajouter un attribut pour identifier le type de carte
        div.setAttribute('data-carte-type', type);

        // Générer les labels dynamiquement depuis les seuils
        const labels = genererLabelsJenks(seuils);


        // Titre principal "Légende" en haut
        div.innerHTML += `<strong class="legende-titre-principal" style="font-size: 14px;">Légende</strong><br>`;
        div.innerHTML += `<hr style="margin: 8px 0; border: none; border-top: 1px solid #ddd;">`;

        // Sous-titre de la carte
        div.innerHTML += `<strong>${titre}${type === 'oppchovec' ? ` · ${MILLESIME_CARTE_PRINCIPALE}` : ''}</strong><br>`;
        div.innerHTML += `<small style="color: #666;">Échelle de 0 à 10</small><br><br>`;

        for (let i = 0; i < colorsJenks.length; i++) {
            div.innerHTML +=
                `<i style="background:${colorsJenks[i]}; width:18px; height:18px; display:inline-block; margin-right:5px;"></i> ` +
                `${labels[i]}<br>`;
        }

        // Ajouter un séparateur pour les traits
        div.innerHTML += `<hr style="margin: 10px 0; border: none; border-top: 1px solid #ddd;">`;

        // Routes principales
        div.innerHTML += `
            <div style="display: flex; align-items: center; margin: 5px 0;">
                <svg width="30" height="3" style="margin-right: 8px;">
                    <line x1="0" y1="1.5" x2="30" y2="1.5" stroke="#ff0000" stroke-width="2" opacity="0.7" />
                </svg>
                <span class="legende-routes" style="font-size: 11px;">Routes principales</span>
            </div>
        `;

        // Limites communales
        div.innerHTML += `
            <div style="display: flex; align-items: center; margin: 5px 0;">
                <svg width="30" height="2" style="margin-right: 8px;">
                    <line x1="0" y1="1" x2="30" y2="1" stroke="#333" stroke-width="1.5" />
                </svg>
                <span class="legende-limites" style="font-size: 11px;">${libelleLimites()}</span>
            </div>
        `;

        return div;
    };

    legendControls[type].addTo(cartes[type]);
}

// Fonction principale pour afficher toutes les cartes
function afficherToutesLesCartes(geojsonData, indiceFinal, scores) {
    // Extraire les scores Opp, Cho, Vec (normalisés 0-10)
    const scoresOpp = {};
    const scoresCho = {};
    const scoresVec = {};

    for (const commune in scores) {
        scoresOpp[commune] = scores[commune].Score_Opp;
        scoresCho[commune] = scores[commune].Score_Cho;
        scoresVec[commune] = scores[commune].Score_Vec;
    }

    afficherCarteUnique('map-oppchovec', 'oppchovec', geojsonData, indiceFinal, 'Score OppChoVec');
    afficherCarteUnique('map-opp', 'opp', geojsonData, scoresOpp, 'Score Opp');
    afficherCarteUnique('map-cho', 'cho', geojsonData, scoresCho, 'Score Cho');
    afficherCarteUnique('map-vec', 'vec', geojsonData, scoresVec, 'Score Vec');


}

// fonction pour surligner les contours d'une commune sur toutes les cartes
// Contour de la commune sélectionnée : jaune épais (le rouge se confondait avec les routes principales)
const COULEUR_SELECTION = "#ffcc00";
function surlignerCommune(nomCommune, couleur = "orange") {
    // Parcourir tous les types de cartes
    for (const mapType in communeLayers) {
        if (communeLayers[mapType] && communeLayers[mapType][nomCommune]) {
            const layer = communeLayers[mapType][nomCommune];
            layer.setStyle({
                color: couleur,
                weight: 4,
                fillOpacity: 0.7
            });
            layer.bringToFront();
        }
    }
    Dejasurligner.push(nomCommune)
}

// fonction pour réinitialiser le surlignement d'une commune sur toutes les cartes
function reinitialiserStyleCommune(nomCommune, indicateursDict) {
    // Parcourir tous les types de cartes
    for (const mapType in communeLayers) {
        if (communeLayers[mapType] && communeLayers[mapType][nomCommune]) {
            const layer = communeLayers[mapType][nomCommune];
            layer.setStyle({
                color: "#000000",  // Noir comme défini dans le style par défaut
                weight: 1,
                fillOpacity: 0.7
            });
        }
    }
}

async function chargerFichiersAutomatiquement() {
  try {
    console.log("🔄 Chargement automatique des fichiers...");

    // 1. Charger les seuils Jenks et le réseau routier en parallèle
    await Promise.all([
      chargerSeuilsJenks(),
      chargerReseauRoutier()
    ]);

    // 2. Chargement en parallèle des fichiers JSON et GeoJSON
    const geojsonPath = BASE_PATH.replace('Code/WEB/', 'Données/');
    const [responseJson, responseGeo] = await Promise.all([
      fetch(BASE_PATH + 'data_scores_0_10.json'),
      fetch(geojsonPath + 'Commune_Corse.geojson')
    ]);

    if (!responseJson.ok) {
      throw new Error(`Erreur lors du chargement de data_scores_0_10.json: ${responseJson.status}`);
    }
    if (!responseGeo.ok) {
      throw new Error(`Erreur lors du chargement de Commune_Corse.geojson: ${responseGeo.status}`);
    }

    // 3. Parsing du JSON indicateurs
    const dataIndicateurs = await responseJson.json();
    data_indicateursOriginaux = dataIndicateurs;
    console.log("✅ Fichier indicateurs chargé automatiquement:", dataIndicateurs);

    // 4. Parsing et validation du GeoJSON
    const geojsonData = await responseGeo.json();
    if (geojsonData.type !== "FeatureCollection" || !Array.isArray(geojsonData.features)) {
      throw new Error("Invalid GeoJSON : attendu un FeatureCollection avec un tableau 'features'.");
    }
    communeJson = geojsonData;
    console.log("✅ GeoJSON communes chargé automatiquement:", geojsonData);

    // 5. Suite du traitement
    const data_indicateurs_dict = calculerIndicateurs(dataIndicateurs);
    populateCommuneSelect(data_indicateurs_dict);
    await chargerSousComposantes();
    chargerDetailsCalcul();         // sans attendre : n'est utile qu'à l'ouverture d'une fiche commune

    // 6. Appliquer le mode Betti par défaut
    recalculerCarteOppChoVec();

    console.log("✅ Chargement automatique terminé avec succès !");

  } catch (err) {
    console.error("❌ Erreur lors du chargement automatique:", err);
    alert("Erreur lors du chargement automatique des fichiers : " + err.message);
  }
}

// Lancer le chargement automatique au démarrage
window.addEventListener('DOMContentLoaded', chargerFichiersAutomatiquement);

  document.getElementById("validerCommune").addEventListener("click", () => {
  const selectedCommune = document.getElementById("communeSelect").value;
  if (!selectedCommune) {
    document.getElementById("resultCommune").innerHTML = "<p style='color:red;'>❌ Veuillez sélectionner une commune.</p>";
    return;
  }
  afficherCommune(selectedCommune);
  centrerSurCommune(selectedCommune);
});

// Choix dans la liste + « Valider » : les cartes principales se centrent sur la commune (ou l'EPCI), à un zoom qui montre aussi ses voisines.
// Pas au clic sur la carte : l'utilisateur y a déjà choisi son cadrage.
const ZOOM_COMMUNE = 10;
function centrerSurCommune(nom) {
  for (const type of ['oppchovec', 'opp', 'cho', 'vec']) {
    const layer = communeLayers[type] && communeLayers[type][nom], carte = cartes[type];
    if (!layer || !carte || !layer.getBounds) continue;
    carte.setView(layer.getBounds().getCenter(), Math.max(ZOOM_COMMUNE, carte.getZoom()), { animate: false });
  }
}

// === Sliders homogènes : position 0-100 % = valeur normalisée min-max sur la Corse (bornes figées) ===
// La position est exactement le v_norm de la formule ; la valeur brute est toujours affichée à côté.
const META_INDICATEURS = {
  Indicateur_Opp1: { unite: '/ 7', decimales: 2 },
  Indicateur_Opp2: { unite: '', decimales: 3 },
  Indicateur_Opp3: { unite: '', decimales: 3 },
  Indicateur_Opp4: { unite: '%', decimales: 1 },
  // Cho1 = exp(− part de la population en quartier prioritaire) : affiché en part des habitants, plus parlant que l’exponentielle
  Indicateur_Cho1: { unite: '', decimales: 3, texte: v => { const s = v > 0 && v < 1 ? -Math.log(v) : 0; return `${(100 * s).toLocaleString('fr-FR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} % des habitants en quartier prioritaire`; } },
  Indicateur_Cho2: { unite: '%', decimales: 1 },
  Indicateur_Vec1: { unite: '€', decimales: 0 },
  Indicateur_Vec2: { unite: '', decimales: 3 },
  Indicateur_Vec3: { unite: '', decimales: 3 },
  Indicateur_Vec4: { unite: 'services à 20 min', decimales: 0 }
};

// Indicateurs décomposés : un slider par sous-composante, l'indicateur est recalculé par sa formule d'origine
// (mêmes formules que Code/Python/exporter_sous_composantes.py, qui vérifie qu'elles redonnent le JSON).
// binaire = valeur brute quand la case est cochée ; inverse = une valeur plus basse est plus favorable ;
// neutre = ni plutôt favorable ni plutôt défavorable : valeur réelle seule, pas de note sur 100 ;
// facteur = multiplicateur d'affichage (fractions 0-1 affichées en %).
const SOUS_COMPOSANTES = {
  Indicateur_Opp3: {
    cle: 'Opp3',
    composantes: {
      voiture: { label: 'Ménages avec au moins une voiture', unite: '%', decimales: 1 },
      g:       { label: 'Accès au train ou au car (g)', binaire: 1 },
      bus:     { label: 'Réseau de bus urbain régulier (h)', binaire: 1 }
    },
    calcul: c => (c.voiture / 100 + (c.g ? 1 : 0) + (c.bus ? 1 : 0)) / 3
  },
  Indicateur_Opp4: {
    cle: 'Opp4',
    composantes: {
      g4:    { label: 'Population couverte en 4G (au moins un opérateur)', unite: '%', decimales: 0 },
      debit: { label: 'Locaux éligibles à 30 Mbit/s ou plus', unite: '%', decimales: 0 },
      fibre: { label: 'Locaux raccordables à la fibre', unite: '%', decimales: 0 }
    },
    calcul: c => (c.g4 + c.debit + c.fibre) / 3
  },
  Indicateur_Cho1: {
    cle: 'Cho1',
    composantes: {
      part_qpv: { label: 'Part de la population en quartier prioritaire', unite: '%', decimales: 1, inverse: true }
    },
    calcul: c => Math.exp(-c.part_qpv / 100)
  },
  Indicateur_Vec2: {
    cle: 'Vec2',
    composantes: {
      pers_piece: { label: 'Personnes par pièce', unite: '', decimales: 2, inverse: true },
      maisons:    { label: 'Maisons individuelles', unite: '%', decimales: 1, facteur: 100 }
    },
    calcul: c => (Math.exp(-c.pers_piece) + c.maisons) / 2
  },
  Indicateur_Vec3: {
    cle: 'Vec3',
    parts: true,  // parts d'actifs qui somment à 100 % : bouger l'une redistribue les autres
    composantes: {
      stable:  { label: 'CDI, fonctionnaires et non-salariés (poids 1)', unite: '%', decimales: 1 },
      autres:  { label: 'Autres contrats : CDD, intérim, aidés, apprentis (poids 0,5)', unite: '%', decimales: 1, neutre: true },
      chomeur: { label: 'Chômeurs (poids 0)', unite: '%', decimales: 1, inverse: true }
    },
    calcul: c => {
      const total = c.stable + c.autres + c.chomeur;
      return total === 0 ? 0 : (c.stable * 1 + c.autres * 0.5 + c.chomeur * 0) / total;
    }
  }
};

function pctEntre(bornes, valeur) {
  if (!bornes || typeof valeur !== 'number') return null;
  return bornes.max === bornes.min ? 0 : 100 * ((valeur - bornes.min) / (bornes.max - bornes.min));      // division d'abord : la valeur maximale donne exactement 100
}

function valeurEntre(bornes, pct) {
  return bornes.min + (pct / 100) * (bornes.max - bornes.min);
}

function bornesIndicateur(indicateur) {
  return bornesRef && { min: bornesRef.min[indicateur], max: bornesRef.max[indicateur] };
}

function pctDepuisValeur(indicateur, valeur) {
  return pctEntre(bornesIndicateur(indicateur), valeur);
}

function valeurDepuisPct(indicateur, pct) {
  return valeurEntre(bornesIndicateur(indicateur), pct);
}

function formaterValeur(meta, valeur) {
  meta = meta || { unite: '', decimales: 2 };
  if (meta.texte) return meta.texte(valeur);
  const txt = (valeur * (meta.facteur || 1)).toLocaleString('fr-FR', { minimumFractionDigits: meta.decimales, maximumFractionDigits: meta.decimales });
  return meta.unite ? `${txt} ${meta.unite}` : txt;
}

function formaterBrut(indicateur, valeur) {
  return formaterValeur(META_INDICATEURS[indicateur], valeur);
}

// Note sur 100, pour l'AFFICHAGE seulement (aucun calcul ne l'utilise) : 0 = commune corse la moins favorable, 100 = la plus favorable.
// Sans décimale ; une sous 10, pour départager les communes sur les indicateurs très étalés (Vec4 : médiane à 2,9).
function formaterNote(pct, decimales) {
  if (typeof pct !== 'number' || !isFinite(pct)) return '–';
  const note = Math.abs(pct) < 1e-9 ? 0 : pct;
  const d = decimales ?? (note !== 0 && Math.abs(note) < 10 ? 1 : 0);
  return `${note.toLocaleString('fr-FR', { minimumFractionDigits: d, maximumFractionDigits: d })} / 100`;
}

// Deux lignes : la note (mise en avant par le CSS), puis la valeur réelle dans son unité
function libelleNote(pct, valeurReelle, hors = '') {
  return `${formaterNote(pct)}${hors}` + (profilCitoyen() ? '' : `\nvaleur réelle : ${valeurReelle}`);      // citoyen : la note seule
}

// Même libellé en HTML : note et « valeur réelle : » repérées, pour que l'onglet ELECTRE TRI (dashboard.css) ne montre que la valeur réelle
function htmlLibelleNote(libelle) {
  const [note, ...reste] = libelle.split('\n');
  if (!reste.length) return libelle;
  return `<span class="note-corse">${note}\n</span>${reste.join('\n').replace('valeur réelle : ', '<span class="note-corse">valeur réelle : </span>')}`;
}

// Cellule des tableaux de comparaison : note (1 décimale), valeur réelle en petit dessous
function celluleNote(indicateur, valeur) {
  return `<span class="note-corse">${formaterNote(pctDepuisValeur(indicateur, valeur), 1)}</span>` + (profilCitoyen() ? '' : `<small class="valeur-reelle">${formaterBrut(indicateur, valeur)}</small>`);
}

function libelleSlider(indicateur, valeur) {
  return libelleNote(pctDepuisValeur(indicateur, valeur), formaterBrut(indicateur, valeur));
}

// Bouts de la jauge : à gauche la commune corse la moins favorable, à droite la plus favorable (pour tous les indicateurs,
// une jauge plus remplie est plus favorable ; pour une sous-composante « moins = mieux », le curseur est inversé).
function htmlBoutsEchelle(valeurGauche, valeurDroite) {
  const reelle = v => profilCitoyen() ? '' : ` : ${v}`;
  const bout = v => profilCitoyen() ? '' : `<span class="bout-reel">${String(v).replace(" des habitants en quartier prioritaire", "")}</span>`;      // visible seulement dans l'onglet ELECTRE TRI, à la place de 0 / 100
  return `<span class="echelle-bout echelle-bas" title="Commune corse la moins favorable sur ce critère${reelle(valeurGauche)}">`
       + `<span class="echelle-icone" aria-hidden="true">▼</span> ${bout(valeurGauche)}<span class="note-corse">0 · moins favorable</span></span>`
       + `<span class="echelle-bout echelle-haut" title="Commune corse la plus favorable sur ce critère${reelle(valeurDroite)}">`
       + `${bout(valeurDroite)}<span class="note-corse">plus favorable · 100</span> <span class="echelle-icone" aria-hidden="true">▲</span></span>`;
}

function libelleEchelle(indicateur) {
  return htmlBoutsEchelle(formaterBrut(indicateur, bornesRef.min[indicateur]), formaterBrut(indicateur, bornesRef.max[indicateur]));
}

// Valeur brute lue sur le slider ; tant qu'il n'a pas bougé, on garde la valeur exacte (pas d'arrondi).
// Le navigateur normalise la valeur d'un <input type="range"> (15 chiffres significatifs) : « pas bougé » se teste avec une tolérance.
function valeurBruteDepuisSlider(indicateur, input) {
  if (Math.abs(parseFloat(input.value) - parseFloat(input.defaultValue)) < 1e-9) return parseFloat(input.dataset.brut);
  return valeurDepuisPct(indicateur, parseFloat(input.value));
}

function majLibelleSlider(indicateur) {
  const input = document.getElementById(indicateur);
  document.getElementById(indicateur + '_val').innerHTML = htmlLibelleNote(libelleSlider(indicateur, valeurBruteDepuisSlider(indicateur, input)));
}

// --- Sous-composantes ---

async function chargerSousComposantes() {
  try {
    const response = await fetch(BASE_PATH + 'sous_composantes.json');
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const data = await response.json();
    const parIndicateur = {};
    for (const [commune, sc] of Object.entries(data)) {
      parIndicateur[commune] = {};
      for (const [indicateur, def] of Object.entries(SOUS_COMPOSANTES)) {
        if (sc[def.cle]) parIndicateur[commune][indicateur] = sc[def.cle];
      }
    }
    sousComposantesOrigine = parIndicateur;
    sousComposantesCommune = structuredClone(parIndicateur);
    // Bornes figées de chaque sous-composante sur les données d'origine
    bornesSousComp = {};
    for (const [indicateur, def] of Object.entries(SOUS_COMPOSANTES)) {
      bornesSousComp[indicateur] = {};
      for (const comp in def.composantes) {
        const vals = Object.values(parIndicateur).map(sc => sc[indicateur]?.[comp]).filter(v => typeof v === 'number');
        bornesSousComp[indicateur][comp] = { min: Math.min(...vals), max: Math.max(...vals) };
      }
    }
    console.log(`✅ Sous-composantes chargées (${Object.keys(data).length} communes)`);
  } catch (e) {
    console.warn('⚠ sous_composantes.json indisponible : un seul slider par indicateur', e);
  }
}

function libelleSousComposante(indicateur, comp, valeur) {
  const def = SOUS_COMPOSANTES[indicateur].composantes[comp];
  const brut = pctEntre(bornesSousComp[indicateur][comp], valeur);
  const pct = def.inverse ? 100 - brut : brut;      // « plus bas = mieux » : 100 / 100 = le mieux placé, comme l'indicateur au-dessus
  return def.neutre ? formaterValeur(def, valeur) : libelleNote(pct, formaterValeur(def, valeur));
}

// Libellé de l'indicateur recalculé depuis ses sous-composantes (peut sortir de l'échelle corse)
function libelleIndicateurDecompose(indicateur, valeur) {
  const pct = pctDepuisValeur(indicateur, valeur);
  const hors = pct > 100.0001 ? ' ↑ au-delà du max corse' : pct < -0.0001 ? ' ↓ en deçà du min corse' : '';
  return libelleNote(pct, formaterBrut(indicateur, valeur), hors);
}

// --- Détail du calcul : menu déroulant « Voir le calcul » de chaque indicateur et de l'indice (valeurs d'origine de la commune) ---
let detailsCalcul = null;       // details_calcul.json : éléments bruts de chaque indicateur (effectifs, revenus, foyers…), produit par exporter_details_calcul.py

// Onglets en texte qui suivent la commune choisie : « Calcul » (calcul.js, chercheur) et « Ma commune en bref » (bref.js, décideur)
function rafraichirOngletsCommune(communeNom) {
  if (typeof rafraichirCalcul === 'function') rafraichirCalcul(communeNom);
  if (typeof rafraichirBref === 'function') rafraichirBref(communeNom);
}

async function chargerDetailsCalcul() {
  try {
    const response = await fetch(BASE_PATH + 'details_calcul.json');
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    detailsCalcul = await response.json();
    rafraichirOngletsCommune();
  } catch (e) {
    console.warn('⚠ details_calcul.json indisponible : pas de détail du calcul', e);
  }
}

// Libellé de chaque variable affichée dans « Voir le calcul » (la description de l'indicateur, dans l'infobulle verte, dit déjà ce qu'il mesure et d'où il vient)
const VARIABLES_CALCUL = {
  Opp1: {
    n1: "Niveau 1 : aucun diplôme ou certificat d'études", n2: 'Niveau 2 : brevet des collèges', n3: 'Niveau 3 : CAP-BEP', n4: 'Niveau 4 : baccalauréat',
    n5: 'Niveau 5 : bac + 2', n6: 'Niveau 6 : bac + 3 ou 4', n7: 'Niveau 7 : bac + 5 ou plus'
  },
  Opp2: Object.fromEntries([
    'Agriculteurs exploitants', "Artisans, commerçants, chefs d'entreprise", 'Cadres et professions intellectuelles supérieures', 'Professions intermédiaires',
    'Employés', 'Ouvriers', 'Retraités', 'Autres personnes sans activité professionnelle'
  ].map((n, i) => ['cs' + (i + 1), 'Résidents · ' + n]).concat([
    'Agriculteurs exploitants', "Artisans, commerçants, chefs d'entreprise", 'Cadres et professions intellectuelles supérieures', 'Professions intermédiaires',
    'Employés', 'Ouvriers', 'Retraités'
  ].map((n, i) => ['j' + (i + 1), 'Présents de jour · ' + n]))),
  Opp3: { voiture: 'Ménages avec au moins une voiture', g: 'Accès au train ou au car (g)', bus: 'Réseau de bus urbain régulier (h)' },
  Opp4: { g4: 'Population couverte en 4G (au moins un opérateur)', debit: 'Locaux éligibles à 30 Mbit/s ou plus', fibre: 'Locaux raccordables à la fibre' },
  Cho1: { personnes_qpv: 'Personnes en quartier prioritaire', population_2020: 'Population municipale 2020', part_qpv: 'Part de la population en quartier prioritaire' },
  Cho2: { pop_16_plus: 'Personnes de 16 ans et plus', pop_18_plus: 'Personnes de 18 ans et plus', pop_15_24: 'Personnes de 15 à 24 ans', pop_18_24: 'Personnes de 18 à 24 ans',
    etrangers_15_24: 'Étrangers de 15 à 24 ans', etrangers_25_plus: 'Étrangers de 25 ans et plus', etrangers_18_plus: 'Étrangers de 18 ans et plus (estimés)',
    francais_18_plus: 'Français de 18 ans et plus (estimés)' },
  Vec1: { revenu_fiscal: 'Revenu fiscal de référence total', foyers: 'Foyers fiscaux', departement: 'Moyenne du département' },
  Vec2: { pers_piece: 'Personnes par pièce', maisons: 'Part de maisons', residences_principales: 'Résidences principales' },
  Vec3: { stable: 'CDI, fonctionnaires et non-salariés (poids 1)', autres: 'Autres contrats : CDD, intérim, aidés, apprentis (poids 0,5)', chomeur: 'Chômeurs (poids 0)' },
  Vec4: { services: 'Services du quotidien accessibles en 20 minutes' }
};

const fmtDetail = (x, d = 0) => Number(x).toLocaleString('fr-FR', { minimumFractionDigits: d, maximumFractionDigits: d });

// Tableau des variables : libellé et valeur
function tableauDetail(cle, lignes) {
  const rows = lignes.map(([comp, valeur]) => `<tr><td>${VARIABLES_CALCUL[cle][comp]}</td><td>${valeur}</td></tr>`).join('');
  return `<table class="calcul-table"><tbody>${rows}</tbody></table>`;
}

// Explication du calcul d'un indicateur à partir de ses éléments bruts d : { formule, lignes: [[variable, valeur affichée]], note }
function explicationIndicateur(cle, d) {
  switch (cle) {
    case 'Opp1': return {
      formule: 'Niveau moyen de diplôme (échelle de 1 à 7) = somme de (niveau × effectif) ÷ somme des effectifs, pour les personnes de 18 ans et plus non scolarisées.',
      lignes: [1, 2, 3, 4, 5, 6, 7].map(k => ['n' + k, `${fmtDetail(d['niveau' + k], 0)} personnes`]),
      note: `Les ${fmtDetail(d.retire_15_17, 0)} personnes de 15 à 17 ans non scolarisées sont retirées du niveau 1 (le recensement compte les non-scolarisés dès 15 ans).` };
    case 'Opp2': return {
      formule: 'Opp2 = (diversité de nuit + diversité de jour) ÷ 2. Chaque diversité = 1 − T ÷ ln n, où T = (1/n) × somme de (xᵢ/μ) × ln(xᵢ/μ) est l\'indice de Theil (xᵢ : effectif de la catégorie, μ : moyenne des n effectifs). Nuit : les 8 catégories socioprofessionnelles des habitants de 15 ans et plus (n = 8). Jour : les 6 groupes d\'actifs occupés comptés à leur commune de travail et les retraités comptés à leur commune de résidence (n = 7). 0 = tout dans une catégorie, 1 = répartition parfaitement équilibrée, donc diversifiée.',
      lignes: [1, 2, 3, 4, 5, 6, 7, 8].map(k => ['cs' + k, `${fmtDetail(d['cs' + k], 0)} personnes`]).concat([1, 2, 3, 4, 5, 6, 7].map(k => ['j' + k, `${fmtDetail(d['j' + k], 0)} personnes`])),
      note: `Diversité de nuit : ${fmtDetail(d.nuit, 3)} ; diversité de jour : ${fmtDetail(d.jour, 3)} ; Opp2 = ${fmtDetail(d.valeur, 3)}. Les effectifs « de jour » des actifs viennent d\'un échantillon du recensement : ils sont arrondis à l\'unité mais restent approximatifs dans les petites communes.` };
    case 'Opp3': return {
      formule: 'Opp3 = (v + g + h) ÷ 3, entre 0 et 1 (article European Planning Studies, tableau 1). v : part des ménages avec au moins une voiture (entre 0 et 1) ; g = 1 si la commune a au moins un accès à un réseau de transport en commun par train ou par car (un arrêt de car interurbain ou une gare desservie sur son territoire), 0 sinon ; h = 1 si la commune a un réseau de transport en commun régulier par le bus, 0 sinon.',
      lignes: [['voiture', `${fmtDetail(d.voiture, 1)} % (v = ${fmtDetail(d.voiture / 100, 3)})`],
        ['g', d.g ? `1 (${[d.arrets_car ? `${fmtDetail(d.arrets_car, 0)} arrêt${d.arrets_car > 1 ? 's' : ''} de car` : '', (d.gares || []).length ? `gare${d.gares.length > 1 ? 's' : ''} : ${d.gares.join(', ')}` : ''].filter(Boolean).join(' ; ')})` : '0 (ni arrêt de car interurbain ni gare)'],
        ['bus', d.bus ? '1' : '0']],
      note: `Opp3 = (${fmtDetail(d.voiture / 100, 3)} + ${d.g ? 1 : 0} + ${d.bus ? 1 : 0}) ÷ 3 = ${fmtDetail(d.valeur, 3)}. Arrêts de car : lignes de l'export des arrêts (un même arrêt peut compter une fois par sens). Jusqu'en novembre 2026, le deuxième terme était l'usage (au moins un actif allant travailler en transports en commun).` };
    case 'Opp4': return {
      formule: 'Moyenne de trois parts de la population ou des locaux : (4G + débit ≥ 30 Mbit/s + fibre) ÷ 3.',
      lignes: [['g4', `${fmtDetail(d.g4, 1)} %`], ['debit', `${fmtDetail(d.debit, 1)} %`], ['fibre', `${fmtDetail(d.fibre, 1)} %`]] };
    case 'Cho1': return {
      formule: 'Cho1 = exp(− s), où s est la part de la population de la commune qui vit dans un quartier prioritaire de la politique de la ville (entre 0 et 1) : s = personnes en quartier prioritaire ÷ population municipale de la même année (2020). Une commune sans quartier prioritaire vaut exp(0) = 1.',
      lignes: [['personnes_qpv', fmtDetail(d.personnes_qpv, 0)], ['population_2020', fmtDetail(d.population_2020, 0)], ['part_qpv', `${fmtDetail(100 * d.part_qpv, 2)} %`]],
      note: `Cho1 = exp(− ${fmtDetail(d.part_qpv, 4)}) = ${fmtDetail(d.valeur, 4)}.` };
    case 'Cho2': return {
      formule: 'Part des Français de 18 ans et plus parmi les 16 ans et plus = 100 × Français de 18 ans et plus ÷ personnes de 16 ans et plus.',
      lignes: [['pop_16_plus', fmtDetail(d.pop_16_plus, 0)], ['pop_18_plus', fmtDetail(d.pop_18_plus, 0)], ['pop_15_24', fmtDetail(d.pop_15_24, 0)], ['pop_18_24', fmtDetail(d.pop_18_24, 0)],
        ['etrangers_15_24', fmtDetail(d.etrangers_15_24, 0)], ['etrangers_25_plus', fmtDetail(d.etrangers_25_plus, 0)], ['etrangers_18_plus', fmtDetail(d.etrangers_18_plus, 0)],
        ['francais_18_plus', fmtDetail(d.francais_18_plus, 0)]],
      note: 'Étrangers de 18 ans et plus = étrangers de 15 à 24 ans × (18-24 ans ÷ 15-24 ans de la commune) + étrangers de 25 ans et plus ; Français de 18 ans et plus = personnes de 18 ans et plus − étrangers de 18 ans et plus (proxy des personnes ayant le droit de vote). Définition du guide BRRISE (Bourdeau-Lepage, 2020).' };
    case 'Vec1': return {
      formule: 'Revenu fiscal de référence total de la commune ÷ nombre de foyers fiscaux.' + (d.departemental ? ' Commune sous secret statistique : valeur remplacée par la moyenne du département.' : ''),
      lignes: d.departemental ? [['departement', `${fmtDetail(d.valeur, 0)} €`]] : [['revenu_fiscal', `${fmtDetail(d.revenu_fiscal, 0)} €`], ['foyers', fmtDetail(d.foyers, 0)]] };
    case 'Vec2': return {
      formule: 'Moyenne de deux termes : exp(− personnes par pièce) et part de maisons parmi les résidences principales.',
      lignes: [['pers_piece', fmtDetail(d.pers_piece, 2)], ['maisons', `${fmtDetail(100 * d.maisons, 1)} %`], ['residences_principales', fmtDetail(d.residences_principales, 0)]],
      note: `exp(− ${fmtDetail(d.pers_piece, 2)}) = ${fmtDetail(Math.exp(-d.pers_piece), 3)}.` };
    case 'Vec3': return {
      formule: 'Statuts d\'emploi pondérés : (1 × CDI, fonctionnaires et non-salariés + 0,5 × autres contrats + 0 × chômeurs) ÷ total.',
      lignes: [['stable', fmtDetail(d.stable, 0)], ['autres', fmtDetail(d.autres, 0)], ['chomeur', fmtDetail(d.chomeur, 0)]] };
    case 'Vec4': return {
      formule: 'Nombre de services du quotidien accessibles en 20 minutes ou moins (base permanente des équipements, temps de trajet routier).',
      lignes: [['services', fmtDetail(d.valeur, 0)]] };
  }
  return null;
}

function htmlDetailCalcul(indicateur, communeNom) {
  const cle = indicateur.replace('Indicateur_', '');
  const d = detailsCalcul?.[communeNom]?.[cle];
  const valeur = indicateursOrigine[communeNom]?.[indicateur];
  const b = bornesRef && { min: bornesRef.min[indicateur], max: bornesRef.max[indicateur] };
  const ex = d && explicationIndicateur(cle, d);
  if (!ex || typeof valeur !== 'number' || !b) return '';
  const meta = META_INDICATEURS[indicateur];
  const norm = b.max === b.min ? 0 : (valeur - b.min) / (b.max - b.min);
  return `
    <details class="calcul-detail">
      <summary>Voir le calcul</summary>
      <p>${ex.formule}</p>
      ${tableauDetail(cle, ex.lignes)}
      ${ex.note ? `<p class="calcul-note">${ex.note}</p>` : ''}
      <p><strong>Valeur de l'indicateur : ${formaterValeur(meta, valeur)}</strong></p>
      <p>Normalisation sur l'échelle corse : (valeur − minimum) ÷ (maximum − minimum) = (${formaterValeur(meta, valeur)} − ${formaterValeur(meta, b.min)}) ÷ (${formaterValeur(meta, b.max)} − ${formaterValeur(meta, b.min)}) = <strong>${fmtDetail(norm, 3)}</strong>.</p>
    </details>`;
}

// De la valeur des indicateurs à l'indice 0-10 (valeurs d'origine de la commune, p_k du mode actuel)
function htmlDetailIndice(communeNom) {
  return htmlDetailIndiceDepuis(indicateursOrigine[communeNom], "Valeurs d'origine de la commune, sans les modifications faites avec les curseurs.");
}

// origine : { Indicateur_Opp1: valeur, … } d'une commune ou d'un EPCI (valeurs agrégées)
function htmlDetailIndiceDepuis(origine, noteFin) {
  const communeNom = 'unite';
  if (!origine || !bornesRef) return '';
  const norm = normaliserDonnees({ [communeNom]: origine }, bornesRef.min, bornesRef.max);
  const sc = calculerScoresParCommune(norm)[communeNom];
  const ref = referencePk(modeCalculPk);
  const dims = [
    ['Opp', 'Score_Opp', ['Opp1', 'Opp2', 'Opp3', 'Opp4'], '(Opp1 + Opp2 + Opp3 + Opp4) ÷ 4'],
    ['Cho', 'Score_Cho', ['Cho1', 'Cho2'], '(Cho1 + Cho2) ÷ 2'],
    ['Vec', 'Score_Vec', ['Vec1', 'Vec2', 'Vec3', 'Vec4'], '(Vec1 + Vec2 + Vec3 + Vec4) ÷ 4']
  ];
  const n = k => norm[communeNom]['Indicateur_' + k];
  let somme = 0;
  const lignes = dims.map(([nom, champ, ks, formule], i) => {
    somme += ref.pk[i] * Math.pow(sc[champ], 1.5);
    return `<tr><td>${nom} = ${formule}</td><td>${ks.map(k => fmtDetail(n(k), 3)).join(' ; ')}</td><td>${fmtDetail(sc[champ], 3)}</td><td>${fmtDetail(ref.pk[i], 3)}</td></tr>`;
  }).join('');
  const brut = (1 / 3) * Math.pow(somme, 2.5 / 1.5);
  const sur10 = ref.max === ref.min ? 5 : (brut - ref.min) / (ref.max - ref.min) * 10;
  return `
    <details class="calcul-detail calcul-detail-indice">
      <summary>Voir le calcul de l'indice OppChoVec</summary>
      <p>Chaque indicateur est d'abord normalisé entre 0 et 1 (échelle corse). Chaque dimension est la moyenne des indicateurs normalisés qui la composent.</p>
      <table class="calcul-table"><thead><tr><th>Dimension</th><th>Indicateurs normalisés</th><th>Valeur</th><th>Poids p<sub>k</sub></th></tr></thead><tbody>${lignes}</tbody></table>
      <p>S = somme des p<sub>k</sub> × dimension<sub>k</sub><sup>1,5</sup> = ${fmtDetail(somme, 4)}.<br>
      Indice brut = (1/3) × S<sup>2,5/1,5</sup> = ${fmtDetail(brut, 4)}.<br>
      Passage sur 0-10 (minimum et maximum de la Corse : ${fmtDetail(ref.min, 4)} et ${fmtDetail(ref.max, 4)}) : <strong>${fmtDetail(sur10, 2)} / 10</strong>.</p>
      <p class="calcul-note">Les poids p<sub>k</sub> sont ${modeCalculPk === 'betti' ? 'ceux de Betti et al. (2008), calculés sur toute la Corse' : 'égaux (1 pour chaque dimension)'}. ${noteFin}</p>
    </details>`;
}

function htmlSousComposantes(indicateur, communeNom) {
  const def = SOUS_COMPOSANTES[indicateur];
  const valeurs = brouillonSousComp.valeurs[indicateur];
  const origine = sousComposantesOrigine[communeNom][indicateur];
  let html = '<div class="sous-composantes">';
  for (const [comp, meta] of Object.entries(def.composantes)) {
    const id = `${indicateur}__${comp}`;
    if (meta.binaire !== undefined) {
      html += `
        <label class="sc-binaire">
          <input type="checkbox" id="${id}" ${valeurs[comp] ? 'checked' : ''} onchange="majSousComposante('${indicateur}', '${comp}')" />
          ${meta.label}
        </label>`;
      continue;
    }
    const bornes = bornesSousComp[indicateur][comp];
    const constante = bornes.max === bornes.min;
    html += `
      <div class="sc-row">
        <div class="sc-header">
          <span>${meta.label}${meta.inverse ? ' <em title="Une valeur plus basse est plus favorable : le curseur va du moins bien placé (à gauche) au mieux placé (à droite)">(moins = mieux)</em>' : ''}</span>
          <span class="sc-valeur" id="${id}_val">${htmlLibelleNote(libelleSousComposante(indicateur, comp, valeurs[comp]))}</span>
        </div>
        <div class="slider-wrap">
          <span class="slider-origine" style="--p:${meta.inverse ? 100 - pctEntre(bornes, origine[comp]) : pctEntre(bornes, origine[comp])}" title="Valeur d'origine"></span>
          <input type="range" id="${id}" min="0" max="100" step="any"${meta.inverse ? ' dir="rtl"' : ''}
                 value="${pctEntre(bornes, valeurs[comp])}" ${constante ? 'disabled' : ''}
                 oninput="majSousComposante('${indicateur}', '${comp}')" />
        </div>
        <div class="slider-echelle">${constante
          ? `Identique pour toutes les communes corses (${formaterValeur(meta, bornes.min)})`
          : meta.neutre
            ? `<span>${formaterValeur(meta, bornes.min)}</span><span class="echelle-haut">${formaterValeur(meta, bornes.max)}</span>`
          : meta.inverse
            ? htmlBoutsEchelle(formaterValeur(meta, bornes.max), formaterValeur(meta, bornes.min))
            : htmlBoutsEchelle(formaterValeur(meta, bornes.min), formaterValeur(meta, bornes.max))}</div>
      </div>`;
  }
  return html + '</div>';
}

// Parts qui somment à un total fixe : la part modifiée prend sa nouvelle valeur, les autres
// se partagent le reste au prorata de leurs valeurs actuelles
function redistribuerParts(valeurs, comp, nouvelle) {
  const total = Object.values(valeurs).reduce((a, b) => a + b, 0);
  nouvelle = Math.min(Math.max(nouvelle, 0), total);
  const autres = Object.keys(valeurs).filter(k => k !== comp);
  const resteAvant = total - valeurs[comp];
  const resteApres = total - nouvelle;
  for (const k of autres) {
    valeurs[k] = resteAvant > 0 ? valeurs[k] * resteApres / resteAvant : resteApres / autres.length;
  }
  valeurs[comp] = nouvelle;
}

function majSousComposante(indicateur, comp) {
  const def = SOUS_COMPOSANTES[indicateur];
  const meta = def.composantes[comp];
  const valeurs = brouillonSousComp.valeurs[indicateur];
  const input = document.getElementById(`${indicateur}__${comp}`);

  if (meta.binaire !== undefined) {
    valeurs[comp] = input.checked ? meta.binaire : 0;
  } else {
    let v = valeurEntre(bornesSousComp[indicateur][comp], parseFloat(input.value));
    if (meta.entier) v = Math.round(v);
    if (def.parts) redistribuerParts(valeurs, comp, v);
    else valeurs[comp] = v;
  }

  // Rafraîchir les libellés (et la position des autres parts, qui ont pu bouger)
  for (const [c, m] of Object.entries(def.composantes)) {
    if (m.binaire !== undefined) continue;
    document.getElementById(`${indicateur}__${c}_val`).innerHTML = htmlLibelleNote(libelleSousComposante(indicateur, c, valeurs[c]));
    if (c !== comp) {
      document.getElementById(`${indicateur}__${c}`).value = Math.min(100, Math.max(0, pctEntre(bornesSousComp[indicateur][c], valeurs[c])));
    }
  }
  const valeurIndicateur = def.calcul(valeurs);
  document.getElementById(indicateur + '_val').innerHTML = htmlLibelleNote(libelleIndicateurDecompose(indicateur, valeurIndicateur));
  const jauge = document.getElementById(indicateur + '_jauge');       // absente si l'indicateur n'a qu'une sous-composante (Cho1)
  if (jauge) jauge.style.width = `${Math.min(100, Math.max(0, pctDepuisValeur(indicateur, valeurIndicateur)))}%`;
}

function estDecompose(indicateur, communeNom) {
  return !!(SOUS_COMPOSANTES[indicateur] && brouillonSousComp?.commune === communeNom
            && brouillonSousComp.valeurs[indicateur]);
}

// fonction pour afficher le detail d'une commune
// Libellés qui suivent l'échelle d'analyse : « commune » devient « EPCI » quand une case EPCI est cochée
const enModeEpci = () => typeof echelleEstEPCI === 'function' && echelleEstEPCI();
const libelleLimites = () => enModeEpci() ? 'Limites des EPCI' : 'Limites des communes';

function libelleChoixUnite() {
  return enModeEpci() ? '-- Sélectionner un EPCI --' : '-- Sélectionner une commune --';
}

function majLibellesEchelle() {
  const epci = enModeEpci();
  document.getElementById('titre-selection').textContent = epci ? '1. Sélection EPCI' : '1. Sélection commune';
  document.getElementById('titre-infos').textContent = epci ? "Informations de l'EPCI sélectionné :" : 'Informations de la commune sélectionnée :';
  const premiere = document.querySelector('#communeSelect option[value=""]');
  if (premiere) premiere.textContent = libelleChoixUnite();
  document.querySelectorAll('.legende-limites').forEach(el => { el.textContent = libelleLimites(); });
}

// Clic sur une commune (ou un EPCI) d'une carte : elle est choisie dans la liste déroulante et sa fiche s'affiche
function selectionnerCommuneDepuisCarte(nom) {
  const liste = document.getElementById('communeSelect');
  if (liste && [...liste.options].some(o => o.value === nom)) liste.value = nom;
  afficherCommune(nom);
}

// Titre court (affiché à côté du nom de l'indicateur) et titre complet (infobulle)
const TITRES_INDICATEURS = {
  Indicateur_Opp1: ['Éducation', 'Avoir une bonne éducation'],
  Indicateur_Opp2: ['Diversité CSP', 'Diversité des catégories socioprofessionnelles'],
  Indicateur_Opp3: ['Mobilité', 'Avoir les moyens de mobilité'],
  Indicateur_Opp4: ['Accès aux TIC', "Avoir accès aux technologies de l'information et de la communication"],
  Indicateur_Cho1: ['Non-discrimination', 'Ne pas être discriminé'],
  Indicateur_Cho2: ['Influence politique', "Avoir les moyens d'influencer les décisions politiques"],
  Indicateur_Vec1: ['Revenu', 'Avoir un revenu décent'],
  Indicateur_Vec2: ['Logement', 'Avoir un logement décent'],
  Indicateur_Vec3: ['Emploi stable', "Stabilité de l'emploi"],
  Indicateur_Vec4: ['Services à 20 min', 'Être proche des services : nombre de services accessibles en moins de 20 minutes en voiture']
};

// Profils citoyen et décideur : la signification (« Éducation ») est le titre et le code (« Opp1 ») passe en petit ; chercheur et sans profil : l'inverse
function profilSensDabord() {
  const p = typeof document !== 'undefined' && document.body ? document.body.getAttribute('data-profil') : null;
  return p === 'citoyen' || p === 'decideur';
}
// Première colonne d'un tableau de comparaison : même ordre que dans la fiche
function libelleTableauIndicateur(indicateur) {
  const t = TITRES_INDICATEURS[indicateur], code = indicateur.replace('Indicateur_', '');
  if (!t) return indicateur.replace('_', ' ');
  return profilSensDabord() ? `<span class="tableau-sens">${t[0]}</span> <span class="indicateur-code">${code}</span>`
    : `${indicateur.replace('_', ' ')} <span class="tableau-sens-secondaire">${t[0]}</span>`;
}
// En-tête d'un indicateur dans une fiche : nom principal, bouton d'information éventuel, nom secondaire (la valeur suit, sur sa propre ligne)
function enteteIndicateurHtml(indicateur, boutonInfo = '') {
  const t = TITRES_INDICATEURS[indicateur];
  const code = indicateur.replace('Indicateur_', '');
  if (!t) return `<strong class="indicateur-nom">${indicateur.replace('_', ' ')}</strong>${boutonInfo}`;
  const bulle = ` title="${t[1].replace(/"/g, '&quot;')}"`;
  return profilSensDabord()
    ? `<strong class="indicateur-nom indicateur-nom-sens"${bulle}>${t[0]}</strong>${boutonInfo}<span class="indicateur-code" title="Indicateur ${code}">${code}</span>`
    : `<strong class="indicateur-nom">${indicateur.replace('_', ' ')}</strong>${boutonInfo}<span class="indicateur-sens"${bulle}>${t[0]}</span>`;
}

// Population (recensement 2023) et foyers fiscaux de la commune, d'après details_calcul.json ; avertissement sous 100 habitants
// (même seuil que l'onglet Évolution) et quand le revenu est la moyenne départementale (secret statistique).
const SEUIL_PETITE_COMMUNE = 100;
function htmlPopulationCommune(nom) {
  const d = detailsCalcul && detailsCalcul[nom];
  if (!d) return '';
  const pop = d.Cho2 && d.Cho2.population, foyers = d.Vec1 && d.Vec1.foyers;
  const n = v => Math.round(v).toLocaleString('fr-FR');
  let html = '';
  if (typeof pop === 'number') {
    html += `<p class="fiche-population"><strong>Population :</strong> ${n(pop)} habitant${pop >= 2 ? 's' : ''} (recensement 2023)` +
      (typeof foyers === 'number' && foyers > 0 ? ` · ${n(foyers)} foyer${foyers >= 2 ? 's' : ''} fiscaux` : '') + `</p>`;
    if (pop < SEUIL_PETITE_COMMUNE) html += `<p class="fiche-fragile">⚠ Petite commune (moins de ${SEUIL_PETITE_COMMUNE} habitants) : les indicateurs reposent sur très peu de personnes et peuvent changer beaucoup pour un seul ménage. À lire avec prudence.</p>`;
  }
  if (d.Vec1 && d.Vec1.departemental) html += `<p class="fiche-fragile">⚠ Revenu sous secret statistique : c'est la moyenne du département qui est utilisée.</p>`;
  return html;
}

// Résumé en tête de fiche : points forts et points faibles, en mots simples (demande des trois testeurs du test utilisateur).
// Classement de la commune parmi les communes corses pour chaque indicateur (tous vont dans le sens « plus haut = mieux »).
// Pas de pourcentage de l'échelle min-max ici : « droit de vote (0 %) » se lisait « personne ne vote » (retour de la doctorante, 2 déc.).
// On affiche la vraie valeur quand elle parle d'elle-même, et le rang (« 352e sur 360 »).
const NOMS_SIMPLES = {
  Indicateur_Opp1: 'niveau de diplôme', Indicateur_Opp2: 'mixité sociale', Indicateur_Opp3: 'mobilité (voiture, transports)',
  Indicateur_Opp4: 'internet et téléphone mobile', Indicateur_Cho1: ['pas d’habitants en quartier prioritaire', 'habitants en quartier prioritaire'],
  Indicateur_Cho2: 'part des adultes ayant le droit de vote', Indicateur_Vec1: 'revenu des foyers', Indicateur_Vec2: 'conditions de logement',
  Indicateur_Vec3: 'stabilité de l’emploi', Indicateur_Vec4: 'services à moins de 20 min'
};
// Indicateurs dont la valeur brute parle d'elle-même (les autres sont des indices sans unité : on ne donne que le rang)
const VALEUR_PARLANTE = new Set(['Indicateur_Opp1', 'Indicateur_Opp4', 'Indicateur_Cho1', 'Indicateur_Cho2', 'Indicateur_Vec1', 'Indicateur_Vec4']);
const PART_FORTE = 0.25, NB_POINTS = 3;   // point fort : dans le quart des communes les mieux placées ; point faible : dans le quart le moins bien placé

// Position de `valeur` parmi les communes d'origine (hors la commune elle-même) : rang de compétition et part des communes
// moins bien placées (les ex æquo comptent pour moitié : les ~340 communes sans quartier prioritaire ne ressortent pas toutes en point fort).
function positionCommune(ind, valeur, nomCommune) {
  let dessus = 0, dessous = 0, egales = 0;
  for (const [nom, vals] of Object.entries(indicateursOrigine)) {
    if (nom === nomCommune) continue;
    const v = vals && vals[ind];
    if (typeof v !== 'number' || !Number.isFinite(v)) continue;
    if (v > valeur) dessus++; else if (v < valeur) dessous++; else egales++;
  }
  const autres = dessus + dessous + egales;
  return { rang: dessus + 1, n: autres + 1, part: autres ? (dessous + egales / 2) / autres : 0.5 };
}
// Cho2 (part de Français parmi les adultes) n'est cité ni en point fort ni en point faible : il baisse quand la commune a plus d'habitants étrangers,
// et leur présence (ou leur absence) se lirait comme un problème (ou un atout). Il reste dans l'indice et dans la fiche.
const HORS_POINTS = new Set(['Indicateur_Cho2']);
function pointsFortsFaibles(valeurs, nomCommune) {
  const positions = Object.entries(valeurs)
    .filter(([ind, v]) => NOMS_SIMPLES[ind] && !HORS_POINTS.has(ind) && typeof v === 'number' && Number.isFinite(v))
    .map(([ind, v]) => ({ ind, valeur: v, ...positionCommune(ind, v, nomCommune) }));
  const nom = (ind, fort) => { const n = NOMS_SIMPLES[ind]; return Array.isArray(n) ? n[fort ? 0 : 1] : n; };
  return {
    forts: positions.filter(x => x.part >= 1 - PART_FORTE).sort((a, b) => b.part - a.part).slice(0, NB_POINTS).map(x => ({ ...x, nom: nom(x.ind, true) })),
    faibles: positions.filter(x => x.part <= PART_FORTE).sort((a, b) => a.part - b.part).slice(0, NB_POINTS).map(x => ({ ...x, nom: nom(x.ind, false) }))
  };
}
function htmlResumeCommune(valeurs, nomCommune) {
  if (!valeurs || !indicateursOrigine || !Object.keys(indicateursOrigine).length) return '';
  if (document.body.getAttribute('data-profil') === 'chercheur') return '';       // chercheurs : pas de résumé « En bref »
  const { forts, faibles } = pointsFortsFaibles(valeurs, nomCommune);
  const detail = x => (VALEUR_PARLANTE.has(x.ind) ? formaterValeur(META_INDICATEURS[x.ind], x.valeur) + ' · ' : '') + `${ordinalFr(x.rang)} sur ${x.n}`;
  const liste = (xs, fort) => xs.length ? xs.map(x => profilCitoyen() ? x.nom : `${x.nom} <span class="resume-pct">(${detail(x)})</span>`).join(', ')      // citoyen : les noms seuls, sans chiffres
    : profilCitoyen() ? '<em>aucun en particulier</em>' : `<em>aucun parmi les indicateurs retenus</em>`;
  return `<div class="resume-commune">
      <div class="resume-titre">En bref, par rapport aux autres communes corses</div>
      <p><strong>Points forts :</strong> ${liste(forts, true)}</p>
      <p><strong>Points faibles :</strong> ${liste(faibles, false)}</p>
      ${profilCitoyen() ? '' : `<p class="resume-note">Point fort : la commune est dans le quart des communes corses les mieux placées ; point faible : dans le quart le moins bien placé. La part des adultes ayant le droit de vote n’est pas retenue ici. Le rang compare aux autres communes, pas à un objectif. Le détail de chaque indicateur est plus bas.</p>`}
    </div>`;
}

// Chaîne JavaScript entre apostrophes, sûre dans un attribut HTML entre guillemets (onclick="f('…')") :
// les noms de communes contiennent des apostrophes (Poggio-d'Oletta, Sant'Antonino…).
function argJs(s) {
  return String(s).replace(/\\/g, '\\\\').replace(/'/g, "\\'")
    .replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function afficherCommune(communeNom) {
  if (typeof rafraichirComparer === 'function') rafraichirComparer(communeNom);      // onglet « Comparer ma commune » (si déjà ouvert)
  rafraichirOngletsCommune(communeNom);
  if (enModeEpci()) {       // échelle EPCI : le panneau montre la fiche de l'EPCI choisi
    epciAfficherDansPanneau(communeNom);
    return;
  }

  // toutes les communes surlignées (y compris les deux d'une comparaison) reprennent leur style ; la liste est vidée d'un coup
  // (l'ancienne boucle retirait des éléments pendant le parcours et en oubliait : un contour restait affiché)
  for (const commune of Dejasurligner.splice(0)) reinitialiserStyleCommune(commune, indicateursCommune);
  surlignerCommune(communeNom, COULEUR_SELECTION);

  const resultDiv = document.getElementById("resultCommune");

  const valeurIndice = indiceFinale[communeNom];
  const commune = indicateursCommune[communeNom];
  if (valeurIndice === undefined || !commune) {
    resultDiv.innerHTML = "<p style='color:red;'>❌ Données introuvables pour cette commune.</p>";
    return;
  }

  // Copie de travail des sous-composantes, validée par « Recalculer »
  brouillonSousComp = sousComposantesCommune[communeNom]
    ? { commune: communeNom, valeurs: structuredClone(sousComposantesCommune[communeNom]) }
    : null;

  const horsEchelle = valeurIndice > 10 ? ' <em>(au-delà de la meilleure commune corse)</em>'
                    : valeurIndice < 0 ? ' <em>(en deçà de la plus faible commune corse)</em>' : '';
  const simple = profilCitoyen();      // profil citoyen : lecture seule (ni curseurs, ni simulation, ni pondérations, ni détail des calculs)
  let indicateursHTML = `
    <p><strong>Commune :</strong> ${communeNom}</p>
    <p><strong>OppChoVec :</strong> ${valeurIndice.toFixed(2)}/10${horsEchelle}</p>
    ${!simple && typeof htmlFourchetteRang === 'function' ? htmlFourchetteRang(communeNom) : ''}
    ${htmlPopulationCommune(communeNom)}
    ${htmlResumeCommune(commune, communeNom)}
    <h4>Indicateurs :</h4>
    <p class="sliders-legende">Chaque jauge situe la commune entre la commune corse la moins favorable (▼<span class="note-corse">, 0</span>) et la plus favorable (▲<span class="note-corse">, 100</span>)${simple ? '' : ' · ▾ = valeur d’origine'}</p>${simple ? '' : `
    <p class="sliders-simulation">Les curseurs servent à simuler : un clic sur une barre change la valeur. « Réinitialiser », en bas, remet les vraies valeurs.</p>`}
    <ul>
  `;

  let dimensionPrecedente = null;
  for (const [nomIndicateur, valeur] of Object.entries(commune)) {
    const dim = dimensionIndicateur(nomIndicateur);
    if (dim && dim !== dimensionPrecedente) indicateursHTML += htmlTitreDimension(dim);     // « Opp — Opportunités », puis Cho, puis Vec
    dimensionPrecedente = dim;
    const pct = pctDepuisValeur(nomIndicateur, valeur);
    const pctOrigine = pctDepuisValeur(nomIndicateur, indicateursOrigine[communeNom]?.[nomIndicateur]);
    const description = DESCRIPTIONS_INDICATEURS[nomIndicateur];
    const decompose = estDecompose(nomIndicateur, communeNom);

    // Indicateur décomposé : jauge en lecture seule + un slider par sous-composante ; profil citoyen : jauge seule pour tous.
    // Une seule sous-composante (Cho1 : part en quartier prioritaire) : son curseur suffit, la jauge répéterait la même information.
    const uneSeule = decompose && Object.keys(SOUS_COMPOSANTES[nomIndicateur].composantes).length === 1;
    const controle = simple ? `
        <div class="slider-wrap"><div class="jauge-indicateur"><div class="jauge-remplie" id="${nomIndicateur}_jauge" style="width:${Math.min(100, Math.max(0, pct))}%"></div></div></div>
        <div class="slider-echelle">${libelleEchelle(nomIndicateur)}</div>` : uneSeule ? htmlSousComposantes(nomIndicateur, communeNom) : decompose ? `
        <div class="slider-wrap">
          ${pctOrigine === null ? '' : `<span class="slider-origine" style="--p:${pctOrigine}" title="Valeur d'origine"></span>`}
          <div class="jauge-indicateur"><div class="jauge-remplie" id="${nomIndicateur}_jauge" style="width:${Math.min(100, Math.max(0, pct))}%"></div></div>
        </div>
        <div class="slider-echelle">${libelleEchelle(nomIndicateur)}</div>
        ${htmlSousComposantes(nomIndicateur, communeNom)}` : `
        <div class="slider-wrap">
          ${pctOrigine === null ? '' : `<span class="slider-origine" style="--p:${pctOrigine}" title="Valeur d'origine"></span>`}
          <input type="range"
                 id="${nomIndicateur}"
                 min="0" max="100" step="any"
                 value="${pct}"
                 data-brut="${valeur}"
                 oninput="majLibelleSlider('${nomIndicateur}')" />
        </div>
        <div class="slider-echelle">${libelleEchelle(nomIndicateur)}</div>`;

    indicateursHTML += `
      <li class="indicateur-row${decompose ? ' indicateur-decompose' : ''}${classeDimension(nomIndicateur)}">
        <div class="indicateur-row-header">
          ${enteteIndicateurHtml(nomIndicateur, `<button class="info-button" data-indicator="${nomIndicateur}" onclick="toggleIndicatorInfo(event, '${nomIndicateur}')" aria-label="Définition de l’indicateur" aria-expanded="false" title="Afficher la définition et la source de l’indicateur"><span class="aide-icone" aria-hidden="true">?</span>Définition</button>`)}
          <span class="indicateur-valeur" id="${nomIndicateur}_val">${htmlLibelleNote(decompose ? libelleIndicateurDecompose(nomIndicateur, valeur) : libelleSlider(nomIndicateur, valeur))}</span>
        </div>
        <div id="info-${nomIndicateur}" class="indicator-info-box" style="display: none;">
          <button class="info-close-button" onclick="closeIndicatorInfo('${nomIndicateur}')" aria-label="Close">✕</button>
          <p data-indicator-desc="${nomIndicateur}">${description}</p>
        </div>${controle}
        ${simple ? '' : htmlDetailCalcul(nomIndicateur, communeNom)}
      </li>`;
  }

  indicateursHTML += `
  </ul>` + (simple ? '' : `
  ${htmlDetailIndice(communeNom)}
  <div style="display: flex; justify-content: space-between; margin-top: 10px;">
    <button onclick="recalculerIndice('${argJs(communeNom)}')">🔁 Recalculer Indice</button>
    <button onclick="reinitialiserValeurs('${argJs(communeNom)}')">🔄 Réinitialiser</button>
  </div>
  <div id="message-recalcul" class="message-recalcul" role="status" aria-live="polite" hidden></div>`);

  // Volet « Comparer » : le sélecteur est ouvert d'emblée (exactement trois enfants : titre, liste, bouton ; le tableau vient après)
  const voletComparer = `
  <div id="comparaisonCommune">
    <h4>Comparer ${echapperHtml(communeNom)} à :</h4>
    <select id="communeSelectComparaison" style="width:100%; padding:0.5em;" aria-label="Commune à comparer">
      <option value="">-- Sélectionner une commune --</option>
    </select>
    <button id="validerComparaison" style="margin-top: 0.5em;">Valider la comparaison</button>
  </div>`;

  voletPourUnite(communeNom);
  resultDiv.innerHTML = htmlVoletsPanneau(indicateursHTML, voletComparer, 'Comparer à une autre commune');
  afficherComparaison(communeNom);
  // comparaison déjà faite depuis cette commune : on la retrouve en revenant sur sa fiche
  if (comparaisonEnCours && comparaisonEnCours.commune1 === communeNom && indicateursCommune[comparaisonEnCours.commune2]) {
    document.getElementById('communeSelectComparaison').value = comparaisonEnCours.commune2;
    afficherResultatComparaison(comparaisonEnCours.commune1, comparaisonEnCours.commune2);
  }
}

// ---------- Identité visuelle des trois dimensions (mêmes couleurs que la page d'accueil, voir dashboard.css : .dim-opp, .dim-cho, .dim-vec) ----------
const NOMS_DIMENSIONS = { opp: 'Opportunités', cho: 'Choix', vec: 'Vécu' };
function dimensionIndicateur(nom) {        // 'Indicateur_Opp1', 'Opp1', 'Score_Cho', 'vec'… → 'opp' | 'cho' | 'vec' ; l'indice OppChoVec lui-même → ''
  const s = String(nom);
  if (/oppchovec/i.test(s)) return '';
  const m = /(opp|cho|vec)/i.exec(s);
  return m ? m[1].toLowerCase() : '';
}
function classeDimension(nom) { const d = dimensionIndicateur(nom); return d ? ' dim-' + d : ''; }
function htmlTitreDimension(d) {
  return `<li class="dimension-titre dim-${d}"><span class="dimension-pastille">${d.charAt(0).toUpperCase() + d.slice(1)}</span>${NOMS_DIMENSIONS[d]}</li>`;
}

// ---------- Profil choisi sur la page d'accueil (site.js pose body[data-profil]) ----------
function profilCitoyen() {
  return typeof document !== 'undefined' && !!document.body && document.body.getAttribute('data-profil') === 'citoyen';
}

// ---------- Onglets du panneau latéral : « Fiche » et « Comparer » ----------
// Les testeurs (tous profils) ne trouvaient pas le bouton « Comparer », placé tout en bas de la fiche : il devient un onglet en haut du panneau.
// L'onglet choisi est conservé quand le panneau est redessiné (autre commune, recalcul, changement d'échelle).
let voletPanneau = 'fiche', unitePanneau = null;
function voletPourUnite(nom) {      // autre commune (ou EPCI) choisie : retour à la fiche ; même unité redessinée : l'onglet reste
  if (nom !== unitePanneau) voletPanneau = 'fiche';
  unitePanneau = nom;
}
function htmlVoletsPanneau(fiche, comparer, libelleComparer) {
  const onglet = (id, lib) => `<button type="button" role="tab" class="panneau-onglet${voletPanneau === id ? ' actif' : ''}" data-volet="${id}" aria-selected="${voletPanneau === id}">${lib}</button>`;
  const volet = (id, html) => `<div class="panneau-volet" data-volet="${id}" role="tabpanel"${voletPanneau === id ? '' : ' hidden'}>${html}</div>`;
  return `<div class="panneau-onglets" role="tablist" aria-label="Fiche ou comparaison">${onglet('fiche', '📋 Fiche')}${onglet('comparer', '📊 ' + libelleComparer)}</div>` +
    volet('fiche', fiche) + volet('comparer', comparer);
}
function choisirVoletPanneau(id) {
  voletPanneau = id;
  document.querySelectorAll('#resultCommune .panneau-onglet').forEach(b => {
    const actif = b.dataset.volet === id;
    b.classList.toggle('actif', actif);
    b.setAttribute('aria-selected', String(actif));
  });
  document.querySelectorAll('#resultCommune .panneau-volet').forEach(v => { v.hidden = v.dataset.volet !== id; });
}
if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
  document.addEventListener('click', e => {
    const b = e.target && e.target.closest ? e.target.closest('#resultCommune .panneau-onglet') : null;
    if (b) choisirVoletPanneau(b.dataset.volet);
  });
}


// fonction pour selectionner une commune de comparaison
// Comparaison de deux unités : la meilleure valeur en gras (tous les indicateurs et scores vont dans le sens « plus haut = mieux » ; égalité : aucune des deux)
function enGrasSiMeilleur(texte, v, autre) {
  return (Number.isFinite(v) && Number.isFinite(autre) && v > autre) ? `<strong>${texte}</strong>` : texte;
}

  function afficherComparaison(communeNom1) {
  const comparaisonDiv = document.getElementById("comparaisonCommune");
  const select = document.getElementById("communeSelectComparaison");
  if (!comparaisonDiv || !select) return;       // panneau pas (encore) rendu
  comparaisonDiv.style.display = "block";

  select.innerHTML = '<option value="">-- Sélectionner une commune --</option>';

  // Tri par ordre alphabetique
  const communesTriees = Object.keys(indicateursCommune).sort((a, b) => a.localeCompare(b, 'fr'))
  for (const nom of communesTriees) {
    if (nom !== communeNom1) {
      const option = document.createElement("option");
      option.value = nom;
      option.textContent = nom;
      select.appendChild(option);
    }
  }

  document.getElementById("validerComparaison").onclick = () => {
    const communeNom2 = select.value;
    if (!communeNom2) {        // bulle du navigateur sur la liste elle-même, plutôt qu'une alerte
      select.setCustomValidity('Choisissez une commune à comparer.');
      select.reportValidity();
      select.addEventListener('change', () => select.setCustomValidity(''), { once: true });
      return;
    }
    afficherResultatComparaison(communeNom1, communeNom2);
  };
}

// fonction pour afficher le resultat de comparaison
  function afficherResultatComparaison(commune1, commune2) {

  for (const commune of [...Dejasurligner]){
      console.log(Dejasurligner)
      reinitialiserStyleCommune(commune, indicateursCommune);
      const index = Dejasurligner.indexOf(commune);
      if (index !== -1) {
        Dejasurligner.splice(index, 1); // supprime l'élément à l'index trouvé
        console.log(`${commune} a été supprimée.`);
      } else {
        console.log(`${nomCommune} n'existe pas dans le tableau.`);
      }
       console.log(commune)
       console.log(Dejasurligner)
  }
  console.log(Dejasurligner)
  surlignerCommune(commune1, COULEUR_SELECTION);
  surlignerCommune(commune2, COULEUR_SELECTION);

  comparaisonEnCours = { commune1, commune2 }; // 👈 Sauvegarde
  const data1 = indicateursCommune[commune1];
  const data2 = indicateursCommune[commune2];

  // 🧽 Nettoyer le contenu précédent
  const comparaisonDiv = document.getElementById("comparaisonCommune");
  // Supprime tout sauf le formulaire de sélection
  while (comparaisonDiv.children.length > 3) {
    comparaisonDiv.removeChild(comparaisonDiv.lastChild);
  }

  let html = `
  <h3>Comparaison entre <strong>${commune1}</strong> et <strong>${commune2}</strong></h3>
  <table border="1" style="width:100%; border-collapse: collapse; text-align: center;">
    <thead>
      <tr>
        <th>Indicateur</th>
        <th>${commune1}</th>
        <th>${commune2}</th>
      </tr>
    </thead>
    <tbody>
`;

 const valeurIndice1 = indiceFinale[commune1];
 const valeurIndice2 = indiceFinale[commune2];

for (const indicateur in data1) {
  const description = DESCRIPTIONS_INDICATEURS[indicateur];
  if (data2[indicateur] !== undefined) {
    html += `
      <tr class="${classeDimension(indicateur).trim()}">
        <td style="position: relative;">
          ${libelleTableauIndicateur(indicateur)}
          <button class="info-button" data-indicator="${indicateur}" onclick="toggleIndicatorInfo(event, '${indicateur}_comp')" aria-label="Définition de l’indicateur" aria-expanded="false" style="float: right; margin-left: 8px;"><span class="aide-icone" aria-hidden="true">?</span>Définition
          </button>
        </td>
        <td>${enGrasSiMeilleur(celluleNote(indicateur, data1[indicateur]), data1[indicateur], data2[indicateur])}</td>
        <td>${enGrasSiMeilleur(celluleNote(indicateur, data2[indicateur]), data2[indicateur], data1[indicateur])}</td>
      </tr>
      <tr id="info-row-${indicateur}_comp" style="display: none;">
        <td colspan="3" style="background: #f0f8ff; padding: 10px; border-left: 3px solid #4a90e2;">
          <button class="info-close-button" onclick="closeIndicatorInfo('${indicateur}_comp')" aria-label="Close">✕</button>
          <p data-indicator-desc="${indicateur}_comp">${description}</p>
        </td>
      </tr>
    `;
  }
}

html += `
      <tr>
        <td>${"OppChoVec"}</td>
        <td>${enGrasSiMeilleur(valeurIndice1.toFixed(2) + '/10', valeurIndice1, valeurIndice2)}</td>
        <td>${enGrasSiMeilleur(valeurIndice2.toFixed(2) + '/10', valeurIndice2, valeurIndice1)}</td>
      </tr>
    </tbody>
  </table>
`;

  const resultDiv = document.createElement("div");
  resultDiv.innerHTML = html;
  comparaisonDiv.appendChild(resultDiv);
}


// fonction de réinitialisation : toutes les communes reprennent leurs valeurs d'origine
  function reinitialiserValeurs(commune) {
    indicateursCommune = structuredClone(indicateursOrigine);
    sousComposantesCommune = structuredClone(sousComposantesOrigine);
    const avant = indiceFinale[commune];
    recalculerCarteOppChoVec();
    afficherCommune(commune);
    afficherMessageRecalcul('Valeurs d\'origine rétablies pour toutes les communes.', avant, indiceFinale[commune]);
}

// Message sous les boutons Recalculer / Réinitialiser (à la place d'une alerte) : score avant → après
function afficherMessageRecalcul(texte, avant, apres) {
  const zone = document.getElementById('message-recalcul');
  if (!zone) return;
  const f = v => (typeof v === 'number' && isFinite(v)) ? v.toFixed(2).replace('.', ',') : '–';
  let detail = '';
  if (typeof avant === 'number' && typeof apres === 'number') {
    const d = apres - avant;
    const ecart = Math.abs(d) < 0.005 ? 'inchangé' : `${d > 0 ? '+' : '−'}${f(Math.abs(d))}`;
    detail = `<br><strong>Score OppChoVec : ${f(avant)} → ${f(apres)}</strong> (${ecart})`;
  }
  zone.innerHTML = `✔ ${texte}${detail}`;
  zone.hidden = false;
}

// fonction pour recalculer l'indice après modification des valeurs d'indicateur
  function recalculerIndice(selectedCommune) {
  const communeData = indicateursCommune[selectedCommune];
  if (!communeData) return;

  // Étape 1 : valeurs brutes reconstruites depuis la position des sliders (0-100 % de l'échelle corse)
  for (const indicateur in communeData) {
    const input = document.getElementById(indicateur);
    if (input) {
      communeData[indicateur] = valeurBruteDepuisSlider(indicateur, input);
    }
  }

  // Indicateurs décomposés : recalculés par leur formule seulement si une sous-composante a bougé
  if (brouillonSousComp && brouillonSousComp.commune === selectedCommune) {
    for (const [indicateur, apres] of Object.entries(brouillonSousComp.valeurs)) {
      const avant = sousComposantesCommune[selectedCommune][indicateur];
      if (Object.keys(apres).some(k => apres[k] !== avant[k])) {
        sousComposantesCommune[selectedCommune][indicateur] = { ...apres };
        communeData[indicateur] = SOUS_COMPOSANTES[indicateur].calcul(apres);
      }
    }
  }

  // Étape 2 : recalcul complet avec les références figées (seule cette commune bouge)
  const avant = indiceFinale[selectedCommune];
  recalculerCarteOppChoVec();
  afficherCommune(selectedCommune);

  afficherMessageRecalcul('Indice recalculé avec vos valeurs. La carte en tient compte jusqu\'à « Réinitialiser ».', avant, indiceFinale[selectedCommune]);

  // Puis si une comparaison est en cours, on met à jour si nécessaire
  if (
    comparaisonEnCours &&
    (comparaisonEnCours.commune1 === selectedCommune || comparaisonEnCours.commune2 === selectedCommune)
  ) {
    afficherResultatComparaison(comparaisonEnCours.commune1, comparaisonEnCours.commune2);
  }
}


// fonction de rangement et de tri des communes pour la selection
  function populateCommuneSelect(data) {
    const select = document.getElementById("communeSelect");
    select.innerHTML = `<option value="">${libelleChoixUnite()}</option>`;

    // 🔤 Trier les noms de communes
    const communesTriees = Object.keys(data).sort((a, b) => a.localeCompare(b, 'fr'));

    for (const commune of communesTriees) {
      const option = document.createElement("option");
      option.value = commune;
      option.textContent = commune;
      select.appendChild(option);
    }

    console.log("✅ Communes chargées et triées par ordre alphabétique");
}


    // Ne dessine rien : l'appelant enchaîne sur recalculerCarteOppChoVec(), qui dessine les cartes avec les bons indices
    function calculerIndicateurs(data_indicateurs) {
      // Les données sont déjà calculées dans le JSON avec valeurs normalisées 0-10
      console.log("Chargement des données précalculées (normalisées 0-10)...");

      const data_indicateurs_dict = {};
      const data_dimensions_scores_dict = {};
      const indiceFinal = {};

      // Détecter le format du JSON
      const premiereEntree = Object.entries(data_indicateurs)[0];
      const formatAvecZone = premiereEntree && premiereEntree[1].hasOwnProperty("Zone");

      console.log(`Format JSON détecté: ${formatAvecZone ? 'avec champ Zone' : 'clés directes (communes)'}`);

      for (const [key, valeurs] of Object.entries(data_indicateurs)) {
        // Récupérer le nom de commune selon le format
        let commune;
        if (formatAvecZone) {
          // Format ancien: {"0": {"Zone": "Afa", ...}}
          commune = valeurs["Zone"];
          if (!commune) continue;
        } else {
          // Format nouveau: {"Afa": {...}}
          commune = key;
        }

        // Extraire les indicateurs bruts
        data_indicateurs_dict[commune] = {
          "Indicateur_Opp1": valeurs["Opp1"],
          "Indicateur_Opp2": valeurs["Opp2"],
          "Indicateur_Opp3": valeurs["Opp3"],
          "Indicateur_Opp4": valeurs["Opp4"],
          "Indicateur_Cho1": valeurs["Cho1"],
          "Indicateur_Cho2": valeurs["Cho2"],
          "Indicateur_Vec1": valeurs["Vec1"],
          "Indicateur_Vec2": valeurs["Vec2"],
          "Indicateur_Vec3": valeurs["Vec3"],
          "Indicateur_Vec4": valeurs["Vec4"]
        };

        // Utiliser les scores NORMALISES 0-10
        data_dimensions_scores_dict[commune] = {
          "Score_Opp": valeurs["Score_Opp_0_10"] || valeurs["Score_Opp"],
          "Score_Cho": valeurs["Score_Cho_0_10"] || valeurs["Score_Cho"],
          "Score_Vec": valeurs["Score_Vec_0_10"] || valeurs["Score_Vec"]
        };
        // Stocker aussi les scores bruts 0-1 pour le calcul p_k Betti (CV scale-invariant 0-1)
        scoresParCommuneRaw01[commune] = {
          "Score_Opp": valeurs["Score_Opp"],
          "Score_Cho": valeurs["Score_Cho"],
          "Score_Vec": valeurs["Score_Vec"]
        };

        // Utiliser OppChoVec normalisé 0-10
        indiceFinal[commune] = valeurs["OppChoVec_0_10"] || valeurs["OppChoVec"];
      }

      console.log(`✅ ${Object.keys(indiceFinal).length} communes chargées`);
      console.log("Exemples de communes:", Object.keys(indiceFinal).slice(0, 5));

      // Sauvegarde dans les variables globales
      indicateursCommune = data_indicateurs_dict;
      indiceFinale = indiceFinal;
      scoresParCommune = data_dimensions_scores_dict;

      // Références figées (bornes min-max, p_k, Jenks) calculées une fois sur les données d'origine
      indicateursOrigine = structuredClone(data_indicateurs_dict);
      bornesRef = minmax(indicateursOrigine);
      bornesScoresRef = minmax(calculerScores01(indicateursOrigine));
      refParModePk = {};
      rafraichirOngletsCommune();

      return indiceFinale;
    }

// fonction de calcul de l'indicateur de vien-être
function calculerIndiceBienEtre(scoresParCommune, pkValues = [1, 1, 1]) {
  const alpha = 2.5;
  const beta = 1.5;

  const bienEtreParCommune = {};

  for (const commune in scoresParCommune) {
    const scores = scoresParCommune[commune];

    // Extraire et élever les scores à la puissance beta
    const dik = [
      scores.Score_Opp,
      scores.Score_Cho,
      scores.Score_Vec
    ].map(score => Math.pow(score, beta));

    // Somme pondérée
    let sommePonderee = 0;
    for (let i = 0; i < pkValues.length; i++) {
      sommePonderee += pkValues[i] * dik[i];
    }

    // Calcul de l'indice final
    const indice = (1 / 3) * Math.pow(sommePonderee, alpha / beta);

    bienEtreParCommune[commune] = indice;
  }

  return bienEtreParCommune;
}


// === Calcul du vrai p_k selon Betti et al. (2008) ===
// Attend les scores 0-1 (bruts) pour le CV — invariance d'échelle correcte
function calculerPkBetti(scores01) {
    return detailPkBetti(scores01).pk;
}

// Les deux facteurs et le poids final : { p1, p2, pk } (Opp, Cho, Vec)
function detailPkBetti(scores01) {
    const communes = Object.keys(scores01);
    const dims = ['Score_Opp', 'Score_Cho', 'Score_Vec'];
    const data = dims.map(dim => communes.map(c => scores01[c][dim]));

    // p¹_k = cv_k = std / mean (coefficient de variation)
    const p1 = data.map(arr => {
        const mean = arr.reduce((a, b) => a + b, 0) / arr.length;
        const variance = arr.reduce((a, b) => a + (b - mean) ** 2, 0) / arr.length;
        return mean === 0 ? 0 : Math.sqrt(variance) / mean;
    });

    // Corrélation de Pearson entre deux vecteurs
    function pearsonCorr(a, b) {
        const n = a.length;
        const meanA = a.reduce((s, x) => s + x, 0) / n;
        const meanB = b.reduce((s, x) => s + x, 0) / n;
        const num = a.reduce((s, x, i) => s + (x - meanA) * (b[i] - meanB), 0);
        const denA = Math.sqrt(a.reduce((s, x) => s + (x - meanA) ** 2, 0));
        const denB = Math.sqrt(b.reduce((s, x) => s + (x - meanB) ** 2, 0));
        return (denA * denB === 0) ? 0 : num / (denA * denB);
    }

    // p²_k = 1 / mean(|ρ_{k,k'}|) pour tous k' (incl. k lui-même, ρ_{k,k}=1)
    const p2 = data.map((a) => {
        const avgCorr = data.reduce((s, b) => s + Math.abs(pearsonCorr(a, b)), 0) / data.length;
        return avgCorr === 0 ? 0 : 1 / avgCorr;
    });

    // p_k = p¹_k × p²_k, normalisé pour que Σp_k = 1
    const pkRaw = p1.map((v, i) => v * p2[i]);
    const sum = pkRaw.reduce((a, b) => a + b, 0);
    return { p1, p2, pk: sum === 0 ? [1/3, 1/3, 1/3] : pkRaw.map(v => v / sum) };
}

// === Jenks Natural Breaks (programmation dynamique) ===
function calculerJenksBreaks(values, nClasses) {
    const sorted = [...values].filter(v => isFinite(v)).sort((a, b) => a - b);
    const n = sorted.length;
    if (n <= nClasses) return sorted.slice(1);

    // Sommes préfixes pour calculer SSQ(i,j) en O(1)
    const prefSum = new Float64Array(n + 1);
    const prefSumSq = new Float64Array(n + 1);
    for (let i = 0; i < n; i++) {
        prefSum[i + 1] = prefSum[i] + sorted[i];
        prefSumSq[i + 1] = prefSumSq[i] + sorted[i] * sorted[i];
    }
    // SSQ des éléments sorted[i..j] (0-indexés, inclusifs)
    function ssd(i, j) {
        const cnt = j - i + 1;
        const sum = prefSum[j + 1] - prefSum[i];
        const sumSq = prefSumSq[j + 1] - prefSumSq[i];
        return sumSq - (sum * sum) / cnt;
    }

    // dp[i][k] = min SSQ pour les i premiers éléments en k classes
    const dp = Array.from({length: n + 1}, () => new Float64Array(nClasses + 1).fill(Infinity));
    const prev = Array.from({length: n + 1}, () => new Int32Array(nClasses + 1));
    dp[0][0] = 0;
    for (let i = 1; i <= n; i++) {
        dp[i][1] = ssd(0, i - 1); // variance réelle des i premiers éléments en 1 classe
        prev[i][1] = 0;
    }

    for (let k = 2; k <= nClasses; k++) {
        for (let i = k; i <= n; i++) {
            for (let m = k - 1; m < i; m++) {
                const cost = dp[m][k - 1] + ssd(m, i - 1);
                if (cost < dp[i][k]) {
                    dp[i][k] = cost;
                    prev[i][k] = m;
                }
            }
        }
    }

    // Backtracking : sorted[m-1] = dernier élément de la classe gauche (convention jenkspy)
    const breaks = [];
    let k = nClasses;
    let i = n;
    while (k > 1) {
        const m = prev[i][k];
        breaks.unshift(sorted[m - 1]);
        i = m;
        k--;
    }
    return breaks; // nClasses-1 seuils internes
}

// Scores de dimension 0-1 à partir des indicateurs bruts (min-max sur les bornes figées)
function calculerScores01(indicateurs) {
    return calculerScoresParCommune(normaliserDonnees(indicateurs, bornesRef.min, bornesRef.max));
}

// Passage 0-10 des scores de dimension avec les bornes figées (identique au JSON sur les données d'origine)
function scoresDimension0a10(scores01) {
    const scores = {};
    for (const commune in scores01) {
        scores[commune] = {};
        for (const dim of ['Score_Opp', 'Score_Cho', 'Score_Vec']) {
            const min = bornesScoresRef.min[dim], max = bornesScoresRef.max[dim];
            scores[commune][dim] = (max === min) ? 5 : ((scores01[commune][dim] - min) / (max - min)) * 10;
        }
    }
    return scores;
}

// p_k, bornes de l'indice brut et seuils Jenks d'un mode p_k, figés sur les données d'origine
function referencePk(mode) {
    if (!refParModePk[mode]) {
        const scoresOrigine = calculerScores01(indicateursOrigine);
        const pk = mode === 'betti' ? calculerPkBetti(scoresOrigine) : [1, 1, 1];
        const brut = Object.values(calculerIndiceBienEtre(scoresOrigine, pk));
        const min = Math.min(...brut), max = Math.max(...brut);
        const norm = brut.map(v => (max === min) ? 5 : ((v - min) / (max - min)) * 10);
        refParModePk[mode] = { pk, min, max, jenks: [0, ...calculerJenksBreaks(norm, 5), 10] };
    }
    return refParModePk[mode];
}

function recalculerCarteOppChoVec() {
    if (!bornesRef) {
        console.warn('Indicateurs non chargés');
        return;
    }

    const ref = referencePk(modeCalculPk);
    const pkValues = ref.pk;

    console.log(`[p_k mode=${modeCalculPk}] Opp=${pkValues[0].toFixed(4)} Cho=${pkValues[1].toFixed(4)} Vec=${pkValues[2].toFixed(4)} (somme=${pkValues.reduce((a,b)=>a+b,0).toFixed(4)})`);

    // Scores recalculés depuis les indicateurs courants (éventuellement modifiés via les sliders)
    scoresParCommuneRaw01 = calculerScores01(indicateursCommune);
    scoresParCommune = scoresDimension0a10(scoresParCommuneRaw01);
    const indiceBrut = calculerIndiceBienEtre(scoresParCommuneRaw01, pkValues);

    // Renormaliser 0-10 avec les bornes figées : une commune modifiée ne déplace pas les autres
    const indiceNorm = {};
    for (const commune in indiceBrut) {
        indiceNorm[commune] = (ref.max === ref.min) ? 5
            : ((indiceBrut[commune] - ref.min) / (ref.max - ref.min)) * 10;
    }

    seuilsJenks['oppchovec'] = ref.jenks;
    console.log('[Jenks oppchovec]', seuilsJenks['oppchovec'].map(v => v.toFixed(3)).join(' | '));

    // Échelle EPCI (case « EPCI » de la barre du haut) : les unités affichées deviennent les EPCI ; les communes restent la base du calcul (epci.js)
    let geoAffichee = communeJson, indiceAffiche = indiceNorm, scoresAffiches = scoresParCommune;
    if (typeof echelleEstEPCI === 'function') {
        epciMemoriserBase(indiceNorm, scoresParCommune);
        if (echelleEstEPCI() && epciDonnees) {
            const vue = epciVue();
            geoAffichee = vue.geo; indiceAffiche = vue.indice; scoresAffiches = vue.scores;
        }
    }

    indiceFinale = indiceAffiche;
    scoresParCommune = scoresAffiches;

    afficherToutesLesCartes(geoAffichee, indiceAffiche, scoresAffiches);

    majAffichagePk(pkValues);
    if (typeof rafraichirEPCI === 'function') rafraichirEPCI();   // onglet EPCI (suit le mode p_k et les indicateurs courants)

    // Mettre à jour l'affichage de la commune sélectionnée si présent
    const communeSelectEl = document.getElementById('communeSelect');
    if (communeSelectEl && communeSelectEl.value) {
        afficherCommune(communeSelectEl.value);
    }

    // Mettre à jour la dominance si déjà initialisée
    if (dominanceInitialise) {
        dominanceInitialise = false;
        initialiserOngletDominance();
    }
    // Onglet « Comparer ma commune » : catégories et fourchettes suivent les scores courants (simulation comprise)
    if (typeof rafraichirComparer === 'function') rafraichirComparer();
    if (typeof electreRafraichir === 'function') electreRafraichir();   // onglet ELECTRE TRI (suit les indicateurs courants, curseurs compris)
}

function majAffichagePk(pkValues) {
    const info = document.getElementById('pk-values-display');
    if (!info) return;
    const pct = v => (v * 100).toLocaleString('fr-FR', { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + ' %';
    info.innerHTML = `Opportunités : <strong>${pct(pkValues[0])}</strong><br>Choix : <strong>${pct(pkValues[1])}</strong><br>Vécu : <strong>${pct(pkValues[2])}</strong>`;
}

// fonction de calcul des valeurs des dimensions de OppChoVec
function calculerScoresParCommune(dataNormalise) {
  const oppPonderation = {
    "Opp1": 0.25, "Opp2": 0.25, "Opp3": 0.25, "Opp4": 0.25
  };

  const choPonderation = {
    "Cho1": 0.50, "Cho2": 0.50
  };

  const vecPonderation = {
    "Vec1": 0.25, "Vec2": 0.25, "Vec3": 0.25, "Vec4": 0.25
  };

  function calcDik(indicateurs, ponderations) {
    const valeurs = [];
    const poids = [];

    for (const cle in ponderations) {
      if (cle in indicateurs) {
        valeurs.push(indicateurs[cle]);
        poids.push(ponderations[cle]);
      }
    }

    // Vérifier que nous avons des valeurs
    if (!valeurs || valeurs.length === 0 || !poids || poids.length === 0) {
      console.warn("Aucune valeur trouvée pour les pondérations:", ponderations);
      return 0;
    }

    const sommePoids = poids.reduce((a, b) => a + b, 0);
    if (sommePoids === 0) return 0;

    const produit = valeurs.map((v, i) => v * poids[i]);
    const sommeProduit = produit.reduce((a, b) => a + b, 0);

    return sommeProduit / sommePoids;
  }

  const scores = {};

  for (const commune in dataNormalise) {
    const indicateursBruts = dataNormalise[commune];

    const indicateursSimplifies = {};
    for (const k in indicateursBruts) {
      const nom = k.replace("Indicateur_", "").trim();
      indicateursSimplifies[nom] = parseFloat(indicateursBruts[k]);
    }

    const scoreOpp = calcDik(indicateursSimplifies, oppPonderation);
    const scoreCho = calcDik(indicateursSimplifies, choPonderation);
    const scoreVec = calcDik(indicateursSimplifies, vecPonderation);

    scores[commune] = {
      Score_Opp: scoreOpp,
      Score_Cho: scoreCho,
      Score_Vec: scoreVec
    };
  }
  return scores;
}


// fonction de normalisation des données dans la méthode OppChoVec
function normaliserDonnees(data, minVals, maxVals) {
  const dataNormalise = {};

  for (const commune in data) {
    const indicateurs = data[commune];
    const communeData = {};

    for (const indicateur in indicateurs) {
      const valeur = indicateurs[indicateur];
      const minX = minVals[indicateur] ?? 0;
      const maxX = maxVals[indicateur] ?? 1;

      let normVal;
      if (maxX === minX) {
        normVal = 0;
      } else {
        normVal = (valeur - minX) / (maxX - minX);
      }

      communeData[indicateur] = normVal;
    }

    dataNormalise[commune] = communeData;
  }

  return dataNormalise;
}

// function min max pour la normalisation des données. Cette fonction nous permet de retenir le min et max parmi les valeurs d'indicateur
function minmax(data) {
  const data_indicateurs_min_dict = {};
  const data_indicateurs_max_dict = {};

  // Récupère toutes les clés des indicateurs depuis la première commune
  const keys = Object.keys(Object.values(data)[0]);

  keys.forEach((key) => {
    let valeurs = [];

    for (const commune in data) {
      if (data[commune][key] !== undefined) {
        valeurs.push(data[commune][key]);
      }
    }

    data_indicateurs_min_dict[key] = Math.min(...valeurs);
    data_indicateurs_max_dict[key] = Math.max(...valeurs);
  });

  return {
    min: data_indicateurs_min_dict,
    max: data_indicateurs_max_dict
  };
}

// invalidateSize différé : la carte a pu être détruite entre-temps (ex. bascule du mode p_k juste après l'ouverture d'un onglet),
// ce que Leaflet signale par une exception sur une carte déjà retirée
function invaliderTailleApres(carte, delai = 150) {
    setTimeout(() => {
        try { carte.invalidateSize(); } catch (e) { /* carte détruite entre-temps : rien à redimensionner */ }
    }, delai);
}


// ONGLET DOMINANCE
// ==============================================================================
// Couches de non-dominance sur les scores de dimension (voir dominance.js). Indépendant des pondérations.

let dominanceInitialise = false;
let _carteDominance = null;        // carte Leaflet dominance (hors sync)
let dominanceLayerRef = null;
let dominanceResultat = null;
let dominanceSelection = null;

// Rampe séquentielle (YlGnBu, ColorBrewer) : couche 1 = teinte la plus foncée
const DOMINANCE_RAMPE = ['#081d58', '#253494', '#225ea8', '#1d91c0', '#41b6c4', '#7fcdbb', '#c7e9b4', '#edf8b1', '#ffffd9'];

function couleurCouche(couche, nbCouches) {
    const t = nbCouches <= 1 ? 0 : (couche - 1) / (nbCouches - 1) * (DOMINANCE_RAMPE.length - 1);
    const i = Math.min(Math.floor(t), DOMINANCE_RAMPE.length - 2), f = t - i;
    const hex = (c, k) => parseInt(c.slice(1 + 2 * k, 3 + 2 * k), 16);
    const mix = k => Math.round(hex(DOMINANCE_RAMPE[i], k) * (1 - f) + hex(DOMINANCE_RAMPE[i + 1], k) * f);
    return `rgb(${mix(0)},${mix(1)},${mix(2)})`;
}

// Unités de l'analyse de dominance : les communes, ou les EPCI quand l'échelle « EPCI » est cochée (scoresParCommune et geoUnites() les suivent)
const dominanceUnite = (n = 1, maj = false) => {
    const mot = enModeEpci() ? 'EPCI' : 'commune' + (n > 1 ? 's' : '');
    return maj ? mot.charAt(0).toUpperCase() + mot.slice(1) : mot;
};

function initialiserOngletDominance() {
    if (dominanceInitialise) {
        setTimeout(() => { if (_carteDominance) _carteDominance.invalidateSize(); }, 100);
        return;
    }
    if (_carteDominance) {
        _carteDominance.remove();
        _carteDominance = null;
        dominanceLayerRef = null;
        document.getElementById('map-dominance').innerHTML = '';
    }
    const geoDominance = typeof geoUnites === 'function' ? geoUnites() : communeJson;
    if (!geoDominance || !geoDominance.features || !scoresParCommune || Object.keys(scoresParCommune).length === 0) {
        console.warn('Dominance: données non prêtes');
        return;
    }
    dominanceInitialise = true;
    dominanceSelection = null;

    const res = calculerDominance(scoresParCommune);
    dominanceResultat = res;
    const nb = res.nbCouches;
    const exclues = new Map(res.exclues.map(e => [e.commune, e.manquantes]));
    const nomDimension = { Score_Opp: 'Opp', Score_Cho: 'Cho', Score_Vec: 'Vec' };

    // Légende : une ligne par couche, avec son effectif
    document.getElementById('dominance-legend').innerHTML =
        res.effectifs.map((n, i) => `<div class="dominance-legend-row"><span class="dominance-swatch" style="background:${couleurCouche(i + 1, nb)}"></span>Couche ${i + 1} — ${n} ${dominanceUnite(n)}</div>`).join('') +
        (exclues.size ? '<div class="dominance-legend-row"><span class="dominance-swatch" style="background:#ccc"></span>Sans couche (valeur manquante)</div>' : '');
    document.getElementById('dominance-excluded').innerHTML = exclues.size
        ? `${exclues.size} ${dominanceUnite(exclues.size)} exclue${exclues.size > 1 ? 's' : ''} du calcul (valeur manquante, aucune couche) : ` +
          res.exclues.map(e => `${echapperHtml(e.commune)} (${e.manquantes.map(d => nomDimension[d]).join(', ')})`).join(' ; ')
        : `Aucune ${dominanceUnite()} exclue : les 3 scores sont renseignés pour toutes les ${enModeEpci() ? 'EPCI' : 'communes'}.`;
    document.getElementById('dominance-fiche').innerHTML = `<p class="dominance-hint">Cliquez sur ${enModeEpci() ? 'un EPCI' : 'une commune'} de la carte pour afficher sa fiche.</p>`;

    const carte = L.map(document.getElementById('map-dominance'), {
        center: [42.0, 9.0], zoom: 8, zoomSnap: 0.1, zoomDelta: 0.1
    });
    _carteDominance = carte;   // pas dans cartes[] : pas de synchronisation avec les autres cartes
    carte.getContainer().style.backgroundColor = '#ffffff';
    ajouterCopyright(carte);

    const style = nom => ({
        fillColor: res.couches[nom] ? couleurCouche(res.couches[nom], nb) : '#ccc',
        color: nom === dominanceSelection ? '#d00000' : '#333',
        weight: nom === dominanceSelection ? 2.5 : 0.8,
        fillOpacity: 0.85
    });
    dominanceLayerRef = L.geoJSON(geoDominance, {
        style: feature => style(feature.properties.nom),
        onEachFeature: (feature, layer) => {
            const nom = feature.properties.nom;
            layer._dominanceNom = nom;
            layer.on('click', () => dominanceAfficherFiche(nom));
            layer.bindTooltip(`<strong>${echapperHtml(nom)}</strong><br>${res.couches[nom] ? 'Couche ' + res.couches[nom] : 'Sans couche (valeur manquante)'}`);
        }
    }).addTo(carte);
    dominanceLayerRef._style = style;
    invaliderTailleApres(carte);
}

function dominanceAfficherFiche(nom) {
    const res = dominanceResultat;
    if (!res) return;
    dominanceSelection = nom;
    if (dominanceLayerRef) {
        dominanceLayerRef.eachLayer(l => {
            l.setStyle(dominanceLayerRef._style(l._dominanceNom));
            if (l._dominanceNom === nom) l.bringToFront();
        });
    }
    const s = scoresParCommune[nom] || {};
    const fmt = v => (typeof v === 'number' && Number.isFinite(v)) ? v.toFixed(2) : 'manquant';
    const scoresHtml = `<table>
        <tr><td>Opportunités (Opp)</td><td><strong>${fmt(s.Score_Opp)}</strong></td></tr>
        <tr><td>Choix (Cho)</td><td><strong>${fmt(s.Score_Cho)}</strong></td></tr>
        <tr><td>Vécu (Vec)</td><td><strong>${fmt(s.Score_Vec)}</strong></td></tr></table>`;
    const liste = noms => noms.length
        ? `<div class="dominance-liste">${[...noms].sort((a, b) => a.localeCompare(b, 'fr')).map(n => `<button type="button" class="dominance-lien" data-commune="${echapperHtml(n)}">${echapperHtml(n)}</button>`).join(', ')}</div>`
        : '<div class="dominance-liste">—</div>';
    let html = `<h4>${echapperHtml(nom)}</h4>`;
    if (!res.couches[nom]) {
        const e = res.exclues.find(x => x.commune === nom);
        html += `<p>Aucune couche : valeur manquante sur ${e ? e.manquantes.join(', ') : 'au moins une dimension'}. ${dominanceUnite(1, true)} exclu${enModeEpci() ? '' : 'e'} du calcul.</p>${scoresHtml}`;
    } else {
        const dom = res.dominants[nom], dos = res.domines[nom];
        html += `<p>Couche <strong>${res.couches[nom]}</strong> sur ${res.nbCouches}</p>${scoresHtml}
            <h5>${dominanceUnite(2, true)} qui la dominent (${dom.length})</h5>${liste(dom)}
            <h5>${dominanceUnite(2, true)} qu'elle domine (${dos.length})</h5>${liste(dos)}`;
    }
    const fiche = document.getElementById('dominance-fiche');
    fiche.innerHTML = html;
    fiche.querySelectorAll('.dominance-lien').forEach(b => b.addEventListener('click', () => dominanceAfficherFiche(b.dataset.commune)));
}

// Gestion des onglets
document.addEventListener('DOMContentLoaded', () => {
    const boutons = document.querySelectorAll('.tab-button'), contenus = document.querySelectorAll('.tab-content');
    const aLOuverture = { dominancetab: initialiserOngletDominance, comparertab: initialiserOngletComparer };       // Évolution et ELECTRE TRI s'initialisent dans leur fichier
    boutons.forEach(bouton => bouton.addEventListener('click', () => {
        const onglet = bouton.dataset.tab;
        boutons.forEach(b => b.classList.remove('active'));
        contenus.forEach(c => c.classList.remove('active'));
        bouton.classList.add('active');
        document.getElementById(onglet).classList.add('active');
        if (aLOuverture[onglet]) aLOuverture[onglet]();
        const carte = cartes[onglet.replace('tab', '')];
        if (carte) invaliderTailleApres(carte, 100);
    }));
});
