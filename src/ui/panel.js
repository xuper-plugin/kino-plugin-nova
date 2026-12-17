// Panel del reproductor de NOVA: una sola pestaña con lo que se está viendo.
export async function panel(ctx) {
  const c = ctx || {};
  const title = String(c.title || "NOVA").slice(0, 60);
  return {
    title, titleEn: title,
    presentation: c.device === "tv" ? "panel" : "modal",
    elements: [{ type: "text", text: "Reproduciendo desde NOVA.", textEn: "Playing from NOVA." }],
  };
}
export async function panelAction() { return null; }
