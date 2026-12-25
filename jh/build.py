"""國中閱讀學習站：檢查文章資料並打包。

  python3 jh/build.py

讀取 jh/data/lessons/*.json，檢查格式後寫出：
  jh/data.js               window.JHR_DATA = { lessons: [...] }
  jh/index.html            載入 src/ 檔案的網頁（GitHub Pages 用這個）
  jh/dist/jh-reading.html  全部內嵌的單一檔案（可直接傳給學生或離線開啟）
"""
import glob, json, os, re, sys

ROOT = os.path.dirname(os.path.abspath(__file__))
p = lambda *a: os.path.join(ROOT, *a)

CATEGORIES = {"textbook", "exam", "test", "extra"}
GENRES = {"classical", "prose", "poem", "argue", "info"}
THEMES = ["人生觀", "學習觀", "生命", "孝心", "思考"]
NOTE = re.compile(r"\[\[(.+?)\]\]")
BLANK = re.compile(r"\{(.+?)\}")


def sentences(lesson):
    for sec in lesson["sections"]:
        for para in sec["paras"]:
            for s in (para["s"] if isinstance(para, dict) else para):
                yield s if isinstance(s, str) else s[0]


def check(lesson, name):
    errs = []
    need = ["id", "title", "source", "category", "genre", "sections", "notes", "structFill", "mindmap", "reflect", "questions", "deep"]
    for k in need:
        if k not in lesson:
            errs.append("缺少欄位 %s" % k)
    if errs:
        return errs
    if lesson["category"] not in CATEGORIES:
        errs.append("category 必須是 %s" % sorted(CATEGORIES))
    if lesson["genre"] not in GENRES:
        errs.append("genre 必須是 %s" % sorted(GENRES))
    used = set()
    for s in sentences(lesson):
        if s.count("**") % 2:
            errs.append("重點加粗的 ** 沒有成對：%s" % s[:20])
        if s.count("[[") != s.count("]]"):
            errs.append("注釋的 [[ ]] 沒有成對：%s" % s[:20])
        for m in NOTE.findall(s):
            key = m.split("|")[-1]
            used.add(key)
            if key not in lesson["notes"]:
                errs.append("文中標了 [[%s]]，但 notes 裡沒有「%s」" % (m, key))
    for key in lesson["notes"]:
        if key not in used:
            errs.append("notes 裡的「%s」沒有在文中用到" % key)
    for sec in lesson["sections"]:
        for k in ("label", "title", "summary", "paras"):
            if k not in sec:
                errs.append("段落結構缺少 %s" % k)
    for part, items in (("structFill", [r[1] for r in lesson["structFill"]["rows"]]),
                        ("mindmap", [n for b in lesson["mindmap"]["branches"] for n in b["nodes"]])):
        answers = [a for t in items for a in BLANK.findall(t)]
        if not answers:
            errs.append("%s 沒有任何 {填空}" % part)
        extra = lesson[part].get("extra", [])
        for w in extra:
            if w in answers:
                errs.append("%s 的干擾詞「%s」和正確答案重複" % (part, w))
        if len(set(extra)) != len(extra):
            errs.append("%s 的干擾詞有重複" % part)
    if not 3 <= len(lesson["questions"]) <= 8:
        errs.append("選擇題建議 3 到 8 題，現在是 %d 題" % len(lesson["questions"]))
    for i, q in enumerate(lesson["questions"], 1):
        if len(q.get("o", [])) != 4:
            errs.append("第 %d 題不是四個選項" % i)
        if not (isinstance(q.get("a"), int) and 0 <= q["a"] < 4):
            errs.append("第 %d 題的答案 a 必須是 0 到 3" % i)
        for k in ("q", "h", "e"):
            if not q.get(k):
                errs.append("第 %d 題缺少 %s" % (i, k))
    deep = lesson["deep"]
    if not 2 <= len(deep) <= 4:
        errs.append("深度提問建議 2 到 4 題，現在是 %d 題" % len(deep))
    for i, d in enumerate(deep, 1):
        if d.get("k") not in THEMES:
            errs.append("深度提問第 %d 題的主題 k 必須是：%s" % (i, "、".join(THEMES)))
        for k in ("q", "guide"):
            if not d.get(k):
                errs.append("深度提問第 %d 題缺少 %s" % (i, k))
        if not 2 <= len(d.get("tips", [])) <= 4:
            errs.append("深度提問第 %d 題的思考提示 tips 要有 2 到 4 個" % i)
    for i, x in enumerate(lesson.get("pair", []), 1):
        if not (isinstance(x, list) and len(x) == 2 and all(isinstance(v, str) and v for v in x)):
            errs.append("pair 第 %d 項的格式要是 [文章 id, 相近的理由]" % i)
        elif x[0] == lesson["id"]:
            errs.append("pair 不能指向自己")
    if os.path.splitext(os.path.basename(name))[0] != lesson["id"]:
        errs.append("檔名和 id 不一致")
    return errs


lessons, bad = [], 0
for f in sorted(glob.glob(p("data", "lessons", "*.json"))):
    try:
        lesson = json.load(open(f, encoding="utf-8"))
    except ValueError as e:
        print("✗", os.path.basename(f), "不是合法的 JSON：", e)
        bad += 1
        continue
    errs = check(lesson, f)
    if errs:
        bad += 1
        print("✗", os.path.basename(f))
        for e in errs:
            print("   -", e)
    lessons.append(lesson)
if bad:
    sys.exit("有 %d 篇文章需要修正，尚未打包。" % bad)
lessons.sort(key=lambda d: (d.get("order", 999), d["id"]))
ids = {d["id"] for d in lessons}
loose = ["%s→%s" % (d["id"], x[0]) for d in lessons for x in d.get("pair", []) if x[0] not in ids]
if loose:
    print("提醒：pair 指到的文章不在這次打包裡，網站上會自動略過：" + "、".join(loose))

data_js = "window.JHR_DATA = " + json.dumps({"lessons": lessons}, ensure_ascii=False, separators=(",", ":")).replace("</", "<\\/") + ";\n"
open(p("data.js"), "w", encoding="utf-8").write(data_js)

page = open(p("src", "page.html"), encoding="utf-8").read()
css = open(p("src", "styles.css"), encoding="utf-8").read()
app = open(p("src", "app.js"), encoding="utf-8").read()
qr = open(p("..", "vendor", "qrcode.js"), encoding="utf-8").read()
config = open(p("config.js"), encoding="utf-8").read()

cut = page.index("<header")
head, body = page[:cut], page[cut:]
shell = ('<!doctype html>\n<html lang="zh-Hant">\n<head>\n<meta charset="utf-8">\n'
         '<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">\n')
index = (shell + head.replace("<!--STYLES-->", '<link rel="stylesheet" href="src/styles.css">') + "</head>\n<body>\n"
         + body.replace("<!--SCRIPTS-->", '<script src="config.js"></script>\n<script src="../vendor/qrcode.js"></script>\n'
                        '<script src="data.js"></script>\n<script src="src/app.js"></script>')
         + "</body>\n</html>\n")
open(p("index.html"), "w", encoding="utf-8").write(index)

os.makedirs(p("dist"), exist_ok=True)
single = (shell + head.replace("<!--STYLES-->", "<style>\n" + css + "</style>") + "</head>\n<body>\n"
          + body.replace("<!--SCRIPTS-->", "<script>\n" + config + "</script>\n<script>\n" + qr + "</script>\n<script>\n"
                         + data_js + "</script>\n<script>\n" + app + "</script>")
          + "</body>\n</html>\n")
open(p("dist", "jh-reading.html"), "w", encoding="utf-8").write(single)
by_cat = {}
for d in lessons:
    by_cat[d["category"]] = by_cat.get(d["category"], 0) + 1
print("文章", len(lessons), by_cat, "｜單一檔案", len(single.encode()) // 1024, "KB")
