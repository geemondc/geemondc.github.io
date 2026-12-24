/* Carol family gate.
   This is a casual-access gate for a static page, not server security:
   it keeps the page closed to anyone who merely has the link, and stays
   signed in on Carol's tablet. Gary can change the code in Settings on
   Carol's page; a changed code is remembered on that device/browser. */
(function () {
  "use strict";
  var script = document.currentScript;
  var mode = script && script.getAttribute("data-family-gate");
  var familyEntrance = /(?:[?&#])family=1(?:&|$)/.test(location.search + location.hash);
  if (mode === "family" && !familyEntrance) return;

  var DEFAULT_HASH = "88c5d3955ffe0b37b44d3c040099384a80ecba6c799358c2218966385c25631f";
  var TOKEN_KEY = "carolFamilyUnlockedV1";
  var HASH_KEY = "carolFamilyCodeHashV1";

  function stored(key) {
    try { return localStorage.getItem(key) || ""; } catch (e) { return ""; }
  }
  function expectedHash() { return stored(HASH_KEY) || DEFAULT_HASH; }
  function unlocked() { return stored(TOKEN_KEY) === expectedHash(); }

  window.CarolFamilyGate = {
    lock: function () {
      try { localStorage.removeItem(TOKEN_KEY); } catch (e) {}
      location.reload();
    },
    changeCode: function () {
      var code = window.prompt("Type a new family code for this tablet (4 to 8 numbers). Gary: write it down.");
      if (code === null) return;
      code = String(code).replace(/\D/g, "");
      if (code.length < 4 || code.length > 8) {
        window.alert("Please use 4 to 8 numbers. The code was not changed.");
        return;
      }
      hash(code).then(function (h) {
        try {
          localStorage.setItem(HASH_KEY, h);
          localStorage.setItem(TOKEN_KEY, h);
        } catch (e) {}
        window.alert("Family code changed on this tablet. It will stay signed in here.");
      });
    }
  };

  if (unlocked()) return;

  var style = document.createElement("style");
  style.textContent =
    "html.carol-family-locked body{visibility:hidden!important}" +
    "#carolFamilyGate{visibility:visible!important;position:fixed;inset:0;z-index:2147483647;background:#FAF4E8;color:#22333B;" +
    "font-family:-apple-system,'Segoe UI',Roboto,Arial,sans-serif;display:flex;align-items:center;justify-content:center;padding:20px}" +
    "#carolFamilyGate .box{width:min(520px,100%);background:#FFFDF7;border:3px solid #D9C98F;border-radius:22px;padding:28px 24px;text-align:center;box-shadow:0 12px 40px rgba(90,70,20,.18)}" +
    "#carolFamilyGate h1{font-size:38px;line-height:1.15;margin:0 0 12px}" +
    "#carolFamilyGate p{font-size:22px;line-height:1.4;margin:10px 0}" +
    "#carolFamilyGate input{width:100%;min-height:72px;font-size:34px;text-align:center;letter-spacing:8px;border:3px solid #0E6B6B;border-radius:16px;margin:16px 0 12px;background:#fff;color:#22333B}" +
    "#carolFamilyGate button{width:100%;min-height:72px;font-size:27px;font-weight:800;border:0;border-radius:16px;background:#0E6B6B;color:#fff;cursor:pointer}" +
    "#carolFamilyGate .emergency{display:block;min-height:64px;line-height:64px;margin-top:16px;border-radius:16px;background:#B02A1E;color:#fff;font-size:25px;font-weight:800;text-decoration:none}" +
    "#carolFamilyGate .error{min-height:32px;color:#B02A1E;font-weight:800}";
  document.head.appendChild(style);
  document.documentElement.classList.add("carol-family-locked");

  function hash(code) {
    var text = "carol-family-v1:" + code;
    if (window.crypto && crypto.subtle && window.TextEncoder) {
      return crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)).then(function (buf) {
        return Array.prototype.map.call(new Uint8Array(buf), function (b) {
          return ("0" + b.toString(16)).slice(-2);
        }).join("");
      });
    }
    return Promise.reject(new Error("crypto unavailable"));
  }

  function show() {
    if (!document.body || document.getElementById("carolFamilyGate")) return;
    var gate = document.createElement("div");
    gate.id = "carolFamilyGate";
    gate.innerHTML =
      '<div class="box" role="dialog" aria-modal="true" aria-labelledby="carolGateTitle">' +
      '<h1 id="carolGateTitle">Family page</h1>' +
      '<p>Please type the family code.</p>' +
      '<p>Gary can help if you do not have it.</p>' +
      '<input id="carolGateCode" type="password" inputmode="numeric" autocomplete="one-time-code" aria-label="Family code">' +
      '<button id="carolGateOpen" type="button">Open my page</button>' +
      '<p class="error" id="carolGateError" aria-live="polite"></p>' +
      '<a class="emergency" href="tel:911">Emergency: Call 911</a>' +
      '</div>';
    document.body.appendChild(gate);
    var input = document.getElementById("carolGateCode");
    var error = document.getElementById("carolGateError");
    function open() {
      var code = input.value.replace(/\D/g, "");
      hash(code).then(function (h) {
        if (h === expectedHash()) {
          try { localStorage.setItem(TOKEN_KEY, h); } catch (e) {}
          document.documentElement.classList.remove("carol-family-locked");
          gate.remove();
          window.dispatchEvent(new Event("resize"));
        } else {
          error.textContent = "That code did not work. Please try again.";
          input.select();
        }
      }).catch(function () {
        error.textContent = "This browser could not check the code. Please ask Gary for help.";
      });
    }
    document.getElementById("carolGateOpen").addEventListener("click", open);
    input.addEventListener("keydown", function (e) { if (e.key === "Enter") open(); });
    setTimeout(function () { input.focus(); }, 50);
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", show);
  else show();
})();
