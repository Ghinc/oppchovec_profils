// Petites fonctions partagées par tous les scripts de l'appli (chargé en premier).

// Texte -> HTML sans risque (valeurs d'attribut comprises)
function echapperHtml(s) {
    return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

if (typeof module !== 'undefined' && module.exports) module.exports = { echapperHtml };
