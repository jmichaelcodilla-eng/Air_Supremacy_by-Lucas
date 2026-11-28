package com.jmcdesigns.airsupremacy

import android.app.AlertDialog
import android.app.NotificationChannel
import android.app.NotificationManager
import android.content.Context
import android.graphics.Color
import android.os.Build
import android.os.Bundle
import android.view.Gravity
import android.view.View
import android.widget.Button
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.Switch
import android.widget.TextView
import android.widget.Toast
import androidx.appcompat.app.AppCompatActivity
import androidx.core.app.NotificationCompat
import com.jmcdesigns.airsupremacy.audio.SoundSynth
import com.jmcdesigns.airsupremacy.data.AppPreferences
import com.jmcdesigns.airsupremacy.engine.GameEngine
import com.jmcdesigns.airsupremacy.model.GamePhase
import com.jmcdesigns.airsupremacy.network.LanMultiplayerManager
import com.jmcdesigns.airsupremacy.ui.DashboardDialogs
import kotlin.system.exitProcess

class MainActivity : AppCompatActivity() {

    private lateinit var prefs: AppPreferences
    private lateinit var sound: SoundSynth
    private lateinit var lan: LanMultiplayerManager
    private lateinit var engine: GameEngine
    private lateinit var rootLayout: FrameLayout
    private lateinit var homeOverlay: LinearLayout
    private lateinit var loadingOverlay: LinearLayout

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        prefs = AppPreferences(this)
        prefs.recordDailyPlay()
        sound = SoundSynth()
        sound.ambientEnabled = prefs.focusMode
        sound.start()

        lan = LanMultiplayerManager(this) { src, msg ->
            prefs.appendErrorLog(src, msg)
        }

        rootLayout = FrameLayout(this)
        engine = GameEngine(
            context = this,
            prefs = prefs,
            sound = sound,
            lan = lan,
            onPausePressed = { runOnUiThread { showPauseMenu() } },
            onGameOver = { score, stage -> runOnUiThread { showGameOverMenu(score, stage) } }
        )
        engine.phase = GamePhase.TITLE

        rootLayout.addView(engine)
        homeOverlay = buildHomeOverlay()
        loadingOverlay = buildLoadingOverlay()
        rootLayout.addView(homeOverlay)
        rootLayout.addView(loadingOverlay)
        setContentView(rootLayout)

        // Transparent Game Info loading splash before revealing Hangar
        rootLayout.postDelayed({
            loadingOverlay.animate().alpha(0f).setDuration(300).withEndAction {
                loadingOverlay.visibility = View.GONE
            }.start()
        }, 1200)
    }

    private fun buildLoadingOverlay(): LinearLayout {
        return LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER
            setBackgroundColor(Color.parseColor("#070B14"))
            setPadding(48, 48, 48, 48)
            addView(TextView(context).apply {
                text = "AIR SUPREMACY BY LUCAS"
                textSize = 26f
                setTextColor(Color.WHITE)
                gravity = Gravity.CENTER
            })
            addView(TextView(context).apply {
                text = "Made by JMC Designs · 60 FPS Vertical Shmup · 6 Fighters · 30s Infinite Stages · Local Wi-Fi 5P Co-op · 100% Offline Ready"
                textSize = 14f
                setTextColor(Color.parseColor("#94A3B8"))
                gravity = Gravity.CENTER
                setPadding(0, 24, 0, 0)
            })
        }
    }

    private fun buildHomeOverlay(): LinearLayout {
        return LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER
            setBackgroundColor(Color.parseColor("#E6070B14"))
            setPadding(48, 48, 48, 48)

            addView(TextView(context).apply {
                text = "AIR SUPREMACY BY LUCAS"
                textSize = 28f
                setTextColor(Color.WHITE)
                gravity = Gravity.CENTER
            })
            addView(TextView(context).apply {
                text = "JMC Designs · High Score: ${prefs.highScore} · Streak: ${prefs.dailyStreak}d"
                textSize = 13f
                setTextColor(Color.parseColor("#FBBF24"))
                gravity = Gravity.CENTER
                setPadding(0, 8, 0, 28)
            })

            fun makeButton(label: String, action: () -> Unit): Button {
                return Button(context).apply {
                    text = label
                    setOnClickListener { action() }
                }
            }

            addView(makeButton("LAUNCH SORTIE") {
                homeOverlay.animate().alpha(0f).setDuration(220).withEndAction {
                    homeOverlay.visibility = View.GONE
                    homeOverlay.alpha = 1f
                    engine.startNewRun()
                }.start()
            })
            addView(makeButton("SELECT FIGHTER (6 JETS)") {
                DashboardDialogs.showFighterSelector(context, prefs) {}
            })
            addView(makeButton("LOCAL WI-FI SQUAD (UP TO 5P)") {
                DashboardDialogs.showLanLobby(context, lan)
            })
            addView(makeButton("STREAKS & ACHIEVEMENTS") {
                DashboardDialogs.showStreaksAndAchievements(context, prefs)
            })
            addView(makeButton("FEEDBACK & ERROR LOGS (JMC DESIGNS)") {
                DashboardDialogs.showFeedbackAndErrorLogs(context, prefs)
            })
            addView(makeButton("DONATE VIA GCASH (₱20 / ₱50 / ₱100)") {
                DashboardDialogs.showDonateGCash(context)
            })
            addView(makeButton("ABOUT (JMC LABS)") {
                DashboardDialogs.showAbout(context)
            })

            addView(Switch(context).apply {
                text = "Infinite Lives Mode"
                setTextColor(Color.WHITE)
                isChecked = prefs.infiniteLives
                setOnCheckedChangeListener { _, checked -> prefs.infiniteLives = checked }
            })
            addView(Switch(context).apply {
                text = "Virtual Joystick"
                setTextColor(Color.WHITE)
                isChecked = prefs.virtualJoystick
                setOnCheckedChangeListener { _, checked -> prefs.virtualJoystick = checked }
            })
            addView(Switch(context).apply {
                text = "HD Quality Mode (Off = SD Battery Saver)"
                setTextColor(Color.WHITE)
                isChecked = prefs.hdQuality
                setOnCheckedChangeListener { _, checked -> prefs.hdQuality = checked }
            })
            addView(Switch(context).apply {
                text = "Focus Mode & Ambient Sound"
                setTextColor(Color.WHITE)
                isChecked = prefs.focusMode
                setOnCheckedChangeListener { _, checked ->
                    prefs.focusMode = checked
                    sound.ambientEnabled = checked
                }
            })
            addView(makeButton("SEND DAILY REMINDER NOTIFICATION") {
                sendReminderNotification()
            })
            addView(makeButton("EXIT & SHUTDOWN APP") {
                shutdownCompletely()
            })
        }
    }

    private fun showPauseMenu() {
        AlertDialog.Builder(this)
            .setTitle("Sortie Paused")
            .setItems(arrayOf("Resume", "Return to Hangar", "Exit & Shutdown Completely")) { _, which ->
                when (which) {
                    0 -> engine.phase = GamePhase.PLAYING
                    1 -> {
                        engine.phase = GamePhase.TITLE
                        sound.setBossMusic(false)
                        homeOverlay.visibility = View.VISIBLE
                    }
                    2 -> shutdownCompletely()
                }
            }
            .setCancelable(false)
            .show()
    }

    private fun showGameOverMenu(score: Long, stage: Int) {
        AlertDialog.Builder(this)
            .setTitle("Mission Terminated — Stage $stage")
            .setMessage("Final Score: $score\nHigh Score: ${prefs.highScore}")
            .setPositiveButton("Play Again") { _, _ -> engine.startNewRun() }
            .setNegativeButton("Hangar") { _, _ ->
                engine.phase = GamePhase.TITLE
                homeOverlay.visibility = View.VISIBLE
            }
            .setCancelable(false)
            .show()
    }

    private fun sendReminderNotification() {
        val nm = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        val channelId = "air_supremacy_reminders"
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            nm.createNotificationChannel(
                NotificationChannel(channelId, "Sortie Reminders", NotificationManager.IMPORTANCE_DEFAULT)
            )
        }
        val notif = NotificationCompat.Builder(this, channelId)
            .setSmallIcon(R.drawable.ic_launcher_foreground)
            .setContentTitle("Air Supremacy by Lucas")
            .setContentText("Keep your ${prefs.dailyStreak}-day streak alive! Launch a 30s sortie.")
            .setAutoCancel(true)
            .build()
        nm.notify(1001, notif)
        Toast.makeText(this, "Reminder notification dispatched.", Toast.LENGTH_SHORT).show()
    }

    private fun shutdownCompletely() {
        engine.shutdownLoop()
        lan.stop()
        sound.shutdown()
        finishAndRemoveTask()
        exitProcess(0)
    }

    override fun onDestroy() {
        super.onDestroy()
        engine.shutdownLoop()
        lan.stop()
        sound.shutdown()
    }
}
