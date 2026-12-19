package io.github.timotomo94.crumbs;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.text.TextUtils;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;

import org.json.JSONException;
import org.json.JSONTokener;

import java.util.HashMap;
import java.util.Map;
import java.util.regex.Pattern;

/**
 * Crumbs for Android: a shell around the Crumbs site, plus the one thing a web page cannot do.
 *
 * The site runs in one WebView ("app"). When it wants a recipe page, it asks this shell through
 * the CrumbsNative bridge; the shell opens the page in a second WebView ("reader"), which is a
 * real browser on the user's own phone, in plain sight. Once the page has loaded (and the user
 * has answered any "are you human" check the site shows), its HTML goes back to the site, which
 * makes the card as it always does.
 *
 * The reader is a normal browser view: nothing is hidden from the site it visits, and its user
 * agent is the phone's own.
 */
public class MainActivity extends Activity {
    private static final String APP_URL = BuildConfig.APP_URL;
    private static final Pattern REQUEST_ID = Pattern.compile("[A-Za-z0-9_-]{1,40}");
    private static final long POLL_MS = 500;
    private static final long SLOW_PAGE_MS = 10_000;  // a page still loading extras after this is read as it is
    private static final long GIVE_UP_MS = 90_000;
    private static final int SETTLED_POLLS = 3;       // a loaded page is given this many polls to finish writing itself
    private static final int MATCH = ViewGroup.LayoutParams.MATCH_PARENT;
    private static final int WRAP = ViewGroup.LayoutParams.WRAP_CONTENT;

    /** What the page in the reader is: a human check, a page with a recipe in it, loaded, or on its way. */
    private static final String CHECK_JS = "(function(){try{"
            + "var t=document.title||'';"
            + "if(/just a moment|attention required|checking your browser|are you (a )?human|verif(y|ying) (that )?you are human|security check/i.test(t)"
            + "||document.querySelector('#challenge-form,#challenge-running,#cf-challenge-running,#challenge-stage,#challenge-error-text'))return 'check';"
            + "var s=document.querySelectorAll('script[type=\"application/ld+json\"]');"
            + "for(var i=0;i<s.length;i++){if(/\"@type\"\\s*:\\s*(\\[[^\\]]*)?\"Recipe\"/.test(s[i].textContent))return 'recipe';}"
            + "return document.readyState==='complete'?'ready':document.readyState==='interactive'?'interactive':'loading';"
            + "}catch(e){return 'loading';}})()";

    /** The page's HTML without what the recipe reader never looks at (scripts, styles, drawings). */
    private static final String GRAB_JS = "(function(){try{"
            + "var d=document.documentElement.cloneNode(true);"
            + "var k=d.querySelectorAll('script:not([type=\"application/ld+json\"]),style,svg,noscript,iframe,link,template');"
            + "for(var i=0;i<k.length;i++)k[i].remove();"
            + "var h='<!doctype html>'+d.outerHTML;"
            + "return h.length>3000000?h.slice(0,3000000):h;"
            + "}catch(e){return '';}})()";

    private final Handler ui = new Handler(Looper.getMainLooper());
    /** Pages read and not yet collected by the site, by request id. Only ever holds the latest one. */
    private final Map<String, String> pages = new HashMap<>();

    private WebView app;
    private WebView reader;
    private View readerPanel;
    private TextView readerTitle;

    /** The address the app view is showing. The bridge only answers while this is the Crumbs site. */
    private volatile String appAddress = "";
    private boolean restarting;
    private static long lastRestart;
    private static int quickRestarts;
    private String readingId;
    private long readingSince;
    private int settled;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        if (BuildConfig.DEBUG) WebView.setWebContentsDebuggingEnabled(true); // debug builds can be inspected from a computer

        FrameLayout root = new FrameLayout(this);
        app = new WebView(this);
        setUpApp();
        root.addView(app, new FrameLayout.LayoutParams(MATCH, MATCH));
        readerPanel = buildReaderPanel();
        root.addView(readerPanel, new FrameLayout.LayoutParams(MATCH, MATCH));
        setContentView(root);

        app.loadUrl(startAddress(getIntent()));
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        if (Intent.ACTION_SEND.equals(intent.getAction())) {
            stopReading("cancelled", null);
            app.loadUrl(startAddress(intent));
        }
    }

    /** The site's address, carrying the text another app shared to Crumbs (the site imports the link in it). */
    private static String startAddress(Intent intent) {
        if (intent != null && Intent.ACTION_SEND.equals(intent.getAction())) {
            String shared = intent.getStringExtra(Intent.EXTRA_TEXT);
            if (!TextUtils.isEmpty(shared)) {
                return APP_URL + "?text=" + Uri.encode(shared.length() > 2000 ? shared.substring(0, 2000) : shared);
            }
        }
        return APP_URL;
    }

    private static boolean isApp(String address) {
        return address != null && address.startsWith(APP_URL);
    }

    // ---------- the app view ----------

    @SuppressLint({"SetJavaScriptEnabled", "JavascriptInterface"})
    private void setUpApp() {
        WebSettings settings = app.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true); // the recipe box lives in localStorage
        settings.setSupportMultipleWindows(false);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        app.setBackgroundColor(getColor(R.color.box));
        app.addJavascriptInterface(new Bridge(), "CrumbsNative");
        app.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                // The app view only ever shows Crumbs. Anything else (a recipe's source page) opens in the browser.
                if (isApp(request.getUrl().toString())) return false;
                openOutside(request.getUrl());
                return true;
            }

            @Override
            public void onPageStarted(WebView view, String url, android.graphics.Bitmap favicon) {
                appAddress = url == null ? "" : url;
            }

            @Override
            public void doUpdateVisitedHistory(WebView view, String url, boolean isReload) {
                appAddress = url == null ? "" : url;
            }

            @Override
            public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                if (request.isForMainFrame() && isApp(request.getUrl().toString())) {
                    view.loadUrl("file:///android_asset/offline.html");
                }
            }

            @Override
            public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
                return startOver();
            }
        });
    }

    /**
     * Android stopped the process that draws web pages (it ran out of memory, or a page crashed it).
     * Both views are unusable after that, so the screen is built again; the box is stored and survives.
     * Without this, Android closes the whole app. Gives up if it keeps happening.
     */
    private boolean startOver() {
        if (restarting) return true;
        restarting = true;
        long now = SystemClock.elapsedRealtime();
        if (now - lastRestart < 20_000 && ++quickRestarts >= 3) {
            finish();
            return true;
        }
        if (now - lastRestart >= 20_000) quickRestarts = 0;
        lastRestart = now;
        ui.post(this::recreate);
        return true;
    }

    private void openOutside(Uri address) {
        String scheme = address.getScheme();
        if (!"https".equals(scheme) && !"http".equals(scheme) && !"mailto".equals(scheme)) return;
        try {
            startActivity(new Intent(Intent.ACTION_VIEW, address));
        } catch (ActivityNotFoundException e) {
            // no browser on this phone: nothing to open it with
        }
    }

    /** What the site may ask of the phone. Called on a background thread, so everything hops to the UI thread. */
    private final class Bridge {
        @JavascriptInterface
        public int version() {
            return 1;
        }

        /** Open a web page in the reader. The site hears back through a "crumbs-native-page" event. */
        @JavascriptInterface
        public void fetchPage(final String id, final String address) {
            if (!isApp(appAddress)) return;
            ui.post(() -> startReading(id, address));
        }

        /** Hand over a page that was read, once. */
        @JavascriptInterface
        public String take(String id) {
            if (!isApp(appAddress)) return "";
            synchronized (pages) {
                String html = pages.remove(id);
                return html == null ? "" : html;
            }
        }

        @JavascriptInterface
        public void share(final String title, final String text) {
            if (!isApp(appAddress) || TextUtils.isEmpty(text)) return;
            ui.post(() -> {
                Intent send = new Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, text);
                if (!TextUtils.isEmpty(title)) send.putExtra(Intent.EXTRA_SUBJECT, title);
                startActivity(Intent.createChooser(send, null));
            });
        }

        /** Keep the screen on while cooking. */
        @JavascriptInterface
        public void keepAwake(final boolean on) {
            if (!isApp(appAddress)) return;
            ui.post(() -> {
                if (on) getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                else getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            });
        }
    }

    // ---------- the reader ----------

    @SuppressLint("SetJavaScriptEnabled")
    private View buildReaderPanel() {
        int pad = Math.round(12 * getResources().getDisplayMetrics().density);
        LinearLayout panel = new LinearLayout(this);
        panel.setOrientation(LinearLayout.VERTICAL);
        panel.setBackgroundColor(getColor(R.color.box));
        panel.setVisibility(View.GONE);
        panel.setClickable(true); // taps do not fall through to the app underneath

        LinearLayout bar = new LinearLayout(this);
        bar.setOrientation(LinearLayout.HORIZONTAL);
        bar.setGravity(Gravity.CENTER_VERTICAL);
        bar.setPadding(pad, pad / 2, pad / 2, pad / 2);

        readerTitle = new TextView(this);
        readerTitle.setTextColor(getColor(R.color.on_box));
        readerTitle.setTextSize(15);
        readerTitle.setSingleLine(true);
        readerTitle.setEllipsize(TextUtils.TruncateAt.END);
        bar.addView(readerTitle, new LinearLayout.LayoutParams(0, WRAP, 1));
        bar.addView(barButton(R.string.use_page, v -> { if (readingId != null) grab(readingId); }));
        bar.addView(barButton(R.string.cancel, v -> stopReading("cancelled", null)));
        panel.addView(bar, new LinearLayout.LayoutParams(MATCH, WRAP));

        reader = new WebView(this);
        WebSettings settings = reader.getSettings();
        settings.setJavaScriptEnabled(true);  // recipe sites, and their human checks, need it
        settings.setDomStorageEnabled(true);
        settings.setSupportMultipleWindows(false);
        settings.setJavaScriptCanOpenWindowsAutomatically(false);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setGeolocationEnabled(false);
        reader.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                String scheme = request.getUrl().getScheme();
                return !"https".equals(scheme) && !"http".equals(scheme); // web pages only: no app links, no downloads
            }

            @Override
            public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
                return startOver();
            }
        });
        panel.addView(reader, new LinearLayout.LayoutParams(MATCH, 0, 1));
        return panel;
    }

    private Button barButton(int label, View.OnClickListener onClick) {
        Button button = new Button(this, null, android.R.attr.borderlessButtonStyle);
        button.setText(label);
        button.setAllCaps(false);
        button.setTextColor(getColor(R.color.on_box));
        button.setOnClickListener(onClick);
        return button;
    }

    private void startReading(String id, String address) {
        if (id == null || !REQUEST_ID.matcher(id).matches()) return;
        if (readingId != null) stopReading("cancelled", null); // one page at a time
        Uri uri = address == null ? Uri.EMPTY : Uri.parse(address.trim());
        String scheme = uri.getScheme();
        if (TextUtils.isEmpty(uri.getHost()) || (!"https".equals(scheme) && !"http".equals(scheme))) {
            tellApp(id, "failed");
            return;
        }
        if ("http".equals(scheme) && !BuildConfig.ALLOW_HTTP) uri = uri.buildUpon().scheme("https").build(); // plain http is switched off in this app

        readingId = id;
        readingSince = SystemClock.elapsedRealtime();
        settled = 0;
        readerTitle.setText(getString(R.string.reading, uri.getHost().replaceFirst("^www\\.", "")));
        readerPanel.setVisibility(View.VISIBLE);
        reader.loadUrl(uri.toString());
        ui.postDelayed(poll, POLL_MS);
    }

    /** Looks at the reader twice a second until the page is there. A human check is waited out: the user can answer it. */
    private final Runnable poll = new Runnable() {
        @Override
        public void run() {
            final String id = readingId;
            if (id == null) return;
            final long waited = SystemClock.elapsedRealtime() - readingSince;
            if (waited > GIVE_UP_MS) {
                stopReading("failed", null);
                return;
            }
            reader.evaluateJavascript(CHECK_JS, value -> {
                if (!id.equals(readingId)) return;
                String state = text(value);
                boolean loaded = "ready".equals(state) || ("interactive".equals(state) && waited > SLOW_PAGE_MS);
                if (!loaded) settled = 0;
                if ("recipe".equals(state) || (loaded && ++settled >= SETTLED_POLLS)) grab(id);
                else ui.postDelayed(poll, POLL_MS);
            });
        }
    };

    private void grab(final String id) {
        ui.removeCallbacks(poll);
        reader.evaluateJavascript(GRAB_JS, value -> {
            if (!id.equals(readingId)) return;
            String html = text(value);
            if (TextUtils.isEmpty(html)) stopReading("failed", null);
            else stopReading("ok", html);
        });
    }

    /** Close the reader and tell the site how it went: "ok" (the page is waiting), "cancelled" or "failed". */
    private void stopReading(String status, String html) {
        final String id = readingId;
        if (id == null) return;
        readingId = null;
        ui.removeCallbacks(poll);
        readerPanel.setVisibility(View.GONE);
        reader.stopLoading();
        reader.loadUrl("about:blank");
        synchronized (pages) {
            pages.clear();
            if (html != null) pages.put(id, html);
        }
        tellApp(id, status);
    }

    private void tellApp(String id, String status) {
        // id matched REQUEST_ID and status is one of our own words, so both are safe inside the script.
        app.evaluateJavascript("window.dispatchEvent(new CustomEvent('crumbs-native-page',{detail:{id:'" + id + "',status:'" + status + "'}}))", null);
    }

    /** The string a script returned (evaluateJavascript hands it over as JSON), or "" when it is not one. */
    private static String text(String json) {
        if (json == null) return "";
        try {
            Object value = new JSONTokener(json).nextValue();
            return value instanceof String ? (String) value : "";
        } catch (JSONException e) {
            return "";
        }
    }

    // ---------- the activity ----------

    @Override
    @SuppressWarnings("deprecation")
    public void onBackPressed() {
        if (readingId != null) stopReading("cancelled", null);
        else if (app.canGoBack()) app.goBack();
        else super.onBackPressed();
    }

    @Override
    protected void onPause() {
        super.onPause();
        app.onPause();
        reader.onPause();
    }

    @Override
    protected void onResume() {
        super.onResume();
        app.onResume();
        reader.onResume();
    }

    @Override
    protected void onDestroy() {
        ui.removeCallbacksAndMessages(null);
        reader.destroy();
        app.destroy();
        super.onDestroy();
    }
}
