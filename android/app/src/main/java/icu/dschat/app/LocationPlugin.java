package icu.dschat.app;

import android.Manifest;
import android.content.Context;
import android.location.Address;
import android.location.Geocoder;
import android.location.Location;
import android.location.LocationListener;
import android.location.LocationManager;
import android.os.Handler;
import android.os.Looper;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.io.BufferedReader;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Locale;
import java.util.concurrent.atomic.AtomicBoolean;
import org.json.JSONObject;

/**
 * 系统定位：取一次当前位置并反查省 / 市，供「通用设置 → 位置信息」的定位按钮使用。
 * 取点、反查都在后台线程进行，结果回到主线程 resolve；反查先用系统 Geocoder，
 * 拿不到中文省市时退化到 BigDataCloud 反查接口（只发送经纬度，不携带任何账号信息）。
 */
@CapacitorPlugin(
        name = "Location",
        permissions = {
            @Permission(
                    alias = "location",
                    strings = {
                        Manifest.permission.ACCESS_COARSE_LOCATION,
                        Manifest.permission.ACCESS_FINE_LOCATION
                    })
        })
public class LocationPlugin extends Plugin {

    /** 超过 5 分钟的缓存位置视为过旧，需要重新取点 */
    private static final long MAX_AGE_MS = 5 * 60 * 1000L;
    /** 取点超时（10~12 秒），避免界面一直转圈 */
    private static final long FIX_TIMEOUT_MS = 11_000L;

    private static final String[] PROVIDERS = {
        LocationManager.GPS_PROVIDER,
        LocationManager.NETWORK_PROVIDER,
        LocationManager.PASSIVE_PROVIDER
    };

    /** 反查兜底接口：返回中文省（principalSubdivision）与市（city），内地网络可直连 */
    private static final String REVERSE_URL =
            "https://api.bigdatacloud.net/data/reverse-geocode-client";
    private static final String USER_AGENT = "DS-Chat-Android/1.6.0";
    /** 权限被拒绝的错误码：前端据此提示「未获得定位权限」 */
    private static final String PERMISSION_DENIED = "PERMISSION_DENIED";

    @PluginMethod
    public void current(PluginCall call) {
        if (getPermissionState("location") != PermissionState.GRANTED) {
            requestPermissionForAlias("location", call, "permissionCallback");
            return;
        }
        locate(call);
    }

    @PermissionCallback
    private void permissionCallback(PluginCall call) {
        if (getPermissionState("location") != PermissionState.GRANTED) {
            // 带上错误码，前端不必靠中文文案区分「拒绝授权」与「定位失败」
            call.reject("未授予定位权限", PERMISSION_DENIED);
            return;
        }
        locate(call);
    }

    /** 优先用最近一次的定位缓存；过旧或没有缓存时再主动取一次 */
    @SuppressWarnings("deprecation")
    private void locate(PluginCall call) {
        LocationManager manager =
                (LocationManager) getContext().getSystemService(Context.LOCATION_SERVICE);
        if (manager == null) {
            call.reject("定位服务不可用");
            return;
        }

        Location fresh = null;
        Location stale = null;
        for (String provider : PROVIDERS) {
            Location last;
            try {
                last = manager.getLastKnownLocation(provider);
            } catch (Exception error) {
                last = null;
            }
            if (last == null) {
                continue;
            }
            if (isFresh(last)) {
                if (fresh == null || last.getTime() > fresh.getTime()) {
                    fresh = last;
                }
            } else if (stale == null || last.getTime() > stale.getTime()) {
                stale = last;
            }
        }
        if (fresh != null) {
            resolveWithLocation(call, fresh);
            return;
        }
        new FixRequest(call, manager, stale).start();
    }

    private static boolean isFresh(Location location) {
        return location != null && System.currentTimeMillis() - location.getTime() <= MAX_AGE_MS;
    }

    /**
     * 单次取点：同时监听 NETWORK 与 GPS（会自动退化），拿到第一个点即结算；
     * 超时后若还有过旧的缓存位置就用它，否则报错。只在主线程操作 LocationManager。
     */
    private final class FixRequest implements LocationListener {

        private final PluginCall call;
        private final LocationManager manager;
        private final Location fallback;
        private final AtomicBoolean settled = new AtomicBoolean(false);
        private final Handler handler = new Handler(Looper.getMainLooper());

        FixRequest(PluginCall call, LocationManager manager, Location fallback) {
            this.call = call;
            this.manager = manager;
            this.fallback = fallback;
        }

        void start() {
            handler.postDelayed(this::onTimeout, FIX_TIMEOUT_MS);
            requestFix(LocationManager.NETWORK_PROVIDER);
            requestFix(LocationManager.GPS_PROVIDER);
        }

        private void requestFix(String provider) {
            try {
                if (!manager.isProviderEnabled(provider)) {
                    return;
                }
                // 只取一次：拿到回调后立刻 removeUpdates
                manager.requestLocationUpdates(provider, 0L, 0f, this, Looper.getMainLooper());
            } catch (Exception ignored) {
                // 该 provider 不可用时继续等其他 provider
            }
        }

        @Override
        public void onLocationChanged(Location location) {
            if (!settled.compareAndSet(false, true)) {
                return;
            }
            cleanup();
            resolveWithLocation(call, location);
        }

        private void onTimeout() {
            if (!settled.compareAndSet(false, true)) {
                return;
            }
            cleanup();
            if (fallback != null) {
                resolveWithLocation(call, fallback);
            } else {
                call.reject("定位超时，请稍后重试");
            }
        }

        private void cleanup() {
            handler.removeCallbacksAndMessages(null);
            try {
                manager.removeUpdates(this);
            } catch (Exception ignored) {
                // 已经移除或 provider 已失效
            }
        }
    }

    /** 反查省 / 市后回主线程 resolve；整个过程不阻塞主线程 */
    private void resolveWithLocation(PluginCall call, Location location) {
        final double latitude = location.getLatitude();
        final double longitude = location.getLongitude();
        new Thread(
                        () -> {
                            // 部分机型的 Geocoder 同步调用要求当前线程已准备 Looper
                            Looper.prepare();
                            String province = "";
                            String city = "";
                            try {
                                Address address = null;
                                try {
                                    address = reverseWithGeocoder(latitude, longitude);
                                } catch (Exception ignored) {
                                    // 反查失败时退化到 HTTPS
                                }
                                if (address != null) {
                                    province = textOf(address.getAdminArea());
                                    city =
                                            firstNonEmpty(
                                                    address.getLocality(),
                                                    address.getSubAdminArea(),
                                                    address.getSubLocality());
                                }
                                if (province.isEmpty() && city.isEmpty()) {
                                    String[] remote = reverseWithHttp(latitude, longitude);
                                    if (remote != null) {
                                        province = remote[0];
                                        city = remote[1];
                                    }
                                }
                            } finally {
                                JSObject result = new JSObject();
                                result.put("latitude", latitude);
                                result.put("longitude", longitude);
                                result.put("province", province);
                                result.put("city", city);
                                if (getActivity() == null) {
                                    call.resolve(result);
                                } else {
                                    getActivity().runOnUiThread(() -> call.resolve(result));
                                }
                                Looper looper = Looper.myLooper();
                                if (looper != null) {
                                    looper.quit();
                                }
                            }
                        },
                        "location-reverse")
                .start();
    }

    @SuppressWarnings("deprecation")
    private Address reverseWithGeocoder(double latitude, double longitude) throws Exception {
        Context context = getContext();
        if (context == null || !Geocoder.isPresent()) {
            return null;
        }
        Geocoder geocoder = new Geocoder(context, Locale.CHINA);
        List<Address> addresses = geocoder.getFromLocation(latitude, longitude, 1);
        return addresses == null || addresses.isEmpty() ? null : addresses.get(0);
    }

    /**
     * Geocoder 拿不到中文省市时的兜底：只把经纬度发给 BigDataCloud 反查。
     * 返回 [省, 市]，可能都为空字符串（前端据此提示手动选择）。
     */
    private String[] reverseWithHttp(double latitude, double longitude) {
        HttpURLConnection connection = null;
        try {
            String url =
                    REVERSE_URL
                            + "?latitude="
                            + latitude
                            + "&longitude="
                            + longitude
                            + "&localityLanguage=zh";
            connection = (HttpURLConnection) new URL(url).openConnection();
            connection.setRequestMethod("GET");
            connection.setConnectTimeout(6000);
            connection.setReadTimeout(6000);
            connection.setRequestProperty("Accept", "application/json");
            connection.setRequestProperty("User-Agent", USER_AGENT);

            if (connection.getResponseCode() >= 400) {
                return null;
            }
            StringBuilder body = new StringBuilder();
            try (InputStream stream = connection.getInputStream();
                    BufferedReader reader =
                            new BufferedReader(
                                    new InputStreamReader(stream, StandardCharsets.UTF_8))) {
                char[] buffer = new char[4096];
                int read;
                while ((read = reader.read(buffer)) > 0) {
                    body.append(buffer, 0, read);
                }
            }

            JSONObject json = new JSONObject(body.toString());
            // principalSubdivision 为省（广东省 / 北京市），city 为市（深圳市，可能为空）
            String province = textOf(json.optString("principalSubdivision"));
            String city = textOf(json.optString("city"));
            return new String[] {province, city};
        } catch (Exception error) {
            return null;
        } finally {
            if (connection != null) {
                connection.disconnect();
            }
        }
    }

    private static String textOf(String value) {
        return value == null ? "" : value.trim();
    }

    private static String firstNonEmpty(String... values) {
        for (String value : values) {
            if (value != null && !value.trim().isEmpty()) {
                return value.trim();
            }
        }
        return "";
    }
}
