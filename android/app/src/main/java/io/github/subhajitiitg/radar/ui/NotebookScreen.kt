package io.github.subhajitiitg.radar.ui

import android.annotation.SuppressLint
import android.app.Activity
import android.content.Intent
import android.net.Uri
import android.provider.MediaStore
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.viewinterop.AndroidView
import androidx.core.content.FileProvider
import org.json.JSONObject
import java.io.File

private const val SITE = "https://subhajitiitg.github.io/arxiv_radar/"

/**
 * The notebook is the website's own Notebook page, shown inside the app so it is the same everywhere.
 * The owner key is handed to the page through localStorage on a blank same-origin page first,
 * so the owner does not log in twice. Photos come from the camera or files through the page's file inputs.
 */
@SuppressLint("SetJavaScriptEnabled")
@Composable
fun NotebookScreen(app: AppState) {
    var web by remember { mutableStateOf<WebView?>(null) }
    var canBack by remember { mutableStateOf(false) }
    var pending by remember { mutableStateOf<ValueCallback<Array<Uri>>?>(null) }
    var photoUri by remember { mutableStateOf<Uri?>(null) }

    val chooser = rememberLauncherForActivityResult(ActivityResultContracts.StartActivityForResult()) { res ->
        val cb = pending; pending = null
        val picked: Array<Uri>? = when {
            res.resultCode != Activity.RESULT_OK -> null
            res.data?.clipData != null -> res.data!!.clipData!!.let { c -> Array(c.itemCount) { c.getItemAt(it).uri } }
            res.data?.data != null -> arrayOf(res.data!!.data!!)
            photoUri != null -> arrayOf(photoUri!!) // the camera wrote straight to our file
            else -> null
        }
        cb?.onReceiveValue(picked)
    }

    BackHandler(enabled = canBack) { web?.goBack() }

    AndroidView(
        modifier = Modifier.fillMaxSize().statusBarsPadding(),
        factory = { ctx ->
            WebView(ctx).apply {
                settings.javaScriptEnabled = true
                settings.domStorageEnabled = true
                settings.databaseEnabled = true
                settings.allowFileAccess = false
                webViewClient = object : WebViewClient() {
                    override fun onPageFinished(view: WebView, url: String) {
                        canBack = view.canGoBack()
                        if (url.startsWith(SITE + "blank.html")) {
                            val admin = JSONObject().put("token", app.repo.owner.token).put("login", app.repo.owner.login.ifEmpty { "SubhajitIITG" })
                            view.evaluateJavascript("localStorage.setItem('ar-admin', ${JSONObject.quote(admin.toString())});") {
                                view.loadUrl(SITE + "index.html#notebook?app=1")
                            }
                        }
                    }
                    override fun doUpdateVisitedHistory(view: WebView, url: String, isReload: Boolean) { canBack = view.canGoBack() && !url.contains("blank.html") }
                    override fun shouldOverrideUrlLoading(view: WebView, req: WebResourceRequest): Boolean {
                        val u = req.url.toString()
                        if (u.startsWith(SITE)) return false
                        runCatching { ctx.startActivity(Intent(Intent.ACTION_VIEW, req.url).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }
                        return true
                    }
                }
                webChromeClient = object : WebChromeClient() {
                    override fun onShowFileChooser(view: WebView, cb: ValueCallback<Array<Uri>>, params: FileChooserParams): Boolean {
                        pending?.onReceiveValue(null); pending = cb
                        val wantsImage = params.acceptTypes.any { it.startsWith("image") }
                        photoUri = null
                        val camera = if (wantsImage) runCatching {
                            val f = File(ctx.cacheDir, "notebook").apply { mkdirs() }.let { File(it, "photo-${System.currentTimeMillis()}.jpg") }
                            val uri = FileProvider.getUriForFile(ctx, ctx.packageName + ".files", f)
                            photoUri = uri
                            Intent(MediaStore.ACTION_IMAGE_CAPTURE).putExtra(MediaStore.EXTRA_OUTPUT, uri)
                                .addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION or Intent.FLAG_GRANT_READ_URI_PERMISSION)
                        }.getOrNull() else null
                        val files = params.createIntent()
                        val intent = if (camera != null && params.isCaptureEnabled) camera
                            else Intent.createChooser(files, "Add to notebook").apply { if (camera != null) putExtra(Intent.EXTRA_INITIAL_INTENTS, arrayOf(camera)) }
                        return runCatching { chooser.launch(intent); true }.getOrElse { pending = null; false }
                    }
                }
                loadUrl(SITE + "blank.html")
                web = this
            }
        },
    )
}
