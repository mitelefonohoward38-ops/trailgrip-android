package com.trailgrip.app

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject
import kotlin.math.asin
import kotlin.math.cos
import kotlin.math.max
import kotlin.math.min
import kotlin.math.sin
import kotlin.math.sqrt

/**
 * Estado de la salida en curso. Vive en el proceso y se guarda en disco para
 * sobrevivir si Android cierra la app. El servicio de ubicación y la WebView
 * lo comparten.
 */
object TrackSession {

    private const val PREFS = "trailgrip_track"
    private const val KEY = "session"
    private const val MAX_ACCURACY = 60f
    private const val MIN_STEP = 2.0
    private const val MAX_STEP = 150.0

    private val lock = Any()

    var active = false
        private set
    var paused = false
        private set
    var startedAt = 0L
        private set
    var pausedAt = 0L
        private set
    var pausedTotal = 0L
        private set
    var stoppedAt = 0L
        private set
    var routeId: String = ""
        private set

    private val points = ArrayList<Punto>()
    private var distance = 0.0
    private var gain = 0.0
    private var altSmooth: Double? = null
    private var maxAlt: Double? = null
    private var minAlt: Double? = null
    private var accuracy: Float? = null
    private var lastPersist = 0L

    @Volatile
    var listener: ((String) -> Unit)? = null

    data class Punto(
        val lat: Double,
        val lon: Double,
        val alt: Double?,
        val acc: Float,
        val t: Long
    )

    fun status(): String = when {
        startedAt == 0L -> "idle"
        active -> if (paused) "paused" else "recording"
        else -> "finished"
    }

    fun elapsedMs(now: Long = System.currentTimeMillis()): Long {
        if (startedAt == 0L) return 0
        val end = when {
            !active && stoppedAt > 0 -> stoppedAt
            paused && pausedAt > 0 -> pausedAt
            else -> now
        }
        return max(0L, end - startedAt - pausedTotal)
    }

    fun distanceMeters(): Double = synchronized(lock) { distance }

    fun start(context: Context, nuevoRouteId: String) {
        synchronized(lock) {
            active = true
            paused = false
            startedAt = System.currentTimeMillis()
            pausedAt = 0L
            pausedTotal = 0L
            stoppedAt = 0L
            routeId = nuevoRouteId
            points.clear()
            distance = 0.0
            gain = 0.0
            altSmooth = null
            maxAlt = null
            minAlt = null
            accuracy = null
            lastPersist = 0L
            persistLocked(context)
        }
        emit()
    }

    fun pause(context: Context) {
        synchronized(lock) {
            if (!active || paused) return
            paused = true
            pausedAt = System.currentTimeMillis()
            persistLocked(context)
        }
        emit()
    }

    fun resume(context: Context) {
        synchronized(lock) {
            if (!active || !paused) return
            val now = System.currentTimeMillis()
            pausedTotal += (now - pausedAt).coerceAtLeast(0L)
            pausedAt = 0L
            paused = false
            persistLocked(context)
        }
        emit()
    }

    /** Termina la captura pero conserva los puntos para revisarlos y guardarlos. */
    fun stop(context: Context) {
        synchronized(lock) {
            if (active && paused && pausedAt > 0) {
                pausedTotal += (System.currentTimeMillis() - pausedAt).coerceAtLeast(0L)
                pausedAt = 0L
            }
            active = false
            paused = false
            stoppedAt = System.currentTimeMillis()
            persistLocked(context)
        }
        emit()
    }

    fun reset(context: Context) {
        synchronized(lock) {
            active = false
            paused = false
            startedAt = 0L
            pausedAt = 0L
            pausedTotal = 0L
            stoppedAt = 0L
            routeId = ""
            points.clear()
            distance = 0.0
            gain = 0.0
            altSmooth = null
            maxAlt = null
            minAlt = null
            accuracy = null
            lastPersist = 0L
            context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
                .edit().remove(KEY).apply()
        }
        emit()
    }

    /** Añade una lectura GPS. Devuelve true si aportó distancia nueva. */
    fun add(lat: Double, lon: Double, alt: Double?, acc: Float, t: Long, context: Context): Boolean {
        var accepted = false
        synchronized(lock) {
            if (!active || paused) return false
            accuracy = acc

            if (points.isEmpty()) {
                if (acc > 120f) return false
                points.add(Punto(lat, lon, alt, acc, t))
                if (alt != null) {
                    altSmooth = alt
                    maxAlt = alt
                    minAlt = alt
                }
                persistLocked(context, force = true)
                accepted = true
            } else if (acc <= MAX_ACCURACY) {
                val last = points[points.size - 1]
                val d = haversine(last.lat, last.lon, lat, lon)
                val dt = ((t - last.t) / 1000.0).coerceAtLeast(0.001)
                val tooFast = d / dt > 10.0
                if (d in MIN_STEP..MAX_STEP && !tooFast) {
                    distance += d
                    val point = Punto(lat, lon, alt, acc, t)
                    points.add(point)
                    if (alt != null) {
                        val suave = altSmooth
                        if (suave == null) {
                            altSmooth = alt
                        } else {
                            val delta = alt - suave
                            if (delta > 1.5) gain += delta
                            altSmooth = suave * 0.75 + alt * 0.25
                        }
                        maxAlt = if (maxAlt == null) alt else max(maxAlt!!, alt)
                        minAlt = if (minAlt == null) alt else min(minAlt!!, alt)
                    }
                    accepted = true
                    persistLocked(context)
                }
            }
            emit()
        }
        return accepted
    }

    fun stateJson(): String {
        synchronized(lock) {
            val obj = JSONObject()
            obj.put("status", status())
            obj.put("routeId", routeId)
            obj.put("startedAt", startedAt)
            obj.put("pausedAt", pausedAt)
            obj.put("pausedTotal", pausedTotal)
            obj.put("stoppedAt", stoppedAt)
            obj.put("elapsedMs", elapsedMs())
            obj.put("distance", distance)
            obj.put("gain", gain)
            obj.put("maxAlt", maxAlt ?: JSONObject.NULL)
            obj.put("minAlt", minAlt ?: JSONObject.NULL)
            obj.put("smoothAlt", altSmooth ?: JSONObject.NULL)
            obj.put("accuracy", accuracy ?: JSONObject.NULL)
            obj.put("count", points.size)
            obj.put("last", if (points.isEmpty()) JSONObject.NULL else puntoJson(points.last()))
            return obj.toString()
        }
    }

    fun pointsJson(): String {
        synchronized(lock) {
            val arr = JSONArray()
            points.forEach { arr.put(puntoJson(it)) }
            val obj = JSONObject()
            obj.put("points", arr)
            obj.put("status", status())
            obj.put("routeId", routeId)
            obj.put("startedAt", startedAt)
            obj.put("pausedAt", pausedAt)
            obj.put("pausedTotal", pausedTotal)
            obj.put("stoppedAt", stoppedAt)
            obj.put("elapsedMs", elapsedMs())
            obj.put("distance", distance)
            obj.put("gain", gain)
            obj.put("maxAlt", maxAlt ?: JSONObject.NULL)
            obj.put("minAlt", minAlt ?: JSONObject.NULL)
            obj.put("smoothAlt", altSmooth ?: JSONObject.NULL)
            obj.put("accuracy", accuracy ?: JSONObject.NULL)
            obj.put("count", points.size)
            return obj.toString()
        }
    }

    private fun puntoJson(p: Punto): JSONObject = JSONObject().apply {
        put("lat", p.lat)
        put("lon", p.lon)
        put("alt", p.alt ?: JSONObject.NULL)
        put("acc", p.acc.toDouble())
        put("t", p.t)
    }

    private fun emit() {
        val listener = this.listener ?: return
        try {
            listener(stateJson())
        } catch (e: Exception) {
            // La WebView puede estar destruida; no interrumpas la grabación.
        }
    }

    // ================= Persistencia =================

    private fun persistLocked(context: Context, force: Boolean = false) {
        val now = System.currentTimeMillis()
        if (!force && now - lastPersist < 10_000L) return
        lastPersist = now
        val obj = JSONObject()
        obj.put("active", active)
        obj.put("paused", paused)
        obj.put("startedAt", startedAt)
        obj.put("pausedAt", pausedAt)
        obj.put("pausedTotal", pausedTotal)
        obj.put("stoppedAt", stoppedAt)
        obj.put("routeId", routeId)
        obj.put("distance", distance)
        obj.put("gain", gain)
        obj.put("altSmooth", altSmooth ?: JSONObject.NULL)
        obj.put("maxAlt", maxAlt ?: JSONObject.NULL)
        obj.put("minAlt", minAlt ?: JSONObject.NULL)
        obj.put("accuracy", accuracy ?: JSONObject.NULL)
        val arr = JSONArray()
        points.forEach { p ->
            arr.put(
                JSONArray().apply {
                    put(p.lat)
                    put(p.lon)
                    if (p.alt == null) put(JSONObject.NULL) else put(p.alt)
                    put(p.acc.toDouble())
                    put(p.t)
                }
            )
        }
        obj.put("points", arr)
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
            .edit().putString(KEY, obj.toString()).apply()
    }

    fun restore(context: Context) {
        val raw = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
            .getString(KEY, null) ?: return
        try {
            val obj = JSONObject(raw)
            synchronized(lock) {
                active = obj.optBoolean("active", false)
                paused = obj.optBoolean("paused", false)
                startedAt = obj.optLong("startedAt", 0L)
                pausedAt = obj.optLong("pausedAt", 0L)
                pausedTotal = obj.optLong("pausedTotal", 0L)
                stoppedAt = obj.optLong("stoppedAt", 0L)
                routeId = obj.optString("routeId", "")
                distance = obj.optDouble("distance", 0.0)
                gain = obj.optDouble("gain", 0.0)
                altSmooth = optDouble(obj, "altSmooth")
                maxAlt = optDouble(obj, "maxAlt")
                minAlt = optDouble(obj, "minAlt")
                accuracy = obj.optDouble("accuracy", Double.NaN).let {
                    if (it.isNaN()) null else it.toFloat()
                }
                points.clear()
                val arr = obj.optJSONArray("points") ?: JSONArray()
                for (i in 0 until arr.length()) {
                    val item = arr.optJSONArray(i) ?: continue
                    val alt = if (item.isNull(2)) null else item.optDouble(2)
                    points.add(
                        Punto(
                            item.optDouble(0),
                            item.optDouble(1),
                            alt,
                            item.optDouble(3).toFloat(),
                            item.optLong(4)
                        )
                    )
                }
                if (startedAt != 0L && active && points.isNotEmpty()) {
                    // Si el servicio murió, reanuda el reloj donde quedó.
                    lastPersist = System.currentTimeMillis()
                }
            }
        } catch (e: Exception) {
            // Sesión corrupta: empezamos de cero sin borrar el archivo hasta el próximo guardado.
        }
    }

    private fun optDouble(obj: JSONObject, key: String): Double? {
        if (!obj.has(key) || obj.isNull(key)) return null
        val value = obj.optDouble(key, Double.NaN)
        return if (value.isNaN()) null else value
    }

    private fun haversine(lat1: Double, lon1: Double, lat2: Double, lon2: Double): Double {
        val r = 6371000.0
        val dLat = Math.toRadians(lat2 - lat1)
        val dLon = Math.toRadians(lon2 - lon1)
        val a = sin(dLat / 2) * sin(dLat / 2) +
            cos(Math.toRadians(lat1)) * cos(Math.toRadians(lat2)) *
            sin(dLon / 2) * sin(dLon / 2)
        return 2 * r * asin(sqrt(a))
    }
}
