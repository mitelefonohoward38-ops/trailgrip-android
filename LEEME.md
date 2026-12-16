# TrailGrip

App de senderismo para Android (WebView + GPS) enfocada en lo que otras apps
cobran: rutas ilimitadas, grabación GPS sin conexión, diario y estadísticas.
Versión en desarrollo: **0.1-dev b23** (APK instalable).

Repositorio: https://github.com/mitelefonohoward38-ops/trailgrip-android (privado)

## Estado actual

- **APK compilado**: `dist\TrailGrip.apk` (WebView + Firebase + GPS nativo).
- **Web probada en navegador** con un puente falso (`mock-android.js`): grabar,
  pausar, reanudar, finalizar, guardar en el diario, cambiar unidades, favoritas,
  búsqueda sin acentos, iniciar sesión y sincronizar. Sin errores de consola.
- Pantallas: Inicio, Rutas, Ficha, Grabar, Diario y Perfil.
- **Rutas propias**: al terminar una salida puedes guardarla como ruta; queda
  en el catálogo con la etiqueta "Tuya", el perfil real de la grabación, y puede
  iniciarse, favoritarse, borrarse y sincronizarse (`routesJson` en Firestore,
  con lista de borrados).
- **Grabación nativa**: servicio en primer plano (`TrackService`) con
  FusedLocationProvider, notificación con Pausar/Reanudar/Finalizar y wake lock;
  sigue grabando con la pantalla apagada o con la app cerrada.
- **Sesión persistente**: `TrackSession` guarda el recorrido en disco cada pocos
  segundos; si Android cierra la app, la salida se restaura al volver.
- **Cuenta obligatoria (b8)**: la app pide iniciar sesión o crear cuenta la
  primera vez (`#auth-gate`). La sesión de Firebase queda guardada: después la
  app abre sin conexión y no vuelve a pedirla. Los datos locales se asocian a la
  cuenta (`trailgrip_owner_uid`); si entra otra persona en el mismo teléfono, no
  se mezclan sus salidas (se limpia lo local y se baja lo de su cuenta). La
  primera cuenta que entra adopta los datos que ya existieran en el teléfono.
  LoginActivity ya no ofrece "continuar sin cuenta".
- Datos locales en `localStorage`; Firestore (`users/{uid}`) como respaldo con
  fusión por id y lista de borrados.
- Catálogo de 8 rutas de Venezuela (El Ávila, Mucubají, El Águila, El Copey,
  Henri Pittier, Chuao, Roraima y La Culata), centrado en Caracas.

## Estructura

```
app/src/main/java/com/trailgrip/app/
  MainActivity.kt   WebView, puente JS, nube, cuenta, permisos
  LoginActivity.kt  entrar/registro con correo y Google (obligatorio desde b8)
  TrackService.kt   servicio GPS en primer plano con notificación
  TrackSession.kt   estado de la salida (puntos, distancia, desnivel) en disco
app/src/main/assets/www/
  index.html        marcado de pantallas, cuenta y modales
  app.css           Tailwind compilado (no editar a mano)
  js/data.js        catálogo de rutas
  js/core.js        estado, formato, portadas SVG, avisos
  js/views.js       inicio, catálogo, ficha, diario y perfil
  js/record.js      grabación (nativa o navegador), mapa Leaflet, recorrido
  js/native.js      puente con Android: cuenta, nube y sesiones GPS
  js/boot.js        navegación, ajustes y arranque
  vendor/           lucide (iconos) y leaflet (mapa)
  fonts/            Inter empaquetada
tools/
  build.cmd         compila el APK y lo copia a dist\
  input.css         estilos propios + Tailwind
  tailwindcss.exe   compilador de CSS
```

## Compilar

```
tools\build.cmd
```
(copia el APK a `dist\TrailGrip.apk`; usa el JDK/SDK/Gradle de
`C:\Users\datal\android-toolchain`)

Compilar CSS (desde la raíz del proyecto, o no detecta las clases):

```
tools\tailwindcss.exe -c tailwind.config.js -i tools\input.css -o app\src\main\assets\www\app.css --minify
```

## Firebase (proyecto `trailgrip-cfe90`)

- `app\google-services.json` ya está copiado (paquete `com.trailgrip.app`).
- En la consola debe estar activado:
  1. **Authentication** → proveedores *Correo/contraseña* y *Google*.
  2. **Firestore** en la región `southamerica-east1` con estas reglas:

```
rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    match /users/{userId} {
      allow read, write: if request.auth != null && request.auth.uid == userId;
    }
  }
}
```

- El acceso con Google en Android usa Credential Manager y necesita el
  `client_type: 3` (web) del `google-services.json` (ya incluido).
- Datos guardados por usuario: `hikesJson`, `favoritesJson`,
  `favoritesUpdatedAt`, `deletedHikesJson` y `profileJson`.

## Probar en el Redmi 13C

1. Instalar `dist\TrailGrip.apk` (permite orígenes desconocidos).
2. Al grabar: conceder *Ubicación* y la notificación del canal "Grabación".
3. **Batería en Xiaomi/Redmi**: Ajustes → Aplicaciones → TrailGrip → Batería →
   *Sin restricciones* (la app lo recuerda con un botón en Grabar). Sin esto,
   MIUI puede cortar el GPS con la pantalla apagada.
4. Google Sign-In requiere la huella SHA-1 ya registrada en Firebase
   (`8E:B0:B0:DE:42:C3:EC:C3:04:E4:40:E7:42:2E:88:62:40:E5:14:BB`).

## Mapas (gratis)

- Online: **OpenTopoMap** con Leaflet (sin clave, con atribución, requiere
  internet). Si no hay conexión, el recorrido se sigue grabando y se dibuja
  sobre el fondo topográfico.
- **Offline incluida**: 5 zonas en PMTiles de OpenStreetMap (Protomaps) dentro
  del APK (`assets/maps/`, ~24 MB en total, zoom 15): El Ávila y Caracas,
  Mérida (Mucubají, El Águila, La Culata), Henri Pittier y Choroní, Margarita
  (Cerro El Copey) y Roraima. El mapa se renderiza con **protomaps-leaflet 5.1**
  (opción `flavor: "grayscale"`; la API cambió de `theme` a `flavor` en la v5 y
  el esquema de los tiles usa `kind` a secas – la v4.1 no pinta las calles).
  Se sirve por rangos HTTP (206) desde `MainActivity` (`/zones/`), leyendo
  assets o el disco sin internet.
- El mapa en Grabar mide 288 px y tiene botón de **pantalla completa** (el
  mismo mapa Leaflet se mueve a un overlay fijo con distancia y tiempo en vivo;
  al volver se reubica en su sitio sin perder el recorrido) y botón de
  **centrar en mi ubicación**.
- La fuente del mapa se **reevalúa en cada punto y en cada reconstrucción
  nativa**. Antes, al empezar a grabar sin fix el mapa nacía online y nunca
  pasaba a offline (solo se veía la línea); corregido en b9. Se guarda la
  **última posición conocida** (`trailgrip_last_pos`) para abrir el mapa de tu
  zona desde el primer segundo. Si no hay zona ni conexión, la línea se dibuja
  sola y un aviso lo indica.
- **Explorador de ruta** (`explore.js`): en la ficha de las rutas propias o
  importadas con trazo, "Explorar en el mapa" abre el recorrido a pantalla
  completa (offline si hay zona, si no OpenTopoMap) con inicio/fin y un **vuelo
  animado**: play/pausa, reinicio y velocidad 1x/2x/4x. El trazo **se va
  dibujando** con el vuelo (el resto queda tenue) y los controles van en
  `z-[1400]`, por encima de los paneles de Leaflet (antes el mapa los tapaba y
  no se podía ni pulsar el botón 3D). Si arrastras o acercas el mapa el vuelo
  sigue avanzando pero la cámara deja de seguirte; el botón **Seguir** la
  vuelve a enganchar al trazo. Las rutas del catálogo aún no tienen
  trazo, así que no muestran el botón.
- El `destroyLiveMap` limpia la marca `_leaflet_id` del contenedor: si el
  `remove()` de Leaflet falla a media animación, el próximo mapa se crea igual
  (evita el bucle silencioso de "Map container is already initialized").
- Regenerar zonas: `powershell -File tools\make-zones.ps1` (usa
  `tools\pmtiles\pmtiles.exe`; los `.pmtiles` no entran al repo).
- La pantalla Grabar elige mapa automáticamente: si la ruta (o el punto actual)
  cae en una zona instalada usa el mapa offline; si no, OpenTopoMap. El aviso
  bajo el mapa muestra la zona activa.
- El modo "seguir" recentra solo cuando el punto se acerca al borde: recentrar
  en cada punto reinicia el render de los tiles.
- **Desfase trazo/imagen corregido (b15)**: la capa vectorial offline se dibuja
  en un canvas por tesela y puede quedar con una transformación vieja tras un
  zoom o paneo (el trazo correcto y la imagen desplazada hasta que repinta).
  Ahora se fuerza `rerenderTiles()` al terminar cada gesto (`moveend`, 60 ms
  tras el repintado + un segundo pase a los 650 ms) y también al abrir el mapa
  (250/800/2200 ms). Mismo tratamiento en el explorador de ruta.
- **Brújula (b15/b16)**: en las vistas 3D hay un botón circular cuya aguja
  rota con el rumbo del mapa. Un toque la convierte en **brújula interactiva**:
  el sensor del teléfono orienta el mapa (tu rumbo queda arriba y la aguja
  apunta al norte real), con suavizado del rumbo; otro toque la apaga y el
  mapa vuelve al norte. En el 3D en vivo fijar la brújula desactiva el giro con
  el rumbo de cada tramo; arrastrar el mapa la desactiva. El sensor se escucha
  con `deviceorientationabsolute` (respaldo `webkitCompassHeading`); si el
  WebView no reporta datos, avisa con un toast. En el vuelo de ruta se pausa el
  vuelo al activarla. En 2D no se muestra (Leaflet es siempre norte-arriba).
- Más zonas a futuro: descarga por `AndroidBridge.downloadMapZone` desde
  Firebase Hosting (`https://trailgrip-cfe90.web.app/maps/*.pmtiles`).

## Selector de base: Mapa / Satélite / Relieve (desde b14)

- Tres modos con botones fijos arriba-centro en el mapa en vivo, el explorador
  de ruta y la vista 3D. La elección se guarda en `trailgrip_basemap`
  (localStorage) y reaplica a cualquier mapa abierto.
- **Mapa**: topográfico offline (PMTiles) si hay zona, si no OpenTopoMap.
- **Satélite**: Esri World Imagery en línea (atribución Esri/Maxar). Aviso de
  que necesita conexión. En 3D la imagen se pega sobre el relieve.
- **Relieve**: teselas con tinte de altitud + sombreado (hillshade cocido) que
  genera `tools/make-tint.py` en `assets/relief` (~4 MB, offline). En 3D no se
  añade el hillshade de MapLibre (las teselas ya traen el sombreado) para
  evitar artefactos. Si no hay zona descargada, respalda con OpenTopoMap y
  avisa.
- Pendiente: satélite offline por zona (Sentinel-2, ~15–40 MB por zona).

- **Icono de ubicación estilo Google (b17)**: punto con aro blanco y cono de
  rumbo translúcido que rota con la dirección de los últimos puntos; en el
  vuelo del explorador es una flecha en la dirección de avance. Clases en el
  `<style>` de `index.html` (`pin-ubicacion`, `pin-cono`, `pin-punto`,
  `pin-flecha`).
- **Comportamiento de cámara estilo Google Maps (b17)**: el primer toque en el
  mapa (aunque sea sin arrastrar) pausa el seguimiento — antes solo pausaba al
  arrastrar y el mapa volvía a recentrar solo, lo que parecía un "reseteo". A
  los **8 s sin tocar nada** la cámara se reengancha sola al trazo/posición
  (2D y 3D, explorador y grabación). El botón "Seguir"/"Centrar" reengancha al
  instante. Pulsar Reproducir desde el principio solo ajusta el zoom si nadie
  interactuó antes; no se resetea la vista del usuario.
- **Trazo más visible (b17/b18)**: en el explorador 2D la ruta completa pasa de
  3 px al 45 % a 5 px al 80 % (el tramo volado sigue en lima con borde oscuro).
- **Política del catálogo (b19): trazos solo si son verificables.** Nada
  inventado: un trazo se publica únicamente si proviene de una grabación real
  o de la geometría de OpenStreetMap dentro del mapa offline (misma licencia
  ODbL que ya se atribuye). Rutas sin trazo verificado no muestran "Explorar
  en el mapa"; se llenan con grabaciones de la comunidad.
- **Sabas Nieves con trazo verificado (b19)**: extraído de OSM ("Sendero:
  Sabas Nieves") y con altitudes muestreadas del DEM offline (1.303 → 1.772 m,
  +664 m real; la ficha quedó corregida: 4,0 km, +784 m, 150 min). Ficha y
  trazo coinciden con el terreno: la vereda dibujada en satélite es la misma
  línea. La ficha lo avisa: "Trazo de referencia · OpenStreetMap. Verifica en
  el terreno y con los guardaparques".
- Herramientas: `tools/extract-trails.py` (extrae senderos OSM de los PMTiles
  a `tools/trails/*.geojson`, ignorados por git) y `tools/make-catalog-traces.py`
  (inyecta trazos verificados y corrige las fichas con los datos del terreno).
  En 3D lo mismo (b18): ruta completa en `#B7C9A6` a 4–6 px al 95 %; el tramo
  avanzado crece de 5,5 a 8 px con borde oscuro de 10–14 px al 85 %, según el
  zoom. Se aplica igual al trazo en vivo del 3D de grabación.

## Catálogo llenado por la comunidad (desde b21)

- Se retiraron las 7 rutas de ejemplo con datos de relleno (distancias,
  reseñas y POI sin verificar). El catálogo lo llenan los usuarios:
  **grabando rutas**, **importando GPX** o **canjeando códigos**.
- Queda una única semilla: **El Ávila · Sabas Nieves**, con trazo verificado
  (OSM + DEM) y ficha corregida; es la demo de la app. Sin reseñas
  inventadas: la tarjeta la marca "Verificada".
- Pantalla Rutas con catálogo vacío muestra onboarding con tres acciones:
  Grabar / Importar GPX / Canjear código. El selector de ruta de Grabar se
  oculta si no hay rutas. Inicio muestra estado vacío en "Rutas cerca".
- **Arreglo (b23)**: la ficha de ruta no abría en rutas sin rating (el catálogo
  de la comunidad ya no trae reseñas): `r.rating.toFixed(1)` lanzaba error y el
  modal moría antes de verse. Ahora usa el mismo respaldo de la tarjeta: badge
  **"Verificada"** cuando no hay rating.

## Vista 3D con relieve descargable (b22)

El 3D volvió (retirado en b20 por peso) con un enfoque más ligero y gratis:

- **Motor**: **MapLibre GL JS 4.7.1** vendorizado (`vendor/maplibre-gl.js`,
  ~800 KB junto con `vendor/pmtiles.js`; el APK pasa de 40,0 a 40,3 MB). Sin
  Mapbox ni claves: todo gratis con atribución visible.
- **Mapa 3D online (modo Mapa)**: se descarga el estilo **Liberty de
  OpenFreeMap** (datos de **OpenStreetMap**, vectorial, 43 KB, CORS abierto y
  cacheado en memoria) y se le inyecta el relieve, el sombreado (hillshade
  antes de las capas de carreteras) y un cielo con atmósfera (MapLibre 4 usa la
  propiedad raíz `sky`, no capas `sky`). Vuelo con `exaggeration` 1,45.
- **Relieve online**: teselas **Terrarium de AWS Terrain Tiles**
  (`s3.amazonaws.com/elevation-tiles-prod`, `encoding: "terrarium"`,
  maxzoom 14, CORS abierto). Satélite: **Esri World Imagery** pegado sobre el
  relieve.
- **"Descargar relieve 3D sin datos"**: botón en la vista 3D del explorador y
  fila "Relieve 3D" en cada zona de **Mapas offline**. Descarga las mismas
  teselas que generaba `tools/make-dem.py` (bbox de la zona + zooms 10–11,
  z12 en El Ávila, con un tesela de margen) a `filesDir/relieve/<zona>/` con
  `manifest.json` ({id, tiles, bytes, encoding, downloadedAt}). El
  **WebViewAssetLoader** sirve el DEM en
  `https://appassets.androidplatform.net/relieve/<zona>/<z>/<x>/<y>.png`
  (handler `InternalStoragePathHandler` en `MainActivity.kt`). Tamaños:
  Ávila 4,3 · Mérida 6,5 · Pittier 3,0 · Margarita 1,7 · Roraima 2,7 MB.
- **El APK NO empaqueta DEM, tintes ni glifos** (no existen `assets/dem`,
  `assets/tint` ni `assets/glyphs`; se eliminaron). Las etiquetas del 3D usan
  los glifos online de OpenFreeMap (`Noto Sans`), así que sin conexión el 3D
  muestra el mapa sin nombres.
- **Sin conexión**: dentro de una zona descargada, el 3D usa la base
  vectorial PMTiles offline (tierra/agua/senderos/calles/límites, sin tinte) +
  el relieve ya descargado. Si la ruta está fuera de las zonas y no hay red, el
  estilo no se puede construir: aviso con toast y vuelve al mapa 2D offline.
- **3D en vivo durante la grabación**: el botón 3D de la pantalla completa
  monta MapLibre con el mismo estilo (`record3d.js`, ahora async con tokens de
  generación para ignorar montajes viejos) y va dibujando el trazo conforme
  llega el GPS; cambia de base y reacciona a la descarga/liberación del relieve
  reconstruyéndose sin perder la grabación.
- Puentes nuevos en `MainActivity.kt`: `demBaseUrl()`, `listDemZones()`,
  `downloadDem(id, tilesJson)` (descarga en un hilo con validación de ruta,
  progreso vía `window.onDemProgress` y fin vía `window.onDemReady`),
  `deleteDem(id)`. `ServidorZonas.kt` no cambió.

## Vista 3D: retirada (b20) — histórico

- Se quitó el 3D completo en b20 (MapLibre, DEM Terrarium, tintes, glifos,
  ~23 MB del APK) por peso de descarga, batería y estabilidad en gama media.
- **Reintroducido en b22** con el enfoque descrito arriba: MapLibre vendorizado
  (~800 KB), relieve online gratis (AWS) y descarga de relieve por zona en
  lugar de DEM empaquetado. La vista **Relieve 2D** (teselas sombreadas,
  `assets/relief`) y el **vuelo por la ruta** siguen intactos.

## Vista 3D experimental (hasta b19 — conservado como referencia en git)

- Botón **3D** en el explorador de ruta (solo rutas con trazo). Abre
  **MapLibre GL 4.7.1** (`vendor/maplibre-gl.js` + `vendor/pmtiles.js`) con el
  PMTiles de la zona, **relieve real** (`raster-dem` Terrarium), **tintes de
  altitud** y vuelo con cámara inclinada (pitch 55–62°, giro suave).
- **Relieve offline**: `tools/make-dem.py` descarga tiles Terrarium z10–11
  (z12 solo El Ávila) a `app/src/main/assets/dem/<zona>/...` (~18 MB) y los sirve
  el `WebViewAssetLoader` en `/assets/dem/...`. No necesita internet.
- **Tintes hipsométricos**: `tools/make-tint.py` convierte esos mismos tiles en
  JPEG coloreados por altitud (`assets/tint`, solo 1 MB: verde abajo, ocre y
  piedra arriba) que se pintan como capa raster bajo el relieve. Así la montaña
  se lee de un vistazo, no solo por sombras.
- Limitaciones: sin edificios 3D, y fuera de las 5 zonas el fondo es online sin
  terreno. El motor 3D añade ~850 KB al APK.
- **Nombres de calles y lugares (b16)**: capas `symbol` sobre el PMTiles de la
  zona en los tres modos (Mapa, Satélite, Relieve). Los glifos (Noto Sans,
  rangos 0–255 y 256–511, ~204 KB) van empaquetados en `assets/glyphs`, así que
  las etiquetas funcionan sin conexión: calles desde z14 y ciudades/pueblos
  desde z10. En 2D las etiquetas las dibuja protomaps-leaflet con las fuentes
  del sistema (sin descargas).
- **3D en vivo (desde b13)**: el mapa a pantalla completa de la grabación tiene
  un botón **3D** (también en el minimapa de la pantalla Grabar) que monta
  MapLibre con el relieve de la zona y va dibujando el trazo conforme llega el
  GPS; la cámara sigue al excursionista (zoom 14,2, pitch 60, rumbo según el
  último tramo). Arrastrar o hacer pellizco pausa el seguimiento (el trazo
  sigue creciendo); el botón "Centrar en mi ubicación" lo retoma. El botón pasa
  a **2D** para volver a Leaflet sin perder la grabación. Un gesto real del
  usuario pausa la cámara; los cambios programáticos no (se filtran por
  `originalEvent`).

## Compartir rutas (V3)

- **Código de ruta**: cada ruta tiene un código (`TRL-XXX`...). En Compartir,
  las rutas propias se pueden **subir a la nube** (`rutas/{codigo}` en Firestore,
  requiere sesión); quien recibe el código lo canjea en "Canjear código" de la
  pantalla Rutas y la ruta llega completa a su catálogo. Los códigos de las
  rutas del catálogo simplemente abren la ruta de ejemplo correspondiente.
- **GPX**: las rutas propias guardan su trazo GPS (recortado a 250 puntos al
  crearse) y se pueden **exportar como GPX 1.1** (compartido por el selector de
  Android vía FileProvider) e **importar** (botón "Importar GPX" → selector de
  archivos; calcula distancia, desnivel y perfil del trazo). Las rutas del
  catálogo de ejemplo no tienen trazo GPS todavía, así que no exportan GPX.
- Reglas de Firestore para `rutas/{codigo}`: en `firestore.rules` de este repo
  (deben pegarse también en la consola de Firebase).

## Pendientes

1. Instalar y probar el APK en el Redmi 13C (grabación real con pantalla
   apagada, Google Sign-In y sincronización). ✅ Firebase listo: Auth
   (correo y Google) activado y Firestore creado en `southamerica-east1`.
2. ✅ Repo en GitHub: https://github.com/mitelefonohoward38-ops/trailgrip-android
3. Fotos de rutas reales (las portadas actuales son SVG generadas; Storage
   exige plan Blaze, se valorará Cloudinary).
4. Descarga de más zonas (Firebase Hosting + `downloadMapZone`).
5. ✅ GPX: exportar e importar (V3, b7).
6. ✅ Compartir rutas por código en la nube (V3, b7).
7. Probar la puerta de acceso b8: entrar, cerrar la app, abrirla sin conexión,
   cerrar sesión y comprobar que vuelve a pedir cuenta.
8. Navegación por trazo (avisar desvío) y exportar el vuelo de la ruta como
   video. La vista 3D volvió en b22 con relieve descargable.



