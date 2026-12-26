package io.github.liximiya.holyplayer

import android.content.Context
import android.content.Intent
import android.net.Uri
import androidx.annotation.DrawableRes
import androidx.annotation.StringRes
import androidx.core.content.pm.ShortcutInfoCompat
import androidx.core.content.pm.ShortcutManagerCompat
import androidx.core.graphics.drawable.IconCompat

/** What a long press on the icon of the app offers: each one is an address inside the app. */
internal object Shortcuts {
  fun offer(context: Context) {
    val all = listOf(
      shortcut(context, "stream", R.string.holy_shortcut_stream, R.drawable.holy_shortcut_stream),
      shortcut(context, "search?focus=1", R.string.holy_shortcut_search, R.drawable.holy_shortcut_search),
      shortcut(context, "library?part=songs", R.string.holy_shortcut_liked, R.drawable.holy_shortcut_liked),
    )
    ShortcutManagerCompat.setDynamicShortcuts(context, all)
  }

  private fun shortcut(context: Context, path: String, @StringRes name: Int, @DrawableRes icon: Int) =
    ShortcutInfoCompat.Builder(context, path)
      .setShortLabel(context.getString(name))
      .setIcon(IconCompat.createWithResource(context, icon))
      .setIntent(Intent(Intent.ACTION_VIEW, Uri.parse("holymuzik://$path")).setPackage(context.packageName))
      .build()
}
