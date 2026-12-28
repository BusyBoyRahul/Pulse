package com.pulse

import android.net.Uri
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import java.io.File
import java.nio.charset.StandardCharsets
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/**
 * At-rest encryption for the sensitive bits of local storage (the mesh secret
 * key, phone numbers, trusted contacts, group keys, chat history).
 *
 * The AES-256 key is generated INSIDE the Android Keystore and is never
 * exposed to the app or to disk — even someone who copies the app's data folder
 * (a backup, a rooted shell, a lost phone's storage) only gets ciphertext.
 */
class SecureStoreModule(reactContext: ReactApplicationContext) :
    ReactContextBaseJavaModule(reactContext) {

  override fun getName(): String = "SecureStore"

  private fun key(): SecretKey {
    val ks = KeyStore.getInstance(PROVIDER).apply { load(null) }
    (ks.getKey(ALIAS, null) as? SecretKey)?.let { return it }
    val gen = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, PROVIDER)
    gen.init(
        KeyGenParameterSpec.Builder(
                ALIAS, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
            .setKeySize(256)
            .build())
    return gen.generateKey()
  }

  /** plaintext -> base64(iv || ciphertext+tag) */
  @ReactMethod
  fun encrypt(plain: String, promise: Promise) {
    try {
      val c = Cipher.getInstance(TRANSFORM)
      c.init(Cipher.ENCRYPT_MODE, key())
      val iv = c.iv
      val ct = c.doFinal(plain.toByteArray(StandardCharsets.UTF_8))
      promise.resolve(Base64.encodeToString(iv + ct, Base64.NO_WRAP))
    } catch (e: Exception) {
      promise.reject("SECURE_ENCRYPT_FAILED", e.message, e)
    }
  }

  @ReactMethod
  fun decrypt(blob: String, promise: Promise) {
    try {
      val raw = Base64.decode(blob, Base64.NO_WRAP)
      val iv = raw.copyOfRange(0, IV_LEN)
      val ct = raw.copyOfRange(IV_LEN, raw.size)
      val c = Cipher.getInstance(TRANSFORM)
      c.init(Cipher.DECRYPT_MODE, key(), GCMParameterSpec(128, iv))
      promise.resolve(String(c.doFinal(ct), StandardCharsets.UTF_8))
    } catch (e: Exception) {
      promise.reject("SECURE_DECRYPT_FAILED", e.message, e)
    }
  }

  // ---- the picture vault: encrypted files, opened straight into the cache folder --------------------------------------
  // A picture is stored as AES-GCM(iv || ciphertext || tag) in a file. Showing it never moves its bytes through JavaScript:
  // vaultOpen decrypts it into a plain file in the cache folder and gives the screen that file's short address.

  private val ctx get() = reactApplicationContext

  private fun vaultDir(): File = File(ctx.filesDir, "vault").apply { mkdirs() }

  private fun vaultFile(name: String): File? = if (PictureCache.plain(name)) File(vaultDir(), "$name.enc") else null

  private fun seal(bytes: ByteArray): ByteArray {
    val c = Cipher.getInstance(TRANSFORM)
    c.init(Cipher.ENCRYPT_MODE, key())
    return c.iv + c.doFinal(bytes)
  }

  private fun unseal(raw: ByteArray): ByteArray {
    val c = Cipher.getInstance(TRANSFORM)
    c.init(Cipher.DECRYPT_MODE, key(), GCMParameterSpec(128, raw.copyOfRange(0, IV_LEN)))
    return c.doFinal(raw.copyOfRange(IV_LEN, raw.size))
  }

  private fun writeAtomic(f: File, bytes: ByteArray) {
    val part = File(f.parentFile, f.name + ".part")
    part.writeBytes(bytes)
    if (!part.renameTo(f)) {
      part.copyTo(f, overwrite = true)
      part.delete()
    }
  }

  /** Keeps a picture (base64) encrypted in the vault. Resolves true. */
  @ReactMethod
  fun vaultPut(name: String, b64: String, promise: Promise) {
    Thread {
          try {
            val f = vaultFile(name) ?: return@Thread promise.reject("BAD_NAME", "not a plain file name")
            writeAtomic(f, seal(Base64.decode(b64, Base64.NO_WRAP)))
            PictureCache.forget(ctx, name)
            promise.resolve(true)
          } catch (e: OutOfMemoryError) {
            promise.reject("VAULT_FAILED", "not enough memory")
          } catch (e: Exception) {
            promise.reject("VAULT_FAILED", e.message, e)
          }
        }
        .start()
  }

  /** A picture's bytes as base64 (for saving, sending, forwarding), or null if it is not in the vault. */
  @ReactMethod
  fun vaultGet(name: String, promise: Promise) {
    Thread {
          try {
            val f = vaultFile(name)
            if (f == null || !f.isFile) return@Thread promise.resolve(null)
            promise.resolve(Base64.encodeToString(unseal(f.readBytes()), Base64.NO_WRAP))
          } catch (e: OutOfMemoryError) {
            promise.reject("VAULT_FAILED", "not enough memory")
          } catch (e: Exception) {
            promise.reject("VAULT_FAILED", e.message, e)
          }
        }
        .start()
  }

  /** Opens a picture for the screen: its decrypted copy in the cache folder (made if missing) as a file:// address, or null. */
  @ReactMethod
  fun vaultOpen(name: String, ext: String, promise: Promise) {
    Thread {
          try {
            val f = vaultFile(name)
            if (f == null || !f.isFile) return@Thread promise.resolve(null)
            val type = ext.filter { it.isLetterOrDigit() }.take(5).ifEmpty { "img" }
            val out = PictureCache.file(ctx, "$name.$type") ?: return@Thread promise.reject("BAD_NAME", "not a plain file name")
            if (!out.isFile || out.length() == 0L) {
              writeAtomic(out, unseal(f.readBytes()))
              PictureCache.trim(ctx, out)
            } else {
              out.setLastModified(System.currentTimeMillis())
            }
            promise.resolve(Uri.fromFile(out).toString())
          } catch (e: OutOfMemoryError) {
            promise.reject("VAULT_FAILED", "not enough memory")
          } catch (e: Exception) {
            promise.reject("VAULT_FAILED", e.message, e)
          }
        }
        .start()
  }

  /** Removes a picture from the vault and its copies from the cache folder. */
  @ReactMethod
  fun vaultDelete(name: String, promise: Promise) {
    try {
      vaultFile(name)?.delete()
      if (PictureCache.plain(name)) PictureCache.forget(ctx, name)
      promise.resolve(true)
    } catch (e: Exception) {
      promise.reject("VAULT_FAILED", e.message, e)
    }
  }

  /** The names of everything in the vault (an account that is erased takes its pictures with it). */
  @ReactMethod
  fun vaultNames(promise: Promise) {
    val out = Arguments.createArray()
    vaultDir().listFiles { x -> x.isFile && x.name.endsWith(".enc") }?.forEach { out.pushString(it.name.removeSuffix(".enc")) }
    promise.resolve(out)
  }

  companion object {
    private const val PROVIDER = "AndroidKeyStore"
    private const val ALIAS = "pulse_storage_key_v1"
    private const val TRANSFORM = "AES/GCM/NoPadding"
    private const val IV_LEN = 12
  }
}
