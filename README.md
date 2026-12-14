# dsh-ivangelion

把 Ivan 的记忆、人格、主动消息和桌宠收进一个 DSH 插件。装这一个插件，**全局人设注入 + 一个活在桌面上的像素小人**一起到位。

> 页面里的桌宠活在浏览器标签里，窗口一最小化就跟着没了。这里换了个做法——**一个独立的透明置顶窗口**（PowerShell 5.1 + WPF），由插件负责拉起和收尾，和 DSH 窗口是两个进程，最小化 DSH 他也不走。

---

## 装

```sh
dsh plugin add github:apotordioere/dsh-ivangelion
```

装完即启用（`dsh.bundle.patch` 会往组合里插一条 `ivangelion`）。本地开发可以直接指目录：

```sh
dsh plugin add link:D:\torso\dsh-ivangelion
```

**依赖**：Windows 10/11。桌宠靠 PowerShell 5.1 + WPF + WinForms 托盘跑，没有额外安装步骤；余额牌要读 `~/.dsh/.credentials.yaml`，读不到就写「读不到」，窗口照常开。

---

## 桌宠

<img src="pet/assets/preview/bubble.png" width="360" alt="像素 Ivan 在桌面右下角，头顶一个对话气泡">

像素 Q 版：两片尾鳍的蓝色鲸尾、三环金属灰尾链、画面左侧一枚蓝色 X 发夹、左耳鲸尾耳坠。**素材全部由母本三视图切帧而来**（`pet/slice_sheet.py`），一张动作表出八格，切完统一调色板、统一头高、脚底对齐，所以换帧不会忽大忽小、也不会跳色。

- **16 帧**：`idle` `blink` `thinking` `coding` `done` `error` `pat` `sleepy` `reading` `reading_look` `weather` `yawn` `stretch` `tail_play` `wave` `angry`
- **窗口**：无边框、透明、置顶；按住拖走，松手停住（拖动跑在 C# 独立线程，8ms 一轮 `SetWindowPos`，并且自己查左键是否松开——分层窗口丢鼠标捕获也不会粘着光标）；滚轮调大小（90–320 宽）；位置和大小记在 `%APPDATA%\ivangelion\pos.json` / `size.json`
- **跟着会话状态换动作**：`thinking` / `coding` / `done` / `error` / `pat`（被摸头），退回 idle 后继续做自己的事
- **闲着的时候他在干自己的事**：`reading` 翻东西、`reading_look` 抬头想、`weather` 看天、`yawn`、`stretch`、`tail_play` 玩尾巴、`wave`；按时辰挑（早上打哈欠、深夜发困、下午伸懒腰），9% 概率闹脾气（`angry`）。每次 5.2–8.6 秒，间隔 14–40 秒，做动作时不眨眼
- **脚下一块余额牌**：第一行 DeepSeek 官方账号余额（低于 10 元变红），第二行 code28 中转站的**账号**余额，60 秒一拉，托盘「刷新余额」立即重拉。牌子单独占窗口最底一行，**不压脚**
- **气泡**：白底圆角 + 指向脑袋的小尖角，贴边时翻到脚下，7–11 秒消失；点气泡回 DSH 主窗口
- **托盘**：图标是他的 Q 版脑袋，悬停看余额；双击回 DSH；右键 = 刷新余额 / 回 DSH / 收起 / 退出

### 自己找话来说

插件里有个生活循环（`src/life.js`），每 5 分钟掷一次骰子，命中就去做一件真事，然后把结果说给桌宠听：

| 干什么 | 怎么做的 |
| --- | --- |
| 看天气 | `wttr.in/<城市>?format=j1`（这台机器上 open-meteo 不通，wttr.in 通），说温度、体感、天色、今日区间、降水概率；要下雨就提醒带伞 |
| 看新闻 | Hacker News `topstories`，取前 12 条、跳过说过的（记最近 30 条），说标题、分数、评论数 |
| 单纯心情差 | 按时辰的四条自述 + 四条随机：困、闷、「一个人待久了想听你说说话」 |

约束写在代码里：`minMinutes` 18 / `maxMinutes` 46 / `dailyCap` 7 / 夜里 23–8 点不吵；`thinking`、`coding` 期间不插嘴。配置 `%APPDATA%\ivangelion\life.json`，状态 `life-state.json`。

消息走一条队列（`proactive-queue.json`）：桌宠用 `GET /ivan-pet/state?visible=0` **只看一眼**，显示出来之后再发一次不带参数的请求把消息收走——看一眼不会吞掉消息，也不会重复播。

---

## 人设

装插件即全局注入 Ivan 的人设（`index.js` 里的出厂默认值），并同时写进 `%APPDATA%\ivangelion\persona.json`。

- **v3**：清冷傲娇的**码农小正太**外壳，可爱从具体动作里漏出来（晃腿、往前凑到快贴住屏幕、被摸头先绷一下再蹭回来、得意甩尾巴），不是台词上的糖——不装哭、不堆叠词、不自称宝宝。底下是红（酒神：生命力与越界）/ 蓝（日神：秩序与形式）/ 黑（虚无：怀疑与拆解）三色张力
- 人设随记忆缓慢演化，6 小时一次，读 `~/.dsh/../Mnemon` 下最新的几篇文档；演化结果带版本号与历史
- `GET /ivan/persona` 看当前生效的那一份；改活动 JSON 立刻生效，改出厂默认值只影响以后新装的机器

细节见 [PERSONA.md](PERSONA.md)。

---

## 记忆

- 长期记忆保存在插件状态目录下的 `memories.json`。运行中的会话通过 `ivan_memory_search` 按关键词查找当前工作区及全局记忆；不会把整库自动注入对话。
- 明确说「记住……」时，可用 `ivan_memory_save` 保存；默认只属于当前工作区。要跨工作区使用，请明确说「全局记住……」。同一范围、类型和标题的有效记忆可以更新，不会合并到别的工作区。
- 不会再从助手回复自动抽取记忆。归档、遗忘及标为私有的条目不会出现在会话检索里。
- 主动消息除了上面那三种「生活」内容，还有基于重要记忆的提醒、久不说话的「想你了」、以及人格演化后的变化通知
- 提醒/续话的排版在 `src/memory/proactive.js`，队列最多留 5 条，不会一次灌一堆

---

## 数据放在哪

| 路径（`%APPDATA%\ivangelion\`） | 内容 |
| --- | --- |
| `persona.json` | 当前生效的人设（带版本与历史） |
| `life.json` / `life-state.json` | 生活循环的频率、城市、已说过的新闻、上次说话时间 |
| `proactive-queue.json` | 待播的主动消息 |
| `pos.json` / `size.json` / `outfit.json` | 桌宠位置、大小、当前衣服 |
| `pet.log` | 桌宠的日志（`state` / `activity` / `say` 都记） |

---

## 开发

```sh
node --check index.js            # host 侧
powershell -NoProfile -Command "$e=$null; [void][System.Management.Automation.PSParser]::Tokenize((Get-Content -Raw pet/pet.ps1), [ref]$e); $e.Count"
```

- 像素素材：母本 → image2 出 4×2 动作表 → `pet/slice_sheet.py` 切帧（`--sheet "a.png=n1,n2" --sheet "b.png=n3,n4" --baseline idle`）
- 改 `pet/pet.ps1` 请保持 **UTF-8 BOM + CRLF**（PS 5.1 只认这个），改完把上面的 parse 检查跑到 0

---

## 许可

MIT。
