package com.jmcdesigns.airsupremacy

import android.annotation.SuppressLint
import android.content.Intent
import android.graphics.Color
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.view.View
import android.view.ViewGroup
import android.webkit.JavascriptInterface
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.activity.OnBackPressedCallback
import androidx.appcompat.app.AppCompatActivity
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import androidx.webkit.WebViewAssetLoader
import kotlin.system.exitProcess

class MainActivity : AppCompatActivity() {

    private lateinit var webView: WebView
    private var isShuttingDown = false

    private inner class AndroidAppBridge {
        @JavascriptInterface
        fun exitApp() {
            runOnUiThread {
                shutdownAndExitApp()
            }
        }
    }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        WindowCompat.setDecorFitsSystemWindows(window, false)
        window.statusBarColor = Color.parseColor("#060E1B")
        window.navigationBarColor = Color.parseColor("#060E1B")
        hideSystemBars()

        val assetLoader = WebViewAssetLoader.Builder()
            .setDomain("appassets.androidplatform.net")
            .addPathHandler("/", WebViewAssetLoader.AssetsPathHandler(this))
            .build()

        webView = WebView(this).apply {
            setBackgroundColor(Color.parseColor("#060E1B"))
            setLayerType(View.LAYER_TYPE_HARDWARE, null)
            isVerticalScrollBarEnabled = false
            isHorizontalScrollBarEnabled = false
            overScrollMode = View.OVER_SCROLL_NEVER

            settings.apply {
                javaScriptEnabled = true
                domStorageEnabled = true
                mediaPlaybackRequiresUserGesture = false
                useWideViewPort = true
                loadWithOverviewMode = true
                setSupportZoom(false)
                builtInZoomControls = false
                displayZoomControls = false
                allowFileAccess = false
                allowContentAccess = false
                cacheMode = WebSettings.LOAD_DEFAULT
            }

            addJavascriptInterface(AndroidAppBridge(), "AndroidBridge")
            webChromeClient = WebChromeClient()
            webViewClient = object : WebViewClient() {
                override fun shouldInterceptRequest(
                    view: WebView,
                    request: WebResourceRequest
                ): WebResourceResponse? {
                    val response = assetLoader.shouldInterceptRequest(request.url) ?: return null
                    val path = request.url.path?.lowercase() ?: ""
                    when {
                        path.endsWith(".glb") -> response.mimeType = "model/gltf-binary"
                        path.endsWith(".gltf") -> response.mimeType = "model/gltf+json"
                        path.endsWith(".js") || path.endsWith(".mjs") -> response.mimeType = "application/javascript"
                        path.endsWith(".css") -> response.mimeType = "text/css"
                        path.endsWith(".svg") -> response.mimeType = "image/svg+xml"
                        path.endsWith(".jpg") || path.endsWith(".jpeg") -> response.mimeType = "image/jpeg"
                        path.endsWith(".png") -> response.mimeType = "image/png"
                        path.endsWith(".wasm") -> response.mimeType = "application/wasm"
                    }
                    return response
                }

                override fun shouldOverrideUrlLoading(
                    view: WebView,
                    request: WebResourceRequest
                ): Boolean {
                    val host = request.url.host ?: ""
                    if (host == "appassets.androidplatform.net") {
                        return false
                    }
                    try {
                        startActivity(Intent(Intent.ACTION_VIEW, request.url))
                    } catch (_: Exception) {
                    }
                    return true
                }
            }
        }

        setContentView(webView)
        webView.loadUrl("https://appassets.androidplatform.net/index.html")

        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                if (webView.canGoBack()) {
                    webView.goBack()
                } else {
                    shutdownAndExitApp()
                }
            }
        })
    }

    private fun shutdownAndExitApp() {
        if (isShuttingDown) return
        isShuttingDown = true
        if (::webView.isInitialized) {
            try {
                webView.stopLoading()
                webView.onPause()
                webView.pauseTimers()
                webView.removeJavascriptInterface("AndroidBridge")
                webView.loadUrl("about:blank")
                (webView.parent as? ViewGroup)?.removeView(webView)
                webView.destroy()
            } catch (_: Exception) {
            }
        }
        finishAffinity()
        finishAndRemoveTask()
        Handler(Looper.getMainLooper()).postDelayed({
            exitProcess(0)
        }, 120L)
    }

    private fun hideSystemBars() {
        val controller = WindowInsetsControllerCompat(window, window.decorView)
        controller.hide(WindowInsetsCompat.Type.systemBars())
        controller.systemBarsBehavior =
            WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
    }

    override fun onWindowFocusChanged(hasFocus: Boolean) {
        super.onWindowFocusChanged(hasFocus)
        if (hasFocus && !isShuttingDown) hideSystemBars()
    }

    override fun onResume() {
        super.onResume()
        if (!isShuttingDown && ::webView.isInitialized) {
            webView.onResume()
            webView.resumeTimers()
        }
    }

    override fun onPause() {
        if (!isShuttingDown && ::webView.isInitialized) {
            webView.onPause()
        }
        super.onPause()
    }

    override fun onDestroy() {
        if (!isShuttingDown && ::webView.isInitialized) {
            isShuttingDown = true
            try {
                (webView.parent as? ViewGroup)?.removeView(webView)
                webView.destroy()
            } catch (_: Exception) {
            }
        }
        super.onDestroy()
    }
}
