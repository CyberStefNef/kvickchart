package com.kvickchart.jetbrains;

import com.intellij.execution.configurations.GeneralCommandLine;
import com.intellij.openapi.project.Project;
import com.intellij.openapi.projectRoots.SdkAdditionalData;
import com.jetbrains.python.run.PythonCommandLineEnvironmentProvider;
import com.jetbrains.python.run.PythonRunParams;
import com.jetbrains.python.run.AbstractPythonRunConfiguration;
import com.jetbrains.python.run.PythonRunConfigurationExtension;
import com.intellij.execution.configurations.RunnerSettings;

/** Runs for the user's ordinary Python configurations; no launch-file mutation. */
public final class ChartEnvironment extends PythonRunConfigurationExtension implements PythonCommandLineEnvironmentProvider {
    @Override public boolean isApplicableFor(AbstractPythonRunConfiguration<?> configuration) { return true; }
    @Override public boolean isEnabledFor(AbstractPythonRunConfiguration<?> configuration, RunnerSettings settings) { return true; }
    @Override protected void patchCommandLine(AbstractPythonRunConfiguration<?> configuration, RunnerSettings settings,
                                              GeneralCommandLine command, String runnerId) {
        var sdk = configuration.getSdk();
        advertise(configuration.getProject(), sdk == null ? null : sdk.getSdkAdditionalData(), command);
    }
    @Override public void extendEnvironment(Project project, SdkAdditionalData data,
                                             GeneralCommandLine command, PythonRunParams params) {
        advertise(project,data,command);
    }
    private void advertise(Project project, SdkAdditionalData data, GeneralCommandLine command) {
        // A loopback host cannot be addressed from a remote interpreter.
        if (data instanceof com.jetbrains.python.sdk.PyRemoteSdkAdditionalDataMarker) return;
        ChartBridge bridge = ChartBridge.get(project);
        if (bridge.start()) {
            command.withEnvironment("KVICKCHART_JETBRAINS_ENDPOINT", bridge.endpoint());
            command.withEnvironment("KVICKCHART_JETBRAINS_TOKEN", bridge.token());
        }
    }
}
