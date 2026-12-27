// Claude Desktop extension (.mcpb) with the MCP server. Not part of the npm or Python packages.
import {spawnSync} from 'node:child_process';
import {copyFile, cp, mkdir, mkdtemp, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';
import {checkVersions} from './check-versions.mjs';
const root = resolve(import.meta.dirname, '..'), source = resolve(root, 'extensions/mcp'), out = resolve(root, 'dist/extensions');
function run(command, args) {
  const result = spawnSync(command, args, {cwd: root, stdio: 'inherit'});
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status || 1);
}
const version = checkVersions();
process.env.KVICKCHART_MCP_PROFILE ||= 'mcp';
run(process.execPath, [join(source, 'build.mjs')]);
const stage = await mkdtemp(join(tmpdir(), 'kvickchart-mcpb-'));
try {
  await cp(join(source, 'dist'), join(stage, 'server'), {recursive: true});
  for (const [from, to] of [['extensions/mcp/manifest.json', 'manifest.json'], ['extensions/mcp/icon.png', 'icon.png'], ['extensions/mcp/README.md', 'README.md'], ['LICENSE', 'LICENSE']]) {
    await copyFile(resolve(root, from), join(stage, to));
  }
  await mkdir(out, {recursive: true});
  const file = join(out, `kvickchart-${version}.mcpb`);
  await rm(file, {force: true});
  run(process.platform === 'win32' ? 'pnpm.cmd' : 'pnpm', ['dlx', '@anthropic-ai/mcpb@2.1.2', 'pack', stage, file]);
} finally {
  await rm(stage, {recursive: true, force: true});
}
