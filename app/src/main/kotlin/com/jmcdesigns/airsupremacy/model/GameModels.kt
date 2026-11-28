package com.jmcdesigns.airsupremacy.model

import android.graphics.Color

enum class FighterType(
    val id: String,
    val displayName: String,
    val callsign: String,
    val primaryColor: Int,
    val accentColor: Int,
    val primaryWeapon: String,
    val subWeapon: String,
    val bombName: String,
    val speed: Float
) {
    AEGIS_RAPTOR(
        id = "vx99",
        displayName = "VX-99 Aegis Raptor",
        callsign = "RAPTOR-1",
        primaryColor = Color.parseColor("#22D3EE"),
        accentColor = Color.parseColor("#E0F2FE"),
        primaryWeapon = "Twin Railguns",
        subWeapon = "Homing Micro-Missiles",
        bombName = "Vertical Orbital Ion Lance",
        speed = 680f
    ),
    TITAN_DEVASTATOR(
        id = "a24",
        displayName = "A-24 Titan Devastator",
        callsign = "TITAN-2",
        primaryColor = Color.parseColor("#EF4444"),
        accentColor = Color.parseColor("#F59E0B"),
        primaryWeapon = "Heavy Spread Autocannons",
        subWeapon = "Napalm Ground Bombs",
        bombName = "Full-Screen Carpet Barrage",
        speed = 560f
    ),
    PHANTOM_WRAITH(
        id = "xf04",
        displayName = "XF-04 Phantom Wraith",
        callsign = "WRAITH-3",
        primaryColor = Color.parseColor("#A855F7"),
        accentColor = Color.parseColor("#F8FAFC"),
        primaryWeapon = "Piercing Laser Beams",
        subWeapon = "Orbiting Laser Drones",
        bombName = "Chrono-Stasis Time Freeze",
        speed = 650f
    ),
    KODIAK_BERSERKER(
        id = "su57x",
        displayName = "SU-57X Kodiak Berserker",
        callsign = "KODIAK-4",
        primaryColor = Color.parseColor("#38BDF8"),
        accentColor = Color.parseColor("#BAE6FD"),
        primaryWeapon = "7-Way Plasma Spread",
        subWeapon = "Chain-Lightning Bolts",
        bombName = "EMP Shockwave Ring",
        speed = 620f
    ),
    VALKYRIE_HARRIER(
        id = "fa38",
        displayName = "F/A-38 Valkyrie Harrier",
        callsign = "VALKYRIE-5",
        primaryColor = Color.parseColor("#10B981"),
        accentColor = Color.parseColor("#1E3A8A"),
        primaryWeapon = "High-Speed Pulse Bolts",
        subWeapon = "Splitting Heavy Torpedoes",
        bombName = "Team Shield & Laser Sweep",
        speed = 660f
    ),
    AURORA_ARCHON(
        id = "sr91",
        displayName = "SR-91 Aurora Archon",
        callsign = "ARCHON-6",
        primaryColor = Color.parseColor("#FBBF24"),
        accentColor = Color.parseColor("#1E293B"),
        primaryWeapon = "Harmonic Wave Beams",
        subWeapon = "Lingering Plasma Orbs",
        bombName = "Singularity Black Hole",
        speed = 640f
    )
}

enum class DifficultyTier(val label: String, val bulletSpeedMult: Float, val densityMult: Float, val hpMult: Float) {
    RECRUIT("Recruit (Stages 1–5)", 1.0f, 1.0f, 1.0f),
    VETERAN("Veteran (Stages 6–10)", 1.22f, 1.25f, 1.4f),
    ACE("Ace (Stages 11–15)", 1.45f, 1.5f, 1.9f),
    NIGHTMARE("Nightmare (Stages 16–20)", 1.7f, 1.8f, 2.5f),
    SUPREME_CHAOS("Supreme Chaos (21+)", 2.0f, 2.2f, 3.2f);

    companion object {
        fun forStage(stage: Int): DifficultyTier = when {
            stage <= 5 -> RECRUIT
            stage <= 10 -> VETERAN
            stage <= 15 -> ACE
            stage <= 20 -> NIGHTMARE
            else -> SUPREME_CHAOS
        }
    }
}

enum class BiomeTheme(
    val title: String,
    val skyTop: Int,
    val skyBottom: Int,
    val featureColor: Int
) {
    MEGACITY("Megacity Skyline", Color.parseColor("#070B19"), Color.parseColor("#131D3B"), Color.parseColor("#38BDF8")),
    OCEAN_FLEET("Ocean Carrier Fleet", Color.parseColor("#061726"), Color.parseColor("#0C3554"), Color.parseColor("#22D3EE")),
    DESERT_CANYON("Desert Canyon", Color.parseColor("#23150E"), Color.parseColor("#4B2816"), Color.parseColor("#F59E0B")),
    ARCTIC_FORTRESS("Arctic Fortress", Color.parseColor("#0C1A2A"), Color.parseColor("#1F3B57"), Color.parseColor("#BAE6FD")),
    ORBITAL_ELEVATOR("Orbital Space Elevator", Color.parseColor("#0B0F24"), Color.parseColor("#1B284F"), Color.parseColor("#818CF8")),
    DEEP_NEBULA("Deep Space Nebula", Color.parseColor("#05030E"), Color.parseColor("#1E0B36"), Color.parseColor("#C084FC"));

    companion object {
        fun forStage(stage: Int): BiomeTheme = values()[(stage - 1).coerceAtLeast(0) % values().size]
    }
}

enum class BossArchetype(val title: String) {
    AERIAL_DREADNOUGHT("Aerial Dreadnought"),
    LAND_BEHEMOTH("Colossal Land Behemoth"),
    NAVAL_SUPERCARRIER("Naval Super-Carrier"),
    ORBITAL_SATELLITE("Orbital War Satellite");

    companion object {
        fun forStage(stage: Int): BossArchetype = values()[(stage - 1).coerceAtLeast(0) % values().size]
    }
}

enum class PowerUpType {
    POWER_P,
    OVERDRIVE_F,
    BOMB_B,
    GOLD_COIN
}

enum class GamePhase {
    LOADING,
    TITLE,
    PLAYING,
    PAUSED,
    GAME_OVER
}

data class Bullet(
    var x: Float,
    var y: Float,
    var vx: Float,
    var vy: Float,
    var radius: Float,
    var damage: Float,
    var color: Int,
    var isPlayer: Boolean,
    var piercing: Boolean = false,
    var homing: Boolean = false,
    var splitting: Boolean = false,
    var lingeringTime: Float = 0f,
    var active: Boolean = true
)

data class EnemyShip(
    var id: Int,
    var x: Float,
    var y: Float,
    var vx: Float,
    var vy: Float,
    var radius: Float,
    var hp: Float,
    var maxHp: Float,
    var kind: Int,
    var fireTimer: Float,
    var hitFlash: Float = 0f,
    var frozenTimer: Float = 0f,
    var active: Boolean = true
)

data class BossTurret(
    var offsetX: Float,
    var offsetY: Float,
    var hp: Float,
    var maxHp: Float,
    var fireTimer: Float,
    var destroyed: Boolean = false
)

data class BossEntity(
    var archetype: BossArchetype,
    var x: Float,
    var y: Float,
    var targetY: Float,
    var vx: Float,
    var hp: Float,
    var maxHp: Float,
    var phaseTimer: Float,
    var patternIndex: Int,
    var hitFlash: Float,
    var frozenTimer: Float,
    val turrets: MutableList<BossTurret>
)

data class PowerUpEntity(
    var x: Float,
    var y: Float,
    var vy: Float,
    var type: PowerUpType,
    var active: Boolean = true
)

data class Particle(
    var x: Float,
    var y: Float,
    var vx: Float,
    var vy: Float,
    var life: Float,
    var maxLife: Float,
    var size: Float,
    var color: Int,
    var active: Boolean = true
)

data class FloatingText(
    var x: Float,
    var y: Float,
    var text: String,
    var color: Int,
    var life: Float = 0.9f
)

data class RemotePlayerState(
    val slotIndex: Int,
    var callsign: String,
    var fighterId: String,
    var xNorm: Float,
    var yNorm: Float,
    var score: Long,
    var alive: Boolean,
    var lastSeenMs: Long
)

data class ErrorLogEntry(
    val timestamp: String,
    val source: String,
    val message: String
)
