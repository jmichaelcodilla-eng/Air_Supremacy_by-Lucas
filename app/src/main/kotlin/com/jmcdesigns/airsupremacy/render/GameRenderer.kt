package com.jmcdesigns.airsupremacy.render

import android.graphics.Canvas
import android.graphics.Color
import android.graphics.LinearGradient
import android.graphics.Paint
import android.graphics.Path
import android.graphics.Shader
import com.jmcdesigns.airsupremacy.model.BiomeTheme
import com.jmcdesigns.airsupremacy.model.BossArchetype
import com.jmcdesigns.airsupremacy.model.BossEntity
import com.jmcdesigns.airsupremacy.model.Bullet
import com.jmcdesigns.airsupremacy.model.EnemyShip
import com.jmcdesigns.airsupremacy.model.FighterType
import com.jmcdesigns.airsupremacy.model.FloatingText
import com.jmcdesigns.airsupremacy.model.Particle
import com.jmcdesigns.airsupremacy.model.PowerUpEntity
import com.jmcdesigns.airsupremacy.model.PowerUpType
import com.jmcdesigns.airsupremacy.model.RemotePlayerState
import kotlin.math.abs
import kotlin.math.cos
import kotlin.math.sin

class GameRenderer {
    private val paint = Paint(Paint.ANTI_ALIAS_FLAG)
    private val textPaint = Paint(Paint.ANTI_ALIAS_FLAG)
    private val path = Path()

    fun drawBackground(canvas: Canvas, w: Float, h: Float, scrollY: Float, biome: BiomeTheme) {
        val shader = LinearGradient(
            0f, 0f, 0f, h,
            biome.skyTop, biome.skyBottom, Shader.TileMode.CLAMP
        )
        paint.shader = shader
        paint.style = Paint.Style.FILL
        canvas.drawRect(0f, 0f, w, h, paint)
        paint.shader = null

        // Parallax grid / terrain ribs
        paint.color = biome.featureColor
        paint.alpha = 42
        paint.strokeWidth = 2f
        val step = 120f
        val offset = scrollY % step
        var y = offset - step
        while (y < h + step) {
            canvas.drawLine(0f, y, w, y, paint)
            y += step
        }

        // Parallax clouds / silhouettes
        paint.alpha = 55
        for (i in 0..7) {
            val bx = ((i * 197) % w.toInt()).toFloat()
            val by = ((i * 251 + scrollY * 1.4f) % (h + 180f)) - 90f
            canvas.drawCircle(bx, by, 44f + (i % 3) * 18f, paint)
        }
        paint.alpha = 255
    }

    fun drawFighter(
        canvas: Canvas,
        x: Float,
        y: Float,
        bank: Float,
        fighter: FighterType,
        invulnTimer: Float,
        overdriveTimer: Float,
        shieldActive: Boolean,
        time: Float
    ) {
        if (invulnTimer > 0f && ((invulnTimer * 16f).toInt() % 2 == 0)) return

        canvas.save()
        canvas.translate(x, y)
        val scaleX = 1f - abs(bank) * 0.18f
        canvas.scale(scaleX, 1f)

        // Afterburner flame
        val flameLen = 22f + sin(time * 45f) * 7f
        paint.style = Paint.Style.FILL
        paint.color = if (overdriveTimer > 0f) Color.parseColor("#F59E0B") else Color.parseColor("#38BDF8")
        path.reset()
        path.moveTo(-9f, 22f)
        path.lineTo(0f, 22f + flameLen)
        path.lineTo(9f, 22f)
        path.close()
        canvas.drawPath(path, paint)

        // Swept main wings
        paint.color = fighter.primaryColor
        path.reset()
        path.moveTo(0f, -34f)
        path.lineTo(32f, 14f)
        path.lineTo(14f, 18f)
        path.lineTo(10f, 26f)
        path.lineTo(-10f, 26f)
        path.lineTo(-14f, 18f)
        path.lineTo(-32f, 14f)
        path.close()
        canvas.drawPath(path, paint)

        // Specular center fuselage
        paint.color = fighter.accentColor
        path.reset()
        path.moveTo(0f, -38f)
        path.lineTo(9f, 6f)
        path.lineTo(0f, 22f)
        path.lineTo(-9f, 6f)
        path.close()
        canvas.drawPath(path, paint)

        // Orbiting laser drones for Phantom Wraith
        if (fighter == FighterType.PHANTOM_WRAITH) {
            paint.color = Color.WHITE
            for (d in 0..1) {
                val angle = time * 4f + d * Math.PI.toFloat()
                canvas.drawCircle(cos(angle) * 44f, sin(angle) * 20f, 6f, paint)
            }
        }

        // Small glowing cockpit core hitbox
        paint.color = Color.WHITE
        canvas.drawCircle(0f, -6f, 5.5f, paint)
        paint.color = Color.parseColor("#F59E0B")
        paint.style = Paint.Style.STROKE
        paint.strokeWidth = 2f
        canvas.drawCircle(0f, -6f, 8.5f, paint)

        if (shieldActive) {
            paint.color = Color.parseColor("#10B981")
            paint.alpha = 140
            paint.strokeWidth = 4f
            canvas.drawCircle(0f, 0f, 44f, paint)
            paint.alpha = 255
        }

        canvas.restore()
        paint.style = Paint.Style.FILL
    }

    fun drawRemotePlayers(canvas: Canvas, w: Float, h: Float, remotes: Collection<RemotePlayerState>, time: Float) {
        for (rp in remotes) {
            if (!rp.alive) continue
            val fighter = FighterType.values().firstOrNull { it.id == rp.fighterId } ?: FighterType.AEGIS_RAPTOR
            val px = rp.xNorm * w
            val py = rp.yNorm * h
            canvas.save()
            paint.alpha = 190
            drawFighter(canvas, px, py, 0f, fighter, 0f, 0f, false, time)
            paint.alpha = 255
            textPaint.color = Color.WHITE
            textPaint.textSize = 24f
            textPaint.textAlign = Paint.Align.CENTER
            canvas.drawText("P${rp.slotIndex + 1} ${rp.callsign}", px, py + 48f, textPaint)
            canvas.restore()
        }
    }

    fun drawEnemy(canvas: Canvas, e: EnemyShip) {
        canvas.save()
        canvas.translate(e.x, e.y)
        paint.style = Paint.Style.FILL
        paint.color = when {
            e.hitFlash > 0f -> Color.WHITE
            e.frozenTimer > 0f -> Color.parseColor("#7DD3FC")
            e.kind == 0 -> Color.parseColor("#EF4444")
            e.kind == 1 -> Color.parseColor("#F97316")
            else -> Color.parseColor("#EC4899")
        }
        path.reset()
        path.moveTo(0f, e.radius)
        path.lineTo(e.radius, -e.radius * 0.7f)
        path.lineTo(0f, -e.radius * 0.3f)
        path.lineTo(-e.radius, -e.radius * 0.7f)
        path.close()
        canvas.drawPath(path, paint)

        paint.color = Color.parseColor("#1E293B")
        canvas.drawCircle(0f, 0f, e.radius * 0.28f, paint)
        canvas.restore()
    }

    fun drawBoss(canvas: Canvas, boss: BossEntity) {
        canvas.save()
        canvas.translate(boss.x, boss.y)
        paint.style = Paint.Style.FILL
        paint.color = when {
            boss.hitFlash > 0f -> Color.WHITE
            boss.frozenTimer > 0f -> Color.parseColor("#38BDF8")
            boss.archetype == BossArchetype.AERIAL_DREADNOUGHT -> Color.parseColor("#475569")
            boss.archetype == BossArchetype.LAND_BEHEMOTH -> Color.parseColor("#78350F")
            boss.archetype == BossArchetype.NAVAL_SUPERCARRIER -> Color.parseColor("#1E3A8A")
            else -> Color.parseColor("#4C1D95")
        }

        // Giant hull
        canvas.drawRoundRect(-130f, -55f, 130f, 55f, 18f, 18f, paint)
        paint.color = Color.parseColor("#0F172A")
        canvas.drawRoundRect(-70f, -35f, 70f, 35f, 12f, 12f, paint)

        // Glowing core
        paint.color = Color.parseColor("#F59E0B")
        canvas.drawCircle(0f, 0f, 22f, paint)

        // Destructible turrets
        for (t in boss.turrets) {
            if (t.destroyed) {
                paint.color = Color.parseColor("#1E293B")
                canvas.drawCircle(t.offsetX, t.offsetY, 14f, paint)
            } else {
                paint.color = Color.parseColor("#EF4444")
                canvas.drawCircle(t.offsetX, t.offsetY, 18f, paint)
                paint.color = Color.WHITE
                canvas.drawCircle(t.offsetX, t.offsetY, 6f, paint)
            }
        }
        canvas.restore()
    }

    fun drawBullets(canvas: Canvas, bullets: List<Bullet>) {
        paint.style = Paint.Style.FILL
        for (b in bullets) {
            if (!b.active) continue
            paint.color = b.color
            if (b.isPlayer) {
                canvas.drawRoundRect(b.x - b.radius * 0.55f, b.y - b.radius * 1.8f, b.x + b.radius * 0.55f, b.y + b.radius * 1.8f, 4f, 4f, paint)
            } else {
                canvas.drawCircle(b.x, b.y, b.radius, paint)
                paint.color = Color.parseColor("#FFEDD5")
                canvas.drawCircle(b.x, b.y, b.radius * 0.45f, paint)
            }
        }
    }

    fun drawPowerUps(canvas: Canvas, items: List<PowerUpEntity>) {
        textPaint.textAlign = Paint.Align.CENTER
        textPaint.textSize = 26f
        textPaint.isFakeBoldText = true
        for (p in items) {
            if (!p.active) continue
            val (bg, label) = when (p.type) {
                PowerUpType.POWER_P -> Color.parseColor("#00D8FF") to "P"
                PowerUpType.OVERDRIVE_F -> Color.parseColor("#A855F7") to "F"
                PowerUpType.BOMB_B -> Color.parseColor("#425236") to "B"
                PowerUpType.GOLD_COIN -> Color.parseColor("#D97706") to "$"
            }
            paint.style = Paint.Style.FILL
            paint.color = bg
            canvas.drawCircle(p.x, p.y, 20f, paint)
            paint.style = Paint.Style.STROKE
            paint.color = Color.parseColor("#E2E8F0")
            paint.strokeWidth = 3f
            canvas.drawCircle(p.x, p.y, 20f, paint)
            paint.style = Paint.Style.FILL
            textPaint.color = Color.WHITE
            canvas.drawText(label, p.x, p.y + 9f, textPaint)
        }
    }

    fun drawParticlesAndTexts(canvas: Canvas, particles: List<Particle>, texts: List<FloatingText>) {
        paint.style = Paint.Style.FILL
        for (p in particles) {
            if (!p.active) continue
            paint.color = p.color
            paint.alpha = ((p.life / p.maxLife).coerceIn(0f, 1f) * 255).toInt()
            canvas.drawCircle(p.x, p.y, p.size, paint)
        }
        paint.alpha = 255

        textPaint.textAlign = Paint.Align.CENTER
        textPaint.textSize = 28f
        for (ft in texts) {
            textPaint.color = ft.color
            textPaint.alpha = (ft.life.coerceIn(0f, 1f) * 255).toInt()
            canvas.drawText(ft.text, ft.x, ft.y, textPaint)
        }
        textPaint.alpha = 255
    }
}
