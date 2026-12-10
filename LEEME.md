# TrailGrip

App de senderismo para Android (WebView + GPS) enfocada en lo que otras apps
cobran: rutas ilimitadas, grabación GPS sin conexión, diario y estadísticas.
Versión en desarrollo: **0.1-dev b1** (APK instalable).

## Estado actual

- **APK compilado**: `dist\TrailGrip.apk` (WebView + Firebase + GPS nativo).
- **Web probada en navegador** con un puente falso (`mock-android.js`): grabar,
  pausar, reanudar, finalizar, guardar en el diario, cambiar unidades, favoritas,
  búsqueda sin acentos, iniciar sesión y sincronizar. Sin errores de consola.
- Pantallas: Inicio, Rutas, Ficha, Grabar, Diario y Perfil.
- **Grabación nativa**: servicio en primer plano (`TrackService`) con
  FusedLocationProvider, notificación con Pausar/Reanudar/Finalizar y wake lock;
  sigue grabando con la pantalla apagada o con la app cerrada.
- **Sesión persistente**: `TrackSession` guarda el recorrido en disco cada pocos
  segundos; si Android cierra la app, la salida se restaura al volver.
- **Cuentas opcionales**: la app se usa sin cuenta. Desde Perfil se inicia
  sesión (correo o Google) para respaldar y sincronizar (`native.js` + Firestore).
- Datos locales en `localStorage`; Firestore (`users/{uid}`) como respaldo con
  fusión por id y lista de borrados.
- Catálogo de 8 rutas de Venezuela (El Ávila, Mucubají, El Águila, El Copey,
  Henri Pittier, Chuao, Roraima y La Culata), centrado en Caracas.

## Estructura

```
app/src/main/java/com/trailgrip/app/
  MainActivity.kt   WebView, puente JS, nube, cuenta, permisos
  LoginActivity.kt  entrar/registro con correo, Google y "continuar sin cuenta"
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

- Ahora: **OpenTopoMap** con Leaflet (sin clave, con atribución, requiere
  internet). Si no hay conexión, el recorrido se sigue grabando y se dibuja
  sobre el fondo topográfico.
- Siguiente opción: **MapLibre GL + OpenFreeMap** (vectorial, gratis, sin cuotas).
- Función estrella: **mapas offline por zona** con PMTiles/Protomaps
  (descarga gratuita y legal de datos OSM).

## Pendientes

1. Instalar y probar el APK en el Redmi 13C (grabación real con pantalla
   apagada, Google Sign-In y sincronización). ✔ Firebase listo: Auth
   (correo y Google) activado y Firestore creado en `southamerica-east1`.
2. Fotos de rutas reales (las portadas actuales son SVG generadas; Storage
   exige plan Blaze, se valorará Cloudinary).
3. Mapas offline por zonas.
4. Exportar/importar GPX.
5. Compartir rutas entre cuentas (el respaldo del diario ya está).
