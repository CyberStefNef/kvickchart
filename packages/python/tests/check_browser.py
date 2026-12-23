"""A real producer exits while its interactive browser viewer survives."""
import json
import os
from pathlib import Path
import subprocess
import sys
from tempfile import TemporaryDirectory
from urllib.request import Request, urlopen
from playwright.sync_api import sync_playwright

root=Path(__file__).resolve().parents[3]
environment=dict(os.environ)
for key in ('TERM_PROGRAM','VSCODE_PID','KVICKCHART_IDE_ENDPOINT','KVICKCHART_IDE_TOKEN','KVICKCHART_DISPLAY',
            'AI_AGENT','CLAUDECODE','CODEX_THREAD_ID','CODEX_CI','CODEX_SANDBOX','CURSOR_AGENT','GEMINI_CLI','OPENCODE','COPILOT_CLI','AUGMENT_AGENT','ANTIGRAVITY_AGENT'):
    environment.pop(key,None)
code='''from array import array
import math
import sys
import webbrowser
import kvickchart as kc
class Measurements(kc.Schema):
    sample: kc.Column[float]
    signal: kc.Column[float]
# Intercept only the OS browser launcher; the real independent viewer runs.
webbrowser.open=lambda url: print('KVICKCHART_VIEWER_URL='+url,flush=True) or True
values=array('d',(math.sin(i*.001) for i in range(1000000)))
chart=kc.Chart(data={'sample':kc.range_field(length=len(values)),'signal':values},schema=Measurements)
chart=chart.add_series(type='line',x=chart.columns.sample,y=chart.columns.signal)
view=chart.show()
assert type(view).__module__=='kvickchart._browser'
assert 'IPython' not in sys.modules
print('PRODUCER_FINISHED',flush=True)
'''
with TemporaryDirectory(prefix='kvickchart-editor-') as directory:
    temporary=Path(directory)
    main=temporary/'main.py'
    main.write_text(code)
    producer=subprocess.run([sys.executable,str(main)],cwd=root,env=environment,capture_output=True,timeout=30,check=True)
    lines=producer.stdout.decode().splitlines()
    url=next(line.split('=',1)[1] for line in lines if line.startswith('KVICKCHART_VIEWER_URL='))
    assert any('PRODUCER_FINISHED' in line for line in lines)

try:
    assert urlopen(url,timeout=5).status==200
    with sync_playwright() as runtime:
        browser=runtime.chromium.launch(channel='chromium',args=['--enable-gpu'])
        try:
            page=browser.new_page(viewport={'width':1000,'height':600})
            errors=[]
            page.on('pageerror',lambda error: errors.append(str(error)))
            page.goto(url)
            page.locator('[data-status="rendered"]').wait_for(timeout=30000)
            canvas=page.locator('canvas')
            canvas.click()
            before=canvas.screenshot()
            page.mouse.wheel(0,-400)
            page.wait_for_timeout(700)
            assert before!=canvas.screenshot(),'Zoom must change pixels'
            assert not errors,errors
            page.get_by_role('button',name='Close viewer').click()
            page.get_by_text('Viewer closed',exact=True).wait_for()
        finally:
            browser.close()
    report={'producer':'ordinary Python process','publicAutoDisplay':True,'producerExited':True,'viewerSurvived':True,'rendered':True,'wheelChangedPixels':True,'closed':True,'embeddedInEditor':False}
    destination=root/'output/python-native/browser-report.json'
    destination.write_text(json.dumps(report,indent=2))
    print(json.dumps(report))
finally:
    try:
        urlopen(Request(url+'close',data=b'',method='POST'),timeout=2).close()
    except OSError:
        pass
