package com.suscersal.rsw

import android.content.Context
import android.util.Log
import android.webkit.WebView
import java.io.File

/**
 * Rollback for hot updates. Every start of a hot patch counts as an attempt until the page
 * reports that it is alive. After MAX_TRIES unconfirmed starts the patch is dropped, its
 * version is never downloaded again, and the last confirmed one (or the APK code) is used.
 */
object OtaGuard {
    private const val MAX_TRIES = 2
    private var running: String? = null

    private fun guard(ctx: Context) = ctx.getSharedPreferences("ota_guard", Context.MODE_PRIVATE)
    private fun ota(ctx: Context) = ctx.getSharedPreferences("ota_prefs", Context.MODE_PRIVATE)
    private fun good(ctx: Context) = File(ctx.filesDir, "hotpatch_good")

    fun isBad(ctx: Context, version: String) = guard(ctx).getString("bad", null) == version

    fun beforeStart(ctx: Context, dir: File?): File? {
        running = null
        if (dir == null) return null
        return try {
            val version = ota(ctx).getString("hot_version", null) ?: return dir
            val g = guard(ctx)
            val tries = if (g.getString("tried", null) == version) g.getInt("tries", 0) else 0
            if (tries >= MAX_TRIES) {
                rollback(ctx, dir, version)
            } else {
                // commit(), not apply(): must be on disk even if the process dies right away
                g.edit().putString("tried", version).putInt("tries", tries + 1).commit()
                running = version
                dir
            }
        } catch (e: Exception) {
            Log.e("OtaGuard", "guard failed", e)
            null
        }
    }

    private fun rollback(ctx: Context, dir: File, badVersion: String): File? {
        Log.w("OtaGuard", "rolling back hot patch $badVersion")
        val g = guard(ctx)
        val goodVersion = g.getString("good", null)
        g.edit().putString("bad", badVersion).remove("tried").remove("tries").commit()
        dir.deleteRecursively()
        if (goodVersion != null && goodVersion != badVersion && good(ctx).exists()) {
            good(ctx).copyRecursively(dir, overwrite = true)
            ota(ctx).edit().putString("hot_version", goodVersion).commit()
            return dir
        }
        ota(ctx).edit().remove("hot_version").commit()
        return null
    }

    /** The server itself failed: roll back on the next start without a second try. */
    fun serverFailed(ctx: Context) {
        if (running != null) guard(ctx).edit().putInt("tries", MAX_TRIES).commit()
    }

    /** script.js sets window.rswReady on its last line; a broken page never gets there. */
    fun verify(ctx: Context, web: WebView) {
        web.postDelayed({
            web.evaluateJavascript("window.rswReady === true") { ok -> if (ok == "true") confirm(ctx) }
        }, 3000)
    }

    private fun confirm(ctx: Context) {
        val version = running ?: return
        // a newer patch may have been downloaded meanwhile: it is not tested yet
        if (ota(ctx).getString("hot_version", null) != version) return
        try {
            guard(ctx).edit().putInt("tries", 0).commit()
            if (guard(ctx).getString("good", null) != version) {
                good(ctx).deleteRecursively()
                OtaUpdater.hotpatchDir(ctx).copyRecursively(good(ctx), overwrite = true)
                guard(ctx).edit().putString("good", version).commit()
            }
        } catch (e: Exception) {
            Log.e("OtaGuard", "could not save the good copy", e)
        }
    }

    /** A new APK was installed: forget everything about old patches. */
    fun reset(ctx: Context) {
        good(ctx).deleteRecursively()
        guard(ctx).edit().clear().commit()
    }
}
