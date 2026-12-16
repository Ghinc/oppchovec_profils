// Applique config_site.js : sans l'option, l'onglet Évolution (bouton et contenu) est retiré de la page.
(function () {
  if (window.SITE_EVOLUTION) return;
  document.querySelectorAll('[data-tab="evolutiontab"], #evolutiontab').forEach(function (e) { e.remove(); });
})();

// Onglet Dominance : masqué sur ce site (remplacé par « Comparer ma commune »). Le code reste ; pour le réafficher : window.SITE_DOMINANCE = true.
(function () {
  if (window.SITE_DOMINANCE) return;
  document.querySelectorAll('[data-tab="dominancetab"], #dominancetab').forEach(function (e) { e.remove(); });
})();

// Onglet « Comparer ma commune » : proposé par défaut ; window.SITE_COMPARER = false le retire.
// La ligne de fourchette de rang du panneau de la commune et de la fiche EPCI reste affichée dans tous les cas.
(function () {
  if (window.SITE_COMPARER !== false) return;
  document.querySelectorAll('[data-tab="comparertab"], #comparertab').forEach(function (e) { e.remove(); });
})();

// Profil choisi sur la page d'accueil (index.html → outil.html?profil=citoyen|decideur|chercheur).
// Pour l'instant les trois profils ouvrent le même outil : le profil est noté sur <body data-profil> (pour adapter
// l'interface plus tard) et rappelé en haut du panneau, avec un lien de retour vers l'accueil.
(function () {
  var PROFILS = { citoyen: 'Citoyen·ne', decideur: 'Décideur·se', chercheur: 'Chercheur·se' };
  var profil = new URLSearchParams(window.location.search).get('profil');
  // Onglet ELECTRE TRI : réservé au profil chercheur
  if (profil !== 'chercheur') document.querySelectorAll('[data-tab="electretab"], #electretab, .electre-volets, .electre-aide-commune, #electre-parametres').forEach(function (e) { e.remove(); });
  // Premier onglet propre à un profil, ouvert à l'arrivée : « Calcul » (chercheur), « Ma commune en bref » (décideur) ; retiré pour les autres
  [['calcultab', 'chercheur'], ['breftab', 'decideur']].forEach(function (paire) {
    var elements = document.querySelectorAll('[data-tab="' + paire[0] + '"], #' + paire[0]);
    if (profil !== paire[1]) { elements.forEach(function (e) { e.remove(); }); return; }
    document.querySelectorAll('.tab-button.active, .tab-content.active').forEach(function (e) { e.classList.remove('active'); });
    elements.forEach(function (e) { e.classList.add('active'); });
  });
  if (!PROFILS[profil]) return;
  document.body.setAttribute('data-profil', profil);
  var aside = document.querySelector('#app > aside');
  if (!aside) return;
  var bandeau = document.createElement('div');
  bandeau.className = 'profil-bandeau';
  bandeau.innerHTML = '<span>Profil : <strong>' + PROFILS[profil] + '</strong></span>' +
    '<a href="index.html">← Changer de profil</a>';
  aside.insertBefore(bandeau, aside.firstChild);
})();
