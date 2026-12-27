// Sirve los archivos estáticos de Tramo (carpeta public/) en Freebuff Sites.
export default {
  async fetch(request, env) {
    return env.ASSETS.fetch(request);
  },
};
