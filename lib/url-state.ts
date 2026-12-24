// Filtros "superficiales": cambian la URL sin pedir nada al servidor.
//
// Todas las vistas filtran en cliente (persona, año, mes, tipo…) a partir de
// datos que ya tienen, así que una navegación de verdad (Link/router.push)
// solo servía para volver a pedir al servidor los mismos datos. Mientras
// llegaba la respuesta la pantalla parecía congelada, y al encadenar clics
// (‹ ‹ ‹) se iban pintando uno a uno los meses intermedios.
//
// Next integra window.history.pushState/replaceState con su router, así que
// useSearchParams() se actualiza igual y la URL sigue siendo enlazable.
//
// Lee la URL de window.location (no de useSearchParams) para que varios
// clics seguidos se encadenen bien aunque React aún no haya re-renderizado.
// Solo para el navegador: llamar desde handlers de eventos.

export function currentSearchParams(): URLSearchParams {
  return new URLSearchParams(window.location.search);
}

export function updateSearchParams(
  update: (params: URLSearchParams) => void,
  mode: "push" | "replace" = "push",
): void {
  const params = currentSearchParams();
  update(params);
  const qs = params.toString();
  const url = qs ? `${window.location.pathname}?${qs}` : window.location.pathname;
  if (url === `${window.location.pathname}${window.location.search}`) return;
  if (mode === "push") window.history.pushState(null, "", url);
  else window.history.replaceState(null, "", url);
}
