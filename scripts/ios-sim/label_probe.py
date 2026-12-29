"""Throwaway probe: which button label is painted cut on iOS (never merged).

Opens the public order sheet, sends nothing, and takes framebuffer shots
(simctl, not WebDriver, whose shot repaints the page)."""
import json, os, subprocess, sys, time
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from back_check import open_session
from selenium.webdriver.common.by import By
from selenium.webdriver.safari.options import Options
from selenium.webdriver.support.ui import WebDriverWait

UDID, OUT = os.environ["UDID"], "ios-sim-out"
os.makedirs(OUT, exist_ok=True)

def shot(name):
    subprocess.run(["xcrun", "simctl", "io", UDID, "screenshot", f"{OUT}/{name}.png"], check=True)

WORDS, SUM = "שליחת הבקשה", "65\u00a0₪"
FULL = f'<span class="flex flex-wrap items-center justify-center gap-x-3"><span>{WORDS}</span><span class="sr-only"> · </span><span class="whitespace-nowrap">{SUM}</span></span>'
SPAN = "flex flex-wrap items-center justify-center gap-x-3"
swap = f"b.innerHTML = {json.dumps(FULL)};"
# name: (label before, extra button style/class js, change)
VARIANTS = {
  "0-now": (WORDS, "", swap),
  "1-same-span-append": (f'<span class="{SPAN}"><span>{WORDS}</span></span>', "", f"b.firstChild.insertAdjacentHTML('beforeend', {json.dumps('<span class=\"sr-only\"> · </span><span class=\"whitespace-nowrap\">' + SUM + '</span>')});"),
  "2-same-span-fill": (f'<span class="{SPAN}"><span>{WORDS}</span><span class="sr-only"></span><span class="whitespace-nowrap"></span></span>', "", f"b.firstChild.children[1].textContent=' · '; b.firstChild.children[2].textContent={json.dumps(SUM)};"),
  "3-no-sr-only": (WORDS, "", f"b.innerHTML = {json.dumps(FULL.replace('<span class=\"sr-only\"> · </span>', ''))};"),
  "4-button-relative": (WORDS, "b.style.position='relative';", swap),
  "5-opaque": (WORDS, "b.style.opacity='1';", swap),
  "6-no-transition": (WORDS, "b.style.transition='none';", swap),
  "7-plain-text": (WORDS, "", f"b.textContent = {json.dumps(WORDS + ' · ' + SUM)};"),
  "8-not-sticky": (WORDS, "b.closest('[data-testid=order-sheet-footer]').style.position='static';", swap),
  "9-same-span-hidden-now-shown": (f'<span class="{SPAN}">{WORDS}</span>', "", f"b.firstChild.innerHTML = {json.dumps(FULL[len('<span class=\"'+SPAN+'\">'):-7])};"),
}

opts = Options()
opts.set_capability("platformName", "iOS")
opts.set_capability("safari:useSimulator", True)
opts.set_capability("safari:deviceUDID", UDID)
d = open_session(UDID, opts)
try:
    wait = WebDriverWait(d, 40)
    d.get("https://mehamakor.co.il/meshek-dvir-kfar-netter")
    find = lambda css: wait.until(lambda x: x.find_elements(By.CSS_SELECTOR, css))
    find('[data-testid="order-add"]')
    time.sleep(3)
    d.execute_script("[...document.querySelectorAll('button')].filter(b=>b.textContent.includes('רק הכרחיים')).forEach(b=>b.click())")
    d.execute_script("document.querySelector('[data-testid=order-add]').click()")
    bar = find('[data-testid="order-bar-open"]')
    time.sleep(1)
    d.execute_script("arguments[0].click()", bar[0])
    find('[data-testid="order-sheet-send"]')
    time.sleep(4)
    print("live label:", d.execute_script("return document.querySelector('[data-testid=order-sheet-send]').outerHTML"))
    # Safari's own tip covers the foot of the screen: the row moves above it.
    d.execute_script("document.querySelector('[data-testid=order-sheet-footer]').style.paddingBottom='250px'")
    time.sleep(1)
    shot("live")
    for name, (before, setup, change) in VARIANTS.items():
        d.execute_script("""
          document.querySelectorAll('.probe').forEach(n=>n.remove());
          const real=document.querySelector('[data-testid=order-sheet-send]');
          real.style.display='none';
          document.querySelector('[data-testid=order-sheet-footer]').style.position='';
          const b=real.cloneNode(false); b.style.display=''; b.classList.add('probe'); b.removeAttribute('data-testid');
          b.innerHTML=arguments[0]; real.after(b);""" + setup, before)
        time.sleep(1)
        d.execute_script("const b=document.querySelector('.probe');" + change)
        time.sleep(1)
        shot(name)
finally:
    d.quit()
