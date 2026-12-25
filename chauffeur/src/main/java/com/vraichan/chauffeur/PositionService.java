package com.vraichan.chauffeur;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.ServiceInfo;
import android.location.Location;
import android.location.LocationListener;
import android.location.LocationManager;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.HandlerThread;
import android.os.IBinder;
import android.os.PowerManager;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.Locale;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * Partage la position pendant une livraison, écran éteint ou autre appli ouverte. Une notification reste
 * affichée tout ce temps. Sans réseau, les positions attendent dans le téléphone et partent ensuite.
 * S'arrête à la pause, à l'arrivée, ou dès que la base répond que la livraison est finie.
 */
public class PositionService extends Service implements LocationListener {

    private static final String CANAL = "livraison";
    private static final int NOTE = 1, NOTE_REPRISE = 2;
    private static final long PAS = 15_000L, ARRET = 60_000L, DISTANCE = 25L;
    private static final int LOT = 200, MAX = 6000;

    private static volatile boolean actif, fini;
    private static volatile int attente;
    private static volatile long dernier;
    private static volatile String jetonActif = "";

    private final HandlerThread fil = new HandlerThread("positions");
    private Handler horloge;
    private LocationManager lm;
    private PowerManager.WakeLock veille;
    private SharedPreferences memoire;
    private JSONArray file = new JSONArray();
    private String url, cle, jeton, reference;
    private Location dernierPoint;
    private long prisA, gpsA;
    private int echecs;
    private final Runnable envoi = new Runnable() {
        @Override
        public void run() {
            envoyer();
        }
    };

    static void demarrer(Context c, String url, String cle, String jeton, String reference) {
        if (actif && jeton.equals(jetonActif)) {
            return;
        }
        Intent i = new Intent(c, PositionService.class).putExtra("url", url).putExtra("cle", cle)
                .putExtra("jeton", jeton).putExtra("reference", reference);
        if (Build.VERSION.SDK_INT >= 26) {
            c.startForegroundService(i);
        } else {
            c.startService(i);
        }
    }

    static void arreter(Context c, String jeton) {
        if (actif && jeton.equals(jetonActif)) {
            c.stopService(new Intent(c, PositionService.class));
        }
    }

    static String etat() {
        return "{\"actif\":" + actif + ",\"fini\":" + fini + ",\"attente\":" + attente + ",\"dernier\":" + dernier + "}";
    }

    @Override
    public void onCreate() {
        super.onCreate();
        memoire = getSharedPreferences("partage", MODE_PRIVATE);
        lm = (LocationManager) getSystemService(LOCATION_SERVICE);
        fil.start();
        horloge = new Handler(fil.getLooper());
        if (Build.VERSION.SDK_INT >= 26) {
            NotificationChannel n = new NotificationChannel(CANAL, "Livraison en cours", NotificationManager.IMPORTANCE_LOW);
            ((NotificationManager) getSystemService(NOTIFICATION_SERVICE)).createNotificationChannel(n);
        }
    }

    @Override
    public int onStartCommand(Intent i, int drapeaux, int id) {
        if (i != null && i.getStringExtra("jeton") != null) {
            memoire.edit().putString("url", i.getStringExtra("url")).putString("cle", i.getStringExtra("cle"))
                    .putString("jeton", i.getStringExtra("jeton")).putString("reference", i.getStringExtra("reference")).apply();
        }
        String j = memoire.getString("jeton", "");       // Android a relancé le service : on reprend la même livraison
        reference = memoire.getString("reference", "");
        try {
            Notification n = notification("Position partagée avec le client", "Livraison " + reference + ". Touchez pour ouvrir.", true);
            if (Build.VERSION.SDK_INT >= 29) {
                startForeground(NOTE, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION);
            } else {
                startForeground(NOTE, n);
            }
        } catch (RuntimeException e) {                    // Android refuse la reprise sans le chauffeur : on l'appelle
            prevenir();
            stopSelf();
            return START_NOT_STICKY;
        }
        if (j.isEmpty()) {
            stopSelf();
            return START_NOT_STICKY;
        }
        if (j.equals(jeton)) {
            return START_STICKY;
        }
        url = memoire.getString("url", "");
        cle = memoire.getString("cle", "");
        jeton = j;
        jetonActif = j;
        actif = true;
        fini = false;
        dernier = 0;
        ((NotificationManager) getSystemService(NOTIFICATION_SERVICE)).cancel(NOTE_REPRISE);
        horloge.post(new Runnable() {
            @Override
            public void run() {
                try {
                    file = new JSONArray(memoire.getString("file_" + jeton, "[]"));
                } catch (JSONException e) {
                    file = new JSONArray();
                }
                attente = file.length();
                envoyer();
            }
        });
        if (veille == null) {
            veille = ((PowerManager) getSystemService(POWER_SERVICE)).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "vraichan:livraison");
            veille.acquire(72 * 3_600_000L);
        }
        ecouter(LocationManager.GPS_PROVIDER);
        ecouter(LocationManager.NETWORK_PROVIDER);
        return START_STICKY;
    }

    private void ecouter(String source) {
        try {
            if (lm.getAllProviders().contains(source)) {
                lm.requestLocationUpdates(source, 10_000L, 0f, this, fil.getLooper());
            }
        } catch (SecurityException e) {
            prevenir();                                   // autorisation retirée en route
            stopSelf();
        }
    }

    /* Un point toutes les 15 s au plus, seulement si le camion a bougé de 25 m, ou une fois par minute à l'arrêt.
       La position du réseau mobile, moins précise, ne sert que si le GPS se tait depuis 45 s. */
    @Override
    public void onLocationChanged(Location l) {
        long t = System.currentTimeMillis();
        if (LocationManager.GPS_PROVIDER.equals(l.getProvider())) {
            gpsA = t;
        } else if (t - gpsA < 45_000L) {
            return;
        }
        if (dernierPoint != null) {
            long d = t - prisA;
            if (d < PAS || (d < ARRET && dernierPoint.distanceTo(l) < DISTANCE)) {
                return;
            }
        }
        dernierPoint = l;
        prisA = t;
        try {
            file.put(new JSONObject().put("t", t).put("lat", arrondi(l.getLatitude())).put("lng", arrondi(l.getLongitude()))
                    .put("p", Math.round(l.getAccuracy())));
        } catch (JSONException e) {
            return;
        }
        if (file.length() > MAX) {
            file = reste(1);
        }
        garder();
        envoyer();
    }

    private static double arrondi(double x) {
        return Math.round(x * 1e6) / 1e6;
    }

    private JSONArray reste(int depuis) {
        JSONArray r = new JSONArray();
        for (int k = depuis; k < file.length(); k++) {
            r.put(file.opt(k));
        }
        return r;
    }

    private void garder() {
        attente = file.length();
        memoire.edit().putString("file_" + jeton, file.toString()).apply();
    }

    private void envoyer() {
        horloge.removeCallbacks(envoi);
        int n = Math.min(file.length(), LOT);
        if (n == 0 || !actif) {
            return;
        }
        String reponse;
        try {
            long t = System.currentTimeMillis();
            JSONArray lot = new JSONArray();
            for (int k = 0; k < n; k++) {
                JSONObject p = file.getJSONObject(k);
                lot.put(new JSONObject().put("age", Math.max(0, (t - p.getLong("t")) / 1000.0))
                        .put("lat", p.getDouble("lat")).put("lng", p.getDouble("lng")).put("p", p.getInt("p")));
            }
            reponse = appel(new JSONObject().put("p_jeton", jeton).put("p_points", lot).toString());
        } catch (Exception e) {                           // pas de réseau : nouvel essai de plus en plus espacé, 1 min au plus
            echecs++;
            horloge.postDelayed(envoi, Math.min(5_000L * echecs, 60_000L));
            return;
        }
        echecs = 0;
        file = reste(n);
        garder();
        if (reponse.contains("en_route")) {
            dernier = System.currentTimeMillis();
            if (file.length() > 0) {
                horloge.post(envoi);
            }
        } else {                                          // « fini » ou « pause » : on arrête tout de suite
            fini = reponse.contains("fini");
            if (fini) {
                memoire.edit().remove("file_" + jeton).remove("jeton").apply();
            }
            stopSelf();
        }
    }

    private String appel(String corps) throws Exception {
        HttpURLConnection c = (HttpURLConnection) new URL(url + "/rest/v1/rpc/suivi_positions").openConnection();
        try {
            c.setConnectTimeout(15_000);
            c.setReadTimeout(15_000);
            c.setRequestMethod("POST");
            c.setDoOutput(true);
            c.setRequestProperty("Content-Type", "application/json");
            c.setRequestProperty("apikey", cle);
            c.getOutputStream().write(corps.getBytes("UTF-8"));
            if (c.getResponseCode() != 200) {
                throw new Exception("réponse " + c.getResponseCode());
            }
            InputStream in = c.getInputStream();
            ByteArrayOutputStream o = new ByteArrayOutputStream();
            byte[] b = new byte[1024];
            for (int k; (k = in.read(b)) > 0; ) {
                o.write(b, 0, k);
            }
            return o.toString("UTF-8");
        } finally {
            c.disconnect();
        }
    }

    private Notification notification(String titre, String texte, boolean fixe) {
        PendingIntent p = PendingIntent.getActivity(this, 0, new Intent(this, MainActivity.class),
                Build.VERSION.SDK_INT >= 23 ? PendingIntent.FLAG_IMMUTABLE : 0);
        Notification.Builder b = Build.VERSION.SDK_INT >= 26 ? new Notification.Builder(this, CANAL) : new Notification.Builder(this);
        return b.setSmallIcon(R.drawable.ic_camion).setContentTitle(titre).setContentText(texte).setContentIntent(p)
                .setOngoing(fixe).setAutoCancel(!fixe).setShowWhen(false).build();
    }

    private void prevenir() {
        ((NotificationManager) getSystemService(NOTIFICATION_SERVICE)).notify(NOTE_REPRISE,
                notification("Le partage de position s'est arrêté", "Touchez pour reprendre la livraison.", false));
    }

    @Override
    public void onDestroy() {
        actif = false;
        jetonActif = "";
        lm.removeUpdates(this);
        horloge.removeCallbacksAndMessages(null);
        fil.quitSafely();
        if (veille != null && veille.isHeld()) {
            veille.release();
        }
        super.onDestroy();
    }

    @Override
    public void onStatusChanged(String s, int i, Bundle b) {
    }

    @Override
    public void onProviderEnabled(String s) {
    }

    @Override
    public void onProviderDisabled(String s) {
    }

    @Override
    public IBinder onBind(Intent i) {
        return null;
    }
}
