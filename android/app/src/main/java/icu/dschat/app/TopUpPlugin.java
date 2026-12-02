package icu.dschat.app;

import android.content.Intent;
import android.net.Uri;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * 前往充值：用 ACTION_VIEW 把充值页交给系统「默认浏览器」打开。
 * 应用内不再内嵌 WebView，也不再注入平台登录态，登录与支付完全由浏览器自己的会话负责。
 */
@CapacitorPlugin(name = "TopUp")
public class TopUpPlugin extends Plugin {

    private static final String TOP_UP_URL = "https://platform.deepseek.com/top_up";

    @PluginMethod
    public void open(PluginCall call) {
        Intent intent = new Intent(Intent.ACTION_VIEW, Uri.parse(TOP_UP_URL));
        // 调用来自 WebView 桥接线程，启动 Activity 需要 NEW_TASK
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        try {
            getContext().startActivity(intent);
            call.resolve();
        } catch (Exception error) {
            // 没有浏览器、或默认浏览器无法处理 https 时都会抛异常（ActivityNotFoundException 等）
            call.reject("无法打开浏览器");
        }
    }
}
