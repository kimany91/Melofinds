package io.github.kimany91.melofinds;

import android.os.Bundle;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebView;

import com.getcapacitor.BridgeActivity;
import com.getcapacitor.WebViewListener;

public class MainActivity extends BridgeActivity {

    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(MelofindsNativePlugin.class);
        super.onCreate(savedInstanceState);
        // La page a été fermée par Android (souvent : plus assez de mémoire pendant Whisper ou une
        // vidéo). Sans ça, toute l'appli se ferme d'un coup ; ici elle se rouvre simplement, et la
        // page dit ce qui s'est passé (et prend un modèle de paroles plus léger).
        if (bridge != null) {
            bridge.addWebViewListener(new WebViewListener() {
                @Override
                @android.annotation.TargetApi(26)
                public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
                    runOnUiThread(() -> {
                        if (!isFinishing() && !isDestroyed()) recreate();
                    });
                    return true;
                }
            });
        }
    }
}
