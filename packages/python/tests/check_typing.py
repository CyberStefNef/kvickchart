"""Prove useful type errors, including required assignment, using real checkers."""
import json
from pathlib import Path
import subprocess
import sys
from tempfile import TemporaryDirectory
import kvickchart as kc

root = Path(__file__).resolve().parents[3]
fixtures = root / 'packages/python/tests/typing'
config = fixtures / 'pyrightconfig.json'

def pyright(file=None):
    args = [sys.executable, '-m', 'pyright', '--project', str(config), '--outputjson']
    if file:
        args.append(str(file))
    result = subprocess.run(args, cwd=root, capture_output=True, text=True, check=False)
    try:
        report = json.loads(result.stdout)
    except ValueError as error:
        raise RuntimeError(result.stderr or result.stdout) from error
    return result.returncode, report

code, positive = pyright()
assert code == 0, positive['generalDiagnostics']
with TemporaryDirectory(prefix='kvickchart-generated-schema-') as directory:
    generated = Path(directory) / 'main.py'
    generated.write_text(kc.schema_code({'time': [0.0], 'Gross Profit': [2.0]}, name='Measurements') + "\nsource = kc.define_source({'time': [0.0], 'Gross Profit': [2.0]}, schema=Measurements)\ncolumn = source.columns.Gross_Profit\n")
    code, generated_report = pyright(generated)
    assert code == 0, generated_report['generalDiagnostics']
code, negative = pyright(fixtures / 'invalid.py')
assert code != 0
expected = {index for index, line in enumerate((fixtures / 'invalid.py').read_text().splitlines()) if '# expect:' in line}
errors = [d for d in negative['generalDiagnostics'] if d['severity'] == 'error']
reported = {d['range']['start']['line'] for d in errors}
assert expected <= reported, f'Missing diagnostics at lines {sorted(expected-reported)}'
for index, line in enumerate((fixtures / 'invalid.py').read_text().splitlines()):
    if '# expect: unused-' in line:
        assert any(d['range']['start']['line'] == index and d.get('rule') == 'reportUnusedCallResult' for d in errors)
result = subprocess.run([sys.executable, '-m', 'mypy', '--strict', '--follow-imports=silent', str(fixtures / 'valid.py')], cwd=root, capture_output=True, text=True, check=False)
assert result.returncode == 0, result.stdout + result.stderr
print(f'PASS: strict Pyright and mypy valid example, generated inline schema; {len(expected)} intentional type errors detected, including unused builder results')
