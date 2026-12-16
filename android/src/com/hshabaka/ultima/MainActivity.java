package com.hshabaka.ultima;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.BufferedReader;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLEncoder;
import java.security.KeyStore;

import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

import org.json.JSONObject;
import java.nio.charset.StandardCharsets;

/**
 * Ultima Android app: the Tiddy Ultima single-file UI in a WebView.
 * Data persists in app-private storage through the native bridge (atomic
 * replace, autosave). OneDrive sync runs the existing JS sync engine in the
 * WebView; the native side owns Microsoft sign-in (system browser + PKCE,
 * msauth:// redirect) and token storage (AES-GCM, Android Keystore key,
 * app-private). The refresh token never enters the WebView or the data
 * block; JS only receives a short-lived access token to call Graph.
 * Export/import use SAF with the existing Ultima backup zip format.
 */
public class MainActivity extends Activity {
    private static final int REQ_IMPORT = 41;
    private static final int REQ_EXPORT = 42;
    private static final String CLIENT_ID = "26d479ad-3dea-46c3-9ecb-87e8c58d3728";
    private static final String TOKEN_URL =
            "https://login.microsoftonline.com/common/oauth2/v2.0/token";
    private static final String SCOPE =
            "openid profile email offline_access Files.ReadWrite.AppFolder";
    private static final String KEY_ALIAS = "ultima-od-token";

    private WebView web;
    private ValueCallback<Uri[]> fileCallback;
    private byte[] pendingExport;
    private Boolean pendingAuthResult;
    private String pendingAuthMessage;
    private boolean pageReady;

    private File dataFile() {
        return new File(getFilesDir(), "ultima-data.json");
    }


    /* ---------- encrypted token storage (Android Keystore) ---------- */

    private SecretKey tokenKey() throws Exception {
        KeyStore ks = KeyStore.getInstance("AndroidKeyStore");
        ks.load(null);
        if (!ks.containsAlias(KEY_ALIAS)) {
            KeyGenerator gen = KeyGenerator.getInstance(
                    KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
            gen.init(new KeyGenParameterSpec.Builder(KEY_ALIAS,
                    KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
                    .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                    .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                    .build());
            gen.generateKey();
        }
        return (SecretKey) ks.getKey(KEY_ALIAS, null);
    }

    private void saveEncrypted(String name, String plain) throws Exception {
        Cipher c = Cipher.getInstance("AES/GCM/NoPadding");
        c.init(Cipher.ENCRYPT_MODE, tokenKey());
        byte[] iv = c.getIV();
        byte[] body = c.doFinal(plain.getBytes(StandardCharsets.UTF_8));
        File tmp = new File(getFilesDir(), name + ".tmp");
        try (FileOutputStream out = new FileOutputStream(tmp)) {
            out.write(iv.length);
            out.write(iv);
            out.write(body);
            out.getFD().sync();
        }
        if (!tmp.renameTo(new File(getFilesDir(), name))) throw new Exception("rename failed");
    }

    private String loadEncrypted(String name) {
        try {
            File f = new File(getFilesDir(), name);
            if (!f.exists()) return null;
            byte[] all = readAll(f);
            int ivLen = all[0] & 0xff;
            Cipher c = Cipher.getInstance("AES/GCM/NoPadding");
            c.init(Cipher.DECRYPT_MODE, tokenKey(),
                    new GCMParameterSpec(128, all, 1, ivLen));
            return new String(c.doFinal(all, 1 + ivLen, all.length - 1 - ivLen),
                    StandardCharsets.UTF_8);
        } catch (Exception e) {
            return null;
        }
    }

    private static byte[] readAll(File f) throws Exception {
        byte[] buf = new byte[(int) f.length()];
        try (FileInputStream in = new FileInputStream(f)) {
            int off = 0, n;
            while ((n = in.read(buf, off, buf.length - off)) > 0) off += n;
        }
        return buf;
    }

    private JSONObject loadTokens() {
        try {
            String s = loadEncrypted("od-token.bin");
            return s == null ? null : new JSONObject(s);
        } catch (Exception e) {
            return null;
        }
    }

    /* ---------- Microsoft token endpoint ---------- */

    private JSONObject tokenCall(String form) throws Exception {
        HttpURLConnection conn = (HttpURLConnection) new URL(TOKEN_URL).openConnection();
        conn.setRequestMethod("POST");
        conn.setConnectTimeout(20000);
        conn.setReadTimeout(20000);
        conn.setRequestProperty("Content-Type", "application/x-www-form-urlencoded");
        conn.setDoOutput(true);
        try (OutputStream out = conn.getOutputStream()) {
            out.write(form.getBytes(StandardCharsets.UTF_8));
        }
        int code = conn.getResponseCode();
        InputStream in = code >= 200 && code < 300 ? conn.getInputStream() : conn.getErrorStream();
        StringBuilder sb = new StringBuilder();
        if (in != null) {
            try (BufferedReader r = new BufferedReader(
                    new InputStreamReader(in, StandardCharsets.UTF_8))) {
                String line;
                while ((line = r.readLine()) != null) sb.append(line);
            }
        }
        JSONObject j = new JSONObject(sb.length() == 0 ? "{}" : sb.toString());
        if (code < 200 || code >= 300) {
            String err = j.optString("error", "token " + code);
            if ("invalid_grant".equals(err) || "interaction_required".equals(err)) {
                throw new Exception("auth:" + err);
            }
            throw new Exception(err);
        }
        return j;
    }

    private static String form(String... kv) throws Exception {
        StringBuilder sb = new StringBuilder();
        for (int i = 0; i < kv.length; i += 2) {
            if (sb.length() > 0) sb.append('&');
            sb.append(URLEncoder.encode(kv[i], "UTF-8"))
              .append('=').append(URLEncoder.encode(kv[i + 1], "UTF-8"));
        }
        return sb.toString();
    }

    /* Identity claims from the id_token (display + account binding only). */
    private JSONObject claims(String idToken) {
        try {
            String payload = idToken.split("\\.")[1];
            String json = new String(Base64.decode(payload,
                    Base64.URL_SAFE | Base64.NO_PADDING | Base64.NO_WRAP),
                    StandardCharsets.UTF_8);
            JSONObject j = new JSONObject(json);
            JSONObject a = new JSONObject();
            String oid = j.optString("oid", ""), tid = j.optString("tid", "");
            a.put("id", !oid.isEmpty() ? (tid.isEmpty() ? oid : tid + ":" + oid)
                    : (j.has("sub") ? "sub:" + j.optString("sub") : ""));
            a.put("name", j.optString("name", ""));
            a.put("email", j.optString("email", j.optString("preferred_username", "")));
            return a;
        } catch (Exception e) {
            return null;
        }
    }

    private void storeTokenResponse(JSONObject resp, JSONObject old) throws Exception {
        JSONObject t = new JSONObject();
        t.put("access", resp.getString("access_token"));
        t.put("refresh", resp.optString("refresh_token",
                old == null ? "" : old.optString("refresh", "")));
        t.put("exp", System.currentTimeMillis()
                + (resp.optLong("expires_in", 3600) - 60) * 1000);
        JSONObject account = resp.has("id_token") ? claims(resp.getString("id_token")) : null;
        if (account == null && old != null) account = old.optJSONObject("account");
        if (account != null) t.put("account", account);
        saveEncrypted("od-token.bin", t.toString());
    }

    private void deliverAuthResult(boolean ok, String message) {
        pendingAuthResult = ok;
        pendingAuthMessage = message;
        if (web != null && pageReady) flushAuthResult();
    }

    private void flushAuthResult() {
        if (pendingAuthResult == null || web == null) return;
        boolean ok = pendingAuthResult;
        String msg = pendingAuthMessage == null ? "" : pendingAuthMessage;
        pendingAuthResult = null;
        pendingAuthMessage = null;
        String js = "window.__ultimaOdAuthDone&&window.__ultimaOdAuthDone("
                + ok + "," + JSONObject.quote(msg) + ")";
        runOnUiThread(() -> web.evaluateJavascript(js, null));
    }

    private void handleAuthRedirect(Uri uri) {
        if (uri == null || !"msauth".equals(uri.getScheme())) return;
        String error = uri.getQueryParameter("error");
        String code = uri.getQueryParameter("code");
        String state = uri.getQueryParameter("state");
        new Thread(() -> {
            try {
                String pendingJson = loadEncrypted("od-pending.bin");
                new File(getFilesDir(), "od-pending.bin").delete();
                if (error != null) {
                    deliverAuthResult(false, "OneDrive sign-in was cancelled or refused");
                    return;
                }
                if (pendingJson == null || code == null) {
                    deliverAuthResult(false, "OneDrive sign-in did not finish");
                    return;
                }
                JSONObject pending = new JSONObject(pendingJson);
                if (!pending.optString("state").equals(state)) {
                    deliverAuthResult(false, "OneDrive sign-in state mismatch");
                    return;
                }
                JSONObject resp = tokenCall(form(
                        "grant_type", "authorization_code",
                        "code", code,
                        "client_id", CLIENT_ID,
                        "redirect_uri", pending.getString("redirect"),
                        "code_verifier", pending.getString("verifier"),
                        "scope", SCOPE));
                storeTokenResponse(resp, loadTokens());
                deliverAuthResult(true, "");
            } catch (Exception e) {
                deliverAuthResult(false, "OneDrive sign-in failed: " + e.getMessage());
            }
        }).start();
    }

    public class Bridge {
        @JavascriptInterface
        public String loadData() {
            try {
                File f = dataFile();
                return f.exists() ? new String(readAll(f), StandardCharsets.UTF_8) : "";
            } catch (Exception e) {
                return "";
            }
        }

        @JavascriptInterface
        public boolean saveData(String json) {
            try {
                File tmp = new File(getFilesDir(), "ultima-data.json.tmp");
                try (FileOutputStream out = new FileOutputStream(tmp)) {
                    out.write(json.getBytes(StandardCharsets.UTF_8));
                    out.getFD().sync();
                }
                // Atomic replace: a crash mid-write leaves the old data intact.
                return tmp.renameTo(dataFile());
            } catch (Exception e) {
                return false;
            }
        }

        @JavascriptInterface
        public void exportFile(String filename, String base64) {
            pendingExport = Base64.decode(base64, Base64.DEFAULT);
            Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT);
            intent.addCategory(Intent.CATEGORY_OPENABLE);
            intent.setType("application/zip");
            intent.putExtra(Intent.EXTRA_TITLE, filename);
            runOnUiThread(() -> startActivityForResult(intent, REQ_EXPORT));
        }

        /* --- OneDrive sign-in (native) --- */

        @JavascriptInterface
        public boolean odSignedIn() {
            JSONObject t = loadTokens();
            return t != null && !t.optString("refresh", "").isEmpty();
        }

        @JavascriptInterface
        public String odAccount() {
            JSONObject t = loadTokens();
            JSONObject a = t == null ? null : t.optJSONObject("account");
            return a == null ? "" : a.toString();
        }

        @JavascriptInterface
        public void odLogin(String authorizeUrl, String verifier, String state, String redirect) {
            try {
                JSONObject pending = new JSONObject();
                pending.put("verifier", verifier);
                pending.put("state", state);
                pending.put("redirect", redirect);
                saveEncrypted("od-pending.bin", pending.toString());
                Intent intent = new Intent(Intent.ACTION_VIEW, Uri.parse(authorizeUrl));
                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                startActivity(intent);
            } catch (Exception e) {
                deliverAuthResult(false, "Could not open Microsoft sign-in: " + e.getMessage());
            }
        }

        /* Short-lived access token for Graph calls; refresh happens natively.
           Runs on the JS bridge thread, never the UI thread. */
        @JavascriptInterface
        public String odAccessToken(boolean force) {
            JSONObject t = loadTokens();
            if (t == null) return "";
            if (!force && System.currentTimeMillis() < t.optLong("exp", 0)) {
                return t.optString("access", "");
            }
            String refresh = t.optString("refresh", "");
            if (refresh.isEmpty()) return "";
            try {
                JSONObject resp = tokenCall(form(
                        "grant_type", "refresh_token",
                        "refresh_token", refresh,
                        "client_id", CLIENT_ID,
                        "scope", SCOPE));
                storeTokenResponse(resp, t);
                return resp.getString("access_token");
            } catch (Exception e) {
                if (e.getMessage() != null && e.getMessage().startsWith("auth:")) {
                    new File(getFilesDir(), "od-token.bin").delete();
                }
                return "";
            }
        }

        @JavascriptInterface
        public void odLogout() {
            new File(getFilesDir(), "od-token.bin").delete();
            new File(getFilesDir(), "od-pending.bin").delete();
        }
    }

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        web = new WebView(this);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setAllowFileAccess(true);
        s.setAllowContentAccess(true);
        /* The embedded UI is a file:// page that must call Graph over HTTPS.
           Only our own asset ever loads in this WebView (external links open
           in the browser), so universal file access is scoped to our code. */
        s.setAllowUniversalAccessFromFileURLs(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        web.addJavascriptInterface(new Bridge(), "UltimaAndroid");
        web.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest req) {
                String url = req.getUrl().toString();
                if (url.startsWith("file:") || url.startsWith("data:") || url.startsWith("blob:")) {
                    return false;
                }
                try {
                    startActivity(new Intent(Intent.ACTION_VIEW, req.getUrl()));
                } catch (Exception ignored) { }
                return true;
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                pageReady = true;
                flushAuthResult();
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback,
                                             FileChooserParams params) {
                if (fileCallback != null) fileCallback.onReceiveValue(null);
                fileCallback = callback;
                Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
                intent.addCategory(Intent.CATEGORY_OPENABLE);
                intent.setType("*/*");
                startActivityForResult(intent, REQ_IMPORT);
                return true;
            }
        });
        setContentView(web);
        web.loadUrl("file:///android_asset/Ultima.html");
        handleAuthRedirect(getIntent() == null ? null : getIntent().getData());
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        handleAuthRedirect(intent == null ? null : intent.getData());
    }

    @Override
    protected void onPause() {
        super.onPause();
        // Flush any pending edit into app-private storage before backgrounding.
        if (web != null) {
            web.evaluateJavascript(
                "window.Ultima&&Ultima.singleFile&&Ultima.singleFile.save()", null);
        }
    }

    @Override
    public void onBackPressed() {
        if (web != null && web.canGoBack()) web.goBack();
        else super.onBackPressed();
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode == REQ_IMPORT && fileCallback != null) {
            Uri[] result = null;
            if (resultCode == RESULT_OK && data != null && data.getData() != null) {
                result = new Uri[]{data.getData()};
            }
            fileCallback.onReceiveValue(result);
            fileCallback = null;
        } else if (requestCode == REQ_EXPORT) {
            if (resultCode == RESULT_OK && data != null && data.getData() != null
                    && pendingExport != null) {
                try (OutputStream out = getContentResolver().openOutputStream(data.getData())) {
                    out.write(pendingExport);
                    Toast.makeText(this, "Exported", Toast.LENGTH_SHORT).show();
                } catch (Exception e) {
                    Toast.makeText(this, "Export failed: " + e.getMessage(),
                            Toast.LENGTH_LONG).show();
                }
            }
            pendingExport = null;
        }
    }
}
