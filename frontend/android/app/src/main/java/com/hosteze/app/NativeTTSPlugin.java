package com.hosteze.app;

import android.media.AudioAttributes;
import android.os.Build;
import android.os.Bundle;
import android.speech.tts.TextToSpeech;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.util.Locale;
import java.util.UUID;

/**
 * Lightweight built-in Capacitor bridge around Android's native TextToSpeech engine.
 * Android System WebView does not implement window.speechSynthesis, so this plugin
 * delivers crisp spoken Tambola & Party Game callouts over phone and Bluetooth speakers
 * with zero external Gradle dependencies.
 */
@CapacitorPlugin(name = "NativeTTS")
public class NativeTTSPlugin extends Plugin implements TextToSpeech.OnInitListener {

    private TextToSpeech tts;
    private boolean isReady = false;
    private String pendingText = null;
    private float pendingRate = 0.96f;
    private float pendingPitch = 1.04f;

    @Override
    public void load() {
        super.load();
        initEngine();
    }

    private synchronized void initEngine() {
        if (tts != null) return;
        try {
            tts = new TextToSpeech(getContext(), this);
        } catch (Exception ignored) {
            tts = null;
            isReady = false;
        }
    }

    @Override
    public synchronized void onInit(int status) {
        if (status == TextToSpeech.SUCCESS && tts != null) {
            int langResult = tts.setLanguage(Locale.getDefault());
            if (langResult == TextToSpeech.LANG_MISSING_DATA || langResult == TextToSpeech.LANG_NOT_SUPPORTED) {
                tts.setLanguage(Locale.US);
            }
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
                AudioAttributes attrs = new AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_MEDIA)
                    .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                    .build();
                tts.setAudioAttributes(attrs);
            }
            isReady = true;

            if (pendingText != null) {
                speakInternal(pendingText, pendingRate, pendingPitch);
                pendingText = null;
            }
        } else {
            isReady = false;
        }
    }

    private synchronized void speakInternal(String text, float rate, float pitch) {
        if (tts == null) return;
        tts.setSpeechRate(Math.max(0.5f, Math.min(2.0f, rate)));
        tts.setPitch(Math.max(0.5f, Math.min(2.0f, pitch)));
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
            Bundle params = new Bundle();
            tts.speak(text, TextToSpeech.QUEUE_FLUSH, params, UUID.randomUUID().toString());
        } else {
            tts.speak(text, TextToSpeech.QUEUE_FLUSH, null);
        }
    }

    @PluginMethod
    public void speak(PluginCall call) {
        String text = call.getString("text", "");
        if (text == null || text.trim().isEmpty()) {
            call.resolve();
            return;
        }
        Float rateObj = call.getFloat("rate", 0.96f);
        Float pitchObj = call.getFloat("pitch", 1.04f);
        float rate = rateObj != null ? rateObj : 0.96f;
        float pitch = pitchObj != null ? pitchObj : 1.04f;

        synchronized (this) {
            if (tts == null) {
                initEngine();
            }
            if (isReady && tts != null) {
                speakInternal(text.trim(), rate, pitch);
            } else {
                pendingText = text.trim();
                pendingRate = rate;
                pendingPitch = pitch;
            }
        }

        JSObject ret = new JSObject();
        ret.put("spoken", true);
        call.resolve(ret);
    }

    @PluginMethod
    public void stop(PluginCall call) {
        synchronized (this) {
            pendingText = null;
            if (tts != null) {
                tts.stop();
            }
        }
        call.resolve();
    }

    @Override
    protected synchronized void handleOnDestroy() {
        pendingText = null;
        isReady = false;
        if (tts != null) {
            try {
                tts.stop();
                tts.shutdown();
            } catch (Exception ignored) {
            }
            tts = null;
        }
        super.handleOnDestroy();
    }
}
