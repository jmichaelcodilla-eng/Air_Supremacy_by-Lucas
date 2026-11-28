package com.jmcdesigns.airsupremacy.engine

import android.content.Context
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.RectF
import android.view.MotionEvent
import android.view.SurfaceHolder
import android.view.SurfaceView
import com.jmcdesigns.airsupremacy.audio.SoundSynth
import com.jmcdesigns.airsupremacy.data.AppPreferences
import com.jmcdesigns.airsupremacy.model.BiomeTheme
import com.jmcdesigns.airsupremacy.model.BossArchetype
import com.jmcdesigns.airsupremacy.model.BossEntity
import com.jmcdesigns.airsupremacy.model.BossTurret
import com.jmcdesigns.airsupremacy.model.Bullet
import com.jmcdesigns.airsupremacy.model.DifficultyTier
import com.jmcdesigns.airsupremacy.model.EnemyShip
import com.jmcdesigns.airsupremacy.model.FighterType
import com.jmcdesigns.airsupremacy.model.FloatingText
import com.jmcdesigns.airsupremacy.model.GamePhase
import com.jmcdesigns.airsupremacy.model.Particle
import com.jmcdesigns.airsupremacy.model.PowerUpEntity
import com.jmcdesigns.airsupremacy.model.PowerUpType
import com.jmcdesigns.airsupremacy.network.LanMultiplayerManager
import com.jmcdesigns.airsupremacy.render.GameRenderer
import kotlin.math.abs
import kotlin.math.atan2
import kotlin.math.cos
import kotlin.math.hypot
import kotlin.math.min
import kotlin.math.sin
import kotlin.random.Random

class GameEngine(
    context: Context,
    private val prefs: AppPreferences,
    private val sound: SoundSynth,
    private val lan: LanMultiplayerManager,
    private val onPausePressed: () -> Unit,
    private val onGameOver: (score: Long, stage: Int) -> Unit
) : SurfaceView(context), SurfaceHolder.Callback, Runnable {

    private val renderer = GameRenderer()
    private val hudPaint = Paint(Paint.ANTI_ALIAS_FLAG)
    private var gameThread: Thread? = null
    @Volatile private var running = false
    @Volatile var phase = GamePhase.PLAYING

    private var viewW = 1080f
    private var viewH = 1920f
    private var scrollY = 0f
    private var totalTime = 0f

    // Player state
    var fighter: FighterType = FighterType.values().firstOrNull { it.id == prefs.selectedFighterId } ?: FighterType.AEGIS_RAPTOR
    private var playerX = 540f
    private var playerY = 1520f
    private var playerBank = 0f
    private var weaponLevel = 1
    private var overdriveTimer = 0f
    private var bombs = 3
    private var lives = 10
    private var invulnTimer = 0f
    private var shieldTimer = 0f
    private var fireCooldown = 0f
    private var bombFlashTimer = 0f
    private var blackHoleTimer = 0f

    // Stage & Boss
    var score = 0L
    var stage = 1
    private var stageTimer = 30.0f
    private var warningTimer = 0f
    private var spawnTimer = 0f
    private var enemySeq = 0
    private var boss: BossEntity? = null

    private val bullets = mutableListOf<Bullet>()
    private val enemies = mutableListOf<EnemyShip>()
    private val powerUps = mutableListOf<PowerUpEntity>()
    private val particles = mutableListOf<Particle>()
    private val floatingTexts = mutableListOf<FloatingText>()

    // Controls
    private var lastTouchX = 0f
    private var lastTouchY = 0f
    private var dragging = false
    private var joyOriginX = 0f
    private var joyOriginY = 0f
    private var joyVecX = 0f
    private var joyVecY = 0f
    private val bombBtnRect = RectF()
    private val pauseBtnRect = RectF()

    init {
        holder.addCallback(this)
        isFocusable = true
    }

    fun startNewRun() {
        fighter = FighterType.values().firstOrNull { it.id == prefs.selectedFighterId } ?: FighterType.AEGIS_RAPTOR
        playerX = viewW * 0.5f
        playerY = viewH * 0.8f
        weaponLevel = 1
        overdriveTimer = 0f
        bombs = 3
        lives = if (prefs.infiniteLives) 999 else 10
        invulnTimer = 2f
        shieldTimer = 0f
        score = 0L
        stage = 1
        stageTimer = 30f
        warningTimer = 0f
        boss = null
        bullets.clear()
        enemies.clear()
        powerUps.clear()
        particles.clear()
        floatingTexts.clear()
        sound.setBossMusic(false)
        phase = GamePhase.PLAYING
    }

    override fun surfaceCreated(holder: SurfaceHolder) {
        running = true
        gameThread = Thread(this, "AirSupremacyLoop").apply { start() }
    }

    override fun surfaceChanged(holder: SurfaceHolder, format: Int, width: Int, height: Int) {
        viewW = width.toFloat().coerceAtLeast(1f)
        viewH = height.toFloat().coerceAtLeast(1f)
        if (playerX == 540f && playerY == 1520f) {
            playerX = viewW * 0.5f
            playerY = viewH * 0.8f
        }
        bombBtnRect.set(viewW - 180f, viewH - 220f, viewW - 36f, viewH - 76f)
        pauseBtnRect.set(viewW - 150f, 36f, viewW - 28f, 118f)
    }

    override fun surfaceDestroyed(holder: SurfaceHolder) {
        shutdownLoop()
    }

    fun shutdownLoop() {
        running = false
        try {
            gameThread?.join(200)
        } catch (_: InterruptedException) {
        }
        gameThread = null
    }

    override fun run() {
        var lastNs = System.nanoTime()
        var lanSyncTimer = 0f
        while (running) {
            val now = System.nanoTime()
            val dt = min((now - lastNs) / 1_000_000_000f, 0.05f)
            lastNs = now

            if (phase == GamePhase.PLAYING) {
                update(dt)
                lanSyncTimer += dt
                if (lan.isConnected && lanSyncTimer >= 0.033f) {
                    lanSyncTimer = 0f
                    lan.broadcastState(
                        fighter.callsign,
                        fighter.id,
                        playerX / viewW,
                        playerY / viewH,
                        score,
                        lives > 0
                    )
                }
            }

            val canvas = holder.lockCanvas()
            if (canvas != null) {
                try {
                    drawFrame(canvas)
                } finally {
                    holder.unlockCanvasAndPost(canvas)
                }
            }
            Thread.sleep(4)
        }
    }

    private fun update(dt: Float) {
        totalTime += dt
        scrollY += 220f * dt
        val tier = DifficultyTier.forStage(stage)

        // Joystick movement
        if (prefs.virtualJoystick && dragging) {
            val prevX = playerX
            playerX = (playerX + joyVecX * fighter.speed * dt).coerceIn(36f, viewW - 36f)
            playerY = (playerY + joyVecY * fighter.speed * dt).coerceIn(80f, viewH - 48f)
            playerBank = ((playerX - prevX) / (fighter.speed * dt + 1f)).coerceIn(-1f, 1f)
        } else {
            playerBank *= 0.85f
        }

        if (invulnTimer > 0f) invulnTimer -= dt
        if (shieldTimer > 0f) shieldTimer -= dt
        if (overdriveTimer > 0f) overdriveTimer -= dt
        if (bombFlashTimer > 0f) bombFlashTimer -= dt
        if (blackHoleTimer > 0f) {
            blackHoleTimer -= dt
            for (e in enemies) {
                e.x += (viewW * 0.5f - e.x) * 2.5f * dt
                e.y += (viewH * 0.35f - e.y) * 2.5f * dt
                e.hp -= 85f * dt
            }
        }

        // Auto-fire
        fireCooldown -= dt
        if (fireCooldown <= 0f) {
            firePlayerWeapons()
            fireCooldown = if (overdriveTimer > 0f) 0.085f else 0.125f
        }

        // Stage 30s timer & Boss Trigger
        if (boss == null) {
            if (warningTimer > 0f) {
                warningTimer -= dt
                if (warningTimer <= 0f) {
                    spawnBoss()
                }
            } else {
                stageTimer -= dt
                spawnTimer -= dt
                if (spawnTimer <= 0f) {
                    spawnEnemyWave(tier)
                    spawnTimer = (1.1f / tier.densityMult).coerceAtLeast(0.38f)
                }
                if (stageTimer <= 0f) {
                    stageTimer = 0f
                    warningTimer = 2.6f
                    sound.playSiren()
                }
            }
        } else {
            updateBoss(dt, tier)
        }

        updateBullets(dt)
        updateEnemies(dt, tier)
        updatePowerUps(dt)
        updateParticles(dt)
    }

    private fun firePlayerWeapons() {
        val level = if (overdriveTimer > 0f) 5 else weaponLevel
        sound.playShot()
        val tracerOrange = Color.parseColor("#FF7A00")
        val fireAmber = Color.parseColor("#FF5500")
        val electricBlue = Color.parseColor("#00D8FF")
        val spreadCount = when (fighter) {
            FighterType.KODIAK_BERSERKER -> 3 + level
            FighterType.TITAN_DEVASTATOR -> 2 + level
            else -> 1 + level
        }
        val mid = (spreadCount - 1) / 2f
        for (i in 0 until spreadCount) {
            val offset = (i - mid)
            val vx = offset * if (fighter == FighterType.KODIAK_BERSERKER) 115f else 55f
            val bulletColor = when {
                fighter == FighterType.PHANTOM_WRAITH || fighter == FighterType.KODIAK_BERSERKER ->
                    if (i % 2 == 0) electricBlue else tracerOrange
                fighter == FighterType.TITAN_DEVASTATOR ->
                    if (i % 2 == 0) fireAmber else tracerOrange
                else -> tracerOrange
            }
            bullets.add(
                Bullet(
                    x = playerX + offset * 12f,
                    y = playerY - 28f,
                    vx = vx,
                    vy = -1150f,
                    radius = if (fighter == FighterType.TITAN_DEVASTATOR) 10f else 8f,
                    damage = 16f + level * 4f,
                    color = bulletColor,
                    isPlayer = true,
                    piercing = fighter == FighterType.PHANTOM_WRAITH,
                    homing = fighter == FighterType.AEGIS_RAPTOR && (i == 0 || i == spreadCount - 1),
                    splitting = fighter == FighterType.VALKYRIE_HARRIER && level >= 3 && i == 0
                )
            )
        }
    }

    private fun spawnEnemyWave(tier: DifficultyTier) {
        val count = (1 + (stage / 3)).coerceAtMost(5)
        for (i in 0 until count) {
            val ex = Random.nextFloat() * (viewW - 120f) + 60f
            enemies.add(
                EnemyShip(
                    id = ++enemySeq,
                    x = ex,
                    y = -50f - i * 45f,
                    vx = (Random.nextFloat() - 0.5f) * 140f,
                    vy = (180f + Random.nextFloat() * 120f) * tier.bulletSpeedMult,
                    radius = 28f + (i % 2) * 8f,
                    hp = 38f * tier.hpMult,
                    maxHp = 38f * tier.hpMult,
                    kind = i % 3,
                    fireTimer = 0.9f + Random.nextFloat() * 0.8f
                )
            )
        }
    }

    private fun spawnBoss() {
        val tier = DifficultyTier.forStage(stage)
        val arch = BossArchetype.forStage(stage)
        val hp = 12000f * tier.hpMult + stage * 3500f
        val turretHp = 3000f * tier.hpMult + stage * 800f
        boss = BossEntity(
            archetype = arch,
            x = viewW * 0.5f,
            y = -120f,
            targetY = 230f,
            vx = 135f * tier.bulletSpeedMult,
            hp = hp,
            maxHp = hp,
            phaseTimer = 0f,
            patternIndex = 0,
            hitFlash = 0f,
            frozenTimer = 0f,
            turrets = mutableListOf(
                BossTurret(-88f, 18f, turretHp, turretHp, 1.0f),
                BossTurret(88f, 18f, turretHp, turretHp, 1.0f)
            )
        )
        sound.setBossMusic(true)
    }

    private fun updateBoss(dt: Float, tier: DifficultyTier) {
        val b = boss ?: return
        if (b.hitFlash > 0f) b.hitFlash -= dt
        if (b.frozenTimer > 0f) {
            b.frozenTimer -= dt
            return
        }
        if (b.y < b.targetY) {
            b.y += 140f * dt
            return
        }
        val hpRatio = (b.hp / b.maxHp).coerceIn(0f, 1f)
        val phaseSpeed = when {
            hpRatio < 0.30f -> 1.45f
            hpRatio < 0.65f -> 1.20f
            else -> 1.0f
        }
        b.x += b.vx * phaseSpeed * dt
        if (b.x < 150f || b.x > viewW - 150f) b.vx = -b.vx

        b.phaseTimer += dt
        if (b.phaseTimer >= 1.05f / (tier.densityMult.coerceAtMost(2.0f) * phaseSpeed)) {
            b.phaseTimer = 0f
            b.patternIndex = (b.patternIndex + 1) % 4
            val speed = 340f * tier.bulletSpeedMult
            when (b.patternIndex) {
                0 -> { // Orange tracer radial ring
                    val count = 12 + (stage / 2).coerceAtMost(12)
                    for (i in 0 until count) {
                        val ang = (i.toFloat() / count) * Math.PI.toFloat() * 2f
                        bullets.add(Bullet(b.x, b.y + 30f, cos(ang) * speed, sin(ang) * speed, 9f, 1f, Color.parseColor("#F59E0B"), false))
                    }
                }
                1 -> { // Aimed incendiary fire fan
                    val baseAngle = atan2(playerY - b.y, playerX - b.x)
                    for (k in -2..2) {
                        val a = baseAngle + k * 0.18f
                        bullets.add(Bullet(b.x, b.y + 20f, cos(a) * speed * 1.15f, sin(a) * speed * 1.15f, 9f, 1f, Color.parseColor("#FF5500"), false))
                    }
                }
                2 -> { // Wing turret missile volley
                    for (t in b.turrets) {
                        if (t.destroyed) continue
                        bullets.add(Bullet(b.x + t.offsetX, b.y + t.offsetY, 0f, speed * 1.1f, 10f, 1f, Color.parseColor("#FF7A00"), false))
                    }
                }
                else -> { // Electric blue laser burst
                    val baseAngle = atan2(playerY - b.y, playerX - b.x)
                    for (k in -1..1) {
                        val a = baseAngle + k * 0.22f
                        bullets.add(Bullet(b.x, b.y + 24f, cos(a) * speed * 1.25f, sin(a) * speed * 1.25f, 9f, 1f, Color.parseColor("#00D8FF"), false))
                    }
                }
            }
        }
    }

    private fun updateBullets(dt: Float) {
        val it = bullets.iterator()
        while (it.hasNext()) {
            val b = it.next()
            if (!b.active) {
                it.remove()
                continue
            }
            if (b.homing && b.isPlayer && enemies.isNotEmpty()) {
                val target = enemies.first()
                val ang = atan2(target.y - b.y, target.x - b.x)
                b.vx += cos(ang) * 1400f * dt
                b.vy += sin(ang) * 1400f * dt
            }
            val slowMult = if (!b.isPlayer && (boss?.frozenTimer ?: 0f) > 0f) 0.25f else 1f
            b.x += b.vx * dt * slowMult
            b.y += b.vy * dt * slowMult

            if (b.x < -60f || b.x > viewW + 60f || b.y < -80f || b.y > viewH + 80f) {
                it.remove()
                continue
            }

            if (b.isPlayer) {
                var consumed = false
                for (e in enemies) {
                    if (hypot(b.x - e.x, b.y - e.y) < e.radius + b.radius) {
                        e.hp -= b.damage
                        e.hitFlash = 0.08f
                        if (!b.piercing) {
                            consumed = true
                            break
                        }
                    }
                }
                val currentBoss = boss
                if (!consumed && currentBoss != null && currentBoss.y >= currentBoss.targetY - 20f) {
                    for (t in currentBoss.turrets) {
                        if (!t.destroyed && hypot(b.x - (currentBoss.x + t.offsetX), b.y - (currentBoss.y + t.offsetY)) < 24f + b.radius) {
                            t.hp -= b.damage
                            currentBoss.hitFlash = 0.06f
                            if (t.hp <= 0f) {
                                t.destroyed = true
                                score += 5000
                                spawnBurst(currentBoss.x + t.offsetX, currentBoss.y + t.offsetY, Color.parseColor("#F59E0B"), 16)
                                sound.playExplosion()
                            }
                            consumed = !b.piercing
                            break
                        }
                    }
                    if (!consumed && abs(b.x - currentBoss.x) < 120f && abs(b.y - currentBoss.y) < 55f) {
                        val turretsIntact = currentBoss.turrets.any { !it.destroyed }
                        val hullDmg = if (turretsIntact) b.damage * 0.45f else b.damage
                        currentBoss.hp -= hullDmg
                        currentBoss.hitFlash = 0.05f
                        consumed = !b.piercing
                        if (currentBoss.hp <= 0f) {
                            onBossDestroyed(currentBoss)
                        }
                    }
                }
                if (consumed) it.remove()
            } else {
                // Core hitbox check (small 6px core!)
                if (invulnTimer <= 0f && shieldTimer <= 0f && hypot(b.x - playerX, b.y - (playerY - 6f)) < 6f + b.radius * 0.65f) {
                    it.remove()
                    onPlayerHit()
                }
            }
        }
    }

    private fun onBossDestroyed(b: BossEntity) {
        sound.playExplosion()
        sound.setBossMusic(false)
        spawnBurst(b.x, b.y, Color.parseColor("#F59E0B"), 40)
        score += 25000L * stage
        floatingTexts.add(FloatingText(b.x, b.y, "+${25000L * stage}", Color.parseColor("#FBBF24")))
        prefs.bossesDefeated += 1
        prefs.unlockAchievement("boss_slayer")
        boss = null
        stage += 1
        stageTimer = 30f
        if (stage > prefs.maxStage) prefs.maxStage = stage
        powerUps.add(PowerUpEntity(b.x, b.y, 140f, PowerUpType.POWER_P))
    }

    private fun updateEnemies(dt: Float, tier: DifficultyTier) {
        val it = enemies.iterator()
        while (it.hasNext()) {
            val e = it.next()
            if (e.hp <= 0f) {
                score += 400L * stage
                sound.playExplosion()
                spawnBurst(e.x, e.y, Color.parseColor("#F97316"), 14)
                val roll = Random.nextFloat()
                when {
                    roll < 0.14f -> powerUps.add(PowerUpEntity(e.x, e.y, 160f, PowerUpType.POWER_P))
                    roll < 0.20f -> powerUps.add(PowerUpEntity(e.x, e.y, 160f, PowerUpType.OVERDRIVE_F))
                    roll < 0.25f -> powerUps.add(PowerUpEntity(e.x, e.y, 160f, PowerUpType.BOMB_B))
                    roll < 0.65f -> powerUps.add(PowerUpEntity(e.x, e.y, 175f, PowerUpType.GOLD_COIN))
                }
                it.remove()
                continue
            }
            if (e.hitFlash > 0f) e.hitFlash -= dt
            if (e.frozenTimer > 0f) {
                e.frozenTimer -= dt
                continue
            }
            e.x += e.vx * dt
            e.y += e.vy * dt
            e.fireTimer -= dt
            if (e.fireTimer <= 0f && e.y in 40f..(viewH * 0.65f)) {
                e.fireTimer = (1.8f / tier.densityMult).coerceAtLeast(0.75f)
                val ang = atan2(playerY - e.y, playerX - e.x)
                val spd = 300f * tier.bulletSpeedMult
                bullets.add(Bullet(e.x, e.y + 12f, cos(ang) * spd, sin(ang) * spd, 8f, 1f, Color.parseColor("#F43F5E"), false))
            }
            if (e.y > viewH + 70f) {
                it.remove()
            } else if (invulnTimer <= 0f && shieldTimer <= 0f && hypot(e.x - playerX, e.y - (playerY - 6f)) < e.radius * 0.7f) {
                onPlayerHit()
                e.hp = 0f
            }
        }
    }

    private fun updatePowerUps(dt: Float) {
        val it = powerUps.iterator()
        while (it.hasNext()) {
            val p = it.next()
            p.y += p.vy * dt
            if (hypot(p.x - playerX, p.y - playerY) < 42f) {
                sound.playPowerUp()
                when (p.type) {
                    PowerUpType.POWER_P -> {
                        weaponLevel = (weaponLevel + 1).coerceAtMost(4)
                        floatingTexts.add(FloatingText(p.x, p.y, "POWER LV.$weaponLevel", Color.parseColor("#EF4444")))
                    }
                    PowerUpType.OVERDRIVE_F -> {
                        overdriveTimer = 8.0f
                        floatingTexts.add(FloatingText(p.x, p.y, "MAX OVERDRIVE!", Color.parseColor("#A855F7")))
                    }
                    PowerUpType.BOMB_B -> {
                        bombs = (bombs + 1).coerceAtMost(6)
                        floatingTexts.add(FloatingText(p.x, p.y, "+1 SMART BOMB", Color.parseColor("#10B981")))
                    }
                    PowerUpType.GOLD_COIN -> {
                        val pts = if (p.y <= viewH * 0.30f) {
                            10000L
                        } else {
                            val ratio = ((p.y - viewH * 0.30f) / (viewH * 0.70f)).coerceIn(0f, 1f)
                            (10000f - ratio * 9000f).toLong().coerceIn(1000L, 10000L)
                        }
                        score += pts
                        floatingTexts.add(FloatingText(p.x, p.y, "+$pts", Color.parseColor("#FBBF24")))
                    }
                }
                it.remove()
                continue
            }
            if (p.y > viewH + 50f) it.remove()
        }
    }

    private fun updateParticles(dt: Float) {
        val pit = particles.iterator()
        while (pit.hasNext()) {
            val p = pit.next()
            p.x += p.vx * dt
            p.y += p.vy * dt
            p.life -= dt
            if (p.life <= 0f) pit.remove()
        }
        val fit = floatingTexts.iterator()
        while (fit.hasNext()) {
            val f = fit.next()
            f.y -= 45f * dt
            f.life -= dt
            if (f.life <= 0f) fit.remove()
        }
    }

    private fun onPlayerHit() {
        sound.playExplosion()
        spawnBurst(playerX, playerY, Color.WHITE, 28)
        if (prefs.infiniteLives) {
            invulnTimer = 3.0f
            weaponLevel = 1
            return
        }
        lives -= 1
        if (lives <= 0) {
            phase = GamePhase.GAME_OVER
            if (score > prefs.highScore) prefs.highScore = score
            sound.setBossMusic(false)
            post { onGameOver(score, stage) }
        } else {
            invulnTimer = 3.0f
            weaponLevel = 1
        }
    }

    fun triggerSmartBomb() {
        if (bombs <= 0 || phase != GamePhase.PLAYING) return
        bombs -= 1
        bombFlashTimer = 0.45f
        sound.playExplosion()
        bullets.removeAll { !it.isPlayer }
        when (fighter) {
            FighterType.PHANTOM_WRAITH -> {
                enemies.forEach { it.frozenTimer = 4.5f; it.hp -= 110f }
                boss?.let { it.frozenTimer = 4.5f; it.hp -= 650f }
            }
            FighterType.VALKYRIE_HARRIER -> {
                shieldTimer = 4.5f
                enemies.forEach { it.hp -= 160f }
                boss?.let { it.hp -= 750f }
            }
            FighterType.AURORA_ARCHON -> {
                blackHoleTimer = 3.0f
                boss?.let { it.hp -= 820f }
            }
            else -> {
                enemies.forEach { it.hp -= 200f }
                boss?.let {
                    it.hp -= 900f
                    if (it.hp <= 0f) onBossDestroyed(it)
                }
            }
        }
    }

    private fun spawnBurst(x: Float, y: Float, color: Int, count: Int) {
        for (i in 0 until count) {
            val ang = Random.nextFloat() * Math.PI.toFloat() * 2f
            val spd = 80f + Random.nextFloat() * 280f
            particles.add(Particle(x, y, cos(ang) * spd, sin(ang) * spd, 0.45f, 0.45f, 5f + Random.nextFloat() * 5f, color))
        }
    }

    private fun drawFrame(canvas: Canvas) {
        val biome = BiomeTheme.forStage(stage)
        renderer.drawBackground(canvas, viewW, viewH, scrollY, biome)
        renderer.drawPowerUps(canvas, powerUps)
        renderer.drawBullets(canvas, bullets)
        for (e in enemies) renderer.drawEnemy(canvas, e)
        boss?.let { renderer.drawBoss(canvas, it) }
        renderer.drawRemotePlayers(canvas, viewW, viewH, lan.remotePlayers.values, totalTime)
        renderer.drawFighter(canvas, playerX, playerY, playerBank, fighter, invulnTimer, overdriveTimer, shieldTimer > 0f, totalTime)
        renderer.drawParticlesAndTexts(canvas, particles, floatingTexts)

        if (bombFlashTimer > 0f) {
            hudPaint.color = fighter.primaryColor
            hudPaint.alpha = ((bombFlashTimer / 0.45f) * 110).toInt()
            canvas.drawRect(0f, 0f, viewW, viewH, hudPaint)
            hudPaint.alpha = 255
        }

        drawHud(canvas)
    }

    private fun drawHud(canvas: Canvas) {
        hudPaint.color = Color.WHITE
        hudPaint.textSize = 38f
        hudPaint.isFakeBoldText = true
        hudPaint.textAlign = Paint.Align.LEFT
        canvas.drawText("SCORE ${score}", 32f, 64f, hudPaint)

        hudPaint.textSize = 26f
        hudPaint.color = Color.parseColor("#94A3B8")
        val lifeLabel = if (prefs.infiniteLives) "INF LIVES" else "LIVES $lives"
        canvas.drawText("STAGE $stage · $lifeLabel · LV.$weaponLevel", 32f, 102f, hudPaint)

        if (!prefs.focusMode) {
            hudPaint.textAlign = Paint.Align.CENTER
            hudPaint.textSize = 44f
            hudPaint.color = if (boss != null) Color.parseColor("#EF4444") else Color.parseColor("#FBBF24")
            val timerText = if (boss != null) "BOSS" else String.format("%.1fs", stageTimer.coerceAtLeast(0f))
            canvas.drawText(timerText, viewW * 0.5f, 70f, hudPaint)
        }

        boss?.let { b ->
            val barW = viewW * 0.65f
            val left = (viewW - barW) * 0.5f
            hudPaint.color = Color.parseColor("#1E293B")
            canvas.drawRoundRect(left, 124f, left + barW, 144f, 8f, 8f, hudPaint)
            hudPaint.color = Color.parseColor("#EF4444")
            val ratio = (b.hp / b.maxHp).coerceIn(0f, 1f)
            canvas.drawRoundRect(left, 124f, left + barW * ratio, 144f, 8f, 8f, hudPaint)
        }

        if (warningTimer > 0f && ((warningTimer * 6f).toInt() % 2 == 0)) {
            val ranks = arrayOf("SUPREME WARLORD", "GRAND MARSHAL", "GENERAL", "OVERLORD")
            val names = arrayOf("KAELEN", "VANCE", "IRONCLAD", "KORVUS", "DRAVEN")
            val alertCallsign = "${ranks[stage % ranks.size]} ${names[(stage * 3) % names.size]}"
            hudPaint.color = Color.parseColor("#EF4444")
            hudPaint.textAlign = Paint.Align.CENTER
            hudPaint.textSize = 40f
            canvas.drawText("WARNING! $alertCallsign APPROACHING", viewW * 0.5f, viewH * 0.35f, hudPaint)
        }

        // Tactile Bomb & Pause buttons
        hudPaint.color = Color.parseColor("#F59E0B")
        canvas.drawCircle(bombBtnRect.centerX(), bombBtnRect.centerY(), 64f, hudPaint)
        hudPaint.color = Color.parseColor("#0F172A")
        hudPaint.textAlign = Paint.Align.CENTER
        hudPaint.textSize = 28f
        canvas.drawText("BOMB ($bombs)", bombBtnRect.centerX(), bombBtnRect.centerY() + 10f, hudPaint)

        hudPaint.color = Color.parseColor("#1E293B")
        canvas.drawRoundRect(pauseBtnRect, 14f, 14f, hudPaint)
        hudPaint.color = Color.WHITE
        hudPaint.textSize = 26f
        canvas.drawText("PAUSE", pauseBtnRect.centerX(), pauseBtnRect.centerY() + 9f, hudPaint)
    }

    override fun onTouchEvent(event: MotionEvent): Boolean {
        val tx = event.x
        val ty = event.y
        when (event.actionMasked) {
            MotionEvent.ACTION_DOWN -> {
                if (pauseBtnRect.contains(tx, ty)) {
                    phase = GamePhase.PAUSED
                    onPausePressed()
                    return true
                }
                if (bombBtnRect.contains(tx, ty)) {
                    triggerSmartBomb()
                    return true
                }
                dragging = true
                lastTouchX = tx
                lastTouchY = ty
                joyOriginX = tx
                joyOriginY = ty
                joyVecX = 0f
                joyVecY = 0f
            }
            MotionEvent.ACTION_MOVE -> {
                if (dragging) {
                    if (prefs.virtualJoystick) {
                        val dx = tx - joyOriginX
                        val dy = ty - joyOriginY
                        val dist = hypot(dx, dy).coerceAtLeast(1f)
                        val clamped = dist.coerceAtMost(90f) / 90f
                        joyVecX = (dx / dist) * clamped
                        joyVecY = (dy / dist) * clamped
                    } else {
                        val dx = tx - lastTouchX
                        val dy = ty - lastTouchY
                        playerX = (playerX + dx).coerceIn(36f, viewW - 36f)
                        playerY = (playerY + dy).coerceIn(80f, viewH - 48f)
                        playerBank = (dx / 18f).coerceIn(-1f, 1f)
                        lastTouchX = tx
                        lastTouchY = ty
                    }
                }
            }
            MotionEvent.ACTION_UP, MotionEvent.ACTION_CANCEL -> {
                dragging = false
                joyVecX = 0f
                joyVecY = 0f
            }
        }
        return true
    }
}
