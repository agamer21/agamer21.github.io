"""Add shared controls to published arcade game entry pages."""
from html.parser import HTMLParser
from pathlib import Path
import re
import sys
from urllib.parse import urlsplit


class Catalog(HTMLParser):
    def __init__(self):
        super().__init__()
        self.paths = set()

    def handle_starttag(self, tag, attributes):
        attrs = dict(attributes)
        if tag != "a" or "game-card" not in attrs.get("class", "").split():
            return
        url = urlsplit(attrs.get("href", ""))
        if not url.netloc and not url.scheme and url.path.startswith("/"):
            route = url.path.lstrip("/")
            self.paths.add(route + "index.html" if route.endswith("/") else route)


root = Path(sys.argv[1])
catalog = Catalog()
catalog.feed((root / "index.html").read_text(encoding="utf-8"))
# Izeah has its own controls. External launch pages only need a return link.
custom_controls = {
    "assets/arcade/stress-dummy/index.html",
    "assets/arcade/launch/crossy-road.html",
    "assets/arcade/launch/hill-climb-racing-2.html",
}
# The Casino classics also use the arcade return and fullscreen controls.
catalog.feed((root / "assets/arcade/casino/index.html").read_text(encoding="utf-8"))
paths = (catalog.paths | {"geometry-dash/official.html"}) - custom_controls
style = b'<link rel="stylesheet" href="/assets/arcade/game-controls.css">'
script = b'<script type="module" src="/assets/arcade/game-controls.js"></script>'

for path in sorted(paths):
    page = root / path
    if not page.is_file():
        raise SystemExit(f"Missing arcade game page: {path}")
    html = page.read_bytes()
    if style not in html:
        html = re.sub(rb"</head>", style + b"</head>", html, count=1, flags=re.I)
    if script not in html:
        html = re.sub(rb"</body>", script + b"</body>", html, count=1, flags=re.I)
    if style not in html or script not in html:
        raise SystemExit(f"Could not install arcade controls on {path}")
    page.write_bytes(html)
