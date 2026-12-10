package com.trailgrip.app

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.content.pm.ServiceInfo
import android.location.Location
import android.os.Build
import android.os.IBinder
import android.os.Looper
import android.os.PowerManager
import android.util.Log
import androidx.core.app.NotificationCompat
import androidx.core.app.ServiceCompat
import androidx.core.content.ContextCompat
import com.google.android.gms.location.FusedLocationProviderClient
import com.google.android.gms.location.LocationCallback
import com.google.android.gms.location.LocationRequest
import com.google.android.gms.location.LocationResult
import com.google.android.gms.location.LocationServices
import com.google.android.gms.location.Priority
import java.util.Locale

/**
 * Grabación GPS en primer plano: sigue funcionando con la pantalla apagada o
 * con otra app abierta, y muestra el estado en una notificación con controles.
 */
class TrackService : Service() {

    companion object {
        private const val TAG = "TrailGripGps"
        const val ACTION_START = "com.trailgrip.app.action.START"
        const val ACTION_PAUSE = "com.trailgrip.app.action.PAUSE"
        const val ACTION_RESUME = "com.trailgrip.app.action.RESUME"
        const val ACTION_STOP = "com.trailgrip.app.action.STOP"
        const val EXTRA_ROUTE = "route"
        const val CHANNEL_ID = "trailgrip_grabacion"
        const val NOTIF_ID = 4201
    }

    private lateinit var fused: FusedLocationProviderClient
    private lateinit var wakeLock: PowerManager.WakeLock
    private var ultimoAviso = 0L

    private val callback = object : LocationCallback() {
        override fun onLocationResult(result: LocationResult) {
            for (location in result.locations) {
                añadir(location)
            }
        }
    }

    override fun onCreate() {
        super.onCreate()
        fused = LocationServices.getFusedLocationProviderClient(this)
        crearCanal()
        TrackSession.restore(this)
        val power = getSystemService(Context.POWER_SERVICE) as PowerManager
        wakeLock = power.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "TrailGrip:gps").apply {
            setReferenceCounted(false)
        }
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        val accion = intent?.action
        when (accion) {
            ACTION_START -> {
                TrackSession.start(this, intent.getStringExtra(EXTRA_ROUTE) ?: "")
                iniciarGrabacion()
            }
            ACTION_PAUSE -> {
                TrackSession.pause(this)
                quitarActualizaciones()
                actualizarNotificacion(forzar = true)
            }
            ACTION_RESUME -> {
                TrackSession.resume(this)
                iniciarGrabacion()
            }
            ACTION_STOP -> {
                TrackSession.stop(this)
                terminarServicio()
                return START_NOT_STICKY
            }
            else -> {
                // Reinicio del sistema: continúa la sesión guardada.
                when (TrackSession.status()) {
                    "recording" -> iniciarGrabacion()
                    "paused" -> {
                        pasarAPrimerPlano()
                        actualizarNotificacion(forzar = true)
                    }
                    else -> {
                        stopSelf()
                        return START_NOT_STICKY
                    }
                }
            }
        }
        return START_STICKY
    }

    private fun iniciarGrabacion() {
        if (!tienePermisoUbicacion()) {
            Log.w(TAG, "Sin permiso de ubicación; no se puede grabar")
            stopSelf()
            return
        }
        pasarAPrimerPlano()
        if (wakeLock.isHeld) wakeLock.release()
        // 8 horas: suficiente para cualquier salida y evita quedarse encendido para siempre.
        wakeLock.acquire(8 * 60 * 60 * 1000L)

        val request = LocationRequest.Builder(Priority.PRIORITY_HIGH_ACCURACY, 3000L)
            .setMinUpdateDistanceMeters(2f)
            .setMaxUpdateDelayMillis(6000L)
            .setWaitForAccurateLocation(false)
            .build()

        try {
            fused.requestLocationUpdates(request, callback, Looper.getMainLooper())
        } catch (e: SecurityException) {
            Log.w(TAG, "Permiso de ubicación revocado", e)
            stopSelf()
        }
        actualizarNotificacion(forzar = true)
    }

    private fun quitarActualizaciones() {
        try {
            fused.removeLocationUpdates(callback)
        } catch (e: Exception) {
            // Sin actualizaciones activas.
        }
    }

    private fun añadir(location: Location) {
        val alt = if (location.hasAltitude()) location.altitude else null
        val acc = if (location.hasAccuracy()) location.accuracy else 99f
        val tiempo = if (location.time > 0) location.time else System.currentTimeMillis()
        val aporto = TrackSession.add(
            location.latitude,
            location.longitude,
            alt,
            acc,
            tiempo,
            this
        )
        if (aporto) {
            val ahora = System.currentTimeMillis()
            if (ahora - ultimoAviso > 10_000L) {
                ultimoAviso = ahora
                actualizarNotificacion()
            }
        }
    }

    private fun pasarAPrimerPlano() {
        val notificacion = construirNotificacion()
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            ServiceCompat.startForeground(
                this,
                NOTIF_ID,
                notificacion,
                ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION
            )
        } else {
            startForeground(NOTIF_ID, notificacion)
        }
    }

    private fun actualizarNotificacion(forzar: Boolean = false) {
        if (!forzar && TrackSession.status() == "idle") return
        val manager = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        try {
            manager.notify(NOTIF_ID, construirNotificacion())
        } catch (e: Exception) {
            Log.w(TAG, "No se pudo actualizar la notificación", e)
        }
    }

    private fun construirNotificacion(): Notification {
        val estado = TrackSession.status()
        val enPausa = estado == "paused"
        val minutos = TrackSession.elapsedMs() / 60000
        val horas = minutos / 60
        val resto = minutos % 60
        val tiempo = if (horas > 0) {
            String.format(Locale.getDefault(), "%d:%02d h", horas, resto)
        } else {
            String.format(Locale.getDefault(), "%d min", resto)
        }
        val km = TrackSession.distanceMeters() / 1000.0
        val distancia = String.format(Locale.getDefault(), "%.2f km", km)
        val titulo = getString(
            if (enPausa) R.string.grabacion_pausa else R.string.grabacion_titulo
        )
        val detalle = if (enPausa) {
            "$tiempo · $distancia · ${getString(R.string.grabacion_pausa)}"
        } else {
            "$tiempo · $distancia · ${getString(R.string.grabacion_grabando)}"
        }

        val abrir = PendingIntent.getActivity(
            this,
            10,
            Intent(this, MainActivity::class.java).apply {
                flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
                putExtra("desde_grabacion", true)
            },
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        val alternar = PendingIntent.getService(
            this,
            11,
            Intent(this, TrackService::class.java).setAction(
                if (enPausa) ACTION_RESUME else ACTION_PAUSE
            ),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        val finalizar = PendingIntent.getService(
            this,
            12,
            Intent(this, TrackService::class.java).setAction(ACTION_STOP),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        return NotificationCompat.Builder(this, CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_notification)
            .setContentTitle(titulo)
            .setContentText(detalle)
            .setContentIntent(abrir)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setShowWhen(false)
            .setCategory(NotificationCompat.CATEGORY_SERVICE)
            .setPriority(NotificationCompat.PRIORITY_LOW)
            .setForegroundServiceBehavior(NotificationCompat.FOREGROUND_SERVICE_IMMEDIATE)
            .addAction(
                0,
                getString(if (enPausa) R.string.grabacion_reanudar else R.string.grabacion_pausar),
                alternar
            )
            .addAction(0, getString(R.string.grabacion_finalizar), finalizar)
            .build()
    }

    private fun crearCanal() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
        val manager = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        if (manager.getNotificationChannel(CHANNEL_ID) != null) return
        val canal = NotificationChannel(
            CHANNEL_ID,
            getString(R.string.canal_grabacion),
            NotificationManager.IMPORTANCE_LOW
        ).apply {
            description = getString(R.string.canal_grabacion_desc)
            setShowBadge(false)
            enableVibration(false)
            setSound(null, null)
        }
        manager.createNotificationChannel(canal)
    }

    private fun tienePermisoUbicacion(): Boolean {
        val fina = ContextCompat.checkSelfPermission(
            this,
            android.Manifest.permission.ACCESS_FINE_LOCATION
        ) == PackageManager.PERMISSION_GRANTED
        val gruesa = ContextCompat.checkSelfPermission(
            this,
            android.Manifest.permission.ACCESS_COARSE_LOCATION
        ) == PackageManager.PERMISSION_GRANTED
        return fina || gruesa
    }

    private fun terminarServicio() {
        quitarActualizaciones()
        if (::wakeLock.isInitialized && wakeLock.isHeld) wakeLock.release()
        ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE)
        stopSelf()
    }

    override fun onDestroy() {
        quitarActualizaciones()
        if (::wakeLock.isInitialized && wakeLock.isHeld) wakeLock.release()
        super.onDestroy()
    }

    override fun onBind(intent: Intent?): IBinder? = null
}
