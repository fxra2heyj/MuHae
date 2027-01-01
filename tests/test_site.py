"""The website in docs/: self-contained, inside its size budget, and every id the script uses exists in the page."""
import os
import re

D = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'docs')
read = lambda p: open(os.path.join(D, p), encoding='utf-8').read()
html, css, js = read('index.html'), read('site/style.css'), read('site/main.js')

assert len(js.encode()) < 60_000 and len((html + css + js).encode()) < 120_000, 'over the size budget'
ids = set(re.findall(r'\bid="([\w-]+)"', html))
missing = {i for i in re.findall(r"\$\('#([\w-]+)", js) if i not in ids}
assert not missing, f'main.js uses ids that are not in the page: {missing}'
for src in re.findall(r'(?:src|href)="(site/[^"?]+|screenshots/[^"?]+)', html):
    assert os.path.exists(os.path.join(D, src)), f'missing file: {src}'
loaded = re.findall(r'<(?:script|img|source|iframe)[^>]+src="(https?:[^"]+)|<link rel="stylesheet" href="(https?:[^"]+)|url\("?(https?:[^")]+)', html + css)
assert not loaded, f'loads from another site: {loaded}'
for need in ('rel="canonical"', 'application/ld+json', 'og:image', 'id="faq"', 'releases/latest'):
    assert need in html, f'lost: {need}'
for i in range(4):   # every cover needs its scene, sleeve, motif and section edge
    assert all(f'<symbol id="{k}{i}"' in html for k in 'scm') and (i == 0 or f'html[data-t="{i}"] {{ --edge' in css), f'cover {i} is incomplete'
print('ok')
