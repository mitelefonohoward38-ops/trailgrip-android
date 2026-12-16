package com.trailgrip.app

import android.Manifest
import android.annotation.SuppressLint
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import android.text.InputType
import android.util.Log
import android.view.View
import android.view.WindowManager
import android.webkit.GeolocationPermissions
import android.webkit.JavascriptInterface
import android.webkit.JsResult
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebStorage
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.Toast
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AlertDialog
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat
import androidx.core.content.FileProvider
import androidx.credentials.CredentialManager
import androidx.credentials.CustomCredential
import androidx.credentials.GetCredentialRequest
import androidx.credentials.exceptions.GetCredentialCancellationException
import androidx.credentials.exceptions.GetCredentialException
import androidx.credentials.exceptions.NoCredentialException
import androidx.lifecycle.lifecycleScope
import androidx.webkit.WebViewAssetLoader
import com.google.android.libraries.identity.googleid.GetGoogleIdOption
import com.google.android.libraries.identity.googleid.GoogleIdTokenCredential
import com.google.android.material.dialog.MaterialAlertDialogBuilder
import com.google.firebase.auth.EmailAuthProvider
import com.google.firebase.auth.FirebaseAuth
import com.google.firebase.auth.FirebaseAuthException
import com.google.firebase.auth.FirebaseUser
import com.google.firebase.auth.GoogleAuthProvider
import com.google.firebase.auth.UserProfileChangeRequest
import com.google.firebase.firestore.FieldValue
import com.google.firebase.firestore.FirebaseFirestore
import com.google.firebase.firestore.SetOptions
import com.trailgrip.app.databinding.ActivityMainBinding
import kotlinx.coroutines.launch
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.FileOutputStream
import java.net.HttpURLConnection
import java.net.URL
import java.util.Locale

class MainActivity : AppCompatActivity() {

    companion object {
        private const val TAG = "TrailGrip"
        private const val URL_APP = "https://appassets.androidplatform.net/assets/www/index.html"
        private const val NOMBRE_PUENTE = "AndroidBridge"
    }

    private lateinit var binding: ActivityMainBinding
    private lateinit var auth: FirebaseAuth
    private lateinit var db: FirebaseFirestore

    private var yendoALogin = false
    private var esperandoPermisoUbicacion = false

    private val permisoNotificaciones = registerForActivityResult(
        ActivityResultContracts.RequestPermission()
    ) {
        // Si lo niega, la grabación sigue funcionando sin aviso visible.
    }

    private val lanzarGpx = registerForActivityResult(
        ActivityResultContracts.OpenDocument()
    ) { uri ->
        if (uri == null) return@registerForActivityResult
        try {
            val texto = contentResolver.openInputStream(uri)
                ?.bufferedReader()?.use { it.readText() } ?: ""
            val nombre = nombreArchivoDe(uri)
            val respuesta = JSONObject()
                .put("nombre", nombre)
                .put("contenido", texto)
            llamarJs("window.onGpxImportado", respuesta.toString())
        } catch (e: Exception) {
            Log.w(TAG, "No se pudo leer el GPX", e)
            runOnUiThread {
                Toast.makeText(this, "No se pudo leer el archivo.", Toast.LENGTH_SHORT).show()
            }
        }
    }

    private fun nombreArchivoDe(uri: Uri): String {
        return try {
            contentResolver.query(
                uri,
                arrayOf(android.provider.OpenableColumns.DISPLAY_NAME),
                null,
                null,
                null
            )?.use { cursor ->
                if (cursor.moveToFirst()) cursor.getString(0) else null
            } ?: "ruta-importada.gpx"
        } catch (e: Exception) {
            "ruta-importada.gpx"
        }
    }

    private val permisoUbicacion = registerForActivityResult(
        ActivityResultContracts.RequestMultiplePermissions()
    ) { resultado ->
        val concedido =
            resultado[Manifest.permission.ACCESS_FINE_LOCATION] == true ||
                resultado[Manifest.permission.ACCESS_COARSE_LOCATION] == true
        esperandoPermisoUbicacion = false
        if (concedido) {
            Handler(Looper.getMainLooper()).postDelayed({ pedirPermisoNotificaciones() }, 400)
        }
        llamarJs("window.onLocationPermission", if (concedido) "true" else "false")
    }

    private val assetLoader by lazy {
        WebViewAssetLoader.Builder()
            .addPathHandler("/assets/", WebViewAssetLoader.AssetsPathHandler(this))
            .addPathHandler(
                "/relieve/",
                WebViewAssetLoader.InternalStoragePathHandler(this, File(filesDir, "relieve"))
            )
            .build()
    }

    private val authListener = FirebaseAuth.AuthStateListener {
        inyectarUsuario()
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        auth = FirebaseAuth.getInstance()
        db = FirebaseFirestore.getInstance()

        binding = ActivityMainBinding.inflate(layoutInflater)
        setContentView(binding.root)

        TrackSession.restore(this)

        // Si se entra con otra cuenta, no se reutilizan los datos locales de la anterior.
        val prefs = getSharedPreferences("trailgrip", MODE_PRIVATE)
        val uidAnterior = prefs.getString("uid", null)
        val uidActual = auth.currentUser?.uid
        if (uidAnterior != null && uidActual != null && uidAnterior != uidActual) {
            WebStorage.getInstance().deleteAllData()
        }
        prefs.edit().putString("uid", uidActual ?: "").apply()

        configurarWebView()
        configurarBotonAtras()

        // Tras una actualización, el WebView puede conservar el HTML anterior en caché.
        val versionInstalada = prefs.getInt("versionCode", 0)
        if (versionInstalada != BuildConfig.VERSION_CODE) {
            binding.webview.clearCache(true)
            prefs.edit().putInt("versionCode", BuildConfig.VERSION_CODE).apply()
        }

        TrackSession.listener = { estado ->
            llamarJs("window.onTrackUpdate", estado)
        }

        // Mini servidor de mapas offline: debe estar listo antes de que la web
        // pida el primer rango del archivo PMTiles.
        ServidorZonas.iniciar(this)

        binding.webview.loadUrl("$URL_APP?v=${BuildConfig.VERSION_CODE}")
    }

    override fun onStart() {
        super.onStart()
        auth.addAuthStateListener(authListener)
    }

    override fun onStop() {
        auth.removeAuthStateListener(authListener)
        super.onStop()
    }

    override fun onResume() {
        super.onResume()
        if (::binding.isInitialized) {
            binding.webview.onResume()
            inyectarUsuario()
            enviarEstadoGrabacion()
        }
    }

    override fun onPause() {
        if (::binding.isInitialized) binding.webview.onPause()
        super.onPause()
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        if (intent.getBooleanExtra("desde_grabacion", false)) {
            binding.webview.evaluateJavascript(
                "(typeof window.onNotificationOpen === 'function') ? window.onNotificationOpen() : false",
                null
            )
        }
    }

    override fun onDestroy() {
        TrackSession.listener = null
        if (::binding.isInitialized) {
            binding.webview.removeJavascriptInterface(NOMBRE_PUENTE)
            binding.webview.destroy()
        }
        super.onDestroy()
    }

    @SuppressLint("SetJavaScriptEnabled")
    private fun configurarWebView() {
        WebView.setWebContentsDebuggingEnabled(BuildConfig.DEBUG)

        val web = binding.webview
        web.setBackgroundColor(ContextCompat.getColor(this, R.color.fondo))

        val ajustes = web.settings
        ajustes.javaScriptEnabled = true
        ajustes.domStorageEnabled = true
        ajustes.databaseEnabled = true
        ajustes.setGeolocationEnabled(true)
        ajustes.allowFileAccess = false
        ajustes.allowContentAccess = false
        ajustes.setSupportZoom(false)
        ajustes.builtInZoomControls = false
        ajustes.displayZoomControls = false
        ajustes.mediaPlaybackRequiresUserGesture = false
        ajustes.mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
        ajustes.cacheMode = WebSettings.LOAD_DEFAULT
        ajustes.userAgentString = ajustes.userAgentString + " TrailGrip/0.1"

        web.addJavascriptInterface(Bridge(), NOMBRE_PUENTE)

        web.webChromeClient = object : WebChromeClient() {
            override fun onJsAlert(
                view: WebView?,
                url: String?,
                message: String?,
                result: JsResult?
            ): Boolean {
                if (result == null) return false
                MaterialAlertDialogBuilder(this@MainActivity)
                    .setMessage(message)
                    .setCancelable(false)
                    .setPositiveButton(R.string.aceptar) { _, _ -> result.confirm() }
                    .setOnCancelListener { result.cancel() }
                    .show()
                return true
            }

            override fun onJsConfirm(
                view: WebView?,
                url: String?,
                message: String?,
                result: JsResult?
            ): Boolean {
                if (result == null) return false
                MaterialAlertDialogBuilder(this@MainActivity)
                    .setMessage(message)
                    .setCancelable(false)
                    .setPositiveButton(R.string.aceptar) { _, _ -> result.confirm() }
                    .setNegativeButton(R.string.cancelar) { _, _ -> result.cancel() }
                    .setOnCancelListener { result.cancel() }
                    .show()
                return true
            }

            override fun onGeolocationPermissionsShowPrompt(
                origin: String?,
                callback: GeolocationPermissions.Callback?
            ) {
                // La app graba con el GPS nativo; esto cubre el modo navegador.
                if (callback == null) return
                val concedido = tienePermisoUbicacion()
                callback.invoke(origin, concedido, false)
                if (!concedido && !esperandoPermisoUbicacion) {
                    pedirPermisoUbicacion()
                }
            }

            override fun onProgressChanged(view: WebView?, newProgress: Int) {
                if (newProgress >= 80) {
                    binding.cargando.visibility = View.GONE
                }
            }
        }

        web.webViewClient = object : WebViewClient() {
            override fun shouldInterceptRequest(
                view: WebView,
                request: WebResourceRequest
            ): WebResourceResponse? {
                return assetLoader.shouldInterceptRequest(request.url)
            }

            override fun shouldOverrideUrlLoading(
                view: WebView,
                request: WebResourceRequest
            ): Boolean {
                val url = request.url
                if (url.host == "appassets.androidplatform.net") return false
                return try {
                    startActivity(Intent(Intent.ACTION_VIEW, url))
                    true
                } catch (e: Exception) {
                    true
                }
            }

            override fun onPageFinished(view: WebView, url: String) {
                binding.cargando.visibility = View.GONE
                inyectarUsuario()
                enviarEstadoGrabacion()
            }

            override fun onReceivedError(
                view: WebView,
                request: WebResourceRequest,
                error: WebResourceError
            ) {
                if (request.isForMainFrame) {
                    binding.cargando.visibility = View.GONE
                    Toast.makeText(
                        this@MainActivity,
                        "No se pudo cargar la app. Reinicia TrailGrip.",
                        Toast.LENGTH_LONG
                    ).show()
                }
            }
        }
    }

    private fun configurarBotonAtras() {
        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                binding.webview.evaluateJavascript(
                    "(typeof window.handleAndroidBack === 'function') ? window.handleAndroidBack() : false"
                ) { resultado ->
                    if (resultado != "true") {
                        finish()
                    }
                }
            }
        })
    }

    private fun inyectarUsuario() {
        val usuario = auth.currentUser
        val json = if (usuario == null) {
            "{}"
        } else {
            JSONObject().apply {
                put("uid", usuario.uid)
                put("email", usuario.email ?: "")
                put("name", usuario.displayName ?: "")
                put("emailVerified", usuario.isEmailVerified)
                put("provider", proveedorPrincipal(usuario))
                put("appVersion", BuildConfig.VERSION_NAME)
            }.toString()
        }
        llamarJs("window.setUser", json)
    }

    private fun enviarEstadoGrabacion() {
        if (!::binding.isInitialized) return
        runOnUiThread {
            if (!isFinishing && !isDestroyed) {
                binding.webview.evaluateJavascript(
                    "window.onTrackState && window.onTrackState(${JSONObject.quote(TrackSession.stateJson())})",
                    null
                )
            }
        }
    }

    private fun proveedorPrincipal(usuario: FirebaseUser): String {
        val tieneGoogle = usuario.providerData.any { it.providerId == GoogleAuthProvider.PROVIDER_ID }
        return if (tieneGoogle) "google" else "password"
    }

    private fun irAlLogin() {
        if (yendoALogin) return
        yendoALogin = true
        startActivity(Intent(this, LoginActivity::class.java))
        yendoALogin = false
    }

    private fun llamarJs(funcion: String, json: String) {
        if (!::binding.isInitialized) return
        val js = "$funcion(${JSONObject.quote(json)})"
        runOnUiThread {
            if (!isFinishing && !isDestroyed) {
                binding.webview.evaluateJavascript(js, null)
            }
        }
    }

    // ================= MAPAS OFFLINE =================

    private fun directorioZonas(): File = File(filesDir, "maps")

    /* Relieve 3D (DEM Terrarium) descargado por zona. Se sirve al WebView en
       https://appassets.androidplatform.net/relieve/<zona>/<z>/<x>/<y>.png */
    private fun directorioRelieve(): File = File(filesDir, "relieve")

    // ================= NUBE =================
    private fun cargarNube() {
        val uid = auth.currentUser?.uid ?: return
        db.collection("users").document(uid).get()
            .addOnSuccessListener { documento ->
                val respuesta = JSONObject()
                respuesta.put("ok", true)
                respuesta.put("exists", documento.exists())
                respuesta.put("hikes", parseArray(documento.getString("hikesJson")))
                respuesta.put("favorites", parseArray(documento.getString("favoritesJson")))
                respuesta.put("favoritesUpdatedAt", documento.getLong("favoritesUpdatedAt") ?: 0L)
                respuesta.put("deletedHikes", parseArray(documento.getString("deletedHikesJson")))
                respuesta.put("routes", parseArray(documento.getString("routesJson")))
                respuesta.put("deletedRoutes", parseArray(documento.getString("deletedRoutesJson")))
                respuesta.put("profile", parseObject(documento.getString("profileJson")))
                llamarJs("window.onCloudData", respuesta.toString())
            }
            .addOnFailureListener { error ->
                Log.w(TAG, "No se pudo leer la nube", error)
                val respuesta = JSONObject()
                    .put("ok", false)
                    .put("error", error.message ?: "error")
                llamarJs("window.onCloudData", respuesta.toString())
            }
    }

    private fun guardarNube(json: String) {
        val usuario = auth.currentUser ?: return
        try {
            val datos = JSONObject(json)
            val documento = hashMapOf<String, Any>(
                "hikesJson" to (datos.optJSONArray("hikes")?.toString() ?: "[]"),
                "favoritesJson" to (datos.optJSONArray("favorites")?.toString() ?: "[]"),
                "favoritesUpdatedAt" to datos.optLong("favoritesUpdatedAt", 0L),
                "deletedHikesJson" to (datos.optJSONArray("deletedHikes")?.toString() ?: "[]"),
                "routesJson" to (datos.optJSONArray("routes")?.toString() ?: "[]"),
                "deletedRoutesJson" to (datos.optJSONArray("deletedRoutes")?.toString() ?: "[]"),
                "profileJson" to (datos.optJSONObject("profile")?.toString() ?: "{}"),
                "email" to (usuario.email ?: ""),
                "updatedAt" to FieldValue.serverTimestamp()
            )

            db.collection("users").document(usuario.uid)
                .set(documento, SetOptions.merge())
                .addOnSuccessListener { llamarJs("window.onCloudSaved", "true") }
                .addOnFailureListener { error ->
                    Log.w(TAG, "No se pudo guardar en la nube", error)
                    llamarJs("window.onCloudSaved", "false")
                }
        } catch (e: Exception) {
            Log.w(TAG, "Datos de nube inválidos", e)
            llamarJs("window.onCloudSaved", "false")
        }
    }

    private fun parseArray(texto: String?): JSONArray {
        return try {
            JSONArray(texto ?: "[]")
        } catch (e: Exception) {
            JSONArray()
        }
    }

    private fun parseObject(texto: String?): JSONObject {
        return try {
            JSONObject(texto ?: "{}")
        } catch (e: Exception) {
            JSONObject()
        }
    }

    // ================= UBICACIÓN =================

    private fun tienePermisoUbicacion(): Boolean {
        val fina = ContextCompat.checkSelfPermission(
            this,
            Manifest.permission.ACCESS_FINE_LOCATION
        ) == PackageManager.PERMISSION_GRANTED
        val gruesa = ContextCompat.checkSelfPermission(
            this,
            Manifest.permission.ACCESS_COARSE_LOCATION
        ) == PackageManager.PERMISSION_GRANTED
        return fina || gruesa
    }

    private fun pedirPermisoUbicacion() {
        if (tienePermisoUbicacion()) {
            llamarJs("window.onLocationPermission", "true")
            return
        }
        if (esperandoPermisoUbicacion) return
        esperandoPermisoUbicacion = true
        permisoUbicacion.launch(
            arrayOf(
                Manifest.permission.ACCESS_FINE_LOCATION,
                Manifest.permission.ACCESS_COARSE_LOCATION
            )
        )
    }

    private fun pedirPermisoNotificaciones() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
            ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS) !=
            PackageManager.PERMISSION_GRANTED
        ) {
            permisoNotificaciones.launch(Manifest.permission.POST_NOTIFICATIONS)
        }
    }

    private fun iniciarGrabacion(routeId: String): JSONObject {
        val respuesta = JSONObject()
        if (!tienePermisoUbicacion()) {
            respuesta.put("ok", false)
            respuesta.put("error", getString(R.string.grabacion_sin_permiso))
            return respuesta
        }
        try {
            ContextCompat.startForegroundService(
                this,
                Intent(this, TrackService::class.java).apply {
                    action = TrackService.ACTION_START
                    putExtra(TrackService.EXTRA_ROUTE, routeId)
                }
            )
            respuesta.put("ok", true)
        } catch (e: Exception) {
            Log.w(TAG, "No se pudo iniciar el servicio GPS", e)
            respuesta.put("ok", false)
            respuesta.put("error", "No se pudo iniciar el GPS.")
        }
        return respuesta
    }

    private fun abrirAjustesBateria() {
        MaterialAlertDialogBuilder(this)
            .setTitle(R.string.ajustes_bateria_titulo)
            .setMessage(R.string.ajustes_bateria_mensaje)
            .setNegativeButton(R.string.ahora_no, null)
            .setPositiveButton(R.string.ajustes_abrir) { _, _ ->
                try {
                    startActivity(
                        Intent(
                            Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                            Uri.parse("package:$packageName")
                        )
                    )
                } catch (e: Exception) {
                    Toast.makeText(this, R.string.error_generico, Toast.LENGTH_SHORT).show()
                }
            }
            .show()
    }

    // ================= CUENTA =================

    private fun llamarJsCuenta(accion: String, ok: Boolean, mensaje: String) {
        if (!::binding.isInitialized) return
        val js = "window.onAccountResult(${JSONObject.quote(accion)}, $ok, ${JSONObject.quote(mensaje)})"
        runOnUiThread {
            if (!isFinishing && !isDestroyed) {
                binding.webview.evaluateJavascript(js, null)
            }
        }
    }

    private fun resultadoCuenta(accion: String, ok: Boolean, mensaje: String) {
        Toast.makeText(this, mensaje, Toast.LENGTH_LONG).show()
        llamarJsCuenta(accion, ok, mensaje)
    }

    private fun mensajeCuenta(error: Exception?): String {
        val codigo = (error as? FirebaseAuthException)?.errorCode
        return when (codigo) {
            "ERROR_WRONG_PASSWORD", "ERROR_INVALID_CREDENTIAL" -> getString(R.string.error_credenciales)
            "ERROR_REQUIRES_RECENT_LOGIN" -> getString(R.string.error_sesion_reciente)
            "ERROR_NETWORK_REQUEST_FAILED" -> getString(R.string.error_red)
            "ERROR_TOO_MANY_REQUESTS" -> getString(R.string.error_muchos_intentos)
            else -> getString(R.string.error_generico)
        }
    }

    private fun dialogoTexto(
        titulo: String,
        valorInicial: String,
        esClave: Boolean = false,
        onAceptar: (String) -> Unit
    ) {
        val campo = EditText(this).apply {
            setText(valorInicial)
            setSelection(text.length)
            inputType = if (esClave) {
                InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_PASSWORD
            } else {
                InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_FLAG_CAP_WORDS
            }
        }
        val margen = (24 * resources.displayMetrics.density).toInt()
        val contenedor = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(margen, margen / 2, margen, 0)
            addView(campo)
        }

        MaterialAlertDialogBuilder(this)
            .setTitle(titulo)
            .setView(contenedor)
            .setNegativeButton(R.string.cancelar, null)
            .setPositiveButton(R.string.aceptar) { _, _ -> onAceptar(campo.text.toString().trim()) }
            .show()
    }

    private fun editarNombre() {
        val usuario = auth.currentUser ?: return
        dialogoTexto(getString(R.string.cuenta_editar_nombre), usuario.displayName ?: "") { nombre ->
            if (nombre.isBlank()) {
                resultadoCuenta("name", false, getString(R.string.cuenta_nombre_vacio))
                return@dialogoTexto
            }
            val perfil = UserProfileChangeRequest.Builder().setDisplayName(nombre).build()
            usuario.updateProfile(perfil).addOnCompleteListener { tarea ->
                if (tarea.isSuccessful) {
                    inyectarUsuario()
                    resultadoCuenta("name", true, getString(R.string.cuenta_nombre_ok))
                } else {
                    resultadoCuenta("name", false, mensajeCuenta(tarea.exception))
                }
            }
        }
    }

    private fun dialogoCambiarClave() {
        val usuario = auth.currentUser ?: return
        val email = usuario.email ?: return
        val tieneClave = usuario.providerData.any { it.providerId == EmailAuthProvider.PROVIDER_ID }

        if (!tieneClave) {
            MaterialAlertDialogBuilder(this)
                .setTitle(R.string.cuenta_google_titulo)
                .setMessage(R.string.cuenta_google_mensaje)
                .setNegativeButton(R.string.cancelar, null)
                .setPositiveButton(R.string.aceptar) { _, _ ->
                    auth.sendPasswordResetEmail(email)
                        .addOnCompleteListener { tarea ->
                            if (tarea.isSuccessful) {
                                resultadoCuenta("password", true, getString(R.string.cuenta_reset_enviado))
                            } else {
                                resultadoCuenta("password", false, mensajeCuenta(tarea.exception))
                            }
                        }
                }
                .show()
            return
        }

        val margen = (24 * resources.displayMetrics.density).toInt()
        val actual = campoClave(getString(R.string.cuenta_clave_actual))
        val nueva = campoClave(getString(R.string.cuenta_clave_nueva))
        val repetir = campoClave(getString(R.string.cuenta_clave_repetir))
        val contenedor = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(margen, margen / 2, margen, 0)
            addView(actual)
            addView(nueva)
            addView(repetir)
        }

        val dialogo = MaterialAlertDialogBuilder(this)
            .setTitle(R.string.cuenta_cambiar_clave)
            .setView(contenedor)
            .setNegativeButton(R.string.cancelar, null)
            .setPositiveButton(R.string.aceptar, null)
            .create()

        dialogo.setOnShowListener {
            dialogo.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener {
                val claveActual = actual.text.toString()
                val claveNueva = nueva.text.toString()
                val claveRepetida = repetir.text.toString()

                if (claveActual.isBlank()) {
                    Toast.makeText(this, R.string.cuenta_falta_actual, Toast.LENGTH_SHORT).show()
                    return@setOnClickListener
                }
                if (claveNueva.length < 6) {
                    Toast.makeText(this, R.string.error_clave_corta, Toast.LENGTH_SHORT).show()
                    return@setOnClickListener
                }
                if (claveNueva != claveRepetida) {
                    Toast.makeText(this, R.string.error_claves, Toast.LENGTH_SHORT).show()
                    return@setOnClickListener
                }

                dialogo.dismiss()
                usuario.reauthenticate(EmailAuthProvider.getCredential(email, claveActual))
                    .addOnCompleteListener { reautenticacion ->
                        if (!reautenticacion.isSuccessful) {
                            resultadoCuenta("password", false, mensajeCuenta(reautenticacion.exception))
                            return@addOnCompleteListener
                        }
                        usuario.updatePassword(claveNueva)
                            .addOnCompleteListener { cambio ->
                                if (cambio.isSuccessful) {
                                    resultadoCuenta("password", true, getString(R.string.cuenta_clave_ok))
                                } else {
                                    resultadoCuenta("password", false, mensajeCuenta(cambio.exception))
                                }
                            }
                    }
            }
        }
        dialogo.show()
    }

    private fun campoClave(pista: String): EditText {
        return EditText(this).apply {
            hint = pista
            inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_PASSWORD
        }
    }

    private fun confirmarEliminarCuenta() {
        val usuario = auth.currentUser ?: return
        val tieneClave = usuario.providerData.any { it.providerId == EmailAuthProvider.PROVIDER_ID }

        if (tieneClave) {
            val email = usuario.email ?: return
            dialogoTexto(getString(R.string.cuenta_eliminar_clave), "", esClave = true) { clave ->
                if (clave.isBlank()) {
                    resultadoCuenta("delete", false, getString(R.string.cuenta_falta_actual))
                    return@dialogoTexto
                }
                usuario.reauthenticate(EmailAuthProvider.getCredential(email, clave))
                    .addOnCompleteListener { tarea ->
                        if (tarea.isSuccessful) {
                            eliminarCuenta(usuario)
                        } else {
                            resultadoCuenta("delete", false, mensajeCuenta(tarea.exception))
                        }
                    }
            }
        } else {
            MaterialAlertDialogBuilder(this)
                .setTitle(R.string.cuenta_eliminar_titulo)
                .setMessage(R.string.cuenta_eliminar_mensaje)
                .setNegativeButton(R.string.cancelar, null)
                .setPositiveButton(R.string.cuenta_eliminar) { _, _ ->
                    reautenticarConGoogle(
                        onOk = { eliminarCuenta(usuario) },
                        onError = { mensaje -> resultadoCuenta("delete", false, mensaje) }
                    )
                }
                .show()
        }
    }

    private fun eliminarCuenta(usuario: FirebaseUser) {
        // Primero los datos. Si no se pueden borrar, no eliminamos la cuenta para
        // que el usuario pueda reintentar y no queden datos huérfanos en la nube.
        db.collection("users").document(usuario.uid).delete()
            .addOnCompleteListener { borradoDatos ->
                if (!borradoDatos.isSuccessful) {
                    Log.w(TAG, "No se pudieron borrar los datos de la nube", borradoDatos.exception)
                    resultadoCuenta("delete", false, getString(R.string.cuenta_datos_error))
                    return@addOnCompleteListener
                }
                borrarUsuarioAuth(usuario)
            }
    }

    private fun borrarUsuarioAuth(usuario: FirebaseUser) {
        usuario.delete().addOnCompleteListener { tarea ->
            if (tarea.isSuccessful) {
                // Las salidas locales se conservan; solo se borra lo de la nube.
                auth.signOut()
                inyectarUsuario()
                resultadoCuenta("delete", true, getString(R.string.cuenta_eliminada))
            } else {
                resultadoCuenta("delete", false, mensajeCuenta(tarea.exception))
            }
        }
    }

    private fun reautenticarConGoogle(onOk: () -> Unit, onError: (String) -> Unit) {
        val credentialManager = CredentialManager.create(this)
        val opcion = GetGoogleIdOption.Builder()
            .setFilterByAuthorizedAccounts(false)
            .setServerClientId(getString(R.string.default_web_client_id))
            .setAutoSelectEnabled(false)
            .build()
        val pedido = GetCredentialRequest.Builder()
            .addCredentialOption(opcion)
            .build()

        lifecycleScope.launch {
            try {
                val respuesta = credentialManager.getCredential(this@MainActivity, pedido)
                val credencial = respuesta.credential

                if (credencial is CustomCredential &&
                    credencial.type == GoogleIdTokenCredential.TYPE_GOOGLE_ID_TOKEN_CREDENTIAL
                ) {
                    val google = GoogleIdTokenCredential.createFrom(credencial.data)
                    val credencialFirebase = GoogleAuthProvider.getCredential(google.idToken, null)
                    val usuario = auth.currentUser
                    if (usuario == null) {
                        onError(getString(R.string.error_sesion))
                        return@launch
                    }
                    usuario.reauthenticate(credencialFirebase).addOnCompleteListener { tarea ->
                        if (tarea.isSuccessful) onOk()
                        else onError(mensajeCuenta(tarea.exception))
                    }
                } else {
                    onError(getString(R.string.error_google))
                }
            } catch (e: GetCredentialCancellationException) {
                // El usuario cerró el selector: no es un error.
            } catch (e: NoCredentialException) {
                onError(getString(R.string.error_sin_cuentas))
            } catch (e: GetCredentialException) {
                onError(getString(R.string.error_google))
            } catch (e: Exception) {
                onError(getString(R.string.error_google))
            }
        }
    }

    private fun enviarVerificacion() {
        val usuario = auth.currentUser
        if (usuario == null) {
            resultadoCuenta("verify", false, getString(R.string.error_sesion))
            return
        }
        if (usuario.isEmailVerified) {
            resultadoCuenta("verify", true, getString(R.string.verificacion_ya))
            return
        }
        if (proveedorPrincipal(usuario) == "google") {
            resultadoCuenta("verify", true, getString(R.string.verificacion_google))
            return
        }
        if (usuario.email.isNullOrBlank()) {
            resultadoCuenta("verify", false, getString(R.string.verificacion_sin_correo))
            return
        }
        usuario.sendEmailVerification()
            .addOnCompleteListener { tarea ->
                if (tarea.isSuccessful) {
                    resultadoCuenta("verify", true, getString(R.string.verificacion_enviada))
                } else {
                    resultadoCuenta("verify", false, mensajeCuenta(tarea.exception))
                }
            }
    }

    private inner class Bridge {

        @JavascriptInterface
        fun getUserJson(): String {
            val usuario = auth.currentUser ?: return "{}"
            return JSONObject().apply {
                put("uid", usuario.uid)
                put("email", usuario.email ?: "")
                put("name", usuario.displayName ?: "")
                put("emailVerified", usuario.isEmailVerified)
                put("provider", proveedorPrincipal(usuario))
                put("appVersion", BuildConfig.VERSION_NAME)
                put("versionCode", BuildConfig.VERSION_CODE)
            }.toString()
        }

        @JavascriptInterface
        fun requestCloudData() {
            runOnUiThread { cargarNube() }
        }

        @JavascriptInterface
        fun saveCloudData(json: String) {
            guardarNube(json)
        }

        @JavascriptInterface
        fun openLogin() {
            runOnUiThread { irAlLogin() }
        }

        @JavascriptInterface
        fun logout() {
            runOnUiThread {
                auth.signOut()
                inyectarUsuario()
            }
        }

        @JavascriptInterface
        fun editName() {
            runOnUiThread { editarNombre() }
        }

        @JavascriptInterface
        fun changePassword() {
            runOnUiThread { dialogoCambiarClave() }
        }

        @JavascriptInterface
        fun sendVerificationEmail() {
            runOnUiThread { enviarVerificacion() }
        }

        @JavascriptInterface
        fun deleteAccount() {
            runOnUiThread { confirmarEliminarCuenta() }
        }

        @JavascriptInterface
        fun hasLocationPermission(): Boolean = tienePermisoUbicacion()

        @JavascriptInterface
        fun requestLocationPermission() {
            runOnUiThread { pedirPermisoUbicacion() }
        }

        @JavascriptInterface
        fun startTrack(routeId: String): String {
            val respuesta = iniciarGrabacion(routeId)
            return respuesta.toString()
        }

        @JavascriptInterface
        fun pauseTrack(): String {
            TrackSession.pause(this@MainActivity)
            try {
                startService(
                    Intent(this@MainActivity, TrackService::class.java)
                        .setAction(TrackService.ACTION_PAUSE)
                )
            } catch (e: Exception) {
                Log.w(TAG, "No se pudo pausar el servicio", e)
            }
            return TrackSession.stateJson()
        }

        @JavascriptInterface
        fun resumeTrack(): String {
            TrackSession.resume(this@MainActivity)
            try {
                startService(
                    Intent(this@MainActivity, TrackService::class.java)
                        .setAction(TrackService.ACTION_RESUME)
                )
            } catch (e: Exception) {
                Log.w(TAG, "No se pudo reanudar el servicio", e)
            }
            return TrackSession.stateJson()
        }

        @JavascriptInterface
        fun stopTrack(): String {
            TrackSession.stop(this@MainActivity)
            try {
                startService(
                    Intent(this@MainActivity, TrackService::class.java)
                        .setAction(TrackService.ACTION_STOP)
                )
            } catch (e: Exception) {
                Log.w(TAG, "No se pudo detener el servicio", e)
            }
            return TrackSession.pointsJson()
        }

        @JavascriptInterface
        fun discardTrack() {
            TrackSession.reset(this@MainActivity)
            try {
                startService(
                    Intent(this@MainActivity, TrackService::class.java)
                        .setAction(TrackService.ACTION_STOP)
                )
            } catch (e: Exception) {
                Log.w(TAG, "No se pudo descartar la sesión", e)
            }
        }

        @JavascriptInterface
        fun getTrackState(): String = TrackSession.stateJson()

        @JavascriptInterface
        fun getTrackPoints(): String = TrackSession.pointsJson()

        @JavascriptInterface
        fun openBatteryHelp() {
            runOnUiThread { abrirAjustesBateria() }
        }

        // ---- Mapas offline ----

        @JavascriptInterface
        fun zoneBaseUrl(): String = "http://127.0.0.1:" + ServidorZonas.puerto + "/zones"

        @JavascriptInterface
        fun listBundledZones(): String {
            val lista = JSONArray()
            val assetsZonas = try {
                assets.list("maps") ?: emptyArray()
            } catch (e: Exception) {
                emptyArray()
            }
            assetsZonas.filter { it.endsWith(".pmtiles") }.forEach {
                lista.put(it.removeSuffix(".pmtiles"))
            }
            return lista.toString()
        }

        @JavascriptInterface
        fun listMapZones(): String {
            val lista = JSONArray()
            val dir = directorioZonas()
            if (dir.exists()) {
                dir.listFiles()?.forEach { archivo ->
                    if (archivo.extension == "pmtiles") {
                        lista.put(
                            JSONObject().apply {
                                put("id", archivo.nameWithoutExtension)
                                put("sizeBytes", archivo.length())
                                put("downloadedAt", archivo.lastModified())
                            }
                        )
                    }
                }
            }
            return lista.toString()
        }

        private fun avisarProgresoZona(id: String, pct: Int) {
            llamarJs(
                "window.onZoneProgress",
                JSONObject().apply {
                    put("id", id)
                    put("pct", pct)
                }.toString()
            )
        }

        private fun avisarZonaLista(id: String, ok: Boolean, mensaje: String) {
            llamarJs(
                "window.onZoneReady",
                JSONObject().apply {
                    put("id", id)
                    put("ok", ok)
                    put("mensaje", mensaje)
                }.toString()
            )
        }

        @JavascriptInterface
        fun downloadMapZone(id: String, url: String) {
            if (!id.matches(Regex("[a-z0-9_]{1,40}"))) {
                avisarZonaLista(id, false, "Zona no válida.")
                return
            }
            Thread {
                val dir = directorioZonas()
                if (!dir.exists()) dir.mkdirs()
                val temporal = File(dir, "$id.pmtiles.tmp")
                val destino = File(dir, "$id.pmtiles")
                try {
                    val conexion = URL(url).openConnection() as HttpURLConnection
                    conexion.connectTimeout = 20000
                    conexion.readTimeout = 30000
                    conexion.requestMethod = "GET"
                    val total = conexion.contentLengthLong
                    var leidos = 0L
                    var ultimoAviso = 0L
                    conexion.inputStream.use { entrada ->
                        FileOutputStream(temporal).use { salida ->
                            val bufer = ByteArray(64 * 1024)
                            while (true) {
                                val n = entrada.read(bufer)
                                if (n < 0) break
                                salida.write(bufer, 0, n)
                                leidos += n
                                val ahora = System.currentTimeMillis()
                                if (total > 0 && ahora - ultimoAviso > 400) {
                                    ultimoAviso = ahora
                                    avisarProgresoZona(id, ((leidos * 100) / total).toInt())
                                }
                            }
                        }
                    }
                    // Verificar que sea un archivo PMTiles (la firma empieza con "PM").
                    temporal.inputStream().use { inspeccion ->
                        val magia = ByteArray(2)
                        if (inspeccion.read(magia) != 2 ||
                            magia[0] != 0x50.toByte() ||
                            magia[1] != 0x4D.toByte()
                        ) {
                            throw IllegalStateException("El archivo no es un mapa válido")
                        }
                    }
                    if (destino.exists()) destino.delete()
                    if (!temporal.renameTo(destino)) throw IllegalStateException("No se pudo guardar el mapa")
                    avisarZonaLista(id, true, "")
                } catch (e: Exception) {
                    try { temporal.delete() } catch (e2: Exception) {}
                    Log.w(TAG, "Descarga de zona falló", e)
                    avisarZonaLista(id, false, "No se pudo descargar el mapa. Revisa tu conexión.")
                }
            }.start()
        }

        @JavascriptInterface
        fun deleteMapZone(id: String) {
            if (!id.matches(Regex("[a-z0-9_]{1,40}"))) return
            try {
                File(directorioZonas(), "$id.pmtiles").delete()
            } catch (e: Exception) {
                Log.w(TAG, "No se pudo liberar la zona", e)
            }
        }

        // ---- Relieve 3D (DEM Terrarium de AWS) por zona ----

        @JavascriptInterface
        fun demBaseUrl(): String = "https://appassets.androidplatform.net/relieve"

        @JavascriptInterface
        fun listDemZones(): String {
            val lista = JSONArray()
            val dir = directorioRelieve()
            if (dir.exists()) {
                dir.listFiles()?.forEach { carpeta ->
                    if (carpeta.isDirectory && File(carpeta, "manifest.json").exists()) {
                        lista.put(carpeta.name)
                    }
                }
            }
            return lista.toString()
        }

        private fun borrarRecursivo(archivo: File) {
            try {
                if (archivo.isDirectory) archivo.listFiles()?.forEach { borrarRecursivo(it) }
                archivo.delete()
            } catch (e: Exception) {
            }
        }

        private fun avisarProgresoDem(id: String, pct: Int) {
            llamarJs(
                "window.onDemProgress",
                JSONObject().apply {
                    put("id", id)
                    put("pct", pct)
                }.toString()
            )
        }

        private fun avisarDemListo(id: String, ok: Boolean, mensaje: String) {
            llamarJs(
                "window.onDemReady",
                JSONObject().apply {
                    put("id", id)
                    put("ok", ok)
                    put("mensaje", mensaje)
                }.toString()
            )
        }

        @JavascriptInterface
        fun downloadDem(id: String, tilesJson: String) {
            if (!id.matches(Regex("[a-z0-9_]{1,40}"))) {
                avisarDemListo(id, false, "Zona no válida.")
                return
            }
            val teselas = try {
                val arreglo = JSONArray(tilesJson)
                List(arreglo.length()) { arreglo.getString(it) }
            } catch (e: Exception) {
                avisarDemListo(id, false, "Lista de relieve no válida.")
                return
            }
            if (teselas.isEmpty()) {
                avisarDemListo(id, false, "Zona sin relieve que descargar.")
                return
            }
            Thread {
                val raiz = directorioRelieve()
                if (!raiz.exists()) raiz.mkdirs()
                val temporal = File(raiz, "$id.tmp")
                val destino = File(raiz, id)
                borrarRecursivo(temporal)
                if (!temporal.mkdirs()) {
                    avisarDemListo(id, false, "No hay espacio para guardar el relieve.")
                    return@Thread
                }
                try {
                    var bytes = 0L
                    var hechas = 0
                    var ultimoAviso = 0L
                    val base = "https://s3.amazonaws.com/elevation-tiles-prod/terrarium"
                    for (tesela in teselas) {
                        val partes = tesela.split("/")
                        if (partes.size != 3 ||
                            !Regex("\\d{1,2}").matches(partes[0]) ||
                            !Regex("\\d{1,7}").matches(partes[1]) ||
                            !Regex("\\d{1,7}\\.png").matches(partes[2])
                        ) {
                            throw IllegalStateException("Tesela no válida")
                        }
                        val archivo = File(temporal, tesela)
                        archivo.parentFile?.mkdirs()
                        val conexion = URL("$base/$tesela").openConnection() as HttpURLConnection
                        conexion.connectTimeout = 15000
                        conexion.readTimeout = 20000
                        conexion.requestMethod = "GET"
                        try {
                            conexion.inputStream.use { entrada ->
                                FileOutputStream(archivo).use { salida ->
                                    val bufer = ByteArray(16 * 1024)
                                    while (true) {
                                        val n = entrada.read(bufer)
                                        if (n < 0) break
                                        salida.write(bufer, 0, n)
                                        bytes += n
                                    }
                                }
                            }
                        } finally {
                            try { conexion.disconnect() } catch (e: Exception) {}
                        }
                        if (!archivo.exists() || archivo.length() <= 0L) {
                            throw IllegalStateException("Tesela vacía")
                        }
                        hechas++
                        val ahora = System.currentTimeMillis()
                        if (ahora - ultimoAviso > 180 || hechas == teselas.size) {
                            ultimoAviso = ahora
                            avisarProgresoDem(id, ((hechas * 100) / teselas.size).coerceAtMost(99))
                        }
                    }
                    val manifiesto = JSONObject().apply {
                        put("id", id)
                        put("tiles", teselas.size)
                        put("bytes", bytes)
                        put("encoding", "terrarium")
                        put("downloadedAt", System.currentTimeMillis())
                    }
                    File(temporal, "manifest.json").writeText(manifiesto.toString(), Charsets.UTF_8)
                    borrarRecursivo(destino)
                    if (!temporal.renameTo(destino)) {
                        throw IllegalStateException("No se pudo guardar el relieve")
                    }
                    avisarDemListo(id, true, "")
                } catch (e: Exception) {
                    borrarRecursivo(temporal)
                    Log.w(TAG, "Descarga de relieve falló", e)
                    avisarDemListo(id, false, "No se pudo descargar el relieve. Revisa tu conexión.")
                }
            }.start()
        }

        @JavascriptInterface
        fun deleteDem(id: String) {
            if (!id.matches(Regex("[a-z0-9_]{1,40}"))) return
            try {
                borrarRecursivo(File(directorioRelieve(), id))
            } catch (e: Exception) {
                Log.w(TAG, "No se pudo liberar el relieve", e)
            }
        }

        // ---- Compartir rutas (V3) ----

        @JavascriptInterface
        fun subirRutaCompartida(json: String) {
            val usuario = auth.currentUser
            if (usuario == null) {
                avisarRutaSubida(false, "Inicia sesión para compartir en la nube.")
                return
            }
            try {
                val ruta = JSONObject(json)
                val codigo = ruta.optString("codigo", "").uppercase(Locale.getDefault())
                if (!codigo.matches(Regex("TRL-[A-Z0-9-]{2,20}"))) {
                    avisarRutaSubida(false, "Código no válido.")
                    return
                }
                val documento = hashMapOf<String, Any>(
                    "ownerUid" to usuario.uid,
                    "ownerEmail" to (usuario.email ?: ""),
                    "nombre" to ruta.optString("nombre", ruta.optString("name", "Ruta")),
                    "rutaJson" to json,
                    "updatedAt" to FieldValue.serverTimestamp()
                )
                db.collection("rutas").document(codigo)
                    .set(documento, SetOptions.merge())
                    .addOnSuccessListener { avisarRutaSubida(true, "") }
                    .addOnFailureListener { e ->
                        Log.w(TAG, "No se pudo subir la ruta", e)
                        avisarRutaSubida(false, "No se pudo subir. Revisa tu conexión.")
                    }
            } catch (e: Exception) {
                Log.w(TAG, "Ruta a subir inválida", e)
                avisarRutaSubida(false, "No se pudo subir la ruta.")
            }
        }

        private fun avisarRutaSubida(ok: Boolean, mensaje: String) {
            llamarJs(
                "window.onRutaSubida",
                JSONObject().apply {
                    put("ok", ok)
                    put("mensaje", mensaje)
                }.toString()
            )
        }

        @JavascriptInterface
        fun obtenerRutaCompartida(codigo: String) {
            val limpio = codigo.trim().uppercase(Locale.getDefault())
            if (!limpio.matches(Regex("TRL-[A-Z0-9-]{2,20}"))) {
                avisarRutaCompartida(false, limpio, "")
                return
            }
            db.collection("rutas").document(limpio).get()
                .addOnSuccessListener { documento ->
                    if (documento.exists()) {
                        val respuesta = JSONObject()
                            .put("ok", true)
                            .put("codigo", limpio)
                            .put("rutaJson", documento.getString("rutaJson") ?: "{}")
                        llamarJs("window.onRutaCompartida", respuesta.toString())
                    } else {
                        avisarRutaCompartida(false, limpio, "")
                    }
                }
                .addOnFailureListener { e ->
                    Log.w(TAG, "No se pudo buscar la ruta compartida", e)
                    avisarRutaCompartida(false, limpio, "")
                }
        }

        private fun avisarRutaCompartida(ok: Boolean, codigo: String, rutaJson: String) {
            llamarJs(
                "window.onRutaCompartida",
                JSONObject().apply {
                    put("ok", ok)
                    put("codigo", codigo)
                    put("rutaJson", rutaJson)
                }.toString()
            )
        }

        @JavascriptInterface
        fun compartirArchivo(nombre: String, contenido: String) {
            runOnUiThread {
                try {
                    val limpio = nombre.replace(Regex("[^a-zA-Z0-9._-]"), "_").ifEmpty { "ruta.gpx" }
                    val carpeta = File(cacheDir, "compartidos")
                    if (!carpeta.exists()) carpeta.mkdirs()
                    val archivo = File(carpeta, limpio)
                    archivo.writeText(contenido, Charsets.UTF_8)
                    val uri = FileProvider.getUriForFile(
                        this@MainActivity,
                        "$packageName.fileprovider",
                        archivo
                    )
                    val intent = Intent(Intent.ACTION_SEND).apply {
                        type = "application/gpx+xml"
                        putExtra(Intent.EXTRA_STREAM, uri)
                        putExtra(Intent.EXTRA_SUBJECT, limpio)
                        addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                    }
                    startActivity(Intent.createChooser(intent, "Compartir ruta"))
                } catch (e: Exception) {
                    Log.w(TAG, "No se pudo compartir el archivo", e)
                    Toast.makeText(this@MainActivity, "No se pudo compartir el GPX.", Toast.LENGTH_SHORT).show()
                }
            }
        }

        @JavascriptInterface
        fun importarGpx() {
            runOnUiThread {
                try {
                    lanzarGpx.launch(arrayOf("*/*"))
                } catch (e: Exception) {
                    Log.w(TAG, "No se pudo abrir el selector", e)
                }
            }
        }

        @JavascriptInterface
        fun setRecordingScreen(activo: Boolean) {
            runOnUiThread {
                if (activo) {
                    window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
                } else {
                    window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
                }
            }
        }

        @JavascriptInterface
        fun toast(mensaje: String) {
            runOnUiThread {
                Toast.makeText(this@MainActivity, mensaje, Toast.LENGTH_SHORT).show()
            }
        }
    }
}
