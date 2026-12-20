/* Démo boutique des liqueurs Axwévi : panier et formulaire, sans aucun envoi réseau. */
(function () {
  "use strict";

  var PRODUCTS = {
    E: { name: "Édition", price: 25000 },
    C: { name: "Collection", price: 25000 },
    M: { name: "Miniature", price: 4500 }
  };
  var MAX = 24;
  var REMISES = {
    retrait: "Retrait au restaurant",
    cotonou: "Livraison à Cotonou",
    paris: "Livraison à Paris"
  };
  var cart = { E: 0, C: 0, M: 0 };

  var $ = function (id) { return document.getElementById(id); };
  var fcfa = function (n) { return n.toLocaleString("fr-FR").replace(/\s/g, " ") + " FCFA"; };
  var count = function () { return cart.E + cart.C + cart.M; };
  var total = function () {
    return Object.keys(cart).reduce(function (s, k) { return s + cart[k] * PRODUCTS[k].price; }, 0);
  };

  /* Âge : mémorisé pour la visite en cours seulement */
  function enterShop() {
    $("gate").hidden = true;
    $("refused").hidden = true;
    $("shop").hidden = false;
  }
  var ageOk = false;
  try { ageOk = sessionStorage.getItem("axw-demo-age") === "1"; } catch (e) { /* stockage indisponible */ }
  if (ageOk) enterShop();
  $("gateYes").addEventListener("click", function () {
    try { sessionStorage.setItem("axw-demo-age", "1"); } catch (e) { /* stockage indisponible */ }
    enterShop();
    window.scrollTo(0, 0);
  });
  $("gateNo").addEventListener("click", function () {
    $("gate").hidden = true;
    $("refused").hidden = false;
  });

  /* Affichage du panier */
  function render() {
    document.querySelectorAll("[data-product]").forEach(function (el) {
      el.querySelector(".qty__value").textContent = cart[el.dataset.product];
    });

    var n = count();
    var badge = $("cartBadge");
    badge.textContent = n;
    badge.hidden = n === 0;
    $("cartLink").setAttribute("aria-label", "Voir ma commande, " + n + (n > 1 ? " articles" : " article"));

    var list = $("recapLines");
    list.textContent = "";
    Object.keys(cart).forEach(function (k) {
      if (!cart[k]) return;
      var li = document.createElement("li");
      var a = document.createElement("span");
      var b = document.createElement("span");
      a.textContent = cart[k] + " × " + PRODUCTS[k].name;
      b.textContent = fcfa(cart[k] * PRODUCTS[k].price).replace("FCFA", "F");
      li.append(a, b);
      list.appendChild(li);
    });
    $("recapEmpty").hidden = n > 0;
    $("recapTotal").hidden = n === 0;
    $("recapTotalValue").textContent = fcfa(total());
    if (n > 0) $("err-cart").hidden = true;
  }

  function change(k, step) {
    cart[k] = Math.max(0, Math.min(MAX, cart[k] + step));
    render();
  }

  /* Quantités et ajout */
  var added = $("added");
  document.querySelectorAll("[data-product]").forEach(function (el) {
    var k = el.dataset.product;
    el.querySelectorAll(".qty__btn").forEach(function (btn) {
      btn.addEventListener("click", function () { change(k, Number(btn.dataset.step)); });
    });
    el.querySelector("[data-add]").addEventListener("click", function () {
      if (cart[k] >= MAX) return;
      change(k, 1);
      if (typeof added.showModal === "function") added.showModal();
    });
  });
  $("addedClose").addEventListener("click", function () { added.close(); });
  $("addedSee").addEventListener("click", function () {
    added.close();
    $("commande").scrollIntoView();
  });
  added.addEventListener("click", function (e) { if (e.target === added) added.close(); });

  /* Remise : l'adresse n'est demandée que pour une livraison */
  var form = $("orderForm");
  function remise() { return form.querySelector("input[name=remise]:checked").value; }
  form.querySelectorAll("input[name=remise]").forEach(function (r) {
    r.addEventListener("change", function () {
      $("addressField").hidden = remise() === "retrait";
    });
  });

  /* Validation */
  function setError(input, errId, bad) {
    $(errId).hidden = !bad;
    if (input) input.setAttribute("aria-invalid", bad ? "true" : "false");
    return bad;
  }
  ["fname", "fphone", "faddress"].forEach(function (id) {
    $(id).addEventListener("input", function () { setError($(id), "err-" + id, false); });
  });
  $("fage").addEventListener("change", function () { if ($("fage").checked) $("err-fage").hidden = true; });

  form.addEventListener("submit", function (e) {
    e.preventDefault();
    var name = $("fname").value.trim();
    var digits = $("fphone").value.replace(/\D/g, "");
    var needsAddress = remise() !== "retrait";
    var errors = [];

    if (setError($("fname"), "err-fname", name.length < 2)) errors.push($("fname"));
    if (setError($("fphone"), "err-fphone", digits.length < 8 || digits.length > 15)) errors.push($("fphone"));
    if (needsAddress && setError($("faddress"), "err-faddress", $("faddress").value.trim().length < 4)) errors.push($("faddress"));
    if (!needsAddress) setError($("faddress"), "err-faddress", false);
    if (setError(null, "err-fage", !$("fage").checked)) errors.push($("fage"));
    if (setError(null, "err-cart", count() === 0)) errors.push($("recapEmpty"));

    if (errors.length) {
      var first = errors[0];
      if (first.focus && first.tagName === "INPUT") first.focus();
      else first.scrollIntoView({ block: "center" });
      return;
    }

    /* Démo : rien n'est envoyé, on affiche seulement la confirmation */
    $("doneCount").textContent = count();
    $("doneTotal").textContent = fcfa(total());
    $("doneRemise").textContent = REMISES[remise()];
    $("shop").hidden = true;
    $("done").hidden = false;
    window.scrollTo(0, 0);
    $("done").focus();
  });

  /* Retour : panier et formulaire remis à zéro */
  $("doneBack").addEventListener("click", function () {
    cart = { E: 0, C: 0, M: 0 };
    form.reset();
    $("addressField").hidden = true;
    form.querySelectorAll(".field__error").forEach(function (p) { p.hidden = true; });
    form.querySelectorAll("[aria-invalid]").forEach(function (i) { i.setAttribute("aria-invalid", "false"); });
    render();
    $("done").hidden = true;
    $("shop").hidden = false;
    window.scrollTo(0, 0);
  });

  render();
})();
