package icu.dschat.app;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.BufferedReader;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;

/**
 * 读取 DeepSeek 平台（platform.deepseek.com）的账户摘要与用量。
 * 网页端直接 fetch 会被 CORS 拦下，且平台接口有 WAF，需要浏览器特征头，所以放到原生侧发请求。
 * 只允许访问 /api/v0/ 下的只读接口，token 只随本次请求发送，不落盘。
 */
@CapacitorPlugin(name = "UsageApi")
public class UsageApiPlugin extends Plugin {

    private static final String HOST = "https://platform.deepseek.com";
    private static final String USER_AGENT =
            "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36";

    @PluginMethod
    public void fetch(PluginCall call) {
        String token = call.getString("token");
        String path = call.getString("path");
        if (token == null || token.trim().isEmpty()) {
            call.reject("缺少 UserToken");
            return;
        }
        if (path == null || !path.startsWith("/api/v0/")) {
            call.reject("不支持的用量接口");
            return;
        }

        final String url = HOST + path;
        final String bearer = token.trim();
        // 网络请求必须离开桥接线程，否则会卡住其他插件调用
        new Thread(
                        () -> {
                            HttpURLConnection connection = null;
                            try {
                                connection = (HttpURLConnection) new URL(url).openConnection();
                                connection.setRequestMethod("GET");
                                connection.setConnectTimeout(10000);
                                connection.setReadTimeout(20000);
                                connection.setRequestProperty("Accept", "application/json");
                                connection.setRequestProperty("Authorization", "Bearer " + bearer);
                                connection.setRequestProperty("User-Agent", USER_AGENT);
                                connection.setRequestProperty("Referer", "https://platform.deepseek.com/usage");
                                connection.setRequestProperty("Origin", "https://platform.deepseek.com");

                                int status = connection.getResponseCode();
                                InputStream stream =
                                        status >= 400
                                                ? connection.getErrorStream()
                                                : connection.getInputStream();
                                StringBuilder body = new StringBuilder();
                                if (stream != null) {
                                    try (BufferedReader reader =
                                            new BufferedReader(
                                                    new InputStreamReader(
                                                            stream, StandardCharsets.UTF_8))) {
                                        char[] buffer = new char[8192];
                                        int read;
                                        while ((read = reader.read(buffer)) > 0) {
                                            body.append(buffer, 0, read);
                                        }
                                    }
                                }
                                JSObject result = new JSObject();
                                result.put("status", status);
                                result.put("body", body.toString());
                                call.resolve(result);
                            } catch (Exception error) {
                                call.reject(
                                        error.getMessage() == null
                                                ? "网络请求失败"
                                                : error.getMessage());
                            } finally {
                                if (connection != null) {
                                    connection.disconnect();
                                }
                            }
                        },
                        "usage-api")
                .start();
    }
}
