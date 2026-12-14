"""Add the shared presence client to curated Pages HTML, including direct game links."""
from html import escape
from html.parser import HTMLParser
from urllib.parse import urlsplit
import re
import pathlib
import sys

script = b'<script type="module" src="/assets/arcade/presence.js"></script>'
report_script = b'<script type="module" src="/assets/arcade/report.js"></script>'
root = pathlib.Path(sys.argv[1])

class Catalog(HTMLParser):
    routes = {}

    def handle_starttag(self, tag, attrs):
        link = dict(attrs)
        game = link.get("data-game", "")
        if tag != "a" or "game-card" not in link.get("class", "").split() or not re.fullmatch(r"[a-z0-9-]{1,80}", game):
            return
        url = urlsplit(link.get("href", ""))
        if not url.scheme and not url.netloc and url.path.startswith("/"):
            path = url.path.lstrip("/")
            if path.endswith("/"):
                path += "index.html"
            if path and path != "index.html" and ".." not in pathlib.Path(path).parts:
                self.routes.setdefault(path, []).append((url.query, game))

catalog = Catalog()
catalog.feed((root / "index.html").read_text(encoding="utf8"))
shells = set(root.glob('*.html'))
shells.update(root / name for name in (
    'granny/index.html', 'pokemon-3ds/index.html',
    'geometry-dash/index.html', 'geometry-dash/official.html',
))
theme_script = b'<script type="module" src="/assets/arcade/player-theme.js"></script>'
for page in root.rglob('*.html'):
    custom = any(page.is_relative_to(root / game) for game in ('assets/arcade/krillion', 'assets/arcade/web-balatro'))
    if custom and page.relative_to(root).as_posix() not in catalog.routes:
        continue
    text = page.read_bytes()
    for query, game in catalog.routes.get(page.relative_to(root).as_posix(), []):
        marker = f'<meta name="arcade-game" content="{game}" data-query="{escape(query, quote=True)}">'.encode()
        if marker not in text:
            text = re.sub(rb"</head>", lambda _: marker + b"</head>", text, count=1, flags=re.I)
    if page in shells and b'</body>' in text and theme_script not in text:
        text = text.replace(b'</body>', theme_script + b'</body>')
    if b'</body>' in text and script not in text:
        text = text.replace(b'</body>', script + b'</body>')
    # "Game not working?" button; report.js only shows itself on the top-level page.
    if not custom and b'</body>' in text and report_script not in text:
        text = text.replace(b'</body>', report_script + b'</body>')
    if text != page.read_bytes():
        page.write_bytes(text)
