const amoraInstall = (() => {
  const dialog = document.querySelector("#install");
  const action = document.querySelector("#install-now");
  const manual = document.querySelector("#manual");
  const connection = document.querySelector("#connection");
  const standalone = matchMedia("(display-mode: standalone)");
  let promptEvent, dismissed = false;
  let known = localStorage.getItem("amora-installed") === "yes";
  const inApp = () => standalone.matches || navigator.standalone === true;
  function installed() {
    known = true;
    promptEvent = null;
    localStorage.setItem("amora-installed", "yes");
    dialog.close();
    document.querySelector("#pwa-open")?.remove();
  }
  function show() {
    if (inApp()) return;
    manual.hidden = true;
    action.hidden = false;
    action.textContent = promptEvent ? "Instalar aplicativo" : "Como instalar";
    if (!dialog.open) dialog.showModal();
  }
  window.addEventListener("beforeinstallprompt", e => {
    e.preventDefault();
    promptEvent = e;
    known = false;
    localStorage.removeItem("amora-installed");
    action.hidden = false;
    action.textContent = "Instalar aplicativo";
    manual.hidden = true;
    if (!dismissed && !document.querySelector("dialog[open]") && !document.querySelector("#login input:focus")) show();
  });
  window.addEventListener("appinstalled", installed);
  dialog.addEventListener("close", () => { dismissed = true; });
  document.querySelector("#later").onclick = () => dialog.close();
  action.onclick = async () => {
    if (promptEvent) {
      const event = promptEvent;
      promptEvent = null;
      try {
        await event.prompt();
        const result = await event.userChoice;
        if (result.outcome === "accepted") installed();
        dialog.close();
        return;
      } catch {}
    }
    action.hidden = true;
    manual.hidden = false;
    manual.textContent = /iPad|iPhone|iPod/.test(navigator.userAgent)
      ? "No Safari, toque em Compartilhar e depois em Adicionar à Tela de Início."
      : "Abra no Chrome. No menu ⋮, escolha Adicionar à tela inicial e depois Instalar. Se aparecer Abrir no aplicativo, ele já está instalado.";
  };
  const color = () => document.querySelector('meta[name="theme-color"]').content =
      document.body.classList.contains("dark") ? "#110e19" : "#f5f2fa";
  new MutationObserver(color).observe(document.body, {attributes:true, attributeFilter:["class"]});
  color();
  if ("serviceWorker" in navigator)
    navigator.serviceWorker.register("/sw.js", {updateViaCache:"none"}).catch(() => {});
  window.addEventListener("offline", () => { connection.hidden = false; });
  window.addEventListener("load", async () => {
    if (!navigator.onLine) { connection.hidden = false; return; }
    if (inApp()) return installed();
    try {
      const apps = await navigator.getInstalledRelatedApps?.();
      if (apps?.some(a => a.platform === "webapp" && new URL(a.url,location.href).origin === location.origin)) return installed();
    } catch {}
    if (!known && !dismissed && !document.querySelector("dialog[open]") &&
        !document.querySelector("#login input:focus")) show();
  });
  return {show,inApp};
})();
function installationButton() {
  return amoraInstall.inApp() ? "" : '<button id="pwa-open" onclick="amoraInstall.show()">Instalar ou abrir aplicativo</button>';
}
