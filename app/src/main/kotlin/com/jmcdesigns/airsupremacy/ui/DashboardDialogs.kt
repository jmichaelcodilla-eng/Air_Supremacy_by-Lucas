package com.jmcdesigns.airsupremacy.ui

import android.app.AlertDialog
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.widget.ArrayAdapter
import android.widget.EditText
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import android.widget.Toast
import com.jmcdesigns.airsupremacy.R
import com.jmcdesigns.airsupremacy.data.AppPreferences
import com.jmcdesigns.airsupremacy.model.FighterType
import com.jmcdesigns.airsupremacy.network.LanMultiplayerManager

object DashboardDialogs {

    fun showFighterSelector(context: Context, prefs: AppPreferences, onSelected: () -> Unit) {
        val fighters = FighterType.values()
        val labels = fighters.map { "${it.displayName} — ${it.primaryWeapon} / Bomb: ${it.bombName}" }.toTypedArray()
        val currentIdx = fighters.indexOfFirst { it.id == prefs.selectedFighterId }.coerceAtLeast(0)
        AlertDialog.Builder(context)
            .setTitle("Select Jet Fighter")
            .setSingleChoiceItems(labels, currentIdx) { dialog, which ->
                prefs.selectedFighterId = fighters[which].id
                onSelected()
                dialog.dismiss()
            }
            .setNegativeButton("Close", null)
            .show()
    }

    fun showLanLobby(context: Context, lan: LanMultiplayerManager) {
        val options = arrayOf("Host Squad (Up to 5P)", "Join Squad (Auto-Discover LAN)", "Disconnect LAN")
        AlertDialog.Builder(context)
            .setTitle("Local Wi-Fi / LAN Squad (Port 45454)")
            .setItems(options) { _, which ->
                when (which) {
                    0 -> {
                        lan.startHost("Lucas-Squad")
                        Toast.makeText(context, "Hosting Squad on Wi-Fi Port 45454", Toast.LENGTH_SHORT).show()
                    }
                    1 -> {
                        lan.startDiscovery { hostName ->
                            lan.joinHost(hostName)
                        }
                        Toast.makeText(context, "Scanning local Wi-Fi for Squad Hosts...", Toast.LENGTH_SHORT).show()
                    }
                    2 -> {
                        lan.stop()
                        Toast.makeText(context, "LAN Disconnected", Toast.LENGTH_SHORT).show()
                    }
                }
            }
            .setNegativeButton("Close", null)
            .show()
    }

    fun showDonateGCash(context: Context) {
        val items = arrayOf("GCash ₱20", "GCash ₱50", "GCash ₱100", "Custom Amount (Copy GCash Number)")
        AlertDialog.Builder(context)
            .setTitle("Support JMC Designs via GCash")
            .setItems(items) { _, which ->
                val amount = when (which) {
                    0 -> "₱20"
                    1 -> "₱50"
                    2 -> "₱100"
                    else -> "Any Value"
                }
                val cm = context.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
                cm.setPrimaryClip(ClipData.newPlainText("GCash Number", "09272266671"))
                Toast.makeText(
                    context,
                    "GCash 09272266671 (Mary Ann Codilla) copied for $amount support!",
                    Toast.LENGTH_LONG
                ).show()
            }
            .setNegativeButton("Close", null)
            .show()
    }

    fun showStreaksAndAchievements(context: Context, prefs: AppPreferences) {
        val msg = buildString {
            appendLine("Daily Streak: ${prefs.dailyStreak} day(s)")
            appendLine("High Score: ${prefs.highScore}")
            appendLine("Highest Stage: ${prefs.maxStage}")
            appendLine("Warlords Defeated: ${prefs.bossesDefeated}")
            appendLine()
            appendLine("Unlocked Achievements: ${prefs.getAchievements().joinToString(", ").ifEmpty { "None yet" }}")
        }
        AlertDialog.Builder(context)
            .setTitle("Streaks & Tactical Achievements")
            .setMessage(msg)
            .setPositiveButton("Export Cloud Backup JSON") { _, _ ->
                val cm = context.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
                cm.setPrimaryClip(ClipData.newPlainText("Backup", prefs.exportCloudBackupJson()))
                Toast.makeText(context, "Offline backup JSON copied to clipboard.", Toast.LENGTH_SHORT).show()
            }
            .setNegativeButton("Close", null)
            .show()
    }

    fun showFeedbackAndErrorLogs(context: Context, prefs: AppPreferences) {
        val container = LinearLayout(context).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(40, 24, 40, 12)
        }
        val input = EditText(context).apply {
            hint = "Submit feedback to JMC Designs..."
        }
        val logsText = TextView(context).apply {
            val logs = prefs.getErrorLogs()
            text = if (logs.isEmpty()) "No error logs recorded." else logs.joinToString("\n") { "[${it.timestamp}] ${it.source}: ${it.message}" }
        }
        val scroll = ScrollView(context).apply { addView(logsText) }
        container.addView(input)
        container.addView(scroll)

        AlertDialog.Builder(context)
            .setTitle("JMC Designs — Feedback & Error Logs")
            .setView(container)
            .setPositiveButton("Send Feedback") { _, _ ->
                val txt = input.text.toString().trim()
                if (txt.isNotEmpty()) {
                    prefs.saveFeedback(txt)
                    Toast.makeText(context, "Feedback saved offline.", Toast.LENGTH_SHORT).show()
                }
            }
            .setNegativeButton("Close", null)
            .show()
    }

    fun showAbout(context: Context) {
        val container = LinearLayout(context).apply {
            orientation = LinearLayout.VERTICAL
            gravity = android.view.Gravity.CENTER_HORIZONTAL
            setPadding(48, 36, 48, 24)
        }
        val iconView = ImageView(context).apply {
            setImageResource(R.drawable.ic_launcher_art)
            scaleType = ImageView.ScaleType.CENTER_CROP
            layoutParams = LinearLayout.LayoutParams(240, 240).apply {
                bottomMargin = 28
            }
        }
        val titleView = TextView(context).apply {
            text = "Air Supremacy by Lucas"
            textSize = 18f
            gravity = android.view.Gravity.CENTER
            setPadding(0, 0, 0, 12)
        }
        val bodyView = TextView(context).apply {
            text = "Made by JMC Labs for Lucas. Enjoy and be bored at the same time :)"
            textSize = 14f
            gravity = android.view.Gravity.CENTER
        }
        container.addView(iconView)
        container.addView(titleView)
        container.addView(bodyView)

        AlertDialog.Builder(context)
            .setTitle("About")
            .setView(container)
            .setPositiveButton("Close", null)
            .show()
    }
}
