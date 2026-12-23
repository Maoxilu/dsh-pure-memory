// Synthetic DSH owner session. Data exists only in this page, reset for each viewport.
(() => {
  const check = (ok, label) => { if (!ok) throw Error(label) }
  const note = (id, text, date, manual = false, time = "09:35") =>
    ({ id, text, date, manual, addedAt: time ? date+" "+time : undefined })
  const shared = [
    note("p1", "喜欢清晨去河滩拍鸟，通常只带一支轻便的长焦镜头。", "2026-12-21"),
    note("p2", "偏爱低饱和的青绿色和米白色，做图鉴时喜欢留出手写观察记录的空白。", "2026-12-19", true, "17:42"),
    note("p3", "不喜欢太甜的点心，远足时常带一小袋原味坚果。", "2026-12-16", false, "12:08"),
    note("p4", "平时用水彩画植物，最喜欢画雨后的蕨叶。", "2026-12-11", false, "20:15"),
    note("p5", "在学辨认鸟鸣，已经能听出乌鸫和白头鹎的区别。", "2026-12-08", true, "08:03"),
    note("p6", "家里养了一只叫小满的橘猫。", "2026-12-02", false, "16:28")
  ]
  let defaultMode = "profile", revision = 0
  const modes = ["profile","private","off"]
  const books = [
    ["记忆实验室","lab"], ["视频制作","film"], ["日常随笔","blog","profile"], ["聊天","chat"],
    ["旧书修复","books","private"], ["山野图鉴","birds"], ["插画练习","art"], ["旅行日记","travel"],
    ["读书笔记","reading"], ["自然声音采集","audio","private"], ["周末手作","craft"], ["旧项目归档","old","off"]
  ].map(([title, key, policy="follow"]) => ({
    title, path:"D:/fiction/" + key, policy, profile:[], recent:[], archive:[]
  }))
  books[0].recent = [
    note("r1", "正在给观鸟手册的冬季篇选封面，候选是芦苇丛里的震旦鸦雀和雪中的白鹡鸰。", "2026-12-22"),
    note("r2", "周末准备去北岸复查两处观测点，再补一张逆光下的轮廓图。", "2026-12-20", true)
  ]
  const observations = [
    "河口的反嘴鹬第一次出现在手册里。", "样张试印时保留了跨页的水彩地图。",
    "在芦苇丛边找到一片适合拍摄剪影的浅滩。", "把清晨的合唱录音剪成了片头。",
    "江边步道的照片已经按拍摄地点归档。", "补画了林地步道旁的两种蕨类。",
    "讨论了观察手册的开本和装订方式。", "复核了山谷里的鸟类名录。",
    "当天的观察记录采用了新的天气符号。", "在桥下听到了夜鹭的叫声。"
  ]
  books[0].archive = Array.from({length:191}, (_, i) => {
    const text = i === 186 ? "蓝喉蜂虎的照片入选了自然月历。" : observations[i % observations.length]
    const date = new Date(Date.UTC(2026, 11, 18 - i)).toISOString().slice(0,10)
    return note("a"+(i+1), "观察 "+String(i+1).padStart(3,"0")+" · "+text, date, false, "")
  })
  books[1].recent = [note("f1", "短片还差两段环境音。", "2026-12-12")]
  books[4].profile = [note("b1", "修复笔记习惯用铅笔做边注。", "2026-12-11")]
  const metadata = ({path,title,policy}) => ({
    path, title, mode:policy === "follow" ? defaultMode : policy, follow:policy === "follow"
  })
  const list = () => books.map(metadata)
  function read(book) {
    const {mode, follow} = metadata(book)
    const layers = mode === "off" ? {profile:[], recent:[], archive:[]} : {
      profile:mode === "profile" ? shared : book.profile, recent:book.recent, archive:book.archive
    }
    return {...layers, mode, follow, defaultMode, spaces:list(), version:String(revision)}
  }
  function request(q) {
    if (q.action === "list") return list()
    const book = books.find(s => s.path === q.cwd)
    check(book, "unknown cwd")
    const view = read(book)
    if (q.action === "read") return view
    check(q.version === view.version, "stale version")
    if (q.action === "default") {
      check(modes.includes(q.mode), "invalid default")
      defaultMode = q.mode
    } else if (q.action === "mode") {
      check(modes.includes(q.mode) || q.mode === "follow", "invalid mode")
      book.policy = q.mode
    } else {
      check(view.mode !== "off" && ["profile","recent","archive"].includes(q.layer), "invalid layer")
      const notes = view[q.layer]
      const index = notes.findIndex(n => n.id === q.id)
      if (q.action === "save") {
        check(q.layer !== "archive" && q.text.trim() && [...q.text].length <= 240, "invalid save")
        check(q.id === undefined || index >= 0, "unknown edit id")
        const previous = index >= 0 ? notes.splice(index, 1)[0] : undefined
        const now = new Date()
        const local = new Date(+now - now.getTimezoneOffset()*60000).toISOString()
        const addedAt = previous?.addedAt ?? previous?.date ?? local.slice(0,16).replace("T"," ")
        notes.unshift({id:"n"+revision,text:q.text.trim(),date:local.slice(0,10),manual:true,addedAt})
        book.archive.unshift(...book.recent.splice(6))
      } else {
        check(q.action === "delete" && index >= 0, "invalid delete")
        notes.splice(index, 1)
      }
    }
    revision++
    return read(book)
  }
  window.events = []
  window.failures = []
  window.fetch = async (url, opts) => {
    try {
      check(url === "api/pure-memory.settings" && opts.method === "POST", "invalid endpoint")
      check(new Headers(opts.headers).get("Content-Type")?.split(";")[0] === "application/json", "expected JSON")
      const q = JSON.parse(opts.body)
      const response = request(q)
      events.push(structuredClone({ q, response }))
      return Response.json(response)
    } catch (e) { failures.push(e.message); throw e }
  }
  const slot = "plugins.bundle.config", key = "dsh-pure-memory"
  window.__ModuleLoader__ = {
    load(plugin) {
      check(plugin.id === key, "unexpected plugin")
      plugin.factory(id => {
        check(id === "react", "unexpected module")
        return React
      }).apply({
        locale: {getSnapshot: () => ({active:"zh"})},
        slots: {
          inject(name, fn) { check(name === slot, "unexpected slot"); return fn() },
          register(opts, View) {
            check(opts.name === slot && opts.key === key && !window.root, "invalid registration")
            window.root = ReactDOM.createRoot(document.getElementById("panel"))
            root.render(React.createElement(View))
            return () => root.unmount()
          }
        }
      })
    }
  }
})()
