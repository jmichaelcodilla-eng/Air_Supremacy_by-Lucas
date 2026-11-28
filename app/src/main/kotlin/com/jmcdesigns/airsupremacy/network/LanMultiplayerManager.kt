package com.jmcdesigns.airsupremacy.network

import android.content.Context
import android.net.nsd.NsdManager
import android.net.nsd.NsdServiceInfo
import android.net.wifi.WifiManager
import com.jmcdesigns.airsupremacy.model.RemotePlayerState
import java.net.DatagramPacket
import java.net.DatagramSocket
import java.net.InetAddress
import java.util.concurrent.ConcurrentHashMap
import kotlin.concurrent.thread

class LanMultiplayerManager(
    private val context: Context,
    private val onError: (String, String) -> Unit
) {
    companion object {
        const val LAN_PORT = 45454
        const val SERVICE_TYPE = "_airsupremacy._udp."
        const val MAX_PLAYERS = 5
    }

    private val nsdManager = context.getSystemService(Context.NSD_SERVICE) as NsdManager
    private var multicastLock: WifiManager.MulticastLock? = null
    private var registrationListener: NsdManager.RegistrationListener? = null
    private var discoveryListener: NsdManager.DiscoveryListener? = null

    @Volatile var isHosting = false
    @Volatile var isConnected = false
    @Volatile var localSlotIndex = 0
    @Volatile var hostAddress: InetAddress? = null
    @Volatile private var running = false

    private var socket: DatagramSocket? = null
    val remotePlayers = ConcurrentHashMap<Int, RemotePlayerState>()
    val discoveredHosts = ConcurrentHashMap<String, InetAddress>()

    fun startHost(roomName: String) {
        stop()
        acquireMulticastLock()
        isHosting = true
        isConnected = true
        localSlotIndex = 0
        running = true
        openUdpLoop()
        registerNsdService(roomName)
    }

    fun startDiscovery(onHostFound: (String) -> Unit) {
        stop()
        acquireMulticastLock()
        running = true
        openUdpLoop()

        discoveryListener = object : NsdManager.DiscoveryListener {
            override fun onDiscoveryStarted(regType: String) {}
            override fun onServiceFound(service: NsdServiceInfo) {
                if (service.serviceType == SERVICE_TYPE) {
                    nsdManager.resolveService(service, object : NsdManager.ResolveListener {
                        override fun onResolveFailed(serviceInfo: NsdServiceInfo, errorCode: Int) {
                            onError("LAN_NSD", "Resolve failed: $errorCode")
                        }

                        override fun onServiceResolved(serviceInfo: NsdServiceInfo) {
                            val host = serviceInfo.host ?: return
                            discoveredHosts[serviceInfo.serviceName] = host
                            onHostFound(serviceInfo.serviceName)
                        }
                    })
                }
            }

            override fun onServiceLost(service: NsdServiceInfo) {
                discoveredHosts.remove(service.serviceName)
            }

            override fun onDiscoveryStopped(serviceType: String) {}
            override fun onStartDiscoveryFailed(serviceType: String, errorCode: Int) {
                onError("LAN_NSD", "Discovery failed: $errorCode")
            }

            override fun onStopDiscoveryFailed(serviceType: String, errorCode: Int) {}
        }
        try {
            nsdManager.discoverServices(SERVICE_TYPE, NsdManager.PROTOCOL_DNS_SD, discoveryListener)
        } catch (e: Exception) {
            onError("LAN_NSD", e.message ?: "NSD discover exception")
        }
    }

    fun joinHost(name: String): Boolean {
        val addr = discoveredHosts[name] ?: return false
        hostAddress = addr
        localSlotIndex = ((System.currentTimeMillis() % (MAX_PLAYERS - 1)) + 1).toInt()
        isHosting = false
        isConnected = true
        return true
    }

    fun broadcastState(callsign: String, fighterId: String, xNorm: Float, yNorm: Float, score: Long, alive: Boolean) {
        if (!running || !isConnected) return
        val payload = "STATE|$localSlotIndex|$callsign|$fighterId|$xNorm|$yNorm|$score|$alive"
        val bytes = payload.toByteArray(Charsets.UTF_8)
        thread(start = true) {
            try {
                val target = if (isHosting) InetAddress.getByName("255.255.255.255") else (hostAddress ?: return@thread)
                val packet = DatagramPacket(bytes, bytes.size, target, LAN_PORT)
                socket?.send(packet)
            } catch (_: Exception) {
            }
        }
    }

    private fun openUdpLoop() {
        thread(start = true, name = "AirSupremacyLanUdp") {
            try {
                val s = DatagramSocket(LAN_PORT)
                s.broadcast = true
                socket = s
                val buf = ByteArray(512)
                while (running) {
                    val packet = DatagramPacket(buf, buf.size)
                    s.receive(packet)
                    val msg = String(packet.data, 0, packet.length, Charsets.UTF_8)
                    parsePacket(msg, packet.address)
                }
            } catch (e: Exception) {
                if (running) onError("LAN_UDP", e.message ?: "UDP socket error")
            }
        }
    }

    private fun parsePacket(msg: String, sender: InetAddress) {
        val parts = msg.split("|")
        if (parts.size >= 8 && parts[0] == "STATE") {
            val slot = parts[1].toIntOrNull() ?: return
            if (slot == localSlotIndex || slot !in 0 until MAX_PLAYERS) return
            remotePlayers[slot] = RemotePlayerState(
                slotIndex = slot,
                callsign = parts[2],
                fighterId = parts[3],
                xNorm = parts[4].toFloatOrNull() ?: 0.5f,
                yNorm = parts[5].toFloatOrNull() ?: 0.8f,
                score = parts[6].toLongOrNull() ?: 0L,
                alive = parts[7].toBooleanStrictOrNull() ?: true,
                lastSeenMs = System.currentTimeMillis()
            )
            if (isHosting && hostAddress == null) {
                hostAddress = sender
            }
        }
    }

    private fun registerNsdService(roomName: String) {
        val info = NsdServiceInfo().apply {
            serviceName = roomName
            serviceType = SERVICE_TYPE
            port = LAN_PORT
        }
        registrationListener = object : NsdManager.RegistrationListener {
            override fun onServiceRegistered(nsdServiceInfo: NsdServiceInfo) {}
            override fun onRegistrationFailed(serviceInfo: NsdServiceInfo, errorCode: Int) {
                onError("LAN_NSD", "Host registration failed: $errorCode")
            }
            override fun onServiceUnregistered(arg0: NsdServiceInfo) {}
            override fun onUnregistrationFailed(serviceInfo: NsdServiceInfo, errorCode: Int) {}
        }
        try {
            nsdManager.registerService(info, NsdManager.PROTOCOL_DNS_SD, registrationListener)
        } catch (e: Exception) {
            onError("LAN_NSD", e.message ?: "Register failed")
        }
    }

    private fun acquireMulticastLock() {
        val wifi = context.applicationContext.getSystemService(Context.WIFI_SERVICE) as? WifiManager
        multicastLock = wifi?.createMulticastLock("AirSupremacyLanLock")?.apply {
            setReferenceCounted(true)
            acquire()
        }
    }

    fun stop() {
        running = false
        isHosting = false
        isConnected = false
        try {
            registrationListener?.let { nsdManager.unregisterService(it) }
        } catch (_: Exception) {
        }
        try {
            discoveryListener?.let { nsdManager.stopServiceDiscovery(it) }
        } catch (_: Exception) {
        }
        registrationListener = null
        discoveryListener = null
        socket?.close()
        socket = null
        try {
            if (multicastLock?.isHeld == true) multicastLock?.release()
        } catch (_: Exception) {
        }
        remotePlayers.clear()
        discoveredHosts.clear()
    }
}
