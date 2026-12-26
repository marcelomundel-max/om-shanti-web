// Only the existing administrator page registers this worker.
(() => {
  if (!window.isSecureContext || !("serviceWorker" in navigator)) return;
  if (!["/admin", "/admin.html", "/admin/"].includes(location.pathname)) return;
  const register = () => navigator.serviceWorker.register("/admin-sw.js", {
    scope: "/admin",
    updateViaCache: "none"
  }).catch(error => console.warn("No se pudo activar la instalación del panel.", error));
  if (document.readyState === "complete") register();
  else window.addEventListener("load", register, {once: true});
})();
