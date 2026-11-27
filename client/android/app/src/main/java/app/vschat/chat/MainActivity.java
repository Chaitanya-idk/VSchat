package app.vschat.chat;

import android.os.Bundle;
import android.view.WindowManager;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        // Real screenshot prevention: FLAG_SECURE makes the OS refuse screenshots and
        // screen recordings of this app (they come out black), and hides the content
        // in the recent-apps switcher. This is what a website can't do.
        getWindow().setFlags(WindowManager.LayoutParams.FLAG_SECURE, WindowManager.LayoutParams.FLAG_SECURE);
        super.onCreate(savedInstanceState);
    }
}
