package icu.dschat.app;

import android.annotation.SuppressLint;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.view.View;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import androidx.appcompat.app.AppCompatActivity;
import org.json.JSONObject;

/**
 * 应用内充值页：用 WebView 打开 platform.deepseek.com/top_up。
 * 先把 userToken 写进同源 localStorage，再刷新一次，让页面按已登录状态渲染；
 * 之后用脚本隐藏「在线充值 / 对公汇款」这组选项卡。
 */
public class TopUpActivity extends AppCompatActivity {

    static final String EXTRA_TOKEN = "token";

    private static final String URL = "https://platform.deepseek.com/top_up";

    /** 找到同时包含「在线充值」「对公汇款」的最小容器并隐藏 */
    private static final String HIDE_TABS_JS =
            "(function(){"
                    + "if(window.__dsHideTopUpTabs){window.__dsHideTopUpTabs();return;}"
                    + "function hide(){"
                    + "var nodes=document.querySelectorAll('div,span,button');"
                    + "for(var i=0;i<nodes.length;i++){"
                    + "var el=nodes[i];"
                    + "if(el.childElementCount===0&&el.textContent&&el.textContent.trim()==='对公汇款'){"
                    + "var p=el;"
                    + "for(var j=0;j<6&&p.parentElement;j++){"
                    + "p=p.parentElement;"
                    + "if(p.textContent&&p.textContent.indexOf('在线充值')>=0&&p.childElementCount<=6){"
                    + "p.style.display='none';break;"
                    + "}"
                    + "}"
                    + "}"
                    + "}"
                    + "}"
                    + "window.__dsHideTopUpTabs=hide;"
                    + "hide();"
                    + "new MutationObserver(hide).observe(document.body,{childList:true,subtree:true});"
                    + "})();";

    private WebView webView;
    private String token = "";
    private boolean injected = false;

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        setContentView(R.layout.activity_top_up);
        token = getIntent().getStringExtra(EXTRA_TOKEN);
        if (token == null) {
            token = "";
        }

        findViewById(R.id.top_up_close).setOnClickListener((View view) -> finish());

        webView = findViewById(R.id.top_up_webview);
        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(true);
        settings.setSupportMultipleWindows(false);
        settings.setLoadWithOverviewMode(false);

        webView.setWebViewClient(
                new WebViewClient() {
                    @Override
                    public void onPageFinished(WebView view, String url) {
                        if (!injected && !token.isEmpty()) {
                            injected = true;
                            String script =
                                    "try{localStorage.setItem('userToken',"
                                            + JSONObject.quote(token)
                                            + ");}catch(e){}";
                            view.evaluateJavascript(script, value -> view.reload());
                            return;
                        }
                        view.evaluateJavascript(HIDE_TABS_JS, null);
                    }

                    @Override
                    public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                        Uri uri = request.getUrl();
                        String scheme = uri.getScheme();
                        if ("http".equals(scheme) || "https".equals(scheme)) {
                            return false;
                        }
                        // 支付宝 / 微信等 App 的深链交给系统处理
                        try {
                            startActivity(new Intent(Intent.ACTION_VIEW, uri));
                        } catch (Exception ignored) {
                            // 没有对应 App 时留在当前页
                        }
                        return true;
                    }
                });

        if (savedInstanceState == null) {
            webView.loadUrl(URL);
        } else {
            webView.restoreState(savedInstanceState);
        }
    }

    @Override
    protected void onSaveInstanceState(Bundle outState) {
        super.onSaveInstanceState(outState);
        if (webView != null) {
            webView.saveState(outState);
        }
    }

    @Override
    public void onBackPressed() {
        if (webView != null && webView.canGoBack()) {
            webView.goBack();
            return;
        }
        super.onBackPressed();
    }

    @Override
    protected void onDestroy() {
        if (webView != null) {
            webView.destroy();
        }
        super.onDestroy();
    }
}
