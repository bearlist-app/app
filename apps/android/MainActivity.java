package ltd.enas.bearlist;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.view.View;
import android.view.WindowInsets;
import android.webkit.*;
import android.widget.*;
import android.graphics.Color;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.URL;
import java.util.Collections;
import java.util.Locale;
import javax.net.ssl.HttpsURLConnection;

/** The app shell is packaged locally. Cloud and update requests use separate origins. */
public final class MainActivity extends Activity {
    private WebView browser;
    private Button retry;
    private PermissionRequest mediaRequest;
    private static final int CAPTURE_REQUEST = 42;
    private static final int MIC_REQUEST = 43;
    private String pendingMic;

    private boolean appPage() {
        String url = browser.getUrl();
        return url != null && own(Uri.parse(url)) && "/app".equals(Uri.parse(url).getPath());
    }

    // Some WebViews fail to enumerate input devices before Android grants
    // RECORD_AUDIO. Ask only for a tap in the packaged app, before getUserMedia.
    private void requestMic(WebResourceRequest req) {
        Uri uri = req.getUrl();
        String path = uri.getPath();
        if (!req.isForMainFrame() || !appPage() || !"request".equals(uri.getAuthority())
                || path == null || !path.matches("/[a-f0-9]{32}")) return;
        String ticket = path.substring(1);
        if (!req.hasGesture()) {
            micResult(ticket, "gesture");
        } else if (pendingMic != null || mediaRequest != null) {
            micResult(ticket, "busy");
        } else if (checkSelfPermission(android.Manifest.permission.RECORD_AUDIO)
                == android.content.pm.PackageManager.PERMISSION_GRANTED) {
            micResult(ticket, "granted");
        } else {
            pendingMic = ticket;
            requestPermissions(new String[]{android.Manifest.permission.RECORD_AUDIO}, MIC_REQUEST);
        }
    }

    private void micResult(String ticket, String result) {
        if (!appPage()) return;
        browser.postWebMessage(new WebMessage("bearlist-mic:" + ticket + ":" + result),
                Uri.parse(Release.ORIGIN));
    }
    private static String permission(PermissionRequest request) {
        String[] resources = request.getResources();
        if (resources.length != 1) return null;
        if (PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(resources[0])) return android.Manifest.permission.RECORD_AUDIO;
        if (PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(resources[0])) return android.Manifest.permission.CAMERA;
        return null;
    }
    private boolean trustedCapture(PermissionRequest request) {
        return appPage() && own(request.getOrigin()) && permission(request) != null;
    }

    @Override public void onRequestPermissionsResult(int id, String[] permissions, int[] results) {
        super.onRequestPermissionsResult(id, permissions, results);
        if (id == MIC_REQUEST) {
            String ticket = pendingMic;
            pendingMic = null;
            if (ticket != null) {
                boolean granted = permissions.length == 1 && results.length == 1
                        && android.Manifest.permission.RECORD_AUDIO.equals(permissions[0])
                        && results[0] == android.content.pm.PackageManager.PERMISSION_GRANTED;
                micResult(ticket, granted ? "granted" : "denied");
            }
            return;
        }
        if (id != CAPTURE_REQUEST || mediaRequest == null) return;
        PermissionRequest request = mediaRequest;
        mediaRequest = null;
        if (permissions.length == 1 && permissions[0].equals(permission(request)) && results.length == 1 && results[0] == android.content.pm.PackageManager.PERMISSION_GRANTED && trustedCapture(request)) {
            request.grant(request.getResources());
        } else request.deny();
    }
    private static final String HOME = Release.ORIGIN + "/app";
    private static boolean own(Uri uri) {
        return "https".equals(uri.getScheme()) && Uri.parse(HOME).getAuthority().equals(uri.getAuthority());
    }

    // WebView calls this on a worker thread. Never forward the Cloud request,
    // cookies or authorization headers to the public download catalog.
    private static WebResourceResponse androidCatalog() {
        HttpsURLConnection connection = null;
        byte[] data = new byte[0];
        int status = 503;
        try {
            connection = (HttpsURLConnection) new URL(Release.UPDATES + "/api/catalog?device=downloads").openConnection();
            connection.setInstanceFollowRedirects(false);
            connection.setUseCaches(false);
            connection.setConnectTimeout(6000);
            connection.setReadTimeout(8000);
            connection.setRequestProperty("Cache-Control", "no-cache");
            connection.setRequestProperty("User-Agent", "BearListAndroid/" + Release.VERSION);
            if (connection.getResponseCode() == 200) {
                try (InputStream in = connection.getInputStream()) {
                    ByteArrayOutputStream bytes = new ByteArrayOutputStream();
                    byte[] buffer = new byte[4096];
                    int n;
                    while ((n = in.read(buffer)) != -1) {
                        if (bytes.size() + n > 256 * 1024) throw new IOException("Catalog too large");
                        bytes.write(buffer, 0, n);
                    }
                    data = bytes.toByteArray();
                    status = 200;
                }
            }
        } catch (IOException ignored) {
            // Offline use must not block startup.
        } finally {
            if (connection != null) connection.disconnect();
        }
        return new WebResourceResponse("application/json", "UTF-8", status,
                status == 200 ? "OK" : "Unavailable", Collections.singletonMap("Cache-Control", "no-store"),
                new ByteArrayInputStream(data));
    }

    private void openUpdate(WebResourceRequest req) {
        String url = req.getUrl().toString();
        if (!req.isForMainFrame() || !req.hasGesture() || !appPage()
                || !url.matches("bearlist-update://download/[a-f0-9]{48}")) return;
        Uri page = Uri.parse(Release.UPDATES + "/download?apk=" + req.getUrl().getLastPathSegment());
        try {
            startActivity(new Intent(Intent.ACTION_VIEW, page).addCategory(Intent.CATEGORY_BROWSABLE));
        } catch (android.content.ActivityNotFoundException | SecurityException error) {
            Toast.makeText(this, "无法打开浏览器，请到小熊日程官网下载更新", Toast.LENGTH_LONG).show();
        }
    }

    // Accept a code only. Never navigate to an externally supplied server.
    private String invitation(Intent intent) {
        Uri uri = intent == null ? null : intent.getData();
        if (uri == null || !"bearlist".equals(uri.getScheme()) || !"join".equals(uri.getAuthority())
                || !Release.ORIGIN.equals(uri.getQueryParameter("origin"))
                || uri.getPath() == null || !uri.getPath().matches("/[A-HJ-NP-Z2-9]{8}")) return null;
        return HOME + "#invite=" + uri.getPath().substring(1);
    }

    @Override protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        String target = invitation(intent);
        if (target != null) browser.loadUrl(target);
    }

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        FrameLayout frame = new FrameLayout(this);
        frame.setBackgroundColor(Color.WHITE);
        browser = new WebView(this);
        frame.addView(browser);
        retry = new Button(this);
        retry.setText("连接失败，点击重新打开小熊日程");
        retry.setOnClickListener(v -> browser.loadUrl(HOME));
        retry.setVisibility(View.GONE);
        frame.addView(retry, new FrameLayout.LayoutParams(-2, -2, android.view.Gravity.CENTER));
        // Older releases fit the decor and adjustResize already resizes the content.
        // Android 15+ enforces edge-to-edge. Apply each inset once and forward
        // zeroes so WebView also receives the keyboard-dismissed update.
        if (android.os.Build.VERSION.SDK_INT >= 35) {
            frame.setOnApplyWindowInsetsListener((v, insets) -> {
                int handled = WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout()
                        | WindowInsets.Type.ime();
                android.graphics.Insets safe = insets.getInsets(handled);
                v.setPadding(safe.left, safe.top, safe.right, safe.bottom);
                return new WindowInsets.Builder(insets)
                        .setInsets(handled, android.graphics.Insets.NONE).build();
            });
        }
        setContentView(frame);
        WebSettings s = browser.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        s.setUserAgentString(s.getUserAgentString()+" BearListMic/1 BearListUpdates/"+Release.BUILD
                +" BearListAndroid/"+Release.VERSION);
        browser.setWebChromeClient(new WebChromeClient() {
            @Override public void onPermissionRequest(PermissionRequest request) {
                if (!trustedCapture(request) || mediaRequest != null || pendingMic != null) {
                    request.deny();
                } else if (android.os.Build.VERSION.SDK_INT < 23 || checkSelfPermission(permission(request)) == android.content.pm.PackageManager.PERMISSION_GRANTED) {
                    request.grant(request.getResources());
                } else {
                    mediaRequest = request;
                    requestPermissions(new String[]{permission(request)}, CAPTURE_REQUEST);
                }
            }
            @Override public void onPermissionRequestCanceled(PermissionRequest request) {
                if (request == mediaRequest) mediaRequest = null;
            }
        });
        browser.setWebViewClient(new WebViewClient() {
            @Override public void onPageStarted(WebView view, String url, android.graphics.Bitmap icon) {
                retry.setVisibility(View.GONE);
            }
            @Override public void onReceivedError(WebView view, WebResourceRequest req, WebResourceError error) {
                if (req.isForMainFrame()) retry.setVisibility(View.VISIBLE);
            }
            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest req) {
                Uri u = req.getUrl();
                if ("bearlist-update".equals(u.getScheme())) {
                    openUpdate(req);
                    return true;
                }
                if ("bearlist-mic".equals(u.getScheme())) {
                    requestMic(req);
                    return true;
                }
                if ("https".equals(u.getScheme())) return false;
                String page = view.getUrl();
                if (req.isForMainFrame() && req.hasGesture() && page != null && HOME.equals(page)
                        && "bearlist-share".equals(u.getScheme()) && "invite".equals(u.getAuthority())
                        && u.getPath() != null && u.getPath().matches("/[A-HJ-NP-Z2-9]{8}")) {
                    String code = u.getPath().substring(1);
                    Intent share = new Intent(Intent.ACTION_SEND).setType("text/plain")
                            .putExtra(Intent.EXTRA_TEXT, "邀请你加入小熊日程协作清单\n" + Release.ORIGIN
                                    + "/join#" + code + "\n邀请码 " + code);
                    startActivity(Intent.createChooser(share, "分享清单邀请"));
                    return true;
                }
                if (req.isForMainFrame() && ("weixin".equals(u.getScheme()) || "alipays".equals(u.getScheme())
                        || "snssdk1128".equals(u.getScheme()))) {
                    try { startActivity(new Intent(Intent.ACTION_VIEW, u).addCategory(Intent.CATEGORY_BROWSABLE)); }
                    catch (android.content.ActivityNotFoundException e) {
                        Toast.makeText(MainActivity.this, "请先安装对应应用", Toast.LENGTH_SHORT).show();
                    }
                }
                return true;
            }
            @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest req) {
                Uri u = req.getUrl();
                if (!own(u) || !"GET".equals(req.getMethod())) return null;
                if (!req.isForMainFrame() && (Release.ORIGIN + "/__bearlist/android-updates").equals(u.toString()))
                    return androidCatalog();
                String p = u.getPath();
                if ("/app".equals(p)) p = "/index.html";
                if (!p.matches("/(index[.]html|manifest[.]webmanifest|bear[.]svg|bear-(192|512)[.]png|assets/[a-zA-Z0-9._-]+)")) return null;
                String ext = p.substring(p.lastIndexOf('.') + 1).toLowerCase(Locale.ROOT);
                String mime;
                switch (ext) {
                    case "js": mime = "text/javascript"; break;
                    case "css": mime = "text/css"; break;
                    case "woff2": mime = "font/woff2"; break;
                    case "svg": mime = "image/svg+xml"; break;
                    case "png": mime = "image/png"; break;
                    case "webmanifest": mime = "application/manifest+json"; break;
                    default: mime = "text/html";
                }
                try {
                    return new WebResourceResponse(mime, mime.startsWith("text/") ? "UTF-8" : null,
                            getAssets().open(p.substring(1)));
                } catch (IOException e) { return null; }
            }
        });
        if (state == null || browser.restoreState(state) == null) {
            String target = invitation(getIntent());
            browser.loadUrl(target == null ? HOME : target);
        }
    }

    @Override protected void onSaveInstanceState(Bundle state) {
        browser.saveState(state);
        super.onSaveInstanceState(state);
    }
    @Override public void onBackPressed() {
        if (browser.canGoBack()) browser.goBack(); else moveTaskToBack(true);
    }
    @Override public void onDestroy() {
        browser.destroy();
        super.onDestroy();
    }
}
