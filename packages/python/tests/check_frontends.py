"""Actual JupyterLab/Notebook UI execution with isolated server/kernel profiles."""
import json
import os
from pathlib import Path
import secrets
import socket
import subprocess
import sys
from tempfile import TemporaryDirectory
import time
from urllib.request import Request, urlopen

from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parents[3]
output = root / 'output/python-native'
output.mkdir(parents=True, exist_ok=True)
code = '''import kvickchart as kc
chart = kc.Chart(data={'x':[0.,1.,2.,3.], 'y':[0.,2.,1.,3.]}, title='Frontend acceptance')
chart = chart.add_series(type='line', x=chart.columns.x, y=chart.columns.y, label='Signal', color='#2563eb')
chart = chart.add_series(type='scatter', x=chart.columns.x, y=chart.columns.y, label='Samples', color='#db2777')
view = chart.show()
chart = chart.with_options(theme={'background':'#ffffff'})
other = chart.show()
'''
reports = []
from importlib.metadata import version
selected = os.environ.get('KVICKCHART_NOTEBOOK_FRONTEND')
for frontend, route in (('jupyterlab', 'lab/tree'), ('notebook', 'notebooks')):
    if selected and frontend != selected:
        continue
    with TemporaryDirectory(prefix='kvickchart-' + frontend + '-') as directory:
        temp = Path(directory)
        notebook = {'nbformat':4, 'nbformat_minor':5, 'metadata':{'kernelspec':{'name':'python3','display_name':'Python 3','language':'python'}},
                    'cells':[{'id':'chart-cell','cell_type':'code','metadata':{},'source':code,'execution_count':None,'outputs':[]}]}
        (temp / 'main.ipynb').write_text(json.dumps(notebook))
        kernel = temp / 'data/kernels/python3'
        kernel.mkdir(parents=True)
        (kernel / 'kernel.json').write_text(json.dumps({'argv':[sys.executable,'-m','ipykernel_launcher','-f','{connection_file}'], 'display_name':'Python 3','language':'python'}))
        with socket.socket() as sock:
            sock.bind(('127.0.0.1', 0))
            port = sock.getsockname()[1]
        token = secrets.token_urlsafe(24)
        base = f'http://127.0.0.1:{port}'
        environment = dict(os.environ)
        for key in ('TERM_PROGRAM','VSCODE_PID','KVICKCHART_IDE_ENDPOINT','KVICKCHART_IDE_TOKEN','KVICKCHART_DISPLAY'):
            environment.pop(key, None)
        for key in ('JUPYTER_CONFIG_DIR','JUPYTER_RUNTIME_DIR','JUPYTER_DATA_DIR','IPYTHONDIR'):
            environment[key] = str(temp / key)
        environment['JUPYTER_PATH'] = str(temp / 'data')
        def api(path, method='GET'):
            with urlopen(Request(base + '/api/' + path, method=method, headers={'Authorization':'token ' + token}), timeout=5) as response:
                data = response.read()
                return json.loads(data) if data else None
        with (output / (frontend + '-server.log')).open('w') as log:
            server = subprocess.Popen([sys.executable,'-m',frontend,'--no-browser',f'--ServerApp.port={port}',
                '--ServerApp.port_retries=0','--expose-app-in-browser',f'--ServerApp.root_dir={temp}',f'--IdentityProvider.token={token}'],
                cwd=temp, env=environment, stdout=log, stderr=log, start_new_session=True)
            try:
                for _ in range(100):
                    if server.poll() is not None:
                        raise RuntimeError('Frontend server exited; inspect ' + str(log.name))
                    try:
                        api('status')
                        break
                    except OSError:
                        time.sleep(.2)
                with sync_playwright() as runtime:
                    browser = runtime.chromium.launch(channel='chromium', args=['--enable-gpu'])
                    try:
                        context = browser.new_context(viewport={'width':1400,'height':1000},permissions=['clipboard-read','clipboard-write'])
                        page = context.new_page()
                        frontend_errors=[]
                        page.on('pageerror', lambda error: frontend_errors.append(error.stack))
                        page.goto(base + '/' + route + '/main.ipynb?token=' + token)
                        page.locator('.jp-CodeCell .cm-content').first.wait_for(timeout=60000)
                        for _ in range(100):
                            try:
                                kernels = api('kernels')
                            except OSError:
                                kernels = []
                            if kernels and kernels[0]['execution_state'] == 'idle':
                                break
                            time.sleep(.2)
                        page.wait_for_timeout(1500)
                        page.locator('.jp-CodeCell .cm-content').first.click()
                        page.keyboard.press('Shift+Enter')
                        page.wait_for_timeout(5000)
                        (output / (frontend + '-body.txt')).write_text(page.locator('body').inner_text())
                        page.wait_for_function("document.querySelectorAll('[data-status=rendered]').length === 2", timeout=90000)
                        with page.expect_response(lambda response: '/api/contents/main.ipynb' in response.url and response.request.method == 'PUT' and response.status == 200):
                            page.locator('[data-jp-item-name=save]').first.click()
                        # Verify the output survives the actual server save/reload path.
                        for _ in range(40):
                            saved = api('contents/main.ipynb')['content']['cells'][0]['outputs']
                            if len(saved) >= 2:
                                break
                            time.sleep(.1)
                        assert len(saved) >= 2
                        page.reload()
                        page.wait_for_function("document.querySelectorAll('[data-status=rendered]').length === 2", timeout=60000)
                        for item in api('kernels'):
                            api('kernels/' + item['id'], 'DELETE')
                        canvas = page.locator('canvas').first
                        canvas.focus()
                        canvas.press('Enter')
                        page.wait_for_function("document.querySelector('canvas').dataset.exploring === 'true'")
                        axis = page.locator('[data-axis-id=x]').first
                        before = axis.inner_html()
                        canvas.press('Equal')
                        page.wait_for_function("before => document.querySelector('[data-axis-id=x]').innerHTML !== before", arg=before)
                        zoomed_labels=axis.inner_text()
                        # Invoke the frontend's real theme command, without modifying its CSS.
                        for theme in ('JupyterLab Light','JupyterLab Dark'):
                            page.evaluate("theme => window.jupyterapp.commands.execute('apputils:change-theme',{theme})",theme)
                            page.wait_for_function("""() => {
                                const chart=document.querySelector('[data-kvickchart-chart]');
                                const probe=document.createElement('span');probe.style.background='var(--jp-layout-color0)';document.body.append(probe);
                                const expected=getComputedStyle(probe).backgroundColor;probe.remove();
                                return getComputedStyle(chart).backgroundColor===expected;
                            }""")
                        assert axis.inner_text()==zoomed_labels, 'Theme changes preserve zoom'
                        assert page.locator('[data-kvickchart-chart]').nth(1).evaluate("e => getComputedStyle(e).backgroundColor")=='rgb(255, 255, 255)'
                        preview=page.locator('[data-kvickchart-preview]').first
                        button=preview.get_by_role('button',name='Copy PNG',exact=True)
                        # A denied image clipboard must give an honest, recoverable error.
                        context.grant_permissions([],origin=base)
                        assert page.evaluate("async () => (await navigator.permissions.query({name:'clipboard-write'})).state")=='denied'
                        button.click()
                        preview.get_by_role('status').filter(has_text='Could not copy PNG:').wait_for(timeout=20000)
                        context.grant_permissions(['clipboard-read','clipboard-write'],origin=base)
                        button.click()
                        preview.get_by_role('status').filter(has_text='Copied').wait_for(timeout=20000)
                        image=page.evaluate("""async () => {
                            const item=(await navigator.clipboard.read()).find(i=>i.types.includes('image/png'));
                            if(!item)throw new Error('No PNG on clipboard');
                            const bitmap=await createImageBitmap(await item.getType('image/png'));
                            const canvas=document.createElement('canvas');canvas.width=bitmap.width;canvas.height=bitmap.height;
                            const ctx=canvas.getContext('2d');ctx.drawImage(bitmap,0,0);
                            const pixels=ctx.getImageData(0,0,canvas.width,canvas.height).data;
                            let blue=0,title=0,axis=0;
                            for(let y=0;y<canvas.height;y++)for(let x=0;x<canvas.width;x++){
                                const i=(y*canvas.width+x)*4,r=pixels[i],g=pixels[i+1],b=pixels[i+2];
                                if(b>150&&b>r*1.7&&b>g*1.3)blue++;
                                if(x<220&&y<27&&r>100&&g>100&&b>100)title++;
                                if(y>canvas.height-30&&r>100&&g>100&&b>100)axis++;
                            }
                            return {width:canvas.width,height:canvas.height,corner:[...pixels.slice(0,4)],blue,title,axis,png:canvas.toDataURL().split(',')[1]};
                        }""")
                        import base64
                        (output/(frontend+'-clipboard.png')).write_bytes(base64.b64decode(image.pop('png')))
                        assert image['height']==440,image
                        assert max(image['corner'][:3])<128,image
                        assert image['blue']>100 and image['title']>20 and image['axis']>=10,image
                        report = {'frontend':frontend,'version':version(frontend),'observedFrontendErrors':frontend_errors,'executedInUi':True,'multipleFigures':True,'savedReopened':True,
                                  'kernelStopped':True,'keyboardZoomAfterKernelExit':True,'rendered':True,
                                  'liveTheme':True,'explicitThemePreserved':True,'clipboardDeniedAndRetried':True,'clipboardPng':image}
                        reports.append(report)
                        (output / 'frontends-report.json').write_text(json.dumps(reports, indent=2))
                        print(json.dumps(report), flush=True)
                    finally:
                        (output / (frontend + '-last-body.txt')).write_text(page.locator('body').inner_text())
                        browser.close()
            finally:
                server.terminate()
                try:
                    server.wait(timeout=15)
                except subprocess.TimeoutExpired:
                    server.kill()
                    server.wait()
(output / 'frontends-report.json').write_text(json.dumps(reports, indent=2))
