package com.kvickchart.jetbrains;

import com.intellij.openapi.project.Project;
import com.intellij.openapi.wm.ToolWindow;
import com.intellij.openapi.wm.ToolWindowManager;
import com.intellij.ui.content.Content;
import com.intellij.ui.content.ContentFactory;
import com.intellij.ui.content.ContentManagerAdapter;
import com.intellij.ui.content.ContentManagerEvent;
import com.intellij.ui.jcef.JBCefBrowser;
import java.util.HashMap;
import java.util.Map;
import java.util.function.Consumer;

/** Public JetBrains APIs, usable without the paid scientific module. */
public final class ToolWindowFigureHost {
    private final ToolWindow window;
    private final Map<String,Content> contents = new HashMap<>();

    public ToolWindowFigureHost(Project project, Consumer<String> onClose) {
        window = ToolWindowManager.getInstance(project).getToolWindow("KvickChart");
        if (window == null) throw new IllegalStateException("KvickChart tool window is unavailable");
        ContentManagerAdapter listener = new ContentManagerAdapter() {
            @Override public void contentRemoved(ContentManagerEvent event) {
                String id = contents.entrySet().stream().filter(entry -> entry.getValue() == event.getContent())
                    .map(Map.Entry::getKey).findFirst().orElse(null);
                if (id != null) { contents.remove(id); onClose.accept(id); }
            }
        };
        window.getContentManager().addContentManagerListener(listener);
        com.intellij.openapi.util.Disposer.register(project,
            () -> window.getContentManager().removeContentManagerListener(listener));
    }
    public String name() { return "JetBrains tool window"; }
    public void show(String id, String title, String location) {
        close(id);
        JBCefBrowser browser = new JBCefBrowser();
        PreviewIntegration.attach(browser,window.getProject(),location);
        Content content = ContentFactory.getInstance().createContent(browser.getComponent(),title,false);
        content.setCloseable(true);
        content.setDisposer(browser);
        contents.put(id,content);
        window.getContentManager().addContent(content);
        window.getContentManager().setSelectedContent(content);
        window.show();
        browser.loadURL(location);
    }
    public void close(String id) {
        Content previous = contents.get(id);
        if (previous != null) window.getContentManager().removeContent(previous,true);
    }
}
