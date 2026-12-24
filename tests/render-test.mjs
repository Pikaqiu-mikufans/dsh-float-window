// Offline smoke test for the Markdown + math renderer inside float.html.
// Uses a tiny DOM stub — no browser needed.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const htmlPath = path.join(repoRoot, 'plugin', 'page', 'float.html')
const html = fs.readFileSync(htmlPath, 'utf8')
const startMarker = '/* ── lightweight Markdown + math rendering'
const endMarker = '  /** A message bubble that understands code fences. */'
const start = html.indexOf(startMarker)
const end = html.indexOf(endMarker)
if (start < 0 || end < 0 || end <= start) throw new Error('marker not found: ' + start + ' ' + end)
const code = html.slice(start, end)

class StubNode {
  constructor(tag) {
    this.tagName = tag
    this.childNodes = []
    this.parentNode = null
    this._text = ''
  }
  appendChild(child) {
    if (child && child.isFragment) {
      for (const c of child.childNodes.slice()) this.appendChild(c)
      return child
    }
    child.parentNode = this
    this.childNodes.push(child)
    return child
  }
  set textContent(v) { this.childNodes = []; this._text = String(v) }
  get textContent() {
    if (this.childNodes.length === 0) return this._text
    return this.childNodes.map((c) => c.textContent).join('')
  }
  get isConnected() { let n = this; while (n.parentNode) n = n.parentNode; return n === document.body }
}
class StubText {
  constructor(text) { this.text = String(text); this.parentNode = null }
  get textContent() { return this.text }
}
class StubFragment {
  constructor() { this.childNodes = []; this.isFragment = true }
  appendChild(c) { this.childNodes.push(c); return c }
  get textContent() { return this.childNodes.map((c) => c.textContent).join('') }
}
const document = {
  body: new StubNode('body'),
  createElement(tag) {
    const el = new StubNode(tag)
    el.style = {}
    const classes = new Set()
    el.classList = {
      add(...names) { for (const n of names) classes.add(n) },
      contains(n) { return classes.has(n) },
    }
    Object.defineProperty(el, 'className', {
      get() { return [...classes].join(' ') },
      set(v) { classes.clear(); for (const n of String(v).split(/\s+/)) if (n) classes.add(n) },
    })
    return el
  },
  createTextNode(text) { return new StubText(text) },
  createDocumentFragment() { return new StubFragment() },
}
const location = { href: 'http://127.0.0.1:1234/' }
const api = new Function('document', 'location', code + '\n;return { renderRich }')(document, location)

function esc(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;') }
function toHtml(node) {
  if (node instanceof StubText) return esc(node.text)
  if (node instanceof StubFragment) return node.childNodes.map(toHtml).join('')
  const cls = node.className ? ` class="${node.className}"` : ''
  let attrs = cls
  for (const name of ['href', 'target', 'rel', 'src', 'alt']) {
    if (typeof node[name] === 'string' && node[name] !== '') attrs += ` ${name}="${esc(node[name])}"`
  }
  const tag = node.tagName
  if (tag === 'br') return '<br>'
  if (tag === 'hr') return '<hr>'
  if (tag === 'img') return `<img${attrs}>`
  if (tag === 'input') return `<input type="checkbox"${node.checked ? ' checked' : ''}>`
  return `<${tag}${attrs}>${node.childNodes.map(toHtml).join('') || (node._text ? esc(node._text) : '')}</${tag}>`
}
function render(text) {
  const root = document.createElement('div')
  root.className = 'msg msg-bot'
  api.renderRich(root, text)
  return { root, html: toHtml(root) }
}

const sample = [
  '### 9. 2FSK / 2PSK 知识表',
  '',
  '| 编号 | 要点 | 说明 |',
  '| --- | --- | --- |',
  '| 4 | **A 对** | FM 是恒包络调制，$f_i(t)=f_c+k_f m(t)$ 随调制信号线性变化 |',
  '| 5 | **B 错** | $\\log_2 M$ 增大，带宽提高，但星座点间距减小 |',
  '| 6 | **A 对** | 匹配滤波器 $h(t)=s(T-t)$，抽样时刻 $S/N_0$ 只与能量有关 |',
  '| 7 | **A 对** | 2PSK 相位模糊，2DPSK 可克服 |',
  '| 8 | **B 错** | 量化噪声功率恒为 $\\Delta^2/12$ |',
  '',
  '## 速查答案单',
  '',
  '- **选择题 9–10**：B A B A B A B A B A',
  '- **判断题 1–10**：√ × √ × √ × √ × √ ×',
  '',
  '> 提示：信噪比 $\\frac{S}{N}$ 用公式 `SNR` 计算。',
  '',
  '```python',
  'snr = 10 ** (ebn0 / 10)',
  '```',
  '',
  '1. 第一项 **加粗** 与 *斜体* 和 `行内代码`',
  '2. 第二项，见 [文档](https://example.com/doc)。',
].join('\n')

const { root, html: out } = render(sample)
const failures = []
const check = (name, cond) => { console.log((cond ? 'PASS ' : 'FAIL ') + name); if (!cond) failures.push(name) }
check('heading rendered', /<h3[^>]*>.*?2FSK \/ 2PSK.*?<\/h3>/.test(out))
check('table rendered', /<table>.*<thead>.*<th>编号<\/th>.*<tbody>/s.test(out))
check('bold rendered', /<strong>.*?A 对.*?<\/strong>/.test(out))
check('inline math rendered (no $)', /<span class="math-inline">/.test(out) && !out.includes('$f_i'))
check('frac rendered', /class="m-frac"/.test(out))
check('subscript rendered', /<sub>/.test(out))
check('blockquote rendered', /<blockquote class="md">/.test(out))
check('code fence language shown', /class="code-lang">python/.test(out))
check('ordered list rendered', /<ol>.*<li>.*加粗/s.test(out))
check('link rendered', /<a href="https:\/\/example.com\/doc"/.test(out))
const plain = out.replace(/<pre[\s\S]*?<\/pre>/g, '').replace(/<code[\s\S]*?<\/code>/g, '')
check('no raw table pipes, bold markers or math dollars outside code', !plain.includes('| **') && !plain.includes('**') && !plain.includes('$'))
check('math block / display works', render('前文\n\n$$\\sum_{i=1}^{n} x_i^2 \\le \\infty$$\n\n后文').html.includes('math-block'))
const heading = render('# 标题\n\n正文第一行\n正文第二行').html
check('paragraph line break preserved', heading.includes('正文第一行<br>正文第二行'))
console.log(out.slice(0, 1400))
console.log(failures.length === 0 ? '\nALL RENDER TESTS PASS' : '\nFAILURES: ' + failures.join(', '))
process.exit(failures.length === 0 ? 0 : 1)
