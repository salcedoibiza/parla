package app.parla.talk;

import android.util.Log;

import com.google.common.util.concurrent.ListenableFuture;
import com.google.mlkit.genai.common.DownloadCallback;
import com.google.mlkit.genai.common.FeatureStatus;
import com.google.mlkit.genai.common.GenAiException;
import com.google.mlkit.genai.prompt.GenerateContentRequest;
import com.google.mlkit.genai.prompt.GenerateContentResponse;
import com.google.mlkit.genai.prompt.Generation;
import com.google.mlkit.genai.prompt.TextPart;
import com.google.mlkit.genai.prompt.java.GenerativeModelFutures;

import org.json.JSONObject;

import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Gemini Nano, el modelo de Google que llevan dentro algunos móviles recientes (ML Kit GenAI).
 * Es gratis y funciona sin internet. En los móviles que no lo tienen, el estado es "unavailable"
 * y la app sigue con ML Kit. Esta clase solo se carga en Android 8 o posterior.
 */
class Nano {
    static final String TAG = "ParlaNano";

    final Bridge bridge;
    final ExecutorService pool = Executors.newSingleThreadExecutor();
    GenerativeModelFutures model;

    Nano(Bridge bridge) { this.bridge = bridge; }

    GenerativeModelFutures model() {
        if (model == null) model = GenerativeModelFutures.from(Generation.INSTANCE.getClient());
        return model;
    }

    void check() {
        pool.execute(new Runnable() {
            public void run() {
                String st = "unavailable";
                String name = "";
                try {
                    int s = model().checkStatus().get();
                    if (s == FeatureStatus.AVAILABLE) st = "available";
                    else if (s == FeatureStatus.DOWNLOADABLE) st = "downloadable";
                    else if (s == FeatureStatus.DOWNLOADING) st = "downloading";
                    if (s == FeatureStatus.AVAILABLE) {
                        try { name = model().getBaseModelName().get(); } catch (Throwable t) { }
                        try { model().warmup(); } catch (Throwable t) { }
                    }
                } catch (Throwable t) {
                    Log.i(TAG, "no disponible: " + t);
                }
                emitStatus(st, name);
            }
        });
    }

    void emitStatus(String st, String name) {
        try {
            JSONObject o = bridge.ev("nanostatus");
            o.put("status", st);
            o.put("model", name == null ? "" : name);
            bridge.emit(o);
        } catch (Throwable t) { }
    }

    void download() {
        pool.execute(new Runnable() {
            public void run() {
                try {
                    emitStatus("downloading", "");
                    model().download(new DownloadCallback() {
                        public void onDownloadStarted(long bytes) { }
                        public void onDownloadProgress(long bytes) { }
                        public void onDownloadCompleted() { check(); }
                        public void onDownloadFailed(GenAiException e) {
                            Log.w(TAG, "download", e);
                            check();
                        }
                    });
                } catch (Throwable t) {
                    Log.w(TAG, "download", t);
                    check();
                }
            }
        });
    }

    void generate(final String id, final String prompt) {
        try {
            GenerateContentRequest.Builder b = new GenerateContentRequest.Builder(new TextPart(prompt));
            b.setTemperature(0.1f);
            b.setTopK(10);
            b.setCandidateCount(1);
            final ListenableFuture<GenerateContentResponse> f = model().generateContent(b.build());
            f.addListener(new Runnable() {
                public void run() {
                    try {
                        reply(id, true, f.get().getCandidates().get(0).getText());
                    } catch (Throwable t) {
                        reply(id, false, String.valueOf(t.getMessage()));
                    }
                }
            }, pool);
        } catch (Throwable t) {
            reply(id, false, String.valueOf(t.getMessage()));
        }
    }

    void reply(String id, boolean ok, String text) {
        try {
            JSONObject o = bridge.ev("nano");
            o.put("id", id);
            o.put("ok", ok);
            o.put(ok ? "text" : "error", text);
            bridge.emit(o);
        } catch (Throwable t) { }
    }

    void close() { pool.shutdown(); }
}
