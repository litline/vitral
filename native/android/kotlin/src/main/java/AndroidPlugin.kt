package dev.xuty.vitral.android

import android.Manifest
import android.app.Activity
import android.app.DownloadManager
import android.content.ActivityNotFoundException
import android.content.Intent
import android.graphics.drawable.GradientDrawable
import android.net.ConnectivityManager
import android.net.InetAddresses
import android.net.LinkProperties
import android.net.Network
import android.net.Uri
import android.os.Build
import android.view.View
import android.webkit.CookieManager
import android.webkit.WebView
import androidx.activity.result.ActivityResult
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.IntentCompat
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import app.tauri.PermissionState
import app.tauri.annotation.ActivityCallback
import app.tauri.annotation.Command
import app.tauri.annotation.InvokeArg
import app.tauri.annotation.Permission
import app.tauri.annotation.PermissionCallback
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Channel
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSArray
import app.tauri.plugin.JSObject
import app.tauri.plugin.Plugin
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.Executors

@InvokeArg
class ListenArgs {
    lateinit var events: Channel
}

@InvokeArg
class PickArgs {
    var folder = false
}

@InvokeArg
class ThemeArgs {
    var dark = false
}

@InvokeArg
class PrepareArgs {
    var addresses: List<String> = listOf()
}

@InvokeArg
class PlaceArgs {
    lateinit var place: String
    var write = false
}

@InvokeArg
class PlacesArgs {
    var places: List<String> = listOf()
}

@InvokeArg
class CreateArgs {
    lateinit var name: String
}

@InvokeArg
class Notice {
    lateinit var title: String
    lateinit var text: String

    /** From 0 to 100. Without it, everything has ended */
    var percent: Int? = null
}

@InvokeArg
class BackgroundArgs {
    var notice: Notice? = null
}

/** What Rust asks Android for (`native/android/src/lib.rs`). The page never calls it */
@TauriPlugin(
    permissions = [
        Permission(strings = [Manifest.permission.POST_NOTIFICATIONS], alias = AndroidPlugin.NOTICES),
        Permission(strings = [AndroidPlugin.LOCAL_NETWORK], alias = AndroidPlugin.NEAR),
        Permission(strings = [Manifest.permission.ACCESS_MEDIA_LOCATION], alias = AndroidPlugin.ORIGINALS),
    ],
)
class AndroidPlugin(private val activity: Activity) : Plugin(activity) {
    private val files = Files(activity.contentResolver)

    /** Commands arrive in the thread that draws, and asking other applications for their files can take seconds */
    private val workers = Executors.newFixedThreadPool(4)
    private var web: WebView? = null
    private var events: Channel? = null
    @Volatile
    private var seen = true

    /** Whoever says no does not want to be asked again and again */
    private val asked = ConcurrentHashMap.newKeySet<String>()

    /** What happened before there was somebody to listen */
    private val waiting = mutableListOf<JSObject>()

    override fun load(webView: WebView) {
        web = webView
        stayInside(activity.findViewById(android.R.id.content))
        paint(activity.resources.configuration.isNightModeActive)
        activity.getSystemService(ConnectivityManager::class.java).registerDefaultNetworkCallback(networks)
        // After turning the screen or coming back, it is the same one again
        if (activity.intent.flags and Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY == 0) {
            attend(activity.intent)
        }
    }

    override fun onNewIntent(intent: Intent) = attend(intent)

    override fun onResume(activity: AppCompatActivity) {
        seen = true
    }

    override fun onPause(activity: AppCompatActivity) {
        seen = false
        // Closing the app from the list of recent ones does not wait for anybody
        CookieManager.getInstance().flush()

        // Tauri stops the page here, and the page is who moves the transfers
        if (TransferJob.wanted) {
            web?.onResume()
        }
    }

    override fun onDestroy(activity: AppCompatActivity) {
        activity.getSystemService(ConnectivityManager::class.java).unregisterNetworkCallback(networks)
        TransferJob.end(activity)
    }

    @Command
    fun listen(invoke: Invoke) {
        val listener = invoke.parseArgs(ListenArgs::class.java).events

        synchronized(waiting) {
            events = listener
            waiting.forEach(listener::send)
            waiting.clear()
        }
        invoke.resolve()
    }

    /** With the window of Android for files: it reaches everything, also other applications, without any permission */
    @Command
    fun pick(invoke: Invoke) {
        val intent = if (invoke.parseArgs(PickArgs::class.java).folder) {
            Intent(Intent.ACTION_OPEN_DOCUMENT_TREE)
        } else {
            Intent(Intent.ACTION_OPEN_DOCUMENT)
                .addCategory(Intent.CATEGORY_OPENABLE)
                .setType("*/*")
                .putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true)
        }

        startActivityForResult(invoke, intent, "picked")
    }

    @ActivityCallback
    fun picked(invoke: Invoke, result: ActivityResult) {
        val chosen = result.data?.takeIf { result.resultCode == Activity.RESULT_OK }?.let(::placesOf)

        workers.execute {
            chosen?.forEach(files::remember)
            invoke.resolve(JSObject().put("places", chosen?.let(::toArray)))
        }
    }

    /** Without permission, Android takes the location out of the photos before giving them, and they would not be the same */
    @Command
    fun list(invoke: Invoke) {
        val places = invoke.parseArgs(PlacesArgs::class.java).places

        workers.execute {
            val missing = if (places.any { files.isMedia(Uri.parse(it)) }) missing(ORIGINALS) else listOf()

            if (missing.isEmpty()) {
                listed(invoke)
            } else {
                activity.runOnUiThread { ask(missing, invoke, "listed") }
            }
        }
    }

    @PermissionCallback
    fun listed(invoke: Invoke) = work(invoke) {
        val found = invoke.parseArgs(PlacesArgs::class.java).places.flatMap { files.list(Uri.parse(it)) }

        JSObject().put("files", JSArray(found))
    }

    /** Rust closes it */
    @Command
    fun open(invoke: Invoke) = work(invoke) {
        val args = invoke.parseArgs(PlaceArgs::class.java)

        JSObject().put("descriptor", files.open(Uri.parse(args.place), args.write))
    }

    @Command
    fun create(invoke: Invoke) = work(invoke) {
        JSObject().put("place", files.create(invoke.parseArgs(CreateArgs::class.java).name).toString())
    }

    @Command
    fun finish(invoke: Invoke) = work(invoke) {
        JSObject().put("name", files.finish(Uri.parse(invoke.parseArgs(PlaceArgs::class.java).place)))
    }

    @Command
    fun delete(invoke: Invoke) = work(invoke) {
        files.delete(Uri.parse(invoke.parseArgs(PlaceArgs::class.java).place))
        JSObject()
    }

    @Command
    fun forget(invoke: Invoke) = work(invoke) {
        invoke.parseArgs(PlacesArgs::class.java).places.forEach { files.forget(Uri.parse(it)) }
        JSObject()
    }

    @Command
    fun show(invoke: Invoke) {
        val place = Uri.parse(invoke.parseArgs(PlaceArgs::class.java).place)
        val view = Intent(Intent.ACTION_VIEW)
            .setDataAndType(place, activity.contentResolver.getType(place))
            .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)

        try {
            activity.startActivity(view)
        } catch (_: ActivityNotFoundException) {
            // Nobody opens this kind of file: at least, where it is
            activity.startActivity(Intent(DownloadManager.ACTION_VIEW_DOWNLOADS))
        }

        invoke.resolve()
    }

    @Command
    fun background(invoke: Invoke) {
        val notice = invoke.parseArgs(BackgroundArgs::class.java).notice

        if (notice?.percent == null) {
            TransferJob.end(activity)

            // Whoever is looking already sees it
            if (notice != null && !activity.hasWindowFocus()) {
                TransferJob.tell(activity, notice)
            }
        } else {
            TransferJob.keep(activity, notice)
        }

        invoke.resolve()
    }

    @Command
    fun theme(invoke: Invoke) {
        paint(invoke.parseArgs(ThemeArgs::class.java).dark)
        invoke.resolve()
    }

    /**
     * Android only shows one question at a time, so everything is asked here. Transfers also go on without it: without the
     * notice, or through a relay
     */
    @Command
    fun prepare(invoke: Invoke) {
        val addresses = invoke.parseArgs(PrepareArgs::class.java).addresses
        val near = Build.VERSION.SDK_INT >= 37 && addresses.any(::isNear)
        val missing = if (near) missing(NOTICES, NEAR) else missing(NOTICES)

        if (missing.isEmpty()) {
            invoke.resolve()
        } else {
            ask(missing, invoke, "prepared")
        }
    }

    @PermissionCallback
    fun prepared(invoke: Invoke) = invoke.resolve()

    /** Of these permissions, the ones to ask for. Behind another application there is nobody to answer */
    private fun missing(vararg permissions: String) =
        permissions.filter { seen && it !in asked && getPermissionState(it) != PermissionState.GRANTED }

    private fun ask(permissions: List<String>, invoke: Invoke, then: String) {
        asked += permissions
        requestPermissionForAliases(permissions.toTypedArray(), invoke, then)
    }

    /** In the same network as the phone, without any router in the middle */
    private fun isNear(address: String): Boolean {
        val networks = activity.getSystemService(ConnectivityManager::class.java)
        val routes = networks.getLinkProperties(networks.activeNetwork)?.routes.orEmpty()

        return InetAddresses.isNumericAddress(address) && InetAddresses.parseNumericAddress(address).let { place ->
            routes.any { !it.isDefaultRoute && !it.hasGateway() && it.matches(place) }
        }
    }

    private fun attend(intent: Intent) {
        when (intent.action) {
            Intent.ACTION_VIEW -> intent.data?.takeIf { it.scheme == SCHEME && it.isHierarchical }?.getQueryParameter("code")?.let {
                tell(JSObject().put("event", "login").put("code", it))
            }
            Intent.ACTION_SEND, Intent.ACTION_SEND_MULTIPLE -> {
                // Another application could ask for the files of this one, and see where they are uploaded
                val places = sharedIn(intent).filter { it.scheme == "content" && it.authority?.startsWith(SCHEME) != true }

                if (places.isNotEmpty()) {
                    tell(JSObject().put("event", "shared").put("places", toArray(places)))
                }
            }
        }
    }

    private fun tell(event: JSObject) = synchronized(waiting) {
        events?.send(event) ?: waiting.add(event)
    }

    private fun work(invoke: Invoke, action: () -> JSObject) = workers.execute {
        try {
            invoke.resolve(action())
        } catch (error: Exception) {
            // Files are of other applications: anything can happen
            invoke.reject(error.toString())
        }
    }

    /** Behind the bars of the system, the same as in the page */
    private fun paint(dark: Boolean) {
        val (top, bottom) = if (dark) DARK else LIGHT
        val window = activity.window

        window.setBackgroundDrawable(
            GradientDrawable(GradientDrawable.Orientation.TOP_BOTTOM, intArrayOf(top.toInt(), bottom.toInt())),
        )
        WindowCompat.getInsetsController(window, window.decorView).apply {
            isAppearanceLightStatusBars = !dark
            isAppearanceLightNavigationBars = !dark
        }
    }

    /** Android draws the bars and the keyboard over the app: the page does not go under them */
    private fun stayInside(content: View) {
        ViewCompat.setOnApplyWindowInsetsListener(content) { view, insets ->
            val bars = insets.getInsets(
                WindowInsetsCompat.Type.systemBars() or
                    WindowInsetsCompat.Type.displayCutout() or
                    WindowInsetsCompat.Type.ime(),
            )

            view.setPadding(bars.left, bars.top, bars.right, bars.bottom)
            WindowInsetsCompat.CONSUMED
        }
    }

    /** iroh can not know it by itself in Android */
    private val networks = object : ConnectivityManager.NetworkCallback() {
        override fun onLinkPropertiesChanged(network: Network, properties: LinkProperties) =
            synchronized(waiting) {
                // Before listening there is no connection to move
                events?.send(JSObject().put("event", "network"))
                Unit
            }
    }

    companion object {
        const val NOTICES = "notices"
        const val NEAR = "near"
        const val ORIGINALS = "originals"

        /** Its name is not in Android until the 17 */
        const val LOCAL_NETWORK = "android.permission.ACCESS_LOCAL_NETWORK"
        private const val SCHEME = "dev.xuty.vitral"

        /** Top and bottom of the page (`src/styles`) */
        private val LIGHT = 0xFFF3FCFE to 0xFFE0E9F1
        private val DARK = 0xFF273B4A to 0xFF1D2732

        private fun placesOf(intent: Intent): List<Uri> {
            val many = intent.clipData?.let { data -> (0 until data.itemCount).mapNotNull { data.getItemAt(it).uri } }

            return many ?: listOfNotNull(intent.data)
        }

        private fun sharedIn(intent: Intent): List<Uri> =
            if (intent.action == Intent.ACTION_SEND) {
                listOfNotNull(IntentCompat.getParcelableExtra(intent, Intent.EXTRA_STREAM, Uri::class.java))
            } else {
                IntentCompat.getParcelableArrayListExtra(intent, Intent.EXTRA_STREAM, Uri::class.java).orEmpty()
            }

        private fun toArray(places: List<Uri>) = JSArray(places.map(Uri::toString))
    }
}
