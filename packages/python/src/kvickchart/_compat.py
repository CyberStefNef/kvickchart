"""The package/adapter contract; artifact versions are checked before packaging."""
import json
from pathlib import Path

CONTRACT = json.loads(Path(__file__).with_name('_compatibility.json').read_text(encoding='utf-8'))


def compatible(health, *, transport=None):
    return (isinstance(health, dict)
            and isinstance(health.get('chartVersions'), list)
            and type(health.get('viewerApi')) is int
            and type(health.get('protocol')) is int
            and health.get('protocol') == CONTRACT['protocol']
            and health.get('viewerApi') == CONTRACT['viewerApi']
            and CONTRACT['chartVersion'] in health.get('chartVersions', [])
            and (transport is None or health.get('transport') == transport))
