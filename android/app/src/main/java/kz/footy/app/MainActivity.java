package kz.footy.app;

import android.os.Bundle;
import android.view.View;
import androidx.core.content.ContextCompat;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    // Capacitor's SystemBars plugin repaints the window with one flat colour. Footy wants two:
    // green under the status bar (the header) and dark under the navigation bar (the tab bar).
    private void paintBars() {
        View decor = getWindow().getDecorView();
        decor.post(() -> decor.setBackground(ContextCompat.getDrawable(this, R.drawable.footy_window)));
    }

    @Override
    public void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        paintBars();
    }

    @Override
    public void onResume() {
        super.onResume();
        paintBars();
    }
}
