package icu.dschat.app;

import android.content.Intent;
import android.net.Uri;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/** 应用内充值页：优先用 WebView 打开，失败时退化到系统浏览器。 */
@CapacitorPlugin(name = "TopUp")
public class TopUpPlugin extends Plugin {

    @PluginMethod
    public void open(PluginCall call) {
        String token = call.getString("token", "");
        Intent intent = new Intent(getContext(), TopUpActivity.class);
        intent.putExtra(TopUpActivity.EXTRA_TOKEN, token);
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        try {
            getContext().startActivity(intent);
            call.resolve();
        } catch (Exception error) {
            call.reject(error.getMessage() == null ? "无法打开充值页" : error.getMessage());
        }
    }

    @PluginMethod
    public void openExternal(PluginCall call) {
        Intent intent = new Intent(Intent.ACTION_VIEW, Uri.parse("https://platform.deepseek.com/top_up"));
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        try {
            getContext().startActivity(intent);
            call.resolve();
        } catch (Exception error) {
            call.reject(error.getMessage() == null ? "无法打开浏览器" : error.getMessage());
        }
    }
}
