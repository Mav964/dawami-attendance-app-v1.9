package com.dawami.attendance;

import android.Manifest;
import android.app.Activity;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Bundle;
import android.provider.MediaStore;
import android.util.Base64;
import android.util.Log;
import android.webkit.JavascriptInterface;
import android.webkit.PermissionRequest;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebChromeClient;
import android.webkit.WebSettings;
import android.webkit.WebView;

import androidx.annotation.NonNull;
import androidx.webkit.WebViewAssetLoader;
import androidx.webkit.WebViewClientCompat;

import org.json.JSONObject;
import org.json.JSONArray;

import java.io.ByteArrayInputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.io.RandomAccessFile;
import java.nio.charset.StandardCharsets;
import java.util.Collections;

public final class MainActivity extends Activity {
    private static final String APP_HOST = "appassets.androidplatform.net";
    private static final String APP_URL = "https://" + APP_HOST + "/assets/www/index.html";
    private static final String TAG = "DawamiOffline";
    private static final int CAMERA_PERMISSION_REQUEST = 41;
    private static final int BACKUP_SAVE_REQUEST = 42;
    private static final int BACKUP_OPEN_REQUEST = 43;
    private static final int BACKUP_CHUNK_BYTES = 192 * 1024;
    private static final long MAX_BACKUP_BYTES = 100L * 1024L * 1024L;

    private WebView webView;
    private OfflineShellBridge offlineShellBridge;
    private PermissionRequest pendingCameraRequest;
    private String pendingBackupFileName;
    private Uri pendingBackupUri;
    private OutputStream pendingBackupOutput;
    private int expectedBackupChunks;
    private int nextBackupChunk;
    private File restoreBackupFile;
    private RandomAccessFile restoreBackupReader;
    private long restoreBackupSize;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        webView = new WebView(this);
        webView.setOverScrollMode(WebView.OVER_SCROLL_NEVER);
        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setBlockNetworkLoads(true);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setJavaScriptCanOpenWindowsAutomatically(false);
        settings.setSupportMultipleWindows(false);
        offlineShellBridge = new OfflineShellBridge();
        webView.addJavascriptInterface(offlineShellBridge, "AndroidOfflineShell");

        WebViewAssetLoader assetLoader = new WebViewAssetLoader.Builder()
                .addPathHandler("/assets/", new WebViewAssetLoader.AssetsPathHandler(this))
                .build();
        webView.setWebViewClient(new WebViewClientCompat() {
            @Override
            public WebResourceResponse shouldInterceptRequest(
                    @NonNull WebView view,
                    @NonNull WebResourceRequest request
            ) {
                Uri uri = request.getUrl();
                if ("https".equals(uri.getScheme()) && APP_HOST.equals(uri.getHost())) {
                    WebResourceResponse response = assetLoader.shouldInterceptRequest(uri);
                    if (response != null) {
                        return response;
                    }
                }
                return blockedResponse();
            }

            @Override
            public boolean shouldOverrideUrlLoading(
                    @NonNull WebView view,
                    @NonNull WebResourceRequest request
            ) {
                Uri uri = request.getUrl();
                return !"https".equals(uri.getScheme()) || !APP_HOST.equals(uri.getHost());
            }
        });
        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onPermissionRequest(PermissionRequest request) {
                if (!isAllowedCameraRequest(request)) {
                    request.deny();
                    return;
                }
                if (checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) {
                    request.grant(request.getResources());
                    return;
                }
                if (pendingCameraRequest != null) {
                    pendingCameraRequest.deny();
                }
                pendingCameraRequest = request;
                requestPermissions(new String[]{Manifest.permission.CAMERA}, CAMERA_PERMISSION_REQUEST);
            }

            @Override
            public void onPermissionRequestCanceled(PermissionRequest request) {
                if (pendingCameraRequest == request) {
                    pendingCameraRequest = null;
                }
            }
        });

        setContentView(webView);
        webView.loadUrl(APP_URL);
    }

    private boolean isAllowedCameraRequest(PermissionRequest request) {
        Uri origin = request.getOrigin();
        String[] resources = request.getResources();
        return origin != null
                && "https".equals(origin.getScheme())
                && APP_HOST.equals(origin.getHost())
                && resources.length == 1
                && PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(resources[0]);
    }

    @Override
    public void onRequestPermissionsResult(
            int requestCode,
            @NonNull String[] permissions,
            @NonNull int[] grantResults
    ) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode != CAMERA_PERMISSION_REQUEST) {
            return;
        }
        PermissionRequest request = pendingCameraRequest;
        pendingCameraRequest = null;
        if (request == null) {
            return;
        }
        if (grantResults.length > 0
                && grantResults[0] == PackageManager.PERMISSION_GRANTED
                && webView != null) {
            request.grant(new String[]{PermissionRequest.RESOURCE_VIDEO_CAPTURE});
        } else {
            request.deny();
        }
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (offlineShellBridge == null) {
            return;
        }
        if (requestCode == BACKUP_SAVE_REQUEST) {
            offlineShellBridge.handleBackupSaveResult(resultCode, data);
        } else if (requestCode == BACKUP_OPEN_REQUEST) {
            offlineShellBridge.handleBackupOpenResult(resultCode, data);
        }
    }

    @Override
    protected void onDestroy() {
        if (offlineShellBridge != null) {
            offlineShellBridge.closeBackupOutput();
            offlineShellBridge.closeRestoreBackupReader();
        }
        if (restoreBackupFile != null) {
            restoreBackupFile.delete();
        }
        if (webView != null) {
            webView.removeJavascriptInterface("AndroidOfflineShell");
            webView.destroy();
            webView = null;
        }
        super.onDestroy();
    }

    private WebResourceResponse blockedResponse() {
        return new WebResourceResponse(
                "text/plain",
                "UTF-8",
                403,
                "Blocked",
                Collections.emptyMap(),
                new ByteArrayInputStream(new byte[0])
        );
    }

    private final class OfflineShellBridge {
        @JavascriptInterface
        public void beginBackupSave(String fileName, int chunkCount) {
            if (fileName == null
                    || !fileName.matches("dawami-backup-[0-9]{4}-[0-9]{2}-[0-9]{2}\\.db")
                    || chunkCount < 1
                    || chunkCount > (MAX_BACKUP_BYTES / BACKUP_CHUNK_BYTES) + 1) {
                publishBackupSaveResult(false, "بيانات النسخة الاحتياطية غير صالحة.");
                return;
            }
            runOnUiThread(() -> {
                pendingBackupFileName = fileName;
                expectedBackupChunks = chunkCount;
                nextBackupChunk = 0;
                Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT);
                intent.addCategory(Intent.CATEGORY_OPENABLE);
                intent.setType("application/octet-stream");
                intent.putExtra(Intent.EXTRA_TITLE, fileName);
                try {
                    startActivityForResult(intent, BACKUP_SAVE_REQUEST);
                } catch (Exception error) {
                    Log.e(TAG, "Unable to open backup save picker", error);
                    finishBackupSave(false, "تعذّر فتح نافذة اختيار مكان النسخة.");
                }
            });
        }

        @JavascriptInterface
        public synchronized boolean writeBackupChunk(int index, int total, String encodedChunk, boolean lastChunk) {
            try {
                if (pendingBackupOutput == null
                        || total != expectedBackupChunks
                        || index != nextBackupChunk
                        || lastChunk != (index == total - 1)
                        || encodedChunk == null
                        || encodedChunk.length() > ((BACKUP_CHUNK_BYTES + 2) / 3) * 4) {
                    throw new IOException("Invalid backup chunk");
                }
                byte[] chunk = Base64.decode(encodedChunk, Base64.NO_WRAP);
                if (chunk.length == 0 || chunk.length > BACKUP_CHUNK_BYTES) {
                    throw new IOException("Invalid backup chunk size");
                }
                pendingBackupOutput.write(chunk);
                nextBackupChunk++;
                if (lastChunk) {
                    if (nextBackupChunk != expectedBackupChunks) {
                        throw new IOException("Backup chunk count mismatch");
                    }
                    finishBackupSave(true, "تم حفظ النسخة الاحتياطية المشفّرة.");
                }
                return true;
            } catch (Exception error) {
                Log.e(TAG, "Failed to write backup chunk", error);
                finishBackupSave(false, "تعذّر حفظ ملف النسخة الاحتياطية.");
                return false;
            }
        }

        @JavascriptInterface
        public void selectBackup() {
            runOnUiThread(() -> {
                Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
                intent.addCategory(Intent.CATEGORY_OPENABLE);
                intent.setType("*/*");
                intent.putExtra(Intent.EXTRA_MIME_TYPES, new String[]{"application/octet-stream", "application/x-sqlite3"});
                try {
                    startActivityForResult(intent, BACKUP_OPEN_REQUEST);
                } catch (Exception error) {
                    Log.e(TAG, "Unable to open backup picker", error);
                    publishBackupFileError("تعذّر فتح نافذة اختيار ملف النسخة.");
                }
            });
        }

        @JavascriptInterface
        public synchronized String readBackupChunk(int index) {
            try {
                if (restoreBackupFile == null
                        || index < 0
                        || (long) index * BACKUP_CHUNK_BYTES >= restoreBackupSize) {
                    throw new IOException("Backup chunk is outside the selected file");
                }
                if (restoreBackupReader == null) {
                    restoreBackupReader = new RandomAccessFile(restoreBackupFile, "r");
                }
                long offset = (long) index * BACKUP_CHUNK_BYTES;
                int count = (int) Math.min(BACKUP_CHUNK_BYTES, restoreBackupSize - offset);
                byte[] chunk = new byte[count];
                restoreBackupReader.seek(offset);
                restoreBackupReader.readFully(chunk);
                return Base64.encodeToString(chunk, Base64.NO_WRAP);
            } catch (Exception error) {
                Log.e(TAG, "Failed to read backup chunk", error);
                return "";
            }
        }

        @JavascriptInterface
        public synchronized void finishRestoreRead() {
            closeRestoreBackupReader();
            if (restoreBackupFile != null) {
                restoreBackupFile.delete();
                restoreBackupFile = null;
            }
            restoreBackupSize = 0;
        }

        @JavascriptInterface
        public void saveCsv(String fileName, String csv) {
            try {
                if (fileName == null || !fileName.matches("attendance-[0-9]{4}-[0-9]{2}-[0-9]{2}\\.csv")) {
                    throw new IOException("Invalid export filename");
                }
                saveCsvFile(fileName, csv);
                publishExportResult(true, "تم حفظ الملف في مجلد التنزيلات");
            } catch (Exception error) {
                Log.e(TAG, "Failed to save attendance CSV", error);
                publishExportResult(false, "تعذر حفظ الملف. حاول مرة أخرى.");
            }
        }

        private void handleBackupSaveResult(int resultCode, Intent data) {
            if (resultCode != RESULT_OK || data == null || data.getData() == null) {
                finishBackupSave(false, "تم إلغاء حفظ النسخة الاحتياطية.");
                return;
            }
            pendingBackupUri = data.getData();
            try {
                pendingBackupOutput = getContentResolver().openOutputStream(pendingBackupUri, "w");
                if (pendingBackupOutput == null) {
                    throw new IOException("Unable to open backup destination");
                }
                WebView currentWebView = webView;
                if (currentWebView == null) {
                    throw new IOException("Application closed before backup began");
                }
                currentWebView.post(() -> currentWebView.evaluateJavascript(
                        "window.onBackupSaveReady && window.onBackupSaveReady()", null));
            } catch (Exception error) {
                Log.e(TAG, "Failed to open backup destination", error);
                finishBackupSave(false, "تعذّر فتح مكان حفظ النسخة.");
            }
        }

        private void handleBackupOpenResult(int resultCode, Intent data) {
            if (resultCode != RESULT_OK || data == null || data.getData() == null) {
                publishBackupOperationCancelled();
                return;
            }
            Uri source = data.getData();
            new Thread(() -> {
                File stagedFile = new File(getCacheDir(), "dawami-restore.tmp");
                long totalBytes = 0;
                try (InputStream input = getContentResolver().openInputStream(source);
                     FileOutputStream output = new FileOutputStream(stagedFile, false)) {
                    if (input == null) {
                        throw new IOException("Unable to open selected backup");
                    }
                    byte[] buffer = new byte[32 * 1024];
                    int count;
                    while ((count = input.read(buffer)) != -1) {
                        totalBytes += count;
                        if (totalBytes > MAX_BACKUP_BYTES) {
                            throw new IOException("Backup file exceeds maximum size");
                        }
                        output.write(buffer, 0, count);
                    }
                    if (totalBytes == 0) {
                        throw new IOException("Selected backup is empty");
                    }
                    restoreBackupFile = stagedFile;
                    restoreBackupSize = totalBytes;
                    publishRestoreBackupFileReady(totalBytes);
                } catch (Exception error) {
                    Log.e(TAG, "Failed to read selected backup", error);
                    stagedFile.delete();
                    publishBackupFileError("تعذّرت قراءة ملف النسخة. تحقق من الملف واتصال Google Drive.");
                }
            }, "dawami-backup-restore").start();
        }

        private void closeBackupOutput() {
            if (pendingBackupOutput == null) {
                return;
            }
            try {
                pendingBackupOutput.close();
            } catch (IOException error) {
                Log.w(TAG, "Failed to close backup output", error);
            }
            pendingBackupOutput = null;
        }

        private void finishBackupSave(boolean success, String message) {
            closeBackupOutput();
            if (!success && pendingBackupUri != null) {
                getContentResolver().delete(pendingBackupUri, null, null);
            }
            pendingBackupUri = null;
            pendingBackupFileName = null;
            expectedBackupChunks = 0;
            nextBackupChunk = 0;
            publishBackupSaveResult(success, message);
        }

        private void closeRestoreBackupReader() {
            if (restoreBackupReader != null) {
                try {
                    restoreBackupReader.close();
                } catch (IOException error) {
                    Log.w(TAG, "Failed to close backup input", error);
                }
                restoreBackupReader = null;
            }
        }

        @JavascriptInterface
        public void saveCsvBatch(String filesJson) {
            int savedCount = 0;
            int failedCount = 0;
            int totalCount = 0;
            try {
                JSONArray files = new JSONArray(filesJson);
                totalCount = files.length();
                if (totalCount == 0 || totalCount > 500) {
                    throw new IOException("Invalid number of CSV files");
                }
                for (int index = 0; index < totalCount; index++) {
                    try {
                        JSONObject file = files.getJSONObject(index);
                        saveCsvFile(file.optString("fileName"), file.optString("csv"));
                        savedCount++;
                    } catch (Exception error) {
                        failedCount++;
                        Log.e(TAG, "Failed to save an employee CSV", error);
                    }
                }
            } catch (Exception error) {
                failedCount = Math.max(1, totalCount);
                Log.e(TAG, "Failed to save employee CSV batch", error);
            }
            publishBatchExportResult(savedCount, failedCount, totalCount);
        }

        private void saveCsvFile(String fileName, String csv) throws IOException {
            if (fileName == null
                    || !fileName.matches("attendance-[\\p{L}\\p{N}_ -]{1,140}\\.csv")
                    || csv == null
                    || csv.length() > 50_000_000) {
                throw new IOException("Invalid CSV export");
            }

            ContentValues values = new ContentValues();
            values.put(MediaStore.MediaColumns.DISPLAY_NAME, fileName);
            values.put(MediaStore.MediaColumns.MIME_TYPE, "text/csv");
            values.put(MediaStore.MediaColumns.RELATIVE_PATH, "Download");

            ContentResolver resolver = getContentResolver();
            Uri fileUri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
            if (fileUri == null) {
                throw new IOException("Unable to create export file");
            }
            try (OutputStream output = resolver.openOutputStream(fileUri)) {
                if (output == null) {
                    resolver.delete(fileUri, null, null);
                    throw new IOException("Unable to open export file");
                }
                output.write(csv.getBytes(StandardCharsets.UTF_8));
            } catch (IOException error) {
                resolver.delete(fileUri, null, null);
                throw error;
            }
        }
    }

    private void publishExportResult(boolean success, String message) {
        WebView currentWebView = webView;
        if (currentWebView == null) {
            return;
        }
        String script = "window.onNativeExportResult && window.onNativeExportResult("
                + success + "," + JSONObject.quote(message) + ")";
        currentWebView.post(() -> currentWebView.evaluateJavascript(script, null));
    }

    private void publishBatchExportResult(int savedCount, int failedCount, int totalCount) {
        WebView currentWebView = webView;
        if (currentWebView == null) {
            return;
        }
        String script = "window.onNativeBatchExportResult && window.onNativeBatchExportResult("
                + savedCount + "," + failedCount + "," + totalCount + ")";
        currentWebView.post(() -> currentWebView.evaluateJavascript(script, null));
    }

    private void publishBackupSaveResult(boolean success, String message) {
        WebView currentWebView = webView;
        if (currentWebView == null) {
            return;
        }
        String script = "window.onBackupSaveResult && window.onBackupSaveResult("
                + success + "," + JSONObject.quote(message) + ")";
        currentWebView.post(() -> currentWebView.evaluateJavascript(script, null));
    }

    private void publishRestoreBackupFileReady(long size) {
        WebView currentWebView = webView;
        if (currentWebView == null) {
            return;
        }
        currentWebView.post(() -> currentWebView.evaluateJavascript(
                "window.onRestoreBackupFileReady && window.onRestoreBackupFileReady(" + size + ")", null));
    }

    private void publishBackupFileError(String message) {
        WebView currentWebView = webView;
        if (currentWebView == null) {
            return;
        }
        String script = "window.onBackupFileError && window.onBackupFileError("
                + JSONObject.quote(message) + ")";
        currentWebView.post(() -> currentWebView.evaluateJavascript(script, null));
    }

    private void publishBackupOperationCancelled() {
        WebView currentWebView = webView;
        if (currentWebView == null) {
            return;
        }
        currentWebView.post(() -> currentWebView.evaluateJavascript(
                "window.onBackupOperationCancelled && window.onBackupOperationCancelled()", null));
    }
}
