package com.hosteze.app;

import com.getcapacitor.BridgeActivity;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.graphics.Color;
import android.os.Build;
import android.os.Bundle;
import android.view.View;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;

public class MainActivity extends BridgeActivity {
    
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(NativeTTSPlugin.class);
        super.onCreate(savedInstanceState);
        applySystemBarSafeInsets();
        createNotificationChannels();
    }

    /**
     * Android 15+ (targetSdk 35/36) enforces edge-to-edge drawing behind system status
     * and navigation bars. Apply WindowInsets padding on the root content container so
     * headers, modals, and bottom action bars never collide with system bars or cutouts.
     */
    private void applySystemBarSafeInsets() {
        getWindow().getDecorView().setBackgroundColor(Color.parseColor("#0F172A"));
        WindowInsetsControllerCompat controller =
            new WindowInsetsControllerCompat(getWindow(), getWindow().getDecorView());
        controller.setAppearanceLightStatusBars(false);
        controller.setAppearanceLightNavigationBars(false);

        View contentView = findViewById(android.R.id.content);
        if (contentView != null) {
            contentView.setBackgroundColor(Color.parseColor("#0F172A"));
            ViewCompat.setOnApplyWindowInsetsListener(contentView, (v, windowInsets) -> {
                Insets bars = windowInsets.getInsets(
                    WindowInsetsCompat.Type.systemBars()
                        | WindowInsetsCompat.Type.displayCutout()
                        | WindowInsetsCompat.Type.ime()
                );
                v.setPadding(bars.left, bars.top, bars.right, bars.bottom);
                return WindowInsetsCompat.CONSUMED;
            });
        }
    }
    
    /**
     * Create notification channels for Android O+ (API 26+)
     * Required for push notifications to work on Android 8.0 and higher
     */
    private void createNotificationChannels() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            // Create default channel for OneSignal
            NotificationChannel defaultChannel = new NotificationChannel(
                "onesignal_default",
                "General Notifications",
                NotificationManager.IMPORTANCE_HIGH
            );
            defaultChannel.setDescription("General app notifications");
            defaultChannel.enableVibration(true);
            defaultChannel.setShowBadge(true);
            defaultChannel.enableLights(true);
            
            // Create high priority channel for important notifications
            NotificationChannel highPriorityChannel = new NotificationChannel(
                "OneSignal",
                "Important Notifications",
                NotificationManager.IMPORTANCE_HIGH
            );
            highPriorityChannel.setDescription("Important app notifications");
            highPriorityChannel.enableVibration(true);
            highPriorityChannel.setShowBadge(true);
            highPriorityChannel.enableLights(true);
            
            // Register channels with the system
            NotificationManager notificationManager = getSystemService(NotificationManager.class);
            if (notificationManager != null) {
                notificationManager.createNotificationChannel(defaultChannel);
                notificationManager.createNotificationChannel(highPriorityChannel);
            }
        }
    }
}
