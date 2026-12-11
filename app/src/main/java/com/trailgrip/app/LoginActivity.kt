package com.trailgrip.app

import android.os.Bundle
import android.util.Patterns
import android.view.View
import androidx.appcompat.app.AppCompatActivity
import androidx.credentials.CredentialManager
import androidx.credentials.CustomCredential
import androidx.credentials.GetCredentialRequest
import androidx.credentials.exceptions.GetCredentialCancellationException
import androidx.credentials.exceptions.GetCredentialException
import androidx.credentials.exceptions.NoCredentialException
import androidx.lifecycle.lifecycleScope
import com.google.android.libraries.identity.googleid.GetGoogleIdOption
import com.google.android.libraries.identity.googleid.GoogleIdTokenCredential
import com.google.android.material.dialog.MaterialAlertDialogBuilder
import com.google.firebase.auth.FirebaseAuth
import com.google.firebase.auth.FirebaseAuthException
import com.google.firebase.auth.FirebaseAuthInvalidCredentialsException
import com.google.firebase.auth.FirebaseAuthInvalidUserException
import com.google.firebase.auth.FirebaseAuthUserCollisionException
import com.google.firebase.auth.FirebaseAuthWeakPasswordException
import com.google.firebase.auth.GoogleAuthProvider
import com.google.firebase.auth.UserProfileChangeRequest
import com.trailgrip.app.databinding.ActivityLoginBinding
import kotlinx.coroutines.launch

class LoginActivity : AppCompatActivity() {

    private lateinit var binding: ActivityLoginBinding
    private lateinit var auth: FirebaseAuth

    private var modoRegistro = false
    private var abriendo = false

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        auth = FirebaseAuth.getInstance()

        // Si ya hay sesión, no hay nada que hacer aquí.
        if (auth.currentUser != null) {
            finish()
            return
        }

        binding = ActivityLoginBinding.inflate(layoutInflater)
        setContentView(binding.root)

        binding.botonEntrar.setOnClickListener { enviarFormulario() }
        binding.botonGoogle.setOnClickListener { entrarConGoogle() }
        binding.botonCambio.setOnClickListener { cambiarModo() }
        binding.olvide.setOnClickListener { recuperarClave() }
        binding.botonCerrar.setOnClickListener { finish() }
        /* La cuenta es obligatoria (b8): no se ofrece "continuar sin cuenta".
           Quien cierre el acceso vuelve a la puerta de entrada de la app. */
        binding.botonOmitir.visibility = View.GONE
    }

    private fun cambiarModo() {
        modoRegistro = !modoRegistro
        mostrarError(null)

        if (modoRegistro) {
            binding.textoModoTitulo.setText(R.string.crear_cuenta)
            binding.campoNombre.visibility = View.VISIBLE
            binding.campoRepetir.visibility = View.VISIBLE
            binding.botonEntrar.setText(R.string.registrarme)
            binding.textoCambio.setText(R.string.ya_cuenta)
            binding.botonCambio.setText(R.string.ya_tengo)
            binding.olvide.visibility = View.GONE
        } else {
            binding.textoModoTitulo.setText(R.string.iniciar_sesion)
            binding.campoNombre.visibility = View.GONE
            binding.campoRepetir.visibility = View.GONE
            binding.botonEntrar.setText(R.string.entrar)
            binding.textoCambio.setText(R.string.sin_cuenta)
            binding.botonCambio.setText(R.string.crear_una)
            binding.olvide.visibility = View.VISIBLE
        }
    }

    private fun enviarFormulario() {
        mostrarError(null)
        val email = binding.correo.text?.toString()?.trim().orEmpty()
        val clave = binding.clave.text?.toString().orEmpty()
        val nombre = binding.nombre.text?.toString()?.trim().orEmpty()

        if (!Patterns.EMAIL_ADDRESS.matcher(email).matches()) {
            mostrarError(getString(R.string.error_correo))
            return
        }
        if (clave.length < 6) {
            mostrarError(getString(R.string.error_clave_corta))
            return
        }

        if (modoRegistro) {
            val repetir = binding.repetirClave.text?.toString().orEmpty()
            if (clave != repetir) {
                mostrarError(getString(R.string.error_claves))
                return
            }

            ocupado(true)
            auth.createUserWithEmailAndPassword(email, clave)
                .addOnCompleteListener(this) { tarea ->
                    if (!tarea.isSuccessful) {
                        ocupado(false)
                        mostrarError(mensajeError(tarea.exception))
                        return@addOnCompleteListener
                    }

                    val usuario = tarea.result?.user
                    if (usuario == null) {
                        abrirApp()
                        return@addOnCompleteListener
                    }

                    // Enviar verificación de correo sin bloquear la entrada a la app.
                    try { usuario.sendEmailVerification() } catch (e: Exception) {
                        // Si falla, el usuario puede reenviarla desde Mi cuenta.
                    }

                    if (nombre.isBlank()) {
                        abrirApp()
                        return@addOnCompleteListener
                    }

                    val perfil = UserProfileChangeRequest.Builder()
                        .setDisplayName(nombre)
                        .build()
                    usuario.updateProfile(perfil).addOnCompleteListener { abrirApp() }
                }
        } else {
            ocupado(true)
            auth.signInWithEmailAndPassword(email, clave)
                .addOnCompleteListener(this) { tarea ->
                    if (tarea.isSuccessful) {
                        abrirApp()
                    } else {
                        ocupado(false)
                        mostrarError(mensajeError(tarea.exception))
                    }
                }
        }
    }

    private fun recuperarClave() {
        val email = binding.correo.text?.toString()?.trim().orEmpty()
        if (!Patterns.EMAIL_ADDRESS.matcher(email).matches()) {
            mostrarError(getString(R.string.reset_falta_correo))
            return
        }

        mostrarError(null)
        ocupado(true)
        auth.sendPasswordResetEmail(email)
            .addOnCompleteListener(this) { tarea ->
                ocupado(false)
                if (tarea.isSuccessful) {
                    MaterialAlertDialogBuilder(this)
                        .setTitle(R.string.reset_titulo)
                        .setMessage(R.string.reset_enviado)
                        .setPositiveButton(R.string.aceptar, null)
                        .show()
                } else {
                    mostrarError(mensajeError(tarea.exception))
                }
            }
    }

    private fun entrarConGoogle() {
        mostrarError(null)
        ocupado(true)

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
                val respuesta = credentialManager.getCredential(this@LoginActivity, pedido)
                val credencial = respuesta.credential

                if (credencial is CustomCredential &&
                    credencial.type == GoogleIdTokenCredential.TYPE_GOOGLE_ID_TOKEN_CREDENTIAL
                ) {
                    val google = GoogleIdTokenCredential.createFrom(credencial.data)
                    val credencialFirebase = GoogleAuthProvider.getCredential(google.idToken, null)
                    auth.signInWithCredential(credencialFirebase)
                        .addOnCompleteListener(this@LoginActivity) { tarea ->
                            if (tarea.isSuccessful) {
                                abrirApp()
                            } else {
                                ocupado(false)
                                mostrarError(mensajeError(tarea.exception))
                            }
                        }
                } else {
                    ocupado(false)
                    mostrarError(getString(R.string.error_google))
                }
            } catch (e: GetCredentialCancellationException) {
                // El usuario cerró el selector: no es un error.
                ocupado(false)
            } catch (e: NoCredentialException) {
                ocupado(false)
                mostrarError(getString(R.string.error_sin_cuentas))
            } catch (e: GetCredentialException) {
                ocupado(false)
                mostrarError(getString(R.string.error_google))
            } catch (e: Exception) {
                ocupado(false)
                mostrarError(getString(R.string.error_google))
            }
        }
    }

    private fun abrirApp() {
        if (abriendo) return
        abriendo = true
        finish()
    }

    private fun ocupado(estaOcupado: Boolean) {
        binding.progreso.visibility = if (estaOcupado) View.VISIBLE else View.GONE
        binding.botonEntrar.isEnabled = !estaOcupado
        binding.botonGoogle.isEnabled = !estaOcupado
        binding.botonCambio.isEnabled = !estaOcupado
        binding.botonOmitir.isEnabled = !estaOcupado
    }

    private fun mostrarError(mensaje: String?) {
        if (mensaje.isNullOrBlank()) {
            binding.textoError.visibility = View.GONE
        } else {
            binding.textoError.text = mensaje
            binding.textoError.visibility = View.VISIBLE
        }
    }

    private fun mensajeError(e: Exception?): String {
        val codigo = (e as? FirebaseAuthException)?.errorCode
        return when {
            e is FirebaseAuthInvalidCredentialsException -> getString(R.string.error_credenciales)
            e is FirebaseAuthInvalidUserException -> getString(R.string.error_usuario_no_existe)
            e is FirebaseAuthUserCollisionException -> getString(R.string.error_correo_usado)
            e is FirebaseAuthWeakPasswordException -> getString(R.string.error_clave_corta)
            codigo == "ERROR_NETWORK_REQUEST_FAILED" -> getString(R.string.error_red)
            codigo == "ERROR_TOO_MANY_REQUESTS" -> getString(R.string.error_muchos_intentos)
            else -> getString(R.string.error_generico)
        }
    }
}
