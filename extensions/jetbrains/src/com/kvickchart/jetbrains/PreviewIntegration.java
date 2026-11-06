package com.kvickchart.jetbrains;

import com.intellij.ide.ui.LafManagerListener;
import com.intellij.openapi.application.ApplicationManager;
import com.intellij.openapi.editor.colors.EditorColorsManager;
import com.intellij.openapi.ide.CopyPasteManager;
import com.intellij.openapi.project.Project;
import com.intellij.openapi.util.Disposer;
import com.intellij.ui.jcef.JBCefBrowser;
import com.intellij.ui.jcef.JBCefJSQuery;
import org.cef.browser.CefBrowser;
import org.cef.browser.CefFrame;
import org.cef.handler.CefLoadHandlerAdapter;
import java.awt.Color;
import java.awt.datatransfer.DataFlavor;
import java.awt.datatransfer.Transferable;
import java.awt.datatransfer.UnsupportedFlavorException;
import java.awt.image.BufferedImage;
import java.io.ByteArrayInputStream;
import java.util.Base64;
import java.util.concurrent.atomic.AtomicReference;
import javax.imageio.ImageIO;

/** Uses IDE theme notifications and the native image clipboard for embedded previews. */
public final class PreviewIntegration {
    private PreviewIntegration() {}
    private static String hex(Color color) {
        return String.format("#%02x%02x%02x",color.getRed(),color.getGreen(),color.getBlue());
    }
    private static String[] colors() {
        var scheme = EditorColorsManager.getInstance().getGlobalScheme();
        Color background = scheme.getDefaultBackground();
        String mode = background.getRed()*.2126+background.getGreen()*.7152+background.getBlue()*.0722 < 128 ? "dark" : "light";
        return new String[]{hex(background),hex(scheme.getDefaultForeground()),mode};
    }
    // Called on the EDT when the document is installed. No page starts with a white default.
    public static String styleTag() {
        String[] colors = colors();
        return "<style>html{--kvickchart-preview-background:"+colors[0]+";--kvickchart-preview-foreground:"+colors[1]+";color-scheme:"+colors[2]+"}</style>";
    }
    public static void attach(JBCefBrowser browser, Project project, String location) {
        JBCefJSQuery copy = JBCefJSQuery.create(browser);
        Disposer.register(browser,copy);
        copy.addHandler(data -> {
            try {
                if (!location.equals(browser.getCefBrowser().getURL())) throw new IllegalArgumentException("Preview is no longer active");
                BufferedImage image = decodePng(data);
                AtomicReference<RuntimeException> failure = new AtomicReference<>();
                ApplicationManager.getApplication().invokeAndWait(() -> {
                    try { CopyPasteManager.getInstance().setContents(new PngTransferable(image)); }
                    catch (RuntimeException error) { failure.set(error); }
                });
                if (failure.get() != null) throw failure.get();
                return new JBCefJSQuery.Response("copied");
            } catch (Exception error) {
                return new JBCefJSQuery.Response(null,1,"Could not copy PNG: "+error.getMessage());
            }
        });
        Runnable update = () -> {
            if (browser.isDisposed() || !location.equals(browser.getCefBrowser().getURL())) return;
            String[] colors = colors();
            String script = "document.documentElement.style.setProperty('--kvickchart-preview-background','"+colors[0]+"');"
                +"document.documentElement.style.setProperty('--kvickchart-preview-foreground','"+colors[1]+"');"
                +"document.documentElement.style.colorScheme='"+colors[2]+"';"
                +"window.KvickChartHost={copyPng:(data)=>new Promise((resolve,reject)=>{"+copy.inject("data","function(){resolve();}","function(code,message){reject(new Error(message));}")+"})};"
                +"window.dispatchEvent(new Event('kvickchart-theme-change'));";
            browser.getCefBrowser().executeJavaScript(script,location,0);
        };
        browser.getJBCefClient().addLoadHandler(new CefLoadHandlerAdapter() {
            @Override public void onLoadEnd(CefBrowser value, CefFrame frame, int status) {
                if (frame.isMain()) ApplicationManager.getApplication().invokeLater(update);
            }
        },browser.getCefBrowser());
        var connection = ApplicationManager.getApplication().getMessageBus().connect(browser);
        connection.subscribe(LafManagerListener.TOPIC, manager -> update.run());
        connection.subscribe(EditorColorsManager.TOPIC, scheme -> update.run());
    }
    private static BufferedImage decodePng(String value) throws Exception {
        String prefix = "data:image/png;base64,";
        if (!value.startsWith(prefix) || value.length() > 30_000_000) throw new IllegalArgumentException("PNG exceeds clipboard limit");
        byte[] bytes = Base64.getDecoder().decode(value.substring(prefix.length()));
        try (var stream = ImageIO.createImageInputStream(new ByteArrayInputStream(bytes))) {
            var readers = ImageIO.getImageReaders(stream);
            if (!readers.hasNext()) throw new IllegalArgumentException("Invalid PNG");
            var reader = readers.next();
            try {
                reader.setInput(stream);
                if (!reader.getFormatName().equalsIgnoreCase("png") || (long)reader.getWidth(0)*reader.getHeight(0)>16_000_000)
                    throw new IllegalArgumentException("PNG exceeds clipboard pixel limit");
                return reader.read(0);
            } finally { reader.dispose(); }
        }
    }
    private record PngTransferable(BufferedImage image) implements Transferable {
        @Override public DataFlavor[] getTransferDataFlavors() { return new DataFlavor[]{DataFlavor.imageFlavor}; }
        @Override public boolean isDataFlavorSupported(DataFlavor flavor) { return DataFlavor.imageFlavor.equals(flavor); }
        @Override public Object getTransferData(DataFlavor flavor) throws UnsupportedFlavorException {
            if (!isDataFlavorSupported(flavor)) throw new UnsupportedFlavorException(flavor);
            return image;
        }
    }
}
