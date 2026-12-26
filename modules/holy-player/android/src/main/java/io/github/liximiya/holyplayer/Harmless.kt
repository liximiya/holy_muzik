package io.github.liximiya.holyplayer

import android.util.Log

/**
 * For what only adorns the player: a picture the launcher does not take or a full disk must
 * not stop the music. Such a failure is noted in the log and forgotten.
 */
internal inline fun harmless(what: String, task: () -> Unit) {
  try {
    task()
  } catch (error: Exception) {
    Log.w("HolyPlayer", "Failed: $what", error)
  }
}
