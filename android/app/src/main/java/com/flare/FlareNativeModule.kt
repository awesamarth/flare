package com.flare

import android.app.Activity
import android.bluetooth.BluetoothAdapter
import android.bluetooth.BluetoothManager
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.os.BatteryManager
import android.util.Base64
import com.facebook.react.ReactPackage
import com.facebook.react.bridge.ActivityEventListener
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.uimanager.ViewManager
import java.io.File

/**
 * Small platform helpers Flare needs and no lean library covers:
 * battery state for the mesh SDK, and saving an image to a file the map can load.
 */
class FlareNativeModule(context: ReactApplicationContext) :
  ReactContextBaseJavaModule(context), ActivityEventListener {
  override fun getName() = "FlareNative"

  private var bluetoothPromise: Promise? = null

  init {
    context.addActivityEventListener(this)
  }

  /**
   * Shows the system "Flare wants to turn on Bluetooth" dialog. Resolves true
   * if Bluetooth is on or the user allowed it. (The mesh SDK's own
   * requestEnableBluetooth needs an Activity and only gets the app context
   * from React Native, so it never shows the dialog.)
   */
  @ReactMethod
  fun requestEnableBluetooth(promise: Promise) {
    val adapter =
      (reactApplicationContext.getSystemService(Context.BLUETOOTH_SERVICE) as? BluetoothManager)
        ?.adapter
    if (adapter == null) {
      promise.resolve(false)
      return
    }
    if (adapter.isEnabled) {
      promise.resolve(true)
      return
    }
    val activity = reactApplicationContext.currentActivity
    if (activity == null) {
      promise.resolve(false)
      return
    }
    bluetoothPromise?.resolve(false)
    bluetoothPromise = promise
    try {
      @Suppress("DEPRECATION")
      activity.startActivityForResult(
        Intent(BluetoothAdapter.ACTION_REQUEST_ENABLE),
        REQUEST_ENABLE_BT,
      )
    } catch (e: Exception) {
      bluetoothPromise = null
      promise.resolve(false)
    }
  }

  @ReactMethod
  fun isBluetoothOn(promise: Promise) {
    val adapter =
      (reactApplicationContext.getSystemService(Context.BLUETOOTH_SERVICE) as? BluetoothManager)
        ?.adapter
    promise.resolve(adapter?.isEnabled == true)
  }

  override fun onActivityResult(activity: Activity, requestCode: Int, resultCode: Int, data: Intent?) {
    if (requestCode == REQUEST_ENABLE_BT) {
      bluetoothPromise?.resolve(resultCode == Activity.RESULT_OK)
      bluetoothPromise = null
    }
  }

  override fun onNewIntent(intent: Intent) {}

  @ReactMethod
  fun getBattery(promise: Promise) {
    // Sticky broadcast: returns the last battery status without registering a receiver.
    val status = reactApplicationContext.registerReceiver(
      null,
      IntentFilter(Intent.ACTION_BATTERY_CHANGED),
    )
    val level = status?.getIntExtra(BatteryManager.EXTRA_LEVEL, -1) ?: -1
    val scale = status?.getIntExtra(BatteryManager.EXTRA_SCALE, -1) ?: -1
    val plugged = status?.getIntExtra(BatteryManager.EXTRA_PLUGGED, 0) ?: 0
    val result = Arguments.createMap()
    result.putDouble("level", if (level >= 0 && scale > 0) level * 100.0 / scale else -1.0)
    result.putBoolean("charging", plugged != 0)
    promise.resolve(result)
  }

  /** Writes base64 bytes to the app's private files dir; resolves a file:// URL. */
  @ReactMethod
  fun writeFile(name: String, base64: String, promise: Promise) {
    if (!SAFE_NAME.matches(name)) {
      promise.reject("invalid_name", "File name must be letters, digits, dot, dash or underscore.")
      return
    }
    try {
      val dir = File(reactApplicationContext.filesDir, "flare").apply { mkdirs() }
      val file = File(dir, name)
      file.writeBytes(Base64.decode(base64, Base64.DEFAULT))
      // file:///… — MapLibre rejects the single-slash form File.toURI() gives.
      promise.resolve("file://" + file.absolutePath)
    } catch (e: Exception) {
      promise.reject("write_failed", e.message, e)
    }
  }

  @ReactMethod
  fun deleteFile(name: String, promise: Promise) {
    if (!SAFE_NAME.matches(name)) {
      promise.resolve(false)
      return
    }
    promise.resolve(File(File(reactApplicationContext.filesDir, "flare"), name).delete())
  }

  companion object {
    private val SAFE_NAME = Regex("^[A-Za-z0-9._-]{1,128}$")
    private const val REQUEST_ENABLE_BT = 4201
  }
}

class FlareNativePackage : ReactPackage {
  override fun createNativeModules(context: ReactApplicationContext): List<NativeModule> =
    listOf(FlareNativeModule(context))

  override fun createViewManagers(context: ReactApplicationContext): List<ViewManager<*, *>> =
    emptyList()
}
