package com.kvickchart.jetbrains;

import com.jetbrains.python.run.AbstractPythonRunConfiguration;
import com.intellij.python.dap.run.DebugpyRunConfig;
import com.intellij.python.dap.run.providers.DebugpyConfigProvider;
import java.util.HashMap;
import java.util.Map;

/** Adds display capabilities to a copy of the built-in debugger's launch snapshot. */
public final class ChartDebugpyConfig implements DebugpyConfigProvider<AbstractPythonRunConfiguration<?>> {
    @SuppressWarnings("unchecked")
    private DebugpyConfigProvider<AbstractPythonRunConfiguration<?>> delegate(AbstractPythonRunConfiguration<?> configuration) {
        for (DebugpyConfigProvider<?> provider : DebugpyConfigProvider.getEP_NAME().getExtensionList()) {
            if (!(provider instanceof ChartDebugpyConfig) && provider.supports(configuration))
                return (DebugpyConfigProvider<AbstractPythonRunConfiguration<?>>)provider;
        }
        return null;
    }
    @Override public boolean supports(AbstractPythonRunConfiguration<?> configuration) { return delegate(configuration) != null; }
    @Override public boolean supportsTargetBasedExecution(AbstractPythonRunConfiguration<?> configuration) {
        var provider = delegate(configuration);
        return provider != null && provider.supportsTargetBasedExecution(configuration);
    }
    @Override public DebugpyRunConfig createConfig(AbstractPythonRunConfiguration<?> configuration) {
        var provider = delegate(configuration);
        if (provider == null) throw new IllegalStateException("Python debugger configuration provider is unavailable");
        return addCustomArgs(configuration,provider.createConfig(configuration));
    }
    @Override public DebugpyRunConfig addCustomArgs(AbstractPythonRunConfiguration<?> configuration, DebugpyRunConfig snapshot) {
        ChartBridge bridge = ChartBridge.get(configuration.getProject());
        if (bridge.start()) {
            Map<String,String> environment = new HashMap<>(snapshot.getEnv());
            environment.put("KVICKCHART_JETBRAINS_ENDPOINT",bridge.endpoint());
            environment.put("KVICKCHART_JETBRAINS_TOKEN",bridge.token());
            snapshot.setEnv(environment);
        }
        return snapshot;
    }
}
