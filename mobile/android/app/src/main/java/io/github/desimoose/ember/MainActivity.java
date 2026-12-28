package io.github.desimoose.ember;

import android.content.pm.ApplicationInfo;
import android.os.Bundle;
import android.view.WindowManager;
import androidx.activity.EdgeToEdge;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(EmberPlugin.class);
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
        // Keeps balances out of the app switcher, screenshots and screen recordings.
        // Debug builds skip it so tests can look at the screen.
        boolean debug = (getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0;
        if (!debug) getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
    }
}
