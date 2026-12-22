package app.parla.talk;

import android.annotation.TargetApi;
import android.content.Context;
import android.content.Intent;
import android.net.ConnectivityManager;
import android.net.NetworkCapabilities;
import android.os.Build;
import android.speech.RecognitionSupport;
import android.speech.RecognitionSupportCallback;
import android.speech.RecognizerIntent;
import android.speech.SpeechRecognizer;
import android.util.Log;

import org.json.JSONObject;

import java.util.List;
import java.util.Locale;

/** Dictado sin internet con el reconocimiento de voz que ya trae Android (12 o posterior). */
class OfflineSpeech {
    static final String TAG = "ParlaSttLocal";

    static boolean available(Context c) {
        try {
            return Build.VERSION.SDK_INT >= 31 && SpeechRecognizer.isOnDeviceRecognitionAvailable(c);
        } catch (Throwable t) {
            return false;
        }
    }

    @TargetApi(31)
    static SpeechRecognizer create(Context c) {
        return SpeechRecognizer.createOnDeviceSpeechRecognizer(c);
    }

    /** ¿Hay internet de verdad (no solo wifi sin salida)? */
    static boolean online(Context c) {
        try {
            ConnectivityManager cm = (ConnectivityManager) c.getSystemService(Context.CONNECTIVITY_SERVICE);
            NetworkCapabilities n = cm.getNetworkCapabilities(cm.getActiveNetwork());
            return n != null && n.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
                    && n.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED);
        } catch (Throwable t) {
            return true;
        }
    }

    static Intent intent(String bcp) {
        Intent i = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
        i.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
        i.putExtra(RecognizerIntent.EXTRA_LANGUAGE, bcp);
        return i;
    }

    static boolean has(List<String> tags, String bcp) {
        if (tags == null) return false;
        String base = Locale.forLanguageTag(bcp).getLanguage();
        for (String t : tags) {
            if (bcp.equalsIgnoreCase(t)) return true;
        }
        // Otra región del mismo idioma también sirve (p. ej. es-US para es-ES)
        for (String t : tags) {
            if (base.equals(Locale.forLanguageTag(t).getLanguage())) return true;
        }
        return false;
    }

    /** Estado del dictado sin internet para un idioma: installed | pending | downloadable | unsupported | unknown. */
    static void check(final Bridge b, final String bcp) {
        if (!available(b.activity)) { emit(b, bcp, "unsupported"); return; }
        if (Build.VERSION.SDK_INT < 33) { emit(b, bcp, "unknown"); return; }
        check33(b, bcp);
    }

    @TargetApi(33)
    static void check33(final Bridge b, final String bcp) {
        try {
            final SpeechRecognizer r = create(b.activity);
            r.checkRecognitionSupport(intent(bcp), b.activity.getMainExecutor(), new RecognitionSupportCallback() {
                @Override
                public void onSupportResult(RecognitionSupport s) {
                    String st = "unsupported";
                    if (has(s.getInstalledOnDeviceLanguages(), bcp)) { st = "installed"; b.noLocal.remove(bcp); }
                    else if (has(s.getPendingOnDeviceLanguages(), bcp)) st = "pending";
                    else if (has(s.getSupportedOnDeviceLanguages(), bcp)) st = "downloadable";
                    emit(b, bcp, st);
                    r.destroy();
                }

                @Override
                public void onError(int error) {
                    emit(b, bcp, "unknown");
                    r.destroy();
                }
            });
        } catch (Throwable t) {
            Log.w(TAG, "check", t);
            emit(b, bcp, "unknown");
        }
    }

    static void download(final Bridge b, final String bcp) {
        if (Build.VERSION.SDK_INT < 33 || !available(b.activity)) { emit(b, bcp, "unsupported"); return; }
        download33(b, bcp);
    }

    @TargetApi(33)
    static void download33(final Bridge b, final String bcp) {
        try {
            final SpeechRecognizer r = create(b.activity);
            r.triggerModelDownload(intent(bcp));
            emit(b, bcp, "pending");
            b.main.postDelayed(new Runnable() {
                public void run() { try { r.destroy(); } catch (Throwable t) { } }
            }, 60000);
        } catch (Throwable t) {
            Log.w(TAG, "download", t);
            emit(b, bcp, "unknown");
        }
    }

    static void emit(Bridge b, String bcp, String status) {
        try {
            JSONObject o = b.ev("sttoffline");
            o.put("lang", bcp);
            o.put("status", status);
            b.emit(o);
        } catch (Throwable t) { }
    }
}
