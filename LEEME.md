# TrailGrip

App de senderismo para Android (WebView + GPS) enfocada en lo que otras apps
cobran: rutas ilimitadas, grabaciÃ³n GPS sin conexiÃ³n, diario y estadÃ­sticas.
VersiÃ³n en desarrollo: **0.1-dev b1** (APK instalable).

Repositorio: https://github.com/mitelefonohoward38-ops/trailgrip-android (privado)

## Estado actual

- **APK compilado**: `dist\TrailGrip.apk` (WebView + Firebase + GPS nativo).
- **Web probada en navegador** con un puente falso (`mock-android.js`): grabar,
  pausar, reanudar, finalizar, guardar en el diario, cambiar unidades, favoritas,
  bÃºsqueda sin acentos, iniciar sesiÃ³n y sincronizar. Sin errores de consola.
- Pantallas: Inicio, Rutas, Ficha, Grabar, Diario y Perfil.
- **Rutas propias**: al terminar una salida puedes guardarla como ruta; queda
  en el catÃ¡logo con la etiqueta "Tuya", el perfil real de la grabaciÃ³n, y puede
  iniciarse, favoritarse, borrarse y sincronizarse (`routesJson` en Firestore,
  con lista de borrados).
- **GrabaciÃ³n nativa**: servicio en primer plano (`TrackService`) con
  FusedLocationProvider, notificaciÃ³n con Pausar/Reanudar/Finalizar y wake lock;
  sigue grabando con la pantalla apagada o con la app cerrada.
- **SesiÃ³n persistente**: `TrackSession` guarda el recorrido en disco cada pocos
  segundos; si Android cierra la app, la salida se restaura al volver.
- **Cuenta obligatoria (b8)**: la app pide iniciar sesiÃ³n o crear cuenta la
  primera vez (`#auth-gate`). La sesiÃ³n de Firebase queda guardada: despuÃ©s la
  app abre sin conexiÃ³n y no vuelve a pedirla. Los datos locales se asocian a la
  cuenta (`trailgrip_owner_uid`); si entra otra persona en el mismo telÃ©fono, no
  se mezclan sus salidas (se limpia lo local y se baja lo de su cuenta). La
  primera cuenta que entra adopta los datos que ya existieran en el telÃ©fono.
  LoginActivity ya no ofrece "continuar sin cuenta".
- Datos locales en `localStorage`; Firestore (`users/{uid}`) como respaldo con
  fusiÃ³n por id y lista de borrados.
- CatÃ¡logo de 8 rutas de Venezuela (El Ãvila, MucubajÃ­, El Ãguila, El Copey,
  Henri Pittier, Chuao, Roraima y La Culata), centrado en Caracas.

## Estructura

```
app/src/main/java/com/trailgrip/app/
  MainActivity.kt   WebView, puente JS, nube, cuenta, permisos
  LoginActivity.kt  entrar/registro con correo y Google (obligatorio desde b8)
  TrackService.kt   servicio GPS en primer plano con notificaciÃ³n
  TrackSession.kt   estado de la salida (puntos, distancia, desnivel) en disco
app/src/main/assets/www/
  index.html        marcado de pantallas, cuenta y modales
  app.css           Tailwind compilado (no editar a mano)
  js/data.js        catÃ¡logo de rutas
  js/core.js        estado, formato, portadas SVG, avisos
  js/views.js       inicio, catÃ¡logo, ficha, diario y perfil
  js/record.js      grabaciÃ³n (nativa o navegador), mapa Leaflet, recorrido
  js/native.js      puente con Android: cuenta, nube y sesiones GPS
  js/boot.js        navegaciÃ³n, ajustes y arranque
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

Compilar CSS (desde la raÃ­z del proyecto, o no detecta las clases):

```
tools\tailwindcss.exe -c tailwind.config.js -i tools\input.css -o app\src\main\assets\www\app.css --minify
```

## Firebase (proyecto `trailgrip-cfe90`)

- `app\google-services.json` ya estÃ¡ copiado (paquete `com.trailgrip.app`).
- En la consola debe estar activado:
  1. **Authentication** â†’ proveedores *Correo/contraseÃ±a* y *Google*.
  2. **Firestore** en la regiÃ³n `southamerica-east1` con estas reglas:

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

1. Instalar `dist\TrailGrip.apk` (permite orÃ­genes desconocidos).
2. Al grabar: conceder *UbicaciÃ³n* y la notificaciÃ³n del canal "GrabaciÃ³n".
3. **BaterÃ­a en Xiaomi/Redmi**: Ajustes â†’ Aplicaciones â†’ TrailGrip â†’ BaterÃ­a â†’
   *Sin restricciones* (la app lo recuerda con un botÃ³n en Grabar). Sin esto,
   MIUI puede cortar el GPS con la pantalla apagada.
4. Google Sign-In requiere la huella SHA-1 ya registrada en Firebase
   (`8E:B0:B0:DE:42:C3:EC:C3:04:E4:40:E7:42:2E:88:62:40:E5:14:BB`).

## Mapas (gratis)

- Online: **OpenTopoMap** con Leaflet (sin clave, con atribuciÃ³n, requiere
  internet). Si no hay conexiÃ³n, el recorrido se sigue grabando y se dibuja
  sobre el fondo topogrÃ¡fico.
- **Offline incluida**: 5 zonas en PMTiles de OpenStreetMap (Protomaps) dentro
  del APK (`assets/maps/`, ~24 MB en total, zoom 15): El Ãvila y Caracas,
  MÃ©rida (MucubajÃ­, El Ãguila, La Culata), Henri Pittier y ChoronÃ­, Margarita
  (Cerro El Copey) y Roraima. El mapa se renderiza con **protomaps-leaflet 5.1**
  (opciÃ³n `flavor: "grayscale"`; la API cambiÃ³ de `theme` a `flavor` en la v5 y
  el esquema de los tiles usa `kind` a secas â€” la v4.1 no pinta las calles).
  Se sirve por rangos HTTP (206) desde `MainActivity` (`/zones/`), leyendo
  assets o el disco sin internet.
- El mapa en Grabar mide 288 px y tiene botÃ³n de **pantalla completa** (el
  mismo mapa Leaflet se mueve a un overlay fijo con distancia y tiempo en vivo;
  al volver se reubica en su sitio sin perder el recorrido) y botÃ³n de
  **centrar en mi ubicaciÃ³n**.
- La fuente del mapa se **reevalÃºa en cada punto y en cada reconstrucciÃ³n
  nativa**. Antes, al empezar a grabar sin fix el mapa nacÃ­a online y nunca
  pasaba a offline (solo se veÃ­a la lÃ­nea); corregido en b9. Se guarda la
  **Ãºltima posiciÃ³n conocida** (`trailgrip_last_pos`) para abrir el mapa de tu
  zona desde el primer segundo. Si no hay zona ni conexiÃ³n, la lÃ­nea se dibuja
  sola y un aviso lo indica.
- **Explorador de ruta** (`explore.js`): en la ficha de las rutas propias o
  importadas con trazo, "Explorar en el mapa" abre el recorrido a pantalla
  completa (offline si hay zona, si no OpenTopoMap) con inicio/fin y un **vuelo
  animado**: play/pausa, reinicio y velocidad 1x/2x/4x. Las rutas del catÃ¡logo
  aÃºn no tienen trazo, asÃ­ que no muestran el botÃ³n.
- El `destroyLiveMap` limpia la marca `_leaflet_id` del contenedor: si el
  `remove()` de Leaflet falla a media animaciÃ³n, el prÃ³ximo mapa se crea igual
  (evita el bucle silencioso de "Map container is already initialized").
- Regenerar zonas: `powershell -File tools\make-zones.ps1` (usa
  `tools\pmtiles\pmtiles.exe`; los `.pmtiles` no entran al repo).
- La pantalla Grabar elige mapa automÃ¡ticamente: si la ruta (o el punto actual)
  cae en una zona instalada usa el mapa offline; si no, OpenTopoMap. El aviso
  bajo el mapa muestra la zona activa.
- El modo "seguir" recentra solo cuando el punto se acerca al borde: recentrar
  en cada punto reinicia el render de los tiles.
- MÃ¡s zonas a futuro: descarga por `AndroidBridge.downloadMapZone` desde
  Firebase Hosting (`https://trailgrip-cfe90.web.app/maps/*.pmtiles`).

## Vista 3D experimental (desde b10)

- BotÃ³n **3D** en el explorador de ruta (solo rutas con trazo). Abre
  **MapLibre GL 4.7.1** (`vendor/maplibre-gl.js` + `vendor/pmtiles.js`) con el
  PMTiles de la zona, **relieve real** (`raster-dem` Terrarium), **tintes de
  altitud** y vuelo con cÃ¡mara inclinada (pitch 55â€“62Â°, giro suave).
- **Relieve offline**: `tools/make-dem.py` descarga tiles Terrarium z10â€“11
  (z12 solo El Ãvila) a `app/src/main/assets/dem/<zona>/...` (~18 MB) y los sirve
  el `WebViewAssetLoader` en `/assets/dem/...`. No necesita internet.
- **Tintes hipsomÃ©tricos**: `tools/make-tint.py` convierte esos mismos tiles en
  JPEG coloreados por altitud (`assets/tint`, solo 1 MB: verde abajo, ocre y
  piedra arriba) que se pintan como capa raster bajo el relieve. AsÃ­ la montaÃ±a
  se lee de un vistazo, no solo por sombras.
- Limitaciones: sin etiquetas de nombres (no hay glifos offline), sin edificios
  3D, y fuera de las 5 zonas el fondo es online sin terreno. El motor 3D aÃ±ade
  ~850 KB al APK (b11: ~54 MB).

## Compartir rutas (V3)

- **CÃ³digo de ruta**: cada ruta tiene un cÃ³digo (`TRL-XXX`...). En Compartir,
  las rutas propias se pueden **subir a la nube** (`rutas/{codigo}` en Firestore,
  requiere sesiÃ³n); quien recibe el cÃ³digo lo canjea en "Canjear cÃ³digo" de la
  pantalla Rutas y la ruta llega completa a su catÃ¡logo. Los cÃ³digos de las
  rutas del catÃ¡logo simplemente abren la ruta de ejemplo correspondiente.
- **GPX**: las rutas propias guardan su trazo GPS (recortado a 250 puntos al
  crearse) y se pueden **exportar como GPX 1.1** (compartido por el selector de
  Android vÃ­a FileProvider) e **importar** (botÃ³n "Importar GPX" â†’ selector de
  archivos; calcula distancia, desnivel y perfil del trazo). Las rutas del
  catÃ¡logo de ejemplo no tienen trazo GPS todavÃ­a, asÃ­ que no exportan GPX.
- Reglas de Firestore para `rutas/{codigo}`: en `firestore.rules` de este repo
  (deben pegarse tambiÃ©n en la consola de Firebase).

## Pendientes

1. Instalar y probar el APK en el Redmi 13C (grabaciÃ³n real con pantalla
   apagada, Google Sign-In y sincronizaciÃ³n). âœ” Firebase listo: Auth
   (correo y Google) activado y Firestore creado en `southamerica-east1`.
2. âœ” Repo en GitHub: https://github.com/mitelefonohoward38-ops/trailgrip-android
3. Fotos de rutas reales (las portadas actuales son SVG generadas; Storage
   exige plan Blaze, se valorarÃ¡ Cloudinary).
4. Descarga de mÃ¡s zonas (Firebase Hosting + `downloadMapZone`).
5. âœ” GPX: exportar e importar (V3, b7).
6. âœ” Compartir rutas por cÃ³digo en la nube (V3, b7).
7. Probar la puerta de acceso b8: entrar, cerrar la app, abrirla sin conexiÃ³n,
   cerrar sesiÃ³n y comprobar que vuelve a pedir cuenta.
8. NavegaciÃ³n por trazo (avisar desvÃ­o) y exportar el vuelo de la ruta como
   video. La vista 3D ya estÃ¡ en b10 como experimental.

