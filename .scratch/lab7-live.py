import json, time
from playwright.sync_api import sync_playwright

URL = "http://localhost:8099/fab-cell-lab/"

SET = """(el, v) => { Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value').set.call(el, v);
  el.dispatchEvent(new Event(el.tagName === 'TEXTAREA' ? 'input' : 'change', { bubbles: true })); }"""

def click_text(page, text):
    page.evaluate("""(t) => { const b = [...document.querySelectorAll('button')].find(e => e.textContent.trim() === t); if (!b) throw new Error('no button ' + t); b.click(); }""", text)

def verdict(page):
    return page.evaluate("() => ({ v: document.querySelector('.grade__verdict')?.textContent?.trim(), pass: document.querySelectorAll('.case--pass').length, fail: document.querySelectorAll('.case--fail').length, failures: [...document.querySelectorAll('.case__failure')].map(e => e.textContent.trim()).slice(0,6) })")

with sync_playwright() as p:
    browser = p.chromium.connect_over_cdp("ws://127.0.0.1:9222")
    page = browser.new_context().new_page()
    errors = []
    page.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
    page.goto(URL)
    page.wait_for_timeout(1500)
    page.evaluate(SET, "IGNORED") if False else None
    page.evaluate("""(id) => { const el = document.querySelector('.labpick select');
      Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value').set.call(el, id);
      el.dispatchEvent(new Event('change', { bubbles: true })); }""", "lab-7-pressure-and-pid")
    page.wait_for_timeout(1000)

    out = {}
    out["title"] = page.evaluate("() => document.querySelector('.lab__title')?.textContent")
    out["brief"] = page.evaluate("() => [...document.querySelectorAll('.lab__brief li')].map(e => e.textContent.trim().slice(0, 60))")
    out["cases"] = page.evaluate("() => [...document.querySelectorAll('.case__title')].map(e => e.textContent.trim())")
    out["tags"] = page.evaluate("() => document.querySelectorAll('.pane--right table tr.tag').length")
    out["hiddenShown"] = page.evaluate("() => [...document.querySelectorAll('.pane--right table tr.tag')].some(r => r.textContent.includes('ChamberPressure'))")
    out["hint"] = page.evaluate("() => document.querySelector('.lab__hint')?.textContent?.trim()")

    # 1. grade the starting program
    click_text(page, "Run Autograder")
    for _ in range(40):
        page.wait_for_timeout(500)
        v = verdict(page)
        if v["v"]:
            break
    out["starting"] = v

    # 2. load the reference and grade it
    click_text(page, "Watch the reference run")
    page.wait_for_timeout(1200)
    out["afterWatch"] = page.evaluate("() => ({ src: document.querySelector('.editor-input')?.value?.slice(0, 120), transfer: document.querySelector('.replay')?.textContent?.trim()?.slice(0,120) })")
    click_text(page, "Run Autograder")
    for _ in range(60):
        page.wait_for_timeout(500)
        v = verdict(page)
        if v["v"] and v["pass"] + v["fail"] == 5:
            break
    out["reference"] = v

    # 3. the running values the demo left behind
    out["values"] = page.evaluate("""() => Object.fromEntries([...document.querySelectorAll('.pane--right table tr.tag')]
        .map(r => [r.children[0].textContent.trim(), r.children[1].textContent.trim()])
        .filter(([n]) => ['PressureRaw','PressureMbar','PressureSetpoint','PumpReady','ThrottlePosition','ProcessStep','PressureReady','ProcessFault','PumpCmd','GasOn'].includes(n)))""")
    out["errors"] = errors[:5]
    print(json.dumps(out, indent=1))
    browser.close()
