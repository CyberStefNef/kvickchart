"""Build an optional, unpublished PyCharm companion against an installed 262 SDK."""
import argparse
import os
from pathlib import Path
import shutil
import subprocess
from zipfile import ZipFile, ZIP_DEFLATED
import json

root = Path(__file__).resolve().parents[2]
parser = argparse.ArgumentParser()
parser.add_argument('--ide',type=Path,required=True,help='Path to an installed PyCharm 262 SDK')
parser.add_argument('--install-profile',type=Path,help='Install only into this explicitly selected profile')
args = parser.parse_args()
ide=args.ide.resolve()
contract=json.loads((root/'packages/python/src/kvickchart/_compatibility.json').read_text())
from xml.etree import ElementTree
contract['adapterVersion'] = ElementTree.parse(Path(__file__).with_name('plugin.xml')).getroot().findtext('version')
product=json.loads((ide/'product-info.json').read_text())
if not product['buildNumber'].startswith('262.'):
    raise SystemExit('This scoped adapter currently targets PyCharm build 262 only')
output=root/'output/python-native/jetbrains-build'
classes=output/'classes'
shutil.rmtree(classes,ignore_errors=True);classes.mkdir(parents=True)
classpath=os.pathsep.join(str(path) for path in (ide/'lib/*',ide/'plugins/python-ce/lib/*',ide/'plugins/python-ce/lib/modules/*',ide/'plugins/python-dap/lib/*',ide/'plugins/jcef-plugin/lib/modules/*'))
sources=list((Path(__file__).parent/'src').rglob('*.java'))
subprocess.run([str(ide/'jbr/bin/javac'),'--release','21','-cp',classpath,'-d',str(classes),*[str(p) for p in sources]],check=True)
jar=output/'kvickchart-viewer.jar'
with ZipFile(jar,'w',ZIP_DEFLATED) as archive:
    descriptor=Path(__file__).with_name('plugin.xml').read_text()
    archive.writestr('META-INF/plugin.xml',descriptor)
    archive.writestr('META-INF/compatibility.json',json.dumps(contract))
    archive.write(Path(__file__).with_name('dap.xml'),'META-INF/dap.xml')
    for path in classes.rglob('*.class'):archive.write(path,str(path.relative_to(classes)))
artifact=root/f"dist/extensions/kvickchart-jetbrains-{contract['adapterVersion']}.zip"
artifact.parent.mkdir(parents=True,exist_ok=True)
with ZipFile(artifact,'w',ZIP_DEFLATED) as archive:
    archive.write(jar,'kvickchart-viewer/lib/kvickchart-viewer.jar')
    archive.write(root/'packages/python/LICENSE','kvickchart-viewer/LICENSE')
if args.install_profile:
    target=args.install_profile.resolve()/'plugins/kvickchart-viewer/lib'
    target.mkdir(parents=True,exist_ok=True)
    temporary=target/(jar.name+'.tmp')
    shutil.copy2(jar,temporary);temporary.replace(target/jar.name)
    print('Installed into selected profile:',args.install_profile.resolve(),'; restart the IDE to load the updated companion')
print(artifact)
