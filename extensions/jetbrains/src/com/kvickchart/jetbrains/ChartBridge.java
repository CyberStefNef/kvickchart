package com.kvickchart.jetbrains;

import com.google.gson.Gson;
import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import com.intellij.ide.trustedProjects.TrustedProjects;
import com.intellij.openapi.Disposable;
import com.intellij.openapi.application.ApplicationManager;
import com.intellij.openapi.diagnostic.Logger;
import com.intellij.openapi.project.Project;
import com.intellij.ui.jcef.JBCefApp;
import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;
import java.io.IOException;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.nio.file.attribute.PosixFilePermissions;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.util.HashMap;
import java.util.HexFormat;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ArrayBlockingQueue;
import java.util.concurrent.ThreadPoolExecutor;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicReference;

/** Project-owned authenticated transport into the IDE's existing scientific UI. */
public final class ChartBridge implements Disposable {
    private static final int MAX_BODY = 224_000_000;
    private static final long MAX_RESIDENT = 256_000_000L;
    private static final Logger LOG = Logger.getInstance(ChartBridge.class);
    private static final Gson JSON = new Gson();
    private static final JsonObject COMPATIBILITY = JsonParser.parseReader(new java.io.InputStreamReader(
        java.util.Objects.requireNonNull(ChartBridge.class.getResourceAsStream("/META-INF/compatibility.json")),StandardCharsets.UTF_8)).getAsJsonObject();
    private final Project project;
    private final String token;
    private final String contentToken;
    private final java.util.concurrent.ConcurrentHashMap<String,byte[]> documents = new java.util.concurrent.ConcurrentHashMap<>();
    private HttpServer server;
    private ThreadPoolExecutor executor;
    private Path record;
    // Figure state is accessed only on the EDT. Native close buttons remove entries.
    private final Map<String, Integer> figures = new HashMap<>();
    private volatile ToolWindowFigureHost host;
    private boolean disposed;

    public ChartBridge(Project project) {
        this.project = project;
        byte[] secret = new byte[32]; new SecureRandom().nextBytes(secret);
        token = HexFormat.of().formatHex(secret);
        new SecureRandom().nextBytes(secret); contentToken = HexFormat.of().formatHex(secret);
    }
    public static ChartBridge get(Project project) { return project.getService(ChartBridge.class); }
    public String token() { return token; }
    public synchronized String endpoint() { return "http://127.0.0.1:" + server.getAddress().getPort(); }

    public synchronized boolean start() {
        if (disposed || project.isDisposed() || !TrustedProjects.isProjectTrusted(project) || !JBCefApp.isSupported()) return false;
        if (server != null) return true;
        try {
            server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 16);
            executor = new ThreadPoolExecutor(1, 2, 30, TimeUnit.SECONDS, new ArrayBlockingQueue<>(16), runnable -> {
                Thread thread = new Thread(runnable, "KvickChart display bridge"); thread.setDaemon(true); return thread;
            });
            server.setExecutor(executor);
            server.createContext("/", this::handle);
            server.start();
            String home = System.getenv(System.getProperty("os.name").startsWith("Windows") ? "USERPROFILE" : "HOME");
            Path directory = Path.of(home == null || home.isBlank() ? System.getProperty("user.home") : home, ".kvickchart", "jetbrains");
            Files.createDirectories(directory);
            if (Files.getFileStore(directory).supportsFileAttributeView("posix"))
                Files.setPosixFilePermissions(directory, PosixFilePermissions.fromString("rwx------"));
            record = directory.resolve(UUID.randomUUID() + ".json");
            Path temporary = Files.createTempFile(directory, "bridge-", ".tmp");
            try {
                Files.writeString(temporary, JSON.toJson(Map.of("protocol",COMPATIBILITY.get("protocol").getAsInt(),"endpoint",endpoint(),"token",token,
                    "workspaces",new String[]{project.getBasePath() == null ? "" : project.getBasePath()})));
                Files.move(temporary, record, StandardCopyOption.REPLACE_EXISTING);
            } finally { Files.deleteIfExists(temporary); }
            return true;
        } catch (IOException error) {
            LOG.warn("Could not start KvickChart display bridge", error);
            if (server != null) server.stop(0);
            if (executor != null) executor.shutdownNow();
            server = null;
            return false;
        }
    }

    private void handle(HttpExchange request) throws IOException {
        try {
            String expectedHost = "127.0.0.1:" + server.getAddress().getPort();
            String path = request.getRequestURI().getPath();
            String method = request.getRequestMethod();
            if (!expectedHost.equals(request.getRequestHeaders().getFirst("Host"))
                    || request.getRequestHeaders().containsKey("Origin")) {
                respond(request,403,Map.of("error","Unauthorized display request")); return;
            }
            // Read-only, unguessable page capability. A real HTTP origin lets the
            // existing worker run without disabling JCEF's origin checks.
            String prefix = "/content/" + contentToken + "/";
            if (path.startsWith(prefix) && method.equals("GET")) {
                byte[] html = documents.get(path.substring(prefix.length()));
                if (html == null) { respond(request,404,Map.of("error","Figure closed")); return; }
                request.getResponseHeaders().set("Content-Type","text/html; charset=utf-8");
                request.getResponseHeaders().set("Cache-Control","no-store");
                request.getResponseHeaders().set("Referrer-Policy","no-referrer");
                request.getResponseHeaders().set("X-Content-Type-Options","nosniff");
                request.sendResponseHeaders(200,html.length);
                request.getResponseBody().write(html); return;
            }
            String authorization = request.getRequestHeaders().getFirst("Authorization");
            if (authorization == null || !MessageDigest.isEqual(
                    ("Bearer " + token).getBytes(StandardCharsets.UTF_8), authorization.getBytes(StandardCharsets.UTF_8))) {
                respond(request,403,Map.of("error","Unauthorized display request")); return;
            }
            if (path.equals("/health") && method.equals("GET")) {
                respond(request,200,Map.of("protocol",COMPATIBILITY.get("protocol").getAsInt(),"viewerApi",COMPATIBILITY.get("viewerApi").getAsInt(),"adapterVersion",COMPATIBILITY.get("adapterVersion").getAsString(),"transport","html","host",hostName(),"chartVersions",new int[]{COMPATIBILITY.get("chartVersion").getAsInt()})); return;
            }
            if (path.equals("/figures") && method.equals("POST")) {
                String length = request.getRequestHeaders().getFirst("Content-Length");
                if (length == null || Long.parseLong(length) > MAX_BODY || Long.parseLong(length) < 1) {
                    respond(request,413,Map.of("error","Chart exceeds display upload limit")); return;
                }
                byte[] bytes = request.getRequestBody().readNBytes(Integer.parseInt(length));
                if (bytes.length != Integer.parseInt(length)) throw new IllegalArgumentException("Incomplete chart upload");
                JsonObject body = JsonParser.parseString(new String(bytes,StandardCharsets.UTF_8)).getAsJsonObject();
                String id = body.get("id").getAsString();
                UUID.fromString(id);
                String html = body.get("html").getAsString();
                if (!html.startsWith("<!doctype html>")) throw new IllegalArgumentException("Expected a chart HTML document");
                onEdt(() -> show(id,body,bytes.length));
                respond(request,200,Map.of("id",id,"shown",true)); return;
            }
            if (path.startsWith("/figures/") && method.equals("DELETE")) {
                String id = path.substring("/figures/".length()); UUID.fromString(id);
                onEdt(() -> close(id));
                respond(request,200,Map.of("closed",true)); return;
            }
            respond(request,404,Map.of("error","Unknown display route"));
        } catch (RuntimeException error) {
            LOG.warn("KvickChart display request failed", error);
            respond(request,400,Map.of("error", "Could not display chart: " + error.getMessage()));
        } finally {
            request.close();
        }
    }

    private void show(String id, JsonObject body, int bytes) {
        if (project.isDisposed() || !TrustedProjects.isProjectTrusted(project)) throw new IllegalStateException("Project unavailable");
        if (host == null) {
            host = new ToolWindowFigureHost(project,this::closed);
        }
        Integer previous = figures.get(id);
        long resident = figures.values().stream().mapToLong(Integer::longValue).sum() - (previous == null ? 0 : previous) + bytes;
        if (resident > MAX_RESIDENT || (previous == null && figures.size() >= 16))
            throw new IllegalStateException("Close unused chart tabs before opening more figures");
        close(id);
        String html = body.get("html").getAsString().replace("</head>",PreviewIntegration.styleTag()+"</head>");
        documents.put(id,html.getBytes(StandardCharsets.UTF_8));
        try {
            host.show(id,body.get("title").getAsString(),endpoint()+"/content/"+contentToken+"/"+id);
            figures.put(id,bytes);
        } catch (RuntimeException error) { documents.remove(id); throw error; }
    }
    private String hostName() {
        // A health request must not wait for IDE extension construction or indexing.
        ToolWindowFigureHost active = host;
        return active == null ? "JetBrains viewer" : active.name();
    }
    private void close(String id) {
        if (host != null) host.close(id);
        closed(id);
    }
    private void closed(String id) { figures.remove(id); documents.remove(id); }
    private static void onEdt(Runnable work) {
        AtomicReference<RuntimeException> failure = new AtomicReference<>();
        ApplicationManager.getApplication().invokeAndWait(() -> {
            try { work.run(); } catch (RuntimeException error) { failure.set(error); }
        });
        if (failure.get() != null) throw failure.get();
    }
    private static void respond(HttpExchange request, int status, Map<String,?> data) throws IOException {
        byte[] bytes = JSON.toJson(data).getBytes(StandardCharsets.UTF_8);
        request.getResponseHeaders().set("Content-Type","application/json");
        request.getResponseHeaders().set("Cache-Control","no-store");
        request.sendResponseHeaders(status,bytes.length);
        request.getResponseBody().write(bytes);
    }
    @Override public synchronized void dispose() {
        disposed = true;
        documents.clear();
        if (server != null) server.stop(0);
        if (executor != null) executor.shutdownNow();
        if (record != null) try { Files.deleteIfExists(record); } catch (IOException error) { LOG.warn(error); }
    }
}
