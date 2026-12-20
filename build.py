#!/usr/bin/env python3
"""Inline src/sim.js and src/game.js into a single self-contained index.html."""
from pathlib import Path
root = Path(__file__).parent
html = (root / "template.html").read_text()
html = html.replace("/*__SIM__*/", (root / "src/sim.js").read_text())
html = html.replace("/*__GAME__*/", (root / "src/game.js").read_text())
(root / "index.html").write_text(html)
print("wrote index.html", len(html), "bytes")
