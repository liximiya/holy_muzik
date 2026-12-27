package io.github.liximiya.holyplayer

import android.app.Activity
import android.content.Context
import com.facebook.react.ReactActivity
import com.facebook.react.ReactActivityDelegate
import expo.modules.core.interfaces.Package
import expo.modules.core.interfaces.ReactActivityHandler
import expo.modules.core.interfaces.ReactActivityLifecycleListener

/** Lets the intro begin before anything else of the app is loaded. */
class HolyPlayerPackage : Package {
  override fun createReactActivityHandlers(activityContext: Context?): List<ReactActivityHandler> = listOf(
    object : ReactActivityHandler {
      override fun onDidCreateReactActivityDelegateNotification(activity: ReactActivity, delegate: ReactActivityDelegate?) =
        Intro.begin(activity)
    },
  )

  override fun createReactActivityLifecycleListeners(activityContext: Context?): List<ReactActivityLifecycleListener> = listOf(
    object : ReactActivityLifecycleListener {
      override fun onDestroy(activity: Activity) = Intro.end(activity)
    },
  )
}
