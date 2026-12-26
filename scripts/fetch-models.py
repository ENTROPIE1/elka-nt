"""Скачивает модели Poly Haven (CC0) в public/models: python scripts/fetch-models.py имя ..."""
import json, sys, urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent / 'public' / 'models'

def get(url):
    req = urllib.request.Request(url, headers={'User-Agent': 'asset-fetch/1.0'})
    return urllib.request.urlopen(req, timeout=60).read()

def jobs(name):
    g = json.loads(get(f'https://api.polyhaven.com/files/{name}'))['gltf']['1k']['gltf']
    base = (ROOT / name).resolve()
    out = [(g['url'], base / 'model.gltf')]
    for rel, f in g['include'].items():
        p = (base / rel).resolve()
        if base not in p.parents:
            raise ValueError(rel)
        out.append((f['url'], p))
    return out

def save(job):
    url, p = job
    if not p.exists():
        data = get(url)
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_bytes(data)
    return p.stat().st_size

with ThreadPoolExecutor(8) as ex:
    for name, js in zip(sys.argv[1:], ex.map(jobs, sys.argv[1:])):
        print(name, round(sum(ex.map(save, js)) / 1e6, 1), 'MB')
