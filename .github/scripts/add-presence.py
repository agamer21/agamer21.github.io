"""Add the shared presence client to curated Pages HTML, including direct game links."""
import pathlib
import sys

script = b'<script type="module" src="/assets/arcade/presence.js"></script>'
report_script = b'<script type="module" src="/assets/arcade/report.js"></script>'
root = pathlib.Path(sys.argv[1])
shells = set(root.glob('*.html'))
shells.update(root / name for name in (
    'granny/index.html', 'pokemon-3ds/index.html',
    'geometry-dash/index.html', 'geometry-dash/official.html',
))
theme_script = b'<script type="module" src="/assets/arcade/player-theme.js"></script>'
for page in root.rglob('*.html'):
    if any(page.is_relative_to(root / game) for game in ('assets/arcade/krillion', 'assets/arcade/web-balatro')):
        continue
    text = page.read_bytes()
    if page in shells and b'</body>' in text and theme_script not in text:
        text = text.replace(b'</body>', theme_script + b'</body>')
    if b'</body>' in text and script not in text:
        text = text.replace(b'</body>', script + b'</body>')
    # "Game not working?" button; report.js only shows itself on the top-level page.
    if b'</body>' in text and report_script not in text:
        text = text.replace(b'</body>', report_script + b'</body>')
    if text != page.read_bytes():
        page.write_bytes(text)
