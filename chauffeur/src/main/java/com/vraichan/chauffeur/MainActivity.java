package com.vraichan.chauffeur;

import android.Manifest;
import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageManager;
import android.location.LocationManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.PowerManager;
import android.provider.Settings;
import android.webkit.JavascriptInterface;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.util.ArrayList;
import java.util.List;
import java.util.regex.Pattern;

/**
 * Affiche la page du chauffeur, livrée dans l'appli, et lui prête le GPS du téléphone.
 * Aucune page d'internet ne s'ouvre ici : les autres liens partent dans le navigateur, WhatsApp ou le téléphone.
 */
public class MainActivity extends Activity {

    // La page se présente comme celle du site, mais ses fichiers viennent toujours de l'appli.
    private static final String SITE = "https://vraichan.com/";
    private static final String PAGE = SITE + "suivi/chauffeur.html";
    private static final Pattern JETON = Pattern.compile("[0-9a-f]{32}");
    private WebView web;

    @Override
    protected void onCreate(Bundle etat) {
        super.onCreate(etat);
        web = new WebView(this);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setAllowFileAccess(false);
        if ((getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0) {
            s.setMixedContentMode(WebSettings.MIXED_CONTENT_ALWAYS_ALLOW);       // essais : base locale sans https
        }
        web.addJavascriptInterface(new Gps(), "VraichanGPS");
        web.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest r) {
                String u = r.getUrl().toString().split("[?#]", 2)[0];
                if (!u.startsWith(SITE)) {
                    return null;          // appels à la base
                }
                try {
                    String type = u.endsWith(".html") ? "text/html" : u.endsWith(".js") ? "text/javascript"
                            : u.endsWith(".css") ? "text/css" : u.endsWith(".png") ? "image/png" : "font/woff2";
                    return new WebResourceResponse(type, "utf-8", getAssets().open(u.substring(SITE.length())));
                } catch (IOException e) {
                    return new WebResourceResponse("text/plain", "utf-8", new ByteArrayInputStream(new byte[0]));
                }
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView v, String url) {
                if (url.split("#", 2)[0].equals(PAGE)) {
                    return false;
                }
                ouvrir(new Intent(Intent.ACTION_VIEW, Uri.parse(url)));
                return true;
            }
        });
        setContentView(web);
        web.loadUrl(adresse(getIntent()));
    }

    @Override
    protected void onNewIntent(Intent i) {
        super.onNewIntent(i);
        if (jeton(i) != null) {
            web.loadUrl(adresse(i));
        }
    }

    private static String jeton(Intent i) {
        Uri u = i == null ? null : i.getData();
        String j = u == null ? null : u.getLastPathSegment();
        return j != null && JETON.matcher(j).matches() ? j : null;
    }

    /** Livraison du lien touché, sinon la dernière ouverte sur ce téléphone. */
    private String adresse(Intent i) {
        SharedPreferences p = getSharedPreferences("page", MODE_PRIVATE);
        String j = jeton(i);
        if (j != null) {
            p.edit().putString("jeton", j).apply();
        } else {
            j = p.getString("jeton", "");
        }
        return PAGE + "#" + j;
    }

    private void ouvrir(Intent i) {
        try {
            startActivity(i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
        } catch (Exception e) {
            // aucune application pour ouvrir ce lien
        }
    }

    private boolean accordee(String permission) {
        return Build.VERSION.SDK_INT < 23 || checkSelfPermission(permission) == PackageManager.PERMISSION_GRANTED;
    }

    private void repondre() {
        boolean ok = accordee(Manifest.permission.ACCESS_FINE_LOCATION);
        LocationManager lm = (LocationManager) getSystemService(Context.LOCATION_SERVICE);
        if (ok && !lm.isProviderEnabled(LocationManager.GPS_PROVIDER)) {
            ok = false;                   // localisation coupée sur le téléphone : on ouvre le bon réglage
            ouvrir(new Intent(Settings.ACTION_LOCATION_SOURCE_SETTINGS));
        }
        web.evaluateJavascript("window.surAutorisation && surAutorisation(" + ok + ")", null);
    }

    @Override
    public void onRequestPermissionsResult(int code, String[] permissions, int[] resultats) {
        repondre();
    }

    @Override
    protected void onDestroy() {
        web.destroy();                    // le partage continue dans PositionService
        super.onDestroy();
    }

    /** Appelée par la page chauffeur.js. */
    private class Gps {
        @JavascriptInterface
        public void autoriser() {
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    List<String> l = new ArrayList<>();
                    if (!accordee(Manifest.permission.ACCESS_FINE_LOCATION)) {
                        l.add(Manifest.permission.ACCESS_FINE_LOCATION);
                        l.add(Manifest.permission.ACCESS_COARSE_LOCATION);
                    }
                    if (Build.VERSION.SDK_INT >= 33 && !accordee(Manifest.permission.POST_NOTIFICATIONS)) {
                        l.add(Manifest.permission.POST_NOTIFICATIONS);
                    }
                    if (l.isEmpty() || Build.VERSION.SDK_INT < 23) {
                        repondre();
                    } else {
                        requestPermissions(l.toArray(new String[0]), 1);
                    }
                }
            });
        }

        @JavascriptInterface
        public void demarrer(final String url, final String cle, final String jeton, final String reference) {
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    if (accordee(Manifest.permission.ACCESS_FINE_LOCATION) && JETON.matcher(jeton).matches()) {
                        PositionService.demarrer(MainActivity.this, url, cle, jeton, reference);
                    }
                }
            });
        }

        @JavascriptInterface
        public void arreter(String jeton) {
            PositionService.arreter(MainActivity.this, jeton);
        }

        @JavascriptInterface
        public String etat() {
            return PositionService.etat();
        }

        @JavascriptInterface
        public boolean batterieLimitee() {
            return Build.VERSION.SDK_INT >= 23
                    && !((PowerManager) getSystemService(Context.POWER_SERVICE)).isIgnoringBatteryOptimizations(getPackageName());
        }

        @JavascriptInterface
        public void reglerBatterie() {
            if (Build.VERSION.SDK_INT >= 23) {
                ouvrir(new Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS));
            }
        }
    }
}
