package com.devdukaan.restaurant;

import android.Manifest;
import android.bluetooth.BluetoothAdapter;
import android.bluetooth.BluetoothDevice;
import android.bluetooth.BluetoothManager;
import android.bluetooth.BluetoothSocket;
import android.content.Context;
import android.os.Build;
import android.print.PrintAttributes;
import android.print.PrintManager;
import android.util.Base64;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

import java.io.OutputStream;
import java.util.UUID;

// Prints bills on a paired Bluetooth thermal printer, or through Android's print screen.
@CapacitorPlugin(
    name = "BillPrinter",
    permissions = { @Permission(alias = "bluetooth", strings = { Manifest.permission.BLUETOOTH_CONNECT }) }
)
public class BillPrinterPlugin extends Plugin {

    // The standard Bluetooth serial port service that thermal printers offer.
    private static final UUID SERIAL_PORT = UUID.fromString("00001101-0000-1000-8000-00805F9B34FB");

    // Kept until the print screen has read the page.
    private WebView printView;

    private boolean needsPermission() {
        return Build.VERSION.SDK_INT >= Build.VERSION_CODES.S
            && getPermissionState("bluetooth") != PermissionState.GRANTED;
    }

    private BluetoothAdapter adapter() {
        BluetoothManager manager = (BluetoothManager) getContext().getSystemService(Context.BLUETOOTH_SERVICE);
        return manager == null ? null : manager.getAdapter();
    }

    @PluginMethod
    public void listPrinters(PluginCall call) {
        if (needsPermission()) {
            requestPermissionForAlias("bluetooth", call, "permissionResult");
            return;
        }
        BluetoothAdapter bluetooth = adapter();
        if (bluetooth == null || !bluetooth.isEnabled()) {
            call.reject("Bluetooth band hai. Bluetooth on karke dobara try karein.");
            return;
        }
        try {
            JSArray printers = new JSArray();
            for (BluetoothDevice device : bluetooth.getBondedDevices()) {
                JSObject printer = new JSObject();
                printer.put("address", device.getAddress());
                printer.put("name", device.getName() == null ? device.getAddress() : device.getName());
                printers.put(printer);
            }
            JSObject result = new JSObject();
            result.put("printers", printers);
            call.resolve(result);
        } catch (SecurityException error) {
            call.reject("Bluetooth ki permission nahi mili.");
        }
    }

    @PermissionCallback
    private void permissionResult(PluginCall call) {
        if (needsPermission()) {
            call.reject("Bluetooth ki permission dein (Nearby devices), tab printer dikhega.");
        } else {
            listPrinters(call);
        }
    }

    @PluginMethod
    public void printBluetooth(PluginCall call) {
        String address = call.getString("address");
        String data = call.getString("data");
        BluetoothAdapter bluetooth = adapter();
        if (address == null || data == null || bluetooth == null || !bluetooth.isEnabled() || needsPermission()) {
            call.reject("Printer se connect nahi ho paya. Bluetooth check karein.");
            return;
        }
        new Thread(() -> {
            try (BluetoothSocket socket = bluetooth.getRemoteDevice(address).createRfcommSocketToServiceRecord(SERIAL_PORT)) {
                socket.connect();
                byte[] bytes = Base64.decode(data, Base64.DEFAULT);
                OutputStream out = socket.getOutputStream();
                // Small pieces, because cheap printers have small buffers.
                for (int start = 0; start < bytes.length; start += 512) {
                    out.write(bytes, start, Math.min(512, bytes.length - start));
                    out.flush();
                    Thread.sleep(30);
                }
                Thread.sleep(600);
                call.resolve();
            } catch (Exception error) {
                call.reject("Printer se print nahi hua. Printer on aur paas me hai ya nahi, check karein.");
            }
        }).start();
    }

    @PluginMethod
    public void printHtml(PluginCall call) {
        String html = call.getString("html");
        String name = call.getString("name", "BillBites");
        if (html == null) {
            call.reject("Print karne ke liye kuch nahi hai.");
            return;
        }
        getActivity().runOnUiThread(() -> {
            printView = new WebView(getActivity());
            printView.setWebViewClient(new WebViewClient() {
                @Override
                public void onPageFinished(WebView view, String url) {
                    PrintManager printManager = (PrintManager) getActivity().getSystemService(Context.PRINT_SERVICE);
                    printManager.print(name, view.createPrintDocumentAdapter(name), new PrintAttributes.Builder().build());
                    call.resolve();
                }
            });
            printView.loadDataWithBaseURL(null, html, "text/html", "UTF-8", null);
        });
    }
}
