export type Language = 'en' | 'zh'
export const LANGUAGE_KEY = 'ping-warrior-language'

let current: Language = 'en'

export function readLanguage(): Language {
  try {
    return localStorage.getItem(LANGUAGE_KEY) === 'zh' ? 'zh' : 'en'
  } catch {
    return 'en'
  }
}

export function setLanguage(value: Language) { current = value }
export function isChinese() { return current === 'zh' }
export function t(en: string, zh: string) { return isChinese() ? zh : en }

// Capture only static copy. Never replace a container holding icons, user input or live scores.
export function initLanguage(onChange: () => void) {
  const labels: (() => void)[] = []
  for (const [key, attribute] of [
    ['data-zh', ''], ['data-zh-aria', 'aria-label'], ['data-zh-title', 'title'], ['data-zh-placeholder', 'placeholder'],
  ]) {
    for (const node of document.querySelectorAll<HTMLElement>('[' + key + ']')) {
      const en = attribute ? node.getAttribute(attribute)! : node.textContent!
      const zh = node.getAttribute(key)!
      labels.push(() => {
        if (attribute) node.setAttribute(attribute, t(en, zh))
        else node.textContent = t(en, zh)
      })
    }
  }
  const buttons = document.querySelectorAll<HTMLButtonElement>('.language-toggle')
  function update() {
    document.documentElement.lang = t('en', 'zh-CN')
    for (const apply of labels) apply()
    for (const button of buttons) {
      button.title = t('Switch to Chinese', '切换为英文')
      button.setAttribute('aria-label', button.title)
      button.setAttribute('aria-pressed', String(isChinese()))
    }
    onChange()
  }
  setLanguage(readLanguage())
  update()
  for (const button of buttons) {
    button.onclick = () => {
      setLanguage(isChinese() ? 'en' : 'zh')
      try { localStorage.setItem(LANGUAGE_KEY, current) } catch { /* Session only */ }
      update()
      button.blur()
    }
  }
}
