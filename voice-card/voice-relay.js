/* Hear My Voice Card storage client (Dec 22, 2026).
   The recording is stored by the Living Cards pack service
   (living-cards-pack.vercel.app/api/voice) under an unguessable code
   that rides the card link (&v=). Anyone with the link can hear it.
   The maker uploads only after the $1 pack gate passes. */
(function(){
'use strict';
function apiBase(){
  try{
    var q=new URLSearchParams(location.search);
    var o=q.get('voiceapi');
    if(o&&/^https?:\/\//.test(o))return o.replace(/\/+$/,'');
  }catch(e){}
  if(window.PACK_API)return String(window.PACK_API).replace(/\/+$/,'');
  return 'https://living-cards-pack.vercel.app';
}
function blobToB64(blob){
  return blob.arrayBuffer().then(function(ab){
    var bytes=new Uint8Array(ab),bin='',CH=0x8000;
    for(var i=0;i<bytes.length;i+=CH)bin+=String.fromCharCode.apply(null,bytes.subarray(i,i+CH));
    return btoa(bin);
  });
}
function upload(blob,durSec){
  return blobToB64(blob).then(function(b64){
    return fetch(apiBase()+'/api/voice',{
      method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({mime:blob.type||'audio/webm',dur:Math.round(durSec||0),data:b64})
    });
  }).then(function(r){
    return r.json().catch(function(){return{};}).then(function(j){
      if(!r.ok||!j.code)throw new Error('voice upload failed');
      return {code:j.code,bytes:blob.size};
    });
  });
}
function fetchVoice(code,onProgress){
  code=String(code||'').replace(/[^a-f0-9]/gi,'').toLowerCase();
  if(code.length!==20)return Promise.reject(new Error('bad code'));
  if(onProgress)onProgress(0,1);
  return fetch(apiBase()+'/api/voice?code='+encodeURIComponent(code))
    .then(function(r){
      return r.json().catch(function(){return{};}).then(function(j){
        if(!r.ok||!j.data)throw new Error('voice not found');
        var bin=atob(j.data),bytes=new Uint8Array(bin.length);
        for(var i=0;i<bin.length;i++)bytes[i]=bin.charCodeAt(i);
        if(onProgress)onProgress(1,1);
        return {blob:new Blob([bytes],{type:j.mime||'audio/webm'}),
                meta:{mime:j.mime,dur:j.dur,bytes:bytes.length}};
      });
    });
}
window.LPVoice={upload:upload,fetch:fetchVoice};
})();
