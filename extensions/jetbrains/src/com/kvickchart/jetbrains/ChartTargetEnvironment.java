package com.kvickchart.jetbrains;

import com.intellij.execution.target.local.LocalTargetEnvironmentRequest;
import com.intellij.openapi.project.Project;
import com.jetbrains.python.run.PythonExecution;
import com.jetbrains.python.run.PythonRunParams;
import com.jetbrains.python.run.target.HelpersAwareTargetEnvironmentRequest;
import com.jetbrains.python.run.target.PythonCommandLineTargetEnvironmentProvider;

/** The modern target runner also handles local interpreters, not only remote ones. */
public final class ChartTargetEnvironment implements PythonCommandLineTargetEnvironmentProvider {
    @Override public void extendTargetEnvironment(Project project, HelpersAwareTargetEnvironmentRequest request,
                                                  PythonExecution execution, PythonRunParams params) {
        if (!(request.getTargetEnvironmentRequest() instanceof LocalTargetEnvironmentRequest)) return;
        ChartBridge bridge = ChartBridge.get(project);
        if (bridge.start()) {
            execution.addEnvironmentVariable("KVICKCHART_JETBRAINS_ENDPOINT",bridge.endpoint());
            execution.addEnvironmentVariable("KVICKCHART_JETBRAINS_TOKEN",bridge.token());
        }
    }
}
