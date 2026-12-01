# Builds ad.html: the 0.2.2 window, taken as it is from the layout study the shell was built from
# (docs/research/harness-layout.html: its tokens, its CSS, its icons, its window and the panel's
# templates), inside the video's own scenes (ad.css, ad-body.html, ad.js).
#
#   python3 build.py

from pathlib import Path

here = Path(__file__).parent
study = (here / "../../../docs/research/harness-layout.html").resolve().read_text()


def block(start_marker, open_tag="<div", close_tag="</div>"):
    """An element and everything inside it, from the line where it opens."""
    i = study.index(start_marker)
    depth, k = 0, i
    while True:
        o, c = study.find(open_tag, k), study.find(close_tag, k)
        if o != -1 and o < c:
            depth, k = depth + 1, o + len(open_tag)
        else:
            depth, k = depth - 1, c + len(close_tag)
            if depth == 0:
                return study[i:k]


# The tokens: :root through the explicit dark theme.
root = study[study.index(":root{") : study.index("*{box-sizing:border-box}")]
base = study[study.index(".mono{font-family:var(--font-mono)") : study.index("/* ---------- the page ---------- */")]
mock_css = study[study.index("/* =========================================================\n   The mock window") : study.index("/* what's new marks */")]
sprite = study[study.index('<svg width="0" height="0" style="position:absolute" aria-hidden="true">') :]
sprite = sprite[: sprite.index("</svg>") + len("</svg>")]
win = block('<div class="win marks" id="win" data-view="session">')
tpl = study[study.index('<template id="tpl-changes">') :]
tpl = tpl[: tpl.rindex("</template>", 0, tpl.index("<!-- =====") if "<!-- =====" in tpl else len(tpl)) + len("</template>")]

# In the video the window is dark, without the study's numbers, and nothing moves on its own:
# every frame is drawn from the time alone.
win = win.replace('<div class="win marks" id="win" data-view="session">', '<div class="win t-dark" id="win" data-view="session">', 1)

page = (here / "ad-body.html").read_text()
page = page.replace("/*STUDY_TOKENS*/", root).replace("/*STUDY_BASE*/", base).replace("/*STUDY_MOCK*/", mock_css)
page = page.replace("/*AD_CSS*/", (here / "ad.css").read_text())
page = page.replace("<!--STUDY_SPRITE-->", sprite).replace("<!--STUDY_WIN-->", win).replace("<!--STUDY_TEMPLATES-->", tpl)
page = page.replace("/*AD_JS*/", (here / "ad.js").read_text())
(here / "ad.html").write_text(page)
print("ad.html", len(page), "bytes;", "window", len(win), "templates", len(tpl))
