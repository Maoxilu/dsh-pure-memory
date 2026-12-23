"""Optional offline UI suite. See README.md for Playwright and React 18 setup."""
import os
from pathlib import Path
from tempfile import TemporaryDirectory
from playwright.sync_api import sync_playwright, expect

HERE = Path(__file__).resolve().parent
BASE = HERE.parents[1]
DEPS = Path(os.environ.get("PANEL_NODE_MODULES", BASE / "node_modules")).resolve()
CLIENT = BASE / "dist/src/client.js"
OUT = BASE / ".scratch/panel"
HOST = """<!doctype html><html lang="zh-CN"><head><meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src data:; form-action 'none'; base-uri 'none'">
<style>
body{margin:0;padding:16px;font:14px/1.55 "Segoe UI","Microsoft YaHei",sans-serif;
color-scheme:light dark;background:Canvas;color:CanvasText}
#panel{display:flex;flex-direction:column;align-items:center}
button,input,textarea,select{font:inherit;color:inherit}
@media(max-width:440px){body{padding:8px}}
</style></head><body><div id="panel"></div></body></html>"""


def layout(page, stage):
    widths = page.evaluate("""() => [innerWidth, document.documentElement.scrollWidth,
        document.getElementById('panel').clientWidth, document.getElementById('panel').scrollWidth]""")
    assert widths[0] >= widths[1] and widths[2] >= widths[3], (stage, widths)
    panel_width = page.locator(".pm-mini").evaluate("el => el.offsetWidth")
    assert panel_width == min(700, widths[2]), (stage, widths, panel_width)


def event(page, action, **params):
    snapshot = page.evaluate("events.at(-1)")
    expected = {"action": action, **params}
    assert expected.items() <= snapshot["q"].items(), (expected, snapshot["q"])
    layout(page, action)
    return snapshot["response"]


def exercise(page):
    panel = page.locator(".pm-mini")
    first, second, fifth = ("D:/fiction/" + k for k in ["lab", "film", "books"])
    assert page.evaluate("events.map(e => e.q.action)") == ["list", "read"]
    initial = event(page, "read", cwd=first)
    assert initial["mode"] == initial["defaultMode"] == "profile" and initial["follow"]
    assert [len(initial[k]) for k in ("spaces", "profile", "recent", "archive")] == [12, 6, 2, 191]

    def button(name):
        return panel.locator("button").filter(has_text=name)

    def label(name):
        return panel.get_by_label(name, exact=True)

    def shown(text):
        expect(panel).to_contain_text(text)

    def absent(text):
        expect(panel).not_to_contain_text(text)

    def click(name):
        button(name).first.click()

    def observations(start, stop, step=1):
        markers = [f"观察 {i:03d} ·" for i in range(start, stop, step)]
        shown(markers[0])
        assert panel.inner_text().count("观察 ") == len(markers)
        for marker in markers:
            shown(marker)
        layout(page, markers[0])

    find = label("查找工作区")
    policy = panel.locator('select[aria-label="当前工作区"]')
    scope_label = panel.locator("label").filter(has=page.locator('select[aria-label="当前工作区"]'))
    expect(scope_label).to_contain_text("当前工作区 · 记忆实验室")
    default = panel.locator('select[aria-label="全局默认"]')
    expect(policy).to_have_value("follow")
    icons = panel.locator(".pm-card svg path").evaluate_all("els => els.map(e => e.getAttribute('d'))")
    assert len(icons) == 4 and len(set(icons)) == 1
    shown("自动 · 2026-12-21 09:35")
    shown("手动添加 · 2026-12-19 17:42")
    expect(default).to_have_value("profile")
    for title in ["记忆实验室", "视频制作", "日常随笔", "聊天"]:
        expect(button(title)).to_be_visible()
    expect(button("旧书修复")).to_have_count(0)
    label("下一组工作区").click()
    expect(button("旧书修复")).to_be_visible()
    expect(button("编辑")).to_have_count(0)
    label("下一组工作区").click()
    expect(button("旧项目归档")).to_be_visible()
    layout(page, "third group")
    label("上一组工作区").click()
    expect(button("旧书修复")).to_be_visible()
    find.fill("视频")
    expect(button("视频制作")).to_be_visible()
    expect(button("旧书修复")).to_have_count(0)
    find.fill("")
    shown("低饱和的青绿色")
    shown("不喜欢太甜的点心")
    label("搜索长期画像").fill("小满")
    shown("橘猫")
    absent("清晨去河滩拍鸟")
    label("搜索长期画像").fill("")
    shown("清晨去河滩拍鸟")

    click("近期摘要")
    shown("震旦鸦雀")
    label("搜索近期摘要").fill("北岸")
    shown("逆光")
    absent("震旦鸦雀")
    label("搜索近期摘要").fill("")
    shown("震旦鸦雀")

    click("历史档案")
    next_page, prev_page = label("下一页"), label("上一页")
    jump = panel.locator('input[type=number][aria-label="跳到指定页"]')
    for control in [next_page, prev_page, jump]:
        expect(control).to_have_count(2)
    observations(1, 11)
    expect(panel.locator("article small").first).to_have_text("自动 · 2026-12-18")
    page.screenshot(path=OUT / f"history-{page.viewport_size['width']}.png", full_page=True, animations="disabled")
    next_page.first.click()
    observations(11, 21)
    prev_page.last.click()
    observations(1, 11)
    jump.last.fill("20")
    jump.last.press("Enter")
    observations(191, 192)
    expect(next_page.last).to_be_disabled()
    prev_page.first.click()
    observations(181, 191)
    jump.first.fill("3")
    jump.first.press("Enter")
    observations(21, 31)
    search = label("搜索历史档案")
    search.fill("蓝喉蜂虎")
    observations(187, 188)
    search.fill("水彩地图")
    observations(2, 102, 10)
    next_page.last.click()
    observations(102, 192, 10)
    search.fill("不存在的观察词")
    absent("水彩地图")
    search.fill("")
    observations(1, 11)
    assert page.evaluate("events.length") == 2, "paging and search should operate locally"

    def save(text, layer, editing=None, cwd=first):
        click("编辑" if editing else "添加记忆")
        label("记忆内容").fill(text)
        layout(page, "draft")
        click("保存")
        shown(text)
        expect(label("记忆内容")).to_have_count(0)
        response = event(page, "save", cwd=cwd, layer=layer, text=text)
        assert page.evaluate("events.at(-1).q.id ?? null") == editing
        note = response[layer][0]
        assert note["manual"] and note["text"] == text
        return note["id"]

    def remove_first(text, layer, note_id):
        shown(text)
        click("删除")
        expect(button("确认删除")).to_be_visible()
        shown(text)
        layout(page, "confirm")
        click("确认删除")
        absent(text)
        response = event(page, "delete", cwd=first, layer=layer, id=note_id)
        assert all(n["id"] != note_id for n in response[layer])

    remove_first("观察 001 ·", "archive", "a1")
    observations(2, 12)
    click("长期画像")
    click("编辑")
    click("查看全部")
    shown("视频制作")
    click("收起")
    click("取消")
    edited = "现在更喜欢傍晚到湿地拍鸟。"
    edited_id = save(edited, "profile", "p1")
    shown("手动添加 · 2026-12-21 09:35")
    absent("清晨去河滩拍鸟")
    remove_first(edited, "profile", edited_id)
    added = "喜欢在图鉴边角标注 <风向> & 气温。"
    save(added, "profile")

    click("近期摘要")
    recent = "本周把冬季篇的校样寄给了插画师。"
    recent_id = save(recent, "recent")
    remove_first(recent, "recent", recent_id)
    click("长期画像")
    shown(added)
    click("添加记忆")
    label("记忆内容").fill("B" * 241)
    expect(button("保存")).to_be_disabled()
    expect(policy).to_be_disabled()
    expect(default).to_be_disabled()
    click("取消")
    long_text = "B" * 240
    long_id = save(long_text, "profile")
    remove_first(long_text, "profile", long_id)

    def workspace(title, cwd, mode, follow):
        find.fill(title)
        click(title)
        page.wait_for_function("cwd => events.at(-1).q.action === 'read' && events.at(-1).q.cwd === cwd", arg=cwd)
        expect(policy).to_be_enabled()
        expect(scope_label).to_contain_text("当前工作区 · " + title)
        view = event(page, "read", cwd=cwd)
        assert view["mode"] == mode and view["follow"] == follow
        expect(policy).to_have_value("follow" if follow else mode)
        find.fill("")
        return view

    def set_scope(action, value, cwd, mode, follow):
        control = default if action == "default" else policy
        before = page.evaluate("events.length")
        control.select_option(value)
        if action == "default":
            expect(button("确认更改")).to_be_visible()
            layout(page, "confirm default")
            assert page.evaluate("events.length") == before
            if value == "private":
                click("取消")
                expect(default).to_have_value("profile")
                shown(added)
                assert page.evaluate("events.length") == before
                control.select_option(value)
            click("确认更改")
        expect(control).to_have_value(value)
        expect(control).to_be_enabled()
        view = event(page, action, cwd=cwd, mode=value)
        assert view["mode"] == mode and view["follow"] == follow
        expect(default).to_have_value(view["defaultMode"])
        expect(policy).to_have_value("follow" if follow else mode)
        if mode == "off":
            assert all(view[k] == [] for k in ("profile", "recent", "archive"))
            expect(button("添加记忆")).to_have_count(0)
        return view

    workspace("视频制作", second, "profile", True)
    shown(added)
    click("近期摘要")
    shown("两段环境音")
    absent("震旦鸦雀")
    click("长期画像")
    set_scope("mode", "private", second, "private", False)
    absent(added)
    private = "剪片时喜欢先整理环境音。"
    save(private, "profile", cwd=second)
    set_scope("mode", "off", second, "off", False)
    absent(private)
    set_scope("mode", "follow", second, "profile", True)
    shown(added)
    absent(private)
    set_scope("default", "private", second, "private", True)
    shown(private)
    absent(added)
    workspace("旧书修复", fifth, "private", False)
    shown("铅笔做边注")
    absent(private)
    set_scope("default", "off", fifth, "private", False)
    shown("铅笔做边注")
    workspace("日常随笔", "D:/fiction/blog", "profile", False)
    shown(added)
    workspace("记忆实验室", first, "off", True)
    absent(added)
    set_scope("default", "profile", first, "profile", True)
    shown(added)
    absent(private)
    click("近期摘要")
    shown("震旦鸦雀")
    click("历史档案")
    observations(2, 12)
    assert len(event(page, "default", mode="profile")["archive"]) == 190


def run(browser, width, scheme, client):
    ctx = browser.new_context(viewport={"width": width, "height": 420}, color_scheme=scheme,
                              offline=True, service_workers="block", locale="zh-CN")
    errors = []
    ctx.route("**/*", lambda route: (errors.append("unexpected network request"), route.abort()))
    page = ctx.new_page()
    page.set_default_timeout(3500)
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.on("console", lambda msg: errors.append(msg.text) if msg.type == "error" else None)
    page.on("dialog", lambda dialog: dialog.accept())
    try:
        page.set_content(HOST)
        for package in ["react", "react-dom"]:
            page.add_script_tag(path=DEPS / package / "umd" / f"{package}.production.min.js")
        page.add_script_tag(path=HERE / "fixture.js")
        page.add_script_tag(content=client)
        page.wait_for_function("() => events.some(e => e.q.action === 'read') || failures.length > 0")
        expect(page.locator("#panel")).to_contain_text("清晨去河滩拍鸟", timeout=3500)
        layout(page, "initial")
        page.screenshot(path=OUT / f"panel-{width}.png", full_page=True, animations="disabled")
        exercise(page)
        page.evaluate("() => root.unmount()")
        expect(page.locator("#panel")).to_be_empty()
        assert not errors and not page.evaluate("failures"), (errors, page.evaluate("failures"))
        print(width, scheme, page.evaluate("events.map(e => e.q.action).join(' ')"))
    except Exception:
        print("Errors:", errors, page.evaluate("window.failures"))
        print("Requests:", page.evaluate("window.events?.map(e => e.q)"))
        print(page.locator("#panel").inner_text())
        page.screenshot(path=OUT / f"failed-{width}.png", full_page=True)
        raise
    finally:
        ctx.close()


def main(client):
    OUT.mkdir(exist_ok=True, parents=True)
    with TemporaryDirectory(dir=OUT) as temp:
        os.environ.update(TEMP=temp, TMP=temp, TMPDIR=temp, PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD="1")
        with sync_playwright() as pw:
            browser = pw.chromium.launch(headless=True, executable_path=os.environ.get("PANEL_CHROMIUM"), args=[
                "--host-resolver-rules=MAP * ~NOTFOUND", "--disable-background-networking",
                "--disable-component-update", "--no-proxy-server", "--disable-gpu"
            ])
            try:
                print("Chromium", browser.version)
                failures = []
                for width, scheme in [(720, "dark"), (330, "light")]:
                    try:
                        run(browser, width, scheme, client)
                    except Exception as e:
                        failures.append(e)
                if failures:
                    raise ExceptionGroup("Panel checks failed", failures)
            finally:
                browser.close()


if __name__ == "__main__":
    main(CLIENT.read_text(encoding="utf-8"))
