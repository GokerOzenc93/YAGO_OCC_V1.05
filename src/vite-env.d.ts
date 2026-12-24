/// <reference types="vite/client" />

/** src/cad/icons/*.svg — anahtar "./icons/<ad>.svg", değer SVG metni (vite.config.ts › yago-icons). */
declare module 'virtual:yago-icons' {
  const files: Record<string, string>;
  export default files;
}
