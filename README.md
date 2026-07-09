# FileForge 404

**FileForge 404** es un comandante de archivos de doble panel para revisar, comparar y preparar proyectos web antes de subirlos a GitHub Pages.

No es un clon de Total Commander ni usa su marca. Es una herramienta propia, con estética **Universo 404**, inspirada en el flujo clásico de doble panel pero orientada a proyectos estáticos, apps 404, ZIPs, carpetas grandes y publicación web.

## Funciones principales

- Doble panel izquierda/derecha, cada uno con **pestañas** para tener varias carpetas abiertas a la vez.
- **Favoritos**: guarda carpetas frecuentes (IndexedDB) y reábrelas en un clic sin volver a navegar.
- Apertura de carpetas con File System Access API en Chrome/Edge.
- Modo lectura alternativo con selector de carpeta tradicional.
- Vista previa de texto, código e imágenes.
- **Selección múltiple** con casillas: copia, borra o renombra varios elementos a la vez.
- **Renombrado por lotes**: buscar/reemplazar (texto o regex), prefijo, sufijo y numeración secuencial, con vista previa y detección de conflictos.
- **Explorador y extractor ZIP** integrado, sin librerías externas: lista el contenido de cualquier `.zip` y lo extrae directamente a cualquiera de los dos paneles (usa `DecompressionStream` nativo del navegador).
- **Búsqueda avanzada** por panel: texto libre, `ext:js`, `>500kb`/`<2mb`, `/regex/`, y modo **recursivo** para buscar en toda la carpeta.
- **Comparación de carpetas** por ruta y tamaño, con modo opcional **por contenido (hash SHA-256)** para detectar diferencias reales aunque el tamaño coincida.
- Crear carpetas, renombrar y borrar con confirmación.
- Auditor GitHub Pages:
  - Detecta falta de `index.html`.
  - Detecta más de 100 elementos para evitar problemas con subida web de GitHub.
  - Detecta `node_modules`, `.git`, `.env`, `__MACOSX`, `.DS_Store`, `Thumbs.db` y otros residuos.
  - Detecta nombres problemáticos con espacios, acentos o caracteres delicados.
  - Detecta assets pesados.
  - Revisa `manifest.webmanifest` o `manifest.json`.
  - Revisa referencias locales en HTML/CSS.
  - Avisa sobre rutas absolutas que pueden romperse en GitHub Pages de proyecto.
- Exportación de informe Markdown (auditoría o comparación).
- Exportación de inventario CSV.
- **Sistema visual Universo 404**: 10 skins (Santuario, Bosque, Océano, Luna, Aurora, Niebla, Piedra, Ámbar, Obsidiana, Oro), compartidas con el resto de apps 404 si se publican bajo el mismo dominio de GitHub Pages.
- **Modo clásico**: botón "Modo clásico" en la cabecera para alternar a una piel retro gris/azul tipo comandante de doble panel de toda la vida, con barra de funciones F3–F9 (Ver, Editar, Copiar, RenMov, CrearDir, Borrar, Ayuda) usable con clic o con las teclas de función reales.
- PWA instalable básica con iconos SVG/PNG y estrategia de caché segura para GitHub Pages.

## Compatibilidad

El modo completo (escritura, extracción ZIP, favoritos abribles) necesita un navegador compatible con File System Access API, normalmente Chrome o Edge modernos, ejecutado en HTTPS o `localhost`.

En Firefox, Safari o navegadores corporativos restringidos, la app usa modo lectura mediante `webkitdirectory`: podrás listar, previsualizar, comparar (incluido por hash), ver el contenido de ZIPs y auditar, pero no podrás escribir cambios en disco ni extraer ZIPs.

## Publicación en GitHub Pages

1. Sube todos los archivos de esta carpeta al repositorio.
2. En GitHub, entra en **Settings → Pages**.
3. Elige la rama `main` y carpeta `/root`.
4. Espera a que GitHub publique la URL.

Estructura esperada:

```text
FileForge-404/
├─ index.html
├─ css/
│  ├─ styles.css
│  ├─ u404-style-system.css
│  └─ classic-commander.css
├─ js/
│  ├─ app.js
│  └─ u404-style-system.js
├─ assets/
│  ├─ icon.svg
│  ├─ icon-192.png
│  └─ icon-512.png
├─ manifest.webmanifest
├─ service-worker.js
├─ README.md
├─ CHANGELOG.md
└─ LICENSE
```

## Recomendación de uso

Para proyectos grandes, úsala antes de subir a GitHub:

1. Abre la carpeta del proyecto (o guárdala como favorita si la usas a menudo).
2. Pulsa **Auditar proyecto**.
3. Corrige rutas rotas, archivos pesados o nombres problemáticos.
4. Si el proyecto llegó como ZIP, ábrelo con **Ver ZIP** y extráelo directamente al panel.
5. Exporta el informe.
6. Sube el proyecto con GitHub Desktop, Git CLI o por bloques si supera 100 archivos.

## Limitaciones conocidas

- El explorador ZIP no soporta ZIP64 (archivos extremadamente grandes o con más de 65 535 elementos); en ese caso, la app avisa en vez de fallar en silencio.
- Solo se soportan los métodos de compresión ZIP "sin comprimir" (0) y "deflate" (8), los más comunes con diferencia. Otros métodos se listan pero no se extraen.
- La comparación por contenido calcula SHA-256 solo para archivos de hasta 20 MB y hasta 500 archivos por comparación, para mantener la app fluida; el resto cae de vuelta a comparación por tamaño.
- Los favoritos dependen de que el navegador soporte guardar `FileSystemDirectoryHandle` en IndexedDB (Chrome/Edge modernos); al reabrir una favorita puede pedirse permiso de nuevo.
- Las operaciones de escritura dependen del permiso que conceda el navegador. El renombrado por lotes bloquea nombres vacíos, duplicados, conflictivos o incompatibles antes de aplicar cambios.
- En entornos corporativos puede haber políticas que bloqueen APIs de archivos.

## Roadmap sugerido

- v2.1: generador de README y CHANGELOG asistido.
- v2.2: creación de ZIPs (empaquetado) usando `CompressionStream` nativo.
- v2.3: arrastrar y soltar entre paneles y con el escritorio.
- v3.0: versión desktop con Tauri para acceso nativo completo.
