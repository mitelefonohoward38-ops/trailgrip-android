package com.trailgrip.app

import android.content.Context
import java.io.BufferedInputStream
import java.io.File
import java.io.FilterInputStream
import java.io.InputStream
import java.net.InetAddress
import java.net.ServerSocket
import java.net.Socket
import java.util.Locale

/**
 * Mini servidor HTTP en 127.0.0.1 que entrega los mapas PMTiles con soporte de
 * rangos (HTTP 206). Sirve los archivos incluidos en assets/maps y los
 * descargados en filesDir/maps. Solo escucha en localhost: el resto del
 * teléfono y otras apps no tienen acceso a los datos de la app de todas formas,
 * y los mapas son datos públicos de OpenStreetMap.
 *
 * El WebView no siempre propaga los encabezados Range de fetch() a
 * shouldInterceptRequest, y sin rangos la librería PMTiles se niega a pintar
 * (mapa en gris plano). Un servidor HTTP de verdad garantiza la semántica.
 */
object ServidorZonas {

    @Volatile
    private var iniciado = false

    @Volatile
    var puerto: Int = 0
        private set

    fun iniciar(contexto: Context) {
        if (iniciado) return
        synchronized(this) {
            if (iniciado) return
            val app = contexto.applicationContext
            val hilo = Thread {
                try {
                    val servidor = ServerSocket(0, 64, InetAddress.getByName("127.0.0.1"))
                    puerto = servidor.localPort
                    iniciado = true
                    while (!servidor.isClosed) {
                        val cliente = servidor.accept()
                        Thread { atender(app, cliente) }.start()
                    }
                } catch (e: Exception) {
                    // Si el servidor no arranca, el mapa offline no se podrá
                    // leer desde el WebView; la grabación sigue funcionando.
                    iniciado = false
                }
            }
            hilo.isDaemon = true
            hilo.name = "TrailGripZonas"
            hilo.start()
            // Espera breve a que el puerto esté listo.
            var intentos = 0
            while (puerto == 0 && intentos < 100) {
                Thread.sleep(20)
                intentos++
            }
        }
    }

    private class Trozo(val desde: Long, val hasta: Long) // inclusive

    private fun leerLinea(entrada: BufferedInputStream): String? {
        val sb = StringBuilder()
        while (true) {
            val b = entrada.read()
            if (b == -1) return if (sb.isEmpty()) null else sb.toString()
            if (b == 10) break // \n
            if (b != 13) sb.append(b.toChar())
        }
        return sb.toString()
    }

    private fun abrir(contexto: Context, nombre: String): Pair<InputStream, Long>? {
        val archivo = File(contexto.filesDir, "maps/$nombre")
        if (archivo.exists()) {
            return try {
                val fis = java.io.FileInputStream(archivo)
                Pair(fis, archivo.length())
            } catch (e: Exception) {
                null
            }
        }
        return try {
            val afd = contexto.assets.openFd("maps/$nombre")
            val stream = afd.createInputStream()
            Pair(stream, afd.length)
        } catch (e: Exception) {
            null
        }
    }

    /** Envuelve un stream para entregar exactamente [restante] bytes. */
    private class Limitado(origen: InputStream, private var restante: Long) : FilterInputStream(origen) {
        override fun read(): Int {
            if (restante <= 0) return -1
            val r = super.read()
            if (r >= 0) restante--
            return r
        }

        override fun read(b: ByteArray, off: Int, len: Int): Int {
            if (restante <= 0) return -1
            val n = super.read(b, off, minOf(len.toLong(), restante).toInt())
            if (n > 0) restante -= n
            return n
        }
    }

    private fun atender(contexto: Context, socket: Socket) {
        try {
            socket.tcpNoDelay = true
            val entrada = BufferedInputStream(socket.getInputStream(), 8192)
            val peticion = leerLinea(entrada) ?: return
            val partes = peticion.split(" ")
            if (partes.size < 2) return
            val ruta = partes[1]

            var rango: String? = null
            while (true) {
                val linea = leerLinea(entrada) ?: break
                if (linea.isEmpty()) break
                val dosPuntos = linea.indexOf(':')
                if (dosPuntos > 0 &&
                    linea.substring(0, dosPuntos).trim().equals("Range", ignoreCase = true)
                ) {
                    rango = linea.substring(dosPuntos + 1).trim()
                }
            }

            val nombre = ruta
                .removePrefix("/zones/")
                .substringBefore('?')
                .substringBefore('#')
            if (!nombre.matches(Regex("[a-z0-9_]+\\.pmtiles"))) {
                responder(socket, 404, "Not Found", "No encontrado".toByteArray())
                return
            }

            val abierto = abrir(contexto, nombre)
            if (abierto == null) {
                responder(socket, 404, "Not Found", "No encontrado".toByteArray())
                return
            }
            val stream = abierto.first
            val total = abierto.second

            val trozo = if (rango != null && rango.startsWith("bytes=")) {
                val partesRango = rango.removePrefix("bytes=").split("-")
                val desde = (partesRango.getOrNull(0)?.toLongOrNull() ?: 0L)
                    .coerceIn(0, (total - 1).coerceAtLeast(0))
                val pedido = partesRango.getOrNull(1)?.toLongOrNull() ?: (total - 1)
                val hasta = pedido.coerceIn(desde, (total - 1).coerceAtLeast(0))
                Trozo(desde, hasta)
            } else {
                Trozo(0, total - 1)
            }

            val longitud = trozo.hasta - trozo.desde + 1
            if (longitud <= 0) {
                responder(socket, 416, "Range Not Satisfiable", ByteArray(0))
                stream.close()
                return
            }

            val cabeceras = LinkedHashMap<String, String>()
            if (rango != null) {
                cabeceras["Content-Range"] = "bytes ${trozo.desde}-${trozo.hasta}/$total"
                responderStream(socket, 206, "Partial Content", cabeceras, stream, trozo.desde, longitud)
            } else {
                responderStream(socket, 200, "OK", cabeceras, stream, 0L, longitud)
            }
            try { stream.close() } catch (e: Exception) {}
        } catch (e: Exception) {
            // Conexión abortada por el cliente: normal al cancelar baldosas.
        } finally {
            try { socket.close() } catch (e: Exception) {}
        }
    }

    private fun responder(socket: Socket, codigo: Int, frase: String, cuerpo: ByteArray) {
        val cabeceras = mapOf(
            "Content-Type" to "text/plain; charset=utf-8",
            "Content-Length" to cuerpo.size.toString()
        )
        val salida = socket.getOutputStream()
        salida.write(cabeceraHttp(codigo, frase, cabeceras).toByteArray(Charsets.ISO_8859_1))
        salida.write(cuerpo)
        salida.flush()
    }

    private fun responderStream(
        socket: Socket,
        codigo: Int,
        frase: String,
        cabeceras: Map<String, String>,
        datos: InputStream,
        saltar: Long,
        longitud: Long
    ) {
        val salida = socket.getOutputStream()
        val cabecerasFinales = LinkedHashMap(cabeceras)
        cabecerasFinales["Content-Type"] = "application/octet-stream"
        cabecerasFinales["Content-Length"] = longitud.toString()
        cabecerasFinales["Accept-Ranges"] = "bytes"
        cabecerasFinales["Access-Control-Allow-Origin"] = "*"
        salida.write(cabeceraHttp(codigo, frase, cabecerasFinales).toByteArray(Charsets.ISO_8859_1))
        if (saltar > 0) {
            var restante = saltar
            val bufer = ByteArray(64 * 1024)
            while (restante > 0) {
                val n = datos.read(bufer, 0, minOf(bufer.size.toLong(), restante).toInt())
                if (n < 0) break
                restante -= n
            }
        }
        val limitado = Limitado(datos, longitud)
        val bufer = ByteArray(64 * 1024)
        while (true) {
            val n = limitado.read(bufer)
            if (n < 0) break
            salida.write(bufer, 0, n)
        }
        salida.flush()
    }

    private fun cabeceraHttp(codigo: Int, frase: String, cabeceras: Map<String, String>): String {
        val sb = StringBuilder()
        sb.append("HTTP/1.1 ").append(codigo).append(' ').append(frase).append("\r\n")
        for ((clave, valor) in cabeceras) {
            sb.append(clave).append(": ").append(valor).append("\r\n")
        }
        sb.append("Connection: close\r\n\r\n")
        return sb.toString()
    }
}
