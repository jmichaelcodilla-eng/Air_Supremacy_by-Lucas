package com.jmcdesigns.airsupremacy.audio

import android.media.AudioAttributes
import android.media.AudioFormat
import android.media.AudioTrack
import kotlin.concurrent.thread
import kotlin.math.PI
import kotlin.math.sin
import kotlin.random.Random

class SoundSynth {
    private val sampleRate = 22050
    @Volatile var muted: Boolean = false
    @Volatile var ambientEnabled: Boolean = false
    @Volatile private var running = false
    @Volatile private var bossMusicActive = false
    private var bgmThread: Thread? = null
    private var audioTrack: AudioTrack? = null

    fun start() {
        if (running) return
        running = true
        val minBuf = AudioTrack.getMinBufferSize(
            sampleRate,
            AudioFormat.CHANNEL_OUT_MONO,
            AudioFormat.ENCODING_PCM_16BIT
        ).coerceAtLeast(2048)

        audioTrack = AudioTrack.Builder()
            .setAudioAttributes(
                AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_GAME)
                    .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                    .build()
            )
            .setAudioFormat(
                AudioFormat.Builder()
                    .setEncoding(AudioFormat.ENCODING_PCM_16BIT)
                    .setSampleRate(sampleRate)
                    .setChannelMask(AudioFormat.CHANNEL_OUT_MONO)
                    .build()
            )
            .setBufferSizeInBytes(minBuf * 2)
            .setTransferMode(AudioTrack.MODE_STREAM)
            .build()

        audioTrack?.play()

        bgmThread = thread(start = true, name = "AirSupremacySynth") {
            val frameSamples = 512
            val buffer = ShortArray(frameSamples)
            var phase = 0.0
            var bassPhase = 0.0
            var step = 0
            var tickCounter = 0

            val bossNotes = doubleArrayOf(110.0, 110.0, 130.81, 146.83, 110.0, 164.81, 146.83, 130.81)

            while (running) {
                if (muted) {
                    buffer.fill(0)
                    audioTrack?.write(buffer, 0, frameSamples)
                    Thread.sleep(20)
                    continue
                }

                for (i in 0 until frameSamples) {
                    var sample = 0.0
                    if (ambientEnabled) {
                        val drone = sin(phase * 2.0 * PI * 98.0 / sampleRate) * 0.05 +
                            sin(phase * 2.0 * PI * 147.0 / sampleRate) * 0.03
                        sample += drone
                    }
                    if (bossMusicActive) {
                        val freq = bossNotes[step % bossNotes.size]
                        val sq = if (sin(bassPhase * 2.0 * PI * freq / sampleRate) > 0) 0.08 else -0.08
                        sample += sq
                    }
                    sample += pendingMixSample()
                    val clamped = (sample.coerceIn(-0.95, 0.95) * Short.MAX_VALUE).toInt().toShort()
                    buffer[i] = clamped
                    phase += 1.0
                    bassPhase += 1.0
                }

                tickCounter++
                if (tickCounter % 6 == 0) {
                    step++
                }
                audioTrack?.write(buffer, 0, frameSamples)
            }
        }
    }

    @Volatile private var sfxKind = 0
    @Volatile private var sfxFramesRemaining = 0
    private var sfxPhase = 0.0

    @Synchronized
    private fun pendingMixSample(): Double {
        if (sfxFramesRemaining <= 0) return 0.0
        sfxFramesRemaining--
        sfxPhase += 1.0
        return when (sfxKind) {
            1 -> { // Laser shot
                val env = sfxFramesRemaining / 900.0
                val freq = 880.0 - (900 - sfxFramesRemaining) * 0.55
                sin(sfxPhase * 2.0 * PI * freq / sampleRate) * 0.14 * env
            }
            2 -> { // Explosion
                val env = sfxFramesRemaining / 3500.0
                (Random.nextDouble() * 2.0 - 1.0) * 0.25 * env
            }
            3 -> { // Power-up / coin chime
                val env = sfxFramesRemaining / 2200.0
                val freq = if (sfxFramesRemaining > 1100) 660.0 else 990.0
                sin(sfxPhase * 2.0 * PI * freq / sampleRate) * 0.18 * env
            }
            4 -> { // Warning siren
                val sweep = 440.0 + sin(sfxPhase * 0.008) * 210.0
                sin(sfxPhase * 2.0 * PI * sweep / sampleRate) * 0.22
            }
            else -> 0.0
        }
    }

    fun playShot() {
        if (muted) return
        sfxKind = 1
        sfxFramesRemaining = 700
        sfxPhase = 0.0
    }

    fun playExplosion() {
        if (muted) return
        sfxKind = 2
        sfxFramesRemaining = 3200
        sfxPhase = 0.0
    }

    fun playPowerUp() {
        if (muted) return
        sfxKind = 3
        sfxFramesRemaining = 2200
        sfxPhase = 0.0
    }

    fun playSiren() {
        if (muted) return
        sfxKind = 4
        sfxFramesRemaining = 18000
        sfxPhase = 0.0
    }

    fun setBossMusic(active: Boolean) {
        bossMusicActive = active
    }

    fun shutdown() {
        running = false
        try {
            bgmThread?.join(150)
        } catch (_: InterruptedException) {
        }
        bgmThread = null
        try {
            audioTrack?.pause()
            audioTrack?.flush()
            audioTrack?.stop()
            audioTrack?.release()
        } catch (_: IllegalStateException) {
        }
        audioTrack = null
    }
}
