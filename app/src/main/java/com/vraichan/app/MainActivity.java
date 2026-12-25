package com.vraichan.app;

import android.app.Activity;
import android.content.Intent;
import android.graphics.Color;
import android.graphics.Insets;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.view.WindowInsets;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;

/**
 * L'appli affiche la page en ligne : chaque mise à jour publiée arrive chez tous les clients.
 * Sans réseau : dernière page reçue, puis, à défaut, la copie livrée dans l'APK.
 */
public class MainActivity extends Activity {

    private static final String PAGE = "https://vraichan.github.io/vraichan-app/";
    private static final String COPIE = "file:///android_asset/index.html";
    private static final int EN_LIGNE = 0;
    private static final int DERNIERE_RECUE = 1;
    private static final int COPIE_APK = 2;
    private static final long ATTENTE = 10_000L;
    private static final long PERIME = 30 * 60_000L;

    private final Handler horloge = new Handler(Looper.getMainLooper());
    private final Runnable tropLent = new Runnable() {
        @Override
        public void run() {
            secours(etape);
        }
    };
    private WebView web;
    private int etape;
    private boolean effacerHistorique;
    private long quitteA;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        web = new WebView(this);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        // Permet à la page de savoir qu'elle est ouverte dans l'appli.
        s.setUserAgentString(s.getUserAgentString() + " VRAICHAN-Appli");
        web.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, String url) {
                if (url.startsWith("file:") || estPageAppli(url)) {
                    return false;
                }
                try {
                    startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(url)));
                } catch (Exception e) {
                    // aucune application pour ouvrir ce lien
                }
                return true;
            }

            // Appelée pour la page principale seulement, sur toutes les versions d'Android.
            @Override
            public void onReceivedError(WebView view, int code, String description, String url) {
                secoursApres();
            }

            @Override
            public void onReceivedHttpError(WebView view, WebResourceRequest demande, WebResourceResponse reponse) {
                if (demande.isForMainFrame()) {
                    secoursApres();
                }
            }

            @Override
            public void onPageCommitVisible(WebView view, String url) {
                horloge.removeCallbacks(tropLent);
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                if (Build.VERSION.SDK_INT < 23) {
                    horloge.removeCallbacks(tropLent);
                }
                if (effacerHistorique) {
                    effacerHistorique = false;
                    view.clearHistory();
                }
            }
        });
        charger(EN_LIGNE);
        setContentView(cadre());
    }

    /** Android 15 et plus : la page s'arrête aux barres du téléphone et au clavier, sur fond vert VRAICHAN. */
    private FrameLayout cadre() {
        FrameLayout cadre = new FrameLayout(this);
        cadre.setBackgroundColor(Color.rgb(0x24, 0x47, 0x1b));
        cadre.addView(web);
        if (Build.VERSION.SDK_INT >= 30) {
            cadre.setOnApplyWindowInsetsListener((v, w) -> {
                Insets i = w.getInsets(WindowInsets.Type.systemBars()
                        | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
                v.setPadding(i.left, i.top, i.right, i.bottom);
                return WindowInsets.CONSUMED;
            });
        }
        return cadre;
    }

    private static boolean estPageAppli(String url) {
        String u = url.split("[?#]", 2)[0];
        return u.equals(PAGE) || u.equals(PAGE + "index.html");
    }

    private void charger(int nouvelleEtape) {
        etape = nouvelleEtape;
        effacerHistorique = true;
        horloge.removeCallbacks(tropLent);
        web.getSettings().setCacheMode(etape == DERNIERE_RECUE
                ? WebSettings.LOAD_CACHE_ELSE_NETWORK : WebSettings.LOAD_DEFAULT);
        if (etape != COPIE_APK) {
            horloge.postDelayed(tropLent, ATTENTE);
        }
        web.loadUrl(etape == COPIE_APK ? COPIE : PAGE);
    }

    private void secoursApres() {
        final int echec = etape;
        horloge.post(new Runnable() {
            @Override
            public void run() {
                secours(echec);
            }
        });
    }

    private void secours(int echec) {
        if (web != null && echec == etape && etape < COPIE_APK) {
            charger(etape + 1);
        }
    }

    @Override
    protected void onStop() {
        super.onStop();
        quitteA = SystemClock.elapsedRealtime();
    }

    @Override
    protected void onRestart() {
        super.onRestart();
        // Au retour après une longue absence : on reprend la dernière version en ligne.
        if (SystemClock.elapsedRealtime() - quitteA > PERIME) {
            charger(EN_LIGNE);
        }
    }

    @Override
    protected void onDestroy() {
        horloge.removeCallbacksAndMessages(null);
        web.destroy();
        web = null;
        super.onDestroy();
    }

    @Override
    public void onBackPressed() {
        if (web != null && web.canGoBack()) {
            web.goBack();
        } else {
            super.onBackPressed();
        }
    }
}
