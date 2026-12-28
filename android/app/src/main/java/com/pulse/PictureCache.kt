package com.pulse

import android.content.Context
import java.io.File

/**
 * The cache folder where pictures wait as plain files for the screen to draw (Android may clear it when space is short;
 * every file here can be made again from the encrypted vault or from the app's own copy). Shared by MediaFilesModule
 * (pictures handed over as text) and SecureStoreModule (the vault).
 */
object PictureCache {
  private const val LIMIT = 300L * 1024 * 1024
  private const val KEEP = 240L * 1024 * 1024

  fun dir(ctx: Context): File = File(ctx.cacheDir, "pics").apply { mkdirs() }

  /** A plain file name only: letters, digits, dot, dash, underscore; never a path. */
  fun plain(name: String): Boolean =
      name.isNotEmpty() && name.length <= 160 && !name.startsWith(".") && name.all { it.isLetterOrDigit() || it == '.' || it == '-' || it == '_' }

  fun file(ctx: Context, name: String): File? = if (plain(name)) File(dir(ctx), name) else null

  /** Every cache copy of one picture (it may have been opened under several file types). */
  fun forget(ctx: Context, name: String) {
    dir(ctx).listFiles { f -> f.isFile && f.name.startsWith("$name.") }?.forEach { it.delete() }
  }

  /** Keeps the folder under 300 MB: past that, the oldest files go until it is 240 MB. `keep` is never removed. */
  fun trim(ctx: Context, keep: File?) {
    val all = dir(ctx).listFiles { f -> f.isFile && !f.name.endsWith(".part") } ?: return
    var total = all.sumOf { it.length() }
    if (total <= LIMIT) return
    for (f in all.sortedBy { it.lastModified() }) {
      if (total <= KEEP) break
      if (f != keep) {
        total -= f.length()
        f.delete()
      }
    }
  }
}
