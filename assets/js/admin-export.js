/* ==========================================================================
   AXWEVI : Export des réservations et des commandes
   Dépend de config.js et admin.js (chargés avant).

   Deux sorties, à partir des mêmes données :
   - un rapport PDF, mis en page ici et produit par l'impression du
     navigateur (« Enregistrer au format PDF »), qui garde les vraies polices ;
   - un vrai classeur Excel (.xlsx) mis en forme, écrit sans bibliothèque.

   Les données viennent de formulaires publics : elles sont insérées via
   textContent dans le rapport et échappées dans le XML du classeur.
   ========================================================================== */

(function () {
  "use strict";

  var CFG = window.AXWEVI_CONFIG || {};
  var PRODUITS = CFG.PRODUITS || [];

  var $ = function (sel) { return document.querySelector(sel); };

  var exportBtn = $("#exportBtn");
  var dialog = $("#exportDialog");
  if (!exportBtn || !dialog) return;

  var monthField = $("#exportMonth");
  var dateField = $("#exportDate");
  var dateLabel = $("#exportDateLabel");
  var weekLine = $("#exportWeek");
  var pickBox = $("#exportPick");
  var statusLine = $("#exportStatus");
  var pdfBtn = $("#exportPdf");
  var xlsxBtn = $("#exportXlsx");
  var closeBtn = $("#exportClose");

  /* ----------------------------------------------------------- Outils ---- */

  var MOIS = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet",
              "août", "septembre", "octobre", "novembre", "décembre"];

  var pad = function (n) { return String(n).padStart(2, "0"); };

  var clean = function (value) {
    return String(value == null ? "" : value).replace(/^'/, "").trim();
  };

  /** « 00229 0142095946 » se lit « +229 0142095946 ». */
  var phone = function (value) { return clean(value).replace(/^00/, "+"); };

  /** Découpe « 2026-12-18 », « 2026-12-18T19:30:00 » ou « 19:30 » en nombres. */
  var parseDate = function (value) {
    var m = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2}))?)?/.exec(clean(value));
    if (!m) return null;
    return { y: +m[1], mo: +m[2], d: +m[3], h: +(m[4] || 0), mi: +(m[5] || 0), s: +(m[6] || 0) };
  };

  var parseTime = function (value) {
    var m = /(\d{1,2})[:h](\d{2})/.exec(clean(value));
    return m ? { h: +m[1], mi: +m[2] } : null;
  };

  var dateFr = function (p) { return p ? pad(p.d) + "/" + pad(p.mo) + "/" + p.y : ""; };
  var hourFr = function (t) { return t ? pad(t.h) + "h" + pad(t.mi) : ""; };
  var sortKey = function (p, t) {
    if (!p) return "9999";
    return p.y + pad(p.mo) + pad(p.d) + (t ? pad(t.h) + pad(t.mi) : (pad(p.h) + pad(p.mi)));
  };

  /** Nombre de série Excel d'une date locale (jours depuis le 30/12/1899). */
  var excelSerial = function (p, t) {
    var h = t ? t.h : p.h, mi = t ? t.mi : p.mi;
    return (Date.UTC(p.y, p.mo - 1, p.d, h, mi, p.s || 0) - Date.UTC(1899, 11, 30)) / 86400000;
  };

  var fcfa = function (n) {
    return Math.round(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, " ") + " FCFA";
  };

  var plural = function (n, one, many) { return n + " " + (n > 1 ? many : one); };

  /** Clé « AAAAMMJJ » d'une date découpée, pour comparer des jours. */
  var dayKey = function (p) { return p ? "" + p.y + pad(p.mo) + pad(p.d) : ""; };

  var inRange = function (p, range) {
    if (!range) return true;                       // tout l'historique
    var k = dayKey(p);
    return Boolean(k) && k >= range.from && k <= range.to;
  };

  var jourFr = function (p, withMonth, withYear) {
    var s = (p.d === 1 ? "1er" : String(p.d));
    if (withMonth) s += " " + MOIS[p.mo - 1];
    if (withYear) s += " " + p.y;
    return s;
  };

  /** « du 1er au 15 décembre 2026 », « du 28 novembre au 15 décembre 2026 »… */
  var rangeLabel = function (a, b) {
    if (dayKey(a) === dayKey(b)) return "le " + jourFr(a, true, true);
    if (a.y === b.y && a.mo === b.mo) return "du " + jourFr(a) + " au " + jourFr(b, true, true);
    if (a.y === b.y) return "du " + jourFr(a, true) + " au " + jourFr(b, true, true);
    return "du " + jourFr(a, true, true) + " au " + jourFr(b, true, true);
  };

  var monthLabel = function (ym) {
    var p = /^(\d{4})-(\d{2})$/.exec(ym || "");
    return p ? MOIS[+p[2] - 1] + " " + p[1] : "";
  };

  var capital = function (s) { return s.charAt(0).toUpperCase() + s.slice(1); };

  var nowLabel = function () {
    var d = new Date();
    return d.getDate() + " " + MOIS[d.getMonth()] + " " + d.getFullYear() +
      " à " + pad(d.getHours()) + "h" + pad(d.getMinutes());
  };

  /* ------------------------------------------------- Préparer les données */

  var prixDe = {};
  PRODUITS.forEach(function (p) { prixDe[p.cle] = Number(p.prix) || 0; });

  var qte = function (item, cle) {
    var n = parseInt(item[cle], 10);
    return isNaN(n) || n < 0 ? 0 : n;
  };

  /**
   * Le montant est recalculé à partir des quantités et des prix du catalogue :
   * le total reçu avec la commande vient du navigateur du client et ne fait
   * pas foi.
   */
  var commandes = function (items, range) {
    return items.map(function (it) {
      var p = parseDate(it.Horodatage);
      var qs = PRODUITS.map(function (pr) { return qte(it, pr.cle); });
      var montant = PRODUITS.reduce(function (sum, pr, i) { return sum + qs[i] * prixDe[pr.cle]; }, 0);
      var detail = PRODUITS.map(function (pr, i) {
        return qs[i] ? pr.nom.replace(/^Axwevi\s+/i, "") + " × " + qs[i] : "";
      }).filter(Boolean).join(", ");
      return {
        quand: p, cle: sortKey(p), nom: clean(it.Nom), tel: phone(it.Telephone),
        email: clean(it.Email), remise: clean(it.Remise), adresse: clean(it.Adresse),
        qs: qs, bouteilles: qs.reduce(function (a, b) { return a + b; }, 0),
        montant: montant, detail: detail, message: clean(it.Message),
        statut: clean(it.Statut) || "En attente"
      };
    }).filter(function (c) {
      return inRange(c.quand, range);
    }).sort(function (a, b) { return a.cle < b.cle ? -1 : 1; });
  };

  var reservations = function (items, range) {
    return items.map(function (it) {
      var p = parseDate(it.Date), t = parseTime(it.Heure);
      var n = parseInt(it.Personnes, 10);
      return {
        jour: p, heure: t, cle: sortKey(p, t), recue: parseDate(it.Horodatage),
        nom: clean(it.Nom), tel: phone(it.Telephone), email: clean(it.Email),
        personnes: isNaN(n) ? 0 : n, table: clean(it.VIP) === "VIP" ? "Espace VIP" : "Salle",
        plats: clean(it.Plats), message: clean(it.Message),
        statut: clean(it.Statut) || "En attente"
      };
    }).filter(function (r) {
      return inRange(r.jour, range);
    }).sort(function (a, b) { return a.cle < b.cle ? -1 : 1; });
  };

  var count = function (list, statut) {
    return list.filter(function (x) { return x.statut === statut; }).length;
  };

  /** Chiffres de synthèse, communs au PDF et à la feuille « Bilan ». */
  var bilanCommandes = function (list) {
    var actives = list.filter(function (c) { return c.statut !== "Annulée"; });
    var parCuvee = PRODUITS.map(function (pr, i) {
      return { nom: pr.nom, n: actives.reduce(function (s, c) { return s + c.qs[i]; }, 0) };
    });
    return {
      total: list.length,
      bouteilles: actives.reduce(function (s, c) { return s + c.bouteilles; }, 0),
      montant: actives.reduce(function (s, c) { return s + c.montant; }, 0),
      livre: list.filter(function (c) { return c.statut === "Livrée"; })
        .reduce(function (s, c) { return s + c.montant; }, 0),
      parCuvee: parCuvee,
      statuts: ["En attente", "Confirmée", "Livrée", "Annulée"].map(function (s) {
        return { s: s, n: count(list, s) };
      })
    };
  };

  var bilanReservations = function (list) {
    var actives = list.filter(function (r) { return r.statut !== "Refusée"; });
    return {
      total: list.length,
      couverts: actives.reduce(function (s, r) { return s + r.personnes; }, 0),
      vip: actives.filter(function (r) { return r.table === "Espace VIP"; }).length,
      statuts: ["En attente", "Confirmée", "Refusée"].map(function (s) {
        return { s: s, n: count(list, s) };
      })
    };
  };

  var STATUT_LABEL = { "En attente": "À traiter", "Confirmée": "Confirmée", "Livrée": "Livrée",
                       "Annulée": "Annulée", "Refusée": "Refusée" };

  /* ------------------------------------------------------- Rapport PDF --- */

  var el = function (tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  };

  var buildReport = function (kind, list, periode) {
    var root = el("div", "report");
    root.id = "printReport";

    var head = el("header", "report__head");
    var brand = el("div", "report__brand");
    brand.appendChild(el("div", "report__mark", "AXWEVI"));
    brand.appendChild(el("div", "report__tag", "L'art culinaire africain"));
    head.appendChild(brand);
    var meta = el("div", "report__meta");
    meta.appendChild(el("div", null, "Document interne"));
    meta.appendChild(el("div", null, "Exporté le " + nowLabel()));
    head.appendChild(meta);
    root.appendChild(head);

    root.appendChild(el("h1", "report__title",
      kind === "commandes" ? "Commandes de liqueurs" : "Réservations"));
    root.appendChild(el("p", "report__period", periode));

    var stats = el("div", "report__stats");
    var stat = function (value, label) {
      var s = el("div", "report__stat");
      s.appendChild(el("div", "report__stat-value", value));
      s.appendChild(el("div", "report__stat-label", label));
      stats.appendChild(s);
    };

    var table = el("table", "report__table");
    var thead = el("thead"), tbody = el("tbody");
    var headRow = el("tr");
    var addHead = function (label, cls) { headRow.appendChild(el("th", cls, label)); };
    var cell = function (row, text, cls) { row.appendChild(el("td", cls, text)); return row.lastChild; };
    var statutCell = function (row, s) {
      var td = el("td", "report__statut report__statut--" + s.replace(/\s/g, "").toLowerCase()
        .normalize("NFD").replace(/[̀-ͯ]/g, ""));
      td.textContent = STATUT_LABEL[s] || s;
      row.appendChild(td);
    };

    var note;
    var widths = function (list) {
      var cg = el("colgroup");
      list.forEach(function (w) { var c = el("col"); c.style.width = w; cg.appendChild(c); });
      table.appendChild(cg);
    };

    if (kind === "commandes") {
      var b = bilanCommandes(list);
      stat(String(b.total), b.total > 1 ? "commandes" : "commande");
      stat(String(b.bouteilles), b.bouteilles > 1 ? "bouteilles" : "bouteille");
      stat(fcfa(b.montant), "commandé, hors annulations");
      stat(fcfa(b.livre), "livré");
      root.appendChild(stats);

      var detail = el("div", "report__split");
      var cuv = el("p", null, "Par cuvée : " + b.parCuvee.map(function (c) {
        return c.nom.replace(/^Axwevi\s+/i, "") + " " + c.n;
      }).join(" · "));
      var st = el("p", null, "Par statut : " + b.statuts.map(function (x) {
        return (STATUT_LABEL[x.s] || x.s) + " " + x.n;
      }).join(" · "));
      detail.appendChild(cuv); detail.appendChild(st);
      root.appendChild(detail);

      widths(["11%", "19%", "17%", "19%", "14%", "9%", "11%"]);
      ["Reçue le", "Client", "Téléphone", "Remise", "Bouteilles", "FCFA", "Statut"]
        .forEach(function (h, i) { addHead(h, i === 5 ? "num" : null); });
      list.forEach(function (c) {
        var tr = el("tr");
        var quand = cell(tr, c.quand ? dateFr(c.quand) : "-", "nowrap");
        if (c.quand) quand.appendChild(el("span", "report__sub", hourFr(c.quand)));
        var who = cell(tr, c.nom || "-", "strong");
        if (c.message) who.appendChild(el("span", "report__sub", c.message));
        cell(tr, c.tel || "-", "nowrap");
        var rem = cell(tr, c.remise || "-");
        if (c.adresse) rem.appendChild(el("span", "report__sub", c.adresse));
        cell(tr, c.detail || "-");
        cell(tr, fcfa(c.montant).replace(/\u00a0FCFA$/, ""), "num nowrap");
        statutCell(tr, c.statut);
        tbody.appendChild(tr);
      });
      note = "Montants calculés à partir des quantités commandées et des prix du catalogue. " +
        "Les commandes annulées sont listées mais exclues des totaux.";
    } else {
      var r = bilanReservations(list);
      stat(String(r.total), r.total > 1 ? "réservations" : "réservation");
      stat(String(r.couverts), r.couverts > 1 ? "couverts" : "couvert");
      stat(String(r.vip), "en espace VIP");
      stat(String(count(list, "En attente")), "à traiter");
      root.appendChild(stats);

      var split = el("div", "report__split");
      split.appendChild(el("p", null, "Par statut : " + r.statuts.map(function (x) {
        return (STATUT_LABEL[x.s] || x.s) + " " + x.n;
      }).join(" · ")));
      root.appendChild(split);

      widths(["11%", "7%", "31%", "16%", "6%", "13%", "11%"]);
      ["Date", "Heure", "Client", "Téléphone", "Pers.", "Table", "Statut"]
        .forEach(function (h, i) { addHead(h, i === 4 ? "num" : null); });
      list.forEach(function (x) {
        var tr = el("tr");
        cell(tr, x.jour ? dateFr(x.jour) : "-", "nowrap");
        cell(tr, hourFr(x.heure) || "-", "nowrap");
        var who = cell(tr, x.nom || "-", "strong");
        var notes = [x.plats ? "Plats : " + x.plats : "", x.message].filter(Boolean).join(" · ");
        if (notes) who.appendChild(el("span", "report__sub", notes));
        cell(tr, x.tel || "-", "nowrap");
        cell(tr, String(x.personnes || "-"), "num");
        cell(tr, x.table);
        statutCell(tr, x.statut);
        tbody.appendChild(tr);
      });
      note = "Les couverts et les demandes VIP excluent les réservations refusées.";
    }

    thead.appendChild(headRow);
    table.appendChild(thead);
    table.appendChild(tbody);

    if (list.length) {
      root.appendChild(table);
    } else {
      root.appendChild(el("p", "report__empty",
        kind === "commandes" ? "Aucune commande sur cette période." : "Aucune réservation sur cette période."));
    }

    root.appendChild(el("p", "report__note", note));
    root.appendChild(el("footer", "report__foot",
      "Axwevi · Saint Michel, Cotonou · Ce document contient des données personnelles de clients : " +
      "à ne pas diffuser."));
    return root;
  };

  var printReport = function (kind, list, periode, fileBase) {
    var old = document.getElementById("printReport");
    if (old) old.remove();
    document.body.appendChild(buildReport(kind, list, periode));

    // Le titre de la page devient le nom proposé pour le fichier PDF
    var title = document.title;
    document.title = fileBase;
    var done = function () {
      document.title = title;
      var r = document.getElementById("printReport");
      if (r) r.remove();
      window.removeEventListener("afterprint", done);
    };
    window.addEventListener("afterprint", done);
    var go = function () { window.print(); };
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(go); else go();
  };

  /* ---------------------------------------------------- Classeur Excel --- */

  var xmlEsc = function (s) {
    return String(s)
      .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "")
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  };

  var colName = function (i) {
    var s = "";
    i += 1;
    while (i > 0) { var m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = Math.floor((i - 1) / 26); }
    return s;
  };

  // Styles (index dans cellXfs de styles.xml)
  var X = { titre: 1, sous: 2, entete: 3, texte: 4, montant: 5, dateheure: 6, date: 7,
            entier: 8, totalLib: 9, totalMontant: 10, totalEntier: 11, centre: 12 };

  var STYLES =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
    '<numFmts count="3"><numFmt numFmtId="164" formatCode="#,##0&quot; FCFA&quot;"/>' +
    '<numFmt numFmtId="165" formatCode="dd/mm/yyyy hh:mm"/><numFmt numFmtId="166" formatCode="dd/mm/yyyy"/></numFmts>' +
    '<fonts count="5">' +
    '<font><sz val="11"/><color rgb="FF2A1C14"/><name val="Calibri"/><family val="2"/></font>' +
    '<font><b/><sz val="18"/><color rgb="FF2A1C14"/><name val="Georgia"/><family val="1"/></font>' +
    '<font><i/><sz val="10"/><color rgb="FF8A7263"/><name val="Calibri"/><family val="2"/></font>' +
    '<font><b/><sz val="11"/><color rgb="FFFBF6EE"/><name val="Calibri"/><family val="2"/></font>' +
    '<font><b/><sz val="11"/><color rgb="FF2A1C14"/><name val="Calibri"/><family val="2"/></font>' +
    '</fonts>' +
    '<fills count="4"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>' +
    '<fill><patternFill patternType="solid"><fgColor rgb="FF2A1C14"/><bgColor indexed="64"/></patternFill></fill>' +
    '<fill><patternFill patternType="solid"><fgColor rgb="FFF4EAD9"/><bgColor indexed="64"/></patternFill></fill></fills>' +
    '<borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border>' +
    '<border><left/><right/><top/><bottom style="thin"><color rgb="FFE3D5BF"/></bottom><diagonal/></border></borders>' +
    '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
    '<cellXfs count="13">' +
    '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>' +
    '<xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/>' +
    '<xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1"/>' +
    '<xf numFmtId="0" fontId="3" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf>' +
    '<xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf>' +
    '<xf numFmtId="164" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1" applyAlignment="1"><alignment vertical="top"/></xf>' +
    '<xf numFmtId="165" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="top"/></xf>' +
    '<xf numFmtId="166" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="top"/></xf>' +
    '<xf numFmtId="1" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="top"/></xf>' +
    '<xf numFmtId="0" fontId="4" fillId="3" borderId="0" xfId="0" applyFont="1" applyFill="1"/>' +
    '<xf numFmtId="164" fontId="4" fillId="3" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1"/>' +
    '<xf numFmtId="1" fontId="4" fillId="3" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyAlignment="1"><alignment horizontal="center"/></xf>' +
    '<xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="top"/></xf>' +
    '</cellXfs>' +
    '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>' +
    '</styleSheet>';

  /**
   * Une feuille : titre, sous-titre, en-têtes figés puis lignes.
   * Chaque cellule est { v: valeur, s: style } ; v nombre → cellule numérique.
   */
  var sheetXml = function (sheet) {
    var ncol = sheet.cols.length;
    var last = colName(ncol - 1);
    var rows = [];
    var cellXml = function (ref, c) {
      if (c == null || c.v === "" || c.v == null) return c && c.s ? '<c r="' + ref + '" s="' + c.s + '"/>' : "";
      if (typeof c.v === "number") return '<c r="' + ref + '" s="' + (c.s || 0) + '"><v>' + c.v + "</v></c>";
      return '<c r="' + ref + '" s="' + (c.s || 0) + '" t="inlineStr"><is><t xml:space="preserve">' +
        xmlEsc(c.v) + "</t></is></c>";
    };
    var addRow = function (cells, ht) {
      var r = rows.length + 1;
      var xml = '<row r="' + r + '"' + (ht ? ' ht="' + ht + '" customHeight="1"' : "") + ">";
      cells.forEach(function (c, i) { xml += cellXml(colName(i) + r, c); });
      rows.push(xml + "</row>");
    };
    addRow([{ v: sheet.titre, s: X.titre }], 30);
    addRow([{ v: sheet.sousTitre, s: X.sous }]);
    addRow([]);
    addRow(sheet.cols.map(function (c) { return { v: c.label, s: X.entete }; }), 26);
    sheet.rows.forEach(function (r) { addRow(r); });

    var cols = "<cols>" + sheet.cols.map(function (c, i) {
      return '<col min="' + (i + 1) + '" max="' + (i + 1) + '" width="' + c.w + '" customWidth="1"/>';
    }).join("") + "</cols>";

    return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" ' +
      'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
      '<sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>' +
      '<dimension ref="A1:' + last + rows.length + '"/>' +
      '<sheetViews><sheetView workbookViewId="0" showGridLines="0">' +
      (sheet.figer ? '<pane ySplit="4" topLeftCell="A5" activePane="bottomLeft" state="frozen"/>' +
        '<selection pane="bottomLeft" activeCell="A5" sqref="A5"/>' : "") +
      "</sheetView></sheetViews>" +
      '<sheetFormatPr defaultRowHeight="15"/>' + cols +
      "<sheetData>" + rows.join("") + "</sheetData>" +
      '<mergeCells count="2"><mergeCell ref="A1:' + last + '1"/><mergeCell ref="A2:' + last + '2"/></mergeCells>' +
      '<pageMargins left="0.5" right="0.5" top="0.6" bottom="0.6" header="0.3" footer="0.3"/>' +
      '<pageSetup paperSize="9" orientation="landscape" fitToWidth="1" fitToHeight="0"/>' +
      "</worksheet>";
  };

  var workbookFiles = function (sheets, titre) {
    var files = {};
    var now = new Date().toISOString().replace(/\.\d{3}Z$/, "Z");
    files["[Content_Types].xml"] = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
      '<Default Extension="xml" ContentType="application/xml"/>' +
      '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
      sheets.map(function (s, i) {
        return '<Override PartName="/xl/worksheets/sheet' + (i + 1) + '.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>';
      }).join("") +
      '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' +
      '<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>' +
      '<Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/>' +
      "</Types>";
    files["_rels/.rels"] = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>' +
      '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>' +
      '<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties" Target="docProps/app.xml"/>' +
      "</Relationships>";
    files["docProps/core.xml"] = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" ' +
      'xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" ' +
      'xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">' +
      "<dc:title>" + xmlEsc(titre) + "</dc:title><dc:creator>Axwevi</dc:creator>" +
      '<dcterms:created xsi:type="dcterms:W3CDTF">' + now + "</dcterms:created>" +
      '<dcterms:modified xsi:type="dcterms:W3CDTF">' + now + "</dcterms:modified>" +
      "</cp:coreProperties>";
    files["docProps/app.xml"] = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties">' +
      "<Application>Axwevi</Application></Properties>";
    files["xl/workbook.xml"] = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" ' +
      'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>' +
      sheets.map(function (s, i) {
        return '<sheet name="' + xmlEsc(s.nom) + '" sheetId="' + (i + 1) + '" r:id="rId' + (i + 1) + '"/>';
      }).join("") + "</sheets></workbook>";
    files["xl/_rels/workbook.xml.rels"] = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      sheets.map(function (s, i) {
        return '<Relationship Id="rId' + (i + 1) + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet' + (i + 1) + '.xml"/>';
      }).join("") +
      '<Relationship Id="rId' + (sheets.length + 1) + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>' +
      "</Relationships>";
    files["xl/styles.xml"] = STYLES;
    sheets.forEach(function (s, i) { files["xl/worksheets/sheet" + (i + 1) + ".xml"] = sheetXml(s); });
    return files;
  };

  /* Archive ZIP sans compression (méthode « stored »), suffisante pour Excel. */
  var CRC_TABLE = (function () {
    var t = [];
    for (var n = 0; n < 256; n++) {
      var c = n;
      for (var k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
      t[n] = c >>> 0;
    }
    return t;
  })();

  var crc32 = function (bytes) {
    var c = 0xFFFFFFFF;
    for (var i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xFF] ^ (c >>> 8);
    return (c ^ 0xFFFFFFFF) >>> 0;
  };

  var zip = function (files) {
    var enc = new TextEncoder();
    var parts = [], central = [], offset = 0;
    var d = new Date();
    var dosTime = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1);
    var dosDate = ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();

    Object.keys(files).forEach(function (name) {
      var nameBytes = enc.encode(name);
      var data = enc.encode(files[name]);
      var crc = crc32(data);

      var local = new DataView(new ArrayBuffer(30));
      local.setUint32(0, 0x04034b50, true); local.setUint16(4, 20, true);
      local.setUint16(6, 0x0800, true);    // noms en UTF-8
      local.setUint16(8, 0, true); local.setUint16(10, dosTime, true); local.setUint16(12, dosDate, true);
      local.setUint32(14, crc, true); local.setUint32(18, data.length, true); local.setUint32(22, data.length, true);
      local.setUint16(26, nameBytes.length, true); local.setUint16(28, 0, true);
      parts.push(new Uint8Array(local.buffer), nameBytes, data);

      var cen = new DataView(new ArrayBuffer(46));
      cen.setUint32(0, 0x02014b50, true); cen.setUint16(4, 20, true); cen.setUint16(6, 20, true);
      cen.setUint16(8, 0x0800, true); cen.setUint16(10, 0, true);
      cen.setUint16(12, dosTime, true); cen.setUint16(14, dosDate, true);
      cen.setUint32(16, crc, true); cen.setUint32(20, data.length, true); cen.setUint32(24, data.length, true);
      cen.setUint16(28, nameBytes.length, true);
      cen.setUint32(42, offset, true);
      central.push(new Uint8Array(cen.buffer), nameBytes);

      offset += 30 + nameBytes.length + data.length;
    });

    var size = central.reduce(function (s, p) { return s + p.length; }, 0);
    var end = new DataView(new ArrayBuffer(22));
    end.setUint32(0, 0x06054b50, true);
    var nFiles = Object.keys(files).length;
    end.setUint16(8, nFiles, true); end.setUint16(10, nFiles, true);
    end.setUint32(12, size, true); end.setUint32(16, offset, true);

    return new Blob(parts.concat(central, [new Uint8Array(end.buffer)]),
      { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
  };

  var T = function (v) { return { v: v, s: X.texte }; };

  var sheetsCommandes = function (list, periode) {
    var b = bilanCommandes(list);
    var cols = [{ label: "Reçue le", w: 17 }, { label: "Client", w: 22 }, { label: "Téléphone", w: 18 },
                { label: "E-mail", w: 24 }, { label: "Remise", w: 22 }, { label: "Adresse", w: 34 }]
      .concat(PRODUITS.map(function (p) { return { label: p.nom.replace(/^Axwevi\s+/i, ""), w: 11 }; }))
      .concat([{ label: "Bouteilles", w: 11 }, { label: "Montant", w: 15 },
               { label: "Statut", w: 13 }, { label: "Message", w: 34 }]);
    var rows = list.map(function (c) {
      return [c.quand ? { v: excelSerial(c.quand), s: X.dateheure } : T("")]
        .concat([T(c.nom), T(c.tel), T(c.email), T(c.remise), T(c.adresse)])
        .concat(c.qs.map(function (q) { return { v: q, s: X.entier }; }))
        .concat([{ v: c.bouteilles, s: X.entier }, { v: c.montant, s: X.montant },
                 { v: STATUT_LABEL[c.statut] || c.statut, s: X.centre }, T(c.message)]);
    });
    var totals = [{ v: "Total, hors annulations", s: X.totalLib }];
    for (var i = 1; i < 6; i++) totals.push({ v: "", s: X.totalLib });
    b.parCuvee.forEach(function (c) { totals.push({ v: c.n, s: X.totalEntier }); });
    totals.push({ v: b.bouteilles, s: X.totalEntier }, { v: b.montant, s: X.totalMontant },
                { v: "", s: X.totalLib }, { v: "", s: X.totalLib });
    if (list.length) rows.push(totals);

    var bilanRows = [
      [T("Commandes"), { v: b.total, s: X.entier }],
      [T("Bouteilles, hors annulations"), { v: b.bouteilles, s: X.entier }],
      [T("Montant commandé, hors annulations"), { v: b.montant, s: X.montant }],
      [T("Montant livré"), { v: b.livre, s: X.montant }]
    ].concat(b.parCuvee.map(function (c) { return [T("Bouteilles " + c.nom), { v: c.n, s: X.entier }]; }))
     .concat(b.statuts.map(function (x) { return [T("Statut : " + (STATUT_LABEL[x.s] || x.s)), { v: x.n, s: X.entier }]; }));

    var sous = capital(periode) + " · exporté le " + nowLabel();
    return [
      { nom: "Commandes", titre: "Axwevi · Commandes de liqueurs", sousTitre: sous, cols: cols, rows: rows, figer: true },
      { nom: "Bilan", titre: "Axwevi · Bilan des commandes", sousTitre: sous,
        cols: [{ label: "Indicateur", w: 40 }, { label: "Valeur", w: 18 }], rows: bilanRows }
    ];
  };

  var sheetsReservations = function (list, periode) {
    var b = bilanReservations(list);
    var cols = [{ label: "Date", w: 12 }, { label: "Heure", w: 8 }, { label: "Client", w: 22 },
                { label: "Téléphone", w: 18 }, { label: "E-mail", w: 24 }, { label: "Personnes", w: 11 },
                { label: "Table", w: 12 }, { label: "Plats souhaités", w: 30 }, { label: "Message", w: 32 },
                { label: "Statut", w: 13 }, { label: "Reçue le", w: 17 }];
    var rows = list.map(function (x) {
      return [x.jour ? { v: excelSerial(x.jour), s: X.date } : T(""), { v: hourFr(x.heure), s: X.centre },
              T(x.nom), T(x.tel), T(x.email), { v: x.personnes, s: X.entier }, { v: x.table, s: X.centre },
              T(x.plats), T(x.message), { v: STATUT_LABEL[x.statut] || x.statut, s: X.centre },
              x.recue ? { v: excelSerial(x.recue), s: X.dateheure } : T("")];
    });
    if (list.length) {
      var tot = [{ v: "Couverts, hors refus", s: X.totalLib }];
      for (var i = 1; i < 5; i++) tot.push({ v: "", s: X.totalLib });
      tot.push({ v: b.couverts, s: X.totalEntier });
      for (var j = 6; j < cols.length; j++) tot.push({ v: "", s: X.totalLib });
      rows.push(tot);
    }
    var bilanRows = [
      [T("Réservations"), { v: b.total, s: X.entier }],
      [T("Couverts, hors refus"), { v: b.couverts, s: X.entier }],
      [T("Demandes en espace VIP, hors refus"), { v: b.vip, s: X.entier }]
    ].concat(b.statuts.map(function (x) { return [T("Statut : " + (STATUT_LABEL[x.s] || x.s)), { v: x.n, s: X.entier }]; }));
    var sous = capital(periode) + " · exporté le " + nowLabel();
    return [
      { nom: "Réservations", titre: "Axwevi · Réservations", sousTitre: sous, cols: cols, rows: rows, figer: true },
      { nom: "Bilan", titre: "Axwevi · Bilan des réservations", sousTitre: sous,
        cols: [{ label: "Indicateur", w: 40 }, { label: "Valeur", w: 18 }], rows: bilanRows }
    ];
  };

  var download = function (blob, name) {
    var url = URL.createObjectURL(blob);
    var a = document.createElement("a");
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 4000);
  };

  /* --------------------------------------------------------- Interface --- */

  var setStatus = function (text, isError) {
    statusLine.textContent = text || "";
    statusLine.classList.toggle("is-error", Boolean(isError));
  };

  var choice = function (name) {
    var c = dialog.querySelector('input[name="' + name + '"]:checked');
    return c ? c.value : "";
  };

  var todayIso = function () {
    var d = new Date();
    return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate());
  };

  /** Semaine du lundi au dimanche qui contient le jour p. */
  var weekOf = function (p) {
    var d = new Date(p.y, p.mo - 1, p.d);
    var shift = (d.getDay() + 6) % 7;              // 0 = lundi
    var a = new Date(d); a.setDate(d.getDate() - shift);
    var b = new Date(a); b.setDate(a.getDate() + 6);
    var cut = function (x) { return { y: x.getFullYear(), mo: x.getMonth() + 1, d: x.getDate() }; };
    return { a: cut(a), b: cut(b) };
  };

  /** Affiche le bon sélecteur selon la période choisie. */
  var syncPick = function () {
    var mode = choice("exportPeriod");
    pickBox.hidden = mode === "all";
    monthField.hidden = mode !== "month";
    dateField.hidden = dateLabel.hidden = !(mode === "day" || mode === "week");
    dateLabel.textContent = mode === "week" ? "Un jour de la semaine" : "Jour";
    var p = parseDate(dateField.value);
    weekLine.hidden = !(mode === "week" && p);
    if (mode === "week" && p) { var w = weekOf(p); weekLine.textContent = "Semaine " + rangeLabel(w.a, w.b); }
  };

  dialog.querySelectorAll('input[name="exportPeriod"]').forEach(function (r) {
    r.addEventListener("change", syncPick);
  });
  dateField.addEventListener("input", syncPick);

  var currentMonth = function () {
    var d = new Date();
    return d.getFullYear() + "-" + pad(d.getMonth() + 1);
  };

  exportBtn.addEventListener("click", function () {
    var onOrders = !$("#viewCommandes").hidden;
    var radio = dialog.querySelector('input[name="exportKind"][value="' + (onOrders ? "commandes" : "reservations") + '"]');
    if (radio) radio.checked = true;
    if (!monthField.value) monthField.value = currentMonth();
    if (!dateField.value) dateField.value = todayIso();
    syncPick();
    setStatus("");
    if (typeof dialog.showModal === "function") dialog.showModal(); else dialog.setAttribute("open", "");
  });

  closeBtn.addEventListener("click", function () { dialog.close ? dialog.close() : dialog.removeAttribute("open"); });


  /** Période choisie : { range, label } ou une erreur à afficher. */
  var readPeriod = function () {
    var mode = choice("exportPeriod");
    if (mode === "all") return { range: null, label: "tout l'historique", file: "historique complet" };

    if (mode === "day" || mode === "week") {
      var p = parseDate(dateField.value);
      if (!p) return { error: "Choisissez une date." };
      if (mode === "day") {
        var lj = "le " + jourFr(p, true, true);
        return { range: { from: dayKey(p), to: dayKey(p) }, label: lj, file: lj };
      }
      var w = weekOf(p);
      var lw = "semaine " + rangeLabel(w.a, w.b);
      return { range: { from: dayKey(w.a), to: dayKey(w.b) }, label: lw, file: lw };
    }

    var ym = monthField.value || currentMonth();
    var m = /^(\d{4})-(\d{2})$/.exec(ym);
    var last = new Date(+m[1], +m[2], 0).getDate();
    return { range: { from: m[1] + m[2] + "01", to: m[1] + m[2] + pad(last) },
             label: monthLabel(ym), file: monthLabel(ym) };
  };

  var run = function (format) {
    var api = window.AXWEVI_ADMIN;
    if (!api || !api.estConnecte()) { setStatus("Reconnectez-vous puis réessayez.", true); return; }

    var kind = choice("exportKind") || "reservations";
    var per = readPeriod();
    if (per.error) { setStatus(per.error, true); return; }
    var periode = per.label;
    var nomType = kind === "commandes" ? "Commandes" : "Réservations";
    var fileBase = "Axwevi - " + nomType + " - " + per.file;

    pdfBtn.disabled = xlsxBtn.disabled = true;
    setStatus("Préparation du document…");

    api.call({ action: kind === "commandes" ? "orders" : "list" })
      .then(function (res) {
        if (!res || res.ok !== true) throw new Error("réponse");
        var list = kind === "commandes" ? commandes(res.items || [], per.range) : reservations(res.items || [], per.range);

        if (format === "pdf") {
          if (dialog.close) dialog.close();
          printReport(kind, list, capital(periode), fileBase);
          setStatus("");
        } else {
          var sheets = kind === "commandes" ? sheetsCommandes(list, periode) : sheetsReservations(list, periode);
          download(zip(workbookFiles(sheets, fileBase)), fileBase + ".xlsx");
          setStatus("Fichier téléchargé : " + fileBase + ".xlsx");
        }
      })
      .catch(function () {
        setStatus("Impossible de charger les données. Vérifiez la connexion et réessayez.", true);
      })
      .finally(function () { pdfBtn.disabled = xlsxBtn.disabled = false; });
  };

  pdfBtn.addEventListener("click", function () { run("pdf"); });
  xlsxBtn.addEventListener("click", function () { run("xlsx"); });
})();
