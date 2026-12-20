export interface PreparedHtmlOptions {
  baseUrl?: string;
}

export interface EmbeddedHtmlGame {
  id: string;
  title: string;
  fileName: string;
  html: string;
  baseUrl: string;
  sizeBytes: number;
  addedAt: number;
  lastPlayedAt: number | null;
}

/**
 * Extracts a clean display title from an HTML document's <title> tag or filename.
 */
export function extractHtmlTitle(rawHtml: string, fallbackFileName = 'Embedded Game'): string {
  const titleMatch = rawHtml.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i);
  if (titleMatch && titleMatch[1]) {
    const cleaned = titleMatch[1]
      .replace(/<[^>]+>/g, '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 80);
    if (cleaned) return cleaned;
  }
  const cleanName = fallbackFileName
    .replace(/\.(?:html?|xhtml|xml)$/i, '')
    .replace(/[_-]+/g, ' ')
    .trim();
  return cleanName || 'Embedded Game';
}

/**
 * Validates an optional base asset URL (strictly https:// or http://)
 * so external relative assets inside a standalone HTML file can resolve cleanly.
 */
export function sanitizeOptionalBaseUrl(rawUrl: string): { ok: true; value: string } | { ok: false; error: string } {
  const trimmed = rawUrl.trim();
  if (!trimmed) return { ok: true, value: '' };
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return { ok: false, error: 'Base URL must start with https:// or http://' };
    }
    return { ok: true, value: parsed.toString() };
  } catch {
    return { ok: false, error: 'Please enter a valid Base Asset URL (e.g. https://example.com/game/).' };
  }
}

/**
 * Prepares an uploaded or pasted HTML file so it runs reliably inside an embedded frame/blob URL:
 * 1. Unwraps Google Sites / UGS <Module><Content><![CDATA[...]]></Content></Module> XML wrappers.
 * 2. Strips X-Frame-Options & restrictive CSP frame meta tags that break local embedding.
 * 3. Rewrites protocol-relative URLs (src="//cdn...", href="//cdn...") to https:// so blob: documents
 *    can load external libraries (Three.js, Pixi, Phaser, jQuery, Google Fonts, etc.).
 * 4. Optionally injects <base href="..."> if supplied for multi-file relative asset packs.
 * 5. Injects a lightweight runtime helper (viewport fill fallback, UGS maeExportApis_ stub,
 *    auto-focus on click/pointerdown so keyboard controls work immediately).
 */
export function prepareEmbeddedHtml(rawHtml: string, options: PreparedHtmlOptions = {}): string {
  let out = String(rawHtml || '');

  // Unwrap Google Gadgets / UGS XML wrappers if the user uploaded a .xml / <Module> game file
  const cdataMatch = out.match(/<Content\b[^>]*>[\s\S]*?<!\[CDATA\[([\s\S]*?)\]\]>[\s\S]*?<\/Content>/i);
  if (cdataMatch && cdataMatch[1]) {
    out = cdataMatch[1];
  } else {
    out = out.replace(/^\s*<\?xml[^>]*\?>\s*/i, '');
    out = out.replace(/^\s*<Module>\s*/i, '').replace(/\s*<\/Module>\s*$/i, '');
  }

  // Strip frame-blocking meta directives
  out = out.replace(
    /<meta[^>]+http-equiv=["']?(?:X-Frame-Options|Content-Security-Policy)["']?[^>]*>/gi,
    ''
  );

  // Inside blob: URLs, protocol-relative //cdn... resolves as blob://cdn... and fails.
  // Upgrade protocol-relative URLs in attributes & CSS url(...) to https://
  out = out.replace(
    /\b(src|href|data-src|poster|action)=(["'])\/\/([^"']+)\2/gi,
    (_m, attr, quote, rest) => `${attr}=${quote}https://${rest}${quote}`
  );
  out = out.replace(
    /url\(\s*(["']?)\/\/([^)"']+)\1\s*\)/gi,
    (_m, quote, rest) => `url(${quote}https://${rest}${quote})`
  );

  const safeBase = options.baseUrl ? sanitizeOptionalBaseUrl(options.baseUrl) : { ok: true as const, value: '' };
  const baseTag =
    safeBase.ok && safeBase.value && !/<base\b/i.test(out)
      ? `<base href="${safeBase.value.replace(/"/g, '&quot;')}">`
      : '';

  const runtimeHelper = `<script data-studymath-html-runner="1">(function(){
if(typeof window.maeExportApis_!=="function"){window.maeExportApis_=function(){};}
try{if(window.parent&&window.parent!==window&&typeof window.parent.maeExportApis_!=="function"){window.parent.maeExportApis_=function(){};}}catch(e){}
function focusGame(){try{window.focus();}catch(e){}}
try{
  var __htmlAudioCtxs=[];
  var __OrigHtmlAC=window.AudioContext||window.webkitAudioContext;
  var __resumeHtmlAudio=function(){
    for(var i=0;i<__htmlAudioCtxs.length;i++){
      var c=__htmlAudioCtxs[i];
      if(c&&(c.state==="suspended"||c.state==="interrupted")){
        try{c.resume().catch(function(){});}catch(e){}
      }
    }
  };
  if(__OrigHtmlAC){
    var __PatchedHtmlAC=function(options){
      var ctx=arguments.length>0?new __OrigHtmlAC(options):new __OrigHtmlAC();
      __htmlAudioCtxs.push(ctx);
      if(typeof ctx.addEventListener==="function"){
        ctx.addEventListener("statechange",function(){
          if(ctx.state==="suspended"||ctx.state==="interrupted"){try{ctx.resume().catch(function(){});}catch(e){}}
        });
      }
      return ctx;
    };
    __PatchedHtmlAC.prototype=__OrigHtmlAC.prototype;
    try{Object.setPrototypeOf(__PatchedHtmlAC,__OrigHtmlAC);}catch(e){}
    window.AudioContext=window.webkitAudioContext=__PatchedHtmlAC;
  }
  window.addEventListener("pointerdown",__resumeHtmlAudio,{capture:true,passive:true});
  window.addEventListener("gamepadconnected",function(){__resumeHtmlAudio();setTimeout(__resumeHtmlAudio,150);});
  if(navigator.mediaDevices&&typeof navigator.mediaDevices.addEventListener==="function"){
    navigator.mediaDevices.addEventListener("devicechange",__resumeHtmlAudio);
  }
  window.addEventListener("message",function(ev){
    if(ev.data&&typeof ev.data==="object"&&ev.data.type==="studymath:resume-audio"){__resumeHtmlAudio();}
  });
}catch(e){}
window.addEventListener("pointerdown",focusGame,{passive:true});
window.addEventListener("touchstart",focusGame,{passive:true});
window.addEventListener("load",focusGame);
function notifyParent(type){
  try{
    if(window.parent&&window.parent!==window){
      window.parent.postMessage({type:type},"*");
      return true;
    }
  }catch(e){}
  return false;
}
function ensureLocalExitBtn(){
  var btn=document.getElementById("__studymath_fs_x");
  if(!btn){
    btn=document.createElement("button");
    btn.id="__studymath_fs_x";
    btn.type="button";
    btn.setAttribute("aria-label","Exit fullscreen");
    btn.title="Exit fullscreen";
    btn.textContent="\\u2715";
    btn.style.cssText="position:fixed;top:max(12px,env(safe-area-inset-top));right:max(12px,env(safe-area-inset-right));z-index:2147483647;width:40px;height:40px;border-radius:9999px;border:1px solid rgba(255,255,255,0.4);background:rgba(0,0,0,0.82);color:#fff;font-size:18px;font-weight:700;display:flex;align-items:center;justify-content:center;cursor:pointer;box-shadow:0 8px 24px rgba(0,0,0,0.6);";
    btn.addEventListener("click",function(e){
      e.preventDefault();
      e.stopPropagation();
      try{
        if(document.fullscreenElement&&document.exitFullscreen)document.exitFullscreen();
        else if(document.webkitFullscreenElement&&document.webkitExitFullscreen)document.webkitExitFullscreen();
      }catch(err){}
      notifyParent("studymath:exit-fullscreen");
    });
    (document.body||document.documentElement).appendChild(btn);
  }
  btn.style.display="flex";
}
function hideLocalExitBtn(){
  var btn=document.getElementById("__studymath_fs_x");
  if(btn)btn.style.display="none";
}
var realDprDesc=Object.getOwnPropertyDescriptor(window,"devicePixelRatio");
var nativeDpr=Number(window.devicePixelRatio)||1;
var turboDprCap=false;
if(!realDprDesc||realDprDesc.configurable){
  try{
    Object.defineProperty(window,"devicePixelRatio",{
      get:function(){return turboDprCap?Math.min(nativeDpr,1.25):nativeDpr;},
      configurable:true
    });
  }catch(e){}
}
window.addEventListener("message",function(ev){
  if(ev.data&&typeof ev.data==="object"&&ev.data.type==="studymath:perf-mode"){
    turboDprCap=Boolean(ev.data.turbo);
    try{window.dispatchEvent(new Event("resize"));}catch(e){}
  }
});
var origReqFs=Element.prototype.requestFullscreen;
var origWebkitReqFs=Element.prototype.webkitRequestFullscreen;
Element.prototype.requestFullscreen=function(opts){
  if(notifyParent("studymath:request-fullscreen")){
    return Promise.resolve();
  }
  if(typeof origReqFs==="function"){
    var target=(this&&this.tagName==="CANVAS")?document.documentElement:this;
    return origReqFs.call(target,opts);
  }
  return Promise.resolve();
};
Element.prototype.webkitRequestFullscreen=function(){
  if(notifyParent("studymath:request-fullscreen")){
    return;
  }
  if(typeof origWebkitReqFs==="function"){
    var target=(this&&this.tagName==="CANVAS")?document.documentElement:this;
    return origWebkitReqFs.apply(target,arguments);
  }
};
function onInnerFsChange(){
  if(document.fullscreenElement||document.webkitFullscreenElement){ensureLocalExitBtn();}
  else{hideLocalExitBtn();}
}
document.addEventListener("fullscreenchange",onInnerFsChange);
document.addEventListener("webkitfullscreenchange",onInnerFsChange);
})();</script>`;

  const perfStyle = `<style data-studymath-perf="1">html,body{overscroll-behavior:none;}canvas{touch-action:none!important;}</style>`;
  const injectBlock = `${baseTag}${perfStyle}${runtimeHelper}`;

  if (/<head\b[^>]*>/i.test(out)) {
    out = out.replace(/<head\b[^>]*>/i, (m) => `${m}${injectBlock}`);
  } else if (/<html\b[^>]*>/i.test(out)) {
    out = out.replace(/<html\b[^>]*>/i, (m) => `${m}<head>${injectBlock}</head>`);
  } else {
    out = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">${injectBlock}</head><body style="margin:0;padding:0;background:#000;width:100vw;height:100vh;overflow:auto;">${out}</body></html>`;
  }

  return out;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}
