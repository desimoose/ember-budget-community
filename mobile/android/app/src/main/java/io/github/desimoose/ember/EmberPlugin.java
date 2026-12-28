package io.github.desimoose.ember;

import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.provider.DocumentsContract;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyPermanentlyInvalidatedException;
import android.security.keystore.KeyProperties;
import android.util.AtomicFile;
import android.util.Base64;
import androidx.activity.result.ActivityResult;
import androidx.annotation.NonNull;
import androidx.biometric.BiometricManager;
import androidx.biometric.BiometricPrompt;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileNotFoundException;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import java.security.MessageDigest;
import java.util.Arrays;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;
import org.json.JSONObject;

/** The few things a web view cannot do: real file saves, a private safety copy, and biometrics. */
@CapacitorPlugin(name = "Ember")
public class EmberPlugin extends Plugin {

    private static final String KEY = "ember-biometric";
    private static final int STRONG = BiometricManager.Authenticators.BIOMETRIC_STRONG;

    // One thread, so ledger copies are written in the order they were made.
    private final ExecutorService disk = Executors.newSingleThreadExecutor();
    private byte[] outgoing;

    /* Files the person saves ------------------------------------------------------------- */

    @PluginMethod
    public void saveFile(PluginCall call) {
        String data = call.getString("data");
        String name = call.getString("name", "Ember");
        if (data == null) {
            call.reject("Nothing to save.");
            return;
        }
        if (outgoing != null) {
            call.reject("Another file is being saved.");
            return;
        }
        outgoing = data.getBytes(StandardCharsets.UTF_8);
        // Android keeps a waiting call's data in saved state, which has a small size limit.
        call.getData().remove("data");
        Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT)
            .addCategory(Intent.CATEGORY_OPENABLE)
            // A generic type keeps Android from adding its own ending to .ember names.
            .setType(name.endsWith(".ember") ? "application/octet-stream" : plainType(call.getString("type")))
            .putExtra(Intent.EXTRA_TITLE, name);
        try {
            startActivityForResult(call, intent, "fileChosen");
        } catch (RuntimeException error) {
            outgoing = null;
            call.reject("This phone has no app that can save files.");
        }
    }

    private static String plainType(String type) {
        return type == null ? "application/octet-stream" : type.split(";")[0].trim();
    }

    @ActivityCallback
    private void fileChosen(PluginCall call, ActivityResult result) {
        byte[] bytes = outgoing;
        outgoing = null;
        Uri uri = result.getData() == null ? null : result.getData().getData();
        if (result.getResultCode() != Activity.RESULT_OK || uri == null) {
            if (call != null) call.resolve(new JSObject().put("saved", false));
            return;
        }
        disk.execute(() -> {
            // The picker also lets a person replace a file, which may be their only good backup.
            // Ember removes a file only if it was empty, and puts back what it could not replace.
            byte[] before = null;
            try {
                before = read(uri);
            } catch (Exception unknown) {
                /* Contents unknown, so it is left alone. */
            }
            boolean ours = before != null && before.length == 0;
            boolean touched = false;
            try {
                if (bytes == null) throw new IOException("Ember was closed while you chose a place. Try again.");
                touched = true;
                write(uri, bytes);
                if (!Arrays.equals(bytes, read(uri))) throw new IOException("The saved file did not match. Try another place.");
                if (call != null) call.resolve(new JSObject().put("saved", true).put("checked", true));
            } catch (Exception error) {
                try {
                    if (ours) DocumentsContract.deleteDocument(getContext().getContentResolver(), uri);
                    else if (touched && before != null) write(uri, before);
                } catch (Exception ignored) {}
                String message = error.getMessage();
                if (call != null) call.reject(message == null ? "The file could not be saved there." : message);
            }
        });
    }

    private void write(Uri uri, byte[] bytes) throws IOException {
        try (OutputStream out = getContext().getContentResolver().openOutputStream(uri, "wt")) {
            if (out == null) throw new IOException("The file could not be opened.");
            out.write(bytes);
            out.flush();
        }
    }

    private byte[] read(Uri uri) throws IOException {
        try (InputStream in = getContext().getContentResolver().openInputStream(uri)) {
            if (in == null) throw new IOException("The file could not be checked.");
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buffer = new byte[65536];
            for (int n; (n = in.read(buffer)) > 0; ) out.write(buffer, 0, n);
            return out.toByteArray();
        }
    }

    /* Safety copy of the encrypted ledger -------------------------------------------------- */

    // noBackupFilesDir is private to Ember and is never included in Android's cloud backup.
    private File folder() {
        return getContext().getNoBackupFilesDir();
    }

    private AtomicFile copy() {
        return new AtomicFile(new File(folder(), "ledger-copy.json"));
    }

    private File archives() {
        File dir = new File(folder(), "archive");
        dir.mkdirs();
        return dir;
    }

    private static String sha256(String text) throws Exception {
        StringBuilder out = new StringBuilder();
        for (byte b : MessageDigest.getInstance("SHA-256").digest(text.getBytes(StandardCharsets.UTF_8)))
            out.append(String.format("%02x", b));
        return out.toString();
    }

    /** Writes a new file, forces it to storage, then swaps it in. A crash leaves the old one. */
    private static void store(AtomicFile file, String raw, long seq) throws Exception {
        JSONObject box = new JSONObject()
            .put("format", 1)
            .put("seq", seq)
            .put("savedAt", System.currentTimeMillis())
            .put("sha256", sha256(raw))
            .put("raw", raw);
        FileOutputStream out = file.startWrite();
        try {
            out.write(box.toString().getBytes(StandardCharsets.UTF_8));
            file.finishWrite(out);
        } catch (IOException error) {
            file.failWrite(out);
            throw error;
        }
    }

    private static JSONObject load(AtomicFile file) throws Exception {
        try {
            JSONObject box = new JSONObject(new String(file.readFully(), StandardCharsets.UTF_8));
            return box.getInt("format") == 1 && sha256(box.getString("raw")).equals(box.getString("sha256")) ? box : null;
        } catch (FileNotFoundException none) {
            return null;
        }
    }

    private interface Work {
        JSObject run() throws Exception;
    }

    private void onDisk(PluginCall call, Work work) {
        disk.execute(() -> {
            try {
                call.resolve(work.run());
            } catch (Exception error) {
                call.reject("Private storage is unavailable.", error);
            }
        });
    }

    /** Refuses anything readable, whatever the web side believes. */
    private static String encryptedOnly(PluginCall call) throws Exception {
        String raw = call.getString("raw");
        if (raw == null || !new JSONObject(raw).has("emberVault")) throw new IOException("Not encrypted.");
        return raw;
    }

    private void setAside(String raw, String ending) throws Exception {
        store(new AtomicFile(new File(archives(), System.currentTimeMillis() + "-" + System.nanoTime() + ending)), raw, 0);
    }

    /** Moves a copy that will not open out of the way without deleting it. */
    private void keepUnreadable() throws IOException {
        File file = copy().getBaseFile();
        if (file.exists() && !file.renameTo(new File(archives(), System.currentTimeMillis() + ".unreadable")))
            throw new IOException("Could not keep the old copy.");
    }

    @PluginMethod
    public void writeCopy(PluginCall call) {
        onDisk(call, () -> {
            String raw = encryptedOnly(call);
            long seq = call.getData().getLong("seq");
            JSONObject old = null;
            try {
                old = load(copy());
                if (old == null) keepUnreadable();
            } catch (Exception unreadable) {
                keepUnreadable();
            }
            // Numbers only go up. If this one does not, the copy being replaced may be the better one.
            if (old != null && old.getLong("seq") > seq && !old.getString("raw").equals(raw)) setAside(old.getString("raw"), ".json");
            store(copy(), raw, seq);
            JSONObject check = load(copy());
            if (check == null || !check.getString("raw").equals(raw)) throw new IOException("The copy did not match.");
            return new JSObject();
        });
    }

    @PluginMethod
    public void readCopy(PluginCall call) {
        onDisk(call, () -> {
            JSObject out = new JSObject();
            JSONObject box = null;
            try {
                box = load(copy());
            } catch (Exception damaged) {
                /* Reported below. */
            }
            if (box == null) return out.put("unreadable", copy().getBaseFile().exists());
            out.put("seq", box.getLong("seq"));
            out.put("savedAt", box.getLong("savedAt"));
            out.put("raw", box.getString("raw"));
            return out;
        });
    }

    @PluginMethod
    public void removeCopy(PluginCall call) {
        boolean keep = Boolean.TRUE.equals(call.getBoolean("keep", false));
        onDisk(call, () -> {
            if (keep) keepUnreadable();
            else copy().delete();
            return new JSObject();
        });
    }

    @PluginMethod
    public void archive(PluginCall call) {
        boolean damaged = Boolean.TRUE.equals(call.getBoolean("damaged", false));
        onDisk(call, () -> {
            String raw = call.getString("raw", "");
            // Cut-off text cannot be parsed. It is kept only when it is recognisably ours and encrypted.
            if (!damaged) setAside(encryptedOnly(call), ".json");
            else if (raw.startsWith("{\"emberVault\"")) setAside(raw, ".damaged");
            return new JSObject();
        });
    }

    @PluginMethod
    public void listArchives(PluginCall call) {
        onDisk(call, () -> {
            File[] files = archives().listFiles((dir, name) -> name.endsWith(".json") || name.endsWith(".unreadable"));
            // A copy that would not open once may open now, so those are tried again too.
            JSArray items = new JSArray();
            if (files != null) {
                Arrays.sort(files, (a, b) -> b.getName().compareTo(a.getName()));
                for (File file : files) {
                    try {
                        JSONObject box = load(new AtomicFile(file));
                        if (box == null) continue;
                        items.put(new JSObject().put("id", file.getName()).put("time", box.getLong("savedAt")).put("raw", box.getString("raw")));
                    } catch (Exception damaged) {
                        /* One bad file must not hide the others. */
                    }
                }
            }
            return new JSObject().put("items", items);
        });
    }

    @PluginMethod
    public void removeArchive(PluginCall call) {
        onDisk(call, () -> {
            String id = call.getString("id", "");
            if (!id.matches("[0-9-]+\\.(json|unreadable)")) throw new IOException("Unknown copy.");
            new AtomicFile(new File(archives(), id)).delete();
            return new JSObject();
        });
    }

    /* Fingerprint and face unlock ---------------------------------------------------------- */

    private AtomicFile sealed() {
        return new AtomicFile(new File(folder(), "biometric.json"));
    }

    private static KeyStore keys() throws Exception {
        KeyStore store = KeyStore.getInstance("AndroidKeyStore");
        store.load(null);
        return store;
    }

    private void forget() {
        sealed().delete();
        try {
            keys().deleteEntry(KEY);
        } catch (Exception ignored) {}
    }

    @PluginMethod
    public void biometricStatus(PluginCall call) {
        onDisk(call, () -> {
            boolean ready = BiometricManager.from(getContext()).canAuthenticate(STRONG) == BiometricManager.BIOMETRIC_SUCCESS;
            JSObject out = new JSObject().put("available", ready).put("name", "fingerprint or face");
            out.put("label", "Unlock with fingerprint or face");
            JSONObject box = readSealed();
            out.put("enrolled", box != null);
            if (box != null) out.put("identity", box.getString("identity"));
            return out;
        });
    }

    private JSONObject readSealed() {
        try {
            return new JSONObject(new String(sealed().readFully(), StandardCharsets.UTF_8));
        } catch (Exception none) {
            return null;
        }
    }

    @PluginMethod
    public void biometricRemove(PluginCall call) {
        onDisk(call, () -> {
            forget();
            return new JSObject();
        });
    }

    @PluginMethod
    public void biometricEnroll(PluginCall call) {
        byte[] secret = Base64.decode(call.getString("secret", ""), Base64.NO_WRAP);
        String identity = call.getString("identity", "");
        String title = call.getString("title", "Ember");
        // Never leave the ledger key in a call that Android could write to saved state.
        call.getData().remove("secret");
        if (secret.length != 32) {
            call.reject("Unlock Ember first.");
            return;
        }
        try {
            forget();
            KeyGenerator maker = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
            KeyGenParameterSpec.Builder spec = new KeyGenParameterSpec.Builder(
                KEY,
                KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT
            )
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setKeySize(256)
                .setUserAuthenticationRequired(true)
                .setInvalidatedByBiometricEnrollment(true);
            maker.init(spec.build());
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.ENCRYPT_MODE, maker.generateKey());
            ask(call, title, cipher, (ready) -> {
                byte[] box = ready.doFinal(secret);
                Arrays.fill(secret, (byte) 0);
                JSONObject saved = new JSONObject()
                    .put("identity", identity)
                    .put("iv", Base64.encodeToString(ready.getIV(), Base64.NO_WRAP))
                    .put("box", Base64.encodeToString(box, Base64.NO_WRAP));
                AtomicFile file = sealed();
                FileOutputStream out = file.startWrite();
                out.write(saved.toString().getBytes(StandardCharsets.UTF_8));
                file.finishWrite(out);
                return new JSObject();
            });
        } catch (Exception error) {
            Arrays.fill(secret, (byte) 0);
            forget();
            call.reject("This phone could not set that up. Your passphrase still works.", error);
        }
    }

    @PluginMethod
    public void biometricUnlock(PluginCall call) {
        try {
            JSONObject box = readSealed();
            SecretKey key = (SecretKey) keys().getKey(KEY, null);
            if (box == null || key == null) {
                forget();
                call.reject("Use your passphrase.", "changed");
                return;
            }
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.DECRYPT_MODE, key, new GCMParameterSpec(128, Base64.decode(box.getString("iv"), Base64.NO_WRAP)));
            byte[] data = Base64.decode(box.getString("box"), Base64.NO_WRAP);
            ask(call, call.getString("title", "Unlock Ember"), cipher, (ready) -> {
                byte[] secret = ready.doFinal(data);
                try {
                    return new JSObject().put("secret", Base64.encodeToString(secret, Base64.NO_WRAP));
                } finally {
                    Arrays.fill(secret, (byte) 0);
                }
            });
        } catch (KeyPermanentlyInvalidatedException changed) {
            forget();
            call.reject("Fingerprints or face changed.", "changed");
        } catch (Exception error) {
            call.reject("Use your passphrase.", error);
        }
    }

    private interface Unlocked {
        JSObject run(Cipher cipher) throws Exception;
    }

    private void ask(PluginCall call, String title, Cipher cipher, Unlocked then) {
        Context context = getContext();
        getActivity()
            .runOnUiThread(() -> {
                BiometricPrompt prompt = new BiometricPrompt(
                    getActivity(),
                    ContextCompat.getMainExecutor(context),
                    new BiometricPrompt.AuthenticationCallback() {
                        @Override
                        public void onAuthenticationSucceeded(@NonNull BiometricPrompt.AuthenticationResult result) {
                            try {
                                call.resolve(then.run(result.getCryptoObject().getCipher()));
                            } catch (Exception error) {
                                call.reject("Use your passphrase.", error);
                            }
                        }

                        @Override
                        public void onAuthenticationError(int code, @NonNull CharSequence message) {
                            boolean left =
                                code == BiometricPrompt.ERROR_NEGATIVE_BUTTON ||
                                code == BiometricPrompt.ERROR_USER_CANCELED ||
                                code == BiometricPrompt.ERROR_CANCELED;
                            call.reject(message.toString(), left ? "cancelled" : "failed");
                        }
                    }
                );
                prompt.authenticate(
                    new BiometricPrompt.PromptInfo.Builder()
                        .setTitle(title)
                        .setNegativeButtonText("Use passphrase")
                        .setAllowedAuthenticators(STRONG)
                        .build(),
                    new BiometricPrompt.CryptoObject(cipher)
                );
            });
    }
}
