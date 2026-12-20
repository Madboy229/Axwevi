/**
 * AXWEVI : API des réservations (Google Apps Script)
 * ---------------------------------------------------------------------------
 * À coller dans Extensions > Apps Script depuis le Google Sheet, puis à
 * déployer en Application Web (voir docs/INSTALLATION.md).
 *
 * AVANT DE DÉPLOYER : remplacer CHANGE_MOI_CLE_SECRETE par une vraie clé.
 * Cette clé ne doit jamais être recopiée dans un fichier du dépôt GitHub.
 */

// --- Réglages ---------------------------------------------------------------

var SHEET_NAME = 'Reservations';

// Clé qui protège la lecture et la modification des réservations.
var ADMIN_KEY = 'CHANGE_MOI_CLE_SECRETE';

// Email prévenu à chaque nouvelle demande. Laisser '' pour désactiver.
var NOTIFY_EMAIL = '';

// L'ordre reprend exactement celui de la feuille existante ; « Plats » et
// « VIP » sont ajoutés à la fin. Les insérer à leur place logique décalerait
// toutes les réservations déjà enregistrées d'une colonne.
var HEADERS = ['ID', 'Horodatage', 'Nom', 'Telephone', 'Email', 'Date',
               'Heure', 'Personnes', 'Message', 'Statut', 'Plats', 'VIP'];

var STATUS_COLUMN = 10;                       // colonne « Statut »
var ALLOWED_STATUS = ['En attente', 'Confirmée', 'Refusée'];
var MAX_LEN = 700;                            // garde-fou sur les champs libres

// --- Les commandes de liqueurs ---------------------------------------------
// Feuille séparée : une commande et une réservation n'ont rien en commun.
var ORDERS_SHEET = 'Commandes';

// Les trois colonnes de quantité portent les mêmes clés que PRODUITS dans
// assets/js/config.js. Ajouter une référence au catalogue demande de l'ajouter
// ici aussi, à la fin, pour ne pas décaler l'historique.
var PRODUIT_CLES = ['Edition', 'Collection', 'Miniature'];

// Prix de référence, en FCFA. Le total est recalculé ici : celui qu'envoie le
// navigateur peut être modifié par n'importe qui et n'est jamais utilisé.
// Un changement de prix dans config.js doit être reporté ici, puis redéployé.
var CATALOGUE = {
  Edition:    { nom: 'Axwevi Édition',    prix: 25000 },
  Collection: { nom: 'Axwevi Collection', prix: 25000 },
  Miniature:  { nom: 'Axwevi Miniature',  prix: 4500 }
};

// Modes de remise acceptés (mêmes libellés que REMISES dans config.js).
// La valeur dit si une adresse est obligatoire.
var REMISES_OK = {
  'Retrait au restaurant': false,
  'Livraison à Cotonou': true,
  'Livraison à Paris': true
};

// Plafond par référence, identique à MAX_PAR_PRODUIT dans config.js
var MAX_PAR_PRODUIT = 24;

var ORDER_HEADERS = ['ID', 'Horodatage', 'Nom', 'Telephone', 'Email', 'Remise',
                     'Adresse', 'Edition', 'Collection', 'Miniature',
                     'Total', 'Produits', 'Message', 'Statut'];

var ORDER_STATUS_COLUMN = 14;
var ORDER_ALLOWED_STATUS = ['En attente', 'Confirmée', 'Livrée', 'Annulée'];

// --- Utilitaires ------------------------------------------------------------

function getSheet_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = ss.getSheetByName(SHEET_NAME);

  if (!sheet) {
    sheet = ss.insertSheet(SHEET_NAME);
    sheet.appendRow(HEADERS);
    sheet.setFrozenRows(1);
    return sheet;
  }

  // Feuille créée par une version antérieure : on complète la ligne d'en-tête
  // sans toucher aux réservations déjà enregistrées.
  if (sheet.getLastColumn() < HEADERS.length) {
    sheet.getRange(1, 1, 1, HEADERS.length).setValues([HEADERS]);
    sheet.setFrozenRows(1);
  }

  return sheet;
}

function jsonOut_(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

/**
 * Nettoie une valeur reçue du formulaire avant de l'écrire dans la feuille.
 *
 * Un texte commençant par = + - @ serait évalué comme une formule par Google
 * Sheets, qui écrit #ERROR! quand elle n'en est pas une valide : le contenu
 * est alors perdu. L'apostrophe qui protège une saisie au clavier n'est pas
 * interprétée lors d'une écriture par script ; une espace initiale, si, et
 * elle ne se voit pas dans la cellule.
 */
function clean_(value) {
  var text = String(value == null ? '' : value).slice(0, MAX_LEN).trim();
  if (/^[=+\-@]/.test(text)) text = ' ' + text;
  return text;
}

function checkKey_(key) {
  return typeof key === 'string' && key === ADMIN_KEY;
}

// --- Écriture : nouvelle réservation ----------------------------------------

function doPost(e) {
  try {
    if (!e || !e.postData || !e.postData.contents) {
      return jsonOut_({ ok: false, error: 'Requête vide' });
    }

    var data = JSON.parse(e.postData.contents);

    // Une commande de liqueurs part vers sa propre feuille
    if (data.type === 'commande') return saveOrder_(data);

    // Refus des demandes inexploitables : sans nom ni téléphone, on ne peut
    // ni rappeler le client ni confirmer la table.
    if (!data.fname || !data.fphone) {
      return jsonOut_({ ok: false, error: 'Nom et téléphone obligatoires' });
    }

    var sheet = getSheet_();
    var id = Utilities.getUuid();

    sheet.appendRow([
      id,
      new Date(),
      clean_(data.fname),
      clean_(data.fphone),
      clean_(data.femail),
      clean_(data.fdate),
      clean_(data.ftime),
      clean_(data.fguests),
      clean_(data.fmessage),
      'En attente',
      clean_(data.fdishes),
      data.fvip === 'VIP' ? 'VIP' : 'Salle'
    ]);

    notify_(data);
    return jsonOut_({ ok: true, id: id });

  } catch (err) {
    return jsonOut_({ ok: false, error: String(err && err.message || err) });
  }
}

/** Alerte email : une panne d'envoi ne doit jamais faire échouer la réservation. */
function notify_(data) {
  if (!NOTIFY_EMAIL) return;
  try {
    MailApp.sendEmail({
      to: NOTIFY_EMAIL,
      subject: 'Axwevi, nouvelle réservation : ' + data.fname,
      body: [
        'Nouvelle demande de réservation.',
        '',
        'Nom       : ' + (data.fname || ''),
        'Téléphone : ' + (data.fphone || ''),
        'Email     : ' + (data.femail || 'non précisé'),
        'Date      : ' + (data.fdate || '') + ' à ' + (data.ftime || ''),
        'Personnes : ' + (data.fguests || ''),
        'Table     : ' + (data.fvip === 'VIP' ? 'ESPACE VIP demandé' : 'Salle'),
        'Plats     : ' + (data.fdishes || 'non précisé'),
        'Message   : ' + (data.fmessage || 'non précisé'),
        '',
        'Ouvrez le tableau de bord pour confirmer ou refuser.'
      ].join('\n')
    });
  } catch (err) {
    // On avale volontairement l'erreur : la réservation est déjà enregistrée.
  }
}

// --- Lecture et mise à jour --------------------------------------------------

function doGet(e) {
  try {
    var params = (e && e.parameter) || {};
    var action = params.action;

    if (!checkKey_(params.key)) {
      return jsonOut_({ ok: false, error: 'Clé invalide' });
    }

    if (action === 'list') return list_();
    if (action === 'update') return update_(params.id, params.status);
    if (action === 'orders') return listOrders_();
    if (action === 'updateOrder') return updateOrder_(params.id, params.status);

    return jsonOut_({ ok: false, error: 'Action inconnue' });

  } catch (err) {
    return jsonOut_({ ok: false, error: String(err && err.message || err) });
  }
}

function list_() {
  var sheet = getSheet_();
  var rows = sheet.getDataRange().getValues();

  if (rows.length < 2) return jsonOut_({ ok: true, items: [] });

  // Fuseau de la feuille, et non UTC : sans cela, une réservation du 25 à
  // midi peut repartir datée du 24 et fausser le calcul des salons VIP.
  var tz = SpreadsheetApp.getActiveSpreadsheet().getSpreadsheetTimeZone();

  var headers = rows.shift();
  var items = rows.map(function (row) {
    var obj = {};
    headers.forEach(function (header, i) {
      var value = row[i];

      if (!(value instanceof Date)) {
        obj[header] = value;
        return;
      }

      // Une heure seule devient chez Sheets une date au 30/12/1899 : renvoyée
      // telle quelle, elle s'afficherait « 1899- » côté tableau de bord.
      if (header === 'Heure') obj[header] = Utilities.formatDate(value, tz, 'HH:mm');
      else if (header === 'Date') obj[header] = Utilities.formatDate(value, tz, 'yyyy-MM-dd');
      else obj[header] = Utilities.formatDate(value, tz, "yyyy-MM-dd'T'HH:mm:ss");
    });
    return obj;
  }).reverse();                                // la plus récente en premier

  return jsonOut_({ ok: true, items: items });
}

function update_(id, status) {
  if (!id) return jsonOut_({ ok: false, error: 'Identifiant manquant' });
  if (ALLOWED_STATUS.indexOf(status) === -1) {
    return jsonOut_({ ok: false, error: 'Statut non autorisé' });
  }

  var sheet = getSheet_();
  var ids = sheet.getRange(1, 1, sheet.getLastRow(), 1).getValues();

  for (var i = 1; i < ids.length; i++) {
    if (ids[i][0] === id) {
      sheet.getRange(i + 1, STATUS_COLUMN).setValue(status);
      return jsonOut_({ ok: true });
    }
  }

  return jsonOut_({ ok: false, error: 'Réservation introuvable' });
}

// === COMMANDES DE LIQUEURS ==================================================

function getOrdersSheet_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = ss.getSheetByName(ORDERS_SHEET);

  if (!sheet) {
    sheet = ss.insertSheet(ORDERS_SHEET);
    sheet.appendRow(ORDER_HEADERS);
    sheet.setFrozenRows(1);
    return sheet;
  }

  if (sheet.getLastColumn() < ORDER_HEADERS.length) {
    sheet.getRange(1, 1, 1, ORDER_HEADERS.length).setValues([ORDER_HEADERS]);
    sheet.setFrozenRows(1);
  }

  return sheet;
}

/** Quantité reçue pour une référence, bornée et toujours numérique. */
function qte_(data, cle) {
  var n = parseInt(data['q' + cle], 10);
  if (isNaN(n) || n < 0) return 0;
  return Math.min(n, MAX_PAR_PRODUIT);
}

function saveOrder_(data) {
  if (!data.cname || !data.cphone) {
    return jsonOut_({ ok: false, error: 'Nom et téléphone obligatoires' });
  }

  var bouteilles = 0;
  var montant = 0;
  var lignes = [];
  var quantites = PRODUIT_CLES.map(function (cle) {
    var n = qte_(data, cle);
    if (n > 0) {
      bouteilles += n;
      montant += n * CATALOGUE[cle].prix;
      lignes.push(n + ' × ' + CATALOGUE[cle].nom);
    }
    return n;
  });

  // Une commande sans bouteille n'a pas de sens
  if (bouteilles === 0) {
    return jsonOut_({ ok: false, error: 'Aucune bouteille commandée' });
  }

  var remise = String(data.cremise || '');
  if (!REMISES_OK.hasOwnProperty(remise)) {
    return jsonOut_({ ok: false, error: 'Mode de remise inconnu' });
  }
  var adresse = REMISES_OK[remise] ? String(data.cadresse || '').trim() : '';
  if (REMISES_OK[remise] && !adresse) {
    return jsonOut_({ ok: false, error: 'Adresse de livraison obligatoire' });
  }

  // Valeurs calculées ici, jamais reprises du navigateur
  data.ctotal = String(montant);
  data.cproduits = lignes.join(', ');
  data.cadresse = adresse;

  var sheet = getOrdersSheet_();
  var id = Utilities.getUuid();

  var ligne = [
    id,
    new Date(),
    clean_(data.cname),
    clean_(data.cphone),
    clean_(data.cemail),
    remise,
    clean_(adresse)
  ].concat(quantites).concat([
    montant,
    clean_(data.cproduits),
    clean_(data.cmessage),
    'En attente'
  ]);

  sheet.appendRow(ligne);
  notifyOrder_(data);

  return jsonOut_({ ok: true, id: id });
}

/** Alerte email : une panne d'envoi ne doit pas faire échouer la commande. */
function notifyOrder_(data) {
  if (!NOTIFY_EMAIL) return;
  try {
    MailApp.sendEmail({
      to: NOTIFY_EMAIL,
      subject: 'Axwevi, commande de liqueurs : ' + data.cname,
      body: [
        'Nouvelle commande de liqueurs.',
        '',
        'Nom       : ' + (data.cname || ''),
        'Téléphone : ' + (data.cphone || ''),
        'Email     : ' + (data.cemail || 'non précisé'),
        'Remise    : ' + (data.cremise || ''),
        'Adresse   : ' + (data.cadresse || 'non précisé'),
        'Bouteilles: ' + (data.cproduits || ''),
        'Total     : ' + (data.ctotal || '') + ' FCFA',
        'Message   : ' + (data.cmessage || 'non précisé'),
        '',
        'Rappelez le client pour convenir du règlement et de la remise.'
      ].join('\n')
    });
  } catch (err) {
    // volontairement ignoré
  }
}

function listOrders_() {
  var sheet = getOrdersSheet_();
  var rows = sheet.getDataRange().getValues();

  if (rows.length < 2) return jsonOut_({ ok: true, items: [] });

  var tz = SpreadsheetApp.getActiveSpreadsheet().getSpreadsheetTimeZone();
  var headers = rows.shift();

  var items = rows.map(function (row) {
    var obj = {};
    headers.forEach(function (header, i) {
      var value = row[i];
      obj[header] = (value instanceof Date)
        ? Utilities.formatDate(value, tz, "yyyy-MM-dd'T'HH:mm:ss")
        : value;
    });
    return obj;
  }).reverse();

  return jsonOut_({ ok: true, items: items });
}

function updateOrder_(id, status) {
  if (!id) return jsonOut_({ ok: false, error: 'Identifiant manquant' });
  if (ORDER_ALLOWED_STATUS.indexOf(status) === -1) {
    return jsonOut_({ ok: false, error: 'Statut non autorisé' });
  }

  var sheet = getOrdersSheet_();
  var ids = sheet.getRange(1, 1, sheet.getLastRow(), 1).getValues();

  for (var i = 1; i < ids.length; i++) {
    if (ids[i][0] === id) {
      sheet.getRange(i + 1, ORDER_STATUS_COLUMN).setValue(status);
      return jsonOut_({ ok: true });
    }
  }

  return jsonOut_({ ok: false, error: 'Commande introuvable' });
}
