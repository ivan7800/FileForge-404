/* Universo 404 — Style System JS v1.0 */
(function(){
  "use strict";
  const KEY = "u404.style.v1";
  const SKINS = [
    ["santuario","Santuario",["#0F141F","#D8A85F","#8FA68E"]],
    ["bosque","Bosque",["#0E1512","#A4C89A","#D8C08A"]],
    ["oceano","Océano",["#0A131C","#8FC3D9","#C9B98A"]],
    ["luna","Luna",["#111318","#C7CCDE","#9BA6C4"]],
    ["aurora","Aurora",["#0D1220","#8FD9C0","#B79BE0"]],
    ["niebla","Niebla",["#171A1D","#B9C4CC","#8FA0A8"]],
    ["piedra","Piedra",["#15130F","#C7B79A","#8FA68E"]],
    ["ambar","Ámbar",["#171009","#E4B36A","#C88A5A"]],
    ["obsidiana","Obsidiana",["#0A0B0E","#A8B0CE","#7C849E"]],
    ["oro","Oro",["#131108","#E8CB78","#B9A25E"]]
  ];
  const VALID = SKINS.map(s => s[0]);
  const DEFAULTS = {skin:"santuario", motion:"auto", contrast:"normal", fontScale:1};
  let state = load();

  function load(){
    try { return Object.assign({}, DEFAULTS, JSON.parse(localStorage.getItem(KEY) || "{}")); }
    catch(e){ return Object.assign({}, DEFAULTS); }
  }
  function hasLocalStorage(){ try { return !!window.localStorage; } catch(e) { return false; } }
  function save(){ try{ if (hasLocalStorage()) localStorage.setItem(KEY, JSON.stringify(state)); }catch(e){} }
  function getSkinData(id){ return SKINS.find(s => s[0] === id) || SKINS[0]; }
  function apply(){
    if (!VALID.includes(state.skin)) state.skin = DEFAULTS.skin;
    if (!["auto","off"].includes(state.motion)) state.motion = DEFAULTS.motion;
    if (!["normal","high"].includes(state.contrast)) state.contrast = DEFAULTS.contrast;
    const fs = Number(state.fontScale);
    state.fontScale = Number.isFinite(fs) ? Math.min(1.4, Math.max(.85, fs)) : 1;
    document.documentElement.dataset.u404Skin = state.skin;
    document.documentElement.dataset.u404Motion = state.motion;
    document.documentElement.dataset.u404Contrast = state.contrast;
    document.documentElement.style.setProperty("--u404-fs", state.fontScale + "rem");
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.content = getSkinData(state.skin)[2][0];
    document.querySelectorAll("[data-u404-current-skin]").forEach(el => el.textContent = getSkinData(state.skin)[1]);
    document.querySelectorAll("[data-u404-set-skin]").forEach(el => {
      el.setAttribute("aria-pressed", String(el.getAttribute("data-u404-set-skin") === state.skin));
    });
  }
  function setSkin(id){ state.skin = VALID.includes(id) ? id : DEFAULTS.skin; save(); apply(); }
  function cycleSkin(){
    const idx = VALID.indexOf(state.skin);
    setSkin(VALID[(idx + 1) % VALID.length]);
  }
  function setMotion(value){ state.motion = value === "off" ? "off" : "auto"; save(); apply(); }
  function setContrast(value){ state.contrast = value === "high" ? "high" : "normal"; save(); apply(); }
  function setFontScale(value){ state.fontScale = Number(value) || 1; save(); apply(); }
  function injectSkinPicker(target){
    const root = typeof target === "string" ? document.querySelector(target) : target;
    if (!root) return;
    root.classList.add("u404-skin-grid");
    root.innerHTML = SKINS.map(([id,name,colors]) => `
      <button class="u404-skinbtn" type="button" data-u404-set-skin="${id}" aria-pressed="${id===state.skin}">
        <span class="u404-swatches" aria-hidden="true">${colors.map(c=>`<i style="background:${c}"></i>`).join("")}</span>
        <span>${name}</span>
      </button>`).join("");
  }
  function wire(){
    document.addEventListener("click", (ev) => {
      const skinBtn = ev.target.closest("[data-u404-set-skin]");
      if (skinBtn) setSkin(skinBtn.getAttribute("data-u404-set-skin"));
      const cycleBtn = ev.target.closest("[data-u404-cycle-skin]");
      if (cycleBtn) cycleSkin();
    });
  }
  function init(options){
    options = options || {};
    let hasSaved = false;
    try { hasSaved = hasLocalStorage() && !!localStorage.getItem(KEY); } catch(e) { hasSaved = false; }
    if (options.defaultSkin && !hasSaved) state.skin = options.defaultSkin;
    if (options.picker) injectSkinPicker(options.picker);
    apply();
    wire();
  }
  window.U404Style = {init, apply, setSkin, cycleSkin, setMotion, setContrast, setFontScale, injectSkinPicker, skins:SKINS, get state(){return Object.assign({}, state);}};
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", () => init());
  else init();
})();
