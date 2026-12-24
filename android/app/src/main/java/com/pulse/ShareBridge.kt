package com.pulse

import android.content.ContentResolver
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.OpenableColumns

/**
 * Pictures and sticker pack files shared into Pulse from other apps (Android's Share menu, or a file opened with Pulse).
 * MainActivity hands every incoming intent to fromIntent(); the items wait here until JavaScript asks for them with
 * MediaFiles.takeShared(). If Pulse is already running, onArrive tells the module so it can wake JavaScript up.
 */
object ShareBridge {
  private const val MAX_ITEMS = 20

  /** File endings of a sticker pack (Pulse's own, WhatsApp's) or a plain zip of pictures. */
  private val PACK_ENDINGS = arrayOf(".pulsestickers", ".wastickers", ".zip")

  /** One thing that was shared. `name` is the file's name for a pack file, empty for a picture. */
  data class Item(val uri: String, val mime: String, val name: String)

  private val pending = ArrayList<Item>()

  /** Called on the main thread when new items arrived. Set by MediaFilesModule. */
  @Volatile var onArrive: (() -> Unit)? = null

  /**
   * Collects what a SEND / SEND_MULTIPLE / VIEW intent brings: pictures, and sticker pack files (.pulsestickers,
   * .wastickers, .zip). Anything else is ignored, and so is anything that is not a content:// address (a file:// address
   * could point into Pulse's own private folder). `ownPackage` is used to refuse addresses served by Pulse itself.
   */
  fun fromIntent(intent: Intent?, resolver: ContentResolver? = null, ownPackage: String? = null) {
    if (intent == null) return
    val action = intent.action
    val viewing = action == Intent.ACTION_VIEW
    if (action != Intent.ACTION_SEND && action != Intent.ACTION_SEND_MULTIPLE && !viewing) return
    // Android re-delivers the old launch intent when an app comes back from recents: not a new share.
    if ((intent.flags and Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) != 0) return

    val intentMime = intent.type
    val uris = ArrayList<Uri>()
    try {
      if (viewing) {
        val d = intent.data
        if (d != null && d.scheme == "content") {
          uris.add(d)
          // Consumed: a re-created activity must not add the same file again. (Links like pulse://… are left alone.)
          intent.data = null
        }
      } else if (action == Intent.ACTION_SEND) {
        val one =
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
              intent.getParcelableExtra(Intent.EXTRA_STREAM, Uri::class.java)
            } else {
              @Suppress("DEPRECATION") intent.getParcelableExtra<Uri>(Intent.EXTRA_STREAM)
            }
        if (one != null) uris.add(one)
      } else {
        val many =
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
              intent.getParcelableArrayListExtra(Intent.EXTRA_STREAM, Uri::class.java)
            } else {
              @Suppress("DEPRECATION") intent.getParcelableArrayListExtra<Uri>(Intent.EXTRA_STREAM)
            }
        if (many != null) uris.addAll(many)
      }
      // Consumed: a re-created activity must not add the same items again.
      if (!viewing) intent.removeExtra(Intent.EXTRA_STREAM)
    } catch (_: Exception) {
      return
    }

    val seen = HashSet<String>()
    val found = ArrayList<Item>()
    for (u in uris) {
      if (found.size >= MAX_ITEMS) break
      if (u.scheme != "content") continue
      if (ownPackage != null && u.authority?.startsWith(ownPackage) == true) continue
      val text = u.toString()
      if (!seen.add(text)) continue
      // A file opened with Pulse (VIEW) is only ever a pack file, never a picture.
      val picture = if (viewing) null else mimeOf(u, intentMime, resolver)
      if (picture != null) {
        found.add(Item(text, picture, ""))
        continue
      }
      val name = displayName(u, resolver)
      if (!isPackName(name)) continue
      found.add(Item(text, fileMime(u, intentMime, resolver), name))
    }
    if (found.isEmpty()) return

    synchronized(pending) {
      for (item in found) {
        if (pending.size >= MAX_ITEMS) break
        if (pending.none { it.uri == item.uri }) pending.add(item)
      }
    }
    onArrive?.invoke()
  }

  /** An image mime for this address, or null if it is not a picture. */
  private fun mimeOf(uri: Uri, intentMime: String?, resolver: ContentResolver?): String? {
    val real =
        try {
          resolver?.getType(uri)
        } catch (_: Exception) {
          null
        }
    if (!real.isNullOrEmpty() && real != "application/octet-stream") {
      return if (real.startsWith("image/")) real else null
    }
    if (!intentMime.isNullOrEmpty() && intentMime.startsWith("image/")) return intentMime
    return null
  }

  /** The file's name as the sharing app calls it, or the last part of its address; "" if there is none. */
  private fun displayName(uri: Uri, resolver: ContentResolver?): String {
    var name: String? = null
    try {
      resolver?.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { c ->
        if (c.moveToFirst() && !c.isNull(0)) name = c.getString(0)
      }
    } catch (_: Exception) {}
    if (name.isNullOrEmpty()) name = uri.lastPathSegment
    return name ?: ""
  }

  private fun isPackName(name: String): Boolean {
    val lower = name.lowercase()
    return PACK_ENDINGS.any { lower.endsWith(it) }
  }

  /** The type Android reports for a pack file, else the intent's, else a plain binary. */
  private fun fileMime(uri: Uri, intentMime: String?, resolver: ContentResolver?): String {
    val real =
        try {
          resolver?.getType(uri)
        } catch (_: Exception) {
          null
        }
    if (!real.isNullOrEmpty()) return real
    if (!intentMime.isNullOrEmpty() && intentMime != "*/*") return intentMime
    return "application/octet-stream"
  }

  /** Hands over everything that is waiting, and forgets it. */
  fun take(): List<Item> =
      synchronized(pending) {
        val out = ArrayList(pending)
        pending.clear()
        out
      }
}
