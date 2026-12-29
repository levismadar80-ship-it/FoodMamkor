"""Throwaway: what Safari does with a comma typed into a number field. Never merged."""

import functools
import http.server
import subprocess
import threading
from pathlib import Path

from selenium import webdriver
from selenium.webdriver.common.by import By
from selenium.webdriver.common.keys import Keys

ROOT = Path("frontend/lib").resolve()
PAGE = """<!doctype html><meta charset=utf-8><input id=f type=number step=0.01><script type=module>
import { listenForCommas } from "/number-comma.js";
const f = document.querySelector("#f"), way = new URLSearchParams(location.search).get("way"), log = window.log = [];
const say = (s) => log.push(s);
f.addEventListener("beforeinput", (e) => say(`before ${e.inputType} «${e.data}» cancelable=${e.cancelable} v=${f.value}`), true);
f.addEventListener("input", (e) => say(`input «${e.data}» v=${f.value} bad=${f.validity.badInput}`), true);
f.addEventListener("keydown", (e) => say(`key ${e.key}`), true);
const real = document.execCommand.bind(document);
document.execCommand = (...a) => { const r = real(...a); say(`exec ${a[2]} -> ${r} v=${f.value} bad=${f.validity.badInput}`); return r; };
if (way === "now") listenForCommas(f);
else if (way === "stop-first") f.addEventListener("beforeinput", (e) => { if (e.data === ",") { e.preventDefault(); document.execCommand("insertText", false, "."); } });
else if (way === "key") f.addEventListener("keydown", (e) => { if (e.key === ",") { e.preventDefault(); document.execCommand("insertText", false, "."); } });
else if (way === "task") f.addEventListener("beforeinput", (e) => { if (e.data === ",") { e.preventDefault(); setTimeout(() => document.execCommand("insertText", false, ".")); } });
else if (way === "micro") f.addEventListener("beforeinput", (e) => { if (e.data === ",") { e.preventDefault(); queueMicrotask(() => document.execCommand("insertText", false, ".")); } });
window.ready = true;
</script>"""


class Site(http.server.SimpleHTTPRequestHandler):
    extensions_map = {".js": "text/javascript", "": "application/octet-stream"}

    def do_GET(self):
        if not self.path.startswith("/page"):
            return super().do_GET()
        self.send_response(200)
        self.send_header("Content-Type", "text/html; charset=utf-8")
        self.end_headers()
        self.wfile.write(PAGE.encode())

    def log_message(self, *_):
        pass


server = http.server.ThreadingHTTPServer(("127.0.0.1", 8123), functools.partial(Site, directory=str(ROOT)))
threading.Thread(target=server.serve_forever, daemon=True).start()
driver = webdriver.Safari()
for way in ("none", "now"):
    for text in ("12,50", "1,250", "1,234,567", "0,5"):
        driver.get(f"http://127.0.0.1:8123/page?way={way}")
        field = driver.find_element(By.ID, "f")
        field.click()
        for letter in text:
            field.send_keys(letter)
        print(f"@@ {way} {text} -> {driver.execute_script('return f.value')!r} lang={driver.execute_script('return navigator.language')}")
        for line in driver.execute_script("return window.log"):
            print("     ", line)
for text in ("1,250", "12,50"):
    driver.get("http://127.0.0.1:8123/page?way=now")
    subprocess.run(["pbcopy"], input=text.encode(), check=True)
    driver.find_element(By.ID, "f").click()
    driver.find_element(By.ID, "f").send_keys(Keys.COMMAND, "v")
    print(f"@@ pasted {text} -> {driver.execute_script('return f.value')!r}", driver.execute_script("return window.log"))
driver.quit()
