package io.github.liximiya.holyplayer

import android.content.Context
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities

/** Tells when the phone has reached the internet again after a time without it. */
internal class InternetWatch(private val context: Context, private val onReturn: () -> Unit) :
  ConnectivityManager.NetworkCallback() {
  @Volatile private var isReached = context.hasInternet()

  fun start() = context.connectivity.registerDefaultNetworkCallback(this)

  fun stop() = context.connectivity.unregisterNetworkCallback(this)

  override fun onCapabilitiesChanged(network: Network, capabilities: NetworkCapabilities) {
    val wasReached = isReached
    isReached = capabilities.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED)
    if (isReached && !wasReached) onReturn()
  }

  override fun onLost(network: Network) {
    isReached = false
  }
}
