package com.jmcdesigns.airsupremacy.data

import android.content.Context
import com.jmcdesigns.airsupremacy.model.ErrorLogEntry
import org.json.JSONArray
import org.json.JSONObject
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

class AppPreferences(context: Context) {
    private val prefs = context.getSharedPreferences("air_supremacy_prefs", Context.MODE_PRIVATE)

    var selectedFighterId: String
        get() = prefs.getString("fighter_id", "vx99") ?: "vx99"
        set(value) = prefs.edit().putString("fighter_id", value).apply()

    var infiniteLives: Boolean
        get() = prefs.getBoolean("infinite_lives", false)
        set(value) = prefs.edit().putBoolean("infinite_lives", value).apply()

    var virtualJoystick: Boolean
        get() = prefs.getBoolean("virtual_joystick", false)
        set(value) = prefs.edit().putBoolean("virtual_joystick", value).apply()

    var darkMode: Boolean
        get() = prefs.getBoolean("dark_mode", true)
        set(value) = prefs.edit().putBoolean("dark_mode", value).apply()

    var focusMode: Boolean
        get() = prefs.getBoolean("focus_mode", false)
        set(value) = prefs.edit().putBoolean("focus_mode", value).apply()

    var hdQuality: Boolean
        get() = prefs.getBoolean("hd_quality", true)
        set(value) = prefs.edit().putBoolean("hd_quality", value).apply()

    var remindersEnabled: Boolean
        get() = prefs.getBoolean("reminders_enabled", false)
        set(value) = prefs.edit().putBoolean("reminders_enabled", value).apply()

    var highScore: Long
        get() = prefs.getLong("high_score", 0L)
        set(value) = prefs.edit().putLong("high_score", value).apply()

    var maxStage: Int
        get() = prefs.getInt("max_stage", 1)
        set(value) = prefs.edit().putInt("max_stage", value).apply()

    var bossesDefeated: Int
        get() = prefs.getInt("bosses_defeated", 0)
        set(value) = prefs.edit().putInt("bosses_defeated", value).apply()

    var dailyStreak: Int
        get() = prefs.getInt("daily_streak", 1)
        set(value) = prefs.edit().putInt("daily_streak", value).apply()

    fun recordDailyPlay() {
        val today = SimpleDateFormat("yyyy-MM-dd", Locale.US).format(Date())
        val lastDay = prefs.getString("last_play_day", "") ?: ""
        if (lastDay != today) {
            val nextStreak = if (lastDay.isEmpty()) 1 else dailyStreak + 1
            prefs.edit()
                .putString("last_play_day", today)
                .putInt("daily_streak", nextStreak)
                .apply()
        }
    }

    fun unlockAchievement(key: String) {
        val set = prefs.getStringSet("achievements", emptySet())?.toMutableSet() ?: mutableSetOf()
        set.add(key)
        prefs.edit().putStringSet("achievements", set).apply()
    }

    fun getAchievements(): Set<String> =
        prefs.getStringSet("achievements", emptySet()) ?: emptySet()

    fun appendErrorLog(source: String, message: String) {
        val logs = getErrorLogs().toMutableList()
        val ts = SimpleDateFormat("HH:mm:ss", Locale.US).format(Date())
        logs.add(0, ErrorLogEntry(ts, source, message))
        val trimmed = logs.take(40)
        val arr = JSONArray()
        trimmed.forEach {
            arr.put(JSONObject().apply {
                put("ts", it.timestamp)
                put("src", it.source)
                put("msg", it.message)
            })
        }
        prefs.edit().putString("error_logs", arr.toString()).apply()
    }

    fun getErrorLogs(): List<ErrorLogEntry> {
        val raw = prefs.getString("error_logs", "[]") ?: "[]"
        val arr = JSONArray(raw)
        val out = mutableListOf<ErrorLogEntry>()
        for (i in 0 until arr.length()) {
            val obj = arr.getJSONObject(i)
            out.add(ErrorLogEntry(obj.optString("ts"), obj.optString("src"), obj.optString("msg")))
        }
        return out
    }

    fun saveFeedback(text: String) {
        val existing = prefs.getString("feedback_list", "") ?: ""
        val ts = SimpleDateFormat("yyyy-MM-dd HH:mm", Locale.US).format(Date())
        val updated = "[$ts] $text\n$existing"
        prefs.edit().putString("feedback_list", updated.take(4000)).apply()
    }

    fun exportCloudBackupJson(): String {
        return JSONObject().apply {
            put("studio", "JMC Designs")
            put("highScore", highScore)
            put("maxStage", maxStage)
            put("bossesDefeated", bossesDefeated)
            put("dailyStreak", dailyStreak)
            put("selectedFighterId", selectedFighterId)
            put("achievements", JSONArray(getAchievements().toList()))
        }.toString(2)
    }
}
