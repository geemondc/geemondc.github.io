/* Carol family gate v2.2 remember-device — encrypted content (Dec 25, 2026).
   Private page content ships as AES-256-GCM ciphertext. The family code
   derives the key in the browser (PBKDF2-HMAC-SHA256, 310k rounds);
   wrong code cannot decrypt. After one correct entry the derived key is
   kept on that device so it stays signed in; Lock removes it.
   v2.2 (Dec 28, 2026): Gary's computer kept re-asking the next day. The
   key was saved only to localStorage, whose save fails silently when
   this origin's storage is full (hundreds of games/tools share it),
   leaving only the session copy that dies when the browser closes.
   The key now also lives in IndexedDB (separate, far larger storage),
   every save is verified, and a page error after unlock never wipes it.
   Honest limit: copies from before encryption remain in repo history. */
(function () {
  "use strict";
  var script = document.currentScript;
  var mode = script && script.getAttribute("data-family-gate");
  var familyEntrance = /(?:[?&#])family=1(?:&|$)/.test(location.search + location.hash);
  if (mode === "family" && !familyEntrance) return;

  var SALT_B64 = "4T1ShEaLOPLKYDxRSScjHQ==";
  var VERIFIER = {"v":1,"iv":"gMduwOEt0+IA6XpJ","ct":"IAcJVQuZDlwJKYzY1VFQSeN/NTvBAJ0G4qeqaXpRzA=="};
  var KEY_STORE = "carolFamilyKeyV3";
  var WRAP_STORE = "carolFamilyWrapV3";
  var masterKey = null;

  function b64d(s){var b=atob(s),a=new Uint8Array(b.length);for(var i=0;i<b.length;i++)a[i]=b.charCodeAt(i);return a;}
  function b64e(a){var s="";for(var i=0;i<a.length;i++)s+=String.fromCharCode(a[i]);return btoa(s);}
  function stored(k){
    try{var v=localStorage.getItem(k); if(v)return v;}catch(e){}
    try{return sessionStorage.getItem(k)||"";}catch(e){return "";}
  }
  /* IndexedDB: separate storage with a far larger quota than
     localStorage, so a full localStorage cannot lose the key. */
  function idb(mode,fn){
    return new Promise(function(resolve){
      var done=false;
      function finish(v){if(!done){done=true;resolve(v);}}
      try{
        if(!window.indexedDB)return finish(null);
        var req=indexedDB.open("carolFamilyGate",1);
        req.onupgradeneeded=function(){req.result.createObjectStore("kv");};
        req.onerror=function(){finish(null);};
        req.onsuccess=function(){
          try{
            var tx=req.result.transaction("kv",mode);
            var out=fn(tx.objectStore("kv"));
            tx.oncomplete=function(){finish(out&&out._v!==undefined?out._v:true);};
            tx.onerror=function(){finish(null);};
            tx.onabort=function(){finish(null);};
          }catch(e){finish(null);}
        };
        setTimeout(function(){finish(null);},4000);
      }catch(e){finish(null);}
    });
  }
  function idbGet(k){
    return idb("readonly",function(store){
      var holder={_v:""};
      var r=store.get(k);
      r.onsuccess=function(){holder._v=r.result||"";};
      return holder;
    }).then(function(v){return typeof v==="string"?v:"";});
  }
  function idbSet(k,v){return idb("readwrite",function(store){store.put(v,k);});}
  function idbDel(k){return idb("readwrite",function(store){store.delete(k);});}
  /* Save everywhere; resolves true only if a durable store (local or
     IndexedDB) actually kept it — verified, not assumed. */
  function storeAll(k,v){
    var localOk=false;
    try{localStorage.setItem(k,v);localOk=localStorage.getItem(k)===v;}catch(e){}
    try{sessionStorage.setItem(k,v);}catch(e){}
    return idbSet(k,v).then(function(idbOk){
      if(navigator.storage&&navigator.storage.persist){
        try{navigator.storage.persist();}catch(e){}
      }
      return localOk||idbOk===true;
    });
  }
  function clearAll(k){
    try{localStorage.removeItem(k);}catch(e){}
    try{sessionStorage.removeItem(k);}catch(e){}
    return idbDel(k);
  }
  function loadStored(k){
    var v=stored(k);
    if(v)return Promise.resolve(v);
    return idbGet(k);
  }
  function derive(code){
    return crypto.subtle.importKey("raw",new TextEncoder().encode(code),"PBKDF2",false,["deriveKey"])
    .then(function(km){return crypto.subtle.deriveKey(
      {name:"PBKDF2",salt:b64d(SALT_B64),iterations:310000,hash:"SHA-256"},
      km,{name:"AES-GCM",length:256},true,["encrypt","decrypt"]);});
  }
  function decryptWith(key,payload){
    return crypto.subtle.decrypt({name:"AES-GCM",iv:b64d(payload.iv)},key,b64d(payload.ct))
      .then(function(buf){return new TextDecoder().decode(buf);});
  }
  var remembered=true;
  function saveKey(key){
    return crypto.subtle.exportKey("raw",key).then(function(raw){
      return storeAll(KEY_STORE,b64e(new Uint8Array(raw)));
    }).then(function(durable){remembered=durable;return durable;});
  }
  /* Verify first, save second, reveal last: by the time any link on the
     revealed page (e.g. Wedding Album) can be tapped, the shared key is
     already stored, so the next page opens without asking again. */
  function verifySaveReveal(key){
    var verified=false;
    return decryptWith(key,VERIFIER)
      .then(function(){verified=true;return saveKey(key);})
      .then(function(){return reveal(key);})
      .then(function(){if(!remembered)showRememberNote();})
      .catch(function(err){
        if(verified){err=err||new Error("reveal");err.afterVerify=true;}
        throw err;
      });
  }
  function loadKey(){
    return loadStored(KEY_STORE).then(function(s){
      if(!s) return null;
      return crypto.subtle.importKey("raw",b64d(s),{name:"AES-GCM",length:256},true,["encrypt","decrypt"])
        .catch(function(){return null;});
    });
  }
  /* Device-code wrap: a changed code on this tablet wraps the master key. */
  function tryWrapped(code){
    return loadStored(WRAP_STORE).then(function(w){
    if(!w) throw new Error("no wrap");
    var wrap=JSON.parse(w);
    return crypto.subtle.importKey("raw",new TextEncoder().encode(code),"PBKDF2",false,["deriveKey"])
    .then(function(km){return crypto.subtle.deriveKey(
      {name:"PBKDF2",salt:b64d(wrap.salt),iterations:310000,hash:"SHA-256"},
      km,{name:"AES-GCM",length:256},false,["decrypt"]);})
    .then(function(wk){return crypto.subtle.decrypt({name:"AES-GCM",iv:b64d(wrap.iv)},wk,b64d(wrap.ct));})
    .then(function(raw){return crypto.subtle.importKey("raw",raw,{name:"AES-GCM",length:256},true,["encrypt","decrypt"]);});
    });
  }

  window.CarolFamilyGate = {
    lock: function(){
      Promise.all([clearAll(KEY_STORE),clearAll("carolFamilyUnlockedV1")])
        .then(function(){location.reload();});
    },
    changeCode: function(){
      var code=window.prompt("Type a new family code for this tablet (4 to 8 numbers). Gary: write it down.");
      if(code===null) return;
      code=String(code).replace(/\D/g,"");
      if(code.length<4||code.length>8){window.alert("Please use 4 to 8 numbers. The code was not changed.");return;}
      if(!masterKey){window.alert("Please open the page first, then change the code.");return;}
      var salt=crypto.getRandomValues(new Uint8Array(16));
      var iv=crypto.getRandomValues(new Uint8Array(12));
      crypto.subtle.importKey("raw",new TextEncoder().encode(code),"PBKDF2",false,["deriveKey"])
      .then(function(km){return crypto.subtle.deriveKey(
        {name:"PBKDF2",salt:salt,iterations:310000,hash:"SHA-256"},
        km,{name:"AES-GCM",length:256},false,["encrypt"]);})
      .then(function(wk){return crypto.subtle.exportKey("raw",masterKey).then(function(raw){
        return crypto.subtle.encrypt({name:"AES-GCM",iv:iv},wk,raw);});})
      .then(function(ct){
        return storeAll(WRAP_STORE,JSON.stringify(
          {salt:b64e(salt),iv:b64e(iv),ct:b64e(new Uint8Array(ct))}));
      }).then(function(){
        window.alert("Family code changed on this tablet. It will stay signed in here.");
      }).catch(function(){window.alert("The code could not be changed. Please ask Gary for help.");});
    }
  };

  function payloadEl(){return document.getElementById("carolEnc");}
  function runScripts(root){
    var scripts=Array.prototype.slice.call(root.querySelectorAll("script"));
    var chain=Promise.resolve();
    scripts.forEach(function(old){
      chain=chain.then(function(){
        var encSrc=old.getAttribute("data-enc-src");
        if(encSrc){
          return fetch(encSrc,{cache:"no-store"}).then(function(r){return r.text();})
            .then(function(tx){return decryptWith(masterKey,JSON.parse(tx));})
            .then(function(code){(0,eval)(code);});
        }
        if(old.type && old.type!=="text/javascript") return;
        var s=document.createElement("script");
        if(old.src){s.src=old.src;return new Promise(function(res){s.onload=s.onerror=res;old.parentNode.replaceChild(s,old);});}
        s.textContent=old.textContent;
        old.parentNode.replaceChild(s,old);
      });
    });
    return chain;
  }
  function reveal(key){
    masterKey=key;
    var el=payloadEl();
    if(!el){ /* SoundSteps family entrance: verify only */
      return decryptWith(key,VERIFIER).then(function(){
        document.documentElement.classList.remove("carol-family-locked");
        var g=document.getElementById("carolFamilyGate"); if(g)g.remove();
      });
    }
    return decryptWith(key,JSON.parse(el.textContent)).then(function(html){
      document.body.innerHTML=html;
      document.documentElement.classList.remove("carol-family-locked");
      return runScripts(document.body);
    }).then(function(){window.dispatchEvent(new Event("resize"));});
  }

  var style=document.createElement("style");
  style.textContent=
    "html.carol-family-locked body{visibility:hidden!important}"+
    "#carolFamilyGate{visibility:visible!important;position:fixed;inset:0;z-index:2147483647;background:#FAF4E8;color:#22333B;"+
    "font-family:-apple-system,'Segoe UI',Roboto,Arial,sans-serif;display:flex;align-items:center;justify-content:center;padding:20px}"+
    "#carolFamilyGate .box{width:min(520px,100%);background:#FFFDF7;border:3px solid #D9C98F;border-radius:22px;padding:28px 24px;text-align:center;box-shadow:0 12px 40px rgba(90,70,20,.18)}"+
    "#carolFamilyGate h1{font-size:38px;line-height:1.15;margin:0 0 12px}"+
    "#carolFamilyGate p{font-size:22px;line-height:1.4;margin:10px 0}"+
    "#carolFamilyGate input{width:100%;min-height:72px;font-size:34px;text-align:center;letter-spacing:8px;border:3px solid #0E6B6B;border-radius:16px;margin:16px 0 12px;background:#fff;color:#22333B}"+
    "#carolFamilyGate button{width:100%;min-height:72px;font-size:27px;font-weight:800;border:0;border-radius:16px;background:#0E6B6B;color:#fff;cursor:pointer}"+
    "#carolFamilyGate .emergency{display:block;min-height:64px;line-height:64px;margin-top:16px;border-radius:16px;background:#B02A1E;color:#fff;font-size:25px;font-weight:800;text-decoration:none}"+
    "#carolFamilyGate .error{min-height:32px;color:#B02A1E;font-weight:800}";
  document.head.appendChild(style);
  document.documentElement.classList.add("carol-family-locked");

  function show(){
    if(!document.body||document.getElementById("carolFamilyGate"))return;
    var gate=document.createElement("div");
    gate.id="carolFamilyGate";
    gate.innerHTML=
      '<div class="box" role="dialog" aria-modal="true" aria-labelledby="carolGateTitle">'+
      '<h1 id="carolGateTitle">Family page</h1>'+
      '<p>Please type the family code.</p>'+
      '<p>Gary can help if you do not have it.</p>'+
      '<input id="carolGateCode" type="password" inputmode="numeric" autocomplete="off" aria-label="Family code">'+
      '<button id="carolGateShow" type="button" style="background:#fff;color:#0E6B6B;border:3px solid #0E6B6B;margin-bottom:12px">Show code</button>'+
      '<button id="carolGateOpen" type="button">Open my page</button>'+
      '<p class="error" id="carolGateError" aria-live="polite"></p>'+
      '<a class="emergency" href="tel:911">Emergency: Call 911</a>'+
      '</div>';
    document.body.appendChild(gate);
    var input=document.getElementById("carolGateCode");
    var error=document.getElementById("carolGateError");
    function open(){
      var code=input.value.replace(/\D/g,"");
      error.textContent="Opening…";
      derive(code).then(function(key){
        return verifySaveReveal(key);
      }).catch(function(err){
        if(err&&err.afterVerify)throw err;
        return tryWrapped(code).then(function(key){
          return verifySaveReveal(key);
        });
      }).catch(function(err){
        if(err&&err.afterVerify){showRetry();return;}
        error.textContent="That code did not work. Please try again.";
        input.select();
      });
    }
    document.getElementById("carolGateOpen").addEventListener("click",open);
    var showBtn=document.getElementById("carolGateShow");
    showBtn.addEventListener("click",function(){var show=input.type==="password";input.type=show?"text":"password";showBtn.textContent=show?"Hide code":"Show code";input.focus();});
    input.addEventListener("keydown",function(e){if(e.key==="Enter")open();});
    setTimeout(function(){input.focus();},50);
  }

  /* Code was right but the page itself hiccuped: keep the remembered
     key, offer a plain retry — never re-ask the code for this. */
  function showRetry(){
    if(!document.body)return;
    var old=document.getElementById("carolFamilyGate"); if(old)old.remove();
    document.documentElement.classList.add("carol-family-locked");
    var gate=document.createElement("div");
    gate.id="carolFamilyGate";
    gate.innerHTML=
      '<div class="box" role="dialog" aria-modal="true">'+
      '<h1>Family page</h1>'+
      '<p>Your code worked. The page just needs another try.</p>'+
      '<button type="button" onclick="location.reload()">Try again</button>'+
      '<a class="emergency" href="tel:911">Emergency: Call 911</a>'+
      '</div>';
    document.body.appendChild(gate);
  }
  /* No durable store kept the key (private window, clear-on-close):
     say so plainly instead of silently asking again tomorrow. */
  function showRememberNote(){
    if(!document.body||document.getElementById("carolRememberNote"))return;
    var note=document.createElement("div");
    note.id="carolRememberNote";
    note.setAttribute("role","status");
    note.style.cssText="position:fixed;left:12px;right:12px;bottom:12px;z-index:2147483646;"+
      "background:#FFF3CD;color:#22333B;border:3px solid #D9C98F;border-radius:16px;"+
      "padding:14px 16px;font:600 18px/1.4 -apple-system,'Segoe UI',Roboto,Arial,sans-serif;text-align:center";
    note.innerHTML="This browser could not remember the family code, so it may ask again next time. "+
      "A regular (not private) browser window remembers it. "+
      '<button type="button" style="font:inherit;font-weight:800;margin-left:8px;padding:6px 14px;border-radius:10px;border:2px solid #0E6B6B;background:#fff;color:#0E6B6B;cursor:pointer">OK</button>';
    note.querySelector("button").addEventListener("click",function(){note.remove();});
    document.body.appendChild(note);
  }

  function start(){
    loadKey().then(function(key){
      if(!key){show();return;}
      /* Only a key that fails the verifier is stale/wrong. A page or
         network error after a good key must not wipe the memory. */
      return decryptWith(key,VERIFIER).then(function(){
        return saveKey(key).then(function(){return reveal(key);});
      },function(){
        return clearAll(KEY_STORE).then(function(){show();});
      }).catch(function(){showRetry();});
    }).catch(function(){show();});
  }
  if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",start);
  else start();
})();
